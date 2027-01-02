/* Synchronisation Firestore — chargée seulement si une configuration existe.
 *
 * Le SDK est importé dynamiquement : sans `firebase-config.js` renseigné, aucun
 * octet n'est téléchargé et le site fonctionne exactement comme avant, avec ses
 * réservations dans le navigateur.
 *
 * Ce que ce module apporte, et qui était impossible en local :
 *
 *   1. Les réservations sont partagées. Le client qui réserve depuis son
 *      téléphone et le loueur qui consulte depuis le sien voient enfin la même
 *      chose.
 *   2. La double réservation devient impossible. La vérification du stock et
 *      son incrément se font dans UNE transaction Firestore, sur UN document
 *      par variante (`availability/{variantId}`), donc deux réservations
 *      simultanées ne peuvent pas passer toutes les deux.
 *
 *      Depuis décembre 2026 le parc est homogène : une seule variante,
 *      `availability/unique`, qui porte les quatre vélos. Ce document doit
 *      exister dans Firestore, sinon toute réservation est refusée.
 *
 * Le point 2 est le seul qui compte vraiment : c'est ce que les vérifications
 * locales de `VB.validateDraft` ne pourront jamais garantir.
 *
 *   3. Les factures sont émises PAR LE SERVEUR. Le client ne numérote plus :
 *      il appelle `emettreFacture` / `emettreAvoir` et affiche ce qui revient.
 *      Le numéro est alloué dans une transaction Firestore, sur un compteur
 *      que les règles rendent invisible au navigateur. Voir `functions/`.
 *
 * Forme des documents — à garder identique côté iOS :
 *   reservations/{id}        { uid, variantId, startDay, endDay, quantity,
 *                              status, payload }
 *   availability/{variantId} { units, days: { "2026-08-14": 1, … } }
 *   invoices/{reservationId} la facture ; `…-AV` l'avoir. Lecture seule ici.
 *
 * `payload` porte la réservation complète en JSON (client, tarif, facture) ;
 * les champs sortis à côté sont ceux dont les règles de sécurité et le calcul
 * de disponibilité ont besoin.
 */

window.VB = window.VB || {};

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';

let mods = null;
let db = null;
let auth = null;
let fns = null;
let unsubReservations = null;
let unsubInvoices = null;
let unsubToutesReservations = null;
let unsubToutesFactures = null;

/* ---------- Initialisation ---------- */

async function loadConfig() {
  try {
    const m = await import('./firebase-config.js');
    const cfg = m.firebaseConfig;
    return cfg && cfg.apiKey && !String(cfg.apiKey).startsWith('REMPLACER') ? cfg : null;
  } catch {
    return null;
  }
}

/** Branche Firestore si c'est possible. Renvoie `false` en mode local. */
VB.Remote = {
  active: false,

  async init() {
    const config = await loadConfig();
    if (!config) return false;

    const [appMod, authMod, dbMod, fnMod] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-firestore.js`),
      import(`${SDK}/firebase-functions.js`)
    ]);
    mods = { ...authMod, ...dbMod, ...fnMod };

    const app = appMod.initializeApp(config);
    auth = authMod.getAuth(app);
    db = dbMod.getFirestore(app);
    // Même région que Firestore et que les fonctions déployées. Se tromper de
    // région ne donne pas une erreur de région : ça donne « introuvable ».
    fns = fnMod.getFunctions(app, 'europe-west1');
    this.active = true;

    // Chemin de repli de la connexion Google : quand la popup est bloquée, on
    // part en redirection et c'est ici qu'on revient, au chargement suivant.
    // L'échec est volontairement silencieux — l'utilisateur n'a peut-être
    // jamais lancé de connexion.
    try { await mods.getRedirectResult(auth); } catch (e) { /* pas de retour en attente */ }

    return true;
  },

  uid() {
    return auth?.currentUser?.uid ?? null;
  },

  /* ---------- Comptes ----------
     Firebase Auth remplace la simulation de `VB.Accounts` : l'identité est
     vérifiée côté serveur, la session suit d'un appareil à l'autre, et le mot
     de passe n'est jamais stocké ici. Le profil (nom, téléphone) vit à côté,
     dans `users/{uid}` : Auth ne conserve que l'e-mail. */

  /** Prévient à chaque connexion ou déconnexion, y compris au démarrage. */
  onAuthChanged(callback) {
    if (!this.active) return;
    mods.onAuthStateChanged(auth, callback);
  },

  async createAccount(email, password) {
    const cred = await mods.createUserWithEmailAndPassword(auth, email, password);
    return cred.user.uid;
  },

  async signIn(email, password) {
    const cred = await mods.signInWithEmailAndPassword(auth, email, password);
    return cred.user.uid;
  },

  /** Connexion Google.
   *
   *  Popup d'abord, redirection en repli. La popup garde l'utilisateur sur la
   *  page — mais Safari, les navigateurs in-app (Instagram, Facebook) et les
   *  bloqueurs la refusent souvent. La redirection marche partout au prix d'un
   *  rechargement complet ; son retour est récupéré dans `init()`.
   *
   *  @returns {Promise<{uid, email, displayName}|null>} null si l'on est parti
   *           en redirection : la page va se recharger, il n'y a rien à faire.
   */
  async signInWithGoogle() {
    const provider = new mods.GoogleAuthProvider();
    // Forcer le choix du compte : sans cela, un navigateur déjà connecté à un
    // compte Google le réutilise sans rien demander, ce qui est déroutant sur
    // un ordinateur partagé.
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      const cred = await mods.signInWithPopup(auth, provider);
      return {
        uid: cred.user.uid,
        email: (cred.user.email || '').toLowerCase(),
        displayName: cred.user.displayName || ''
      };
    } catch (error) {
      const code = error?.code || '';
      const popupRefusee =
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment';
      if (!popupRefusee) throw error;
      await mods.signInWithRedirect(auth, provider);
      return null;
    }
  },

  /** Vrai si le compte a un mot de passe à changer. Un compte créé via Google
      n'en a pas : lui proposer le formulaire serait une impasse. */
  hasPasswordProvider() {
    return !!auth?.currentUser?.providerData?.some(p => p.providerId === 'password');
  },

  /** L'adresse du compte connecté est-elle prouvée — lien de vérification
   *  cliqué, ou fournisseur qui la vérifie déjà lui-même (Google) ?
   *
   *  Sert à décider si une réservation faite sans compte peut être rattachée
   *  par simple égalité d'adresse (`VB.claimGuestReservations`) : connaître
   *  une adresse n'est pas la posséder, et Firebase Auth laisse créer un
   *  compte avec n'importe quelle adresse sans la prouver. Même raisonnement
   *  que `emailVerified` dans `roleLoueur()`, pour la même raison.
   *
   *  `reload()` est nécessaire : le lien peut avoir été cliqué dans un autre
   *  onglet pendant que celui-ci restait ouvert, et `currentUser.emailVerified`
   *  ne se met sinon à jour qu'à la reconnexion.
   */
  async emailVerified() {
    const user = auth?.currentUser;
    if (!user) return false;
    try { await mods.reload(user); } catch (e) { /* on retombe sur l'état connu */ }
    return !!user.emailVerified;
  },

  /** Envoie le courriel de vérification Firebase pour le compte qui vient de
   *  se créer. Échec volontairement silencieux : ne pas bloquer l'inscription
   *  pour un envoi qu'on peut retenter depuis l'écran de compte. */
  async sendVerificationEmail() {
    const user = auth?.currentUser;
    if (!user) return;
    try { await mods.sendEmailVerification(user); } catch (e) {
      console.warn('[VB] Courriel de vérification non envoyé :', e);
    }
  },

  async signOut() {
    this.stopWatching();
    await mods.signOut(auth);
  },

  /** Firebase exige une authentification récente pour changer un mot de passe. */
  async changePassword(currentPassword, newPassword) {
    const user = auth.currentUser;
    if (!user) throw new Error('Vous devez être connecté.');
    const credential = mods.EmailAuthProvider.credential(user.email, currentPassword);
    await mods.reauthenticateWithCredential(user, credential);
    await mods.updatePassword(user, newPassword);
  },

  async saveProfile(uid, profile) {
    await mods.setDoc(mods.doc(db, 'users', uid), profile, { merge: true });
  },

  async loadProfile(uid) {
    const snap = await mods.getDoc(mods.doc(db, 'users', uid));
    return snap.exists() ? snap.data() : null;
  },

  /** Traduit les codes d'erreur Firebase en messages lisibles.
      Connexion : message identique dans tous les cas, pour ne pas révéler
      si l'adresse existe. */
  errorMessage(error, contexte) {
    const code = error?.code || '';
    if (contexte === 'connexion') {
      if (code.startsWith('auth/too-many-requests')) {
        return 'Trop de tentatives. Réessayez dans quelques minutes.';
      }
      if (code.startsWith('auth/')) return 'Adresse e-mail ou mot de passe incorrect.';
    }
    switch (code) {
      case 'auth/email-already-in-use':
        return 'Un compte existe déjà avec cette adresse e-mail. Connectez-vous plutôt.';
      case 'auth/invalid-email':
        return "L'adresse e-mail n'est pas valide.";
      case 'auth/weak-password':
        return 'Le mot de passe est trop court.';
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Mot de passe actuel incorrect.';
      case 'auth/requires-recent-login':
        return 'Par sécurité, reconnectez-vous avant de changer votre mot de passe.';
      case 'auth/network-request-failed':
        return 'Connexion au serveur impossible. Vérifiez votre accès à Internet.';
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        return 'Connexion Google annulée.';
      case 'auth/account-exists-with-different-credential':
        return "Un compte existe déjà avec cette adresse e-mail, créé avec un mot de passe. Connectez-vous ainsi, ou utilisez une autre adresse Google.";
      case 'auth/unauthorized-domain':
        return "Ce domaine n'est pas autorisé dans la console Firebase (Authentication → Settings → Domaines autorisés).";
      case 'auth/operation-not-allowed':
        return "La connexion Google n'est pas activée dans la console Firebase (Authentication → Sign-in method).";
      default:
        return error?.message || 'Une erreur est survenue.';
    }
  },

  /* ---------- Lecture ---------- */

  /** Le compte connecté est-il celui du loueur ?
   *
   *  L'identifiant vit dans `config/admins`, déposé à la main dans la console :
   *  le changer ne doit pas demander de redéployer quoi que ce soit. Le
   *  document n'est lisible que par un compte qui y figure
   *  (`allow read: if estLoueur()`) : ce sont des adresses personnelles, et la
   *  liste nommerait sinon à un inconnu les comptes qui ouvrent la vue loueur.
   *  Pour tout autre compte la lecture échoue, et le `catch` ci-dessous
   *  retombe sur « client ordinaire » — c'est le bon sens de l'erreur.
   *
   *  ⚠️ Ce booléen décide de ce que l'écran AFFICHE, jamais de ce que le client
   *  a le DROIT de lire. Un navigateur qui le forcerait à `true` verrait un
   *  menu de plus et des requêtes refusées par les règles Firestore. L'autorité
   *  est dans `firestore.rules`, pas ici.
   */
  async estLoueur() {
    if (!this.active || !this.uid()) return false;
    const user = auth?.currentUser;
    if (!user) return false;
    try {
      const snap = await mods.getDoc(mods.doc(db, 'config', 'admins'));
      const data = (snap.exists() && snap.data()) || {};
      return this.roleLoueur(data, {
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified
      });
    } catch (e) {
      // Indéterminé : on retombe sur « client ordinaire ». Se tromper dans ce
      // sens ne montre rien de trop ; l'inverse si.
      console.warn('[VB] Rôle loueur indéterminé :', e);
      return false;
    }
  },

  /** La décision de rôle, à l'état pur : un document `config/admins` et un
   *  compte en entrée, un booléen en sortie. Aucun réseau, aucun état.
   *
   *  Elle est isolée ici pour deux raisons. D'abord parce qu'elle se teste —
   *  une décision d'autorisation ne se relit pas « à l'œil ». Ensuite parce
   *  qu'elle doit se comparer mot à mot avec `estLoueurParEmail()` dans
   *  `firestore.rules`, qui tranche la même question côté serveur.
   *
   *  ⚠️ `emailVerified` n'est pas décoratif. Firebase Auth laisse créer un
   *  compte avec n'importe quelle adresse sans la prouver : sans cette
   *  condition, il suffirait de s'inscrire avec l'adresse du loueur pour
   *  devenir le loueur.
   *
   *  On abaisse l'adresse du compte, JAMAIS les entrées de la liste : les
   *  règles n'ont pas de boucle, elles ne peuvent pas normaliser la liste. Une
   *  entrée mal saisie échoue donc ici exactement comme là-bas, plutôt que
   *  d'afficher un menu que le serveur refuserait ensuite.
   */
  roleLoueur(data, compte) {
    const d = data || {};
    const c = compte || {};

    const emails = Array.isArray(d.emails) ? d.emails : [];
    const email = typeof c.email === 'string' ? c.email.trim().toLowerCase() : '';
    if (c.emailVerified === true && email && emails.includes(email)) return true;

    // Hérité : la liste d'identifiants, conservée pour ne pas enfermer dehors
    // une configuration déjà en place, et comme porte de secours.
    const uids = Array.isArray(d.uids) ? d.uids : [];
    return typeof c.uid === 'string' && !!c.uid && uids.includes(c.uid);
  },

  /** Décode les réservations d'un instantané Firestore. */
  _reservationsDe(snap) {
    return snap.docs
      .map(d => {
        try { return JSON.parse(d.data().payload); } catch { return null; }
      })
      .filter(Boolean)
      .map(r => ({ ...r, start: new Date(r.start), end: new Date(r.end) }));
  },

  /** Écoute les réservations du compte connecté et rafraîchit l'affichage. */
  watchReservations(onChange) {
    if (!this.active || !this.uid()) return;
    this.stopWatching();
    const q = mods.query(
      mods.collection(db, 'reservations'),
      mods.where('uid', '==', this.uid())
    );
    unsubReservations = mods.onSnapshot(q, snap => onChange(this._reservationsDe(snap)));
  },

  /* ---------- Écoutes du loueur ----------
     Les mêmes collections, SANS le filtre `uid ==`. Les règles Firestore
     n'acceptent ces requêtes que pour un compte listé dans `config/admins` ;
     pour tout autre, elles échouent — c'est voulu, et c'est là qu'est la
     sécurité. Le client ne fait que demander. */

  /** Toutes les réservations, pour le loueur. */
  watchToutesReservations(onChange) {
    if (!this.active || !this.uid()) return;
    this.stopWatching();
    unsubToutesReservations = mods.onSnapshot(
      mods.collection(db, 'reservations'),
      snap => onChange(this._reservationsDe(snap)),
      e => console.warn('[VB] Réservations du loueur non synchronisées :', e)
    );
  },

  /** Toutes les factures et tous les avoirs, pour le loueur. */
  watchToutesFactures(onChange) {
    if (!this.active || !this.uid()) return;
    if (unsubToutesFactures) { unsubToutesFactures(); unsubToutesFactures = null; }
    unsubToutesFactures = mods.onSnapshot(
      mods.collection(db, 'invoices'),
      snap => {
        const list = snap.docs
          .map(d => d.data())
          .map(i => ({ ...i, issuedAt: new Date(i.issuedAt) }))
          .sort((a, b) => a.issuedAt - b.issuedAt);
        onChange(list);
      },
      e => console.warn('[VB] Documents du loueur non synchronisés :', e)
    );
  },

  /** Écoute les factures et avoirs du compte connecté.
   *
   *  Lecture seule, et c'est tout ce que le client peut faire : les règles
   *  Firestore interdisent toute écriture dans `invoices`. Ce que le navigateur
   *  affiche est ce que le serveur a émis, sans retouche possible. */
  watchInvoices(onChange) {
    if (!this.active || !this.uid()) return;
    if (unsubInvoices) { unsubInvoices(); unsubInvoices = null; }
    const q = mods.query(
      mods.collection(db, 'invoices'),
      mods.where('uid', '==', this.uid())
    );
    unsubInvoices = mods.onSnapshot(q, snap => {
      const list = snap.docs
        .map(d => d.data())
        .map(i => ({ ...i, issuedAt: new Date(i.issuedAt) }))
        .sort((a, b) => a.issuedAt - b.issuedAt);
      onChange(list);
    }, e => console.warn('[VB] Factures non synchronisées :', e));
  },

  stopWatching() {
    if (unsubReservations) { unsubReservations(); unsubReservations = null; }
    if (unsubInvoices) { unsubInvoices(); unsubInvoices = null; }
    if (unsubToutesReservations) { unsubToutesReservations(); unsubToutesReservations = null; }
    if (unsubToutesFactures) { unsubToutesFactures(); unsubToutesFactures = null; }
  },

  /** Disponibilités publiques d'une variante, pour le calendrier. */
  async availability(variantId) {
    if (!this.active) return null;
    const snap = await mods.getDoc(mods.doc(db, 'availability', variantId));
    return snap.exists() ? snap.data() : null;
  },

  /* ---------- Écriture ---------- */

  /**
   * Enregistre une réservation en garantissant qu'elle ne dépasse pas le stock.
   *
   * Tout se joue dans la transaction : on relit le compteur de la taille au
   * moment de l'écriture, on vérifie chaque jour de la période, et on
   * n'incrémente que si tous passent. Si un autre client a réservé entre-temps,
   * Firestore rejoue la transaction avec les valeurs à jour — c'est cette
   * relecture qui rend la double réservation impossible.
   *
   * @throws {Error} avec un message lisible si le stock manque.
   */
  async commitReservation(reservation) {
    if (!this.active) throw new Error('Synchronisation indisponible.');
    const uid = this.uid();
    if (!uid) throw new Error('Vous devez être connecté pour réserver.');

    const jours = VB.Remote.daysBetween(reservation.start, reservation.end);
    const reservationRef = mods.doc(db, 'reservations', reservation.id);

    /* Les ressources rares de cette réservation : les vélos, et chaque
       accessoire dont le parc n'a pas de quoi servir tout le monde. Un
       panier n'y figure pas — il y en a toujours assez. */
    const ressources = (reservation.ressources && reservation.ressources.length)
      ? reservation.ressources
      : [{ id: reservation.variantId, quantity: reservation.quantity }];

    const refs = ressources.map(r => ({
      ...r,
      ref: mods.doc(db, 'availability', r.id)
    }));

    await mods.runTransaction(db, async tx => {
      /* Firestore impose toutes les lectures avant la première écriture :
         on relit donc l'ensemble des compteurs, puis on vérifie, puis on
         écrit. C'est cette relecture dans la transaction qui rend la
         double réservation impossible — si quelqu'un a réservé
         entre-temps, Firestore rejoue tout avec les valeurs à jour.

         Et c'est bien UNE transaction pour toutes les ressources : si le
         vélo passe mais que le siège manque, rien n'est écrit. Une
         réservation à moitié faite serait pire qu'un refus. */
      const lus = [];
      for (const r of refs) lus.push({ ...r, snap: await tx.get(r.ref) });

      for (const r of lus) {
        if (!r.snap.exists()) {
          throw new Error(VB.Remote.libelleRessource(r.id)
            + " n'est pas configuré. Contactez le loueur.");
        }
        const data = r.snap.data();
        const units = Number(data.units) || 0;
        r.days = { ...(data.days || {}) };

        for (const jour of jours) {
          const pris = Number(r.days[jour]) || 0;
          if (pris + r.quantity > units) {
            throw new Error(VB.Remote.messageManque(r.id, Math.max(0, units - pris), jour));
          }
          r.days[jour] = pris + r.quantity;
        }
      }

      for (const r of lus) tx.update(r.ref, { days: r.days });

      tx.set(reservationRef, {
        uid,
        variantId: reservation.variantId,
        startDay: jours[0],
        endDay: jours[jours.length - 1],
        quantity: reservation.quantity,
        // Ce que la réservation immobilise, figé par les règles au même
        // titre que les dates : sans cela, on pourrait s'ajouter un siège
        // après coup sans repasser par le compteur.
        ressources: ressources.map(r => `${r.id}:${r.quantity}`),
        status: reservation.status,
        payload: JSON.stringify(reservation)
      });
    });
  },

  /** Le nom d'une ressource tel qu'on le dit au client. */
  libelleRessource(id) {
    const a = VB.accessoireById && VB.accessoireById(id);
    if (a) return a.label;
    return 'Ce vélo';
  },

  /** Le message de refus, qui doit nommer ce qui manque : « plus de
      vélos » et « plus de siège enfant » n'appellent pas la même
      réaction du client. */
  messageManque(id, reste, jour) {
    const a = VB.accessoireById && VB.accessoireById(id);
    if (a) {
      return reste <= 0
        ? `${a.label} n'est plus disponible sur la période choisie.`
        : `Il ne reste que ${reste} ${a.label.toLowerCase()} le ${VB.Remote.formatDay(jour)}.`;
    }
    const prec = VB.hasSizeChoice() ? ' de cette taille' : '';
    return reste <= 0
      ? `Plus aucun vélo${prec} n'est disponible sur la période choisie.`
      : `Il ne reste que ${reste} vélo${reste > 1 ? 's' : ''}${prec} `
        + `le ${VB.Remote.formatDay(jour)}.`;
  },

  /**
   * Met à jour le détail d'une réservation existante — numéro de facture,
   * avoir, frais d'annulation — sans toucher aux compteurs.
   *
   * Les champs qui déterminent la disponibilité (taille, dates, quantité) sont
   * figés à la création et les règles de sécurité refusent de les voir changer :
   * seul le contenu comptable évolue.
   */
  async updateReservation(reservation) {
    if (!this.active) return;
    await mods.updateDoc(mods.doc(db, 'reservations', reservation.id), {
      status: reservation.status,
      payload: JSON.stringify(reservation)
    });
  },

  /** Annule une réservation et rend TOUT au stock — vélos et accessoires
      rares — dans la même transaction. Une annulation qui ne rendrait que
      les vélos laisserait un siège immobilisé pour toujours. */
  async cancelReservation(reservation) {
    if (!this.active) throw new Error('Synchronisation indisponible.');

    const jours = VB.Remote.daysBetween(reservation.start, reservation.end);
    const reservationRef = mods.doc(db, 'reservations', reservation.id);

    const ressources = (reservation.ressources && reservation.ressources.length)
      ? reservation.ressources
      : [{ id: reservation.variantId, quantity: reservation.quantity }];

    const refs = ressources.map(r => ({ ...r, ref: mods.doc(db, 'availability', r.id) }));

    await mods.runTransaction(db, async tx => {
      const lus = [];
      for (const r of refs) lus.push({ ...r, snap: await tx.get(r.ref) });

      for (const r of lus) {
        r.days = { ...((r.snap.exists() && r.snap.data().days) || {}) };
        for (const jour of jours) {
          // `max(0, …)` : un compteur ne descend jamais sous zéro, même si
          // une annulation était rejouée deux fois.
          r.days[jour] = Math.max(0, (Number(r.days[jour]) || 0) - r.quantity);
        }
      }

      for (const r of lus) if (r.snap.exists()) tx.update(r.ref, { days: r.days });

      tx.update(reservationRef, {
        status: 'cancelled',
        payload: JSON.stringify({ ...reservation, status: 'cancelled' })
      });
    });
  },

  /* ---------- Facturation ----------
     Le client ne numérote plus. Il désigne une réservation ; le serveur frappe
     le numéro dans une transaction, écrit la facture, et la renvoie.

     Ce que ces deux méthodes N'ENVOIENT PAS : aucun montant, aucun numéro,
     aucune date d'émission. Tout cela est décidé par la fonction, qui recalcule
     les lignes depuis sa propre grille tarifaire. Un navigateur ne peut plus
     se faire établir une facture de 0 €, ni s'attribuer un numéro.

     Les deux renvoient `null` quand le serveur ne répond pas — fonctions pas
     encore déployées (le plan Blaze n'est pas activé), réseau coupé. L'appelant
     retombe alors sur une numérotation locale marquée `DEMO-`, qui n'a aucune
     valeur comptable et qui le dit. */

  /** Vrai quand l'émission serveur est joignable en principe : configuration
      en place et compte connecté. Ne garantit pas que les fonctions sont
      déployées — cela ne se sait qu'en appelant. */
  canIssueInvoices() {
    return this.active && !!fns && !!this.uid();
  },

  /** Demande au serveur l'encaissement d'une réservation — totalité ou acompte.
   *
   *  Aucun montant ne part d'ici : le serveur le calcule depuis sa grille.
   *
   *  ⚠️ Contrairement à l'émission de facture, il n'y a PAS de repli local. Un
   *  serveur muet ne se distingue pas d'un serveur qui n'a pas pu joindre le
   *  prestataire : simuler à la place annoncerait payée une location qui ne
   *  l'est pas. La fonction doit donc être déployée AVANT cet écran.
   *
   *  @throws {Error} avec un message lisible, dans tous les cas d'échec.
   */
  async creerPaiement(reservationId) {
    try {
      const { data } = await mods.httpsCallable(fns, 'creerPaiement')({ reservationId });
      return data;
    } catch (error) {
      console.warn('[VB] Paiement non préparé par le serveur :', error);
      throw new Error(error?.code === 'functions/failed-precondition'
        ? error.message
        : 'Le paiement en ligne est momentanément indisponible.');
    }
  },

  /** Demande la facture de location d'une réservation.
   *  @returns {Promise<object|null>} la facture émise, ou `null` si le serveur
   *           n'a pas répondu (l'appelant fait alors son repli local).
   */
  async emettreFacture(reservationId, paymentMethod) {
    if (!this.canIssueInvoices()) return null;
    try {
      const appel = mods.httpsCallable(fns, 'emettreFacture');
      const { data } = await appel({ reservationId, paymentMethod });
      return data ? { ...data, issuedAt: new Date(data.issuedAt) } : null;
    } catch (error) {
      console.warn('[VB] Facture non émise par le serveur :', this.messageFonction(error));
      return null;
    }
  },

  /** Demande l'avoir d'annulation d'une réservation.
   *
   *  Le montant remboursé et les frais retenus sont calculés par le serveur, à
   *  partir de la facture déjà émise et de SON horloge : un navigateur dont la
   *  date est fausse ne peut pas se faire rembourser une location commencée.
   *
   *  @returns {Promise<object|null>} l'avoir, ou `null` s'il n'y a rien à
   *           créditer ou si le serveur n'a pas répondu.
   */
  async emettreAvoir(reservationId) {
    if (!this.canIssueInvoices()) return null;
    try {
      const appel = mods.httpsCallable(fns, 'emettreAvoir');
      const { data } = await appel({ reservationId });
      return data ? { ...data, issuedAt: new Date(data.issuedAt) } : null;
    } catch (error) {
      console.warn('[VB] Avoir non émis par le serveur :', this.messageFonction(error));
      return null;
    }
  },

  /** Message lisible d'une erreur de fonction appelable. */
  messageFonction(error) {
    const code = error?.code || '';
    if (code === 'functions/not-found' || code === 'functions/unavailable') {
      return "l'émission serveur n'est pas déployée (voir functions/README.md).";
    }
    if (code === 'functions/unauthenticated') return 'compte non connecté.';
    if (code === 'functions/permission-denied') return "cette réservation n'est pas la vôtre.";
    return error?.message || 'erreur inconnue.';
  },

  /* ---------- Utilitaires de dates ---------- */

  /** Liste des jours « AAAA-MM-JJ » couverts par la période, bornes incluses. */
  daysBetween(start, end) {
    const out = [];
    let d = VB.startOfDay(start);
    const last = VB.startOfDay(end);
    while (d <= last) {
      out.push(VB.Remote.dayKey(d));
      d = VB.addDays(d, 1);
    }
    return out.length ? out : [VB.Remote.dayKey(VB.startOfDay(start))];
  },

  /** Clé de jour en heure locale — surtout pas `toISOString()`, qui décale en UTC. */
  dayKey(date) {
    const d = VB.startOfDay(date);
    const mois = String(d.getMonth() + 1).padStart(2, '0');
    const jour = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mois}-${jour}`;
  },

  formatDay(key) {
    const [a, m, j] = key.split('-');
    return `${j}/${m}/${a}`;
  }
};
