/* Tests de l'accord entre la formule et le calendrier — `web/js/domain.js`.
 *
 * Le loueur a signalé le 31/12/2026 deux symptômes qui n'en font qu'un :
 * « ce que tu sélectionnes dans le calendrier n'est pas pris en compte »
 * et « deux semaines ne me facturent qu'une semaine dans le total en bas ».
 * Le prix venait de la formule, les dates du calendrier, et rien ne les
 * recoupait avant l'écran de paiement.
 *
 * Ces tests vérifient que la date de fin se déduit toujours de la formule,
 * et que le total annoncé ne peut donc plus mentir sur la durée.
 *
 *   node --test test/formule-dates.test.js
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

// `currentOption` vit dans app.js, qui suppose un document. Ici on donne la
// même fonction, lue depuis la même grille.
VB.currentOption = d => VB.BIKE.pricingOptions.find(o => o.id === d.pricingOptionId);
const formule = id => VB.BIKE.pricingOptions.find(o => o.id === id);

const LUNDI = new Date(2027, 0, 4);     // 4 janvier 2027
const VENDREDI = new Date(2027, 0, 8);
const jours = d => Math.round((VB.startOfDay(d.end) - VB.startOfDay(d.start)) / 86400000) + 1;

/* ---------- La fin se déduit ---------- */

test('chaque formule impose sa durée, à partir du jour de départ', () => {
  for (const [id, attendu] of [['day', 1], ['weekend', 3], ['week', 7]]) {
    const depart = id === 'weekend' ? VENDREDI : LUNDI;
    const d = VB.alignerDates({ start: depart, pricingOptionId: id });
    assert.equal(jours(d), attendu, `${id} devrait couvrir ${attendu} date(s)`);
    assert.equal(jours(d), formule(id).joursCouverts);
  }
});

test('changer de formule rallonge ou raccourcit la période, le départ ne bouge pas', () => {
  const d = VB.alignerDates({ start: LUNDI, pricingOptionId: 'day' });
  assert.equal(jours(d), 1);
  d.pricingOptionId = 'week';
  VB.alignerDates(d);
  assert.equal(jours(d), 7);
  assert.equal(VB.toISO(d.start), '2027-01-04');
  assert.equal(VB.toISO(d.end), '2027-01-10');
});

test('deux semaines ne sont plus atteignables : la semaine en couvre sept', () => {
  // Le bug du 31/12 : quatorze dates retenues, 139 € annoncés.
  const d = VB.alignerDates({ start: LUNDI, pricingOptionId: 'week', end: VB.addDays(LUNDI, 13) });
  assert.equal(jours(d), 7);
});

test('une date de fin reçue de l’extérieur est écrasée, jamais conservée', () => {
  const d = VB.alignerDates({ start: LUNDI, pricingOptionId: 'day', end: VB.addDays(LUNDI, 30) });
  assert.equal(VB.toISO(d.end), VB.toISO(d.start));
});

/* ---------- Le jour de départ ---------- */

test('le week-end ne part que le vendredi', () => {
  const we = formule('weekend');
  assert.equal(VB.departPossible(VENDREDI, we), true);
  for (const decalage of [1, 2, 3, 4, 5, 6]) {
    assert.equal(VB.departPossible(VB.addDays(VENDREDI, decalage), we), false);
  }
});

test('les autres formules partent n’importe quel jour', () => {
  for (const id of ['day', 'week']) {
    for (let i = 0; i < 7; i++) {
      assert.equal(VB.departPossible(VB.addDays(LUNDI, i), formule(id)), true);
    }
  }
});

test('le week-end part bien un vendredi 19 h et rend le dimanche', () => {
  const d = VB.alignerDates({ start: VENDREDI, pricingOptionId: 'weekend' });
  assert.equal(d.start.getDay(), 5);
  assert.equal(d.end.getDay(), 0);
  assert.equal(formule('weekend').departHour, 19);
});

/* ---------- Le garde-fou reste cohérent ---------- */

test('les dates déduites passent toujours le contrôle de couverture', () => {
  // `VB.validationProblems` refuse une période plus longue que la formule.
  // Après `alignerDates`, ce cas ne peut plus se produire.
  for (const id of ['day', 'weekend', 'week']) {
    const depart = id === 'weekend' ? VENDREDI : LUNDI;
    const d = VB.alignerDates({ start: depart, pricingOptionId: id });
    assert.ok(jours(d) <= formule(id).joursCouverts);
  }
});

/* ---------- La disponibilité se lit sur toute la période ---------- */

test('un départ n’est possible que si la formule entière est servie', () => {
  // Quatre vélos au parc. On en bloque quatre le dimanche : le vendredi
  // reste libre, mais il ne peut plus être un départ de week-end.
  VB.state = { reservations: [{
    id: 'r1', status: 'confirmed', variantId: 'unique', quantity: 4,
    start: new Date(2027, 0, 10), end: new Date(2027, 0, 10)
  }] };
  const we = formule('weekend');
  const fin = VB.finDeLaFormule(VENDREDI, we);
  assert.equal(VB.availableOn(VENDREDI, 'unique'), 4);
  assert.equal(VB.availableRange(VENDREDI, fin, 'unique'), 0);
  VB.state = { reservations: [] };
});

test('la période demandée tient compte du nombre de vélos', () => {
  VB.state = { reservations: [{
    id: 'r2', status: 'confirmed', variantId: 'unique', quantity: 3,
    start: new Date(2027, 0, 6), end: new Date(2027, 0, 6)
  }] };
  const d = VB.alignerDates({ start: LUNDI, pricingOptionId: 'week', quantity: 2 });
  // Un seul vélo libre le 6 : deux vélos sur la semaine du 4 sont refusés.
  assert.equal(VB.availableRange(d.start, d.end, 'unique'), 1);
  assert.ok(VB.availableRange(d.start, d.end, 'unique') < d.quantity);
  VB.state = { reservations: [] };
});
