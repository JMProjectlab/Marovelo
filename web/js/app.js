/* Routeur, brouillon de réservation et gestion des évènements. */

window.VB = window.VB || {};

/* ---------- Brouillon ---------- */

VB.newDraft = () => {
  const account = VB.Accounts.current();
  return {
    start: VB.addDays(new Date(), 1),
    // Une seule date, parce que la formule par défaut est la Journée. Ouvrir le
    // formulaire sur deux dates et une formule qui n'en couvre qu'une faisait
    // facturer 29 € une location de deux jours à tout client qui ne touchait
    // pas à la formule — voir `VB.validationProblems`.
    end: VB.addDays(new Date(), 1),
    visibleMonth: VB.startOfDay(new Date()),
    quantity: 1,
    variantId: VB.selectedVariantId || VB.BIKE.variants[0].id,
    pricingOptionId: VB.formulesEnLigne()[0].id,
    extraIds: [],
    // Une combinaison d'accessoires par vélo loué, plus celui qu'on est
    // en train de configurer. Voir `VB.ajusterLignes`.
    lignes: [VB.ligneVide()],
    ligneActive: 0,
    /* Le porte-vélo n'est plus proposé en ligne depuis le 29/12/2026, à la
       demande du loueur. On a retiré ce qui le proposait — la case du
       configurateur et son écouteur — et rien d'autre : `porteVelo` reste
       donc faux pour toujours, et tout ce qui en dépend (`VB.ressourcesDe`,
       `VB.accessoiresFactures`, `VB.demandeInterne`, le compteur
       `availability/porte-velo`, la ligne de `functions/tarifs.js`) ne
       s'exécute plus jamais.

       Ce code dort, il n'est pas mort. Le porte-vélo n'est pas un accessoire
       comme les autres : il se pose sur la réservation entière et non sur un
       vélo, et cette exception traverse la facturation. La remettre en service
       coûte une ligne ici ; la reconstruire après suppression coûterait bien
       plus. Tant que le loueur n'a pas tranché définitivement, on ne touche à
       rien en aval — surtout pas à `functions/tarifs.js`, qui doit rester
       capable de chiffrer une réservation qui en porterait un. */
    porteVelo: false,
    includesDelivery: false,
    firstName: account ? account.firstName : '',
    lastName: account ? account.lastName : '',
    countryCode: account ? account.countryCode : VB.DEFAULT_COUNTRY_CODE,
    phone: account ? account.phone : '',
    email: account ? account.email : '',
    notes: '',
    acceptedTerms: false
  };
};

VB.draft = null;
/** Taille retenue sur la fiche vélo, reprise à l'ouverture du formulaire. */
VB.selectedVariantId = VB.BIKE.variants[0].id;
VB.currentOption = d => VB.BIKE.pricingOptions.find(o => o.id === d.pricingOptionId) || VB.formulesEnLigne()[0];

/* Dates de calendrier qu'un brouillon immobilise, bornes comprises. On passe
   par `daysBetween`, qui est exactement ce qui sert à écrire les compteurs de
   disponibilité : le contrôle doit porter sur ce qui est réellement bloqué, pas
   sur un calcul parallèle qui pourrait en diverger. */
VB.joursImmobilises = d => VB.Remote.daysBetween(d.start, d.end).length;

/* Casque et panier sont facturés au jour et par vélo : le nombre d'unités est
   donc le nombre de vélos multiplié par les jours facturés de la formule. La
   ligne est figée dans la réservation, pour que la facture reste lisible même
   si les tarifs changent ensuite. */
VB.selectedExtras = d => VB.BIKE.extras
  .filter(x => (d.extraIds || []).includes(x.id))
  .map(x => {
    const quantity = VB.joursFactures(VB.currentOption(d), VB.joursDuBrouillon(d)) * d.quantity;
    return { id: x.id, label: x.label, quantity, unitPrice: x.pricePerDay, total: VB.round2(quantity * x.pricePerDay) };
  });
VB.extrasTotal = d => VB.round2(VB.selectedExtras(d).reduce((sum, x) => sum + x.total, 0));

/* Les accessoires suivent la même convention que le casque : facturés au
   jour, le nombre de jours venant de la formule et non du calendrier. Ce
   qui change, c'est qu'ils sont comptés par article et non par vélo —
   deux paniers sur deux vélos font une ligne de deux, pas deux lignes. */
VB.accessoiresTotal = d => VB.round2(VB.accessoiresFactures(d).reduce((sum, x) => sum + x.total, 0));

/** Le prix de la formule du brouillon, pour la durée qu'il porte. `null` si
    cette durée n'est pas tarifée : `VB.validateDraft` le refuse alors. */
VB.prixFormuleDuBrouillon = d =>
  VB.prixFormule(VB.currentOption(d), VB.joursDuBrouillon(d));

VB.computeTotal = d => VB.round2(
  (VB.prixFormuleDuBrouillon(d) || 0) * d.quantity
  + VB.extrasTotal(d)
  + VB.accessoiresTotal(d)
  + (d.includesDelivery ? VB.BIKE.deliveryFee : 0));
/* Le configurateur se redessine en entier : un choix sur un vélo change
   ce qui reste disponible sur les autres, et le total avec. */
VB.redessinerConfigurateur = () => {
  const hote = document.getElementById('configurateur');
  if (hote) hote.innerHTML = VB.renderConfigurateur(VB.draft);
  VB.rafraichirScene3D();
  VB.refreshSummary();
  VB.refreshValidation();
};

/* La 3D se monte là où un écran lui laisse une place, et se démonte
   dès qu'on en sort : un contexte WebGL qui tourne dans une page qu'on
   ne regarde plus ne sert personne.

   Si elle ne peut pas se monter — pas de WebGL, un fichier qui ne
   répond pas, une bibliothèque absente — l'hôte garde la photo qu'il
   contient déjà. La réservation ne dépend jamais de la 3D. */
VB.monterScene3D = () => {
  const hote = document.getElementById('scene3d');
  if (!hote) { if (VB.Scene3D && VB.Scene3D.monte) VB.Scene3D.demonter(); return; }
  if (!VB.Scene3D || !VB.Scene3D.monter(hote)) {
    hote.classList.add('sans-3d');
    hote.classList.remove('avec-3d');     // la photo reprend sa place
    return;
  }
  hote.classList.remove('sans-3d');
  hote.classList.add('avec-3d');
  VB.rafraichirScene3D();
};

/** Montre au client le vélo qu'il est en train de composer. */
/* Si un modèle ne répond pas après coup, la scène se démonte : on
   remontre la photo plutôt que de laisser un cadre vide. */
document.addEventListener('vb:scene3d-indisponible', () => {
  const hote = document.getElementById('scene3d');
  if (hote) { hote.classList.remove('avec-3d'); hote.classList.add('sans-3d'); }
});

VB.rafraichirScene3D = () => {
  if (!VB.Scene3D || !VB.Scene3D.monte) return;
  const d = VB.draft;
  const ligne = d && d.lignes && d.lignes[d.ligneActive];
  VB.Scene3D.montrer(ligne || null);
};

VB.clampQuantity = d => {
  const avail = VB.availableRange(d.start, d.end, d.variantId);
  d.quantity = avail > 0 ? Math.min(d.quantity, avail) : 1;
  VB.ajusterLignes(d);
};

/* Un changement de dates peut retirer un accessoire sous le vélo qui le
   portait : on le décroche partout, et on le dit. Renvoie le libellé de
   ce qui a été retiré, ou null. */
VB.libererIndisponibles = d => {
  let perdu = null;
  for (const l of (d.lignes || [])) {
    for (const emplacement of ['avant', 'arriere']) {
      const id = l[emplacement];
      const a = id && VB.accessoireById(id);
      if (a && a.compteur && VB.availableRange(d.start, d.end, id) <= 0) {
        perdu = a.label; l[emplacement] = null;
      }
    }
  }
  if (d.porteVelo && VB.availableRange(d.start, d.end, 'porte-velo') <= 0) {
    perdu = VB.accessoireById('porte-velo').label; d.porteVelo = false;
  }
  return perdu;
};

/* ---------- Routage ---------- */

/* Le site tient dans une seule page. Sans entrée d'historique par écran, le
   bouton Précédent du navigateur ne revenait pas à l'écran d'avant : il
   quittait le site. Chaque écran a donc son adresse, derrière un `#`, parce
   que GitHub Pages ne sert que des fichiers et répondrait 404 à un vrai
   chemin.

   L'historique ne garde que des noms et des identifiants, jamais une
   réservation entière : elle porte un nom et un téléphone. */
VB.adresseDe = r => '#/' + (r.name === 'home' ? '' : r.name + (r.id ? '/' + encodeURIComponent(r.id) : ''));

VB.etatDe = r => ({
  name: r.name, id: r.id,
  reservationId: r.reservation?.id, invoiceId: r.invoice?.id
});

/* Écrans qu'on peut ouvrir par leur adresse. Les autres supposent une saisie
   en cours ou une session, qu'un rechargement a perdue. */
VB.ROUTES_DIRECTES = ['home', 'bike', 'fiche', 'reservations', 'legal', 'legalDoc'];

VB.etatDepuisAdresse = () => {
  const [name, id] = location.hash.replace(/^#\/?/, '').split('/');
  if (!VB.ROUTES_DIRECTES.includes(name)) return { name: 'home' };
  try { return { name, id: id && decodeURIComponent(id) }; } catch (e) { return { name: 'home' }; }
};

/** L'écran à montrer pour un état d'historique, s'il a encore un sens. */
VB.routeDepuis = etat => {
  const connecte = Boolean(VB.Accounts.currentId());
  switch (etat.name) {
    // Pas de brouillon : la réservation est payée, ou la page a été rechargée.
    // Rouvrir le paiement ferait payer deux fois.
    case 'booking': case 'checkout':
      return VB.draft ? { name: etat.name } : { name: 'bike' };
    case 'confirmation': {
      const reservation = VB.reservationById(etat.reservationId);
      const invoice = VB.state.invoices.find(i => i.id === etat.invoiceId);
      return reservation ? { name: 'confirmation', reservation, invoice } : { name: 'reservations' };
    }
    case 'signin': case 'signup':
      return connecte ? { name: 'account' } : { name: etat.name };
    case 'account': case 'completeProfile':
      return connecte ? { name: etat.name } : { name: 'signin' };
    case 'loueur':
      return VB.state.loueur ? { name: 'loueur' } : { name: 'home' };
    default:
      return { name: etat.name, id: etat.id };
  }
};

/** `remplacer` : l'écran prend la place du précédent dans l'historique. */
VB.navigate = (route, { remplacer = false } = {}) => {
  const adresse = VB.adresseDe(route);
  if (remplacer || adresse === VB.adresseDe(VB.state.route)) {
    history.replaceState(VB.etatDe(route), '', adresse);
  } else {
    // On note où en était la lecture, pour y revenir avec Précédent.
    history.replaceState({ ...history.state, y: window.scrollY }, '');
    history.pushState(VB.etatDe(route), '', adresse);
  }
  VB.state.route = route;
  VB.render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
};

VB.suivreHistorique = () => {
  history.scrollRestoration = 'manual';
  const ouvrir = etat => {
    const route = VB.routeDepuis(etat);
    VB.state.route = route;
    history.replaceState({ ...VB.etatDe(route), y: etat.y }, '', VB.adresseDe(route));
  };
  ouvrir(VB.etatDepuisAdresse());
  window.addEventListener('popstate', e => {
    VB.closeDialog();
    ouvrir(e.state?.name ? e.state : VB.etatDepuisAdresse());
    VB.render();
    window.scrollTo(0, e.state?.y || 0);
  });
};

VB.render = () => {
  const root = document.getElementById('app');
  const r = VB.state.route;

  // Revérifié ici, pas seulement dans routeDepuis : `VB.navigate({name:'loueur'})`
  // depuis la console contournerait sinon l'historique pour afficher l'écran.
  if (r.name === 'loueur' && !VB.state.loueur) {
    VB.navigate({ name: 'home' }, { remplacer: true });
    return;
  }

  switch (r.name) {
    case 'home': root.innerHTML = VB.viewHome(); break;
    case 'bike': root.innerHTML = VB.viewBike(); break;
    case 'fiche': root.innerHTML = VB.viewFiche(); break;
    case 'booking': root.innerHTML = VB.viewBooking(VB.draft); break;
    case 'checkout': root.innerHTML = VB.viewCheckout(VB.draft); break;
    case 'confirmation': root.innerHTML = VB.viewConfirmation(r.reservation, r.invoice); break;
    case 'reservations': root.innerHTML = VB.viewReservations(); break;
    case 'loueur': root.innerHTML = VB.viewLoueur(); break;
    case 'reservation': root.innerHTML = VB.viewReservationDetail(r.id); break;
    case 'invoice': root.innerHTML = VB.viewInvoice(r.id); break;
    case 'legal': root.innerHTML = VB.viewLegalIndex(); break;
    case 'legalDoc': root.innerHTML = VB.viewLegalDoc(r.id); break;
    case 'signin': root.innerHTML = VB.viewAuth('signin'); break;
    case 'signup': root.innerHTML = VB.viewAuth('signup'); break;
    case 'account': root.innerHTML = VB.viewAccount(); break;
    case 'completeProfile': root.innerHTML = VB.viewCompleteProfile(); break;
    default: root.innerHTML = VB.viewHome();
  }

  // Onglet actif : les écrans enfants restent rattachés à leur section.
  const section =
    r.name === 'home' ? 'home'
    : ['bike', 'fiche', 'booking', 'checkout', 'confirmation'].includes(r.name) ? 'bike'
    : r.name === 'loueur' ? 'loueur'
    : ['reservations', 'reservation', 'invoice'].includes(r.name) ? 'reservations'
    : ['signin', 'signup', 'account', 'completeProfile'].includes(r.name) ? 'account'
    : 'legal';
  document.querySelectorAll('.nav-link').forEach(btn => {
    if (btn.dataset.nav === section) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  VB.renderLoueurNav();
  VB.renderAuthNav();
  VB.monterScene3D();
  if (r.name === 'checkout') VB.refreshCardButton();
};

/* ---------- Validation du formulaire ---------- */

VB.FIELD_IDS = {
  firstName: 'fieldFirstName', lastName: 'fieldLastName',
  phone: 'fieldPhone', email: 'fieldEmail', terms: 'consentRow'
};

VB.validationProblems = () => {
  const d = VB.draft;
  const problems = [];
  if (!d.firstName.trim()) problems.push('firstName');
  if (!d.lastName.trim()) problems.push('lastName');
  if (!VB.isValidPhone(d.countryCode, d.phone)) problems.push('phone');
  if (!VB.isValidEmail(d.email)) problems.push('email');
  const avail = VB.availableRange(d.start, d.end, d.variantId);
  if (avail <= 0 || d.quantity > avail) problems.push('availability');
  /* La formule doit couvrir les dates choisies. Les deux se règlent
     séparément — un calendrier, des boutons de formule — et rien ne les
     recoupait : on pouvait retenir huit dates et rester sur « Journée ».
     Le serveur refuse désormais d'émettre une telle facture ; ce contrôle-ci
     est là pour que le client le sache avant de payer, pas après. */
  if (VB.joursImmobilises(d) > VB.currentOption(d).joursCouverts) problems.push('formule');
  if (!d.acceptedTerms) problems.push('terms');
  return problems;
};

VB.alertMessage = problems => {
  const missing = [];
  if (problems.includes('firstName')) missing.push('votre prénom');
  if (problems.includes('lastName')) missing.push('votre nom');
  if (problems.includes('phone')) missing.push('un numéro de téléphone valide');
  if (problems.includes('email')) missing.push('une adresse e-mail valide');
  let msg = '';
  if (missing.length) msg += `Merci de renseigner ${VB.joinFr(missing)}.`;
  if (problems.includes('availability')) {
    if (msg) msg += ' ';
    msg += "Il ne reste pas assez de vélos disponibles sur la période choisie : ajustez les dates ou la quantité.";
  }
  if (problems.includes('formule')) {
    if (msg) msg += ' ';
    const o = VB.currentOption(VB.draft);
    const jours = VB.joursImmobilises(VB.draft);
    msg += `La formule « ${o.label} » couvre ${o.joursCouverts} `
      + `jour${o.joursCouverts > 1 ? 's' : ''}, or vous avez choisi ${jours} `
      + `dates : choisissez la formule qui correspond à vos dates, ou réduisez `
      + `la période.`;
  }
  if (problems.includes('terms')) {
    if (msg) msg += ' ';
    msg += "Merci d'accepter les conditions générales de location.";
  }
  return msg;
};

VB.showFormAlert = problems => {
  const el = document.getElementById('formAlert');
  if (!el) return;
  el.textContent = '⚠ ' + VB.alertMessage(problems);
  el.classList.add('visible');
  Object.entries(VB.FIELD_IDS).forEach(([key, id]) => {
    document.getElementById(id)?.classList.toggle('field-error', problems.includes(key));
  });
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
};

VB.hideFormAlert = () => {
  const el = document.getElementById('formAlert');
  if (!el) return;
  el.classList.remove('visible');
  Object.values(VB.FIELD_IDS).forEach(id => document.getElementById(id)?.classList.remove('field-error'));
};

VB.refreshValidation = () => {
  const el = document.getElementById('formAlert');
  if (!el || !el.classList.contains('visible')) return; // ne réagit qu'après une tentative
  const problems = VB.validationProblems();
  if (problems.length === 0) VB.hideFormAlert(); else VB.showFormAlert(problems);
};

/* ---------- Rafraîchissements partiels ---------- */

VB.refreshCalendar = () => {
  const el = document.getElementById('calendar');
  if (el) el.innerHTML = VB.renderCalendar(VB.draft);
};
VB.refreshSummary = () => {
  const el = document.getElementById('summary');
  if (el) el.innerHTML = VB.renderSummary(VB.draft);
};
VB.refreshStepper = () => {
  const el = document.getElementById('stepper');
  if (el) el.innerHTML = VB.renderStepper(VB.draft);
  const warn = document.getElementById('stepperWarning');
  if (warn) warn.style.display = VB.availableRange(VB.draft.start, VB.draft.end, VB.draft.variantId) > 0 ? 'none' : '';
};

/* ---------- Boîte de dialogue ---------- */

VB.openDialog = ({ title, message, confirmLabel, cancelLabel, danger, onConfirm }) => {
  const backdrop = document.getElementById('dialogBackdrop');
  document.getElementById('dialogTitle').textContent = title;
  document.getElementById('dialogMessage').textContent = message;
  const confirmBtn = document.getElementById('dialogConfirm');
  confirmBtn.textContent = confirmLabel;
  confirmBtn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
  confirmBtn.onclick = onConfirm;
  document.getElementById('dialogCancel').textContent = cancelLabel;
  backdrop.classList.add('open');
  confirmBtn.focus();
};

VB.closeDialog = () => document.getElementById('dialogBackdrop').classList.remove('open');

VB.notify = message => VB.openDialog({
  title: 'Réservation annulée',
  message,
  confirmLabel: 'OK',
  cancelLabel: 'Fermer',
  danger: false,
  onConfirm: () => VB.closeDialog()
});

/* ---------- Annulation ---------- */

VB.askCancel = id => {
  const r = VB.reservationById(id);
  if (!r) return;
  VB.openDialog({
    title: 'Annuler cette réservation ?',
    message: VB.cancellationWarning(r.totalPrice, VB.departureInstant(r), VB.amountPaid(r)),
    confirmLabel: "Confirmer l'annulation",
    cancelLabel: 'Conserver ma réservation',
    danger: true,
    onConfirm: () => VB.doCancel(id)
  });
};

VB.doCancel = async id => {
  VB.closeDialog();
  const r = VB.reservationById(id);
  if (!r) return;

  // En mode Firebase, l'annulation rend les vélos au stock dans la même
  // transaction qui marque la réservation annulée. Si elle échoue, on
  // n'émet aucun avoir : mieux vaut ne rien faire qu'un remboursement
  // pour une réservation restée active côté serveur.
  if (VB.Remote?.active && VB.Accounts.currentId()) {
    try {
      await VB.Remote.cancelReservation(r);
    } catch (error) {
      VB.notify("Annulation impossible : " + (error?.message || 'réessayez dans un instant.'));
      return;
    }
  }

  const departure = VB.departureInstant(r);
  const paid = VB.amountPaid(r);
  const fee = VB.cancellationFee(r.totalPrice, departure, paid);
  const refund = VB.cancellationRefund(r.totalPrice, departure, paid);
  // Location commencée : pas d'avoir. Sinon l'avoir couvre aussi le solde
  // non réglé, même quand rien n'est remboursé.
  const credit = VB.round2(r.totalPrice - fee);
  const creditNote = !VB.isUnpaid(r) && !VB.hasStarted(departure) && credit > 0
    ? await VB.issueCreditNote(r, refund, fee) : null;

  // Le serveur recalcule les frais et le remboursement depuis la facture qu'il
  // a émise et depuis SON horloge. Quand il a répondu, ses montants
  // l'emportent : une horloge de navigateur fausse ne doit pas décider d'un
  // remboursement.
  const fraisRetenus = typeof creditNote?.cancellationFee === 'number' ? creditNote.cancellationFee : fee;
  const rembourse = typeof creditNote?.refundedAmount === 'number' ? creditNote.refundedAmount : refund;

  r.status = 'cancelled';
  r.cancelledAt = new Date();
  r.cancellationFee = fraisRetenus;
  r.refundedAmount = rembourse;
  r.creditNoteNumber = creditNote ? creditNote.number : null;
  if (['paid', 'deposit'].includes(r.paymentStatus) && rembourse > 0) r.paymentStatus = 'refunded';
  VB.saveReservations();
  if (VB.Remote?.active && VB.Accounts.currentId()) {
    // Le détail comptable de l'annulation (frais, avoir) rejoint le serveur.
    VB.Remote.updateReservation(r).catch(e => console.warn('[VB] Avoir non synchronisé :', e));
  }
  VB.render();
  VB.notify(VB.isUnpaid(r)
    ? "Votre réservation est annulée. Aucun paiement n'avait été encaissé."
    : VB.cancellationResultMessage(fraisRetenus, rembourse, creditNote ? creditNote.number : null));
};

VB.askRemove = id => VB.openDialog({
  title: 'Retirer cette réservation ?',
  message: 'La réservation disparaîtra de cette liste. Les factures et avoirs déjà émis sont conservés.',
  confirmLabel: 'Retirer',
  cancelLabel: 'Conserver',
  danger: true,
  onConfirm: () => {
    VB.closeDialog();
    const r = VB.removeReservation(id);
    if (r && VB.Remote?.active && VB.Accounts.currentId()) {
      // Sans cette synchronisation, l'écoute Firestore en cours renverrait la
      // réservation telle que le serveur la connaît encore — sans `hiddenAt`
      // — et l'annulerait de la vue au prochain instantané.
      VB.Remote.updateReservation(r).catch(e => console.warn('[VB] Masquage non synchronisé :', e));
    }
    VB.navigate({ name: 'reservations' });
  }
});

/* ---------- Paiement ---------- */

VB.isCardFormValid = () => {
  const digits = id => (document.getElementById(id)?.value || '').replace(/\D/g, '');
  return digits('cardNumber').length >= 13
    && digits('cardExpiry').length === 4
    && [3, 4].includes(digits('cardCVC').length);
};

VB.refreshCardButton = () => {
  const btn = document.getElementById('payCardBtn');
  if (btn) btn.disabled = !VB.isCardFormValid();
};

VB.pay = async method => {
  // L'écoute Firestore redessine l'écran dès que la réservation est
  // enregistrée, donc réactive les boutons pendant le paiement : sans ce
  // verrou, un second clic créerait une seconde réservation.
  if (VB._paiementEnCours) return;
  VB._paiementEnCours = true;
  try { await VB.encaisser(method); } finally { VB._paiementEnCours = false; }
};

VB.encaisser = async method => {
  // Le rôle a pu tomber (déconnexion) pendant que l'écran était ouvert.
  if (!VB.peutPayer()) return VB.render();
  if (method === 'card' && !VB.isCardFormValid()) return;

  // Avant d'encaisser : le stock a pu changer depuis l'ouverture du
  // formulaire. Refuser ici coûte un message ; refuser après avoir encaissé
  // coûte un remboursement à faire à la main.
  const problem = VB.validateDraft(VB.draft);
  if (problem) {
    VB.showPaymentProblem(problem);
    return;
  }

  const applePayBtn = document.getElementById('applePayBtn');
  const cardBtn = document.getElementById('payCardBtn');
  // Les libellés sont dynamiques (« Payer 78,00 € ») : on les relève avant de
  // les remplacer, pour pouvoir les remettre tels quels en cas de refus.
  VB._payLabels = {
    applePay: applePayBtn?.innerHTML ?? null,
    card: cardBtn?.textContent ?? null
  };
  [applePayBtn, cardBtn].forEach(b => { if (b) b.disabled = true; });
  if (method === 'applePay' && applePayBtn) applePayBtn.innerHTML = '<span class="spinner"></span>';
  else if (cardBtn) cardBtn.textContent = 'Paiement en cours…';

  const plan = VB.draft.paymentPlan === 'deposit' ? 'deposit' : 'full';
  const dueNow = VB.dueNow(VB.computeTotal(VB.draft), plan);
  const enLigne = !!(VB.Remote?.active && VB.Accounts.currentId());
  // Connecté, c'est le serveur qui encaisse, une fois la réservation
  // enregistrée. Sinon, démonstration locale : le paiement est simulé ici.
  const result = enLigne ? null : await VB.chargePayment(dueNow, method);
  const d = VB.draft;
  const option = VB.currentOption(d);

  const reservation = {
    id: 'r-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    start: d.start, end: d.end, quantity: d.quantity,
    variantId: d.variantId, variantLabel: VB.variantById(d.variantId).size,
    // `pricingOptionId` part avec la réservation : c'est par lui que le serveur
    // retrouve la formule dans SA grille tarifaire pour recalculer la facture.
    // Sans lui, il retombe sur le libellé, ce qui marche mais se casse à la
    // moindre retouche de libellé.
    pricingOptionId: option.id,
    pricingLabel: option.label, pricePerUnit: VB.prixFormuleDuBrouillon(d),
    extras: VB.selectedExtras(d),
    // La combinaison de chaque vélo, et le relevé des ressources rares
    // qu'elle immobilise. Le second se déduit de la première, mais il
    // part avec la réservation : c'est lui que la transaction décrémente
    // et que les règles Firestore figent.
    lignes: (d.lignes || []).map(l => ({ avant: l.avant, arriere: l.arriere })),
    accessoires: VB.accessoiresFactures(d),
    ressources: VB.ressourcesDe(d),
    includesDelivery: d.includesDelivery, deliveryFee: VB.BIKE.deliveryFee,
    totalPrice: VB.computeTotal(d),
    firstName: d.firstName.trim(), lastName: d.lastName.trim().toUpperCase(),
    countryCode: d.countryCode, phone: d.phone.trim(), email: d.email.trim(),
    notes: d.notes.trim(),
    createdAt: new Date(), acceptedTermsAt: new Date(),
    status: 'confirmed', paymentStatus: 'pending', paymentMethod: method,
    paymentPlan: plan, amountPaid: 0,
    paymentReference: null, paidAt: null,
    invoiceNumber: null,
    cancelledAt: null, cancellationFee: null, refundedAmount: null, creditNoteNumber: null
  };

  reservation.accountId = VB.Accounts.currentId();
  const marquerPaye = (montant, reference, date) => {
    reservation.paymentStatus = plan === 'deposit' ? 'deposit' : 'paid';
    reservation.amountPaid = montant;
    reservation.paymentReference = reference;
    reservation.paidAt = date;
  };

  // Enregistrement. En mode Firebase, c'est la transaction qui fait autorité :
  // elle relit le stock au moment de l'écriture, donc deux réservations
  // simultanées ne peuvent pas passer toutes les deux. Le contrôle local
  // ci-dessous ne sert qu'à donner un message immédiat en mode hors-ligne.
  if (enLigne) {
    try {
      await VB.Remote.commitReservation(reservation);
    } catch (error) {
      VB.showPaymentProblem(
        (error?.message || 'Enregistrement impossible.')
        + " Aucune réservation n'a été enregistrée et aucune facture n'a été émise."
      );
      return;
    }

    // L'encaissement vient APRÈS l'enregistrement : le serveur calcule le
    // montant depuis la réservation, et les vélos sont tenus pendant qu'on paie.
    try {
      const encaissement = await VB.Remote.creerPaiement(reservation.id);
      if (encaissement?.statut !== 'payé') {
        // Revolut rend un `checkoutUrl` à régler. L'aller-retour vers sa page
        // reste à écrire : d'ici là, on ne tient pas une réservation impayée.
        throw new Error("Le paiement en ligne n'est pas encore disponible.");
      }
      marquerPaye(encaissement.montant, encaissement.reference, new Date());
    } catch (error) {
      await VB.libererImpayee(reservation);
      VB.showPaymentProblem(`${error.message} Votre réservation n'a pas été conservée et rien n'a été débité.`);
      return;
    }
  } else {
    // Dernier contrôle, après l'attente du paiement : c'est pendant cette
    // attente que le stock peut avoir été pris. Aucune facture n'est émise si
    // la réservation n'est pas enregistrable.
    const lateProblem = VB.validateDraft(reservation);
    if (lateProblem) {
      VB.showPaymentProblem(
        lateProblem + " Aucune réservation n'a été enregistrée et aucune facture n'a été émise."
      );
      return;
    }
    marquerPaye(result.amount, result.transactionReference, result.processedAt);
  }

  // La facture est demandée au serveur, qui la numérote et la chiffre. En
  // repli — fonctions pas déployées, pas de compte — un document local marqué
  // `DEMO-` est fabriqué ici, et l'écran le signale.
  const invoice = await VB.issueInvoice(reservation, method);
  reservation.invoiceNumber = invoice.number;
  VB.state.reservations.push(reservation);
  VB.saveReservations();
  // La réservation distante porte désormais le numéro de facture.
  if (VB.Remote?.active && VB.Accounts.currentId()) {
    VB.Remote.updateReservation(reservation).catch(e => console.warn('[VB] Facture non synchronisée :', e));
  }
  // La confirmation prend la place du paiement, et le brouillon s'efface :
  // Précédent ne doit pas rouvrir un paiement déjà fait.
  VB.draft = null;
  VB.navigate({ name: 'confirmation', reservation, invoice }, { remplacer: true });
};

/** Rend au stock une réservation enregistrée mais pas payée. Sans cela, un
    paiement refusé immobiliserait les vélos pour rien. */
VB.libererImpayee = async reservation => {
  try {
    await VB.Remote.cancelReservation({
      ...reservation, status: 'cancelled', cancelledAt: new Date(),
      cancellationFee: 0, refundedAmount: 0
    });
  } catch (e) {
    console.warn('[VB] Réservation impayée non libérée :', e);
  }
};

/** Affiche un refus au-dessus des boutons de paiement et les réactive. */
VB.showPaymentProblem = message => {
  const applePayBtn = document.getElementById('applePayBtn');
  const cardBtn = document.getElementById('payCardBtn');
  const labels = VB._payLabels || {};
  if (applePayBtn) {
    applePayBtn.disabled = false;
    if (labels.applePay != null) applePayBtn.innerHTML = labels.applePay;
  }
  if (cardBtn) {
    cardBtn.disabled = !VB.isCardFormValid();
    if (labels.card != null) cardBtn.textContent = labels.card;
  }

  let slot = document.getElementById('paymentProblem');
  if (!slot) {
    slot = document.createElement('div');
    slot.id = 'paymentProblem';
    slot.className = 'notice notice-warning';
    slot.setAttribute('role', 'alert');
    const anchor = cardBtn || applePayBtn;
    anchor?.parentNode?.insertBefore(slot, anchor);
  }
  slot.textContent = message;
  slot.scrollIntoView({ block: 'center', behavior: 'smooth' });
};


/* ---------- Comptes : en-tête et actions ---------- */

/** L'entrée de menu du loueur. Absente pour tout le monde sauf lui.
 *
 *  C'est un confort d'affichage, pas une protection : masquer un bouton
 *  n'empêche personne d'appeler l'API. Ce qui protège, ce sont les règles
 *  Firestore, qui refusent les requêtes non filtrées à tout compte absent de
 *  `config/admins`. */
VB.renderLoueurNav = () => {
  const slot = document.getElementById('loueurNav');
  if (!slot) return;
  slot.innerHTML = VB.state.loueur
    ? '<button class="nav-link" data-nav="loueur" type="button">Loueur</button>'
    : '';
};

VB.renderAuthNav = () => {
  const slot = document.getElementById('authNav');
  if (!slot) return;
  const account = VB.Accounts.current();
  slot.innerHTML = account
    ? `<button class="nav-link account-chip" data-nav="account" type="button" title="${VB.esc(account.email)}">
         <span class="account-avatar" aria-hidden="true">${VB.esc(account.firstName.charAt(0).toUpperCase() || '?')}</span>
         <span class="account-chip-name">${VB.esc(account.firstName)}</span>
       </button>`
    : `<button class="nav-link" data-action="go-signin" type="button">Se connecter</button>`;
};

VB.showAuthError = message => {
  const el = document.getElementById('formAlert');
  if (!el) return;
  el.textContent = '⚠ ' + message;
  el.classList.add('visible');
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
};

VB.hideAuthError = () => document.getElementById('formAlert')?.classList.remove('visible');

VB.val = id => (document.getElementById(id)?.value || '');

VB.handleSignUp = async () => {
  VB.hideAuthError();
  const firstName = VB.val('authFirstName').trim();
  const lastName = VB.val('authLastName').trim();
  const email = VB.val('authEmail').trim();
  const countryCode = VB.val('authCountryCode') || VB.DEFAULT_COUNTRY_CODE;
  const phone = VB.val('authPhone').trim();
  const password = VB.val('authPassword');
  const password2 = VB.val('authPassword2');

  const missing = [];
  if (!firstName) missing.push('votre prénom');
  if (!lastName) missing.push('votre nom');
  if (!VB.isValidPhone(countryCode, phone)) missing.push('un numéro de téléphone valide');
  if (!VB.isValidEmail(email)) missing.push('une adresse e-mail valide');
  if (missing.length) return VB.showAuthError(`Merci de renseigner ${VB.joinFr(missing)}.`);

  const pwProblem = VB.passwordProblem(password);
  if (pwProblem) return VB.showAuthError(pwProblem);
  if (password !== password2) return VB.showAuthError('Les deux mots de passe ne correspondent pas.');

  const result = await VB.Accounts.signUp({ firstName, lastName, email, countryCode, phone, password });
  if (!result.ok) return VB.showAuthError(result.error);

  VB.Accounts.setSession(result.account.id);
  const claimed = await VB.claimGuestReservations(result.account);
  const enAttente = !claimed && VB.Accounts.distant()
    ? VB.state.reservations.filter(r => !r.accountId && r.email
        && VB.Accounts.normalizeEmail(r.email) === result.account.email).length
    : 0;
  VB.navigate({ name: 'reservations' });
  VB.openDialog({
    title: 'Compte créé',
    message: claimed > 0
      ? `Bienvenue ${result.account.firstName} ! ${claimed} réservation${claimed > 1 ? 's' : ''} faite${claimed > 1 ? 's' : ''} avec cette adresse e-mail ${claimed > 1 ? 'ont' : 'a'} été rattachée${claimed > 1 ? 's' : ''} à votre compte.`
      : enAttente > 0
        ? `Bienvenue ${result.account.firstName} ! Un courriel de vérification vient de vous être envoyé. Une fois l'adresse confirmée, reconnectez-vous pour rattacher à ce compte ${enAttente} réservation${enAttente > 1 ? 's' : ''} faite${enAttente > 1 ? 's' : ''} sans compte avec cette adresse.`
        : `Bienvenue ${result.account.firstName} ! Vos prochaines réservations seront rattachées à ce compte.`,
    confirmLabel: 'OK', cancelLabel: 'Fermer', danger: false,
    onConfirm: () => VB.closeDialog()
  });
};

VB.handleSignIn = async () => {
  VB.hideAuthError();
  const email = VB.val('authEmail').trim();
  const password = VB.val('authPassword');
  if (!email || !password) return VB.showAuthError('Merci de renseigner votre adresse e-mail et votre mot de passe.');

  const result = await VB.Accounts.signIn(email, password);
  if (!result.ok) return VB.showAuthError(result.error);

  VB.Accounts.setSession(result.account.id);
  const claimed = await VB.claimGuestReservations(result.account);
  VB.navigate({ name: 'reservations' });
  if (claimed > 0) {
    VB.openDialog({
      title: 'Réservations retrouvées',
      message: `${claimed} réservation${claimed > 1 ? 's' : ''} faite${claimed > 1 ? 's' : ''} sans compte avec cette adresse e-mail ${claimed > 1 ? 'ont' : 'a'} été rattachée${claimed > 1 ? 's' : ''} à votre compte.`,
      confirmLabel: 'OK', cancelLabel: 'Fermer', danger: false,
      onConfirm: () => VB.closeDialog()
    });
  }
};

VB.handleGoogleSignIn = async () => {
  VB.hideAuthError();
  const result = await VB.Accounts.signInWithGoogle();
  if (!result.ok) return VB.showAuthError(result.error);
  if (result.redirection) return;   // la page part en redirection, rien à faire

  const claimed = await VB.claimGuestReservations(result.account);

  // Un dossier à trous ne doit pas entrer dans l'application : facture sans
  // nom, client injoignable. On passe par le complément d'abord.
  if (result.profilIncomplet) return VB.navigate({ name: 'completeProfile' });

  VB.navigate({ name: 'reservations' });
  if (claimed > 0) {
    VB.openDialog({
      title: 'Réservations retrouvées',
      message: `${claimed} réservation${claimed > 1 ? 's' : ''} faite${claimed > 1 ? 's' : ''} sans compte avec cette adresse e-mail ${claimed > 1 ? 'ont' : 'a'} été rattachée${claimed > 1 ? 's' : ''} à votre compte.`,
      confirmLabel: 'OK', cancelLabel: 'Fermer', danger: false,
      onConfirm: () => VB.closeDialog()
    });
  }
};

VB.handleCompleteProfile = async () => {
  VB.hideAuthError();
  const firstName = VB.val('cpFirstName').trim();
  const lastName = VB.val('cpLastName').trim();
  const countryCode = VB.val('cpCountryCode') || VB.DEFAULT_COUNTRY_CODE;
  const phone = VB.val('cpPhone').trim();

  const missing = [];
  if (!firstName) missing.push('votre prénom');
  if (!lastName) missing.push('votre nom');
  if (!VB.isValidPhone(countryCode, phone)) missing.push('un numéro de téléphone valide');
  if (missing.length) return VB.showAuthError(`Merci de renseigner ${VB.joinFr(missing)}.`);

  const result = await VB.Accounts.completeProfile({ firstName, lastName, countryCode, phone });
  if (!result.ok) return VB.showAuthError(result.error);

  VB.navigate({ name: 'reservations' });
  VB.openDialog({
    title: 'Compte prêt',
    message: `Bienvenue ${result.account.firstName} ! Vos prochaines réservations seront rattachées à ce compte.`,
    confirmLabel: 'OK', cancelLabel: 'Fermer', danger: false,
    onConfirm: () => VB.closeDialog()
  });
};

VB.handleSignOut = () => VB.openDialog({
  title: 'Se déconnecter ?',
  message: "Vos réservations restent enregistrées et vous les retrouverez à la prochaine connexion sur ce navigateur.",
  confirmLabel: 'Se déconnecter',
  cancelLabel: 'Rester connecté',
  danger: true,
  onConfirm: () => {
    VB.closeDialog();
    VB.Accounts.clearSession();
    VB.navigate({ name: 'home' });
  }
});

VB.handleChangePassword = async () => {
  VB.hideAuthError();
  const account = VB.Accounts.current();
  if (!account) return;
  const current = VB.val('pwCurrent');
  const next = VB.val('pwNew');

  const pwProblem = VB.passwordProblem(next);
  if (pwProblem) return VB.showAuthError(pwProblem);

  const result = await VB.Accounts.changePassword(account.id, current, next);
  if (!result.ok) return VB.showAuthError(result.error);

  VB.render();
  VB.openDialog({
    title: 'Mot de passe mis à jour',
    message: 'Votre nouveau mot de passe est actif.',
    confirmLabel: 'OK', cancelLabel: 'Fermer', danger: false,
    onConfirm: () => VB.closeDialog()
  });
};

/* ---------- Thème ---------- */

VB.THEME_KEY = 'velobriere-web-theme';

VB.applyTheme = theme => {
  document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
  const btn = document.getElementById('themeToggle');
  if (btn) {
    const isDark = theme === 'dark';
    btn.textContent = isDark ? '☀' : '☾';
    btn.setAttribute('aria-label', isDark ? 'Passer en thème clair' : 'Passer en thème sombre');
  }
};

VB.toggleTheme = () => {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const next = isDark ? 'light' : 'dark';
  try { localStorage.setItem(VB.THEME_KEY, next); } catch (e) { /* stockage indisponible */ }
  VB.applyTheme(next);
};

/* ---------- Évènements (délégation) ---------- */

VB.bindEvents = () => {
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-action], [data-nav], [data-legal], [data-reservation], [data-invoice], [data-cancel], [data-remove], [data-option], [data-day], [data-month], [data-qty], [data-pay], [data-plan], [data-auth], [data-variant], [data-loueur-filtre], [data-slot], [data-ligne], [data-vue3d]');
    if (!t) return;

    // Navigation principale
    if (t.dataset.nav) {
      const map = {
        home: { name: 'home' },
        bike: { name: 'bike' },
        reservations: { name: 'reservations' },
        loueur: { name: 'loueur' },
        legal: { name: 'legal' },
        account: VB.Accounts.currentId() ? { name: 'account' } : { name: 'signin' }
      };
      return VB.navigate(map[t.dataset.nav]);
    }

    switch (t.dataset.action) {
      case 'open-bike': return VB.navigate({ name: 'bike' });
      case 'go-fiche': return VB.navigate({ name: 'fiche' });
      case 'go-home': return VB.navigate({ name: 'home' });
      case 'go-reservations': return VB.navigate({ name: 'reservations' });
      case 'go-legal': return VB.navigate({ name: 'legal' });
      case 'go-signin': return VB.navigate({ name: 'signin' });
      case 'go-signup': return VB.navigate({ name: 'signup' });
      case 'go-account': return VB.navigate({ name: 'account' });
      case 'start-booking':
        VB.draft = VB.newDraft();
        VB.clampQuantity(VB.draft);
        return VB.navigate({ name: 'booking' });
      case 'back-to-booking': return VB.navigate({ name: 'booking' });
      case 'back-to-reservation': return VB.navigate({ name: 'reservation', id: t.dataset.reservation });
      case 'go-checkout': {
        const problems = VB.validationProblems();
        if (problems.length) return VB.showFormAlert(problems);
        VB.hideFormAlert();
        return VB.navigate({ name: 'checkout' });
      }
    }

    if (t.dataset.legal) return VB.navigate({ name: 'legalDoc', id: t.dataset.legal });
    // Filtre du planning du loueur : on rerend sur place, sans changer de route
    // ni remonter en haut de page.
    if (t.dataset.loueurFiltre) {
      VB.state.loueurFiltre = t.dataset.loueurFiltre;
      return VB.render();
    }

    if (t.dataset.reservation && !t.dataset.action) return VB.navigate({ name: 'reservation', id: t.dataset.reservation });
    if (t.dataset.invoice) return VB.navigate({ name: 'invoice', id: t.dataset.invoice });
    if (t.dataset.cancel) return VB.askCancel(t.dataset.cancel);
    if (t.dataset.remove) return VB.askRemove(t.dataset.remove);
    // Changement de formule de paiement : mise à jour sur place, pour ne pas
    // effacer la saisie de carte en cours.
    if (t.dataset.plan) {
      VB.draft.paymentPlan = t.dataset.plan;
      document.querySelectorAll('[data-plan]').forEach(b =>
        b.setAttribute('aria-pressed', b.dataset.plan === t.dataset.plan));
      const total = VB.computeTotal(VB.draft);
      const due = VB.dueNow(total, t.dataset.plan);
      document.getElementById('payCardBtn').textContent = `Payer ${VB.formatEUR(due)}`;
      document.getElementById('dueNow').textContent = VB.formatEUR(due);
      document.getElementById('balanceLater').textContent = VB.formatEUR(VB.round2(total - due));
      return;
    }
    if (t.dataset.pay) return VB.pay(t.dataset.pay);
    if (t.dataset.auth) {
      switch (t.dataset.auth) {
        case 'signup': return VB.handleSignUp();
        case 'signin': return VB.handleSignIn();
        case 'signout': return VB.handleSignOut();
        case 'google': return VB.handleGoogleSignIn();
        case 'complete-profile': return VB.handleCompleteProfile();
        case 'change-password': return VB.handleChangePassword();
      }
    }

    // Choix de la taille : sur la fiche vélo (avant réservation) ou dans le formulaire
    if (t.dataset.variant) {
      VB.selectedVariantId = t.dataset.variant;
      if (VB.state.route.name === 'booking' && VB.draft) {
        VB.draft.variantId = t.dataset.variant;
        VB.clampQuantity(VB.draft);
        VB.render();          // le calendrier et les stocks changent de taille
      } else {
        VB.render();          // fiche vélo : photo et disponibilité suivent
      }
      return;
    }

    // Formulaire de réservation
    /* Un emplacement ne reçoit qu'une chose : choisir remplace, il n'y a
       donc rien à décocher. `data-acc` vide veut dire « rien ici ». */
    if (t.dataset.vue3d) {
      VB.Scene3D.regarder(Number(t.dataset.vue3d));
      document.querySelectorAll('[data-vue3d]').forEach(b =>
        b.setAttribute('aria-pressed', b.dataset.vue3d === t.dataset.vue3d));
      return;
    }

    if (t.dataset.slot) {
      const ligne = VB.draft.lignes[VB.draft.ligneActive];
      ligne[t.dataset.slot] = t.dataset.acc || null;
      return VB.redessinerConfigurateur();
    }

    if (t.dataset.ligne !== undefined) {
      VB.draft.ligneActive = Number(t.dataset.ligne);
      return VB.redessinerConfigurateur();
    }

    if (t.dataset.option) {
      const d = VB.draft;
      d.pricingOptionId = t.dataset.option;
      /* Changer de formule change la durée, donc les dates. Le week-end
         impose en plus un départ le vendredi : si le jour retenu n'en est
         pas un, on avance jusqu'au prochain. Sans ce recalage, le client
         gardait son mardi à l'écran pour une formule qui part le
         vendredi 19 h. */
      if (!VB.departPossible(VB.startOfDay(d.start), VB.currentOption(d))) {
        let j = VB.startOfDay(d.start);
        for (let i = 0; i < 7 && !VB.departPossible(j, VB.currentOption(d)); i++) j = VB.addDays(j, 1);
        d.start = j;
        d.visibleMonth = new Date(j.getFullYear(), j.getMonth(), 1);
      }
      /* La Durée libre attend un second clic pour son retour ; toute autre
         formule n'en attend aucun. On réarme donc à chaque changement. */
      d.poseRetour = VB.currentOption(d).dureeLibre === true;
      VB.alignerDates(d);
      VB.clampQuantity(d);
      document.querySelectorAll('[data-option]').forEach(b =>
        b.setAttribute('aria-pressed', b.dataset.option === t.dataset.option));
      const schedule = document.getElementById('optionSchedule');
      if (schedule) schedule.textContent = VB.currentOption(d).schedule;
      VB.refreshCalendar(); VB.refreshStepper(); VB.refreshSummary();
      return VB.refreshValidation();
    }
    if (t.dataset.month) {
      const delta = Number(t.dataset.month);
      VB.draft.visibleMonth = new Date(VB.draft.visibleMonth.getFullYear(), VB.draft.visibleMonth.getMonth() + delta, 1);
      return VB.refreshCalendar();
    }
    if (t.dataset.day) {
      /* Un seul clic : le jour choisi est le DÉPART, et la formule donne la
         date de fin. Avant, deux clics posaient un intervalle libre que la
         formule ne couvrait pas forcément — c'est le bug signalé par le
         loueur le 31/12/2026. Voir `VB.alignerDates`.

         La Durée libre fait exception, et elle seule : sa durée n'est pas dans
         la grille, donc le second clic pose le retour. Ce n'est pas le défaut
         du 31/12 qui revient — le prix suit ici les dates, au lieu de les
         ignorer, et `VB.alignerDates` ramène de toute façon le retour dans les
         bornes tarifées. */
      const d = VB.draft;
      const jour = VB.fromISO(t.dataset.day);
      const libre = VB.currentOption(d).dureeLibre === true;
      if (libre && d.poseRetour && jour > VB.startOfDay(d.start)) {
        d.end = jour;
        d.poseRetour = false;
      } else {
        d.start = jour;
        d.end = null;          // la fin se repose : `alignerDates` la calcule
        d.poseRetour = libre;
      }
      VB.alignerDates(d);
      VB.clampQuantity(d);
      VB.refreshCalendar(); VB.refreshStepper(); VB.refreshSummary();
      return VB.refreshValidation();
    }
    if (t.dataset.qty) {
      const d = VB.draft;
      const max = Math.max(1, VB.availableRange(d.start, d.end, d.variantId));
      d.quantity = Math.min(max, Math.max(1, d.quantity + Number(t.dataset.qty)));
      VB.refreshStepper(); VB.refreshSummary();
      return VB.refreshValidation();
    }
  });

  // Saisie
  document.addEventListener('input', e => {
    const id = e.target.id;
    if (!VB.draft && !['cardNumber', 'cardExpiry', 'cardCVC'].includes(id)) return;

    switch (id) {
      case 'fieldFirstName': VB.draft.firstName = e.target.value; break;
      case 'fieldLastName': VB.draft.lastName = e.target.value.toUpperCase(); break;
      case 'fieldPhone': VB.draft.phone = e.target.value; break;
      case 'fieldEmail': VB.draft.email = e.target.value; break;
      case 'fieldNotes': VB.draft.notes = e.target.value; return;
      case 'cardNumber': case 'cardExpiry': case 'cardCVC': return VB.refreshCardButton();
      default: return;
    }
    VB.refreshValidation();
  });

  document.addEventListener('change', e => {
    if (!VB.draft) return;
    if (e.target.id === 'fieldCountryCode') { VB.draft.countryCode = e.target.value; VB.refreshValidation(); }
    if (e.target.id === 'fieldDelivery') { VB.draft.includesDelivery = e.target.checked; VB.refreshSummary(); VB.refreshValidation(); }
    if (e.target.classList.contains('field-extra')) {
      const id = e.target.dataset.extra;
      VB.draft.extraIds = e.target.checked
        ? [...VB.draft.extraIds, id]
        : VB.draft.extraIds.filter(x => x !== id);
      VB.refreshSummary(); VB.refreshValidation();
    }
    if (e.target.id === 'fieldTerms') { VB.draft.acceptedTerms = e.target.checked; VB.refreshValidation(); }
  });

  document.getElementById('dialogCancel').addEventListener('click', VB.closeDialog);
  document.getElementById('dialogBackdrop').addEventListener('click', e => {
    if (e.target.id === 'dialogBackdrop') VB.closeDialog();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') VB.closeDialog();
    if (e.key === 'Enter' && e.target.matches('#authEmail, #authPassword, #authPassword2, #authFirstName, #authLastName, #authPhone')) {
      e.preventDefault();
      const btn = document.querySelector('[data-auth="signup"], [data-auth="signin"]');
      if (btn) btn.click();
    }
  });

  document.getElementById('themeToggle').addEventListener('click', VB.toggleTheme);
  document.getElementById('demoReset').addEventListener('click', VB.resetDemo);
};

/* ---------- Démarrage ---------- */

/** Le bandeau du haut annonce « données enregistrées dans ce navigateur
 *  uniquement ». C'est vrai en mode local, faux dès que Firestore est branché :
 *  les réservations partent alors sur un serveur partagé. Le paiement, lui,
 *  reste simulé dans les deux cas.
 *
 *  Un bandeau qui ment sur le traitement des données n'est pas un détail
 *  cosmétique — c'est exactement ce qu'un visiteur lit pour décider s'il
 *  confie son nom et son téléphone. */
VB.majBandeauDemo = () => {
  const el = document.getElementById('demoBarText');
  if (!el) return;
  el.innerHTML = '<strong>Démonstration</strong> — paiement simulé. '
    + 'Vos réservations sont enregistrées chez le loueur.';
};

VB.boot = () => {
  let stored = null;
  try { stored = localStorage.getItem(VB.THEME_KEY); } catch (e) { /* stockage indisponible */ }
  // Par défaut le site est clair, même sur un système réglé en sombre : le
  // thème sombre existe, mais il se choisit, il ne s'impose pas.
  VB.applyTheme(stored === 'dark' ? 'dark' : 'light');
  VB.bootstrapData();
  VB.bindEvents();
  VB.suivreHistorique();
  VB.render();

  // Sans `firebase-config.js` renseigné, cet appel ne télécharge rien et ne
  // change rien : le site reste en mode local. Voir SETUP-FIREBASE.md.
  VB.Remote?.init()
    .then(actif => {
      if (!actif) return;
      VB.majBandeauDemo();
      // La session Firebase est restaurée de façon asynchrone : au premier
      // rendu, personne n'est encore connecté. On réaffiche quand l'état
      // d'authentification arrive, puis à chaque connexion ou déconnexion.
      VB.Remote.onAuthChanged(async user => {
        await VB.Accounts._onAuthChanged(user);

        if (user) {
          // Le rôle d'abord : il décide de ce qu'on écoute. Le loueur suit
          // TOUT le magasin, un client seulement ses propres lignes.
          VB.state.loueur = await VB.Remote.estLoueur();

          if (VB.state.loueur) {
            // Les règles n'acceptent ces requêtes non filtrées que pour un
            // compte listé dans `config/admins`. C'est la moitié de
            // l'application qui manquait : jusqu'ici, personne ne pouvait voir
            // le planning complet depuis l'application elle-même.
            VB.Remote.watchToutesReservations(list => {
              VB.state.reservations = list;
              VB.render();
            });
            VB.Remote.watchToutesFactures(list => {
              VB.state.invoices = list;
              VB.render();
            });
          } else {
            // À partir d'ici, le serveur fait autorité : les réservations
            // affichées sont celles du compte, vues depuis n'importe quel
            // appareil. C'est ce qui manquait pour que le client et le loueur
            // regardent la même chose.
            VB.Remote.watchReservations(list => {
              VB.state.reservations = list;
              VB.render();
            });
            // Les factures viennent elles aussi du serveur, en lecture seule :
            // c'est lui qui les a émises, le navigateur ne fait que les
            // afficher.
            VB.Remote.watchInvoices(list => {
              VB.state.invoices = list;
              VB.render();
            });
          }
        } else {
          // Déconnecté : retour aux réservations et aux documents de
          // démonstration de ce navigateur. Le rôle tombe avec la session.
          VB.Remote.stopWatching();
          VB.state.loueur = false;
          VB.state.reservations = VB.loadReservations();
          VB.state.invoices = VB.loadInvoices();
        }
        VB.render();
      });
    })
    .catch(e => console.warn('[VB] Firebase indisponible :', e));
};

/* La hauteur de l'en-tête varie : une ou deux rangées selon la largeur, et
   le point de bascule dépend de la longueur des libellés. Le bandeau
   d'accueil a besoin de la valeur réelle pour que son texte passe dessous,
   donc on la mesure plutôt que de la deviner. */
VB.suivreHauteurEntete = () => {
  const entete = document.querySelector('.site-header');
  if (!entete) return;
  const poser = () => document.documentElement.style.setProperty(
    '--hauteur-entete', Math.round(entete.getBoundingClientRect().height) + 'px');
  poser();
  if (window.ResizeObserver) new ResizeObserver(poser).observe(entete);
  else window.addEventListener('resize', poser);
};

document.addEventListener('DOMContentLoaded', () => {
  VB.suivreHauteurEntete();
  VB.boot();
});
