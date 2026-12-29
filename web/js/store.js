/* État applicatif et persistance locale (localStorage).
   Aucun backend : les données restent dans le navigateur. */

window.VB = window.VB || {};

VB.STORAGE_KEY = 'velobriere-web-reservations-v2';
VB.INVOICE_STORAGE_KEY = 'velobriere-web-invoices-v1';

/* Il n'y a plus de compteur de factures dans le navigateur. L'ancienne clé
   `velobriere-web-invoice-counters-v1` a disparu avec lui : la numérotation est
   allouée par le serveur, dans une transaction Firestore (voir `functions/`).
   Les navigateurs qui portent encore cette clé la gardent sans effet — plus
   une ligne de code ne la lit. */

VB.state = {
  route: { name: 'home' },
  reservations: [],
  invoices: [],
  /* Vrai quand le compte connecté est celui du loueur, d'après `config/admins`.
     Posé par `VB.Remote.estLoueur()`, jamais à la main.

     ⚠️ Ce drapeau décide de ce que l'écran AFFICHE, pas de ce que le client a
     le DROIT de lire. L'autorité est dans `firestore.rules` : un navigateur qui
     le forcerait verrait un menu de plus et des requêtes refusées. */
  loueur: false,
  /* Filtre retenu sur le planning du loueur. Vit en mémoire seulement : c'est
     un réglage de consultation, il n'a pas à survivre à la session. */
  loueurFiltre: 'avenir'
};

/* ---------- Réservations ---------- */

/* Les deux réservations d'exemple portent des numéros de démonstration FIXES,
   posés ici et nulle part ailleurs. Rien ne les alloue, rien ne les
   renumérote : c'est précisément ce que faisait l'ancien `resetDemo`, et c'est
   ce qu'un numéro de facture ne doit jamais subir. Le préfixe `DEMO-` dit ce
   qu'ils sont. */
VB.demoSeedNumber = rang =>
  `${VB.DEMO_NUMBER_PREFIX}FA-${new Date().getFullYear()}-${String(rang).padStart(4, '0')}`;

VB.seedReservations = () => {
  const today = VB.startOfDay(new Date());
  return [
    {
      id: 'seed-1', accountId: null, variantId: 'unique', variantLabel: 'Taille unique',
      start: VB.addDays(today, 4), end: VB.addDays(today, 6), quantity: 2,
      pricingOptionId: 'day', pricingLabel: 'Journée', pricePerUnit: 29, includesDelivery: false,
      extras: [], deliveryFee: VB.BIKE.deliveryFee, totalPrice: 58,
      firstName: 'Marie', lastName: 'DUPONT', countryCode: '+33', phone: '06 12 34 56 78',
      email: 'marie.dupont@example.com', notes: '',
      createdAt: VB.addDays(today, -2), acceptedTermsAt: VB.addDays(today, -2),
      status: 'confirmed', paymentStatus: 'paid', paymentMethod: 'card',
      paymentReference: 'SIMU-SEED0001', paidAt: VB.addDays(today, -2),
      invoiceNumber: VB.demoSeedNumber(1),
      cancelledAt: null, cancellationFee: null, refundedAmount: null, creditNoteNumber: null
    },
    {
      id: 'seed-2', accountId: null, variantId: 'unique', variantLabel: 'Taille unique',
      start: VB.addDays(today, 9), end: VB.addDays(today, 10), quantity: 2,
      pricingOptionId: 'week', pricingLabel: 'Semaine', pricePerUnit: 139, includesDelivery: true,
      extras: [{ id: 'casque', label: 'Casque', quantity: 14, unitPrice: 1, total: 14 }],
      deliveryFee: VB.BIKE.deliveryFee, totalPrice: 2 * 139 + 14 + 15,
      firstName: 'Groupe', lastName: 'RANDO', countryCode: '+33', phone: '06 98 76 54 32',
      email: 'groupe.rando@example.com', notes: 'Casques enfants si possible',
      createdAt: VB.addDays(today, -1), acceptedTermsAt: VB.addDays(today, -1),
      status: 'confirmed', paymentStatus: 'paid', paymentMethod: 'applePay',
      paymentReference: 'SIMU-SEED0002', paidAt: VB.addDays(today, -1),
      invoiceNumber: VB.demoSeedNumber(2),
      cancelledAt: null, cancellationFee: null, refundedAmount: null, creditNoteNumber: null
    }
  ];
};

VB.saveReservations = () => {
  try {
    localStorage.setItem(VB.STORAGE_KEY, JSON.stringify(VB.state.reservations.map(r => ({
      ...r,
      start: VB.toISO(r.start),
      end: VB.toISO(r.end),
      createdAt: r.createdAt.toISOString(),
      acceptedTermsAt: r.acceptedTermsAt ? r.acceptedTermsAt.toISOString() : null,
      paidAt: r.paidAt ? r.paidAt.toISOString() : null,
      cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
      hiddenAt: r.hiddenAt ? r.hiddenAt.toISOString() : null
    }))));
  } catch (e) { /* stockage indisponible : la démo continue sans persistance */ }
};

VB.loadReservations = () => {
  try {
    const raw = localStorage.getItem(VB.STORAGE_KEY);
    if (!raw) return VB.seedReservations();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return VB.seedReservations();
    return parsed.map(r => ({
      ...r,
      start: VB.fromISO(r.start),
      end: VB.fromISO(r.end),
      createdAt: new Date(r.createdAt),
      acceptedTermsAt: r.acceptedTermsAt ? new Date(r.acceptedTermsAt) : null,
      paidAt: r.paidAt ? new Date(r.paidAt) : null,
      cancelledAt: r.cancelledAt ? new Date(r.cancelledAt) : null,
      hiddenAt: r.hiddenAt ? new Date(r.hiddenAt) : null
    }));
  } catch (e) {
    return VB.seedReservations();
  }
};

VB.reservationById = id => VB.state.reservations.find(r => r.id === id);

/** Masque une réservation de la liste du client. Réservé aux réservations
    déjà annulées : une réservation payée passe par l'annulation, qui
    applique frais et avoir.

    On ne l'efface pas de `VB.state.reservations` : `firestore.rules` interdit
    de toute façon de supprimer le document (l'historique comptable doit
    rester consultable), et l'écoute Firestore en cours redessinerait la
    réservation à la prochaine mise à jour du serveur si on l'avait sortie du
    tableau local. `hiddenAt` est donc posé sur la réservation elle-même et
    suit le même chemin de synchronisation que l'annulation. */
VB.removeReservation = id => {
  const r = VB.reservationById(id);
  if (!r) return null;
  r.hiddenAt = new Date();
  VB.saveReservations();
  return r;
};

/* ---------- Factures ---------- */

VB.saveInvoices = () => {
  try {
    localStorage.setItem(VB.INVOICE_STORAGE_KEY, JSON.stringify(
      VB.state.invoices.map(i => ({ ...i, issuedAt: i.issuedAt.toISOString() }))
    ));
  } catch (e) { /* stockage indisponible */ }
};

VB.loadInvoices = () => {
  try {
    const raw = localStorage.getItem(VB.INVOICE_STORAGE_KEY);
    if (!raw) return [];
    return (JSON.parse(raw) || []).map(i => ({
      ...i,
      issuedAt: new Date(i.issuedAt),
      // Les factures enregistrées avant la bascule portent un numéro frappé par
      // ce navigateur, sans le préfixe `DEMO-` : on les marque comme locales
      // pour que l'écran les signale pour ce qu'elles sont.
      source: i.source || 'local'
    }));
  } catch (e) { return []; }
};

/* Les documents de démonstration qui accompagnent les réservations d'exemple.
   Construits à partir des numéros fixes de `demoSeedNumber`, jamais alloués.
   Pas de TVA : franchise en base, article 293 B du CGI. */
VB.seedInvoices = (reservations = VB.state.reservations) =>
  reservations
    .filter(r => r.id === 'seed-1' || r.id === 'seed-2')
    .map(r => ({
      id: 'i-' + r.id,
      number: r.invoiceNumber,
      kind: 'invoice',
      issuedAt: r.paidAt || r.createdAt,
      reservationId: r.id,
      customerName: `${r.firstName} ${r.lastName}`,
      customerEmail: r.email,
      lines: VB.invoiceLines(r),
      relatedInvoiceNumber: null,
      paymentMethodLabel: r.paymentMethod === 'applePay' ? 'Apple Pay' : 'Carte bancaire',
      paymentReference: r.paymentReference || null,
      source: 'local'
    }));

/* ---------- Démo ---------- */

/* Réinitialise la démonstration locale.

   Ce que cette fonction NE FAIT PLUS : effacer un compteur de factures, puis
   réémettre les factures des réservations d'exemple. Elle renumérotait donc
   l'historique comptable à chaque clic sur « Réinitialiser » — un bouton qui
   refrappait des numéros de facture. Les documents de démonstration sont
   maintenant des constantes : elles se reposent à l'identique, elles ne se
   réémettent pas.

   Elle ne touche à rien côté serveur, et ne peut pas : les règles Firestore
   interdisent au navigateur d'écrire ou de supprimer dans `invoices`. */
VB.resetDemo = () => {
  try {
    localStorage.removeItem(VB.ACCOUNTS_KEY);
    localStorage.removeItem(VB.SESSION_KEY);
  } catch (e) { /* stockage indisponible */ }
  VB.state.reservations = VB.seedReservations();
  VB.state.invoices = VB.seedInvoices();
  VB.saveInvoices();
  VB.saveReservations();
  VB.navigate({ name: 'home' });
};

VB.bootstrapData = () => {
  VB.state.reservations = VB.loadReservations();
  // Réservations d'avant l'introduction des comptes : elles restent anonymes.
  VB.state.reservations.forEach(r => {
    if (r.accountId === undefined) r.accountId = null;
    // Réservations d'avant l'introduction des variantes : rattachées à la première.
    // Celles prises du temps des deux tailles gardent leur `variantId` d'origine :
    // il ne correspond plus à aucun compteur, mais leur facture reste exacte.
    if (!r.variantId) {
      r.variantId = VB.BIKE.variants[0].id;
      r.variantLabel = VB.BIKE.variants[0].size;
    }
  });
  VB.state.invoices = VB.loadInvoices();

  /* Ce que le démarrage NE FAIT PLUS : réémettre des factures.

     L'ancienne version, trouvant la liste vide, facturait rétroactivement
     toutes les réservations payées — à chaque navigateur, avec sa propre série.
     Une facture ne s'émet pas au chargement d'une page : elle s'émet une fois,
     par le vendeur, au moment de l'encaissement.

     Seule exception, et ce n'est pas une émission : les deux réservations
     d'exemple retrouvent leurs documents de démonstration, qui sont des
     constantes au numéro fixe. Les réservations réelles sans facture restent
     sans facture — et c'est au loueur de la faire émettre, pas au navigateur
     du client de l'inventer. */
  if (VB.state.invoices.length === 0) {
    VB.state.invoices = VB.seedInvoices();
    VB.saveInvoices();
  }
};
