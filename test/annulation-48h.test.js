/* Tests de la règle d'annulation à 48 heures, côté web — `web/js/domain.js`.
 *
 * La règle est écrite trois fois : web, iOS, serveur. Le serveur fait foi pour
 * l'argent (c'est lui qui émet l'avoir), mais c'est le web qui annonce au
 * client ce qu'il va perdre. Ces tests vérifient donc deux choses :
 *   1. les cas qui comptent (49 h, 48 h, 47 h, heure de départ, week-end) ;
 *   2. que le web et le serveur donnent le MÊME palier, instant par instant.
 *
 *   node --test test/annulation-48h.test.js
 *   TZ=America/New_York node --test test/annulation-48h.test.js   (fuseau du navigateur indifférent)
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
const F = require('../functions/facturation');

/** Réservation web : `start` est une date calendaire locale, comme VB.fromISO la produit. */
const resa = (iso, pricingOptionId = 'day') => ({ start: VB.fromISO(iso), pricingOptionId });
const paris = iso => new Date(iso); // instants écrits en UTC explicite (…Z)

test('l’instant de départ est la date de début à l’heure de la formule, à Paris', () => {
  assert.equal(VB.departureInstant(resa('2026-12-05', 'day')).toISOString(), '2026-12-05T08:00:00.000Z');
  assert.equal(VB.departureInstant(resa('2026-12-04', 'weekend')).toISOString(), '2026-12-04T18:00:00.000Z');
  assert.equal(VB.departureInstant(resa('2026-07-11', 'half-day')).toISOString(), '2026-07-11T07:00:00.000Z');
});

test('le cas qui a motivé la règle : départ samedi 9 h, annulation jeudi 8 h', () => {
  const depart = VB.departureInstant(resa('2026-12-05', 'day'));
  const jeudi8h = paris('2026-12-03T07:00:00Z');
  assert.equal((depart - jeudi8h) / 3600000, 49);
  assert.equal(VB.cancellationTier(depart, jeudi8h), 'free');
});

test('48 heures pile : frais ; une seconde avant : sans frais', () => {
  const depart = VB.departureInstant(resa('2026-12-05', 'day'));
  assert.equal(VB.cancellationTier(depart, paris('2026-12-03T08:00:00Z')), 'partial');
  assert.equal(VB.cancellationTier(depart, paris('2026-12-03T07:59:59Z')), 'free');
});

test('le jour du départ : frais avant l’heure, location commencée à l’heure', () => {
  const depart = VB.departureInstant(resa('2026-12-05', 'weekend'));
  assert.equal(VB.cancellationTier(depart, paris('2026-12-05T17:59:00Z')), 'partial');
  assert.equal(VB.cancellationTier(depart, paris('2026-12-05T18:00:00Z')), 'started');
});

test('une ancienne réservation sans identifiant retrouve sa formule par le libellé', () => {
  const r = { start: VB.fromISO('2026-12-05'), pricingLabel: 'Week-end' };
  assert.equal(VB.departureInstant(r).toISOString(), '2026-12-05T18:00:00.000Z');
});

test('le web et le serveur donnent le même palier, heure par heure', () => {
  const cas = [
    ['2026-12-05', 'day'], ['2026-12-04', 'weekend'], ['2026-12-07', 'week'],
    ['2026-03-30', 'day'], ['2026-10-26', 'half-day'], ['2026-03-29', 'weekend']
  ];
  for (const [jour, formule] of cas) {
    const web = VB.departureInstant(resa(jour, formule));
    const serveur = F.instantDepart({ startDay: jour, payload: { pricingOptionId: formule } });
    assert.equal(web.toISOString(), serveur.toISOString(), `${jour} ${formule}`);
    for (let h = -6; h <= 80; h++) {
      const t = new Date(serveur.getTime() - h * 3600000);
      assert.equal(VB.cancellationTier(web, t), F.palierAnnulation(serveur, t), `${jour} ${formule} −${h} h`);
    }
  }
});

test('les montants annoncés sont ceux que le serveur créditera', () => {
  const r = resa('2026-12-05', 'day');
  const depart = VB.departureInstant(r);
  const maintenant = new Date(depart.getTime() - 47 * 3600000);
  const attendu = F.fraisEtRemboursement(137, depart, maintenant);
  const tier = VB.cancellationTier(depart, maintenant);
  assert.equal(tier, attendu.palier);
  assert.equal(VB.round2(137 * VB.tierRatio(tier)), attendu.fee);
});

test('le texte annonce le jour et l’heure de départ', () => {
  const depart = VB.departureInstant(resa('2026-12-05', 'day'));
  assert.equal(VB.formatDeparture(depart), 'samedi 5 décembre à 9 h');
  const soir = VB.departureInstant(resa('2026-12-04', 'weekend'));
  assert.equal(VB.formatDeparture(soir), 'vendredi 4 décembre à 19 h');
});

test('les CGL affichées disent 48 heures, plus « 2 jours »', () => {
  const cgl = JSON.stringify(VB);
  assert.match(cgl, /plus de 48 heures avant l'heure de départ : l'acompte est remboursé intégralement/);
  assert.doesNotMatch(cgl, /2 jours (ou moins )?du départ/);
});
