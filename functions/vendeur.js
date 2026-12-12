/* Identité du vendeur, telle qu'elle figure sur le mail de confirmation.
 *
 * Copie serveur de `VB.CONTACT` (web/js/data.js). Ces informations sont déjà
 * publiques — pied de page du site, mentions légales — et ne changent presque
 * jamais.
 *
 * `siret` et `formeJuridique` sont inconnus tant que l'entreprise n'est pas
 * immatriculée (SIRET attendu début janvier 2027). Ils restent à `null`, et le
 * mail les omet plutôt que d'imprimer un « [À COMPLÉTER] » chez un client :
 * `confirmation.js` refuse d'ailleurs de produire un message qui contiendrait
 * un tel marqueur.
 */

'use strict';

module.exports = {
  nom: "Mar'O Velo",
  adresse: '135 Kermouraud',
  codePostalVille: '44410 Saint-Lyphard',
  telephone: '06 07 34 37 97',
  siteUrl: 'https://jmprojectlab.github.io/Marovelo/',
  siret: null,
  formeJuridique: null
};
