/* L'acompte de 30 % et son encaissement, testés à blanc : aucun appel réseau,
 * aucune clé. Le fournisseur SumUp est exercé contre un faux `fetch` qui
 * enregistre la requête et renvoie une réponse écrite à la main.
 *
 *   node --test test/acompte.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const A = require('../acompte');
const P = require('../paiement');
const F = require('../facturation');

/* ---------- Le calcul ---------- */

test('les trois montants de la décision du 01/12', () => {
  assert.equal(A.montantAcompte(19), 5.70);    // une demi-journée
  assert.equal(A.montantAcompte(139), 41.70);  // une semaine
  assert.equal(A.montantAcompte(307), 92.10);  // deux vélos en semaine, casque, livraison
});

test('le dernier exemple, recalculé depuis la grille du serveur', () => {
  const r = {
    quantity: 2, variantId: 'sm',
    payload: { pricingOptionId: 'week', extras: [{ id: 'casque' }], includesDelivery: true }
  };
  const total = F.total(F.lignesFacture(r));
  assert.equal(total, 2 * 139 + 14 + 15);
  assert.equal(A.montantAcompte(total), 92.10);
});

test('l’arrondi se fait au centime supérieur : 30 % est un minimum', () => {
  // 30 % de 18,35 € = 5,505 €. Au plus proche, 5,50 € serait sous le minimum.
  assert.equal(A.montantAcompte(18.35), 5.51);
  assert.ok(A.montantAcompte(18.35) >= 18.35 * 0.3);
});

test('aucun centime ne se perd : acompte + solde = total', () => {
  for (let c = 1; c <= 50000; c += 7) {
    const total = c / 100;
    const d = A.decoupage(total);
    assert.equal(Math.round(d.acompte * 100) + Math.round(d.solde * 100), c, `total ${total}`);
    assert.ok(Math.round(d.acompte * 100) * 100 >= c * 30, `minimum de 30 % sur ${total}`);
    assert.ok(Math.round(d.acompte * 100) * 100 < c * 30 + 100, `pas plus d’un centime au-delà sur ${total}`);
  }
});

test('la facture d’acompte porte la somme encaissée, et le reste en note', () => {
  const lignes = A.lignesFactureAcompte([{ label: 'Location', quantity: 1, unitPrice: 139 }], 'Semaine');
  assert.equal(F.total(lignes), 41.70);
  assert.equal(lignes[1].quantity, 0);
  assert.match(lignes[1].label, /Prix total de la location : 139,00 €/);
  assert.match(lignes[1].label, /Solde de 97,30 € à régler à la remise du vélo/);
  assert.doesNotMatch(JSON.stringify(lignes), /TVA|HT\b/);
});

/* ---------- La configuration ---------- */

test('sans réglage, le paiement est simulé', () => {
  assert.deepEqual(P.configPaiement({}), { fournisseur: 'simulation' });
  assert.deepEqual(P.configPaiement({ PAIEMENT_FOURNISSEUR: 'autre' }), { fournisseur: 'simulation' });
});

test('SumUp réglé mais incomplet : refus, jamais une simulation silencieuse', () => {
  assert.throws(() => P.configPaiement({ PAIEMENT_FOURNISSEUR: 'sumup', SUMUP_MERCHANT_CODE: 'M1' }), /mal configuré/);
  assert.throws(() => P.configPaiement({ PAIEMENT_FOURNISSEUR: 'sumup', SUMUP_API_KEY: 'k' }), /mal configuré/);
});

test('le branchement de janvier tient en trois valeurs', () => {
  const c = P.configPaiement({ PAIEMENT_FOURNISSEUR: 'SumUp', SUMUP_MERCHANT_CODE: 'MCODE', SUMUP_API_KEY: 'cle-de-test' });
  assert.deepEqual(c, { fournisseur: 'sumup', merchantCode: 'MCODE', apiKey: 'cle-de-test' });
});

/* ---------- La simulation ---------- */

test('la simulation encaisse sur-le-champ, sous une référence SIMU-', async () => {
  const e = await P.creerEncaissement({ reference: 'r1-acompte', montant: 41.7 }, { config: { fournisseur: 'simulation' } });
  assert.equal(e.statut, P.STATUT.paye);
  assert.match(e.transactionCode, /^SIMU-[A-Z0-9]+$/);
  assert.equal(P.couvre(e, 41.7), true);
});

/* ---------- SumUp, à blanc ---------- */

function fauxFetch(reponses) {
  const appels = [];
  const fn = async (url, options) => {
    appels.push({ url, options, corps: options.body ? JSON.parse(options.body) : null });
    const r = reponses.shift();
    return { ok: r.status < 400, status: r.status, json: async () => r.corps };
  };
  fn.appels = appels;
  return fn;
}

const SUMUP = { fournisseur: 'sumup', merchantCode: 'MCODE', apiKey: 'cle-de-test' };

test('SumUp : la création envoie le montant exact, en euros, avec la référence', async () => {
  const fetchFn = fauxFetch([{ status: 201, corps: { id: 'chk_123', status: 'PENDING' } }]);
  const e = await P.creerEncaissement(
    { reference: 'r1-acompte', montant: 92.1, description: 'acompte' },
    { config: SUMUP, fetchFn }
  );
  const [appel] = fetchFn.appels;
  assert.equal(appel.url, `${P.SUMUP_API}/checkouts`);
  assert.equal(appel.options.method, 'POST');
  assert.equal(appel.options.headers.Authorization, 'Bearer cle-de-test');
  assert.deepEqual(appel.corps, {
    checkout_reference: 'r1-acompte', amount: 92.1, currency: 'EUR', merchant_code: 'MCODE', description: 'acompte'
  });
  assert.equal(e.checkoutId, 'chk_123');
  assert.equal(e.statut, P.STATUT.attente);
  assert.equal(P.couvre(e, 92.1), false, 'en attente ne couvre rien');
});

test('SumUp : la relecture fait foi, montant compris', async () => {
  const base = { fournisseur: 'sumup', checkoutId: 'chk_123', statut: P.STATUT.attente, montant: 92.1 };
  const paye = await P.lireEncaissement(base, {
    config: SUMUP,
    fetchFn: fauxFetch([{ status: 200, corps: { id: 'chk_123', status: 'PAID', amount: 92.1, transaction_code: 'TX42' } }])
  });
  assert.equal(paye.statut, P.STATUT.paye);
  assert.equal(paye.transactionCode, 'TX42');
  assert.equal(P.couvre(paye, 92.1), true);

  // Payé, mais pour moins que l'acompte dû : ne couvre pas.
  const court = { ...paye, montantPaye: 5.7 };
  assert.equal(P.couvre(court, 92.1), false);

  const echoue = await P.lireEncaissement(base, {
    config: SUMUP, fetchFn: fauxFetch([{ status: 200, corps: { status: 'FAILED' } }])
  });
  assert.equal(echoue.statut, P.STATUT.echec);
});

test('SumUp : un refus ne laisse pas fuir le détail du compte', async () => {
  const fetchFn = fauxFetch([{ status: 401, corps: { error_code: 'UNAUTHORIZED', message: 'détail interne' } }]);
  await assert.rejects(
    P.creerEncaissement({ reference: 'r', montant: 5.7 }, { config: SUMUP, fetchFn }),
    e => /HTTP 401/.test(e.message) && !/détail interne/.test(e.message)
  );
});
