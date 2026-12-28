/* L'encaissement à la réservation, derrière une seule interface.
 *
 * Deux fournisseurs :
 *   - `simulation` (par défaut) : aucun argent ne bouge. L'encaissement est
 *     réputé réussi sur-le-champ, avec une référence `SIMU-…`.
 *   - `revolut` : l'API Merchant de Revolut. Le serveur crée une commande du
 *     montant exact, reçoit un `checkout_url` où le client paie, puis relit
 *     l'état de la commande jusqu'à `completed` avant d'émettre la facture.
 *
 * LE BRANCHEMENT EST UN RÉGLAGE. Trois valeurs, jamais dans le dépôt (voir
 * `functions/README.md`, « Brancher Revolut ») :
 *   PAIEMENT_FOURNISSEUR   = revolut
 *   REVOLUT_ENVIRONNEMENT  = sandbox | production
 *   REVOLUT_API_KEY        = la clé secrète, dans Secret Manager
 *
 * ⚠️ NON VÉRIFIÉ CONTRE LA DOCUMENTATION REVOLUT. developer.revolut.com n'était
 * pas joignable depuis l'environnement où ce code a été écrit, et aucun compte
 * n'existe : ni clé, ni bac à sable, aucun appel réel. Adresses, champs et
 * états sont à relire avant le premier encaissement. Tout ce qui dépend de
 * Revolut est dans la section « Revolut » plus bas, et nulle part ailleurs.
 *
 * `fetch` est injecté : les tests passent un faux. Aucun appel réseau en test.
 */

'use strict';

/** Statuts internes d'un encaissement. */
const STATUT = { attente: 'en attente', paye: 'payé', echec: 'échoué' };

const enCentimes = euros => Math.round(euros * 100);

/** Lit la configuration.
 *
 *  Sans réglage, c'est la simulation. Dès qu'un fournisseur est nommé, tout
 *  défaut — nom mal tapé, environnement ou clé manquants — REFUSE : simuler à
 *  la place ferait croire au loueur qu'il a été payé. */
function configPaiement(env = process.env) {
  const fournisseur = String(env.PAIEMENT_FOURNISSEUR || '').trim().toLowerCase();
  if (!fournisseur || fournisseur === 'simulation') return { fournisseur: 'simulation' };
  if (fournisseur !== 'revolut') {
    throw new Error(`Paiement mal configuré : fournisseur inconnu « ${fournisseur} ».`);
  }
  const environnement = String(env.REVOLUT_ENVIRONNEMENT || '').trim().toLowerCase();
  const apiKey = String(env.REVOLUT_API_KEY || '').trim();
  if (!Object.hasOwn(REVOLUT_API, environnement)) {
    throw new Error('Paiement Revolut mal configuré : REVOLUT_ENVIRONNEMENT doit valoir sandbox ou production.');
  }
  if (!apiKey) throw new Error('Paiement Revolut mal configuré : clé manquante.');
  return { fournisseur: 'revolut', environnement, apiKey };
}

/* ---------- Simulation ---------- */

const simulation = {
  async creer({ reference, montant }) {
    const code = 'SIMU-' + Math.random().toString(36).slice(2, 10).toUpperCase();
    return {
      fournisseur: 'simulation', commandeId: code, checkoutUrl: null,
      statut: STATUT.paye, montant, montantPaye: montant, reference
    };
  },
  async lire(encaissement) {
    return encaissement;
  }
};

/* ---------- Revolut — à relire contre la doc avant le premier encaissement ---------- */

const REVOLUT_API = {
  sandbox: 'https://sandbox-merchant.revolut.com/api',
  production: 'https://merchant.revolut.com/api'
};

/** L'API est versionnée par en-tête : figer la version évite qu'une évolution
    chez Revolut change la forme des réponses sans prévenir. */
const REVOLUT_VERSION = '2024-09-01';

/** Seul `completed` vaut paiement. `authorised` ne suffit pas : l'argent est
    réservé, pas encaissé. Un état inconnu reste « en attente » — il ne
    déclenche jamais de facture. */
function statutRevolut(etat) {
  const e = String(etat || '').toLowerCase();
  if (e === 'completed') return STATUT.paye;
  if (e === 'failed' || e === 'cancelled') return STATUT.echec;
  return STATUT.attente;
}

async function appelRevolut(fetchFn, config, chemin, options) {
  const reponse = await fetchFn(`${REVOLUT_API[config.environnement]}${chemin}`, {
    ...options,
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Revolut-Api-Version': REVOLUT_VERSION,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    }
  });
  // Le corps d'une erreur n'est repris nulle part : il peut porter des détails
  // du compte marchand.
  if (!reponse.ok) throw new Error(`Revolut a refusé la demande (HTTP ${reponse.status}).`);
  return reponse.json();
}

const revolut = {
  async creer({ reference, montant, description }, { fetchFn, config }) {
    const corps = await appelRevolut(fetchFn, config, '/orders', {
      method: 'POST',
      body: JSON.stringify({
        amount: enCentimes(montant),   // en centimes, entier
        currency: 'EUR',
        description,
        merchant_order_data: { reference }
      })
    });
    if (!corps.id || !/^https:\/\//.test(corps.checkout_url || '')) {
      throw new Error('Réponse Revolut inattendue : commande sans identifiant ou sans checkout_url.');
    }
    // Une commande neuve n'est jamais payée, quoi que dise la réponse : c'est
    // la relecture qui constate le paiement.
    return {
      fournisseur: 'revolut', commandeId: corps.id, checkoutUrl: corps.checkout_url,
      statut: STATUT.attente, montant, montantPaye: null, reference
    };
  },
  async lire(encaissement, { fetchFn, config }) {
    const corps = await appelRevolut(
      fetchFn, config, `/orders/${encodeURIComponent(encaissement.commandeId)}`, { method: 'GET' }
    );
    const statut = statutRevolut(corps.state);
    if (statut !== STATUT.paye) return { ...encaissement, statut };
    // Le montant payé est celui de Revolut : c'est lui qui fait foi. Illisible,
    // on refuse, plutôt que de supposer que le montant demandé a été payé.
    if (!Number.isInteger(corps.amount) || corps.currency !== 'EUR') {
      throw new Error('Réponse Revolut inattendue : montant ou devise illisible.');
    }
    return { ...encaissement, statut, montantPaye: corps.amount / 100 };
  }
};

/* ---------- L'interface ---------- */

const FOURNISSEURS = { simulation, revolut };

/** Crée l'encaissement d'un montant donné. */
function creerEncaissement(demande, { config = configPaiement(), fetchFn = globalThis.fetch } = {}) {
  return FOURNISSEURS[config.fournisseur].creer(demande, { config, fetchFn });
}

/** Relit l'état d'un encaissement chez le fournisseur qui l'a créé. */
function lireEncaissement(encaissement, { config = configPaiement(), fetchFn = globalThis.fetch } = {}) {
  if (encaissement.fournisseur !== 'simulation' && encaissement.fournisseur !== config.fournisseur) {
    throw new Error(`Encaissement ${encaissement.fournisseur} illisible : ce fournisseur n'est pas configuré.`);
  }
  return FOURNISSEURS[encaissement.fournisseur].lire(encaissement, { config, fetchFn });
}

/** L'encaissement couvre-t-il le montant dû ? Payé, et pour au moins ce
    montant, comparé en centimes entiers. */
function couvre(encaissement, montantDu) {
  return !!encaissement
    && encaissement.statut === STATUT.paye
    && Number.isFinite(encaissement.montantPaye)
    && enCentimes(encaissement.montantPaye) >= enCentimes(montantDu);
}

/** Un encaissement simulé ne vaut rien dès qu'un vrai fournisseur est réglé :
    une simulation d'avant la bascule ne doit pas donner une facture après. */
function recevable(encaissement, env = process.env) {
  if (!encaissement) return false;
  if (encaissement.fournisseur !== 'simulation') return true;
  const f = String(env.PAIEMENT_FOURNISSEUR || '').trim().toLowerCase();
  return !f || f === 'simulation';
}

module.exports = {
  STATUT, REVOLUT_API, REVOLUT_VERSION,
  configPaiement, creerEncaissement, lireEncaissement, couvre, recevable, statutRevolut
};
