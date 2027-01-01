# Mar'O Velo — guide de l'agent

Location de vélos électriques pour un loueur réel, à Saint-Lyphard, en Brière.
Le site encaisse de vrais paiements et émet de vraies factures. Ce que
l'application fait est décrit dans le [README](README.md) ; ce fichier dit **où
ranger quoi** et **ce qu'il ne faut pas casser**.

> **Le nom.** L'enseigne est **Mar'O Velo**. Le projet Firebase s'appelle encore
> `kervelobriere` et le dossier iOS `Velobriere/` : ce sont des adresses, pas
> des noms de marque, et les renommer coûterait une migration des comptes et des
> réservations pour rien. Un identifiant technique n'est pas une faute de nom.

---

## Où va quoi

| Tu veux… | Ça se passe dans |
|---|---|
| Une règle métier (tarif, annulation, disponibilité, acompte) | **les deux** : `web/js/domain.js` et `Velobriere/Models/` |
| Le catalogue, les prix, les accessoires | **les trois** : `web/js/data.js`, `Velobriere/Data/BikeCatalog.swift`, `functions/tarifs.js` |
| Un écran web | `web/js/views.js`, styles dans `web/css/styles.css` |
| Un écran iOS | `Velobriere/Views/` |
| La persistance web | `web/js/store.js`, comptes dans `web/js/accounts.js` |
| Le dialogue avec Firestore | `web/js/remote.js` |
| La 3D du vélo | `web/js/scene3d.js`, modèles dans `web/assets/*.glb` |
| Ce que le serveur émet (factures, mails, numéros) | `functions/` |
| L'encaissement, le prestataire de paiement | `functions/paiement.js`, et lui seul |
| Combien de temps on garde une donnée | **les trois** : `functions/purge.js`, `web/js/data.js`, `Velobriere/Data/LegalContent.swift` |
| Qui a le droit d'écrire quoi | `firestore.rules` |

---

## Les sept choses à ne pas casser

### 1. Le serveur ne reprend jamais un montant du client

Une facture est une pièce que le **vendeur** émet. `functions/facturation.js`
recalcule chaque ligne depuis `functions/tarifs.js`, et n'accepte du navigateur
que ce que les règles Firestore figent déjà : la variante, les dates, la
quantité, les ressources. Si le serveur reprenait le `pricePerUnit` qu'on lui
tend, n'importe qui se ferait établir une facture de 0 €.

Une facture n'est émise que si l'encaissement enregistré par le serveur dans
`paiements/` couvre le montant dû. Le client choisit totalité ou acompte ; il ne
dit jamais combien il a payé.

Un réglage de paiement incomplet **refuse** le paiement. Il ne retombe jamais
sur la simulation.

Même chose pour un identifiant d'accessoire : un article inconnu du serveur ne
devient pas une ligne.

### 2. La grille tarifaire existe en trois exemplaires

`web/js/data.js`, `Velobriere/Data/BikeCatalog.swift`, `functions/tarifs.js`.
**Toute évolution de tarif ou de catalogue se répercute aux trois.**

Ce n'est pas théorique : le 13/12/2026, le parc est passé au Nakamura Crossover E
dans le catalogue web seulement. Pendant deux semaines, chaque facture émise
s'intitulait « Location E-ACTV 100 LF C2 » — le vélo précédent. L'en-tête de
`tarifs.js` le prévient, et ça n'a pas suffi. Le troisième exemplaire, celui de
l'app iOS, a tenu deux semaines de plus : il n'est repassé au Crossover E que le
28/12/2026. Une copie qu'aucun test ne couvre et qu'aucun compilateur ne touche
est celle qu'on oublie.

### 3. Une réservation se décrémente d'un bloc, ou pas du tout

`availability/{id}` tient un compteur par **ressource rare** : les vélos, et
chaque accessoire dont le parc n'a pas de quoi servir tout le monde. Les paniers
et les casques n'en ont pas — il y en a toujours assez, on ne compte pas ce qui
ne manque jamais.

`commitReservation` relit **tous** les compteurs dans une seule transaction,
vérifie chaque jour, puis écrit. Si le vélo passe mais que le siège manque,
**rien n'est écrit** : une réservation à moitié faite est pire qu'un refus.
C'est cette relecture dans la transaction qui rend la double réservation
impossible — Firestore rejoue tout si quelqu'un a réservé entre-temps.

`cancelReservation` rend **tout** de la même façon. Une annulation qui ne
rendrait que les vélos laisserait un siège immobilisé pour toujours.

Un accessoire rare est une ressource du parc **exactement comme un vélo** :
`unitsFor` et `reservedQuantity` ne font pas la différence, et c'est voulu.

### 4. Ce qui détermine la disponibilité est figé à la création

Les règles interdisent de changer la variante, les dates, la quantité et
`ressources` après coup. Sans cela, on rallongerait une location ou on
s'ajouterait un siège sans repasser par le compteur. Un statut ne peut qu'aller
vers « annulé ».

La contrainte joue aussi **à l'intérieur d'une réservation** : avec un seul
siège au parc, le poser sur le vélo 1 l'interdit sur le vélo 2. Le refus le dit,
et il se distingue de « déjà loué sur ces dates » — l'un se règle en changeant de
vélo, l'autre en changeant de dates.

### 5. La collection `mail` est fermée à tout client

L'extension Trigger Email expédie **chaque document créé dans `mail`**, au
destinataire et avec le contenu qu'il porte. Un client qui pourrait y écrire
ferait de l'adresse du loueur un relais ouvert : n'importe qui enverrait
n'importe quoi en son nom, le domaine finirait sur liste noire, et les vraies
confirmations dans les spams. Même raisonnement pour `paiements`, écrite par le
serveur seul : un client qui y écrirait se déclarerait payé.

### 6. Pas de TVA

Mar'O Velo est en franchise en base (article 293 B du CGI). Aucun taux, aucune
ligne de TVA, aucun total hors taxes. Les prix sont nets et définitifs, et la
mention légale accompagne chaque pièce.

### 7. La réservation ne dépend jamais de la 3D

`web/js/scene3d.js` est un agrément, pas un passage obligé. Pas de WebGL, un
`.glb` qui ne répond pas, une bibliothèque de CDN absente : `monter` renvoie
`false` et le client voit la photo qui est restée sous le canvas. **Aucun chemin
de réservation ne doit jamais attendre la 3D.**

---

## Ce que la 3D apprend, et qui se généralise

Trois pièges rencontrés le 27/12/2026, tous silencieux — aucune erreur en
console, aucune requête en échec.

- **`requestAnimationFrame` ne se déclenche pas dans un onglet caché**, et `raf`
  dit qu'une image a été *demandée*, pas qu'elle a été *rendue*. Tout changement
  d'état doit peindre son image sans attendre la boucle.
- **Un canvas transparent ne cache pas ce qu'il y a dessous.** La photo de repli
  restait visible derrière le vélo.
- **Un écouteur `resize` de fenêtre ne voit que la fenêtre.** Un bloc change
  aussi de taille quand la colonne se réorganise : il faut un `ResizeObserver`
  sur le bloc.

La leçon commune : **la 3D dans une page échoue sans rien dire.** Vérifie
activement — lis les pixels du canvas si nécessaire — au lieu d'attendre une
erreur qui ne viendra pas.

---

## Tester

```bash
cd functions && npm test     # facturation, numérotation, confirmation
npm run test:role            # vue loueur
npm run test:annulation      # paliers d'annulation
npm test                     # tout, émulateur Firestore compris
```

Les suites `test:rules`, `test:integration` et `test:purge` lancent l'**émulateur Firestore**,
qui réclame **Java 25 ou plus**. Avec un JDK plus ancien, `firebase-tools`
refuse de démarrer : ces trois suites ne tournent pas, et il faut le dire plutôt
que d'annoncer un vert qu'on n'a pas obtenu.

Le site se sert en statique, sans build :

```bash
python3 -m http.server 8777 -d web
```

---

## Déployer

`.github/workflows/deploy-web.yml` publie `web/` sur GitHub Pages à chaque
poussée sur `main`. Il vérifie d'abord que les fichiers attendus sont présents,
puis numérote `css/` et `js/` avec le SHA du commit — sans ce tampon, un
navigateur garde l'ancien code pendant le `max-age` de Pages et la mise en ligne
n'apparaît pas. Les deux bibliothèques 3D viennent de CDN en URL absolue et ne
sont pas numérotées : leur version est déjà dans leur adresse.

**Les Cloud Functions ne sont pas déployées par ce workflow.** `cd functions &&
npm run deploy`, à la main. Une interface qui réclame quelque chose que le
serveur ne sait pas encore faire est un piège : vérifie que la fonction existe
avant de mettre en ligne l'écran qui l'appelle.

**Un compteur `availability/{id}` doit exister avant la mise en ligne de ce qu'il
compte.** Sans lui, la transaction refuse toute réservation. Trois ont été créés
à la main le 27/12 pour les sièges et le porte-vélo.

---

## Écrire ici

- Français, phrases courtes, une idée par phrase.
- Un commentaire dit **pourquoi**, pas quoi : le code dit déjà ce qu'il fait.
  Les commentaires de ce dépôt expliquent des décisions et des pièges — garde ce
  registre.
- Une branche par sujet, préfixée `claude/`, une PR qui explique le raisonnement
  et pas seulement le diff.
- **Ne mélange pas un changement du chemin de paiement avec autre chose.** Une
  PR qu'on ne peut pas relire est une PR qu'on fusionne sans la lire.
- Un fichier de doc qui devient faux est pire que pas de doc. Si tu changes une
  règle décrite ici, change-la **ici aussi**, dans le même commit.

---

## Ce qui reste ouvert

- **L'app iOS est en retard** sur le web : elle ne connaît ni les accessoires,
  ni la 3D, ni la facturation serveur. Elle n'est pas publiée. La demi-journée,
  elle, n'y est plus réservable : comme sur le site, elle s'affiche « sur
  demande » et renvoie au téléphone.
- **Le modèle 3D n'est pas le vrai vélo.** Aucun modèle du Crossover E n'existe :
  celui du site est assemblé à partir de deux vélos du commerce, repeint, et
  débarrassé de sa barre supérieure et de ses garde-boue par découpe dans les
  maillages. Un scan photogrammétrique du parc le remplacera.
- **Les casques enfants ne sont pas au parc.** Choisir un siège enfant affiche
  l'avertissement : le casque est obligatoire pour tout enfant de moins de douze
  ans, passager compris.
- **Les mentions légales portent des « [À COMPLÉTER »** — SIRET, forme juridique,
  TVA. Le serveur refuse d'émettre une pièce qui en contient encore une.
