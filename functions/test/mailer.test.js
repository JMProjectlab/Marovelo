/* Tests de l'envoi des mails déposés dans `mail/` — voir ../mailer.js.
 *
 * Seule la partie pure (`optionsMail`) est testée ici : la construction des
 * options nodemailer à partir du document Firestore, sans réseau ni secret.
 * L'envoi lui-même (`envoyerMail`) est un déclencheur Firestore qui parle à
 * Gmail ; il se vérifie par une réservation réelle, pas par ce fichier.
 *
 *   node --test test/mailer.test.js     (depuis functions/)
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { optionsMail } = require('../mailer');

const FROM = '"Mar\'O Velo" <marovelo.location@gmail.com>';

test('construit les options à partir d\'un document complet', () => {
  const options = optionsMail(
    { to: 'marie@example.com', message: { subject: 'Confirmée', text: 'Bonjour', html: '<p>Bonjour</p>' } },
    { from: FROM }
  );
  assert.equal(options.from, FROM);
  assert.equal(options.to, 'marie@example.com');
  assert.equal(options.subject, 'Confirmée');
  assert.equal(options.text, 'Bonjour');
  assert.equal(options.html, '<p>Bonjour</p>');
});

test('accepte un message sans HTML', () => {
  const options = optionsMail(
    { to: 'marie@example.com', message: { subject: 'Confirmée', text: 'Bonjour' } },
    { from: FROM }
  );
  assert.equal(options.html, undefined);
});

test('refuse un document sans destinataire', () => {
  assert.throws(
    () => optionsMail({ message: { subject: 'Confirmée', text: 'Bonjour' } }, { from: FROM }),
    /destinataire/
  );
});

test('refuse un document sans sujet', () => {
  assert.throws(
    () => optionsMail({ to: 'marie@example.com', message: { text: 'Bonjour' } }, { from: FROM }),
    /sujet/
  );
});

test('refuse un message sans corps', () => {
  assert.throws(
    () => optionsMail({ to: 'marie@example.com', message: { subject: 'Confirmée' } }, { from: FROM }),
    /corps/
  );
});
