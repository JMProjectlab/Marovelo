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
 *  ⚠️ NE PAS FAIRE ÉVOLUER ICI. La facture affiche « Réglé par Carte
 *  bancaire », que l'encaissement soit simulé (référence `SIMU-…`) ou passé
 *  par Revolut. Le prestataire est arrêté depuis le 27/12/2026 — Revolut, voir
 *  `functions/paiement.js` — mais le libellé exact se décidera sur une vraie
 *  pièce, avec le prestataire, pas ici.
 */
function libellePaiement(method) {
  if (method === 'applePay') return 'Apple Pay';
  if (method === 'card') return 'Carte bancaire';
  return null;
}

/** Nombre de dates au calendrier qu'une réservation immobilise, bornes
 *  comprises : du 14 au 14 fait un jour, du 14 au 21 en fait huit.
 *
 *  Les deux bornes sont des chaînes `AAAA-MM-JJ`, figées par les règles
 *  Firestore à la création. On les lit en UTC : il n'est question ici que
 *  d'arithmétique de dates, aucun fuseau n'intervient.
 *
 *  @returns {number|null} `null` si une borne est absente ou malformée.
 */
function joursImmobilises(startDay, endDay) {
  const JOUR = 24 * 60 * 60 * 1000;
  const valide = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!valide(startDay) || !valide(endDay)) return null;

  const debut = Date.parse(`${startDay}T00:00:00Z`);
  const fin = Date.parse(`${endDay}T00:00:00Z`);
  if (!Number.isFinite(debut) || !Number.isFinite(fin) || fin < debut) return null;

  return Math.round((fin - debut) / JOUR) + 1;
}

/** Lignes d'une facture de location.
 *  @throws {Error} si la formule est inconnue : on refuse d'émettre plutôt que
 *          de facturer un montant inventé.
 *  @throws {Error} si la formule ne couvre pas les dates immobilisées : même
 *          raison, le montant serait faux.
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

  /* LA FORMULE DOIT COUVRIR LES DATES, et c'est le serveur qui en juge.
   *
   *  Les règles Firestore figent `startDay` et `endDay`, mais laissent le
   *  client écrire `payload` — donc la formule. Rien, jusqu'ici, ne recoupait
   *  les deux : une réservation du 14 au 21 juillet déclarée « Demi-journée »
   *  bloquait huit dates au compteur de disponibilité et se facturait 19 €.
   *  `creerPaiement` calculant le montant à encaisser avec cette même
   *  fonction, l'encaissement collait à la facture : toute la chaîne était
   *  cohérente, et fausse.
   *
   *  La borne est volontairement d'un seul côté. Immobiliser MOINS de jours
   *  que la formule n'en couvre reste permis : un client qui paie la semaine
   *  et rend le vélo au bout de trois jours fait ce qu'il veut de ce qu'il a
   *  payé. C'est l'inverse — prendre plus que ce qu'on paie — qui est refusé.
   *
   *  Sans dates exploitables, on refuse aussi : une réservation sans bornes
   *  n'a pas pu naître des règles, et une pièce comptable ne s'émet pas sur
   *  une donnée qu'on ne sait pas lire. */
  const immobilises = joursImmobilises(reservation.startDay, reservation.endDay);
  if (immobilises === null) {
    throw new Error(
      "Les dates de cette réservation sont illisibles : facture non émise. "
      + 'Contactez le loueur.'
    );
  }
  /* La Durée libre prend sa durée dans ces mêmes dates, et son prix dans un
   *  palier. Deux conséquences ici : `joursCouverts` devient la durée demandée
   *  tant qu'elle reste dans les bornes, et une durée hors bornes n'a pas de
   *  prix — donc pas de facture. `prixFormule` rend `null` plutôt qu'un montant
   *  approché, et ce `null` est refusé juste après : le serveur ne facture que
   *  ce que sa propre grille sait chiffrer. */
  const couverts = T.joursCouvertsDe(f, immobilises);
  if (couverts === null || immobilises > couverts) {
    throw new Error(
      f.dureeLibre
        ? `La formule « ${f.label} » va de ${f.joursMin} à ${f.joursMax} jours, `
          + `or cette réservation en immobilise ${immobilises} : facture non émise. `
          + 'Choisissez la formule qui correspond à vos dates, ou contactez le loueur.'
        : `La formule « ${f.label} » couvre ${f.joursCouverts} `
          + `jour${f.joursCouverts > 1 ? 's' : ''}, or cette réservation en `
          + `immobilise ${immobilises} : facture non émise. Choisissez la formule `
          + 'qui correspond à vos dates, ou contactez le loueur.'
    );
  }

  const joursFactures = T.joursFactures(f, immobilises);
  const prixFormule = T.prixFormule(f, immobilises);
  if (prixFormule === null) {
    throw new Error(
      `La formule « ${f.label} » n'a pas de tarif pour ${immobilises} jours : `
      + 'facture non émise. Contactez le loueur.'
    );
  }

  const t = T.taille(reservation.variantId);
  const nomTaille = t ? t.label : (payload.variantLabel || '');

  const lignes = [{
    label: `Location ${T.VELO.name}${nomTaille ? ' ' + nomTaille : ''} — ${f.label}`,
    quantity: quantite,
    unitPrice: prixFormule
  }];

  // Options au jour et par vélo. On ne retient que des identifiants connus du
  // serveur : une option inventée par le client ne devient pas une ligne.
  const demandees = Array.isArray(payload.extras) ? payload.extras : [];
  for (const o of T.OPTIONS) {
    if (!demandees.some(x => x && x.id === o.id)) continue;
    lignes.push({
      label: `${o.label} (par jour et par vélo)`,
      quantity: joursFactures * quantite,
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
    const articles = Math.max(1, Math.min(quantite, Math.round(Number(demande.quantity) / joursFactures) || 1));
    const nombre = a.parVelo ? articles : 1;
    lignes.push({
      label: a.parVelo ? `${a.label} (par jour et par vélo)` : `${a.label} (par jour)`,
      quantity: joursFactures * nombre,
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
    montant est recalculé ici ; seul le CHOIX vient du client. Ce qui a
    réellement été encaissé se lit dans `paiements/`. */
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
  libellePaiement, joursImmobilises, lignesFacture, lignesAvoir, total,
  palierAnnulation, fraisEtRemboursement, instantParis, instantDepart, montantVerse
};
