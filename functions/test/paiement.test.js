/* L'encaissement, à blanc : aucun appel réseau, un faux `fetch` enregistre.
 *
 * Ces tests vérifient NOTRE contrat — montant exact, clé en en-tête, refus —,
 * pas celui de Revolut, dont la documentation n'a pas pu être lue. */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../paiement');

const CLE = 'cle-de-test';
const REVOLUT = { fournisseur: 'revolut', environnement: 'sandbox', apiKey: CLE };

function fauxFetch(status, corps) {
  const fn = async (url, options) => {
    fn.appel = { url, options, corps: options.body ? JSON.parse(options.body) : null };
    return { ok: status < 400, status, json: async () => corps };
  };
  return fn;
}

const enAttente = { fournisseur: 'revolut', commandeId: 'ord 1', statut: P.STATUT.attente, montant: 92.1, montantPaye: null };
const relire = corps => P.lireEncaissement(enAttente, { config: REVOLUT, fetchFn: fauxFetch(200, corps) });

test('sans réglage, le paiement est simulé', () => {
  assert.deepEqual(P.configPaiement({}), { fournisseur: 'simulation' });
  assert.deepEqual(P.configPaiement({ PAIEMENT_FOURNISSEUR: 'simulation' }), { fournisseur: 'simulation' });
});

test('un réglage incomplet ou mal tapé refuse, il ne simule jamais', () => {
  const complet = { PAIEMENT_FOURNISSEUR: 'revolut', REVOLUT_ENVIRONNEMENT: 'production', REVOLUT_API_KEY: CLE };
  assert.equal(P.configPaiement(complet).fournisseur, 'revolut');
  for (const casse of [
    { REVOLUT_API_KEY: '' }, { REVOLUT_API_KEY: undefined },
    { REVOLUT_ENVIRONNEMENT: '' }, { REVOLUT_ENVIRONNEMENT: 'prod' }, { REVOLUT_ENVIRONNEMENT: 'constructor' },
    { PAIEMENT_FOURNISSEUR: 'revolutt' }, { PAIEMENT_FOURNISSEUR: 'sumup' }
  ]) {
    assert.throws(() => P.configPaiement({ ...complet, ...casse }), /mal configuré/, JSON.stringify(casse));
  }
});

test('la simulation encaisse sur-le-champ, sous une référence SIMU-', async () => {
  const e = await P.creerEncaissement({ reference: 'r1', montant: 41.7 }, { config: { fournisseur: 'simulation' } });
  assert.match(e.commandeId, /^SIMU-[A-Z0-9]+$/);
  assert.equal(P.couvre(e, 41.7), true);
  assert.equal(P.couvre(e, 41.71), false);
});

test('une simulation ne vaut plus rien dès qu’un fournisseur est nommé, même mal', () => {
  const e = { fournisseur: 'simulation' };
  assert.equal(P.recevable(e, {}), true);
  assert.equal(P.recevable(e, { PAIEMENT_FOURNISSEUR: 'revolut' }), false);
  assert.equal(P.recevable({ fournisseur: 'revolut' }, {}), true);
  assert.equal(P.recevable(null, {}), false);
});

test('Revolut : la commande porte le montant exact en centimes, la clé en en-tête', async () => {
  const fetchFn = fauxFetch(201, { id: 'ord-1', state: 'pending', checkout_url: 'https://checkout.example/ord-1' });
  const e = await P.creerEncaissement({ reference: 'r1', montant: 92.1, description: 'd' }, { config: REVOLUT, fetchFn });
  const { url, options, corps } = fetchFn.appel;
  assert.equal(url, `${P.REVOLUT_API.sandbox}/orders`);
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Authorization, `Bearer ${CLE}`);
  assert.equal(options.headers['Revolut-Api-Version'], P.REVOLUT_VERSION);
  assert.deepEqual(corps, { amount: 9210, currency: 'EUR', description: 'd', merchant_order_data: { reference: 'r1' } });
  assert.deepEqual([e.commandeId, e.checkoutUrl, e.statut], ['ord-1', 'https://checkout.example/ord-1', P.STATUT.attente]);
  assert.equal(P.couvre(e, 92.1), false, 'une commande créée ne vaut pas paiement');
  assert.doesNotMatch(JSON.stringify(e), new RegExp(CLE), 'la clé n’est pas enregistrée');
});

test('Revolut : une commande sans adresse de paiement https est refusée', async () => {
  for (const corps of [{ id: 'o' }, { checkout_url: 'https://x' }, { id: 'o', checkout_url: 'javascript:alert(1)' }]) {
    await assert.rejects(
      P.creerEncaissement({ reference: 'r', montant: 5 }, { config: REVOLUT, fetchFn: fauxFetch(201, corps) }), /inattendue/);
  }
});

test('Revolut : seul `completed` vaut paiement ; un état inconnu attend', async () => {
  for (const state of ['pending', 'processing', 'authorised', 'nouveau', undefined]) {
    assert.equal(P.statutRevolut(state), P.STATUT.attente, String(state));
  }
  for (const state of ['failed', 'cancelled']) assert.equal(P.statutRevolut(state), P.STATUT.echec);
  const paye = await relire({ state: 'completed', amount: 9210, currency: 'EUR' });
  assert.equal(P.couvre(paye, 92.1), true);
});

test('Revolut : le montant relu fait foi ; illisible ou en autre devise, on refuse', async () => {
  const court = await relire({ state: 'completed', amount: 570, currency: 'EUR' });
  assert.equal(P.couvre(court, 92.1), false);
  await assert.rejects(relire({ state: 'completed' }), /illisible/);
  await assert.rejects(relire({ state: 'completed', amount: 9210, currency: 'GBP' }), /illisible/);
});

test('Revolut : un refus ne laisse fuir ni la clé ni le détail du compte', async () => {
  await assert.rejects(
    P.creerEncaissement({ reference: 'r', montant: 5 }, { config: REVOLUT, fetchFn: fauxFetch(401, { message: 'détail interne' }) }),
    e => /HTTP 401/.test(e.message) && !/détail interne/.test(e.message) && !e.message.includes(CLE)
  );
});

test('une commande Revolut ne se relit pas en simulation', () => {
  assert.throws(() => P.lireEncaissement(enAttente, { config: { fournisseur: 'simulation' } }), /pas configuré/);
});
