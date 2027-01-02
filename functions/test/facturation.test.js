/* Tests des parties pures de l'émission : grille tarifaire, lignes,
 * paliers d'annulation, allocation du numéro.
 *
 * Aucun Firestore ici : la transaction est simulée par un faux objet qui
 * mémorise les documents. Ce qui est vérifié, c'est la logique — la garantie
 * d'unicité, elle, vient de Firestore et ne se teste pas hors ligne.
 *
 *   node --test            (ou : npm test)
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const T = require('../tarifs');
const F = require('../facturation');
const { allouerNumero, anneeParis } = require('../numerotation');

/* ---------- Faux Firestore : juste de quoi faire tourner allouerNumero ---------- */

function fauxDb(docsInitiaux = {}) {
  const docs = { ...docsInitiaux };
  const db = {
    collection: nom => ({ doc: id => ({ _chemin: `${nom}/${id}` }) }),
    _docs: docs
  };
  const tx = {
    get: async ref => ({
      exists: Object.prototype.hasOwnProperty.call(docs, ref._chemin),
      data: () => docs[ref._chemin]
    }),
    set: (ref, data) => { docs[ref._chemin] = { ...(docs[ref._chemin] || {}), ...data }; }
  };
  return { db, tx, docs };
}

const LE_30_NOVEMBRE_2026 = new Date('2026-11-30T12:00:00Z');

/* ---------- Numérotation ---------- */

test('le premier numéro de l’année est 0001', async () => {
  const { db, tx } = fauxDb();
  const { number } = await allouerNumero(db, tx, 'invoice', LE_30_NOVEMBRE_2026);
  assert.equal(number, 'FA-2026-0001');
});

test('les numéros se suivent sans rupture', async () => {
  const { db, tx } = fauxDb();
  const numeros = [];
  for (let i = 0; i < 5; i++) {
    numeros.push((await allouerNumero(db, tx, 'invoice', LE_30_NOVEMBRE_2026)).number);
  }
  assert.deepEqual(numeros, [
    'FA-2026-0001', 'FA-2026-0002', 'FA-2026-0003', 'FA-2026-0004', 'FA-2026-0005'
  ]);
});

test('factures et avoirs ont deux séries distinctes', async () => {
  const { db, tx } = fauxDb();
  assert.equal((await allouerNumero(db, tx, 'invoice', LE_30_NOVEMBRE_2026)).number, 'FA-2026-0001');
  assert.equal((await allouerNumero(db, tx, 'creditNote', LE_30_NOVEMBRE_2026)).number, 'AV-2026-0001');
  assert.equal((await allouerNumero(db, tx, 'invoice', LE_30_NOVEMBRE_2026)).number, 'FA-2026-0002');
});

test('la série repart à 0001 l’année suivante, et l’ancienne reste intacte', async () => {
  const { db, tx, docs } = fauxDb();
  await allouerNumero(db, tx, 'invoice', LE_30_NOVEMBRE_2026);
  await allouerNumero(db, tx, 'invoice', LE_30_NOVEMBRE_2026);
  const suivante = await allouerNumero(db, tx, 'invoice', new Date('2027-01-02T10:00:00Z'));
  assert.equal(suivante.number, 'FA-2027-0001');
  assert.equal(docs['counters/FA-2026'].dernier, 2);
});

test('le compteur reprend la valeur déjà enregistrée : il ne repart jamais de zéro', async () => {
  const { db, tx } = fauxDb({ 'counters/FA-2026': { prefix: 'FA', year: 2026, dernier: 41 } });
  assert.equal((await allouerNumero(db, tx, 'invoice', LE_30_NOVEMBRE_2026)).number, 'FA-2026-0042');
});

test('l’année retenue est l’année parisienne, pas l’année UTC', () => {
  // 1er janvier 2027, 00h30 à Paris = 31 décembre 2026, 23h30 UTC.
  assert.equal(anneeParis(new Date('2026-12-31T23:30:00Z')), 2027);
});

/* ---------- Lignes de facture ---------- */

/* `extra` surcharge le `payload` — ce que le client a demandé — et
   `racine` ce que les règles Firestore figent à la création, dont la
   taille. Les deux ne se mélangent pas : la facturation lit la taille
   à la racine, précisément pour ne pas la prendre du client. */
function reservation(extra = {}, racine = {}) {
  return {
    uid: 'u1',
    variantId: 'sm',
    startDay: '2026-12-10',
    endDay: '2026-12-10',
    quantity: 2,
    status: 'confirmed',
    payload: {
      pricingOptionId: 'day',
      pricingLabel: 'Journée',
      extras: [],
      includesDelivery: false,
      firstName: 'Marie',
      lastName: 'DUPONT',
      email: 'marie@example.com',
      ...extra
    },
    ...racine
  };
}

test('une journée pour deux vélos : une ligne, 2 × 29 €', () => {
  const lignes = F.lignesFacture(reservation());
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].quantity, 2);
  assert.equal(lignes[0].unitPrice, 29);
  assert.equal(F.total(lignes), 58);
  assert.match(lignes[0].label, /^Location Nakamura Crossover E S \/ M — Journée$/);
});

/* Le parc est passé au Crossover E en taille unique le 13/12/2026. Deux
   exigences se croisent ici, et c'est pour ça qu'elles sont testées :
   une réservation d'aujourd'hui ne mentionne plus aucune taille, et une
   réservation prise du temps des deux tailles garde la sienne — une
   facture déjà émise ne se réécrit pas. */
test('une réservation en taille unique ne mentionne aucune taille', () => {
  const lignes = F.lignesFacture(reservation({ variantLabel: 'Taille unique' }, { variantId: 'unique' }));
  assert.match(lignes[0].label, /^Location Nakamura Crossover E — Journée$/);
});

test('une réservation d’avant le changement garde sa taille', () => {
  const lignes = F.lignesFacture(reservation({ variantLabel: 'L / XL' }, { variantId: 'lxl' }));
  assert.match(lignes[0].label, /^Location Nakamura Crossover E L \/ XL — Journée$/);
});

/* ---------- Accessoires ----------
   Le client envoie des identifiants et un nombre d'articles ; le serveur
   recalcule la quantité et le prix depuis sa propre grille. */

test('un siège enfant est facturé 4 € par jour, selon la formule', () => {
  const lignes = F.lignesFacture(reservation({
    quantity: 1,
    accessoires: [{ id: 'siege-yepp-maxi', quantity: 1 }]
  }, { quantity: 1 }));
  const siege = lignes.find(l => l.label.startsWith('Siège enfant'));
  assert.ok(siege, 'la ligne du siège doit exister');
  assert.equal(siege.quantity, 1);        // une journée = 1 jour facturé
  assert.equal(siege.unitPrice, 4);
});

test('deux paniers sur deux vélos, à la semaine : 7 jours × 2 articles', () => {
  const lignes = F.lignesFacture(reservation({
    pricingOptionId: 'week', pricingLabel: 'Semaine',
    accessoires: [{ id: 'panier-avant', quantity: 14 }]
  }));
  const panier = lignes.find(l => l.label.startsWith('Panier avant'));
  assert.equal(panier.quantity, 14);
  assert.equal(panier.unitPrice, 1);
});

/* Le porte-vélo s'attache à la réservation, pas au vélo : deux vélos
   loués n'en font pas deux. C'est le seul article de la grille qui ne se
   multiplie pas, et c'est pour ça qu'il est testé à part. */
test('le porte-vélo ne se multiplie pas par le nombre de vélos', () => {
  const lignes = F.lignesFacture(reservation({
    pricingOptionId: 'week', pricingLabel: 'Semaine',
    accessoires: [{ id: 'porte-velo', quantity: 7 }]
  }));
  const pv = lignes.find(l => l.label.startsWith('Porte-vélo'));
  assert.equal(pv.quantity, 7);           // 7 jours × 1, et non × 2 vélos
  assert.equal(pv.unitPrice, 2);
  assert.match(pv.label, /par jour\)$/);
});

test('un accessoire inconnu du serveur ne devient pas une ligne', () => {
  const lignes = F.lignesFacture(reservation({
    accessoires: [{ id: 'remorque-inventee', quantity: 1, unitPrice: 999 }]
  }));
  assert.equal(lignes.length, 1);         // la location seule
  assert.ok(!lignes.some(l => /remorque/i.test(l.label)));
});

test('aucun montant d’accessoire n’est repris du client', () => {
  const lignes = F.lignesFacture(reservation({
    accessoires: [{ id: 'siege-yepp-maxi', quantity: 1, unitPrice: 0 }]
  }, { quantity: 1 }));
  const siege = lignes.find(l => l.label.startsWith('Siège enfant'));
  assert.equal(siege.unitPrice, 4);       // la grille serveur, pas le client
});

test('les options sont facturées 1 € par jour et par vélo, selon la formule', () => {
  const lignes = F.lignesFacture(reservation({
    pricingOptionId: 'week', pricingLabel: 'Semaine',
    extras: [{ id: 'casque' }, { id: 'panier' }]
  }));
  const casque = lignes.find(l => l.label.startsWith('Casque'));
  const panier = lignes.find(l => l.label.startsWith('Panier'));
  assert.equal(casque.quantity, 14);   // 7 jours × 2 vélos
  assert.equal(casque.unitPrice, 1);
  assert.equal(panier.quantity, 14);
  assert.equal(F.total(lignes), 2 * 139 + 14 + 14);
});

test('le week-end facture deux jours d’option, pas deux nuits de plus', () => {
  const lignes = F.lignesFacture(reservation({
    pricingOptionId: 'weekend', pricingLabel: 'Week-end', extras: [{ id: 'casque' }]
  }));
  assert.equal(lignes.find(l => l.label.startsWith('Casque')).quantity, 4); // 2 jours × 2 vélos
  assert.equal(F.total(lignes), 2 * 59 + 4);
});

/* ---------- La formule doit couvrir les dates ---------- */

test('du 14 au 14 fait un jour, du 14 au 21 en fait huit — bornes comprises', () => {
  assert.equal(F.joursImmobilises('2027-07-14', '2027-07-14'), 1);
  assert.equal(F.joursImmobilises('2027-07-14', '2027-07-21'), 8);
  assert.equal(F.joursImmobilises('2027-02-28', '2027-03-01'), 2);
});

test('une borne absente, malformée ou inversée ne donne pas de durée', () => {
  assert.equal(F.joursImmobilises(undefined, '2027-07-14'), null);
  assert.equal(F.joursImmobilises('2027-07-14', null), null);
  assert.equal(F.joursImmobilises('14/07/2027', '2027-07-14'), null);
  assert.equal(F.joursImmobilises('2027-07-21', '2027-07-14'), null);
});

test('une semaine déclarée en demi-journée ne se facture pas', () => {
  assert.throws(
    () => F.lignesFacture(reservation(
      { pricingOptionId: 'half-day', pricingLabel: 'Demi-journée' },
      { startDay: '2027-07-14', endDay: '2027-07-21' }
    )),
    /couvre 1 jour, or cette réservation en immobilise 8/
  );
});

test('la formule qui couvre exactement les dates passe', () => {
  const lignes = F.lignesFacture(reservation(
    { pricingOptionId: 'week', pricingLabel: 'Semaine' },
    { startDay: '2027-07-14', endDay: '2027-07-20' }   // 7 dates, bornes comprises
  ));
  assert.equal(F.total(lignes), 2 * 139);
});

test('immobiliser moins de jours que la formule n’en couvre reste permis', () => {
  // Un client qui paie la semaine et rend au bout de trois jours fait ce qu'il
  // veut de ce qu'il a payé : la facture reste celle de la semaine.
  const lignes = F.lignesFacture(reservation(
    { pricingOptionId: 'week', pricingLabel: 'Semaine' },
    { startDay: '2027-07-14', endDay: '2027-07-16' }
  ));
  assert.equal(F.total(lignes), 2 * 139);
});

test('le week-end couvre trois dates au calendrier, pas deux', () => {
  // Vendredi 19 h au dimanche 19 h : trois dates occupées, deux jours facturés.
  const lignes = F.lignesFacture(reservation(
    { pricingOptionId: 'weekend', pricingLabel: 'Week-end' },
    { startDay: '2027-07-16', endDay: '2027-07-18' }
  ));
  assert.equal(F.total(lignes), 2 * 59);

  assert.throws(
    () => F.lignesFacture(reservation(
      { pricingOptionId: 'weekend', pricingLabel: 'Week-end' },
      { startDay: '2027-07-16', endDay: '2027-07-19' }
    )),
    /couvre 3 jours, or cette réservation en immobilise 4/
  );
});

test('une réservation sans dates lisibles ne se facture pas', () => {
  assert.throws(
    () => F.lignesFacture(reservation({}, { startDay: undefined, endDay: undefined })),
    /dates de cette réservation sont illisibles/
  );
});

test('la livraison est une ligne à 10 €, une seule fois', () => {
  const lignes = F.lignesFacture(reservation({ includesDelivery: true }));
  const livraison = lignes.find(l => l.label === 'Livraison à domicile');
  assert.equal(livraison.quantity, 1);
  assert.equal(livraison.unitPrice, 10);
  assert.equal(F.total(lignes), 58 + 10);
});

test('un prix envoyé par le client est ignoré : la grille du serveur fait foi', () => {
  const r = reservation({ pricePerUnit: 0, totalPrice: 0 });
  assert.equal(F.total(F.lignesFacture(r)), 58);
});

test('une option inventée par le client ne devient pas une ligne', () => {
  const lignes = F.lignesFacture(reservation({ extras: [{ id: 'helicoptere', unitPrice: -500 }] }));
  assert.equal(lignes.length, 1);
  assert.equal(F.total(lignes), 58);
});

test('une formule inconnue fait refuser l’émission', () => {
  assert.throws(
    () => F.lignesFacture(reservation({ pricingOptionId: 'gratuit', pricingLabel: 'Gratuit' })),
    /pas reconnue/
  );
});

test('une réservation d’avant pricingOptionId est retrouvée par son libellé', () => {
  const r = reservation({ pricingOptionId: undefined, pricingLabel: 'Semaine' });
  assert.equal(F.total(F.lignesFacture(r)), 2 * 139);
});

test('une quantité absurde fait refuser l’émission', () => {
  const r = reservation();
  r.quantity = 0;
  assert.throws(() => F.lignesFacture(r), /Quantité/);
});

test('aucune ligne ni mention de TVA : franchise en base', () => {
  const lignes = F.lignesFacture(reservation({ includesDelivery: true, extras: [{ id: 'casque' }] }));
  for (const l of lignes) {
    assert.doesNotMatch(l.label, /TVA|HT\b|hors taxe/i);
  }
  // Le total est la somme brute des lignes : pas de taux appliqué.
  assert.equal(F.total(lignes), lignes.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
  assert.equal(T.MENTION_TVA, 'TVA non applicable, article 293 B du CGI.');
});

/* ---------- Annulation ---------- */

const MAINTENANT = new Date('2026-12-01T10:00:00Z'); // mardi 1er décembre, 11 h à Paris

/** Réservation minimale : seule la date et la formule comptent pour le départ. */
const resa = (startDay, pricingOptionId = 'day') => ({ startDay, payload: { pricingOptionId } });

test('l’instant de départ est la date de début à l’heure de la formule, à Paris', () => {
  // Hiver : Paris = UTC+1.
  assert.equal(F.instantDepart(resa('2026-12-05', 'day')).toISOString(), '2026-12-05T08:00:00.000Z');
  assert.equal(F.instantDepart(resa('2026-12-04', 'weekend')).toISOString(), '2026-12-04T18:00:00.000Z');
  // Été : Paris = UTC+2.
  assert.equal(F.instantDepart(resa('2026-07-11', 'half-day')).toISOString(), '2026-07-11T07:00:00.000Z');
});

test('l’heure de départ suit le changement d’heure', () => {
  // Passage à l'heure d'été le dimanche 29 mars 2026, à 2 h.
  assert.equal(F.instantParis('2026-03-28', 9).toISOString(), '2026-03-28T08:00:00.000Z');
  assert.equal(F.instantParis('2026-03-29', 9).toISOString(), '2026-03-29T07:00:00.000Z');
  // Retour à l'heure d'hiver le dimanche 25 octobre 2026, à 3 h.
  assert.equal(F.instantParis('2026-10-25', 19).toISOString(), '2026-10-25T18:00:00.000Z');
});

test('une formule inconnue ne donne pas d’heure de départ', () => {
  assert.throws(() => F.instantDepart(resa('2026-12-05', 'inconnue')), /formule inconnue/);
});

test('la formule est retrouvée par son libellé pour les anciennes réservations', () => {
  const r = { startDay: '2026-12-05', payload: { pricingLabel: 'Week-end' } };
  assert.equal(F.instantDepart(r).toISOString(), '2026-12-05T18:00:00.000Z');
});

test('à plus de 48 heures du départ, l’annulation est sans frais', () => {
  const depart = F.instantDepart(resa('2026-12-10'));
  const { fee, refund, palier } = F.fraisEtRemboursement(58, depart, MAINTENANT);
  assert.equal(palier, 'free');
  assert.equal(fee, 0);
  assert.equal(refund, 58);
});

test('le cas qui a motivé la règle : départ samedi 9 h, annulation jeudi 8 h', () => {
  // 49 heures avant le départ. L'ancienne règle en jours retenait 50 %.
  const depart = F.instantDepart(resa('2026-12-05', 'day'));   // samedi 5 décembre, 9 h
  const jeudi8h = new Date('2026-12-03T07:00:00Z');            // jeudi 3 décembre, 8 h à Paris
  assert.equal((depart - jeudi8h) / 3600000, 49);
  assert.equal(F.palierAnnulation(depart, jeudi8h), 'free');
});

test('à 47 heures du départ, 50 % sont retenus', () => {
  const depart = F.instantDepart(resa('2026-12-05', 'day'));
  const { fee, refund, palier } = F.fraisEtRemboursement(58, depart, new Date('2026-12-03T09:00:00Z'));
  assert.equal(palier, 'partial');
  assert.equal(fee, 29);
  assert.equal(refund, 29);
});

test('à exactement 48 heures, on est dans la fenêtre de frais', () => {
  const depart = F.instantDepart(resa('2026-12-05', 'day'));
  assert.equal(F.palierAnnulation(depart, new Date('2026-12-03T08:00:00Z')), 'partial');
  assert.equal(F.palierAnnulation(depart, new Date('2026-12-03T07:59:59Z')), 'free');
});

test('le jour du départ, avant l’heure : frais ; à l’heure : location commencée', () => {
  const depart = F.instantDepart(resa('2026-12-05', 'weekend')); // 19 h à Paris
  assert.equal(F.palierAnnulation(depart, new Date('2026-12-05T17:59:00Z')), 'partial');
  assert.equal(F.palierAnnulation(depart, new Date('2026-12-05T18:00:00Z')), 'started');
});

test('le week-end se compte depuis 19 h : 48 heures plus tôt, c’est le mercredi 19 h', () => {
  const depart = F.instantDepart(resa('2026-12-04', 'weekend')); // vendredi 4, 19 h
  assert.equal(F.palierAnnulation(depart, new Date('2026-12-02T17:59:00Z')), 'free');    // mercredi 18 h 59
  assert.equal(F.palierAnnulation(depart, new Date('2026-12-02T18:00:00Z')), 'partial'); // mercredi 19 h
});

test('une location commencée ne donne lieu à aucun remboursement', () => {
  const depart = F.instantDepart(resa('2026-11-28'));
  const { fee, refund, palier } = F.fraisEtRemboursement(58, depart, MAINTENANT);
  assert.equal(palier, 'started');
  assert.equal(fee, 58);
  assert.equal(refund, 0);
});

test('les 48 heures traversent le changement d’heure sans glisser', () => {
  // Départ lundi 30 mars 2026, 9 h (été). 48 heures avant = samedi 28, 8 h (hiver),
  // car la nuit du 29 n'a duré que 23 heures.
  const depart = F.instantDepart(resa('2026-03-30', 'day'));
  assert.equal(F.palierAnnulation(depart, new Date('2026-03-28T06:59:00Z')), 'free');    // samedi 7 h 59
  assert.equal(F.palierAnnulation(depart, new Date('2026-03-28T07:00:00Z')), 'partial'); // samedi 8 h
});

test('le libellé de l’avoir annonce la règle en heures', () => {
  const lignes = F.lignesAvoir(29, 29);
  assert.match(lignes[1].label, /50 %, annulation à 48 heures ou moins du départ/);
  assert.doesNotMatch(lignes[1].label, /jours/);
});

test('l’avoir porte le remboursement, et les frais en note hors total', () => {
  const lignes = F.lignesAvoir(29, 29);
  assert.equal(lignes.length, 2);
  assert.equal(F.total(lignes), 29);
  assert.equal(lignes[1].quantity, 0);
  assert.match(lignes[1].label, /non remboursés/);
});

test('sans frais retenus, l’avoir n’a qu’une ligne', () => {
  const lignes = F.lignesAvoir(58, 0);
  assert.equal(lignes.length, 1);
  assert.equal(F.total(lignes), 58);
});

/* ---------- Libellé de paiement ---------- */

test('le libellé de paiement est repris à l’identique du client', () => {
  assert.equal(F.libellePaiement('card'), 'Carte bancaire');
  assert.equal(F.libellePaiement('applePay'), 'Apple Pay');
  assert.equal(F.libellePaiement(undefined), null);
});

test("avec un acompte, la retenue ne dépasse pas le versé et l'avoir annule le solde", () => {
  const verse = F.montantVerse({ paymentPlan: 'deposit' }, 100);
  assert.equal(verse, 30);
  const depart = F.instantDepart(resa('2026-12-01'));
  const r = F.fraisEtRemboursement(100, depart, new Date('2026-12-01T08:00:00Z'), verse);
  assert.deepEqual([r.fee, r.refund, r.credit], [30, 0, 70]);
  assert.equal(F.total(F.lignesAvoir(r.refund, r.fee, r.credit - r.refund)), 70);
});

/* ---------- Durée libre ----------
 *
 * La seule formule dont le prix dépend des dates. Le serveur les tient de
 * `startDay`/`endDay`, que les règles Firestore figent : c'est pour ça qu'on
 * peut lui faire confiance pour choisir le palier. Ce qui est vérifié ici :
 * le bon palier, la dégressivité effective, le refus hors bornes, et les
 * options au jour qui suivent la durée réelle et non un `billedDays` fixe.
 */

function libre(du, au, extra = {}, racine = {}) {
  return reservation(
    { pricingOptionId: 'libre', pricingLabel: 'Durée libre', ...extra },
    { startDay: du, endDay: au, quantity: 1, ...racine }
  );
}

test('durée libre : trois jours se facturent au palier de trois jours', () => {
  const lignes = F.lignesFacture(libre('2027-01-05', '2027-01-07'));
  assert.equal(lignes[0].quantity, 1);
  assert.equal(lignes[0].unitPrice, 79);
  assert.equal(F.total(lignes), 79);
  assert.match(lignes[0].label, /— Durée libre$/);
});

test('durée libre : chaque palier est celui de la grille, et le 7e jour serait la semaine', () => {
  const attendu = { 2: 55, 3: 79, 4: 99, 5: 115, 6: 129 };
  for (const [jours, prix] of Object.entries(attendu)) {
    const fin = new Date(Date.UTC(2027, 0, 4 + Number(jours) - 1));
    const lignes = F.lignesFacture(libre('2027-01-04', fin.toISOString().slice(0, 10)));
    assert.equal(lignes[0].unitPrice, prix, `${jours} jours`);
  }
  // Dégressif : le prix au jour baisse à chaque palier, et reste au-dessus du
  // prix au jour de la Semaine (139 / 7 ≈ 19,86 €).
  const parJour = Object.entries(attendu).map(([j, p]) => p / Number(j));
  for (let i = 1; i < parJour.length; i++) {
    assert.ok(parJour[i] < parJour[i - 1], 'le prix au jour doit décroître');
  }
  assert.ok(parJour[parJour.length - 1] > 139 / 7, 'six jours restent plus chers au jour que la semaine');
});

test('durée libre : sept jours ne sont pas tarifés, la facture est refusée', () => {
  assert.throws(
    () => F.lignesFacture(libre('2027-01-04', '2027-01-10')),
    /va de 2 à 6 jours.*immobilise 7/s
  );
});

test('durée libre : un seul jour est refusé, c’est la Journée qu’il faut', () => {
  assert.throws(
    () => F.lignesFacture(libre('2027-01-05', '2027-01-05')),
    /va de 2 à 6 jours.*immobilise 1/s
  );
});

test('durée libre : le casque suit la durée réelle, pas un nombre de jours figé', () => {
  const lignes = F.lignesFacture(libre('2027-01-05', '2027-01-08', { extras: [{ id: 'casque' }] }, { quantity: 2 }));
  const casque = lignes.find(l => l.label.startsWith('Casque'));
  assert.equal(casque.quantity, 8);       // 4 jours × 2 vélos
  assert.equal(lignes[0].unitPrice, 99);  // palier de quatre jours
  assert.equal(F.total(lignes), 2 * 99 + 8);
});

test('durée libre : un accessoire par vélo suit lui aussi la durée réelle', () => {
  const lignes = F.lignesFacture(libre(
    '2027-01-05', '2027-01-07',
    { accessoires: [{ id: 'panier-avant', quantity: 3 }] }
  ));
  const panier = lignes.find(l => l.label.startsWith('Panier avant'));
  assert.equal(panier.quantity, 3);       // 3 jours × 1 article
});

test('durée libre : le client ne choisit pas son palier, le serveur le lit dans les dates', () => {
  // Le payload ment sur le prix : il n'est jamais lu, seules les dates comptent.
  const lignes = F.lignesFacture(libre('2027-01-05', '2027-01-10', { pricePerUnit: 5 }));
  assert.equal(lignes[0].unitPrice, 129);  // six jours
});
