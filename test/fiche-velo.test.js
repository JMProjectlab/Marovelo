/* Tests du rendu de la fiche du vélo — `web/js/views.js`, `VB.viewBike`.
 *
 * Le 01/01/2027, l'ouverture de la Durée libre a rendu `#/bike` BLANCHE en
 * production : la formule n'a pas de champ `price` — son prix se lit dans un
 * palier — et `VB.formatEUR(o.price)` levait donc une TypeError qui arrêtait
 * tout le rendu. Le bloc « Tarifs » n'était pas le seul perdu : la page
 * entière, dont le bouton « Réserver ».
 *
 * La leçon n'est pas « tester le prix » mais « rendre la page » : un point de
 * lecture oublié ne se voit dans aucun test d'unité sur les prix, il se voit
 * au rendu. Ces tests rendent la vue pour de vrai, avec la grille réelle.
 *
 *   node --test test/fiche-velo.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const sandbox = { console, Intl, Date, Math, JSON };
vm.createContext(sandbox);
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
for (const f of ['data.js', 'domain.js', 'views.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8'), sandbox);
}
const VB = sandbox.VB;

// `VB.state` et `selectedVariantId` sont posés par app.js, qui suppose un
// document. La fiche n'a besoin que de ces deux-là.
VB.state = { reservations: [], availability: {} };
VB.selectedVariantId = VB.BIKE.variants ? VB.BIKE.variants[0].id : undefined;

const rendu = () => VB.viewBike();

test('la fiche du vélo se rend sans lever', () => {
  assert.doesNotThrow(rendu);
  assert.ok(rendu().length > 500, 'la page ne doit pas être vide');
});

test('le bouton Réserver survit au rendu des tarifs', () => {
  // C'est ce que la page blanche du 01/01 avait emporté avec elle : le bloc
  // des tarifs est rendu AVANT le bouton, donc une erreur dedans le supprime.
  assert.match(rendu(), /data-action="start-booking"/);
});

test('chaque formule du catalogue porte un montant ou un renvoi au téléphone', () => {
  const html = rendu();
  for (const o of VB.BIKE.pricingOptions) {
    const bloc = html.split(o.label)[1];
    assert.ok(bloc, `la formule « ${o.label} » n'apparaît pas sur la fiche`);
    const debut = bloc.slice(0, 400);
    assert.match(
      debut,
      /class="amount"/,
      `la formule « ${o.label} » n'affiche ni montant ni renvoi au téléphone`
    );
    assert.doesNotMatch(debut, /undefined|NaN|null/,
      `la formule « ${o.label} » affiche une valeur vide`);
  }
});

test('la Durée libre affiche une fourchette, pas le seul premier palier', () => {
  const libre = VB.BIKE.pricingOptions.find(o => o.dureeLibre);
  assert.ok(libre, 'la Durée libre doit être au catalogue');
  const affiche = VB.prixAffiche(libre);
  const durees = Object.keys(libre.paliers).map(Number).sort((a, b) => a - b);
  const min = libre.paliers[durees[0]];
  const max = libre.paliers[durees[durees.length - 1]];
  assert.ok(affiche.includes(String(min)), `la fourchette doit partir de ${min}`);
  assert.ok(affiche.includes(String(max)), `la fourchette doit aller jusqu'à ${max}`);
  assert.notEqual(min, max, 'une fourchette à une seule borne n\'en est pas une');
});

test('une formule à prix fixe affiche son montant, inchangé', () => {
  for (const o of VB.BIKE.pricingOptions.filter(x => !x.dureeLibre)) {
    assert.equal(VB.prixAffiche(o), VB.formatEUR(o.price),
      `« ${o.label} » ne doit pas changer d'affichage`);
  }
});

test('prixAffiche ne sert pas à facturer : il ne rend pas un nombre', () => {
  // Garde-fou d'usage : si quelqu'un s'en sert dans un total, le type le
  // trahit tout de suite plutôt qu'au moment de la facture.
  for (const o of VB.BIKE.pricingOptions) {
    assert.equal(typeof VB.prixAffiche(o), 'string');
  }
});
