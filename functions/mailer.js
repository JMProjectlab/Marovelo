/* Envoi des mails déposés dans `mail/` — remplace l'extension Trigger Email.
 *
 * POURQUOI PAS L'EXTENSION. `firestore-send-email` est le format que
 * `confirmation.js` produit déjà (`{ to, message: { subject, text, html } }`),
 * mais Firebase arrête tout le système d'extensions le 31 mars 2027 : plus
 * moyen d'en installer ni d'en modifier après cette date. L'écrire ici, une
 * fois, évite une migration à refaire dans trois mois.
 *
 * CE QUE CE FICHIER NE CHANGE PAS. Le contrat de la collection `mail` reste
 * identique : `emettreFacture` continue à déposer le même document, sans rien
 * savoir de qui le lit. Cette fonction est un second déclencheur Firestore,
 * pas un changement du premier.
 *
 * LES IDENTIFIANTS SMTP ne sont pas dans ce dépôt. `SMTP_USER` et `SMTP_PASS`
 * sont deux secrets Firebase (Secret Manager), posés à la main par Jimmy :
 *
 *   firebase functions:secrets:set SMTP_USER
 *   firebase functions:secrets:set SMTP_PASS
 *
 * `SMTP_USER` est l'adresse Gmail de l'activité (`marovelo.location@gmail.com`).
 * `SMTP_PASS` est un MOT DE PASSE D'APPLICATION Google — pas le mot de passe du
 * compte — qui exige la validation en deux étapes activée sur ce compte
 * (myaccount.google.com/apppasswords). Voir functions/README.md.
 */

'use strict';

const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { Timestamp } = require('firebase-admin/firestore');
const nodemailer = require('nodemailer');

const VENDEUR = require('./vendeur');

const SMTP_USER = defineSecret('SMTP_USER');
const SMTP_PASS = defineSecret('SMTP_PASS');

/** Du document Firestore vers les options `nodemailer`. Pure : ni réseau, ni
 *  secret, donc testable sans émulateur.
 *  @throws {Error} si le document ne porte pas de quoi envoyer un message. */
function optionsMail(data, { from }) {
  const to = data && typeof data.to === 'string' ? data.to.trim() : '';
  const message = (data && data.message) || {};
  const subject = typeof message.subject === 'string' ? message.subject : '';
  if (!to) throw new Error('destinataire manquant');
  if (!subject) throw new Error('sujet manquant');
  if (!message.text && !message.html) throw new Error('corps du message manquant');

  return {
    from,
    to,
    subject,
    text: message.text || undefined,
    html: message.html || undefined
  };
}

/** Un transporteur SMTP Gmail. Isolé pour qu'un test puisse en injecter un
 *  autre sans toucher au vrai réseau. */
function creerTransporteur({ user, pass }) {
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass }
  });
}

exports.optionsMail = optionsMail;

/** Déclenché à la création de tout document `mail/{mailId}`. Mêmes plafonds
 *  que les fonctions de facturation — voir leur commentaire dans `index.js`. */
exports.envoyerMail = onDocumentCreated(
  { document: 'mail/{mailId}', region: 'europe-west1', maxInstances: 5, secrets: [SMTP_USER, SMTP_PASS] },
  async event => {
    const snap = event.data;
    if (!snap) return;

    const user = SMTP_USER.value();
    const from = `"${VENDEUR.nom}" <${user}>`;

    let options;
    try {
      options = optionsMail(snap.data(), { from });
    } catch (e) {
      console.error('[mailer] document mal formé', snap.ref.path, e.message);
      await snap.ref.update({ delivery: { state: 'ERROR', error: e.message, erreurLe: Timestamp.now() } });
      return;
    }

    const transporteur = creerTransporteur({ user, pass: SMTP_PASS.value() });
    try {
      const info = await transporteur.sendMail(options);
      await snap.ref.update({
        delivery: { state: 'SUCCESS', messageId: info.messageId, envoyeLe: Timestamp.now() }
      });
    } catch (e) {
      console.error('[mailer] envoi échoué', snap.ref.path, e.message);
      await snap.ref.update({ delivery: { state: 'ERROR', error: e.message, erreurLe: Timestamp.now() } });
    }
  }
);
