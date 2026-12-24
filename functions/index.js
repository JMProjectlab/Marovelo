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
 * Désormais le client ne numérote plus : il DEMANDE. Ces deux fonctions sont
 * le seul endroit où une facture naît.
 *
 *   creerPaiementAcompte({ reservationId })            → l'encaissement de l'acompte
 *   emettreFacture({ reservationId, paymentMethod })  → la facture d'acompte
 *   emettreAvoir({ reservationId })                   → l'avoir d'annulation
 *
 * Toutes deux :
 *   1. vérifient l'identité de l'appelant (propriétaire de la réservation, ou
 *      loueur listé dans `config/admins`) ;
 *   2. recalculent les lignes depuis la grille tarifaire du serveur, sans
 *      jamais reprendre un montant envoyé par le client ;
 *   3. allouent le numéro dans la MÊME transaction Firestore que l'écriture du
 *      document — donc jamais de numéro alloué sans facture ;
 *   4. renvoient la facture complète, que le client se contente d'afficher.
 *
 * Idempotence : l'identifiant du document est dérivé de la réservation et de
 * la pièce. Une réservation peut porter plusieurs pièces, une par
 * encaissement :
 *   invoices/{reservationId}-acompte   facture de l'acompte, à la réservation
 *   invoices/{reservationId}-solde     facture du solde, à la remise (à venir)
 *   invoices/{reservationId}-AV        avoir d'annulation
 *   invoices/{reservationId}           facture unique, ANCIEN schéma : lue
 *                                      encore, plus jamais écrite
 * Un double appel — bouton pressé deux fois, réseau qui repart — renvoie la
 * pièce déjà émise sans consommer de numéro.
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
const A = require('./acompte');
const P = require('./paiement');
const { defineSecret } = require('firebase-functions/params');

/** Clé de l'API SumUp, dans Secret Manager — jamais dans le dépôt. Elle n'est
    lue que si `PAIEMENT_FOURNISSEUR=sumup` ; en simulation, elle peut porter
    une valeur quelconque. Voir functions/README.md, « Brancher SumUp ». */
const SUMUP_API_KEY = defineSecret('SUMUP_API_KEY');

initializeApp();
const db = getFirestore();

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
    // Quelle pièce de la réservation : 'acompte', 'solde' ; absent sur un
    // avoir et sur les factures uniques de l'ancien schéma.
    part: opts.part || null,
    issuedAt: opts.issuedAt.toISOString(),
    reservationId: opts.reservationId,
    customerName: opts.customerName,
    customerEmail: opts.customerEmail,
    lines: opts.lines,
    total: F.total(opts.lines),
    relatedInvoiceNumber: opts.relatedInvoiceNumber || null,
    paymentMethodLabel: opts.paymentMethodLabel || null,

    // POINTEUR vers l'encaissement, jamais un montant que l'app tiendrait pour
    // vrai : c'est le prestataire de paiement qui fait foi pour l'argent. La
    // valeur vient du `payload` de la réservation, donc du client — mais elle
    // est FIGÉE ici, au moment de l'émission, sur un document que les règles
    // rendent non modifiable. Lue depuis la réservation, elle resterait
    // altérable par son propriétaire ; lue ici, non.
    //
    // Aujourd'hui c'est une référence simulée (`SIMU-…`). Le jour où SumUp
    // encaisse vraiment, c'est sa référence de transaction qui prendra cette
    // place, sans changer la forme du document.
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

/** Options des fonctions qui touchent à l'encaissement : le plafond, plus la
    clé SumUp, que Firebase expose alors dans `process.env.SUMUP_API_KEY`. */
const AVEC_PAIEMENT = { ...PLAFOND, secrets: [SUMUP_API_KEY] };

/** Relit chez son fournisseur un encaissement resté « en attente », et
    enregistre le statut relu. Sans effet sur un encaissement simulé, payé ou
    échoué, ou absent. */
async function actualiserEncaissement(paiementRef) {
  const snap = await paiementRef.get();
  if (!snap.exists) return null;
  const e = snap.data();
  if (e.statut !== P.STATUT.attente) return e;
  const relu = await P.lireEncaissement(e, { config: P.configPaiement(process.env) });
  if (relu.statut !== e.statut || relu.transactionCode !== e.transactionCode) {
    await paiementRef.update({
      statut: relu.statut,
      transactionCode: relu.transactionCode || null,
      montantPaye: relu.montantPaye != null ? relu.montantPaye : null,
      reluLe: Timestamp.now()
    });
  }
  return relu;
}

/* ---------- Encaissement de l'acompte ---------- */

/**
 * Crée l'encaissement de l'acompte d'une réservation.
 *
 * Le montant est calculé ICI, depuis la grille du serveur : 30 % du total,
 * arrondi au centime supérieur. Le client ne propose aucun montant.
 *
 * Renvoie ce dont le client a besoin pour régler : le fournisseur, l'identifiant
 * du checkout, le montant et le solde. En simulation, l'encaissement revient
 * déjà « payé ». Avec SumUp, il revient « en attente » : le client règle le
 * checkout, puis appelle `emettreFacture`, qui relit le statut chez SumUp.
 *
 * Idempotent : un second appel rend l'encaissement déjà créé, tant qu'il n'a
 * pas échoué. Un encaissement échoué est remplacé par un nouveau, sous une
 * nouvelle référence (SumUp refuse de réutiliser une référence).
 */
exports.creerPaiementAcompte = onCall(AVEC_PAIEMENT, async request => {
  const uid = uidAppelant(request);
  const reservationId = identifiantReservation(request);
  const reservationRef = db.collection('reservations').doc(reservationId);
  const paiementRef = db.collection('paiements').doc(`${reservationId}-acompte`);

  try {
    const reservation = lireReservation(await reservationRef.get());
    if (reservation.uid !== uid) {
      // Seul le client règle son acompte. Le loueur n'a pas à payer à sa place.
      throw new HttpsError('permission-denied', "Cette réservation n'est pas la vôtre.");
    }
    if (reservation.status === 'cancelled') {
      throw new HttpsError('failed-precondition', 'Cette réservation est annulée.');
    }

    const existant = (await paiementRef.get());
    if (existant.exists && existant.data().statut !== P.STATUT.echec) {
      return vuePaiement(existant.data());
    }

    let lignes;
    try {
      lignes = F.lignesFacture(reservation);
    } catch (e) {
      throw new HttpsError('failed-precondition', e.message);
    }
    const d = A.decoupage(F.total(lignes));
    const tentative = existant.exists ? (existant.data().tentative || 1) + 1 : 1;
    const reference = tentative === 1 ? `${reservationId}-acompte` : `${reservationId}-acompte-${tentative}`;

    let config;
    try {
      config = P.configPaiement(process.env);
    } catch (e) {
      console.error('[paiement]', e.message);
      throw new HttpsError('failed-precondition', 'Le paiement en ligne est momentanément indisponible.');
    }
    const enc = await P.creerEncaissement({
      reference,
      montant: d.acompte,
      description: `Mar'O Velo — acompte de ${A.TAUX_ACOMPTE_POURCENT} % sur la réservation ${reservationId}`
    }, { config });

    const doc = {
      reservationId,
      uid,
      part: 'acompte',
      tentative,
      fournisseur: enc.fournisseur,
      checkoutId: enc.checkoutId,
      reference,
      montant: d.acompte,
      total: d.total,
      solde: d.solde,
      statut: enc.statut,
      transactionCode: enc.transactionCode || null,
      creeLe: Timestamp.now()
    };
    if (existant.exists) {
      await paiementRef.set(doc);
    } else {
      try {
        await paiementRef.create(doc);
      } catch (e) {
        // Deux appels simultanés : le premier a gagné, on rend le sien. Le
        // checkout créé par le second reste impayé chez le fournisseur, sans
        // conséquence.
        const gagnant = await paiementRef.get();
        if (gagnant.exists) return vuePaiement(gagnant.data());
        throw e;
      }
    }
    return vuePaiement(doc);
  } catch (e) {
    throw enErreurLisible(e, "Le paiement de l'acompte n'a pas pu être préparé.");
  }
});

/** Ce que le client reçoit d'un encaissement : de quoi régler, rien de plus. */
function vuePaiement(e) {
  return {
    fournisseur: e.fournisseur,
    checkoutId: e.checkoutId,
    statut: e.statut,
    montant: e.montant,
    total: e.total,
    solde: e.solde,
    transactionCode: e.transactionCode || null
  };
}

/* ---------- Facture d'acompte ---------- */

exports.emettreFacture = onCall(AVEC_PAIEMENT, async request => {
  const uid = uidAppelant(request);
  const reservationId = identifiantReservation(request);
  const methode = request.data && request.data.paymentMethod;
  const maintenant = new Date();

  const reservationRef = db.collection('reservations').doc(reservationId);
  const factureRef = db.collection('invoices').doc(`${reservationId}-acompte`);
  const ancienneRef = db.collection('invoices').doc(reservationId);
  const paiementRef = db.collection('paiements').doc(`${reservationId}-acompte`);
  // Un seul mail de confirmation par réservation : l'identifiant le garantit.
  // Le jour où l'acompte fera émettre deux pièces pour une même location, la
  // confirmation partira toujours une fois, au premier encaissement.
  const mailRef = db.collection('mail').doc(`${reservationId}-confirmation`);

  try {
    // Un encaissement SumUp encore « en attente » est relu chez SumUp AVANT la
    // transaction : un appel réseau n'a rien à faire dans une transaction
    // Firestore, qui peut être rejouée. Le statut relu est écrit, puis relu
    // dans la transaction comme le reste.
    await actualiserEncaissement(paiementRef);

    return await db.runTransaction(async tx => {
      // --- Lectures d'abord : Firestore refuse une lecture après une écriture.
      const ancienneSnap = await tx.get(ancienneRef);
      if (ancienneSnap.exists) {
        // Réservation facturée sous l'ancien schéma (facture unique) : on la
        // rend telle quelle, sans émettre de facture d'acompte par-dessus.
        const deja = ancienneSnap.data();
        if (deja.uid !== uid && !(await estLoueur(tx, uid))) {
          throw new HttpsError('permission-denied', "Cette facture n'est pas la vôtre.");
        }
        return sansTimestamp(deja);
      }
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

      let lignesLocation;
      try {
        lignesLocation = F.lignesFacture(reservation);
      } catch (e) {
        throw new HttpsError('failed-precondition', e.message);
      }

      // On ne facture que ce qui a été encaissé. L'acompte dû est recalculé
      // ici, depuis la grille du serveur ; l'encaissement doit le couvrir.
      // Sans cette garde, un client pourrait régler l'acompte d'une
      // demi-journée puis faire facturer une semaine.
      const acompteDu = A.montantAcompte(F.total(lignesLocation));
      const paiementSnap = await tx.get(paiementRef);
      const encaissement = paiementSnap.exists ? paiementSnap.data() : null;
      if (!P.couvre(encaissement, acompteDu)) {
        throw new HttpsError(
          'failed-precondition',
          encaissement && encaissement.statut === P.STATUT.paye
            ? "L'acompte encaissé ne correspond pas à cette réservation : facture non émise."
            : "L'acompte n'est pas encore réglé : facture non émise."
        );
      }

      const f = T.formule(reservation.payload.pricingOptionId, reservation.payload.pricingLabel);
      const lines = A.lignesFactureAcompte(lignesLocation, f.label);

      const { number } = await allouerNumero(db, tx, 'invoice', maintenant);

      // --- Écritures.
      const facture = documentFacture({
        id: `${reservationId}-acompte`,
        uid: reservation.uid,
        number,
        kind: 'invoice',
        part: 'acompte',
        issuedAt: maintenant,
        reservationId,
        customerName: nomClient(reservation.payload),
        customerEmail: emailClient(reservation.payload),
        lines,
        relatedInvoiceNumber: null,
        // Libellé repris tel quel du client. Le paiement est encore SIMULÉ
        // (référence `SIMU-…`) : voir `facturation.libellePaiement`.
        paymentMethodLabel: F.libellePaiement(methode),
        // La référence vient désormais de l'encaissement enregistré par le
        // SERVEUR (`paiements/`), plus du `payload` que le client remplit.
        paymentReference: encaissement.transactionCode || encaissement.checkoutId || null
      });

      // Le mail de confirmation (article L221-13), construit à partir de la
      // facture qu'on vient d'établir. S'il ne peut pas être construit —
      // adresse invalide, identité du vendeur incomplète —, la facture est
      // émise QUAND MÊME : le paiement a eu lieu, il doit être facturé. Le
      // défaut est consigné sur la réservation, où le loueur le verra, au lieu
      // de faire échouer l'encaissement.
      let mail = null;
      let statutConfirmation;
      try {
        mail = messageConfirmation({ reservation, facture, lignesLocation });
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
      // L'acompte réglé et le solde à encaisser sont écrits pour le loueur, qui
      // les lit à la remise du vélo. Les règles ne laissent pas le client les
      // modifier (seuls `status` et `payload` lui appartiennent).
      const d = A.decoupage(F.total(lignesLocation));
      tx.update(reservationRef, {
        invoiceNumber: number,
        confirmation: statutConfirmation,
        acompteRegle: facture.total,
        soldeDu: T.centimes(d.total - facture.total)
      });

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
  const factureRef = db.collection('invoices').doc(`${reservationId}-acompte`);
  const ancienneRef = db.collection('invoices').doc(reservationId);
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

      // La pièce à créditer : la facture d'acompte, ou à défaut la facture
      // unique de l'ancien schéma. L'avoir rembourse ce qui a été ENCAISSÉ —
      // l'acompte —, jamais le prix complet : le solde n'est payé qu'à la
      // remise du vélo, c'est-à-dire une fois la location commencée.
      const acompteSnap = await tx.get(factureRef);
      const factureSnap = acompteSnap.exists ? acompteSnap : await tx.get(ancienneRef);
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
      const { fee, refund, palier } = F.fraisEtRemboursement(montantFacture, depart, maintenant);

      if (refund <= 0) {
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
        lines: F.lignesAvoir(refund, fee),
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
