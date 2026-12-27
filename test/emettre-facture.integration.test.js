/* Test d'intégration : la VRAIE fonction `emettreFacture`, exécutée contre
 * l'émulateur Firestore.
 *
 * Les tests de `functions/test/` vérifient des fonctions pures. Celui-ci
 * vérifie ce qu'aucun d'eux ne peut voir : que la transaction écrit bien,
 * ensemble, la facture, le compteur, le mail de confirmation et le lien sur
 * la réservation — et qu'elle ne le refait pas au second appel.
 *
 * Il a aussi été la première exécution réelle de cette fonction : jusque-là,
 * on n'avait pu vérifier que son chargement.
 *
 * Pour le lancer (les dépendances de functions/ doivent être installées) :
 *   cd functions && npm install && cd ..
 *   npm run test:integration
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-marovelo';
process.env.FIREBASE_CONFIG = process.env.FIREBASE_CONFIG ||
  JSON.stringify({ projectId: process.env.GCLOUD_PROJECT });

const FN = path.join(__dirname, '..', 'functions');
const fonctions = require(path.join(FN, 'index.js'));
const { getFirestore } = require(path.join(FN, 'node_modules', 'firebase-admin', 'lib', 'firestore'));
const db = getFirestore();

function reservation(email, startDay = '2027-02-13', pricingOptionId = 'weekend') {
  return {
    uid: 'u-cliente', variantId: 'sm', startDay, endDay: startDay,
    quantity: 2, status: 'confirmed',
    payload: JSON.stringify({
      pricingOptionId, pricingLabel: '',
      extras: [{ id: 'casque' }], includesDelivery: true,
      firstName: 'Marie', lastName: 'DUPONT', email, paymentReference: 'SIMU-INTEG01'
    })
  };
}

const emettre = id => fonctions.emettreFacture.run({
  auth: { uid: 'u-cliente' },
  data: { reservationId: id, paymentMethod: 'card' }
});

test.before(async () => {
  await db.doc('reservations/r-ok').set(reservation('marie@example.com'));
  await db.doc('reservations/r-ko').set(reservation('pas-une-adresse'));
});

test('la facture et le mail de confirmation naissent dans la même transaction', async () => {
  const facture = await emettre('r-ok');
  assert.match(facture.number, /^FA-\d{4}-\d{4}$/);
  assert.equal(facture.total, 2 * 59 + 4 + 15);

  const mail = await db.doc('mail/r-ok-confirmation').get();
  assert.ok(mail.exists, 'le mail doit être déposé');
  assert.equal(mail.data().to, 'marie@example.com');
  assert.match(mail.data().message.subject, /confirmée/);
  assert.match(mail.data().message.text, new RegExp(`Facture n° ${facture.number}`));
  assert.equal(mail.data().reservationId, 'r-ok');

  const r = (await db.doc('reservations/r-ok').get()).data();
  assert.equal(r.invoiceNumber, facture.number);
  assert.equal(r.confirmation, 'en file');
});

test("un second appel ne renvoie pas de second mail", async () => {
  const avant = (await db.doc('mail/r-ok-confirmation').get()).data().creeLe.toMillis();
  const premiere = (await db.doc('invoices/r-ok').get()).data().number;

  const facture = await emettre('r-ok');
  assert.equal(facture.number, premiere, 'même facture, aucun numéro consommé');

  const apres = (await db.doc('mail/r-ok-confirmation').get()).data().creeLe.toMillis();
  assert.equal(apres, avant, 'le mail n’est pas redéposé');

  const enFile = (await db.collection('mail').where('reservationId', '==', 'r-ok').get()).size;
  assert.equal(enFile, 1);
});

test("une adresse invalide n'empêche pas la facture, et le défaut est consigné", async () => {
  // Le paiement a eu lieu : il doit être facturé, même si le mail ne peut pas
  // partir. Le loueur voit le défaut sur la réservation.
  const facture = await emettre('r-ko');
  assert.match(facture.number, /^FA-/);

  const mail = await db.doc('mail/r-ko-confirmation').get();
  assert.equal(mail.exists, false);

  const r = (await db.doc('reservations/r-ko').get()).data();
  assert.equal(r.confirmation, 'non envoyée : adresse e-mail du client invalide');
});

test("la facture de l'adresse invalide prend le numéro suivant, sans trou", async () => {
  const a = (await db.doc('invoices/r-ok').get()).data().number;
  const b = (await db.doc('invoices/r-ko').get()).data().number;
  const rang = n => Number(n.split('-')[2]);
  assert.equal(rang(b), rang(a) + 1);
});

/* ---------- Avoir d'annulation : la règle des 48 heures, sur l'horloge du serveur ---------- */

/** Jour parisien décalé de `n` jours par rapport à aujourd'hui, en AAAA-MM-JJ. */
function jourParis(n) {
  const d = new Date(Date.now() + n * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d);
}

const annuler = id => fonctions.emettreAvoir.run({
  auth: { uid: 'u-cliente' },
  data: { reservationId: id }
});

test('plus de 48 heures avant le départ : avoir du montant intégral', async () => {
  await db.doc('reservations/r-loin').set(reservation('marie@example.com', jourParis(10), 'day'));
  const facture = await emettre('r-loin');
  const avoir = await annuler('r-loin');
  assert.match(avoir.number, /^AV-\d{4}-\d{4}$/);
  assert.equal(avoir.cancellationTier, 'free');
  assert.equal(avoir.cancellationFee, 0);
  assert.equal(avoir.refundedAmount, facture.total);
  assert.equal(avoir.lines.length, 1);
});

test('départ demain à 19 h : moins de 48 heures, 50 % retenus', async () => {
  // Demain 19 h est toujours entre 19 et 43 heures d'ici, quelle que soit l'heure du test.
  await db.doc('reservations/r-demain').set(reservation('marie@example.com', jourParis(1), 'weekend'));
  const facture = await emettre('r-demain');
  const avoir = await annuler('r-demain');
  assert.equal(avoir.cancellationTier, 'partial');
  assert.equal(avoir.cancellationFee, facture.total / 2);
  assert.equal(avoir.refundedAmount, facture.total / 2);
  assert.match(avoir.lines[1].label, /annulation à 48 heures ou moins du départ/);
});

test('heure de départ passée : pas de remboursement, donc pas d’avoir', async () => {
  await db.doc('reservations/r-hier').set(reservation('marie@example.com', jourParis(-1), 'day'));
  await emettre('r-hier');
  await assert.rejects(annuler('r-hier'), /La location a commencé/);
  assert.equal((await db.doc('invoices/r-hier-AV').get()).exists, false);
});
