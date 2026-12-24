/* Le mail de confirmation de réservation.
 *
 * POURQUOI. Article L221-13 du Code de la consommation : un contrat conclu à
 * distance doit être confirmé au consommateur sur un SUPPORT DURABLE, au plus
 * tard avant le début de la prestation. Un e-mail en est un — la directive
 * 2011/83/UE, considérant 23, cite expressément les courriers électroniques.
 * Jusqu'ici, le site n'envoyait rien.
 *
 * QUAND. Au paiement : c'est là que le contrat est formé (CGL, article 2), et
 * c'est là que `emettreFacture` tourne déjà, côté serveur. Le message est
 * déposé dans la MÊME transaction que la facture. Conséquence : le client ne
 * peut pas sauter l'étape — une obligation légale ne doit pas dépendre de ce
 * que le navigateur pense à appeler.
 *
 * COMMENT. Ce module ne fait que CONSTRUIRE le message. Il est pur : aucun
 * réseau, aucun état, donc il se teste. L'envoi est délégué à l'extension
 * Firebase « Trigger Email » (`firestore-send-email`), qui expédie chaque
 * document créé dans la collection `mail` par SMTP. Le format du document est
 * le sien : `{ to, message: { subject, text, html } }`. Pas une ligne de code
 * d'envoi ici, et aucune clé dans le dépôt : les identifiants SMTP vont dans
 * le Secret Manager à l'installation de l'extension.
 *
 * CE QUI N'Y EST PAS, et qui n'est pas tranché : la clause de rétractation
 * (les CGL portent encore « [À COMPLÉTER] » à l'article 8). Le mail n'affirme
 * donc rien sur la rétractation. Voir functions/README.md.
 *
 * PAS DE TVA : franchise en base, article 293 B du CGI.
 */

'use strict';

const T = require('./tarifs');
const VENDEUR = require('./vendeur');
const A = require('./acompte');

/** Un message qui contient ce marqueur n'est jamais produit : il partirait
    chez un client avec un trou béant au milieu. */
const MARQUEUR_A_COMPLETER = '[À COMPLÉTER';

/* ---------- Outils ---------- */

function echapper(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/** Même expression que `VB.isValidEmail` côté web. Refuse en plus les retours
    à la ligne : une adresse finit dans un en-tête de mail, et un saut de ligne
    y permettrait d'injecter des destinataires. */
function emailValide(e) {
  if (typeof e !== 'string') return false;
  const v = e.trim();
  if (!v || v.length > 254 || /[\r\n]/.test(v)) return false;
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/.test(v);
}

const eur = n => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n);

/** « 2027-02-13 » → « samedi 13 février 2027 », en heure de Paris. Midi UTC
    pour qu'aucun décalage horaire ne fasse glisser la date d'un jour. */
function jourLong(cle) {
  const [a, m, j] = String(cle).split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(new Date(Date.UTC(a, m - 1, j, 12)));
}

/* ---------- Le contenu ---------- */

/** Les conditions d'annulation, telles que l'application les APPLIQUE.
 *
 *  Écrites à partir de `T.ANNULATION`, la même constante que le calcul du
 *  remboursement : le texte promis au client ne peut pas diverger de la règle
 *  exécutée. Les délais se comptent en heures, jusqu'à l'heure de départ de la
 *  formule (`heureDepart`). */
function conditionsAnnulation() {
  const h = T.ANNULATION.feeWindowHours;
  const pct = Math.round(T.ANNULATION.feeRatio * 100);
  return [
    `Annulation plus de ${h} heures avant l'heure de départ : remboursement intégral.`,
    `Annulation ${h} heures ou moins avant l'heure de départ : ${pct} % du montant sont retenus.`,
    "Après l'heure de départ, la location est commencée : aucun remboursement.",
    "Le remboursement est effectué sur le moyen de paiement d'origine."
  ];
}

/**
 * Construit le document à déposer dans `mail/`.
 *
 * Les lignes et le total viennent de la FACTURE qui vient d'être émise —
 * recalculées par le serveur depuis sa grille — et non de ce que le
 * navigateur a envoyé. Le mail ne peut donc pas annoncer un autre montant que
 * la facture.
 *
 * @throws {Error} si l'adresse du client est invalide, ou si le message
 *         contiendrait un marqueur « [À COMPLÉTER ». L'appelant n'émet alors
 *         pas de mail, mais émet quand même la facture : le paiement a eu lieu.
 */
function messageConfirmation({ reservation, facture, lignesLocation = null, vendeur = VENDEUR }) {
  const p = (reservation && reservation.payload) || {};
  const to = typeof p.email === 'string' ? p.email.trim() : '';
  if (!emailValide(to)) {
    throw new Error("adresse e-mail du client invalide");
  }

  const f = T.formule(p.pricingOptionId, p.pricingLabel);
  const taille = T.taille(reservation.variantId);
  const prenom = (p.firstName || '').trim();
  const quantite = Number(reservation.quantity) || 0;
  // Avec l'acompte, la facture ne porte que la somme encaissée. Le décompte
  // détaillé de la location vient alors de `lignesLocation` — recalculé par
  // le serveur, comme la facture — et le mail dit ce qui est payé et ce qui
  // reste. Sans `lignesLocation` (facture unique d'avant l'acompte), le mail
  // garde sa forme d'origine.
  const avecAcompte = Array.isArray(lignesLocation);
  const lignes = avecAcompte ? lignesLocation
    : (Array.isArray(facture && facture.lines) ? facture.lines : []);
  const total = Number(facture && facture.total) || 0;
  let reglement;
  if (avecAcompte) {
    const d = A.decoupage(lignes.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
    reglement = [
      `Prix total de la location : ${eur(d.total)}`,
      `Acompte payé ce jour (${A.TAUX_ACOMPTE_POURCENT} %) : ${eur(total)}`,
      `Solde à régler à la remise du vélo : ${eur(d.total - total)}`
    ];
  } else {
    reglement = [`Total payé : ${eur(total)}`];
  }

  const location = [
    `${T.VELO.name}${taille ? ' — taille ' + taille.label : ''}`,
    f ? `Formule : ${f.label} (${f.horaire})` : `Formule : ${p.pricingLabel || ''}`,
    `Du ${jourLong(reservation.startDay)} au ${jourLong(reservation.endDay)}`,
    `${quantite} vélo${quantite > 1 ? 's' : ''}`
  ];
  if (p.includesDelivery === true) location.push('Livraison à domicile');

  const montant = lignes
    .filter(l => l.quantity > 0)
    .map(l => `${l.label} : ${l.quantity > 1 ? l.quantity + ' × ' + eur(l.unitPrice) + ' = ' : ''}${eur(l.unitPrice * l.quantity)}`);

  const loueur = [
    vendeur.nom,
    vendeur.adresse,
    vendeur.codePostalVille,
    `Téléphone : ${vendeur.telephone}`
  ];
  if (vendeur.formeJuridique) loueur.push(vendeur.formeJuridique);
  if (vendeur.siret) loueur.push(`SIRET : ${vendeur.siret}`);

  const annulation = conditionsAnnulation();
  const debut = jourLong(reservation.startDay);

  const subject = `Votre réservation ${vendeur.nom} est confirmée — ${debut}`;

  // ---------- Texte brut : le format qui s'affiche partout ----------
  const text = [
    prenom ? `Bonjour ${prenom},` : 'Bonjour,',
    '',
    'Votre réservation est confirmée. Ce message vaut confirmation de votre contrat de location : conservez-le.',
    '',
    'VOTRE LOCATION',
    ...location,
    '',
    'MONTANT',
    ...montant,
    ...reglement,
    T.MENTION_TVA,
    facture && facture.number ? `Facture n° ${facture.number}` : null,
    '',
    "CONDITIONS D'ANNULATION",
    ...annulation.map(l => `- ${l}`),
    '',
    'LE LOUEUR',
    ...loueur,
    '',
    `Conditions générales de location : ${vendeur.siteUrl}`
  ].filter(l => l !== null).join('\n');

  // ---------- HTML : tout est échappé, rien n'est interprété ----------
  const para = xs => xs.map(echapper).join('<br>');
  const section = (titre, corps) =>
    `<h2 style="font-size:15px;margin:22px 0 6px;color:#012A2B;">${echapper(titre)}</h2><p style="margin:0;line-height:1.5;">${corps}</p>`;
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1d2b2b;max-width:560px;">',
    `<p>${echapper(prenom ? `Bonjour ${prenom},` : 'Bonjour,')}</p>`,
    '<p><strong>Votre réservation est confirmée.</strong> Ce message vaut confirmation de votre contrat de location : conservez-le.</p>',
    section('Votre location', para(location)),
    section('Montant', para([...montant, ...reglement, T.MENTION_TVA,
      ...(facture && facture.number ? [`Facture n° ${facture.number}`] : [])])),
    section("Conditions d'annulation", para(annulation)),
    section('Le loueur', para(loueur)),
    `<p style="margin-top:22px;">Conditions générales de location : <a href="${echapper(vendeur.siteUrl)}">${echapper(vendeur.siteUrl)}</a></p>`,
    '</div>'
  ].join('\n');

  for (const morceau of [subject, text, html]) {
    if (morceau.includes(MARQUEUR_A_COMPLETER)) {
      throw new Error('le message contiendrait un « [À COMPLÉTER »');
    }
  }

  return { to, message: { subject, text, html } };
}

module.exports = { messageConfirmation, emailValide, conditionsAnnulation, echapper, jourLong };
