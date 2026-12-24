/* Tests du mail de confirmation — article L221-13.
 *
 *   node --test test/confirmation.test.js     (depuis functions/)
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const C = require('../confirmation');
const T = require('../tarifs');
const F = require('../facturation');

function reservation(extra = {}, racine = {}) {
  return {
    uid: 'u1', variantId: 'sm', startDay: '2027-02-13', endDay: '2027-02-14',
    quantity: 2, status: 'confirmed',
    ...racine,
    payload: {
      pricingOptionId: 'weekend', pricingLabel: 'Week-end',
      extras: [{ id: 'casque' }], includesDelivery: true,
      firstName: 'Marie', lastName: 'DUPONT', email: 'marie@example.com',
      ...extra
    }
  };
}

/** Une facture comme `emettreFacture` la produit : lignes recalculées. */
function factureDe(r, number = 'FA-2027-0007') {
  const lines = F.lignesFacture(r);
  return { number, lines, total: F.total(lines) };
}

function message(r = reservation(), vendeur) {
  return C.messageConfirmation({ reservation: r, facture: factureDe(r), ...(vendeur ? { vendeur } : {}) });
}

/* ---------- Forme du document : celle de l'extension Trigger Email ---------- */

test('le document a la forme attendue par l’extension : to + message{subject,text,html}', () => {
  const m = message();
  assert.equal(m.to, 'marie@example.com');
  assert.equal(typeof m.message.subject, 'string');
  assert.equal(typeof m.message.text, 'string');
  assert.equal(typeof m.message.html, 'string');
  assert.deepEqual(Object.keys(m).sort(), ['message', 'to']);
});

/* ---------- Ce que le client doit y trouver ---------- */

test('le mail dit que la réservation est confirmée et qu’il vaut contrat', () => {
  const { text } = message().message;
  assert.match(text, /Votre réservation est confirmée/);
  assert.match(text, /vaut confirmation de votre contrat/);
});

test('les dates sont écrites en toutes lettres, en heure de Paris', () => {
  const { text, subject } = message().message;
  assert.match(text, /Du samedi 13 février 2027 au dimanche 14 février 2027/);
  assert.match(subject, /samedi 13 février 2027/);
});

test('la formule porte son horaire : le client doit savoir quand venir', () => {
  assert.match(message().message.text, /Formule : Week-end \(Vendredi 19h au dimanche 19h\)/);
});

test('taille, quantité, options et livraison figurent dans le récapitulatif', () => {
  const { text } = message().message;
  assert.match(text, /taille S \/ M/);
  assert.match(text, /2 vélos/);
  assert.match(text, /Casque \(par jour et par vélo\)/);
  assert.match(text, /Livraison à domicile/);
});

test('le total annoncé est celui de la facture, au centime près', () => {
  const r = reservation();
  const f = factureDe(r);
  const { text } = C.messageConfirmation({ reservation: r, facture: f }).message;
  // 2 × 59 + 4 jours de casque + 15 de livraison
  assert.equal(f.total, 2 * 59 + 4 + 15);
  assert.match(text, /Total payé : 137,00\s€/);
  assert.match(text, /Facture n° FA-2027-0007/);
});

test('un montant envoyé par le client n’atteint pas le mail', () => {
  // Le mail lit la facture — recalculée par le serveur —, pas le payload.
  const r = reservation({ totalPrice: 0, pricePerUnit: 0 });
  assert.match(message(r).message.text, /Total payé : 137,00\s€/);
});

test('les conditions d’annulation sont celles que le code applique', () => {
  const { text } = message().message;
  for (const ligne of C.conditionsAnnulation()) assert.ok(text.includes(ligne), ligne);
  const h = T.ANNULATION.feeWindowHours;
  assert.match(text, new RegExp(`plus de ${h} heures avant l'heure de départ : remboursement intégral`));
  assert.doesNotMatch(text, /jours du départ/);
});

test('l’identité du loueur figure dans le mail', () => {
  const { text } = message().message;
  assert.match(text, /Mar'O Velo/);
  assert.match(text, /135 Kermouraud/);
  assert.match(text, /44410 Saint-Lyphard/);
  assert.match(text, /06 07 34 37 97/);
});

test('le SIRET apparaît une fois renseigné, et pas avant', () => {
  assert.doesNotMatch(message().message.text, /SIRET/);
  const v = { ...require('../vendeur'), siret: '123 456 789 00012' };
  assert.match(message(reservation(), v).message.text, /SIRET : 123 456 789 00012/);
});

/* ---------- Franchise en base ---------- */

test('la mention 293 B est présente, et aucune TVA n’est calculée', () => {
  const { text, html } = message().message;
  assert.ok(text.includes(T.MENTION_TVA));
  assert.ok(html.includes('293 B'));
  assert.doesNotMatch(text, /\bHT\b|hors taxe|TVA \d|taux/i);
});

/* ---------- Ce qui ne doit jamais partir ---------- */

test('une adresse invalide fait refuser le message', () => {
  for (const email of ['', 'pas-une-adresse', 'a@b', null, 42]) {
    assert.throws(() => message(reservation({ email })), /adresse e-mail du client invalide/, String(email));
  }
});

test('un saut de ligne dans l’adresse est refusé : pas d’injection d’en-tête', () => {
  assert.throws(() => message(reservation({ email: 'marie@example.com\nBcc: tous@example.com' })),
    /invalide/);
  assert.equal(C.emailValide('marie@example.com\r\nBcc: x@y.fr'), false);
});

test('un « [À COMPLÉTER » ne part jamais chez un client', () => {
  const v = { ...require('../vendeur'), siret: '[À COMPLÉTER : numéro SIRET]' };
  assert.throws(() => message(reservation(), v), /À COMPLÉTER/);
});

test('le HTML échappe tout ce qui vient du client', () => {
  const r = reservation({ firstName: '<script>alert(1)</script>' });
  const { html } = message(r).message;
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('sans prénom, la formule d’appel reste correcte', () => {
  assert.match(message(reservation({ firstName: '' })).message.text, /^Bonjour,$/m);
});

test('aucune mention de rétractation : la clause n’est pas tranchée', () => {
  // Les CGL portent encore « [À COMPLÉTER] » sur la rétractation. Le mail ne
  // doit rien affirmer à sa place — ni l'exception, ni le délai de 14 jours.
  assert.doesNotMatch(message().message.text, /rétractation/i);
});

/* ---------- Avec l'acompte ---------- */

test('avec l’acompte, le mail dit le prix total, l’acompte payé et le solde', () => {
  const A = require('../acompte');
  const r = reservation();
  const lignesLocation = F.lignesFacture(r);
  const lines = A.lignesFactureAcompte(lignesLocation, 'Week-end');
  const facture = { number: 'FA-2027-0008', lines, total: F.total(lines) };
  const { text, html } = C.messageConfirmation({ reservation: r, facture, lignesLocation }).message;
  assert.match(text, /Prix total de la location : 137,00\s€/);
  assert.match(text, /Acompte payé ce jour \(30 %\) : 41,10\s€/);
  assert.match(text, /Solde à régler à la remise du vélo : 95,90\s€/);
  assert.doesNotMatch(text, /Total payé/);
  // Le décompte détaillé reste celui de la location, pas de la pièce d'acompte.
  assert.match(text, /Livraison à domicile : 15,00\s€/);
  assert.match(html, /Acompte payé ce jour/);
  assert.match(text, /Facture n° FA-2027-0008/);
});
