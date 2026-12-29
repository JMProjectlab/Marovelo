'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../purge');

test('le recul se compte au jour de Paris, pas en UTC', () => {
  assert.equal(P.jourIlYA(3, new Date('2030-06-15T12:00:00Z')), '2027-06-15');
  // 23 h 30 UTC le 31 décembre : déjà le 1er janvier à Paris.
  assert.equal(P.jourIlYA(1, new Date('2029-12-31T23:30:00Z')), '2029-01-01');
});

test('une facture de 2026 se garde jusqu’au 31 décembre 2036', () => {
  const emise = new Date('2026-12-31T20:00:00Z');
  assert.equal(emise < P.limiteComptable(new Date('2036-12-31T12:00:00Z')), false);
  assert.equal(emise < P.limiteComptable(new Date('2037-01-01T12:00:00Z')), true);
});

test('le seuil de 120 € se lit sur la facture, sinon sur la réservation', () => {
  const r = totalPrice => ({ payload: JSON.stringify({ totalPrice }) });
  assert.equal(P.contratLong(r(139), { total: 29 }), false);
  assert.equal(P.contratLong(r(120)), true);
  assert.equal(P.contratLong(r(119.99)), false);
});

test('un montant illisible fait garder', () => {
  for (const payload of ['{cassé', undefined, '{}', 'null', '{"totalPrice":"29"}']) {
    assert.equal(P.contratLong({ payload }), true, String(payload));
  }
});
