/* La purge, jouée contre l'émulateur Firestore à une date choisie.
 * Les comptes Firebase Auth sont factices : seul Firestore est émulé.
 *
 * Ce que ces tests gardent surtout : ce qui ne doit PAS être effacé. */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-marovelo';
const FN = path.join(__dirname, '..', 'functions');
const { initializeApp } = require(path.join(FN, 'node_modules', 'firebase-admin', 'lib', 'app'));
const { getFirestore, Timestamp } = require(path.join(FN, 'node_modules', 'firebase-admin', 'lib', 'firestore'));
const { purger } = require(path.join(FN, 'purge.js'));

initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();

const MAINTENANT = new Date('2040-06-15T10:00:00Z');
const ts = iso => Timestamp.fromDate(new Date(iso));
const resa = (endDay, totalPrice, plus = {}) => ({ uid: 'u-x', endDay, payload: JSON.stringify({ totalPrice }), ...plus });
const compte = (uid, date, email = `${uid}@example.com`) => ({ uid, email, metadata: { creationTime: date, lastSignInTime: date } });

function fauxAuth(users) {
  const effaces = [];
  return {
    effaces,
    listUsers: async (n, jeton) => (jeton ? { users: users.slice(1) } : { users: users.slice(0, 1), pageToken: 'suite' }),
    deleteUser: async uid => { effaces.push(uid); }
  };
}

const poser = docs => Promise.all(Object.entries(docs).map(([chemin, d]) => db.doc(chemin).set(d)));
const restants = async col => (await db.collection(col).get()).docs.map(d => d.id).sort();

test.beforeEach(async () => {
  for (const col of ['reservations', 'invoices', 'paiements', 'mail', 'users', 'config', 'counters']) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
  await db.doc('config/admins').set({ emails: ['loueur@example.com'], uids: ['u-admin'] });
});

test('réservations : 3 ans, ou 10 ans à partir de 120 €', async () => {
  await poser({
    'reservations/petite-vieille': resa('2037-06-14', 29),
    'reservations/petite-jour-j': resa('2037-06-15', 29),
    'reservations/grande-vieille': resa('2037-06-14', 139),
    'reservations/grande-tres-vieille': resa('2030-06-14', 139),
    'reservations/facture-fait-foi': resa('2037-06-14', 29),
    'invoices/facture-fait-foi': { total: 139, issuedAtTimestamp: ts('2037-06-01T10:00:00Z') },
    'reservations/illisible': { uid: 'u-x', endDay: '2036-01-01', payload: '{cassé' },
    'reservations/sans-date': { uid: 'u-x', payload: '{}' },
    'reservations/litige': resa('2030-01-01', 29, { conserver: true })
  });
  const bilan = await purger({ db, auth: fauxAuth([]), maintenant: MAINTENANT });
  assert.equal(bilan.reservations, 2);
  assert.deepEqual(await restants('reservations'),
    ['facture-fait-foi', 'grande-vieille', 'illisible', 'litige', 'petite-jour-j', 'sans-date']);
});

test('pièces comptables 10 ans après la clôture, mails 1 an, compteurs intacts', async () => {
  await poser({
    'invoices/f2029': { issuedAtTimestamp: ts('2029-12-31T10:00:00Z') },
    'invoices/f2030': { issuedAtTimestamp: ts('2030-01-02T10:00:00Z') },
    'paiements/p2029': { creeLe: ts('2029-12-31T10:00:00Z') },
    'paiements/p2030': { creeLe: ts('2030-01-02T10:00:00Z') },
    'mail/vieux': { creeLe: ts('2039-06-14T10:00:00Z') },
    'mail/recent': { creeLe: ts('2039-06-16T10:00:00Z') },
    'counters/FA-2026': { dernier: 12 }
  });
  await purger({ db, auth: fauxAuth([]), maintenant: MAINTENANT });
  assert.deepEqual(await restants('invoices'), ['f2030']);
  assert.deepEqual(await restants('paiements'), ['p2030']);
  assert.deepEqual(await restants('mail'), ['recent']);
  assert.deepEqual(await restants('counters'), ['FA-2026']);
});

test('comptes : l’inactif part, le loueur et les clients actifs restent', async () => {
  const vieux = '2036-01-01T10:00:00Z';
  await poser({
    'users/u-inactif': { firstName: 'A' }, 'users/u-actif': { firstName: 'B' },
    'reservations/r-actif': resa('2039-07-01', 29, { uid: 'u-actif' })
  });
  const auth = fauxAuth([
    compte('u-admin', vieux), compte('u-loueur', vieux, 'Loueur@example.com'),
    compte('u-inactif', vieux), compte('u-actif', vieux),
    compte('u-connecte', '2040-01-01T10:00:00Z'), { uid: 'u-sans-date', metadata: {} }
  ]);
  const bilan = await purger({ db, auth, maintenant: MAINTENANT });
  assert.deepEqual(auth.effaces, ['u-inactif']);
  assert.equal(bilan.comptes, 1);
  assert.deepEqual(await restants('users'), ['u-actif']);
});

test('sans liste du loueur : aucun compte effacé, l’échec se voit, le reste est fait', async () => {
  await db.doc('config/admins').delete();
  await db.doc('mail/vieux').set({ creeLe: ts('2030-01-01T10:00:00Z') });
  const auth = fauxAuth([compte('u-inactif', '2030-01-01T10:00:00Z')]);
  await assert.rejects(purger({ db, auth, maintenant: MAINTENANT }), /Purge incomplète : comptes/);
  assert.deepEqual(auth.effaces, []);
  assert.deepEqual(await restants('mail'), []);
});

test('plus d’une page : tout est parcouru, un document gardé ne bloque pas', async () => {
  const docs = {};
  for (let i = 0; i < 450; i += 1) docs[`reservations/r${i}`] = resa('2035-01-01', i % 3 ? 29 : 139);
  await poser(docs);
  const bilan = await purger({ db, auth: fauxAuth([]), maintenant: MAINTENANT });
  assert.equal(bilan.reservations, 300);
  assert.equal((await restants('reservations')).length, 150);
});
