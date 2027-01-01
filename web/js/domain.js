/* Logique métier : dates, disponibilité, tarifs, annulation, facturation.
   Miroir de CancellationPolicy.swift, ReservationStore.swift et InvoiceStore.swift. */

window.VB = window.VB || {};

/* ---------- Dates ---------- */

VB.startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
VB.addDays = (d, n) => { const x = VB.startOfDay(d); x.setDate(x.getDate() + n); return x; };
VB.sameDay = (a, b) => VB.startOfDay(a).getTime() === VB.startOfDay(b).getTime();

VB.toISO = d => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};
VB.fromISO = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

VB.capitalize = s => s.charAt(0).toUpperCase() + s.slice(1);
VB.formatShort = d => VB.capitalize(new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(d));
VB.formatLong = d => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
VB.formatDate = d => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
VB.formatEUR = n => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
VB.round2 = n => Math.round(n * 100) / 100;

/* ---------- Disponibilité ----------
   Le stock est suivi PAR VARIANTE : avec plusieurs tailles, réserver l'une ne
   réduit pas le stock de l'autre. `variantId` omis = toutes variantes
   confondues (vue d'ensemble).

   Depuis décembre 2026 le parc n'a qu'une variante, donc un seul compteur. */

VB.variantById = id => VB.BIKE.variants.find(v => v.id === id) || VB.BIKE.variants[0];

/* Y a-t-il une taille à choisir ? Tant que le parc est homogène, l'interface
   n'en parle pas du tout : ni sélecteur, ni ligne « Taille » dans les résumés,
   ni mention dans les récapitulatifs. Faire entrer une deuxième taille dans
   `VB.BIKE.variants` suffit à tout faire réapparaître — rien n'est supprimé,
   tout est mis en veille. */
/* ---------- Accessoires ----------
 *
 * Une réservation n'est pas plate : chaque vélo loué porte sa propre
 * combinaison. `draft.lignes` en tient une par vélo, et c'est elle qui
 * décide des compteurs à décrémenter.
 */

VB.accessoireById = id => VB.ACCESSOIRES.find(a => a.id === id) || null;

VB.accessoiresDe = emplacement => VB.ACCESSOIRES.filter(a => a.emplacement === emplacement);

/** Une ligne neuve : un vélo sans rien dessus. */
VB.ligneVide = () => ({ avant: null, arriere: null });

/** Aligne le nombre de lignes sur le nombre de vélos, sans perdre les
    combinaisons déjà choisies. */
VB.ajusterLignes = draft => {
  if (!Array.isArray(draft.lignes)) draft.lignes = [];
  while (draft.lignes.length < draft.quantity) draft.lignes.push(VB.ligneVide());
  while (draft.lignes.length > draft.quantity) draft.lignes.pop();
  if (draft.ligneActive == null || draft.ligneActive >= draft.lignes.length) draft.ligneActive = 0;
  return draft.lignes;
};

/** Combien d'exemplaires d'un accessoire cette réservation demande déjà,
    en excluant éventuellement une ligne — celle qu'on est en train de
    configurer. C'est la règle qu'on oublie : avec un seul siège au parc,
    le poser sur le vélo 1 l'interdit sur les vélos 2 à 4, sans qu'aucun
    autre client ne soit en cause. */
VB.demandeInterne = (draft, id, saufLigne) => {
  let n = 0;
  (draft.lignes || []).forEach((l, i) => {
    if (i === saufLigne) return;
    if (l.avant === id || l.arriere === id) n++;
  });
  if (id === 'porte-velo' && draft.porteVelo && saufLigne !== -1) n++;
  return n;
};

/** Ce qui reste d'un accessoire sur la période, une fois retiré ce que
    les autres clients ont pris ET ce que la réservation en cours a déjà
    posé sur ses autres vélos. */
VB.accessoireDisponible = (draft, id, saufLigne) => {
  const a = VB.accessoireById(id);
  if (!a) return 0;
  const auParc = a.compteur
    ? VB.availableRange(draft.start, draft.end, id)
    : a.units;
  return auParc - VB.demandeInterne(draft, id, saufLigne);
};

/** Les ressources rares à décrémenter pour cette réservation, vélos
    compris. C'est exactement ce que la transaction Firestore doit
    réussir ou refuser d'un bloc. */
VB.ressourcesDe = draft => {
  const compte = {};
  const ajoute = (id, n) => { compte[id] = (compte[id] || 0) + n; };
  ajoute(draft.variantId, draft.quantity);
  for (const l of (draft.lignes || [])) {
    for (const id of [l.avant, l.arriere]) {
      const a = id && VB.accessoireById(id);
      if (a && a.compteur) ajoute(id, 1);
    }
  }
  if (draft.porteVelo) ajoute('porte-velo', 1);
  return Object.keys(compte).map(id => ({ id, quantity: compte[id] }));
};

/** Les lignes facturables, accessoires de vélo et de réservation
    confondus : le client paie une ligne par article, pas une par vélo. */
VB.accessoiresFactures = draft => {
  const compte = {};
  for (const l of (draft.lignes || []))
    for (const id of [l.avant, l.arriere]) if (id) compte[id] = (compte[id] || 0) + 1;
  if (draft.porteVelo) compte['porte-velo'] = 1;

  const jours = VB.joursFactures(VB.currentOption(draft), VB.joursDuBrouillon(draft));
  return Object.keys(compte).map(id => {
    const a = VB.accessoireById(id);
    // Le porte-vélo est au jour mais pour la réservation entière : il ne
    // se multiplie pas par le nombre de vélos, contrairement aux autres.
    const quantity = jours * compte[id];
    return { id, label: a.label, quantity, unitPrice: a.pricePerDay,
             total: VB.round2(quantity * a.pricePerDay) };
  });
};

/** Les sièges choisis qui réclament un casque enfant que le parc n'a
    pas. Tant que la liste n'est pas vide, on le dit au client. */
VB.casquesManquants = draft => {
  const manque = [];
  for (const l of (draft.lignes || []))
    for (const id of [l.avant, l.arriere]) {
      const a = id && VB.accessoireById(id);
      if (a && a.casque && !VB.CASQUES_ENFANT.includes(a.casque) && !manque.includes(a.label))
        manque.push(a.label);
    }
  return manque;
};

VB.hasSizeChoice = () => VB.BIKE.variants.length > 1;

/* Faut-il afficher la taille d'une réservation déjà passée ? Oui si le parc a
   plusieurs tailles, et oui aussi pour une réservation prise AVANT que le parc
   devienne homogène : elle porte encore « S / M » ou « L / XL », et masquer
   cette ligne réécrirait l'histoire du client. Non dans le cas courant. */
VB.showSizeOf = r =>
  !!r.variantLabel && (VB.hasSizeChoice() || r.variantId !== VB.BIKE.variants[0].id);

/* `id` désigne indifféremment une variante de vélo ou un accessoire rare :
   les deux se comptent de la même façon, et c'est volontaire. Un siège
   enfant est une ressource du parc exactement comme un vélo, et tout ce
   qui vaut pour l'un doit valoir pour l'autre — sans quoi on retombe sur
   la double réservation. */
VB.unitsFor = id => {
  const a = VB.accessoireById ? VB.accessoireById(id) : null;
  if (a) return a.units;
  return id ? VB.variantById(id).units : VB.BIKE.totalUnits;
};

VB.reservedQuantity = (day, id) => {
  const d = VB.startOfDay(day).getTime();
  const accessoire = VB.accessoireById ? VB.accessoireById(id) : null;

  return VB.state.reservations
    .filter(r => r.status !== 'cancelled')
    .filter(r => VB.startOfDay(r.start).getTime() <= d && d <= VB.startOfDay(r.end).getTime())
    .reduce((sum, r) => {
      if (accessoire) {
        // Ce qu'une réservation immobilise est écrit dans `ressources`.
        const pris = (r.ressources || []).find(x => x && x.id === id);
        return sum + (pris ? Number(pris.quantity) || 0 : 0);
      }
      if (id && r.variantId !== id) return sum;
      return sum + r.quantity;
    }, 0);
};

VB.availableOn = (day, variantId) =>
  Math.max(0, VB.unitsFor(variantId) - VB.reservedQuantity(day, variantId));

/** Disponibilité minimale sur la période : le jour le plus chargé fait foi. */
VB.availableRange = (start, end, variantId) => {
  let d = VB.startOfDay(start);
  const last = VB.startOfDay(end);
  if (d > last) return VB.availableOn(d, variantId);
  let min = Infinity;
  while (d <= last) {
    min = Math.min(min, VB.availableOn(d, variantId));
    d = VB.addDays(d, 1);
  }
  return min;
};

VB.levelFor = (n, total) => (n <= 0 ? 'full' : n < total ? 'limited' : 'good');

/* ---------- Annulation ----------
   Les délais se comptent en HEURES, jusqu'à l'instant de départ : la date de
   début de la location, à l'heure de départ de sa formule (`departHour`), à Paris.
   Plus de 48 heures avant le départ : sans frais.
   48 heures ou moins avant le départ : 50 % retenus.
   Heure de départ atteinte : location commencée, aucun remboursement.
   Miroir de `functions/facturation.js` (qui fait foi pour l'avoir) et de
   CancellationPolicy.swift. */

VB.CANCELLATION = { feeWindowHours: 48, feeRatio: 0.5 };

/* Décalage de Paris sur UTC, en millisecondes, à l'instant donné. Le calcul se
   fait à l'heure de Paris quel que soit le fuseau du navigateur : la location
   commence à Saint-Lyphard. */
VB.parisOffset = date => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(date);
  const v = type => Number(parts.find(p => p.type === type).value);
  const local = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second'));
  return local - Math.floor(date.getTime() / 1000) * 1000;
};

/* Instant « jour `day` (date calendaire), `hour` h, à Paris ». */
VB.parisInstant = (day, hour) => {
  const naive = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), hour);
  return new Date(naive - VB.parisOffset(new Date(naive)));
};

/* Heure de départ de la formule d'une réservation. Retrouvée par identifiant,
   puis par libellé pour les réservations antérieures à `pricingOptionId`. */
VB.departHourFor = r => {
  const options = VB.BIKE.pricingOptions;
  const o = options.find(x => x.id === r.pricingOptionId)
    || options.find(x => x.label === r.pricingLabel);
  // Formule inconnue : 9 h, l'heure d'ouverture. Le serveur, lui, refuse
  // d'émettre l'avoir sans formule — c'est lui qui fait foi pour l'argent.
  return o ? o.departHour : 9;
};

VB.departureInstant = r => VB.parisInstant(r.start, VB.departHourFor(r));

VB.formatDeparture = departure => {
  const jour = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long'
  }).format(departure);
  const heure = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', hour: 'numeric', hourCycle: 'h23'
  }).format(departure).replace(/\D/g, '');
  return `${jour} à ${Number(heure)} h`;
};

VB.msUntilDeparture = (departure, now = new Date()) => departure.getTime() - now.getTime();

VB.hasStarted = (departure, now) => VB.msUntilDeparture(departure, now) <= 0;

VB.cancellationTier = (departure, now) => {
  const ms = VB.msUntilDeparture(departure, now);
  if (ms <= 0) return 'started';
  if (ms <= VB.CANCELLATION.feeWindowHours * 3600000) return 'partial';
  return 'free';
};

VB.tierRatio = tier => (tier === 'started' ? 1 : tier === 'partial' ? VB.CANCELLATION.feeRatio : 0);
VB.feePercent = () => Math.round(VB.CANCELLATION.feeRatio * 100);
VB.incursCancellationFee = departure => VB.cancellationTier(departure) !== 'free';
// La retenue se calcule sur le total, sans jamais dépasser ce qui a été versé
// (`paid`) : avec un acompte, on ne réclame pas le solde.
VB.cancellationFee = (amount, departure, paid = amount) =>
  VB.round2(Math.min(amount * VB.tierRatio(VB.cancellationTier(departure)), paid));
VB.cancellationRefund = (amount, departure, paid = amount) =>
  VB.round2(paid - VB.cancellationFee(amount, departure, paid));

/* ---------- Acompte ---------- */
VB.DEPOSIT_RATIO = 0.3;
VB.dueNow = (total, plan) => (plan === 'deposit' ? VB.round2(total * VB.DEPOSIT_RATIO) : total);
/** Les réservations antérieures à l'acompte ont été payées en entier. */
VB.amountPaid = r => r.amountPaid ?? r.totalPrice;
VB.balanceDue = r => VB.round2(r.totalPrice - VB.amountPaid(r));

VB.cancellationNoticeTitle = departure => {
  switch (VB.cancellationTier(departure)) {
    case 'started': return 'Location en cours';
    case 'partial': return `Départ dans moins de ${VB.CANCELLATION.feeWindowHours} heures`;
    default: return `Départ ${VB.formatDeparture(departure)}`;
  }
};

VB.cancellationNoticeBody = (amount, departure, paid = amount) => {
  switch (VB.cancellationTier(departure)) {
    case 'started':
      return "La location a commencé : elle ne peut plus être remboursée. Une annulation ne donnera lieu à aucun remboursement.";
    case 'partial':
      return `Votre location débute ${VB.formatDeparture(departure)}. Vous êtes dans la période de frais d'annulation : toute annulation entraîne une retenue de ${VB.feePercent()} %, soit ${VB.formatEUR(VB.cancellationFee(amount, departure, paid))} (dans la limite des sommes versées).`;
    default:
      return "L'annulation est encore sans frais.";
  }
};

VB.cancellationWarning = (amount, departure, paid = amount) => {
  const fee = VB.cancellationFee(amount, departure, paid);
  const refund = VB.cancellationRefund(amount, departure, paid);
  const h = VB.CANCELLATION.feeWindowHours;
  switch (VB.cancellationTier(departure)) {
    case 'started':
      return `Votre location a déjà commencé : elle ne peut pas être remboursée. En confirmant, la réservation sera annulée et aucun remboursement ne sera effectué (${VB.formatEUR(paid)} versés sont conservés).`;
    case 'partial':
      return `Votre location débute ${VB.formatDeparture(departure)}. À ${h} heures ou moins du départ, des frais d'annulation de ${VB.feePercent()} % s'appliquent, dans la limite des sommes versées : ${VB.formatEUR(fee)} seront retenus et ${VB.formatEUR(refund)} vous seront remboursés.`;
    default:
      return `Votre location débute ${VB.formatDeparture(departure)}. L'annulation est sans frais : vous serez remboursé de ${VB.formatEUR(paid)}.`;
  }
};

VB.cancellationResultMessage = (fee, refund, creditNoteNumber) => {
  if (refund <= 0) {
    return "Votre réservation est annulée. La location ayant déjà commencé, aucun remboursement n'est effectué.";
  }
  const avoir = creditNoteNumber ? ` L'avoir ${creditNoteNumber} est disponible dans le détail de la réservation.` : '';
  return fee > 0
    ? `Votre réservation est annulée. ${VB.formatEUR(fee)} ont été retenus au titre des frais d'annulation ; ${VB.formatEUR(refund)} vous sont remboursés.${avoir}`
    : `Votre réservation est annulée et intégralement remboursée (${VB.formatEUR(refund)}).${avoir}`;
};

/* ---------- Vue du loueur ----------
   Le classement d'une réservation dans le temps. Sert à filtrer le planning :
   le loueur regarde « à venir » le matin, « en cours » pour savoir quels vélos
   sont dehors, « passées » pour retrouver une facture.

   Une annulation sort du temps : elle n'est ni à venir ni passée, elle est
   annulée. Sans quoi une location annulée réapparaîtrait dans les départs du
   jour. */

VB.LOUEUR_FILTRES = [
  { id: 'avenir',  label: 'À venir' },
  { id: 'encours', label: 'En cours' },
  { id: 'passee',  label: 'Passées' },
  { id: 'annulee', label: 'Annulées' },
  { id: 'toutes',  label: 'Toutes' }
];

VB.periodeReservation = r => {
  if (r.status === 'cancelled') return 'annulee';
  const today = VB.startOfDay(new Date());
  if (VB.startOfDay(r.end) < today) return 'passee';
  if (VB.startOfDay(r.start) > today) return 'avenir';
  return 'encours';
};

/** Les réservations d'un filtre, triées par date de départ. */
VB.reservationsLoueur = (filtre = 'toutes') =>
  [...VB.state.reservations]
    .filter(r => filtre === 'toutes' || VB.periodeReservation(r) === filtre)
    .sort((a, b) => a.start - b.start);

/** Départs du jour : ce que le loueur doit préparer ce matin. */
VB.departsLe = jour => VB.state.reservations
  .filter(r => r.status !== 'cancelled' && VB.sameDay(r.start, jour));

/** Retours du jour. */
VB.retoursLe = jour => VB.state.reservations
  .filter(r => r.status !== 'cancelled' && VB.sameDay(r.end, jour));

/* ---------- Validation ---------- */

/* Recevabilité d'une réservation.

   La règle vit ici, pas dans l'écran : le formulaire désactive déjà le bouton
   quand le stock manque, mais un écran peut évoluer, se tromper, ou être
   contourné. C'est le pendant exact de `ReservationStore.validate(_:)` côté
   iOS — les deux doivent évoluer ensemble.

   ⚠️ Contrôle LOCAL. Sans backend partagé, un navigateur ne voit pas les
   réservations des autres : cette vérification est nécessaire, pas suffisante.
   Le jour où les réservations passeront par un serveur, c'est ce contrôle-là
   qui devra devenir une transaction côté serveur. */

/* ---------- La formule décide des dates ----------
 *
 * Une formule a une durée : la journée en couvre une, le week-end trois
 * dates de calendrier, la semaine sept. Le calendrier, lui, laissait
 * choisir n'importe quel intervalle, et les deux ne se parlaient pas.
 * Le loueur l'a signalé le 31/12/2026 de deux façons, qui n'en font
 * qu'une : « ce que tu sélectionnes dans le calendrier n'est pas pris en
 * compte », et « deux semaines ne me facturent qu'une semaine dans le
 * total en bas ». Le prix venait de la formule, les dates du calendrier,
 * et rien ne les recoupait avant l'écran de paiement.
 *
 * Désormais la date de fin se DÉDUIT : on choisit un jour de départ, la
 * formule donne le reste. Le contrôle de `VB.validationProblems` devient
 * donc inatteignable depuis l'interface ; il reste, parce qu'il protège
 * une réservation reprise d'ailleurs, et le serveur garde le sien.
 */

/* La Durée libre est la seule exception : sa durée vient du calendrier, pas de
 * la grille. Elle ne rouvre pas le défaut du 31/12 pour autant — le prix suit
 * les dates au lieu de les ignorer, et il se LIT dans un palier au lieu de se
 * multiplier. Les trois fonctions ci-dessous sont les seuls endroits où l'on
 * demande à une formule sa durée ou son prix : partout ailleurs on passe par
 * elles, sans quoi `option.price` vaudrait `undefined` pour cette formule-là.
 */

/** Le nombre de dates de calendrier qu'une formule autorise, pour une durée
    demandée. `null` si elle ne l'autorise pas. */
VB.joursCouvertsDe = (option, joursDemandes) => option.dureeLibre
  ? (joursDemandes >= option.joursMin && joursDemandes <= option.joursMax ? joursDemandes : null)
  : option.joursCouverts;

/** Les jours facturés des options au jour (casque, panier, porte-vélo). */
VB.joursFactures = (option, joursDemandes) =>
  option.dureeLibre ? joursDemandes : option.billedDays;

/** Le prix de la formule pour cette durée. `null` si la durée n'est pas
    tarifée — le client ne doit alors pas pouvoir réserver. */
VB.prixFormule = (option, joursDemandes) => option.dureeLibre
  ? (Object.prototype.hasOwnProperty.call(option.paliers, joursDemandes)
      ? option.paliers[joursDemandes] : null)
  : option.price;

/** Le prix qu'une formule AFFICHE hors du tunnel — fiche du vélo, affiche
    imprimée : un montant pour une formule à prix fixe, une fourchette pour la
    Durée libre, dont le prix dépend de la durée que le client choisira. Ne
    sert jamais à facturer : pour cela, `prixFormule` et une durée. */
VB.prixAffiche = option => {
  if (!option.dureeLibre) return VB.formatEUR(option.price);
  const durees = Object.keys(option.paliers).map(Number).sort((a, b) => a - b);
  return `${VB.formatEUR(option.paliers[durees[0]])} à ${VB.formatEUR(option.paliers[durees[durees.length - 1]])}`;
};

/** La date de fin qu'impose la formule à partir d'un jour de départ. Pour la
    Durée libre, il n'y en a pas : c'est le client qui la pose, et on se
    contente de la ramener dans les bornes tarifées. */
VB.finDeLaFormule = (start, option, finChoisie = null) => {
  if (!option.dureeLibre) return VB.addDays(start, Math.max(1, option.joursCouverts) - 1);
  const minimum = VB.addDays(start, option.joursMin - 1);
  const maximum = VB.addDays(start, option.joursMax - 1);
  const fin = finChoisie ? VB.startOfDay(finChoisie) : minimum;
  if (fin < minimum) return minimum;
  if (fin > maximum) return maximum;
  return fin;
};

/** Pose les dates d'un brouillon à partir de son jour de départ et de sa
    formule. À appeler après tout changement de l'un ou de l'autre. */
VB.alignerDates = draft => {
  draft.start = VB.startOfDay(draft.start);
  draft.end = VB.finDeLaFormule(draft.start, VB.currentOption(draft), draft.end);
  return draft;
};

/** Le week-end part le vendredi à 19 h : aucun autre jour de départ n'a
    de sens. Les autres formules partent n'importe quel jour. */
VB.joursDeDepartPossibles = option => option.id === 'weekend' ? [5] : null;

/** Le nombre de dates qu'un brouillon immobilise, bornes comprises. */
VB.joursDuBrouillon = draft =>
  Math.max(1, Math.round((VB.startOfDay(draft.end) - VB.startOfDay(draft.start)) / 86400000) + 1);

VB.departPossible = (day, option) => {
  const jours = VB.joursDeDepartPossibles(option);
  return !jours || jours.includes(day.getDay());
};

/** Renvoie un message d'erreur, ou `null` si la réservation est recevable.
    `excludeId` retire une réservation du calcul de disponibilité, pour pouvoir
    revalider une réservation déjà enregistrée sans qu'elle se compte elle-même. */
VB.validateDraft = (draft, excludeId = null) => {
  const start = VB.startOfDay(draft.start);
  const end = VB.startOfDay(draft.end);
  const today = VB.startOfDay(new Date());

  if (end < start) return 'La date de fin doit être postérieure à la date de début.';
  if (start < today) return 'La période choisie commence dans le passé.';

  /* La formule doit couvrir les dates, et les couvrir à un prix connu. C'est
     le même contrôle que celui du serveur (`functions/facturation.js`), tenu
     ici pour que le client le voie avant de payer et non après. */
  const option = VB.currentOption(draft);
  const jours = VB.joursDuBrouillon(draft);
  if (VB.joursCouvertsDe(option, jours) === null || VB.prixFormule(option, jours) === null) {
    return option.dureeLibre
      ? `La Durée libre va de ${option.joursMin} à ${option.joursMax} jours, `
        + `or cette période en fait ${jours}.`
      : `La formule « ${option.label} » ne couvre pas ${jours} jour${jours > 1 ? 's' : ''}.`;
  }
  if (jours > VB.joursCouvertsDe(option, jours)) {
    return `La formule « ${option.label} » ne couvre pas ${jours} jour${jours > 1 ? 's' : ''}.`;
  }

  const quantity = Number(draft.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) {
    return "Le nombre de vélos doit être d'au moins un.";
  }

  const previous = VB.state.reservations;
  if (excludeId) VB.state.reservations = previous.filter(r => r.id !== excludeId);
  const available = VB.availableRange(start, end, draft.variantId);
  VB.state.reservations = previous;

  if (quantity > available) {
    const prec = VB.hasSizeChoice() ? ' de cette taille' : '';
    return available <= 0
      ? `Plus aucun vélo${prec} n'est disponible sur la période choisie.`
      : `Il ne reste que ${available} vélo${available > 1 ? 's' : ''}${prec} `
        + `sur la période choisie, pour ${quantity} demandé${quantity > 1 ? 's' : ''}.`;
  }
  return null;
};

VB.isValidEmail = email =>
  /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/
    .test(email.trim());

VB.isValidPhone = (countryCode, rawNumber) => {
  const digits = rawNumber.replace(/[\s.\-()]/g, '');
  if (!/^\d+$/.test(digits)) return false;
  if (countryCode === VB.DEFAULT_COUNTRY_CODE) {
    return (digits.length === 10 && digits.startsWith('0')) || digits.length === 9;
  }
  return digits.length >= 6 && digits.length <= 14;
};

VB.joinFr = items => {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return items.slice(0, -1).join(', ') + ' et ' + items[items.length - 1];
};

/* ---------- Facturation ----------

   LA FACTURE EST ÉMISE PAR LE SERVEUR, PLUS PAR LE NAVIGATEUR.

   Ce qui existait avant, et pourquoi il a fallu le retirer : un compteur par
   navigateur, dans le `localStorage`. Le commentaire affirmait une
   numérotation « séquentielle, chronologique et sans rupture » — l'implémentation
   ne pouvait pas la tenir. Chaque navigateur ouvrait sa propre série à partir
   de FA-2026-0001, un vidage de cache remettait le compteur à zéro, la
   réinitialisation de la démonstration renumérotait l'historique, et un
   démarrage avec une liste vide réémettait rétroactivement. Le navigateur du
   client frappait le numéro de facture du vendeur.

   Désormais `VB.issueInvoice` et `VB.issueCreditNote` DEMANDENT la pièce au
   serveur (`functions/emettreFacture`, `functions/emettreAvoir`). Le numéro est
   alloué dans une transaction Firestore, sur un compteur que les règles rendent
   invisible au navigateur, et les montants sont recalculés côté serveur depuis
   sa propre grille tarifaire.

   Repli : quand le serveur ne répond pas — fonctions pas encore déployées (le
   plan Blaze n'est pas activé), pas de compte connecté, mode démonstration —
   le client fabrique un document local dont le numéro est préfixé `DEMO-`. Ce
   préfixe n'est pas cosmétique : il rend impossible de prendre un numéro frappé
   par un navigateur pour un numéro de facture réel. Un document `DEMO-` n'a
   aucune valeur comptable, et l'écran de facture le dit. */

VB.DEMO_NUMBER_PREFIX = 'DEMO-';

/** Vrai pour un document fabriqué par le navigateur, donc sans valeur
    comptable. L'écran de facture s'appuie dessus pour avertir. */
VB.isDemoInvoice = inv =>
  !!inv && (inv.source === 'local' || String(inv.number || '').startsWith(VB.DEMO_NUMBER_PREFIX));

/** Numéro de démonstration. Le rang se déduit des documents déjà en mémoire :
    aucun compteur n'est persisté, justement pour qu'aucun numéro local ne
    survive à la session et ne ressemble à une série. */
VB.demoInvoiceNumber = kind => {
  const prefix = kind === 'creditNote' ? 'AV' : 'FA';
  const year = new Date().getFullYear();
  const rang = VB.state.invoices.filter(i => i.kind === kind).length + 1;
  return `${VB.DEMO_NUMBER_PREFIX}${prefix}-${year}-${String(rang).padStart(4, '0')}`;
};

/** Lignes de la facture d'une réservation.

    ⚠️ Cette fonction sert à AFFICHER, pas à facturer. Le serveur recalcule les
    mêmes lignes depuis sa propre grille (`functions/facturation.js`) et c'est
    lui qui fait foi. La copie cliente existe parce que le décompte détaillé est
    dû AVANT le paiement (arrêté n° 83-50/A du 3 octobre 1983, obligatoire dès
    25 € TTC) : il doit donc pouvoir s'afficher sans aller-retour réseau.

    Pas de TVA : franchise en base, article 293 B du CGI. */
VB.invoiceLines = reservation => {
  const lines = [{
    label: `Location ${VB.BIKE.name} ${reservation.variantLabel} — ${reservation.pricingLabel}`,
    quantity: reservation.quantity,
    unitPrice: reservation.pricePerUnit
  }];
  (reservation.extras || []).forEach(x => {
    lines.push({ label: `${x.label} (par jour et par vélo)`, quantity: x.quantity, unitPrice: x.unitPrice });
  });
  if (reservation.includesDelivery) {
    lines.push({ label: 'Livraison à domicile', quantity: 1, unitPrice: reservation.deliveryFee });
  }
  return lines;
};

VB.invoiceTotal = inv => VB.round2(inv.lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0));

VB.invoicesFor = reservationId =>
  VB.state.invoices.filter(i => i.reservationId === reservationId).sort((a, b) => a.issuedAt - b.issuedAt);

/** Émet la facture d'une réservation.

    Demande d'abord au serveur. S'il répond, le document revient numéroté, daté
    et chiffré par lui : le client n'a plus qu'à l'afficher. Sinon, repli local
    marqué `DEMO-`.

    Le libellé du paiement — « Réglé par Carte bancaire » — est repris tel quel.
    Le paiement est encore SIMULÉ (référence `SIMU-…`) et le moyen réel n'est
    pas arrêté : ce libellé ne se décide pas ici. */
VB.issueInvoice = async (reservation, method) => {
  const duServeur = await (VB.Remote?.emettreFacture?.(reservation.id, method) ?? null);
  if (duServeur) {
    VB.state.invoices.push(duServeur);
    VB.saveInvoices();
    return duServeur;
  }

  const invoice = {
    id: 'i-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    number: VB.demoInvoiceNumber('invoice'),
    kind: 'invoice',
    issuedAt: new Date(),
    reservationId: reservation.id,
    customerName: `${reservation.firstName} ${reservation.lastName}`,
    customerEmail: reservation.email,
    lines: VB.invoiceLines(reservation),
    relatedInvoiceNumber: null,
    paymentMethodLabel: method === 'applePay' ? 'Apple Pay' : 'Carte bancaire',
    // Pointeur vers l'encaissement, jamais un montant : l'app n'enregistre pas
    // les règlements, le prestataire de paiement fait foi pour l'argent.
    paymentReference: reservation.paymentReference || null,
    amountPaid: VB.amountPaid(reservation),
    balanceDue: VB.balanceDue(reservation),
    source: 'local'
  };
  VB.state.invoices.push(invoice);
  VB.saveInvoices();
  return invoice;
};

/** Émet l'avoir d'annulation d'une réservation.

    Le serveur recalcule frais et remboursement depuis la facture déjà émise et
    depuis SON horloge : les montants qu'il renvoie l'emportent sur ceux
    calculés ici. Un navigateur dont la date est fausse ne peut donc pas se
    faire créditer une location déjà commencée.

    Repli local marqué `DEMO-` si le serveur ne répond pas, ou s'il n'a aucune
    facture à créditer — ce qui est le cas des réservations payées avant la
    bascule, facturées localement. */
VB.issueCreditNote = async (reservation, refundAmount, feeAmount) => {
  const duServeur = await (VB.Remote?.emettreAvoir?.(reservation.id) ?? null);
  if (duServeur) {
    VB.state.invoices.push(duServeur);
    VB.saveInvoices();
    return duServeur;
  }

  const lines = [{
    label: 'Remboursement — annulation de la réservation',
    quantity: 1,
    unitPrice: refundAmount
  }];
  const unpaid = VB.round2(reservation.totalPrice - feeAmount - refundAmount);
  if (unpaid > 0) lines.push({ label: 'Solde non réglé, annulé', quantity: 1, unitPrice: unpaid });
  if (feeAmount > 0) {
    lines.push({
      label: `Frais d'annulation retenus (${VB.feePercent()} %, annulation à ${VB.CANCELLATION.feeWindowHours} heures ou moins du départ) : ${VB.formatEUR(feeAmount)} — non remboursés`,
      quantity: 0,
      unitPrice: 0
    });
  }
  const creditNote = {
    id: 'i-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    number: VB.demoInvoiceNumber('creditNote'),
    kind: 'creditNote',
    issuedAt: new Date(),
    reservationId: reservation.id,
    customerName: `${reservation.firstName} ${reservation.lastName}`,
    customerEmail: reservation.email,
    lines,
    relatedInvoiceNumber: reservation.invoiceNumber || null,
    paymentMethodLabel: null,
    source: 'local'
  };
  VB.state.invoices.push(creditNote);
  VB.saveInvoices();
  return creditNote;
};

/* ---------- Paiement ----------
   ⚠️ SIMULÉ : n'encaisse aucun argent réel. Voir web/README.md pour ce
   qu'implique le branchement d'un vrai prestataire. */

/** La vente en ligne est-elle ouverte aux clients ?
 *
 *  Non tant que le site est en démonstration : un client croirait avoir réservé
 *  et payé, alors que rien n'est encaissé — et, sans compte, que le loueur ne
 *  reçoit rien. Il voit le téléphone à la place. À passer à `true` le jour où
 *  Revolut encaisse. */
VB.VENTE_EN_LIGNE = false;

/** Le loueur garde l'accès au paiement simulé, pour essayer le parcours. Son
    rôle arrive après la connexion : d'ici là, on bloque. Ce verrou est celui de
    l'écran, pas une sécurité. */
VB.peutPayer = () => VB.VENTE_EN_LIGNE || VB.state.loueur === true;

VB.chargePayment = (amount, method) => new Promise(resolve => {
  setTimeout(() => resolve({
    method,
    amount,
    transactionReference: 'SIMU-' + Math.random().toString(36).slice(2, 10).toUpperCase(),
    processedAt: new Date()
  }), 900);
});
