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

function reservation(email, startDay = '2027-02-13', pricingOptionId = 'weekend', paymentPlan = 'full') {
  return {
    uid: 'u-cliente', variantId: 'sm', startDay, endDay: startDay,
    quantity: 2, status: 'confirmed',
    payload: JSON.stringify({
      pricingOptionId, pricingLabel: '', paymentPlan,
      extras: [{ id: 'casque' }], includesDelivery: true,
      firstName: 'Marie', lastName: 'DUPONT', email, paymentReference: 'SIMU-INTEG01'
    })
  };
}

const payer = id => fonctions.creerPaiement.run({
  auth: { uid: 'u-cliente' },
  data: { reservationId: id }
});

const facturer = id => fonctions.emettreFacture.run({
  auth: { uid: 'u-cliente' },
  data: { reservationId: id, paymentMethod: 'card' }
});

/** Le parcours du client : l'encaissement (simulé), puis la facture. */
const emettre = async id => { await payer(id); return facturer(id); };

test.before(async () => {
  await db.doc('reservations/r-ok').set(reservation('marie@example.com'));
  await db.doc('reservations/r-ko').set(reservation('pas-une-adresse'));
});

test('la facture et le mail de confirmation naissent dans la même transaction', async () => {
  const facture = await emettre('r-ok');
  assert.match(facture.number, /^FA-\d{4}-\d{4}$/);
  assert.equal(facture.total, 2 * 59 + 4 + 15);
  assert.equal(facture.amountPaid, facture.total);
  assert.equal(facture.balanceDue, 0);
  // La référence vient de l'encaissement du serveur, pas du `payload` client.
  assert.notEqual(facture.paymentReference, 'SIMU-INTEG01');
  assert.match(facture.paymentReference, /^SIMU-/);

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

/* ---------- L'encaissement ---------- */

const modifierPayload = async (id, champs) => {
  const ref = db.doc(`reservations/${id}`);
  const payload = JSON.parse((await ref.get()).data().payload);
  await ref.update({ payload: JSON.stringify({ ...payload, ...champs }) });
};

/** Joue `fn` avec Revolut réglé et un faux `fetch` : aucun appel réel. */
async function avecRevolut(reponses, fn, env = {}) {
  const regles = { PAIEMENT_FOURNISSEUR: 'revolut', REVOLUT_ENVIRONNEMENT: 'sandbox', REVOLUT_API_KEY: 'cle-de-test', ...env };
  const vraiFetch = globalThis.fetch;
  const appels = [];
  Object.assign(process.env, regles);
  globalThis.fetch = async (url, options) => {
    appels.push({ url, method: options.method });
    const corps = reponses.shift();
    return { ok: true, status: 200, json: async () => corps };
  };
  try { await fn(appels); } finally {
    globalThis.fetch = vraiFetch;
    for (const k of Object.keys(regles)) delete process.env[k];
  }
}

test('pas d’encaissement, pas de facture', async () => {
  await db.doc('reservations/r-impaye').set(reservation('marie@example.com', jourParis(10), 'day'));
  await assert.rejects(facturer('r-impaye'), /pas encore réglé/);
  assert.equal((await db.doc('invoices/r-impaye').get()).exists, false);
});

test('acompte : montant fixé par le serveur, non doublé, porté par la facture et le mail', async () => {
  await db.doc('reservations/r-acompte').set(reservation('marie@example.com', jourParis(20), 'week', 'deposit'));
  const p1 = await payer('r-acompte');
  // Deux vélos en semaine, casque, livraison : 2 × 139 + 14 + 15 = 307 €.
  assert.deepEqual([p1.plan, p1.total, p1.montant, p1.statut], ['deposit', 307, 92.1, 'payé']);
  assert.equal((await payer('r-acompte')).reference, p1.reference, 'même encaissement au second appel');

  const facture = await facturer('r-acompte');
  assert.deepEqual([facture.total, facture.amountPaid, facture.balanceDue], [307, 92.1, 214.9]);
  const { text } = (await db.doc('mail/r-acompte-confirmation').get()).data().message;
  assert.match(text, /Acompte payé : 92,10/);
  assert.match(text, /Solde à régler au retrait : 214,90/);

  const avoir = await annuler('r-acompte');
  assert.equal(avoir.refundedAmount, 92.1, 'on rembourse le versé, pas le prix complet');
  assert.equal(avoir.total, 307, 'l’avoir annule aussi le solde');
});

test('payer une demi-journée puis faire facturer une semaine : refusé', async () => {
  await db.doc('reservations/r-triche').set(reservation('marie@example.com', jourParis(15), 'half-day'));
  await payer('r-triche');
  await modifierPayload('r-triche', { pricingOptionId: 'week' });
  await assert.rejects(facturer('r-triche'), /ne couvre pas/);
});

test('régler un acompte puis se déclarer quitte du tout : le solde reste dû', async () => {
  await db.doc('reservations/r-quitte').set(reservation('marie@example.com', jourParis(16), 'week', 'deposit'));
  await payer('r-quitte');
  await modifierPayload('r-quitte', { paymentPlan: 'full', amountPaid: 307 });
  assert.equal((await facturer('r-quitte')).balanceDue, 214.9);
});

test('on ne règle ni la réservation d’un autre, ni une réservation annulée', async () => {
  await db.doc('reservations/r-autrui').set({ ...reservation('marie@example.com', jourParis(12), 'day'), uid: 'u-autre' });
  await assert.rejects(payer('r-autrui'), /n'est pas la vôtre/);
  await db.doc('reservations/r-annulee').set({ ...reservation('marie@example.com', jourParis(12), 'day'), status: 'cancelled' });
  await assert.rejects(payer('r-annulee'), /annulée/);
});

test('une facture émise avant l’encaissement serveur est rendue telle quelle', async () => {
  await db.doc('reservations/r-ancienne').set(reservation('marie@example.com', jourParis(30), 'day'));
  await db.doc('invoices/r-ancienne').set({ uid: 'u-cliente', number: 'FA-2026-0042', kind: 'invoice', lines: [], total: 137 });
  assert.equal((await facturer('r-ancienne')).number, 'FA-2026-0042');
});

test('Revolut : pas de facture tant que la commande n’est pas `completed`', async () => {
  await db.doc('reservations/r-revolut').set(reservation('marie@example.com', jourParis(18), 'week', 'deposit'));
  await avecRevolut([
    { id: 'ord-1', state: 'pending', checkout_url: 'https://checkout.example/ord-1' },
    { id: 'ord-1', state: 'authorised', amount: 9210, currency: 'EUR' },
    { id: 'ord-1', state: 'completed', amount: 9210, currency: 'EUR' }
  ], async appels => {
    const p = await payer('r-revolut');
    assert.deepEqual([p.statut, p.checkoutUrl], ['en attente', 'https://checkout.example/ord-1']);
    await assert.rejects(facturer('r-revolut'), /pas encore réglé/);
    const facture = await facturer('r-revolut');
    assert.deepEqual([facture.paymentReference, facture.amountPaid], ['ord-1', 92.1]);
    assert.deepEqual(appels.map(a => a.method), ['POST', 'GET', 'GET']);
  });
});

test('Revolut mal réglé : paiement refusé, et rien d’enregistré', async () => {
  await db.doc('reservations/r-regle').set(reservation('marie@example.com', jourParis(18), 'day'));
  await avecRevolut([], async appels => {
    await assert.rejects(payer('r-regle'), /momentanément indisponible/);
    assert.equal(appels.length, 0);
  }, { REVOLUT_API_KEY: '' });
  assert.equal((await db.doc('paiements/r-regle').get()).exists, false);
});

test('un paiement simulé avant la bascule ne donne plus de facture après', async () => {
  await db.doc('reservations/r-bascule').set(reservation('marie@example.com', jourParis(18), 'day'));
  await payer('r-bascule');
  await avecRevolut([], () => assert.rejects(facturer('r-bascule'), /pas encore réglé/));
});
