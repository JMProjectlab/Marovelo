/* Numérotation des factures et des avoirs.
 *
 * LE POINT CENTRAL DE TOUT CE DOSSIER.
 *
 * Avant : chaque navigateur tenait son propre compteur dans son
 * `localStorage`. Deux clients ouvraient donc deux séries `FA-2026-0001`
 * concurrentes, un vidage du cache remettait le compteur à zéro, et la
 * fonction de démonstration renumérotait les réservations existantes. Le
 * navigateur du client frappait le numéro de facture du vendeur.
 *
 * Maintenant : un seul document par type (`FA`, `AV`) et par année, dans
 * `counters/{PREFIXE}-{ANNEE}`, incrémenté dans une transaction Firestore
 * exécutée par le serveur. Les règles interdisent au client de le lire comme
 * de l'écrire ; seul l'Admin SDK y touche, et il contourne les règles.
 *
 * Ce que la transaction garantit, et que le `localStorage` ne pouvait pas :
 *
 *   • une seule série par type et par année, quel que soit l'appareil ;
 *   • aucun doublon : deux émissions simultanées ne peuvent pas obtenir le
 *     même numéro, Firestore rejoue la seconde avec la valeur à jour ;
 *   • aucune rupture : le compteur n'est jamais remis à zéro, et rien ne
 *     renumérote après coup.
 *
 * Les trous restent possibles en théorie (un numéro alloué puis une écriture
 * qui échoue). La transaction les évite : le numéro et la facture sont écrits
 * dans la MÊME transaction, donc soit les deux passent, soit aucun des deux.
 */

'use strict';

const PREFIXES = { invoice: 'FA', creditNote: 'AV' };

function prefixe(kind) {
  const p = PREFIXES[kind];
  if (!p) throw new Error(`Type de document inconnu : ${kind}`);
  return p;
}

/** Année civile parisienne : la série est annuelle et l'activité est française. */
function anneeParis(date) {
  return Number(new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', year: 'numeric'
  }).format(date));
}

function cheminCompteur(db, kind, annee) {
  return db.collection('counters').doc(`${prefixe(kind)}-${annee}`);
}

/**
 * Alloue le numéro suivant. À appeler DANS une transaction, avant toute
 * écriture de cette transaction (Firestore impose lectures puis écritures).
 *
 * @param {import('firebase-admin/firestore').Transaction} tx
 * @returns {Promise<{number: string, annee: number, rang: number}>}
 */
async function allouerNumero(db, tx, kind, maintenant) {
  const annee = anneeParis(maintenant);
  const ref = cheminCompteur(db, kind, annee);
  const snap = await tx.get(ref);
  const rang = (snap.exists ? Number(snap.data().dernier) || 0 : 0) + 1;

  tx.set(ref, {
    prefix: prefixe(kind),
    year: annee,
    dernier: rang,
    majLe: maintenant
  }, { merge: true });

  return {
    number: `${prefixe(kind)}-${annee}-${String(rang).padStart(4, '0')}`,
    annee,
    rang
  };
}

module.exports = { allouerNumero, anneeParis, prefixe, cheminCompteur };
