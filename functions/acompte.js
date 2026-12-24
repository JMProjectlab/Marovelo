/* L'acompte de 30 % : le calcul, et les lignes de sa facture.
 *
 * Décision du 01/12/2026 : « acompte de 30 % minimum à la réservation, le
 * solde à la remise du vélo ». Le montant est donc VARIABLE — 5,70 € sur une
 * demi-journée, 41,70 € sur une semaine, 92,10 € sur deux vélos en semaine
 * avec casque et livraison —, ce qui exclut un lien de paiement fixe.
 *
 * Le calcul part du TOTAL recalculé par le serveur depuis sa grille
 * (`facturation.lignesFacture`), jamais d'un montant envoyé par le client.
 *
 * Arrondi : au centime SUPÉRIEUR. « 30 % minimum » ne se respecte pas en
 * arrondissant au plus proche : 30 % de 18,35 € font 5,505 €, et 5,50 € serait
 * sous le minimum. Le calcul se fait en centimes entiers, pour qu'aucune
 * virgule flottante ne fasse basculer un centime (0,3 × 19 = 5,699999…).
 *
 * PAS DE TVA : franchise en base, article 293 B du CGI. L'acompte est une part
 * du prix net, rien d'autre.
 */

'use strict';

const T = require('./tarifs');

/** Part du total encaissée à la réservation. En pour cent entiers, pour que le
    calcul reste en entiers. Miroir de `VB.DEPOSIT` et de `DepositPolicy`. */
const TAUX_ACOMPTE_POURCENT = 30;

const enCentimes = euros => Math.round(euros * 100);
const enEuros = centimes => centimes / 100;

/** Acompte dû sur un total, en euros, arrondi au centime supérieur. */
function montantAcompte(total) {
  const c = enCentimes(total);
  if (!Number.isFinite(c) || c <= 0) return 0;
  return enEuros(Math.ceil((c * TAUX_ACOMPTE_POURCENT) / 100));
}

/** Total, acompte et solde. Le solde est ce qui reste : acompte + solde =
    total au centime près, par construction. */
function decoupage(total) {
  const acompte = montantAcompte(total);
  return {
    total: enEuros(enCentimes(total)),
    acompte,
    solde: enEuros(enCentimes(total) - enCentimes(acompte))
  };
}

const eur = n => T.centimes(n).toFixed(2).replace('.', ',') + ' €';

/** Lignes de la facture d'acompte.
 *
 *  Une ligne porte le montant encaissé ; une ligne `quantity: 0` porte, en
 *  note hors total, le prix complet de la location et le solde restant — même
 *  convention que les frais retenus sur un avoir. Le total de la pièce est
 *  donc exactement ce qui a été payé.
 *
 *  ⚠️ La forme d'une facture d'acompte est une question pour le comptable, au
 *  même titre que l'émetteur légal (Pennylane ou non). Le mécanisme ne change
 *  pas selon la réponse ; seuls ces libellés changeraient. */
function lignesFactureAcompte(lignesLocation, formuleLabel) {
  const total = lignesLocation.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const d = decoupage(total);
  return [
    {
      label: `Acompte de ${TAUX_ACOMPTE_POURCENT} % à la réservation — location ${formuleLabel}`,
      quantity: 1,
      unitPrice: d.acompte
    },
    {
      label: `Prix total de la location : ${eur(d.total)}. `
        + `Solde de ${eur(d.solde)} à régler à la remise du vélo.`,
      quantity: 0,
      unitPrice: 0
    }
  ];
}

module.exports = { TAUX_ACOMPTE_POURCENT, montantAcompte, decoupage, lignesFactureAcompte };
