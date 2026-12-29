/* Cloud Functions — émission des factures et des avoirs de Mar'O Velo.
 *
 * Ce que ce dossier déplace, et pourquoi
 * --------------------------------------
 * La facture est une pièce que le VENDEUR émet. Jusqu'ici, c'est le navigateur
 * du CLIENT qui la fabriquait : il choisissait le numéro (compteur dans son
 * `localStorage`), la date, et les montants. Trois séries `FA-2026-0001`
 * pouvaient coexister, un vidage de cache remettait le compteur à zéro, et la
 * réinitialisation de la démonstration renumérotait l'historique.
 *
 * Désormais le client ne numérote plus : il DEMANDE. Ce dossier est le seul
 * endroit où un encaissement et une facture naissent.
 *
 *   creerPaiement({ reservationId })                  → l'encaissement
 *   emettreFacture({ reservationId, paymentMethod })  → la facture de location
 *   emettreAvoir({ reservationId })                   → l'avoir d'annulation
 *
 * `emettreFacture` n'émet que si l'encaissement enregistré par le serveur
 * couvre le montant dû. Les deux émissions :
 *   1. vérifient l'identité de l'appelant (propriétaire de la réservation, ou
 *      loueur listé dans `config/admins`) ;
 *   2. recalculent les lignes depuis la grille tarifaire du serveur, sans
 *      jamais reprendre un montant envoyé par le client ;
 *   3. allouent le numéro dans la MÊME transaction Firestore que l'écriture du
 *      document — donc jamais de numéro alloué sans facture ;
 *   4. renvoient la facture complète, que le client se contente d'afficher.
 *
 * Idempotence : l'identifiant du document est dérivé de la réservation
 * (`{reservationId}` pour la facture, `{reservationId}-AV` pour l'avoir). Un
 * double appel — bouton pressé deux fois, réseau qui repart — renvoie la
 * facture déjà émise sans consommer de numéro.
 *
 * PAS DE TVA : Mar'O Velo est en franchise en base (article 293 B du CGI).
 * Aucun taux, aucune ligne de TVA, aucun total hors taxes n'est calculé ici.
 *
 * Déploiement : voir `functions/README.md`. Il exige le plan Blaze, qui n'est
 * pas activé à ce jour.
 */

'use strict';

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const F = require('./facturation');
const T = require('./tarifs');
const { allouerNumero } = require('./numerotation');
const { messageConfirmation } = require('./confirmation');
const P = require('./paiement');

initializeApp();
const db = getFirestore();

// Envoie chaque document déposé dans `mail/` — voir mailer.js pour le pourquoi
// (remplace l'extension Trigger Email, que Firebase arrête le 31/03/2027).
exports.envoyerMail = require('./mailer').envoyerMail;

// Efface chaque semaine ce qui a dépassé sa durée de conservation : purge.js.
exports.purgeAutomatique = require('./purge').purgeAutomatique;

// Même région que Firestore : les données d'une activité française restent en
// Europe, et un aller-retour de moins coûte moins cher.
//
// `maxInstances` est un PLAFOND DE DÉPENSE PAR CONSTRUCTION. Le plan Blaze n'a
// pas de limite de facturation : il facture ce qui s'exécute, quoi qu'il
// arrive. Une alerte budgétaire ne fait que raconter l'emballement après coup ;
// borner les instances l'empêche. Posé ici comme plancher pour tout ce
// dossier, et répété sur chaque fonction pour qu'il soit visible là où on lit
// la fonction.
setGlobalOptions({ region: 'europe-west1', maxInstances: 10 });

/** Plafond par fonction.
 *
 *  Dix instances simultanées pour un loueur avec quatre vélos, c'est déjà très
 *  large : cinq suffisent, et bornent le pire cas plus serré. Firestore met les
 *  appels en file au-delà plutôt que de les refuser.
 *
 *  Une précision qui compte sur le scénario d'emballement habituel — une
 *  fonction déclenchée par une écriture qui réécrit le document qui l'a
 *  déclenchée, donc se rappelle elle-même sans fin : **il ne peut pas se
 *  produire ici.** Les deux fonctions sont `onCall`, pas des déclencheurs
 *  Firestore. Elles ne s'exécutent que sur un appel explicite d'un client
 *  authentifié, jamais sur une écriture. Le plafond reste la bonne discipline,
 *  mais il ne garde pas contre ça — il n'y a rien à garder.
 *
 *  Si une fonction déclenchée par une écriture est ajoutée un jour à ce
 *  dossier, c'est ELLE qui aura besoin du plafond pour de vrai, et il faudra
 *  en plus qu'elle ne réécrive pas son propre document déclencheur. */
const PLAFOND = { maxInstances: 5 };

/** Options des fonctions qui touchent à l'encaissement.
 *
 *  La clé Revolut n'est réclamée que si Revolut est choisi : la déclarer
 *  toujours ferait échouer tout déploiement tant que le secret n'existe pas,
 *  alors que la simulation n'en a pas besoin. `PAIEMENT_FOURNISSEUR` vient de
 *  `functions/.env.<projet>`, lu au déploiement comme à l'exécution. */
const AVEC_PAIEMENT = String(process.env.PAIEMENT_FOURNISSEUR || '').trim().toLowerCase() === 'revolut'
  ? { ...PLAFOND, secrets: ['REVOLUT_API_KEY'] }
  : PLAFOND;

/* ---------- Garde-fous communs ---------- */

function uidAppelant(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Vous devez être connecté.');
  }
  return uid;
}

function identifiantReservation(request) {
  const id = request.data && request.data.reservationId;
  if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{1,120}$/.test(id)) {
    throw new HttpsError('invalid-argument', 'Référence de réservation invalide.');
  }
  return id;
}

/** Le loueur, listé à la main dans `config/admins` depuis la console. */
async function estLoueur(tx, uid) {
  const snap = await tx.get(db.collection('config').doc('admins'));
  const uids = (snap.exists && snap.data().uids) || [];
  return Array.isArray(uids) && uids.includes(uid);
}

/** La réservation, avec son `payload` déjà décodé. */
function lireReservation(snap) {
  if (!snap.exists) {
    throw new HttpsError('not-found', "Cette réservation n'existe pas.");
  }
  const data = snap.data();
  let payload = {};
  try {
    payload = typeof data.payload === 'string' ? JSON.parse(data.payload) : (data.payload || {});
  } catch (e) {
    throw new HttpsError('failed-precondition', 'Le détail de la réservation est illisible.');
  }
  return { ...data, payload };
}

/** Forme renvoyée au client, et stockée telle quelle dans `invoices/{id}`.
 *  Les dates partent en ISO : un `Timestamp` Firestore ne traverse pas un
 *  appel « callable » sans se transformer en objet opaque. */
function documentFacture(opts) {
  return {
    id: opts.id,
    uid: opts.uid,
    number: opts.number,
    kind: opts.kind,
    issuedAt: opts.issuedAt.toISOString(),
    reservationId: opts.reservationId,
    customerName: opts.customerName,
    customerEmail: opts.customerEmail,
    lines: opts.lines,
    total: F.total(opts.lines),
    relatedInvoiceNumber: opts.relatedInvoiceNumber || null,
    paymentMethodLabel: opts.paymentMethodLabel || null,

    // POINTEUR vers l'encaissement : c'est le prestataire de paiement qui fait
    // foi pour l'argent. La valeur vient de `paiements/`, écrit par le serveur
    // seul, et non du `payload` que le client remplit. Référence simulée
    // (`SIMU-…`) aujourd'hui, identifiant de commande Revolut ensuite.
    paymentReference: opts.paymentReference || null,
    vatNote: T.MENTION_TVA,
    // Marque l'origine du document. Le client affiche un avertissement sur
    // tout ce qui ne vient pas du serveur.
    source: 'server'
  };
}

/** Retire le `Timestamp` Firestore avant de renvoyer un document déjà émis :
    un `Timestamp` ne traverse pas un appel « callable ». `issuedAt` porte déjà
    la même date en ISO. */
function sansTimestamp(data) {
  const { issuedAtTimestamp, ...reste } = data;
  return reste;
}

function nomClient(payload) {
  const prenom = (payload.firstName || payload.customerFirstName || '').trim();
  const nom = (payload.lastName || payload.customerLastName || '').trim();
  return `${prenom} ${nom}`.trim();
}

function emailClient(payload) {
  return (payload.email || payload.customerEmail || '').trim();
}

/* ---------- Encaissement ---------- */

/** Relit chez son fournisseur un encaissement qui n'est pas encore payé, et
 *  enregistre ce qui a changé. Un encaissement « échoué » est relu aussi : un
 *  client peut réessayer sur la même page de paiement, et un paiement abouti
 *  ne doit pas être perdu de vue. */
async function actualiserEncaissement(paiementRef) {
  const snap = await paiementRef.get();
  if (!snap.exists) return null;
  const enc = snap.data();
  if (enc.statut === P.STATUT.paye) return enc;
  const relu = await P.lireEncaissement(enc);
  if (relu.statut !== enc.statut) {
    await paiementRef.update({
      statut: relu.statut, montantPaye: relu.montantPaye, reluLe: Timestamp.now()
    });
  }
  return relu;
}

/** Ce que le client reçoit d'un encaissement : de quoi régler, rien de plus. */
function vuePaiement(enc) {
  return {
    fournisseur: enc.fournisseur,
    statut: enc.statut,
    checkoutUrl: enc.checkoutUrl || null,
    reference: enc.commandeId,
    plan: enc.plan,
    montant: enc.montant,
    total: enc.total
  };
}

/**
 * Crée l'encaissement dû à la réservation : la totalité, ou l'acompte.
 *
 * Seul le CHOIX vient du client. Le montant est calculé ici, depuis la grille
 * du serveur. En simulation, l'encaissement revient déjà « payé ». Avec
 * Revolut, il revient « en attente » avec un `checkoutUrl` : le client y paie,
 * puis `emettreFacture` relit la commande.
 *
 * Idempotent : un second appel rend l'encaissement existant, sauf s'il a
 * échoué — il est alors remplacé.
 */
exports.creerPaiement = onCall(AVEC_PAIEMENT, async request => {
  const uid = uidAppelant(request);
  const reservationId = identifiantReservation(request);
  const paiementRef = db.collection('paiements').doc(reservationId);

  try {
    const reservation = lireReservation(
      await db.collection('reservations').doc(reservationId).get()
    );
    if (reservation.uid !== uid) {
      throw new HttpsError('permission-denied', "Cette réservation n'est pas la vôtre.");
    }
    if (reservation.status === 'cancelled') {
      throw new HttpsError('failed-precondition', 'Cette réservation est annulée.');
    }

    let config;
    try {
      config = P.configPaiement();
    } catch (e) {
      console.error('[paiement]', e.message);
      throw new HttpsError('failed-precondition', 'Le paiement en ligne est momentanément indisponible.');
    }

    const valable = e => P.recevable(e) && e.statut !== P.STATUT.echec;
    const existant = await actualiserEncaissement(paiementRef);
    if (valable(existant)) return vuePaiement(existant);

    let total;
    try {
      total = F.total(F.lignesFacture(reservation));
    } catch (e) {
      throw new HttpsError('failed-precondition', e.message);
    }
    const plan = reservation.payload.paymentPlan === 'deposit' ? 'deposit' : 'full';
    const enc = await P.creerEncaissement({
      reference: reservationId,
      montant: F.montantVerse({ paymentPlan: plan }, total),
      description: `Mar'O Velo — ${plan === 'deposit' ? 'acompte de la ' : ''}réservation ${reservationId}`
    }, { config });

    const doc = { ...enc, reservationId, uid, plan, total, creeLe: Timestamp.now() };
    return await db.runTransaction(async tx => {
      // Deux appels simultanés : le premier enregistré gagne. La commande de
      // l'autre reste impayée chez le fournisseur : son adresse n'est donnée à
      // personne.
      const snap = await tx.get(paiementRef);
      if (snap.exists && valable(snap.data())) return vuePaiement(snap.data());
      tx.set(paiementRef, doc);
      return vuePaiement(doc);
    });
  } catch (e) {
    throw enErreurLisible(e, "Le paiement n'a pas pu être préparé.");
  }
});

/* ---------- Facture de location ---------- */

exports.emettreFacture = onCall(AVEC_PAIEMENT, async request => {
  const uid = uidAppelant(request);
  const reservationId = identifiantReservation(request);
  const methode = request.data && request.data.paymentMethod;
  const maintenant = new Date();

  const reservationRef = db.collection('reservations').doc(reservationId);
  const factureRef = db.collection('invoices').doc(reservationId);
  const paiementRef = db.collection('paiements').doc(reservationId);
  // Un seul mail de confirmation par réservation : l'identifiant le garantit.
  // Le jour où l'acompte fera émettre deux pièces pour une même location, la
  // confirmation partira toujours une fois, au premier encaissement.
  const mailRef = db.collection('mail').doc(`${reservationId}-confirmation`);

  try {
    // Relu AVANT la transaction : Firestore peut rejouer une transaction, un
    // appel réseau n'a rien à y faire.
    await actualiserEncaissement(paiementRef);

    return await db.runTransaction(async tx => {
      // --- Lectures d'abord : Firestore refuse une lecture après une écriture.
      const factureSnap = await tx.get(factureRef);
      if (factureSnap.exists) {
        // Déjà émise. On ne consomme pas de numéro et on ne réécrit rien :
        // une facture émise ne se modifie pas.
        const deja = factureSnap.data();
        if (deja.uid !== uid && !(await estLoueur(tx, uid))) {
          throw new HttpsError('permission-denied', "Cette facture n'est pas la vôtre.");
        }
        return sansTimestamp(deja);
      }

      const reservation = lireReservation(await tx.get(reservationRef));
      if (reservation.uid !== uid && !(await estLoueur(tx, uid))) {
        throw new HttpsError('permission-denied', "Cette réservation n'est pas la vôtre.");
      }

      let lines;
      try {
        lines = F.lignesFacture(reservation);
      } catch (e) {
        throw new HttpsError('failed-precondition', e.message);
      }

      // On ne facture que ce qui est encaissé. Le montant dû est recalculé ici,
      // sur le plan que le serveur a encaissé : le `payload` appartient au
      // client, qui pourrait sinon régler une journée et se faire facturer une
      // semaine, ou régler un acompte et se dire quitte du tout.
      const montantTotal = F.total(lines);
      const paiementSnap = await tx.get(paiementRef);
      const encaissement = paiementSnap.exists ? paiementSnap.data() : null;
      const paye = P.recevable(encaissement) && encaissement.statut === P.STATUT.paye;
      if (!paye) {
        throw new HttpsError('failed-precondition', "Le paiement n'est pas encore réglé : facture non émise.");
      }
      if (!P.couvre(encaissement, F.montantVerse({ paymentPlan: encaissement.plan }, montantTotal))) {
        throw new HttpsError('failed-precondition', 'Le montant encaissé ne couvre pas cette réservation : facture non émise.');
      }

      const { number } = await allouerNumero(db, tx, 'invoice', maintenant);

      // --- Écritures.
      const facture = documentFacture({
        id: reservationId,
        uid: reservation.uid,
        number,
        kind: 'invoice',
        issuedAt: maintenant,
        reservationId,
        customerName: nomClient(reservation.payload),
        customerEmail: emailClient(reservation.payload),
        lines,
        relatedInvoiceNumber: null,
        // Libellé repris tel quel du client : voir `facturation.libellePaiement`.
        paymentMethodLabel: F.libellePaiement(methode),
        paymentReference: encaissement.commandeId
      });
      // Ce qui a été encaissé, pas ce que le client déclare avoir versé.
      facture.amountPaid = Math.min(encaissement.montantPaye, facture.total);
      facture.balanceDue = F.total([{ unitPrice: facture.total - facture.amountPaid, quantity: 1 }]);

      // Le mail de confirmation (article L221-13), construit à partir de la
      // facture qu'on vient d'établir. S'il ne peut pas être construit —
      // adresse invalide, identité du vendeur incomplète —, la facture est
      // émise QUAND MÊME : le paiement a eu lieu, il doit être facturé. Le
      // défaut est consigné sur la réservation, où le loueur le verra, au lieu
      // de faire échouer l'encaissement.
      let mail = null;
      let statutConfirmation;
      try {
        mail = messageConfirmation({ reservation, facture });
        statutConfirmation = 'en file';
      } catch (e) {
        statutConfirmation = `non envoyée : ${e.message}`;
        console.error('[confirmation]', reservationId, e.message);
      }

      tx.set(factureRef, { ...facture, issuedAtTimestamp: Timestamp.fromDate(maintenant) });
      if (mail) {
        // Déposé dans la même transaction que la facture : les deux existent,
        // ou aucun. L'extension « Trigger Email » l'expédie à sa création.
        // `reservationId` permet au loueur de retrouver un envoi en échec.
        tx.set(mailRef, { ...mail, reservationId, creeLe: Timestamp.fromDate(maintenant) });
      }
      // Le lien comptable est posé par le serveur, pas par le client : c'est
      // lui qui sait quel numéro a été frappé.
      tx.update(reservationRef, { invoiceNumber: number, confirmation: statutConfirmation });

      return facture;
    });
  } catch (e) {
    throw enErreurLisible(e, "La facture n'a pas pu être émise.");
  }
});

/* ---------- Avoir d'annulation ---------- */

exports.emettreAvoir = onCall(PLAFOND, async request => {
  const uid = uidAppelant(request);
  const reservationId = identifiantReservation(request);
  const maintenant = new Date();

  const reservationRef = db.collection('reservations').doc(reservationId);
  const factureRef = db.collection('invoices').doc(reservationId);
  const avoirRef = db.collection('invoices').doc(`${reservationId}-AV`);

  try {
    return await db.runTransaction(async tx => {
      const avoirSnap = await tx.get(avoirRef);
      if (avoirSnap.exists) {
        const deja = avoirSnap.data();
        if (deja.uid !== uid && !(await estLoueur(tx, uid))) {
          throw new HttpsError('permission-denied', "Cet avoir n'est pas le vôtre.");
        }
        return sansTimestamp(deja);
      }

      const reservation = lireReservation(await tx.get(reservationRef));
      if (reservation.uid !== uid && !(await estLoueur(tx, uid))) {
        throw new HttpsError('permission-denied', "Cette réservation n'est pas la vôtre.");
      }

      const factureSnap = await tx.get(factureRef);
      if (!factureSnap.exists) {
        throw new HttpsError(
          'failed-precondition',
          "Aucune facture n'a été émise pour cette réservation : il n'y a rien à créditer."
        );
      }

      // Le montant crédité se déduit de la facture déjà émise et de l'horloge
      // du serveur — jamais d'un montant envoyé par le client.
      const montantFacture = F.total(factureSnap.data().lines || []);
      // Le palier se compte en heures jusqu'à l'instant de départ : la date de
      // début, à l'heure de départ de la formule (grille du serveur).
      let depart;
      try {
        depart = F.instantDepart(reservation);
      } catch (e) {
        throw new HttpsError('failed-precondition', "Formule inconnue : impossible de dater le départ.");
      }
      const verse = factureSnap.data().amountPaid ?? montantFacture;
      const { fee, refund, credit, palier } = F.fraisEtRemboursement(
        montantFacture, depart, maintenant, verse
      );

      if (palier === 'started' || credit <= 0) {
        // Location déjà commencée : rien à rembourser, donc pas d'avoir.
        throw new HttpsError(
          'failed-precondition',
          'La location a commencé : aucun remboursement, donc aucun avoir à émettre.'
        );
      }

      const { number } = await allouerNumero(db, tx, 'creditNote', maintenant);

      const avoir = documentFacture({
        id: `${reservationId}-AV`,
        uid: reservation.uid,
        number,
        kind: 'creditNote',
        issuedAt: maintenant,
        reservationId,
        customerName: nomClient(reservation.payload),
        customerEmail: emailClient(reservation.payload),
        lines: F.lignesAvoir(refund, fee, F.total([{ unitPrice: credit - refund, quantity: 1 }])),
        relatedInvoiceNumber: factureSnap.data().number || null,
        paymentMethodLabel: null
      });

      tx.set(avoirRef, {
        ...avoir,
        issuedAtTimestamp: Timestamp.fromDate(maintenant),
        // Conservés pour le loueur : le palier appliqué et les frais retenus
        // expliquent le montant, et ne se recalculent pas plus tard à
        // l'identique (l'horloge a avancé).
        cancellationTier: palier,
        cancellationFee: fee
      });
      tx.update(reservationRef, { creditNoteNumber: number });

      return { ...avoir, cancellationFee: fee, cancellationTier: palier, refundedAmount: refund };
    });
  } catch (e) {
    throw enErreurLisible(e, "L'avoir n'a pas pu être émis.");
  }
});

/** Laisse passer les `HttpsError` (message déjà écrit pour le client) et
    masque le reste : un message d'erreur Firestore n'a rien à faire dans un
    navigateur. */
function enErreurLisible(e, repli) {
  if (e instanceof HttpsError) return e;
  console.error('[facturation]', e);
  return new HttpsError('internal', `${repli} Réessayez dans un instant.`);
}
