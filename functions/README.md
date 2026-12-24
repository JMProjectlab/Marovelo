# Émission serveur des factures — mode d'emploi

Ce dossier contient les deux seules fonctions qui ont le droit de créer une
facture ou un avoir chez Mar'O Velo.

> **Rien n'est déployé.** Le code est écrit, les règles sont écrites, les tests
> passent. Le déploiement demande le plan **Blaze** et une carte bancaire : il
> appartient à Jimmy, pas à l'outil. Tant qu'il n'est pas fait, les deux
> applications continuent de fonctionner — elles retombent sur une
> numérotation locale explicitement marquée `DEMO-`.

---

## Pourquoi le serveur

La numérotation des factures vivait dans le `localStorage` du navigateur du
client. Trois conséquences, toutes constatées dans le code :

- chaque navigateur ouvrait sa propre série à partir de `FA-2026-0001` ;
- la réinitialisation de la démonstration effaçait le compteur **puis
  renumérotait** les réservations existantes ;
- au démarrage, une liste de factures vide déclenchait une réémission
  rétroactive.

Autrement dit, le navigateur de l'acheteur frappait le numéro de facture du
vendeur. Une facture est une pièce que le vendeur émet : elle ne peut pas naître
chez le client.

## Ce que font les fonctions

| Fonction | Appel | Ce qu'elle garantit |
|---|---|---|
| `creerPaiementAcompte` | `{ reservationId }` | acompte de 30 % calculé depuis la grille du serveur, encaissement créé chez le fournisseur (simulation ou SumUp) et enregistré dans `paiements/` |
| `emettreFacture` | `{ reservationId, paymentMethod }` | facture **d'acompte**, émise seulement si l'encaissement est payé et couvre l'acompte dû ; numéro `FA-AAAA-NNNN` alloué dans une transaction Firestore |
| `emettreAvoir` | `{ reservationId }` | numéro `AV-AAAA-NNNN`, montant déduit de la facture déjà émise et de l'horloge du serveur |

Les deux :

1. **vérifient l'appelant** — propriétaire de la réservation, ou loueur listé
   dans `config/admins` ;
2. **ne reprennent aucun montant du client.** Les prix viennent de
   `functions/tarifs.js`. Le client ne transmet qu'une référence de
   réservation ; la taille, les dates et la quantité sont déjà figées par les
   règles Firestore à la création ;
3. **allouent le numéro dans la même transaction que l'écriture du document.**
   Pas de numéro consommé sans facture, pas de facture sans numéro ;
4. **sont idempotentes.** L'identifiant du document est dérivé de la
   réservation et de la pièce (`{reservationId}-acompte`, `{reservationId}-AV`).
   Un double clic ou un réseau qui repart renvoie la facture déjà émise, sans
   consommer de numéro.

Pas de TVA : Mar'O Velo est en franchise en base (article 293 B du CGI). Aucun
taux, aucune ligne de TVA, aucun total hors taxes nulle part.

## Le modèle de données ajouté

```
paiements/{reservationId}-acompte  l'encaissement de l'acompte (serveur seul)
invoices/{reservationId}-acompte   la facture d'acompte, à la réservation
invoices/{reservationId}-solde     la facture du solde, à la remise — À VENIR
invoices/{reservationId}-AV        l'avoir d'annulation
invoices/{reservationId}           ANCIEN schéma (facture unique) : encore lu,
                                   plus jamais écrit
counters/FA-2026                { prefix: "FA", year: 2026, dernier: 12 }
counters/AV-2026                { prefix: "AV", year: 2026, dernier: 3 }
mail/{reservationId}-confirmation  le mail de confirmation — voir plus bas
```

La facture porte aussi `paymentReference` : un **pointeur** vers l'encaissement
chez le prestataire de paiement, figé à l'émission. Jamais un montant —
l'application n'enregistre pas les règlements. Voir « l'export du livre des
recettes » plus bas.

`counters` est **fermé en lecture comme en écriture** à tout client, loueur
compris. L'Admin SDK, qui n'est pas soumis aux règles, est seul à y toucher.

---

## Déploiement, étape par étape

### 1. Activer le plan Blaze

Console Firebase → *Paramètres du projet* → *Utilisation et facturation* →
*Modifier le forfait* → **Blaze**.

Une carte bancaire est demandée. À l'échelle de Mar'O Velo — quelques dizaines
de factures par saison — la consommation reste dans le quota gratuit mensuel
(2 millions d'invocations).

**Deux gestes à faire le même jour, et ils ne font pas la même chose :**

1. **Le plafond d'instances** est déjà dans le code : `maxInstances: 5` sur
   chaque fonction. C'est le seul des deux qui *empêche* une dépense. Blaze n'a
   pas de limite de facturation — il facture ce qui s'exécute, quoi qu'il
   arrive.
2. **L'alerte budgétaire** — *Facturation Google Cloud → Budgets et alertes*,
   quelques euros — ne plafonne rien. Elle envoie un courriel. Elle raconte
   l'emballement, elle ne l'arrête pas. À poser quand même : c'est ce qui
   prévient.

**Purger les anciennes images de conteneur.** C'est la seule ligne de facture
non nulle attendue ici. Chaque déploiement de fonctions construit une image et
la dépose dans Artifact Registry ; sans politique de purge, elles s'empilent et
le stockage finit par se facturer — pour des images dont plus aucune n'est
utilisée.

```bash
firebase functions:artifacts:setpolicy
```

La commande pose une politique de nettoyage sur le dépôt Artifact Registry
utilisé par les fonctions. Vérifier la rétention qu'elle applique par défaut
avant de s'y fier :

```bash
firebase functions:artifacts:setpolicy --help
```

À défaut, la même chose se règle à la main dans la console Google Cloud →
*Artifact Registry* → dépôt des fonctions → *Politiques de nettoyage*. Les
suppressions sont différées : le nettoyage tourne en tâche de fond et met
environ une journée à prendre effet.

### 2. Installer les outils

```bash
npm install -g firebase-tools
firebase login
cd functions && npm install
```

### 3. Vérifier avant de déployer

```bash
cd functions
npm run lint     # node --check sur chaque fichier
npm test         # numérotation, lignes, paliers d'annulation, acompte, encaissement à blanc, mail
```

Avec l'émulateur, pour voir une facture naître sans toucher à la production :

```bash
firebase emulators:start --only functions,firestore
```

### 4. Déployer les règles, PUIS les fonctions

```bash
firebase deploy --only firestore:rules
firebase deploy --only functions
```

Avant le premier déploiement des fonctions, créer le secret SumUp (voir
« L'acompte de 30 % » : une valeur quelconque suffit en simulation).

Dans cet ordre. Les règles ferment `invoices`, `counters` et `paiements` : les déployer en
premier évite une fenêtre pendant laquelle les fonctions écrivent déjà alors
que les clients pourraient encore écrire aussi.

Le premier déploiement de fonctions active plusieurs API Google Cloud
(Cloud Build, Artifact Registry, Cloud Run) et demande quelques minutes.

### 5. Vérifier

- Console → *Functions* : `emettreFacture` et `emettreAvoir`, région
  `europe-west1`.
- Réserver depuis le site, connecté. La facture affichée doit porter un numéro
  **sans** le préfixe `DEMO-`, et `counters/FA-2026` doit apparaître dans
  Firestore avec `dernier: 1`.
- Réserver depuis un second navigateur : le numéro suivant doit être `0002`, pas
  `0001`. C'est le test qui compte.

### 6. Rien à faire côté site

Aucune clé à poser, aucun fichier à modifier. `web/js/remote.js` appelle les
fonctions dès qu'elles répondent ; tant qu'elles ne répondent pas, il reste sur
la numérotation `DEMO-`.

---

## Si quelque chose ne va pas

| Symptôme | Cause probable |
|---|---|
| `functions/not-found` dans la console du navigateur | fonctions non déployées, ou déployées dans une autre région que `europe-west1` |
| `unauthenticated` | le visiteur n'est pas connecté : l'émission exige un compte |
| `permission-denied` | la réservation appartient à un autre compte |
| « La formule de location n'est pas reconnue » | la réservation porte une formule absente de `functions/tarifs.js` — c'est volontaire : on refuse d'émettre plutôt que de facturer au hasard |
| Numéro encore préfixé `DEMO-` | l'appel a échoué et le client est retombé en local. Le détail est dans la console du navigateur. |

## L'acompte de 30 %

Décision du 01/12/2026 : 30 % minimum à la réservation, le solde à la remise du
vélo. Le montant varie avec la commande — 5,70 € sur une demi-journée, 41,70 €
sur une semaine, 92,10 € sur deux vélos en semaine avec casque et livraison.

### Le parcours

1. Le client enregistre sa réservation : les vélos sont tenus.
2. `creerPaiementAcompte` calcule l'acompte **depuis la grille du serveur** et
   crée l'encaissement chez le fournisseur.
3. Le client règle. En simulation, c'est déjà fait. Avec SumUp, le client
   règle le checkout (widget de paiement — **branchement de janvier, pas
   encore écrit côté site**).
4. `emettreFacture` relit l'encaissement (chez SumUp s'il est « en attente »),
   vérifie qu'il est payé et qu'il **couvre l'acompte dû recalculé**, puis émet
   la facture d'acompte et dépose le mail de confirmation.

Sans la vérification du point 4, un client pourrait régler l'acompte d'une
demi-journée puis changer de formule dans son `payload` et se faire facturer
une semaine. Le test d'intégration le vérifie.

L'arrondi est au **centime supérieur** : 30 % est un minimum.

### Brancher SumUp, en janvier — un réglage, pas une réécriture

Tout ce qui dépend de SumUp est dans `functions/paiement.js`, objet `sumup`.

⚠️ **À relire contre la documentation SumUp avant le premier encaissement
réel.** `developer.sumup.com` n'était pas joignable quand ce code a été écrit,
et le compte ne peut pas s'ouvrir avant le SIRET : ni clé, ni bac à sable. URL,
noms de champs et statuts viennent de la connaissance générale de l'API
Checkouts, pas d'une lecture de la doc. Les tests à blanc vérifient notre
contrat (montant exact, référence, en-tête, relecture), pas celui de SumUp.

Les trois valeurs, **jamais dans le dépôt** :

```bash
# La clé : dans Secret Manager.
firebase functions:secrets:set SUMUP_API_KEY

# Le fournisseur et le code marchand (non secret) : dans functions/.env.kervelobriere
PAIEMENT_FOURNISSEUR=sumup
SUMUP_MERCHANT_CODE=<code marchand du compte>
```

Sans `PAIEMENT_FOURNISSEUR=sumup`, le paiement reste **simulé**. Réglé sur
`sumup` mais sans code marchand ou sans clé, il est **refusé** — jamais simulé
en silence.

⚠️ `creerPaiementAcompte` et `emettreFacture` déclarent le secret
`SUMUP_API_KEY`. **Le secret doit exister avant le premier déploiement des
fonctions**, même en simulation : `firebase functions:secrets:set
SUMUP_API_KEY` avec une valeur quelconque suffit tant que le fournisseur est la
simulation.

### Ce qui reste à faire, et n'est pas dans ce lot

- **Le widget de paiement côté site** (SumUp Card Widget, monté sur le
  `checkoutId`). Tant qu'il manque, un encaissement « en attente » fait
  renoncer le site à la réservation, proprement : les vélos sont rendus.
- **L'expiration des réservations impayées.** Avec un paiement qui n'est plus
  instantané, une réservation peut rester tenue sans être payée si le client
  ferme l'onglet. Il faudra la libérer après un délai.
- **Le remboursement réel chez SumUp.** L'avoir est émis ; le virement retour
  n'est pas déclenché par le code.
- **La facture du solde**, à la remise du vélo (Tap to Pay), et son lien avec
  la facture d'acompte.
- **L'app iOS** calcule et affiche l'acompte, et le débite en simulation,
  mais n'appelle pas `creerPaiementAcompte` : le SDK Firebase n'est pas encore
  dans le projet Xcode.

## Le mail de confirmation

**Écrit et testé, pas actif.** Il partira le jour où l'extension d'envoi sera
installée — ce qui demande le plan Blaze et un serveur SMTP.

### Pourquoi

Article L221-13 du Code de la consommation : un contrat conclu à distance doit
être confirmé sur un **support durable**, au plus tard avant le début de la
prestation. Un e-mail en est un (directive 2011/83/UE, considérant 23). Jusqu'ici
le site n'envoyait rien.

### Comment

`emettreFacture` tourne au paiement — là où le contrat est formé (CGL, article 2).
Dans **la même transaction** que la facture, elle dépose un document dans la
collection `mail` :

```
mail/{reservationId}-confirmation
  { to, message: { subject, text, html }, reservationId, creeLe }
```

C'est le format de l'extension Firebase **Trigger Email**
(`firestore-send-email`), qui expédie chaque document créé dans cette
collection. Ce dépôt ne contient **aucun code d'envoi** et **aucune clé** :
les identifiants SMTP sont saisis à l'installation de l'extension et rangés par
Firebase dans le Secret Manager.

Trois propriétés, testées contre l'émulateur (`npm run test:integration` à la
racine) :

- **Le client ne peut pas sauter l'étape.** Le mail naît côté serveur, avec la
  facture. Une obligation légale ne dépend pas de ce que le navigateur pense à
  appeler.
- **Un seul mail par réservation.** L'identifiant du document le garantit, et
  un second appel rend la facture existante sans rien redéposer. Quand
  l'acompte fera émettre deux pièces, la confirmation partira toujours une
  fois.
- **Une adresse invalide n'empêche pas la facture.** Le paiement a eu lieu, il
  est facturé. Le mail n'est pas déposé, et le défaut est écrit sur la
  réservation (`confirmation: "non envoyée : …"`), où le loueur le voit.

Le contenu vient de la **facture qu'on vient d'émettre**, pas du navigateur : le
mail ne peut pas annoncer un autre montant. Les conditions d'annulation sont
écrites à partir de la même constante que le calcul du remboursement : le texte
promis ne peut pas diverger de la règle appliquée.

### ⚠️ La collection `mail` est fermée à tout client

L'extension expédie **tout** ce qui est créé dans `mail`. Si un client pouvait y
écrire, l'adresse d'expédition de Mar'O Velo deviendrait un **relais ouvert** :
n'importe qui enverrait n'importe quoi, au nom du loueur, et le domaine finirait
sur liste noire. Les règles la ferment en lecture et en écriture, loueur
compris. C'est testé.

### Pour l'activer, en janvier

Dans cet ordre :

1. **Le SIRET** dans `functions/vendeur.js`. Tant qu'il est à `null`, le mail
   l'omet. Un champ contenant « [À COMPLÉTER » fait au contraire **refuser** le
   message : il ne partira jamais avec un trou au milieu.
2. **La clause de rétractation tranchée** (CGL, article 8, encore à compléter).
   Le mail n'en dit rien aujourd'hui, volontairement — voir plus bas.
3. Plan Blaze actif, fonctions et règles déployées (voir plus haut).
4. L'extension :
   ```bash
   firebase ext:install firebase/firestore-send-email
   ```
   Collection : `mail`. URI de connexion SMTP : celle du fournisseur choisi.
   Adresse d'expédition par défaut : une adresse de l'activité.
5. Une réservation de test, avec sa propre adresse, avant d'ouvrir au public.

### Ce qui n'est pas tranché, et que le mail ne tranche pas

- **La rétractation.** La réservation à distance ouvre en principe un droit de
  14 jours ; l'article L221-28, 12° en excepte les loisirs à date déterminée,
  **à condition d'en avoir informé le client avant sa validation**. C'est une
  décision juridique. Le mail n'affirme ni l'exception ni le délai : un test
  vérifie qu'il ne contient pas le mot.
- **Un PDF joint** rendrait le support plus robuste. L'e-mail seul suffit en
  droit ; le PDF demande une dépendance de plus. À décider.
- **Les CGL complètes** ne sont pas recopiées dans le mail : il porte les
  conditions d'annulation et le lien vers les CGL. Si le juriste veut le texte
  intégral, ce serait une quatrième copie à tenir à jour.
- **`replyTo`** n'est pas posé : l'adresse e-mail de l'activité n'existe pas
  encore (mentions légales, « [À COMPLÉTER] »).
- **L'écran de confirmation ne promet pas de mail.** Il ne le pourra qu'une fois
  l'extension installée : avant, ce serait une promesse fausse.

---

## À faire ensuite : l'export du livre des recettes

**Demandé le 01/12/2026. Non implémenté dans cette PR — conception seulement.**
La raison est donnée plus bas : il manque un écran, pas des données.

**Destination nommée le 01/12/2026 : Pennylane**, mise en place début janvier
2027. Pennylane est une **Plateforme Agréée immatriculée**, e-reporting
compris, et expose une API. Cela change deux choses, et il faut les séparer
soigneusement.

### Ce que c'est, et ce que ce n'est pas

Les propriétaires sont en micro-entreprise, en franchise en base. Leur obligation
comptable est **un livre des recettes chronologique**, rien de plus. Leur
comptable travaille avec son propre outil.

Donc : **l'application n'écrit pas de comptabilité, elle exporte.** Un fichier
daté, lisible par un humain et par un tableur.

Trois limites, qui sont des interdits de conception :

1. **Ce n'est pas un logiciel de caisse.** L'application n'enregistre pas les
   règlements. Le prestataire de paiement le fait et fait foi pour l'argent.
   La pièce porte une **référence** de transaction, jamais un montant que l'app
   tiendrait pour vrai — c'est pour cela que `paymentReference` est un pointeur
   borné à 64 caractères imprimables, et que `functions/facturation.js` ne
   reprend aucun montant du client. Voir la réserve juridique ci-dessous.
2. **Ce n'est pas un canal de transmission.** L'e-reporting des ventes aux
   particuliers passe par une plateforme agréée. Un backend maison ne peut pas
   en être une. L'export alimente l'outil du comptable ; il ne transmet rien à
   l'administration, et aucun code ici ne doit le faire.
3. **Ce n'est pas une comptabilité.** Pas de plan comptable, pas de partie
   double, pas de bilan, pas de lettrage. Une liste de lignes datées.

### Ce que Pennylane règle, et ce qu'il ouvre

**Ce qu'il règle.** La limite n° 2 ci-dessus — « ce n'est pas un canal de
transmission » — avait une inconnue : qui transmet, alors ? Elle a un nom.
Pennylane est la Plateforme Agréée ; c'est elle qui fait l'e-reporting. Rien
dans ce dépôt ne transmet quoi que ce soit à l'administration, et cela reste
vrai après janvier : l'export alimente Pennylane, Pennylane transmet.

**Ce qu'il ouvre, et que je ne tranche pas.** Si l'émetteur légal des factures
est Pennylane, alors **que sont les numéros `FA-2026-0001` que ce dossier
frappe ?** Deux réponses possibles, et ce ne sont pas des détails :

1. **L'application reste l'émetteur**, Pennylane ingère des pièces déjà
   numérotées. La série du compteur est alors la série légale, et tout ce qui
   est écrit ici vaut tel quel.
2. **Pennylane est l'émetteur**, et la numérotation de ce dossier devient une
   **référence interne**. Dans ce cas elle ne doit plus ressembler à une série
   de factures : `FA-2026-0001` serait trompeur sur une pièce qui n'est pas la
   facture légale. Il faudrait un autre préfixe, et l'écran devrait cesser
   d'appeler « Facture » ce qui serait un bon de commande ou un reçu.

Le mécanisme construit ici sert les deux : un identifiant unique, séquentiel,
attribué par le serveur, est exactement ce qu'il faut dans un cas comme dans
l'autre. **Seul le libellé change.** C'est pour cela qu'il n'y a rien à refaire
tant que la réponse n'est pas connue — et rien à deviner non plus.

**La réponse appartient au comptable, pas à ce dépôt.** À poser avant le
premier export réel : *« les pièces que nous vous envoyons portent-elles leur
propre numérotation, ou Pennylane les renumérote-t-il ? »*

### Il ne faut aucune Cloud Function de plus, ni aucune règle de plus

C'est le point de conception qui compte. Tout ce que l'export demande, le compte
du loueur a **déjà** le droit de le lire :

| Donnée | Où | Règle actuelle |
|---|---|---|
| numéro, type, date, client, lignes, total, moyen de paiement, pièce d'origine | `invoices/{id}` | `allow read: if proprietaire(…) \|\| estLoueur()` |
| référence d'encaissement | `invoices/{id}.paymentReference` | idem |
| dates de location, taille, quantité | `reservations/{id}` | `allow read: if proprietaire(…) \|\| estLoueur()` |

L'export se construit donc **entièrement côté client**, dans la session du
loueur, à partir de deux lectures. Pas de fonction à écrire, pas de règle à
élargir, pas de surface de sécurité en plus. C'est le chemin le plus simple, et
c'est aussi le plus sûr.

`counters` n'entre pas dans l'export : un livre des recettes liste des pièces
émises, pas l'état d'un compteur.

### Pourquoi la référence d'encaissement est figée sur la facture

Elle vient du `payload` de la réservation, donc du client. Le serveur la recopie
sur la facture **au moment de l'émission**, sur un document que les règles
rendent non modifiable.

Lue depuis la réservation au moment de l'export, elle resterait altérable par son
propriétaire — les règles laissent le client écrire son propre `payload`. Lue sur
la facture, non. Pour une pièce qui part chez un comptable, la différence n'est
pas théorique.

### Colonnes

À ajuster si les données en portent d'autres, mais pas à enrichir sans raison :

| Colonne | Source |
|---|---|
| date | `invoices.issuedAt` |
| type | `invoices.kind` → « Facture » / « Avoir » |
| numéro de pièce | `invoices.number` |
| client | `invoices.customerName` |
| libellé | `invoices.lines[].label`, jointes |
| montant | `invoices.total` — négatif, ou en colonne distincte, pour un avoir |
| moyen de paiement | `invoices.paymentMethodLabel` |
| référence de transaction | `invoices.paymentReference` |
| pièce d'origine | `invoices.relatedInvoiceNumber` (avoirs) |

**Aucune colonne de TVA.** Pas de taux, pas de montant de taxe, pas de total
hors taxes : franchise en base, article 293 B du CGI. Un export qui porterait
une colonne de TVA à 0 % serait faux, pas prudent.

Tri chronologique par `issuedAt`, croissant. C'est ce que « livre
**chronologique** » veut dire, et c'est la seule propriété que le fichier doit
garantir de lui-même.

### Ce qui manque vraiment : un écran loueur

C'est la seule raison pour laquelle l'export n'est pas dans cette PR.

Un livre des recettes est le livre du **vendeur** : toutes les pièces, pas celles
d'un client. Or l'application web n'a **aucun écran loueur**. `estLoueur()`
n'existe que dans `firestore.rules` ; le client ne sait même pas si le compte
connecté est celui du loueur, et aucune vue ne liste autre chose que les
réservations du compte courant (`VB.Remote.watchReservations` filtre sur
`uid ==`).

L'export suppose donc d'abord de construire :

- la reconnaissance du compte loueur côté client — lecture de `config/admins`,
  déjà publique (`allow read: if true`) ;
- une requête `invoices` et une requête `reservations` **sans** le filtre `uid`,
  que les règles autorisent déjà pour ce compte ;
- une route et un écran « Livre des recettes », avec un sélecteur de période ;
- la génération du fichier et son téléchargement ;
- le pendant iOS, puisque les deux bases doivent rester alignées.

C'est une fonctionnalité à part entière, pas une pièce rapportée à celle-ci. La
mêler à la bascule de la facturation aurait rendu les deux plus difficiles à
relire.

### La réserve juridique, qui n'est pas tranchée ici

L'obligation d'utiliser un logiciel ou système de caisse certifié
(article 286, I-3° bis du CGI ; amende prévue à l'article 1770 duodecies) vise
l'**enregistrement des règlements de clients particuliers**.

Ce que j'ai pu vérifier : la doctrine de référence est
`BOI-TVA-DECLA-30-10-30`, et plusieurs sources secondaires indiquent que les
assujettis bénéficiant de la franchise en base (article 293 B) sont **dispensés**
de cette obligation. **Je n'ai pas pu lire le BOFiP lui-même** — l'hôte
`bofip.impots.gouv.fr` n'est pas joignable depuis l'environnement où ce code a
été écrit. Je n'affirme donc pas la dispense : c'est une question pour le
comptable de Mar'O Velo, et elle porte sur l'application telle qu'elle est
aujourd'hui, pas seulement sur l'export.

Ce qui relève de la conception, et qui est tenu ici :

- aucun montant d'encaissement n'est enregistré comme vrai ; seule une
  **référence** vers le prestataire l'est ;
- les montants des pièces sont **recalculés** depuis la grille tarifaire, ils ne
  viennent pas d'un règlement constaté ;
- rien n'est transmis à l'administration, et rien ne doit l'être : l'e-reporting
  des ventes aux particuliers, prévu au **1er septembre 2027** pour les TPE et
  micro-entreprises, passe par une plateforme agréée — ici **Pennylane**, qui
  est immatriculée pour cela. Ce dépôt exporte vers elle ; il ne transmet pas.

Si l'export devait un jour enregistrer les règlements plutôt que les référencer,
ce serait un autre logiciel, avec d'autres obligations. **Ne pas franchir cette
ligne sans réponse écrite du comptable.**

---

## Les trois copies de la grille tarifaire

La grille existe maintenant **trois fois** : `web/js/data.js` (`VB.BIKE`),
`Velobriere/Data/BikeCatalog.swift`, et `functions/tarifs.js`. Toute évolution
de tarif doit être répercutée aux trois endroits.

Ce n'est pas un oubli. Les deux copies clientes servent à **afficher** le
décompte avant paiement — obligatoire avant encaissement dès 25 € TTC (arrêté
n° 83-50/A du 3 octobre 1983), donc elle doit s'afficher sans aller-retour
réseau. La copie serveur sert à **facturer**, et elle seule fait foi. Un écran
qui se tromperait afficherait un mauvais montant ; il ne pourrait pas émettre
une mauvaise facture.
