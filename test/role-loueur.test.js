/* Tests de la décision de rôle loueur — `VB.Remote.roleLoueur`.
 *
 * Une décision d'autorisation ne se relit pas « à l'œil ». Ces tests valent
 * surtout pour le cas qui compte : une adresse NON VÉRIFIÉE ne doit jamais
 * ouvrir la vue loueur, sans quoi la liste d'adresses serait une porte ouverte.
 *
 * Ils doivent rester d'accord mot à mot avec `estLoueurParEmail()` dans
 * `firestore.rules` : c'est la même question, tranchée deux fois.
 *
 *   node --test test/role-loueur.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// `remote.js` est un script de navigateur : on lui donne un global où `window`
// est l'objet global, comme dans un navigateur.
const sandbox = { console };
vm.createContext(sandbox);
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'remote.js'), 'utf8'),
  sandbox
);
const Remote = sandbox.VB.Remote;
const role = (data, compte) => Remote.roleLoueur(data, compte);

const LOUEUR = 'loueuse@example.com';
const LISTE = { emails: [LOUEUR, 'conjoint@example.com'] };

/* ---------- Le chemin normal ---------- */

test('une adresse vérifiée et listée ouvre la vue loueur', () => {
  assert.equal(role(LISTE, { uid: 'u1', email: LOUEUR, emailVerified: true }), true);
});

test('la casse et les espaces de l’adresse du compte sont normalisés', () => {
  assert.equal(role(LISTE, { uid: 'u1', email: '  LoUeUsE@Example.COM ', emailVerified: true }), true);
});

test('une adresse vérifiée mais absente de la liste ne donne rien', () => {
  assert.equal(role(LISTE, { uid: 'u1', email: 'curieux@example.com', emailVerified: true }), false);
});

/* ---------- Le cas qui compte ---------- */

test("une adresse NON VÉRIFIÉE ne donne rien, même si elle est dans la liste", () => {
  // Firebase Auth laisse créer un compte avec n'importe quelle adresse sans la
  // prouver. Sans cette condition, s'inscrire avec l'adresse du loueur
  // suffirait à devenir le loueur.
  assert.equal(role(LISTE, { uid: 'pirate', email: LOUEUR, emailVerified: false }), false);
});

test("`emailVerified` absent vaut non vérifié", () => {
  assert.equal(role(LISTE, { uid: 'pirate', email: LOUEUR }), false);
});

test("une valeur seulement truthy ne passe pas pour une vérification", () => {
  assert.equal(role(LISTE, { uid: 'pirate', email: LOUEUR, emailVerified: 'oui' }), false);
  assert.equal(role(LISTE, { uid: 'pirate', email: LOUEUR, emailVerified: 1 }), false);
});

/* ---------- La normalisation, et son défaut assumé ---------- */

test('une entrée de liste en majuscules ne correspond jamais', () => {
  // Les règles Firestore n'ont pas de boucle : elles ne peuvent pas abaisser
  // la liste. On reproduit ici la même limite, pour que le défaut se produise
  // des deux côtés de la même façon — et se voie tout de suite.
  const liste = { emails: ['Loueuse@Example.com'] };
  assert.equal(role(liste, { uid: 'u1', email: LOUEUR, emailVerified: true }), false);
});

/* ---------- La liste d'identifiants, conservée ---------- */

test('un uid listé ouvre la vue, sans exigence de vérification', () => {
  assert.equal(role({ uids: ['u-loueur'] }, { uid: 'u-loueur', email: 'x@y.z' }), true);
});

test('les deux listes cohabitent : être dans l’une suffit', () => {
  const data = { emails: [LOUEUR], uids: ['u-loueur'] };
  assert.equal(role(data, { uid: 'u-loueur', email: 'autre@example.com' }), true);
  assert.equal(role(data, { uid: 'autre', email: LOUEUR, emailVerified: true }), true);
  assert.equal(role(data, { uid: 'autre', email: 'autre@example.com', emailVerified: true }), false);
});

/* ---------- Les entrées vides ou malformées ---------- */

test('un document absent, vide ou malformé ne donne rien', () => {
  const compte = { uid: 'u1', email: LOUEUR, emailVerified: true };
  assert.equal(role(null, compte), false);
  assert.equal(role({}, compte), false);
  assert.equal(role({ emails: null }, compte), false);
  assert.equal(role({ emails: 'loueuse@example.com' }, compte), false);
  assert.equal(role({ uids: 'u1' }, { uid: 'u1' }), false);
});

test('un compte sans adresse ni identifiant ne donne rien', () => {
  assert.equal(role(LISTE, {}), false);
  assert.equal(role(LISTE, null), false);
  assert.equal(role(LISTE, { uid: '', email: '', emailVerified: true }), false);
  assert.equal(role({ uids: [''] }, { uid: '', emailVerified: true }), false);
});
