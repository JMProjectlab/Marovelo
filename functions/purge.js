/* La purge : effacer les données arrivées au bout de leur durée.
 *
 * POURQUOI. La politique de confidentialité s'engage sur des durées. Tant que
 * rien n'effaçait, c'était une promesse non tenue. Les durées sont ici et dans
 * les textes (`web/js/data.js`, `Velobriere/Data/LegalContent.swift`) : les
 * changer d'un côté oblige à les changer de l'autre.
 *
 *   mail/          1 an après le dépôt
 *   reservations/  3 ans après la fin de la location, ou 10 ans si le contrat
 *                  atteint 120 € (Code de la consommation, article L213-1)
 *   invoices/ et   10 ans après la clôture de l'exercice — l'année civile
 *   paiements/     (Code de commerce, article L123-22)
 *   comptes        3 ans après la dernière location ou la dernière connexion
 *
 * DANS LE DOUTE, ON GARDE. Un effacement ne se rattrape pas : une date ou un
 * montant illisible fait conserver le document, jamais l'effacer.
 *
 * LITIGE EN COURS. Poser `conserver: true` sur un document, depuis la console,
 * le soustrait à la purge.
 *
 * `counters/` et `availability/` ne sont pas touchés : aucune donnée
 * personnelle, et effacer un compteur ferait renuméroter les factures.
 */

'use strict';

const { onSchedule } = require('firebase-functions/v2/scheduler');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

const F = require('./facturation');

const DUREES = { mail: 1, reservation: 3, contrat: 10, comptable: 10, compte: 3 };
const SEUIL_CONTRAT = 120;
const PAGE = 200;

/** Aujourd'hui à Paris, « AAAA-MM-JJ », reculé de `ans` années. */
function jourIlYA(ans, maintenant) {
  const [a, m, j] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(maintenant).split('-');
  return `${Number(a) - ans}-${m}-${j}`;
}

/** Les pièces émises avant cet instant ont dépassé dix ans après la clôture :
    une facture de 2026 se garde jusqu'au 31/12/2036. */
function limiteComptable(maintenant) {
  const annee = Number(jourIlYA(DUREES.comptable, maintenant).slice(0, 4));
  return F.instantParis(`${annee}-01-01`, 0);
}

/** Le contrat atteint-il le seuil des dix ans ? La facture fait foi ; sans
    elle, le montant de la réservation. Illisible : on répond oui, on garde. */
function contratLong(reservation, facture) {
  let montant = facture && facture.total;
  if (typeof montant !== 'number') {
    try {
      const p = reservation.payload;
      montant = (typeof p === 'string' ? JSON.parse(p) : p).totalPrice;
    } catch (e) { return true; }
  }
  return typeof montant !== 'number' || !Number.isFinite(montant) || montant >= SEUIL_CONTRAT;
}

/** Parcourt une requête page par page et efface ce que `aEffacer` désigne.
 *  La page suivante part du dernier document lu, pas du début : un document
 *  conservé ne fait donc pas tourner la boucle en rond. */
async function effacer(db, requete, aEffacer = () => true) {
  let effaces = 0;
  let dernier = null;
  for (;;) {
    const page = await (dernier ? requete.startAfter(dernier) : requete).limit(PAGE).get();
    if (page.empty) return effaces;
    const lot = db.batch();
    let n = 0;
    for (const doc of page.docs) {
      if (doc.data().conserver === true || !(await aEffacer(doc))) continue;
      lot.delete(doc.ref);
      n += 1;
    }
    if (n) await lot.commit();
    effaces += n;
    dernier = page.docs[page.docs.length - 1];
  }
}

/** Efface les comptes sans location ni connexion depuis trois ans. Ceux du
    loueur ne sont jamais effacés. */
async function purgerComptes(db, auth, maintenant) {
  const limite = jourIlYA(DUREES.compte, maintenant);
  const instantLimite = F.instantParis(limite, 0).getTime();
  const snap = await db.doc('config/admins').get();
  // Sans la liste du loueur, on ne sait plus qui protéger.
  if (!snap.exists) throw new Error('config/admins introuvable : aucun compte effacé.');
  const { emails = [], uids = [] } = snap.data();

  let effaces = 0;
  let jeton;
  do {
    const page = await auth.listUsers(1000, jeton);
    for (const u of page.users) {
      if (uids.includes(u.uid) || emails.includes((u.email || '').toLowerCase())) continue;
      // Une date absente ou illisible donne NaN, et NaN < limite est faux : on garde.
      const { creationTime, lastSignInTime, lastRefreshTime } = u.metadata;
      const activite = Math.max(...[creationTime, lastSignInTime, lastRefreshTime]
        .filter(Boolean).map(d => new Date(d).getTime()));
      if (!Number.isFinite(activite) || !(activite < instantLimite)) continue;

      const profil = await db.doc(`users/${u.uid}`).get();
      if (profil.exists && profil.data().conserver === true) continue;
      const locations = await db.collection('reservations').where('uid', '==', u.uid).get();
      if (locations.docs.some(d => !(d.data().endDay < limite))) continue;

      // Le profil d'abord : si l'effacement du compte échoue, le prochain
      // passage le retrouve. L'inverse laisserait un profil orphelin.
      await profil.ref.delete();
      await auth.deleteUser(u.uid);
      effaces += 1;
    }
    jeton = page.pageToken;
  } while (jeton);
  return effaces;
}

/** Toute la purge. `db`, `auth` et l'horloge sont passés : les tests la jouent
 *  contre l'émulateur, à la date qu'ils veulent.
 *
 *  Une étape en échec n'empêche pas les suivantes, mais l'ensemble échoue à la
 *  fin : une purge cassée doit se voir dans la console. */
async function purger({ db, auth, maintenant = new Date() }) {
  const comptable = Timestamp.fromDate(limiteComptable(maintenant));
  const mails = Timestamp.fromDate(F.instantParis(jourIlYA(DUREES.mail, maintenant), 0));
  const contrat = jourIlYA(DUREES.contrat, maintenant);

  // Les réservations avant les factures : c'est la facture qui dit si le
  // contrat atteint le seuil.
  const etapes = {
    reservations: () => effacer(db,
      db.collection('reservations')
        .where('endDay', '<', jourIlYA(DUREES.reservation, maintenant)).orderBy('endDay'),
      async doc => {
        const r = doc.data();
        if (r.endDay < contrat) return true;
        const facture = await db.doc(`invoices/${doc.id}`).get();
        return !contratLong(r, facture.data());
      }),
    factures: () => effacer(db,
      db.collection('invoices').where('issuedAtTimestamp', '<', comptable).orderBy('issuedAtTimestamp')),
    encaissements: () => effacer(db,
      db.collection('paiements').where('creeLe', '<', comptable).orderBy('creeLe')),
    mails: () => effacer(db,
      db.collection('mail').where('creeLe', '<', mails).orderBy('creeLe')),
    comptes: () => purgerComptes(db, auth, maintenant)
  };

  const bilan = {};
  const echecs = [];
  for (const [nom, etape] of Object.entries(etapes)) {
    try {
      bilan[nom] = await etape();
    } catch (e) {
      echecs.push(nom);
      console.error('[purge]', nom, e);
    }
  }
  // Des nombres, jamais un nom ni une adresse : un journal se garde aussi.
  console.log('[purge]', JSON.stringify(bilan));
  if (echecs.length) throw new Error(`Purge incomplète : ${echecs.join(', ')}.`);
  return bilan;
}

/** Chaque lundi à 4 h 17, à Paris. Une semaine de retard au plus sur des durées
    qui se comptent en années. */
const purgeAutomatique = onSchedule({
  schedule: '17 4 * * 1', timeZone: 'Europe/Paris', region: 'europe-west1',
  maxInstances: 1, timeoutSeconds: 540
}, () => purger({ db: getFirestore(), auth: getAuth() }));

module.exports = { purgeAutomatique, purger, contratLong, limiteComptable, jourIlYA, DUREES, SEUIL_CONTRAT };
