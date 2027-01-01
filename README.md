# Mar'O Velo — réservation de vélos électriques

Deux applications, mêmes fonctionnalités et mêmes règles métier :

| Dossier | Quoi | Comment l'ouvrir |
|---|---|---|
| `Velobriere/` | App iOS (SwiftUI) | `Velobriere.xcodeproj` dans Xcode 15+ |
| `web/` | Application web responsive | En ligne sur [GitHub Pages](https://jmprojectlab.github.io/Marovelo/), ou `web/index.html` en local — voir [`web/README.md`](web/README.md) |
| `brand/` | Charte graphique | [`brand/charte-graphique.html`](brand/charte-graphique.html) dans un navigateur |
| `functions/` | Cloud Functions : émission des factures et des avoirs | [`functions/README.md`](functions/README.md) — **écrites, pas déployées** |

Les règles d'annulation, de tarification et de facturation sont dupliquées dans
les deux bases : toute évolution doit être répercutée des deux côtés.

**La grille tarifaire existe maintenant une troisième fois**, dans
`functions/tarifs.js`. Ce n'est pas un oubli : les copies clientes servent à
afficher le décompte avant paiement, obligatoire dès 25 € TTC (arrêté
n° 83-50/A du 3 octobre 1983), donc sans aller-retour réseau ; la copie serveur
sert à facturer, et elle seule fait foi. Un tarif qui change se change aux trois
endroits.

**Les factures ne sont plus numérotées par le client.** Le numéro est alloué
par une transaction Firestore côté serveur. Tant que les Cloud Functions ne sont
pas déployées — elles exigent le plan Blaze —, les deux applications fabriquent
des documents locaux au numéro préfixé `DEMO-`, sans valeur comptable, et le
signalent à l'écran. Voir [`SETUP-FIREBASE.md`](SETUP-FIREBASE.md), étape 4.

La charte est un document de référence : logo, couleurs, typographie, ton de
voix. Les polices y sont embarquées, elle s'ouvre donc hors ligne. Rien dans
les deux applications ne la lit — c'est à nous de nous y tenir.

---

## App iOS de réservation

App iOS (SwiftUI) pour réserver un vélo auprès de **Mar'O Velo**, location de vélos
électriques à Saint-Lyphard, au cœur du Parc naturel régional de Brière.

## Ouvrir le projet

1. Ouvrez `Velobriere.xcodeproj` avec Xcode 15 ou supérieur (iOS 17+).
2. Sélectionnez votre équipe de développement dans l'onglet *Signing & Capabilities*
   de la target `Velobriere` (le bundle id par défaut `com.velobriere.app` est à
   adapter si besoin).
3. Lancez sur un simulateur ou un appareil (⌘R).

Ce dépôt a été préparé dans un environnement Linux sans Xcode : le projet n'a donc
pas pu être compilé ni exécuté ici. Merci de vérifier la compilation sur un Mac
avant mise en production.

## Ce qui est implémenté (v1)

- **Catalogue** : un seul vélo, le Nakamura **Crossover E** beige. Pas de page
  catalogue sur le site : « Réserver » mène droit au vélo, et sa fiche technique
  est une page du site (`VB.BIKE.ficheTechnique`).
- **Une seule taille, quatre exemplaires** depuis décembre 2026. Le parc est
  homogène : les quatre vélos sont identiques et interchangeables, et
  l'interface ne parle plus de taille — ni sélecteur, ni ligne « Taille » dans
  les résumés. Le mécanisme n'est pas supprimé pour autant : `VB.hasSizeChoice`
  le remet en service dès qu'une deuxième variante entre dans `VB.BIKE`.
  Une réservation prise du temps des deux tailles garde la sienne à l'écran.
- **Fiche vélo** : photo du vélo, présentation, points forts et la grille
  tarifaire réelle (demi-journée 9h–13h 19 €, journée 9h–19h 29 €, week-end du
  vendredi 19h au dimanche 19h 59 €, semaine de 7 jours consécutifs 139 €,
  durée libre de 2 à 6 jours de 47 à 121 €, livraison +10 € dans un rayon de
  10 km).
- **Demi-journée sur demande** depuis le 27/12/2026 : affichée au tarif, mais
  réservable par téléphone seulement (`surDemande` dans `data.js`).
- **Options** : l'antivol et le support téléphone sont inclus avec chaque vélo ; le casque et le panier
  s'ajoutent à la réservation à **1 € par jour et par vélo**. Les jours facturés
  suivent la formule — un pour la demi-journée et la journée, deux pour le
  week-end, sept pour la semaine, et le nombre de jours réellement pris pour la
  durée libre — et chaque option devient une ligne de facture.
- **Réservation** : formulaire (dates, nombre de vélos, coordonnées,
  remarques), paiement, écran de confirmation.
- **Bouton Précédent** : chaque écran du site a son adresse (`#/bike`, `#/fiche`),
  donc Précédent revient à l'écran d'avant au lieu de quitter le site.
- **Mes réservations** : liste des demandes enregistrées, suppression par glissement.
- Persistance locale uniquement (fichier JSON dans le dossier Documents de l'app) —
  pas encore de backend ni de synchronisation entre appareils.

## Charte graphique

Les couleurs et rayons de la charte fournie (`chartegraphiquevelobriere.html`) sont
repris dans `Assets.xcassets` (jeux de couleurs adaptatifs clair/sombre) et
`DesignSystem/Theme.swift`. Le symbole du logo (roseaux, héron, vélo) a été extrait
de la charte et sert d'icône d'app et de vignette de marque dans l'écran d'accueil.

Les polices Poppins / Work Sans / Caveat de la charte ne sont pas incluses (fichiers
non fournis) : `Theme.swift` référence déjà leurs noms, avec repli automatique sur la
police système tant qu'elles ne sont pas ajoutées. Pour les activer pleinement :
1. Ajoutez les fichiers `.ttf`/`.otf` à la target.
2. Déclarez-les dans Info.plist sous la clé `Fonts provided by application`
   (nécessite de passer de `GENERATE_INFOPLIST_FILE` à un fichier Info.plist
   classique, ou d'utiliser `INFOPLIST_KEY_UIAppFonts` avec un tableau).

## Limites connues / à faire

- Les caractéristiques détaillées (autonomie, poids, géométrie) ne sont pas
  recopiées : elles font foi sur la fiche Intersport, vers laquelle l'app
  renvoie. Seuls les points forts utiles au client sont repris.
- **Le modèle 3D n'est pas le vrai vélo.** Aucun modèle du Crossover E
  n'existe : Nakamura est une marque propre à Intersport et ne publie pas ses
  fichiers. Celui du site est assemblé à partir de deux vélos du commerce — le
  premier donne le cadre, la batterie et le moteur, le second les roues fines
  et le panier en osier — puis repeint, et débarrassé de sa barre supérieure et
  de ses garde-boue par découpe dans les maillages. C'est une approximation
  fidèle, pas un relevé. Un scan photogrammétrique du parc le remplacera.
- La photo du catalogue et de la fiche est une **photo réelle du vélo**, prise
  en magasin en décembre 2026, recadrée sur le vélo. Elle remplace les
  illustrations normalisées sur fond crème des deux anciennes tailles. Une
  photo détourée sur le fond crème de la charte reste préférable à terme : le
  décor de magasin se voit.
- La réservation est une simple demande stockée sur l'appareil : il n'y a pas encore
  de confirmation par SMS/e-mail ni de vérification de disponibilité réelle. À
  brancher sur un backend (ou un simple envoi d'e-mail/webhook) selon le besoin.
- Pas de tests automatisés pour l'instant.
