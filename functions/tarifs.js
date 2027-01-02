/* Grille tarifaire — copie serveur.
 *
 * ⚠️ TROISIÈME EXEMPLAIRE de la grille, après `web/js/data.js` (VB.BIKE) et
 * `Velobriere/Data/BikeCatalog.swift`. Toute évolution de tarif doit être
 * répercutée aux trois endroits.
 *
 * Pourquoi cette copie plutôt qu'une lecture du prix envoyé par le client :
 * la facture est une pièce comptable émise par le vendeur. Si le serveur
 * reprenait le `pricePerUnit` que le navigateur lui tend, n'importe qui
 * pourrait se faire établir une facture de 0 €. Le serveur recalcule donc les
 * lignes à partir de sa propre grille, et n'accepte du client que ce que les
 * règles Firestore figent déjà : la taille, les dates, la quantité.
 *
 * PAS DE TVA. Mar'O Velo est en franchise en base (article 293 B du CGI) :
 * aucun taux, aucune ligne de TVA, aucun total hors taxes. Les prix ci-dessous
 * sont nets et définitifs.
 */

'use strict';

/** Formules de location.
 *
 *  `billedDays` = jours facturés pour les options au jour (casque, panier).
 *
 *  `joursCouverts` = jours de CALENDRIER que la formule donne le droit
 *  d'immobiliser, bornes comprises. Les deux diffèrent, et ce n'est pas une
 *  incohérence : le week-end part le vendredi à 19 h et rend le dimanche à
 *  19 h, donc il occupe trois dates au calendrier (vendredi, samedi,
 *  dimanche) tout en ne facturant que deux journées d'option. C'est
 *  `joursCouverts` qui sert de garde-fou à la facturation — voir
 *  `lignesFacture`. */
const FORMULES = [
  { id: 'half-day', label: 'Demi-journée', billedDays: 1, joursCouverts: 1, price: 19, horaire: '9h – 13h', heureDepart: 9 },
  { id: 'day',      label: 'Journée',      billedDays: 1, joursCouverts: 1, price: 29, horaire: '9h – 19h', heureDepart: 9 },
  { id: 'weekend',  label: 'Week-end',     billedDays: 2, joursCouverts: 3, price: 59, horaire: 'Vendredi 19h au dimanche 19h', heureDepart: 19 },
  // La Semaine part à 9 h, comme les autres retraits de jour (décision du
  // 12/12/2026) — son libellé « 7 jours consécutifs » ne le dit pas.
  { id: 'week',     label: 'Semaine',      billedDays: 7, joursCouverts: 7, price: 139, horaire: '7 jours consécutifs', heureDepart: 9 },
  /*  `dureeLibre` : la seule formule dont la durée ne vient pas d'ici mais des
   *  dates de la réservation. `billedDays`, `joursCouverts` et `price` n'ont
   *  donc pas de valeur fixe : on les demande à `joursFactures`,
   *  `joursCouvertsDe` et `prixFormule`, qui sont les seuls points de lecture.
   *
   *  Ce que le serveur lit reste une donnée à lui : les dates viennent de
   *  `startDay` et `endDay`, que les règles Firestore figent à la création — le
   *  client ne peut donc pas s'acheter un palier en trichant sur la durée. Et
   *  une durée hors paliers ne rend pas un prix approché : elle ne rend rien,
   *  et la facture n'est pas émise.
   *
   *  Paliers donnés par le loueur, par mail le 01/01/2027. Ils remplacent la
   *  grille provisoire du même jour, qui interpolait entre 29 € la journée et
   *  139 € la semaine et tombait 8 à 15 € trop bas sur chaque palier : le site
   *  a vendu sous son prix pendant une journée. Écrits en clair des deux côtés
   *  pour qu'aucun arrondi ne puisse diverger. Miroir de `paliers`
   *  (web/js/data.js) et de `tiers` (BikeCatalog.swift).
   *
   *  Au septième jour le loueur confirme 139 €, donc la Semaine. Au-delà il
   *  annonce 15 € par jour : non ouvert à la réservation. */
  { id: 'libre',    label: 'Durée libre',  dureeLibre: true, joursMin: 2, joursMax: 6,
    paliers: { 2: 55, 3: 79, 4: 99, 5: 115, 6: 129 },
    horaire: 'De 2 à 6 jours, 9h – 19h', heureDepart: 9 }
];
// `horaire` est un texte d'affichage, recopié de `schedule` dans web/js/data.js.
// Il sert au mail de confirmation : le client doit savoir quand venir chercher
// son vélo.
// `heureDepart` est la donnée de calcul : l'heure, à Paris, où la location
// commence le jour du départ. La règle d'annulation à 48 heures se compte à
// partir de cet instant. Miroir de `departHour` (web/js/data.js) et de
// `departureHour` (BikeCatalog.swift).

/** Options facturées par vélo et par jour. L'antivol est inclus : il n'est pas
    une option et n'apparaît donc pas ici. */
const OPTIONS = [
  { id: 'casque', label: 'Casque', pricePerDay: 1 },
  { id: 'panier', label: 'Panier', pricePerDay: 1 }
];

/* Les deux tailles d'avant décembre 2026 restent listées : les
   réservations prises à cette époque doivent continuer de porter leur
   taille sur leur facture et sur leur avoir.

   `unique` y figure avec un libellé vide, et ce n'est pas un oubli :
   le parc n'a plus qu'une taille, donc il n'y a rien à mentionner. Sans
   cette entrée, `taille()` ne trouverait rien et la facturation
   retomberait sur le libellé du client — qui écrirait « Taille unique »
   sur chaque facture. */
/* Accessoires, QUATRIÈME copie du catalogue après `web/js/data.js`.
 *
 * Même raison que pour les formules : la facture est une pièce émise par
 * le vendeur, et le serveur ne reprend aucun montant du client. Il
 * recalcule depuis cette grille et n'accepte du navigateur que la liste
 * des identifiants demandés.
 *
 * `parVelo` dit comment la quantité se compte. Un panier se loue par
 * vélo, donc jours × nombre d'articles. Un porte-vélo s'attache à la
 * réservation entière : il ne se multiplie pas par les vélos. */
const ACCESSOIRES = [
  { id: 'panier-avant',    label: 'Panier avant',          pricePerDay: 1, parVelo: true },
  // Retiré du catalogue client le 31/12/2026 (le loueur n'en achètera pas).
  // Gardé ici pour refacturer une réservation prise avant cette date.
  { id: 'panier-arriere',  label: 'Panier arrière',        pricePerDay: 1, parVelo: true },
  { id: 'siege-yepp-maxi', label: 'Siège enfant',          pricePerDay: 4, parVelo: true },
  { id: 'siege-qibbel',    label: 'Siège grand enfant',    pricePerDay: 4, parVelo: true },
  { id: 'porte-velo',      label: 'Porte-vélo de voiture', pricePerDay: 2, parVelo: false }
];

const TAILLES = [
  { id: 'sm',     label: 'S / M' },
  { id: 'lxl',    label: 'L / XL' },
  { id: 'unique', label: '' }
];

const VELO = { name: 'Nakamura Crossover E' };

const LIVRAISON = { label: 'Livraison à domicile', fee: 10 };

/** Fenêtre de frais d'annulation, en HEURES avant l'heure de départ. Miroir de
    `VB.CANCELLATION` et de `CancellationPolicy`.

    Décision du 01/12/2026 : « plus de 48 heures avant le départ, remboursement
    intégral ». L'ancienne règle comptait en jours calendaires (« à plus de
    2 jours ») et donnait un résultat faux à la marge : pour un départ le samedi
    à 9 h, une annulation le jeudi à 8 h — 49 heures avant — tombait dans les
    frais. On compte désormais en heures, de l'instant d'annulation à l'instant
    de départ. */
const ANNULATION = { feeWindowHours: 48, feeRatio: 0.5 };

/** Mention obligatoire en franchise en base. Posée par la PR #24, reprise à
    l'identique : elle ne se réécrit pas ici. */
const MENTION_TVA = 'TVA non applicable, article 293 B du CGI.';

/** Retrouve la formule, par identifiant puis, à défaut, par libellé — les
    réservations créées avant l'ajout de `pricingOptionId` ne portent que le
    libellé. Renvoie `null` si rien ne correspond : mieux vaut refuser
    d'émettre que de facturer au hasard. */
function formule(id, label) {
  if (id) {
    const parId = FORMULES.find(f => f.id === id);
    if (parId) return parId;
  }
  if (label) {
    const parLabel = FORMULES.find(f => f.label === String(label).trim());
    if (parLabel) return parLabel;
  }
  return null;
}

/** Les dates qu'une formule autorise à immobiliser, pour la durée demandée.
    `null` si elle ne l'autorise pas. */
function joursCouvertsDe(f, joursDemandes) {
  if (!f.dureeLibre) return f.joursCouverts;
  return joursDemandes >= f.joursMin && joursDemandes <= f.joursMax ? joursDemandes : null;
}

/** Les jours facturés des options au jour, pour la durée demandée. */
function joursFactures(f, joursDemandes) {
  return f.dureeLibre ? joursDemandes : f.billedDays;
}

/** Le prix de la formule pour cette durée, ou `null` si elle n'est pas tarifée.
    Un `null` ne se remplace pas par une estimation : la facture est refusée. */
function prixFormule(f, joursDemandes) {
  if (!f.dureeLibre) return f.price;
  return Object.prototype.hasOwnProperty.call(f.paliers, joursDemandes)
    ? f.paliers[joursDemandes] : null;
}

function option(id) {
  return OPTIONS.find(o => o.id === id) || null;
}

/** Un accessoire connu du serveur, ou `null` : un identifiant inventé par
    le client ne devient pas une ligne de facture. */
function accessoire(id) {
  return ACCESSOIRES.find(a => a.id === id) || null;
}

function taille(id) {
  return TAILLES.find(t => t.id === id) || null;
}

const centimes = n => Math.round(n * 100) / 100;

module.exports = {
  FORMULES, OPTIONS, ACCESSOIRES, TAILLES, VELO, LIVRAISON, ANNULATION, MENTION_TVA,
  formule, option, accessoire, taille, centimes,
  joursCouvertsDe, joursFactures, prixFormule
};
