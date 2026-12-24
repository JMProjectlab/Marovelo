/* L'acompte côté web — `web/js/domain.js` — contre le serveur.
 *
 * Le montant affiché avant le paiement (décompte dû sans aller-retour réseau)
 * doit être celui que le serveur encaissera. Le serveur fait foi ; ces tests
 * vérifient que le navigateur ne promet jamais un autre chiffre.
 *
 *   node --test test/acompte-web.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const sandbox = { console };
vm.createContext(sandbox);
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
for (const f of ['data.js', 'domain.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8'), sandbox);
}
const VB = sandbox.VB;
const A = require('../functions/acompte');

test('les trois montants de la décision du 01/12', () => {
  assert.equal(VB.depositAmount(19), 5.70);
  assert.equal(VB.depositAmount(139), 41.70);
  assert.equal(VB.depositAmount(307), 92.10);
});

test('le web et le serveur calculent le même acompte, centime par centime', () => {
  for (let c = 1; c <= 60000; c += 3) {
    const total = c / 100;
    assert.equal(VB.depositAmount(total), A.montantAcompte(total), `total ${total}`);
    const w = VB.depositSplit(total), s = A.decoupage(total);
    assert.equal(w.balance, s.solde, `solde sur ${total}`);
  }
});

test('la facture d’acompte locale porte la même somme que celle du serveur', () => {
  const r = {
    pricingLabel: 'Semaine', quantity: 2, pricePerUnit: 139, includesDelivery: true, deliveryFee: 15,
    extras: [{ label: 'Casque', quantity: 14, unitPrice: 1 }]
  };
  const lignes = VB.depositInvoiceLines(r);
  assert.equal(VB.invoiceTotal({ lines: lignes }), 92.10);
  assert.equal(lignes[1].quantity, 0);
  assert.match(lignes[1].label, /Solde de 214,90\s€ à régler à la remise du vélo/);
});

test('une annulation rend ce qui a été payé : l’acompte, ou tout pour une ancienne réservation', () => {
  assert.equal(VB.paidAmount({ totalPrice: 137, depositPaid: 41.1 }), 41.1);
  assert.equal(VB.paidAmount({ totalPrice: 137 }), 137);
  assert.equal(VB.paidAmount({ totalPrice: 137, depositPaid: null }), 137);
});

test('les CGL parlent d’acompte et excluent tout frais de dossier', () => {
  const cgl = JSON.stringify(VB);
  assert.match(cgl, /Un acompte de 30 % du prix total est réglé en ligne à la réservation/);
  assert.match(cgl, /l'acompte est remboursé intégralement, sans frais/);
  assert.match(cgl, /Aucun frais de dossier/);
});
