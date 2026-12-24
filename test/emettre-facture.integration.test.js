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

const payer = id => fonctions.creerPaiementAcompte.run({
  auth: { uid: 'u-cliente' },
  data: { reservationId: id }
});

const facturer = id => fonctions.emettreFacture.run({
  auth: { uid: 'u-cliente' },
  data: { reservationId: id, paymentMethod: 'card' }
});

/** Le parcours du client : l'acompte est encaissé (simulation), puis facturé. */
const emettre = async id => { await payer(id); return facturer(id); };

test.before(async () => {
  await db.doc('reservations/r-ok').set(reservation('marie@example.com'));
  await db.doc('reservations/r-ko').set(reservation('pas-une-adresse'));
});

test('la facture et le mail de confirmation naissent dans la même transaction', async () => {
  const facture = await emettre('r-ok');
  assert.match(facture.number, /^FA-\d{4}-\d{4}$/);
  // La facture porte l'acompte : 30 % de 2 × 59 + 4 + 15 = 137 €.
  assert.equal(facture.total, 41.10);
  assert.equal(facture.part, 'acompte');
  assert.equal(facture.id, 'r-ok-acompte');
  assert.match(facture.paymentReference, /^SIMU-/);

  const mail = await db.doc('mail/r-ok-confirmation').get();
  assert.ok(mail.exists, 'le mail doit être déposé');
  assert.equal(mail.data().to, 'marie@example.com');
  assert.match(mail.data().message.subject, /confirmée/);
  assert.match(mail.data().message.text, new RegExp(`Facture n° ${facture.number}`));
  assert.equal(mail.data().reservationId, 'r-ok');

  const r = (await db.doc('reservations/r-ok').get()).data();
  assert.equal(r.invoiceNumber, facture.number);
  assert.equal(r.acompteRegle, 41.10);
  assert.equal(r.soldeDu, 95.90);
  assert.match(mail.data().message.text, /Solde à régler à la remise du vélo : 95,90/);
  assert.equal(r.confirmation, 'en file');
});

test("un second appel ne renvoie pas de second mail", async () => {
  const avant = (await db.doc('mail/r-ok-confirmation').get()).data().creeLe.toMillis();
  const premiere = (await db.doc('invoices/r-ok-acompte').get()).data().number;

  const facture = await facturer('r-ok');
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
  const a = (await db.doc('invoices/r-ok-acompte').get()).data().number;
  const b = (await db.doc('invoices/r-ko-acompte').get()).data().number;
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

/* ---------- L'acompte ---------- */

test('pas d’encaissement, pas de facture', async () => {
  await db.doc('reservations/r-impaye').set(reservation('marie@example.com', jourParis(10), 'day'));
  await assert.rejects(facturer('r-impaye'), /L'acompte n'est pas encore réglé/);
  assert.equal((await db.doc('invoices/r-impaye-acompte').get()).exists, false);
});

test('l’encaissement porte le montant calculé par le serveur, et ne se double pas', async () => {
  await db.doc('reservations/r-semaine').set(reservation('marie@example.com', jourParis(20), 'week'));
  const p1 = await payer('r-semaine');
  // Deux vélos en semaine, casque, livraison : 2 × 139 + 14 + 15 = 307 €.
  assert.deepEqual([p1.total, p1.montant, p1.solde], [307, 92.10, 214.90]);
  assert.equal(p1.fournisseur, 'simulation');
  assert.equal(p1.statut, 'payé');
  const p2 = await payer('r-semaine');
  assert.equal(p2.checkoutId, p1.checkoutId, 'même encaissement au second appel');
});

test('payer une demi-journée puis faire facturer une semaine : refusé', async () => {
  // Le `payload` appartient au client : il peut changer de formule après avoir
  // réglé. L'encaissement ne couvre alors plus l'acompte dû.
  await db.doc('reservations/r-triche').set(reservation('marie@example.com', jourParis(15), 'half-day'));
  await payer('r-triche');
  const brut = (await db.doc('reservations/r-triche').get()).data();
  const payload = { ...JSON.parse(brut.payload), pricingOptionId: 'week' };
  await db.doc('reservations/r-triche').update({ payload: JSON.stringify(payload) });
  await assert.rejects(facturer('r-triche'), /ne correspond pas/);
});

test('seul le client règle son acompte', async () => {
  await db.doc('reservations/r-autrui').set({ ...reservation('marie@example.com', jourParis(12), 'day'), uid: 'u-autre' });
  await assert.rejects(payer('r-autrui'), /n'est pas la vôtre/);
});

test('une réservation facturée sous l’ancien schéma garde sa facture unique', async () => {
  await db.doc('reservations/r-ancienne').set(reservation('marie@example.com', jourParis(30), 'day'));
  await db.doc('invoices/r-ancienne').set({ uid: 'u-cliente', number: 'FA-2026-0042', kind: 'invoice', lines: [], total: 137 });
  const facture = await facturer('r-ancienne');
  assert.equal(facture.number, 'FA-2026-0042');
  assert.equal((await db.doc('invoices/r-ancienne-acompte').get()).exists, false);
});

test('l’avoir rembourse l’acompte encaissé, pas le prix complet', async () => {
  const r = await db.doc('reservations/r-semaine').get();
  assert.ok(r.exists);
  const facture = await facturer('r-semaine');
  assert.equal(facture.total, 92.10);
  const avoir = await annuler('r-semaine');
  assert.equal(avoir.cancellationTier, 'free');
  assert.equal(avoir.refundedAmount, 92.10);
});
