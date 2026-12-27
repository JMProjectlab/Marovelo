/* Construction des lignes de facture et d'avoir, côté serveur.
 *
 * Le client ne fournit plus de montants : il désigne une réservation. Le
 * serveur lit ce que les règles Firestore figent à la création (taille, dates,
 * quantité), lit dans `payload` le choix de formule et d'options, puis
 * recalcule chaque ligne à partir de sa propre grille (`tarifs.js`).
 *
 * PAS DE TVA : franchise en base, article 293 B du CGI. Aucun taux, aucune
 * ligne de TVA, aucun total hors taxes. Le total est le total.
 */

'use strict';

const T = require('./tarifs');

/** Libellé du moyen de paiement, repris à l'identique du client.
 *
 *  ⚠️ NE PAS FAIRE ÉVOLUER ICI. La facture affiche aujourd'hui « Réglé par
 *  Carte bancaire » pour un paiement SIMULÉ (référence `SIMU-…`). Le moyen de
 *  paiement réel n'est pas arrêté — SumUp Tap to Pay est retenu, mais le
 *  découpage acompte / solde ne l'est pas. Ce libellé se décidera avec le
 *  prestataire, pas ici.
 */
function libellePaiement(method) {
  if (method === 'applePay') return 'Apple Pay';
  if (method === 'card') return 'Carte bancaire';
  return null;
}

/** Référence de l'encaissement portée par la réservation.
 *
 *  C'est un POINTEUR, pas un montant. L'application n'enregistre pas les
 *  règlements : le prestataire de paiement le fait et fait foi pour l'argent.
 *  Ce champ ne sert qu'à retrouver l'encaissement chez lui.
 *
 *  Borné à 64 caractères imprimables : la valeur vient du client, elle finit
 *  sur une pièce comptable, elle ne doit pas pouvoir y faire passer n'importe
 *  quoi.
 */
function referencePaiement(payload) {
  const brut = payload && payload.paymentReference;
  if (typeof brut !== 'string') return null;
  const propre = brut.trim();
  if (!propre || propre.length > 64) return null;
  return /^[\x20-\x7E]+$/.test(propre) ? propre : null;
}

/** Lignes d'une facture de location.
 *  @throws {Error} si la formule est inconnue : on refuse d'émettre plutôt que
 *          de facturer un montant inventé.
 */
function lignesFacture(reservation) {
  const payload = reservation.payload || {};
  const quantite = Number(reservation.quantity);
  if (!Number.isInteger(quantite) || quantite < 1) {
    throw new Error('Quantité de vélos invalide sur la réservation.');
  }

  const f = T.formule(payload.pricingOptionId, payload.pricingLabel);
  if (!f) {
    throw new Error(
      "La formule de location de cette réservation n'est pas reconnue : "
      + 'facture non émise. Contactez le loueur.'
    );
  }

  const t = T.taille(reservation.variantId);
  const nomTaille = t ? t.label : (payload.variantLabel || '');

  const lignes = [{
    label: `Location ${T.VELO.name}${nomTaille ? ' ' + nomTaille : ''} — ${f.label}`,
    quantity: quantite,
    unitPrice: f.price
  }];

  // Options au jour et par vélo. On ne retient que des identifiants connus du
  // serveur : une option inventée par le client ne devient pas une ligne.
  const demandees = Array.isArray(payload.extras) ? payload.extras : [];
  for (const o of T.OPTIONS) {
    if (!demandees.some(x => x && x.id === o.id)) continue;
    lignes.push({
      label: `${o.label} (par jour et par vélo)`,
      quantity: f.billedDays * quantite,
      unitPrice: o.pricePerDay
    });
  }

  /* Accessoires. Le client envoie des identifiants et un nombre
     d'articles ; le serveur en déduit lui-même la quantité facturée à
     partir des jours de la formule, et le prix depuis sa propre grille.
     Un accessoire inconnu, ou un compte absurde, ne devient pas une
     ligne. */
  const accessoires = Array.isArray(payload.accessoires) ? payload.accessoires : [];
  for (const a of T.ACCESSOIRES) {
    const demande = accessoires.find(x => x && x.id === a.id);
    if (!demande) continue;
    const articles = Math.max(1, Math.min(quantite, Math.round(Number(demande.quantity) / f.billedDays) || 1));
    const nombre = a.parVelo ? articles : 1;
    lignes.push({
      label: a.parVelo ? `${a.label} (par jour et par vélo)` : `${a.label} (par jour)`,
      quantity: f.billedDays * nombre,
      unitPrice: a.pricePerDay
    });
  }

  if (payload.includesDelivery === true) {
    lignes.push({ label: T.LIVRAISON.label, quantity: 1, unitPrice: T.LIVRAISON.fee });
  }

  return lignes;
}

/** Lignes d'un avoir d'annulation.
 *  La ligne de frais retenus porte `quantity: 0` : elle s'affiche comme une
 *  note et n'entre pas dans le total remboursé — même convention que le client.
 */
function lignesAvoir(refund, fee, solde = 0) {
  const lignes = [{
    label: 'Remboursement — annulation de la réservation',
    quantity: 1,
    unitPrice: T.centimes(refund)
  }];
  if (solde > 0) {
    lignes.push({ label: 'Solde non réglé, annulé', quantity: 1, unitPrice: T.centimes(solde) });
  }
  if (fee > 0) {
    const montant = T.centimes(fee).toFixed(2).replace('.', ',') + ' €';
    lignes.push({
      label: `Frais d'annulation retenus (${Math.round(T.ANNULATION.feeRatio * 100)} %, annulation à `
        + `${T.ANNULATION.feeWindowHours} heures ou moins du départ) : ${montant} — non remboursés`,
      quantity: 0,
      unitPrice: 0
    });
  }
  return lignes;
}

/** Part réglée à la réservation : la totalité, ou un acompte de 30 %. Le
    montant est recalculé ici ; seul le CHOIX vient du client. Le paiement est
    encore simulé : avec Revolut, c'est lui qui fera foi. */
const PART_ACOMPTE = 0.3;
function montantVerse(payload, montant) {
  return payload && payload.paymentPlan === 'deposit'
    ? T.centimes(montant * PART_ACOMPTE) : montant;
}

function total(lignes) {
  return T.centimes(lignes.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
}

/** Instant UTC qui correspond à « jour `cle` (AAAA-MM-JJ), `heure` h, à Paris ».
 *
 *  Le décalage de Paris change deux fois par an (UTC+1 l'hiver, UTC+2 l'été).
 *  On part de l'heure lue comme si elle était UTC, on mesure le décalage de
 *  Paris à cet instant, et on le retranche. Les heures de départ (9 h, 19 h)
 *  ne tombent jamais dans le trou du changement d'heure, entre 2 h et 3 h.
 */
function instantParis(cle, heure) {
  const [a, m, j] = String(cle).split('-').map(Number);
  const naif = Date.UTC(a, m - 1, j, heure);
  return new Date(naif - decalageParis(new Date(naif)));
}

/** Décalage de Paris sur UTC, en millisecondes, à l'instant donné. */
function decalageParis(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(date);
  const v = type => Number(parts.find(p => p.type === type).value);
  const local = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second'));
  return local - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant de départ d'une réservation : sa date de début, à l'heure de départ
 *  de sa formule. La formule est relue dans la grille du serveur, jamais
 *  prise dans une heure envoyée par le client.
 *  @throws {Error} si la formule est inconnue. */
function instantDepart(reservation) {
  const payload = reservation.payload || {};
  const f = T.formule(payload.pricingOptionId, payload.pricingLabel);
  if (!f) throw new Error('formule inconnue : heure de départ introuvable');
  return instantParis(reservation.startDay, f.heureDepart);
}

/** Palier d'annulation, calculé sur l'horloge du serveur, en heures.
 *  - départ atteint ou passé : 'started' (aucun remboursement) ;
 *  - 48 heures ou moins avant le départ : 'partial' (50 % retenus) ;
 *  - plus de 48 heures avant : 'free'.
 *  Miroir de `VB.cancellationTier` et de `CancellationPolicy`. */
function palierAnnulation(depart, maintenant) {
  const reste = depart.getTime() - maintenant.getTime();
  if (reste <= 0) return 'started';
  if (reste <= T.ANNULATION.feeWindowHours * 3600000) return 'partial';
  return 'free';
}

/** Frais retenus et montant remboursé, à partir du total de la facture
 *  déjà émise — jamais d'un montant envoyé par le client. */
function fraisEtRemboursement(montantFacture, depart, maintenant, verse = montantFacture) {
  const palier = palierAnnulation(depart, maintenant);
  const ratio = palier === 'started' ? 1 : palier === 'partial' ? T.ANNULATION.feeRatio : 0;
  // Avec un acompte : la retenue ne dépasse pas ce qui a été versé, et
  // l'avoir (`credit`) annule aussi le solde non réglé.
  const fee = T.centimes(Math.min(montantFacture * ratio, verse));
  return { palier, fee, refund: T.centimes(verse - fee), credit: T.centimes(montantFacture - fee) };
}

module.exports = {
  libellePaiement, referencePaiement, lignesFacture, lignesAvoir, total,
  palierAnnulation, fraisEtRemboursement, instantParis, instantDepart, montantVerse
};
