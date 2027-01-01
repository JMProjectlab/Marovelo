# Mar'O Velo — application web

Version web de l'application de réservation, accessible depuis un ordinateur,
une tablette ou un téléphone. Mêmes fonctionnalités que l'app iOS, mise en page
adaptée à chaque écran.

## Lancer l'application

C'est un site statique : aucun serveur, aucune dépendance, aucune étape de
construction.

- **En local** : ouvrez `web/index.html` dans votre navigateur (double-clic suffit).
- **En ligne** : le déploiement sur GitHub Pages est automatisé (voir ci-dessous).
  Le dossier fonctionne aussi tel quel sur n'importe quel autre hébergeur statique
  (Netlify, Vercel, un simple dossier Apache/nginx…).

## Déploiement sur GitHub Pages

Le workflow [`.github/workflows/deploy-web.yml`](../.github/workflows/deploy-web.yml)
publie le dossier `web/` à chaque push sur `main` qui le modifie.

**Activation, à faire une seule fois :** dans le dépôt GitHub,
`Settings` → `Pages` → **Source : GitHub Actions**. Tant que ce réglage n'est pas
fait, le déploiement échoue avec une erreur d'autorisation.

Une fois activé, le site est servi à l'adresse :

    https://jmprojectlab.github.io/Marovelo/

Le workflow peut aussi être lancé à la main depuis l'onglet `Actions`
(bouton « Run workflow »). Attention : ce bouton n'apparaît qu'une fois le
fichier de workflow présent sur la branche par défaut — donc après la première
fusion dans `main`.

## Fonctionnalités

- **Page d'accueil** portant le logo de la marque et quatre entrées : Vélos,
  Mes réservations, Se connecter (ou Mon compte) et Informations
- **Bloc « Découvrez notre app mobile »** en bas de l'accueil : quatre
  bénéfices, les deux badges de magasin et une maquette de téléphone — voir
  plus bas
- **Comptes clients** : inscription, connexion, page compte, changement de mot
  de passe — voir les limites plus bas
- Fiche vélo et fiche technique, avec la grille tarifaire réelle
- **Le vélo en 3D** dans le formulaire : il tourne, on peut
  l'attraper à la souris, et deux pastilles donnent les vues usuelles. Dans
  le formulaire, il montre la combinaison du vélo qu'on configure. La photo
  reste dans le document : si la 3D ne se monte pas — pas de WebGL, un fichier
  qui ne répond pas, une bibliothèque absente — c'est elle que le client voit,
  sans écran vide. **La réservation ne dépend jamais de la 3D**
- **Une seule taille, quatre exemplaires** depuis décembre 2026 : le parc est
  homogène, un seul compteur de disponibilité (`availability/unique`), et
  l'interface ne parle plus de taille. Le stock par variante reste codé et
  reparaît dès qu'une deuxième entre dans `VB.BIKE` — voir `VB.hasSizeChoice`
- Calendrier de disponibilité : chaque jour indique les vélos restants
  (vert disponible / sable places limitées / rouge complet)
- **La formule décide des dates** depuis le 31/12/2026 : on choisit la formule,
  puis le nombre de vélos, puis le **jour de départ** — la date de fin se
  déduit (`VB.alignerDates`). Un jour n'est proposé que si la période entière
  sert la quantité demandée, et le week-end ne part que le vendredi
  (`VB.departPossible`). Avant, deux clics posaient un intervalle libre que la
  formule ne couvrait pas : quatorze dates s'affichaient à 139 €
- **Durée libre** depuis le 01/01/2027, et elle seule rouvre le second clic :
  le premier pose le départ, le second le retour, de **2 à 6 jours**. Son prix
  ne se multiplie pas, il se lit dans un palier — 47, 66, 84, 102, 121 € —,
  calé sur les deux prix publiés, 29 € la journée et 139 € la semaine, si bien
  que le septième jour retomberait exactement sur la semaine. Une durée hors
  paliers n'a pas de prix : ni le site ni le serveur ne la facturent. **Tarif
  provisoire**, en attente du barème du loueur demandé le 31/12/2026.
  Quatre fonctions de `domain.js` sont les **seuls** points de lecture de la
  durée et du prix d'une formule : `joursCouvertsDe`, `joursFactures`,
  `prixFormule` pour facturer, et `prixAffiche` pour montrer un prix hors du
  tunnel — fiche du vélo, affiche. Lire `option.price` directement vaut
  `undefined` pour la Durée libre : c'est ce qui a rendu `#/bike` blanche le
  01/01, le temps d'une matinée. `test:fiche` rend la page pour de vrai, ce
  qu'aucun test de prix ne remplace
- Réservation : formule, quantité, dates, livraison en option, quantité
  plafonnée à la disponibilité réelle
- Contrôles de saisie : prénom, nom (mis en majuscules), indicatif pays +
  numéro de téléphone, e-mail avec vérification du domaine, acceptation des CGL
  obligatoire
- Paiement : Apple Pay ou carte bancaire — **simulé**, voir ci-dessous
- Factures et avoirs **émis et numérotés par le serveur**, consultables par
  réservation. Tant que les Cloud Functions ne sont pas déployées, le site
  fabrique des documents locaux préfixés `DEMO-` et le signale à l'écran —
  voir `SETUP-FIREBASE.md`, étape 4
- **Vue loueur** : planning complet tous comptes confondus, chiffres du jour
  (départs, retours, vélos dehors, disponibilités du jour) et liste à
  préparer le matin. N'apparaît que pour un compte listé dans `config/admins` ;
  ce sont les règles Firestore qui l'autorisent, pas le masquage du menu
- Annulation avec politique de frais et confirmation explicite
- Mentions légales, politique de confidentialité et CGL
- Thème clair / sombre, suivant le système ou basculé manuellement

## Le bloc « app mobile » de l'accueil

Il annonce l'app avant qu'elle existe. Tant que les deux adresses de `VB.APP`
(dans `js/data.js`) valent `null`, les badges ne sont pas des liens : ils
s'affichent éteints, marqués « bientôt », et une phrase renvoie vers le
catalogue du site.

**Le jour de la publication**, renseigner les deux adresses :

```js
VB.APP = {
  appStore: 'https://apps.apple.com/fr/app/…',
  playStore: 'https://play.google.com/store/apps/details?id=com.marovelo.app'
};
```

Les badges redeviennent des liens, la mention « bientôt » et la phrase
disparaissent. Aucune autre modification n'est nécessaire.

Deux réserves à lever à ce moment-là :

1. **Les glyphes ne sont pas les badges officiels.** Apple et Google imposent
   leurs propres artworks et leurs règles d'usage. Les nôtres tiennent le temps
   que les liens n'existent pas ; ils doivent être remplacés à la publication.
2. **Les bénéfices sont ceux d'un loueur, pas d'une place de marché.** Le bloc
   est repris de `lokki.rent`, dont les arguments (choix de loueurs, couverture
   nationale) ne valent pas ici. Les nôtres portent sur la disponibilité réelle
   et le suivi de sa location — à revoir si l'app fait autre chose.

La maquette de téléphone est dessinée en CSS et se nourrit du catalogue réel
(`VB.BIKE`) : elle ne peut pas afficher un prix ou une taille que l'app ne
pratique plus. Elle est décorative, donc masquée aux lecteurs d'écran.

## Politique d'annulation

| Moment de l'annulation | Retenu | Remboursé |
|---|---|---|
| Plus de 48 heures avant l'heure de départ | 0 % | 100 % |
| 48 heures ou moins avant l'heure de départ | 50 % | 50 % |
| Heure de départ passée (location commencée) | 100 % | 0 % |

Le délai se compte en heures, de l'instant d'annulation à l'instant de départ :
la date de début, à l'heure de départ de la formule (`departHour` dans
`data.js` : 9 h demi-journée et journée, 19 h week-end, 9 h semaine), à
l'heure de Paris.

Un avoir est émis dès qu'il y a un remboursement. Aucune réservation payée ne
peut être supprimée d'un clic : elle passe par l'annulation, avec sa
confirmation et son avoir.

## ⚠️ Le paiement est simulé, et fermé aux clients

Tant que `VB.VENTE_EN_LIGNE` vaut `false` (`js/domain.js`), un client voit le
téléphone à la place du paiement. Seul un compte listé dans `config/admins` peut
essayer le parcours. À passer à `true` quand Revolut encaissera.

`VB.chargePayment` (dans `js/domain.js`) attend puis renvoie une référence
factice. **Aucun montant n'est débité, aucune donnée de carte n'est transmise
ni conservée.** Le formulaire de carte est une maquette.

Pour encaisser réellement, il faut :

1. un compte marchand chez un prestataire (Stripe, SumUp, Adyen…) ;
2. un **serveur** qui crée l'intention de paiement et renvoie son secret client —
   la clé secrète ne doit jamais se trouver dans le code de la page ;
3. le SDK du prestataire pour la saisie de la carte : il porte la conformité
   PCI-DSS et l'authentification forte (DSP2). Ne manipulez jamais vous-même un
   numéro de carte ;
4. pour Apple Pay sur le web : un domaine vérifié auprès d'Apple et le certificat
   marchand rattaché au prestataire ;
5. la confirmation du paiement **côté serveur** (webhook) avant de considérer la
   réservation comme payée.

Le remplacement se limite à `VB.chargePayment` : tout le reste du tunnel est déjà
en place.

## ⚠️ Les comptes ne sont pas une authentification

Le système de comptes (`js/accounts.js`) fonctionne, mais sans serveur il a trois
limites qu'il faut connaître avant toute mise en production :

1. **Rien ne vérifie l'identité.** Toute la logique tourne dans le navigateur :
   qui a accès à l'appareil peut lire ou modifier le `localStorage`, donc se
   connecter sans mot de passe. Cela protège d'une consultation distraite, pas
   d'une personne déterminée.
2. **Les comptes ne suivent pas d'un appareil à l'autre.** Un compte créé sur un
   ordinateur n'existe pas sur le téléphone du même client. C'est la limite
   principale : « retrouver ses réservations » ne fonctionne que sur le même
   navigateur.
3. **Le hachage n'est pas de qualité production.** Le mot de passe est haché en
   SHA-256 avec un sel aléatoire par compte — bien mieux qu'un stockage en clair,
   mais SHA-256 est rapide, donc peu coûteux à attaquer par force brute. Un vrai
   système hache **côté serveur** avec bcrypt, scrypt ou Argon2.

Pour un usage réel, remplacer `VB.Accounts` par des appels à une API
(`POST /inscription`, `POST /connexion` renvoyant un jeton, `GET /moi`). Les
écrans et le reste de l'application n'ont pas à changer.

### Rattachement des réservations

Une réservation porte un `accountId`. Une réservation faite sans être connecté
reste anonyme ; à l'inscription ou à la connexion, celles dont l'adresse e-mail
correspond à celle du compte lui sont automatiquement rattachées. C'est ce qui
permet de créer un compte après coup et d'y retrouver ses réservations passées.

Sans session ouverte, la liste n'affiche que les réservations anonymes de ce
navigateur ; connecté, uniquement celles du compte.

## ⚠️ Les textes juridiques sont des squelettes

Les mentions légales, la politique de confidentialité et les CGL contiennent
encore des `[À COMPLÉTER : …]`. L'interface les signale (pastille, badge,
bandeau) pour qu'un document incomplet ne parte pas en ligne par inadvertance.

Ce qui manque, et d'où ça vient :

| Manquant | Vient de |
|---|---|
| Forme juridique, capital, SIRET, RCS, directeur de la publication | le loueur, début janvier 2027 |
| Adresse e-mail dédiée aux demandes RGPD | le loueur |
| Assureur : nom, numéro de contrat, étendue | le loueur |
| Médiateur de la consommation | le loueur |
| Clause de rétractation (CGL, article 8) | un juriste |
| Entité juridique Revolut | le contrat, à l'ouverture du compte marchand |
| Date de mise à jour des deux documents | se pose quand les trous ci-dessus sont bouchés |

L'hébergeur, les sous-traitants, les durées de conservation et les mesures de
sécurité, eux, **sont écrits** : ils ne dépendaient de personne.

Ces textes doivent être complétés **puis relus par un professionnel du droit**.
Ce ne sont pas des conseils juridiques.

## Données

Tout est stocké dans le `localStorage` du navigateur : rien n'est envoyé à un
serveur, et les données ne sont pas partagées entre appareils. Le bandeau
« Réinitialiser » remet la démonstration à son état initial.

Clés utilisées : `velobriere-web-reservations-v2`, `velobriere-web-invoices-v1`,
`velobriere-web-accounts-v1`, `velobriere-web-session-v1`,
`velobriere-web-theme`.

`velobriere-web-invoice-counters-v1` a disparu : c'était le compteur de
numérotation des factures, et il n'avait rien à faire dans un navigateur. Les
numéros sont désormais alloués par une transaction Firestore côté serveur. Les
navigateurs qui portent encore cette clé la gardent sans effet.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `index.html` | Structure de la page, en-tête, pied de page, boîte de dialogue |
| `assets/` | Logo de la marque (accueil et pastille d'en-tête) |
| `css/styles.css` | Charte graphique, mise en page responsive, thèmes clair/sombre |
| `js/data.js` | Catalogue, indicatifs, textes légaux |
| `js/store.js` | État et persistance locale |
| `js/accounts.js` | Comptes, mots de passe, session, rattachement des réservations |
| `js/domain.js` | Dates, disponibilité, tarifs, annulation, facturation, paiement |
| `js/views.js` | Rendu des écrans |
| `js/app.js` | Routage, brouillon de réservation, évènements |

La logique métier de `js/domain.js` reprend celle de l'app iOS
(`Velobriere/Models/CancellationPolicy.swift`, `Data/ReservationStore.swift`,
`Data/InvoiceStore.swift`) : toute évolution des règles doit être répercutée
des deux côtés.
