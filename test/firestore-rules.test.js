/* Tests des règles de sécurité Firestore, exécutés contre l'émulateur.
 *
 * Ce fichier vérifie ce qu'aucun test côté client ne peut vérifier : ce que le
 * SERVEUR accepte et refuse. La décision de rôle est écrite deux fois — dans
 * `firestore.rules` et dans `VB.Remote.roleLoueur` — et seule celle des règles
 * fait autorité.
 *
 * Le test qui compte est celui de l'adresse NON VÉRIFIÉE : sans lui, rien ne
 * garantirait que la liste d'adresses de `config/admins` n'est pas une porte
 * ouverte.
 *
 * Pour les lancer :
 *   npm install
 *   npx firebase emulators:exec --only firestore --project demo-marovelo \
 *       "node --test test/firestore-rules.test.js"
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  initializeTestEnvironment, assertFails, assertSucceeds
} = require('@firebase/rules-unit-testing');
const {
  doc, getDoc, setDoc, deleteDoc, collection, query, where, getDocs, updateDoc
} = require('firebase/firestore');

const LOUEUR = 'loueuse@example.com';
const CLIENTE = 'cliente@example.com';

let env;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-marovelo',
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080
    }
  });

  // Jeu de départ, écrit en contournant les règles — comme le ferait la console.
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'config/admins'), { emails: [LOUEUR] });
    await setDoc(doc(db, 'availability/sm'), { units: 2, days: {} });
    await setDoc(doc(db, 'reservations/r-cliente'), {
      uid: 'u-cliente', variantId: 'sm', startDay: '2027-02-10',
      endDay: '2027-02-11', quantity: 1, status: 'confirmed', payload: '{}'
    });
    await setDoc(doc(db, 'reservations/r-autre'), {
      uid: 'u-autre', variantId: 'sm', startDay: '2027-03-10',
      endDay: '2027-03-11', quantity: 1, status: 'confirmed', payload: '{}'
    });
    await setDoc(doc(db, 'invoices/r-cliente'), {
      uid: 'u-cliente', number: 'FA-2027-0001', kind: 'invoice', lines: []
    });
    await setDoc(doc(db, 'counters/FA-2027'), { prefix: 'FA', year: 2027, dernier: 1 });
  });
});

test.after(async () => { if (env) await env.cleanup(); });

/* ---------- Les acteurs ---------- */

const visiteur = () => env.unauthenticatedContext().firestore();
const cliente = () => env.authenticatedContext('u-cliente',
  { email: CLIENTE, email_verified: true }).firestore();
/** Le loueur, adresse listée ET vérifiée. */
const loueur = () => env.authenticatedContext('u-loueur',
  { email: LOUEUR, email_verified: true }).firestore();
/** La même adresse, NON vérifiée : l'usurpateur. */
const usurpateur = () => env.authenticatedContext('u-pirate',
  { email: LOUEUR, email_verified: false }).firestore();

const toutesLesReservations = db => getDocs(query(collection(db, 'reservations')));

/* ---------- Le test qui compte ---------- */

test("une adresse NON VÉRIFIÉE ne donne pas le rôle loueur", async () => {
  // Firebase Auth laisse créer un compte avec n'importe quelle adresse sans la
  // prouver. Si cette requête passait, la liste de config/admins serait une
  // porte ouverte : s'inscrire avec l'adresse du loueur suffirait.
  await assertFails(toutesLesReservations(usurpateur()));
});

test("l'usurpateur ne lit pas non plus la réservation d'un autre", async () => {
  await assertFails(getDoc(doc(usurpateur(), 'reservations/r-cliente')));
});

/* ---------- Le loueur ---------- */

test('le loueur lit toutes les réservations, sans filtre', async () => {
  const snap = await assertSucceeds(toutesLesReservations(loueur()));
  assert.equal(snap.size, 2);
});

test('le loueur lit toutes les factures', async () => {
  await assertSucceeds(getDocs(query(collection(loueur(), 'invoices'))));
});

test('le loueur par identifiant hérité fonctionne aussi', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'config/admins'), { uids: ['u-ancien'] });
  });
  const ancien = env.authenticatedContext('u-ancien', {}).firestore();
  await assertSucceeds(toutesLesReservations(ancien));

  // On remet la liste d'adresses pour la suite.
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'config/admins'), { emails: [LOUEUR] });
  });
});

/* ---------- Le client ordinaire ---------- */

test('un client ne peut pas demander tout le magasin', async () => {
  await assertFails(toutesLesReservations(cliente()));
});

test('un client lit les siennes, filtrées sur son identifiant', async () => {
  const db = cliente();
  const snap = await assertSucceeds(
    getDocs(query(collection(db, 'reservations'), where('uid', '==', 'u-cliente'))));
  assert.equal(snap.size, 1);
});

test("un client ne lit pas la réservation d'un autre", async () => {
  await assertFails(getDoc(doc(cliente(), 'reservations/r-autre')));
});

test('un visiteur non connecté ne lit aucune réservation', async () => {
  await assertFails(toutesLesReservations(visiteur()));
  await assertFails(getDoc(doc(visiteur(), 'reservations/r-cliente')));
});

/* ---------- Les factures : personne n'écrit ---------- */

test('un client lit sa facture', async () => {
  await assertSucceeds(getDoc(doc(cliente(), 'invoices/r-cliente')));
});

test("un client ne lit pas la facture d'un autre", async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'invoices/r-autre'), { uid: 'u-autre', lines: [] });
  });
  await assertFails(getDoc(doc(cliente(), 'invoices/r-autre')));
});

test('PERSONNE ne crée ni ne modifie une facture, loueur compris', async () => {
  // Une pièce comptable naît dans les Cloud Functions, via l'Admin SDK, qui
  // n'est pas soumis à ces règles. Depuis un navigateur : jamais.
  await assertFails(setDoc(doc(cliente(), 'invoices/forgee'), { uid: 'u-cliente', lines: [] }));
  await assertFails(setDoc(doc(loueur(), 'invoices/forgee'), { uid: 'u-loueur', lines: [] }));
  await assertFails(setDoc(doc(loueur(), 'invoices/r-cliente'), { uid: 'u-cliente', lines: [] }));
  await assertFails(deleteDoc(doc(loueur(), 'invoices/r-cliente')));
});

/* ---------- Les compteurs : fermés dans les deux sens ---------- */

test('PERSONNE ne lit ni n’écrit un compteur, loueur compris', async () => {
  // Le prochain numéro de facture n'a aucune raison d'être connu d'un
  // navigateur : le laisser lire inviterait à le recalculer côté client.
  await assertFails(getDoc(doc(visiteur(), 'counters/FA-2027')));
  await assertFails(getDoc(doc(cliente(), 'counters/FA-2027')));
  await assertFails(getDoc(doc(loueur(), 'counters/FA-2027')));
  await assertFails(setDoc(doc(loueur(), 'counters/FA-2027'), { dernier: 999 }));
});

/* ---------- La liste des loueurs ---------- */

test("la liste des loueurs ne se lit que par ceux qui y sont", async () => {
  // Elle a été lisible par tous, par une règle `match /config/{document}` en
  // `read: if true` qui couvrait aussi ce document — constaté en HTTP 200 sur
  // l'API REST le 02/01/2027, avec la seule clé web publique, celle qui part
  // dans le navigateur de chaque visiteur.
  //
  // Le motif d'origine était explicite et à moitié juste : « savoir qui est sur
  // la liste ne donne aucun accès ». C'est vrai de l'accès, et faux de la
  // donnée — ce sont des adresses personnelles, et la liste nomme précisément
  // les comptes dont la compromission donnerait la vue loueur.
  //
  // Fermer la lecture ne casse rien : `estLoueur()` relit la liste par `get()`,
  // qui ne passe pas par ces règles, et le client qui se voit refuser la
  // lecture retombe sur « client ordinaire » — ce que `VB.Remote.estLoueur`
  // fait déjà dans son `catch`.
  await assertFails(getDoc(doc(visiteur(), 'config/admins')));
  await assertFails(getDoc(doc(cliente(), 'config/admins')));
  await assertSucceeds(getDoc(doc(loueur(), 'config/admins')));
});

test("PERSONNE ne s'ajoute à la liste des loueurs", async () => {
  // Le point qui rend tout le reste tenable : si on pouvait s'y ajouter,
  // la vérification d'adresse ne servirait à rien.
  await assertFails(setDoc(doc(cliente(), 'config/admins'), { emails: [CLIENTE] }));
  await assertFails(setDoc(doc(loueur(), 'config/admins'), { emails: [LOUEUR, CLIENTE] }));
  await assertFails(setDoc(doc(visiteur(), 'config/admins'), { emails: [CLIENTE] }));
});

/* ---------- On n'efface pas une réservation ---------- */

test('aucune réservation ne se supprime, même par le loueur', async () => {
  // On annule, on n'efface pas : l'historique comptable doit rester.
  await assertFails(deleteDoc(doc(cliente(), 'reservations/r-cliente')));
  await assertFails(deleteDoc(doc(loueur(), 'reservations/r-cliente')));
});

/* ---------- La file d'envoi des mails : un relais ouvert si elle fuit ---------- */

test("PERSONNE ne dépose un mail dans la file, loueur compris", async () => {
  // L'extension Trigger Email expédie chaque document créé dans `mail`. Si un
  // client pouvait y écrire, l'adresse du loueur deviendrait un relais ouvert :
  // n'importe qui enverrait n'importe quoi à n'importe qui, en son nom.
  const spam = { to: 'victime@example.com', message: { subject: 'Gagnez', text: 'x' } };
  await assertFails(setDoc(doc(visiteur(), 'mail/spam'), spam));
  await assertFails(setDoc(doc(cliente(), 'mail/spam'), spam));
  await assertFails(setDoc(doc(loueur(), 'mail/spam'), spam));
  await assertFails(setDoc(doc(usurpateur(), 'mail/spam'), spam));
});

test("PERSONNE ne lit la file d'envoi, loueur compris", async () => {
  // Un message porte l'adresse et la réservation d'un client.
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'mail/r-cliente-confirmation'),
      { to: CLIENTE, message: { subject: 's', text: 't' } });
  });
  await assertFails(getDoc(doc(visiteur(), 'mail/r-cliente-confirmation')));
  await assertFails(getDoc(doc(cliente(), 'mail/r-cliente-confirmation')));
  await assertFails(getDoc(doc(loueur(), 'mail/r-cliente-confirmation')));
  await assertFails(getDocs(query(collection(loueur(), 'mail'))));
});

/* ---------- Les disponibilités, publiques en lecture ---------- */

test('le calendrier est lisible sans compte', async () => {
  await assertSucceeds(getDoc(doc(visiteur(), 'availability/sm')));
});

/* ---------- Encaissements ---------- */

test('PERSONNE ne se déclare payé : aucun client n’écrit un encaissement, loueur compris', async () => {
  const paye = { uid: 'u-cliente', reservationId: 'r-cliente', statut: 'payé', montant: 41.1 };
  await assertFails(setDoc(doc(cliente(), 'paiements/r-cliente'), paye));
  await assertFails(setDoc(doc(loueur(), 'paiements/r-cliente'), paye));
  await assertFails(setDoc(doc(usurpateur(), 'paiements/r-cliente'), paye));
});

test('un client lit son encaissement, pas celui d’un autre ; le loueur lit tout', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'paiements/r-cliente'), { uid: 'u-cliente', statut: 'payé' });
    await setDoc(doc(ctx.firestore(), 'paiements/r-autre'), { uid: 'u-autre', statut: 'payé' });
  });
  await assertSucceeds(getDoc(doc(cliente(), 'paiements/r-cliente')));
  await assertFails(getDoc(doc(cliente(), 'paiements/r-autre')));
  await assertSucceeds(getDoc(doc(loueur(), 'paiements/r-autre')));
  await assertFails(getDoc(doc(visiteur(), 'paiements/r-cliente')));
});

test('un client ne s’attribue pas un numéro de facture', async () => {
  await assertFails(updateDoc(doc(cliente(), 'reservations/r-cliente'), { invoiceNumber: 'FA-2027-9999' }));
});
