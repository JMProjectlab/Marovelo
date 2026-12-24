/* L'encaissement de l'acompte, derrière une seule interface.
 *
 * Deux fournisseurs :
 *   - `simulation` (par défaut) : aucun argent ne bouge. L'encaissement est
 *     réputé réussi sur-le-champ, avec une référence `SIMU-…`. C'est le
 *     fonctionnement d'aujourd'hui, et celui des tests.
 *   - `sumup` : l'API Checkouts de SumUp. Le serveur crée un « checkout » du
 *     montant exact de l'acompte ; le client le règle ; le serveur relit
 *     ensuite son statut chez SumUp avant d'émettre la facture.
 *
 * LE BRANCHEMENT DE JANVIER EST UN RÉGLAGE, PAS UNE RÉÉCRITURE. Il tient en
 * trois valeurs, lues dans la configuration des fonctions et jamais dans le
 * dépôt (voir `functions/README.md`, « Brancher SumUp ») :
 *   PAIEMENT_FOURNISSEUR = sumup
 *   SUMUP_MERCHANT_CODE  = le code marchand du compte (non secret)
 *   SUMUP_API_KEY        = la clé, dans Secret Manager (secret)
 *
 * ⚠️ NON VÉRIFIÉ CONTRE LA DOCUMENTATION SUMUP. developer.sumup.com n'était pas
 * joignable depuis l'environnement où ce code a été écrit, et le compte ne
 * peut pas s'ouvrir avant le SIRET : ni clé, ni bac à sable. La forme des
 * requêtes ci-dessous (URL, champs, statuts) vient de la connaissance générale
 * de l'API, pas d'une lecture de la doc. Tout ce qui dépend de SumUp est
 * rassemblé dans `sumup` plus bas : c'est le seul endroit à relire en janvier,
 * contre la doc, avant le premier encaissement réel.
 *
 * `fetch` est injecté : les tests à blanc passent un faux, qui enregistre la
 * requête et renvoie une réponse écrite à la main. Aucun appel réseau en test.
 */

'use strict';

/** Statuts internes d'un encaissement. */
const STATUT = { attente: 'en attente', paye: 'payé', echec: 'échoué' };

/** Lit la configuration. Une valeur inconnue ou absente retombe sur la
    simulation : un défaut de réglage ne doit jamais faire croire à un
    encaissement réel, mais il ne doit pas non plus encaisser par accident. */
function configPaiement(env = process.env) {
  const fournisseur = String(env.PAIEMENT_FOURNISSEUR || 'simulation').trim().toLowerCase();
  if (fournisseur !== 'sumup') return { fournisseur: 'simulation' };
  const merchantCode = String(env.SUMUP_MERCHANT_CODE || '').trim();
  const apiKey = String(env.SUMUP_API_KEY || '').trim();
  if (!merchantCode || !apiKey) {
    // Réglé sur SumUp mais incomplet : on REFUSE, plutôt que de simuler en
    // silence un paiement que le loueur croirait réel.
    throw new Error('Paiement SumUp mal configuré : code marchand ou clé manquants.');
  }
  return { fournisseur: 'sumup', merchantCode, apiKey };
}

/* ---------- Simulation ---------- */

const simulation = {
  async creer({ reference, montant }, { aleatoire = Math.random } = {}) {
    const code = 'SIMU-' + aleatoire().toString(36).slice(2, 10).toUpperCase();
    return { fournisseur: 'simulation', checkoutId: code, statut: STATUT.paye, transactionCode: code, montant, reference };
  },
  async lire(encaissement) {
    return encaissement;
  }
};

/* ---------- SumUp — à relire contre la doc en janvier ---------- */

const SUMUP_API = 'https://api.sumup.com/v0.1';

const STATUTS_SUMUP = { PENDING: STATUT.attente, PAID: STATUT.paye, FAILED: STATUT.echec, EXPIRED: STATUT.echec };

async function appelSumup(fetchFn, config, chemin, options = {}) {
  const reponse = await fetchFn(`${SUMUP_API}${chemin}`, {
    ...options,
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' }
  });
  const corps = await reponse.json().catch(() => ({}));
  if (!reponse.ok) {
    // Le message de SumUp n'est pas renvoyé tel quel au client : il peut
    // contenir des détails de compte. On garde le code HTTP pour le journal.
    const e = new Error(`SumUp a refusé la demande (HTTP ${reponse.status}).`);
    e.detail = corps;
    throw e;
  }
  return corps;
}

const sumup = {
  async creer({ reference, montant, description }, { fetchFn, config }) {
    const corps = await appelSumup(fetchFn, config, '/checkouts', {
      method: 'POST',
      body: JSON.stringify({
        checkout_reference: reference,
        amount: montant,          // en euros, deux décimales
        currency: 'EUR',
        merchant_code: config.merchantCode,
        description
      })
    });
    return {
      fournisseur: 'sumup',
      checkoutId: corps.id,
      statut: STATUTS_SUMUP[corps.status] || STATUT.attente,
      transactionCode: corps.transaction_code || null,
      montant,
      reference
    };
  },
  async lire(encaissement, { fetchFn, config }) {
    const corps = await appelSumup(fetchFn, config, `/checkouts/${encodeURIComponent(encaissement.checkoutId)}`, { method: 'GET' });
    // Le montant payé est relu chez SumUp : c'est lui qui fait foi.
    return {
      ...encaissement,
      statut: STATUTS_SUMUP[corps.status] || STATUT.attente,
      transactionCode: corps.transaction_code || encaissement.transactionCode || null,
      montantPaye: typeof corps.amount === 'number' ? corps.amount : null
    };
  }
};

const FOURNISSEURS = { simulation, sumup };

/** Crée l'encaissement d'un montant donné. */
function creerEncaissement(demande, { config = configPaiement(), fetchFn = globalThis.fetch, aleatoire } = {}) {
  return FOURNISSEURS[config.fournisseur].creer(demande, { config, fetchFn, aleatoire });
}

/** Relit l'état d'un encaissement chez son fournisseur. */
function lireEncaissement(encaissement, { config = configPaiement(), fetchFn = globalThis.fetch } = {}) {
  const f = FOURNISSEURS[encaissement.fournisseur];
  if (!f) throw new Error(`Fournisseur de paiement inconnu : ${encaissement.fournisseur}`);
  return f.lire(encaissement, { config, fetchFn });
}

/** L'encaissement couvre-t-il l'acompte dû ? Payé, et pour au moins le
    montant attendu — au centime près, en entiers. */
function couvre(encaissement, acompteDu) {
  if (!encaissement || encaissement.statut !== STATUT.paye) return false;
  const paye = encaissement.montantPaye != null ? encaissement.montantPaye : encaissement.montant;
  return Math.round(paye * 100) >= Math.round(acompteDu * 100);
}

module.exports = { STATUT, configPaiement, creerEncaissement, lireEncaissement, couvre, SUMUP_API };
