# Affiche tarifs (A4)

`index.html` lit les prix, les options et le contact dans `web/js/data.js`, et
les **calcule** avec `web/js/domain.js` : aucun prix n'est recopié dans l'affiche,
aucun libellé d'option non plus.

Les deux fichiers sont nécessaires, parce qu'un prix ne se lit pas toujours dans
un champ. La **Durée libre** n'a pas de `price` : elle a un barème, un montant
par durée, et `VB.prixFormule` est le seul point de lecture autorisé (voir
l'en-tête de `web/js/domain.js`). L'affiche est passée à côté une fois — elle
prenait `o.price`, qui vaut `undefined` pour cette formule-là, et le bloc des
tarifs ne se dessinait plus du tout.

**Mais le papier, lui, ne se met pas à jour.** Le PDF est un instantané. Changer
un tarif sur le site ne touche ni `affiche-tarifs.pdf` ni l'exemplaire punaisé au
comptoir : il faut **régénérer le PDF et le réimprimer**. On l'a écrit au loueur à
l'envers une fois — « l'affiche se met à jour toute seule » — et c'est faux dès
qu'elle est imprimée.

## Où vit le PDF

La source est ici ; **le PDF produit vit dans `web/assets/affiche-tarifs.pdf`**,
et nulle part ailleurs.

Il y est parce que le loueur l'ouvre depuis son espace, et que
`.github/workflows/deploy-web.yml` ne publie que `web/`. Un PDF rangé dans
`brand/` ne serait pas servi : le bouton de l'espace loueur donnerait un 404.
Il n'en existe donc qu'un seul exemplaire — en garder une copie ici
rouvrirait la vieille plaie du dépôt, deux fichiers qui divergent en silence.

Le déploiement vérifie sa présence : s'il manque, la mise en ligne échoue au
lieu de livrer un bouton mort.

## Régénérer

Depuis `brand/affiche/`, et **pas d'ailleurs** (voir plus bas) :

```bash
chromium --headless --no-sandbox --allow-file-access-from-files \
  --no-pdf-header-footer --virtual-time-budget=5000 \
  --print-to-pdf=../../web/assets/affiche-tarifs.pdf "file://$PWD/index.html"
```

Sur un Mac sans `chromium`, Google Chrome fait le même travail :

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless \
  --disable-gpu --no-sandbox --allow-file-access-from-files \
  --no-pdf-header-footer --virtual-time-budget=5000 \
  --print-to-pdf=../../web/assets/affiche-tarifs.pdf "file://$PWD/index.html"
```

Le PDF étant sous `web/`, le régénérer déclenche un déploiement : l'affiche que
le loueur ouvre depuis son espace est toujours la dernière produite.

## Deux bandeaux rouges, et pourquoi ils existent

L'affiche refuse de se dessiner plutôt que de sortir fausse. Si l'un de ces
bandeaux apparaît dans le PDF, **ne l'imprime pas** — corrige, puis régénère.

| Bandeau | Ce qui s'est passé |
|---|---|
| `TARIFS NON CHARGÉS` | `data.js` ou `domain.js` n'a pas été lu — tu génères depuis le mauvais dossier. |
| `TARIF ILLISIBLE` | Une formule à prix fixe n'annonce pas de nombre exploitable. |
| `BARÈME VIDE` | Une formule à paliers n'a aucune durée tarifée. |
| `MISE EN PAGE DÉBORDÉE` | Le pied de page passe sous le bord du papier. Voir ci-dessous. |

Le dernier est le plus sournois, et c'est le plus récent. `.bas` est en
`overflow: hidden` : **ce qui ne tient pas dans sa hauteur est coupé sans un
mot**. En ouvrant la Durée libre, la bande des cinq paliers a poussé le
téléphone et le QR code de 23 mm sous le bord de la feuille — le PDF sortait
« réussi », simplement sans le moyen de réserver. Une affiche qui lit bien la
source mais dont la mise en page ne prévoit pas la ligne de plus est fausse
elle aussi, d'une autre manière.

Ce qui prend de la hauteur, c'est une **formule de plus** — une carte, une
bande — ou un bloc qui gagne une ligne. Un palier de plus, non : les pastilles
se partagent la largeur et se resserrent. Vérifié jusqu'à huit paliers, où le
texte tient encore dans sa pastille ; au-delà, le garde-fou ne dira rien, c'est
l'œil qui tranche.

La mesure porte sur le bas du pied de page, **pas** sur `scrollHeight` : le
filigrane est un calque absolu de 154 mm, il gonfle `scrollHeight` à lui seul et
l'alerte se déclencherait sur une affiche parfaitement en place. Le seuil est de
5 mm de marge basse, pas zéro — un pied de page collé au bord n'est pas
imprimable, et « tout juste dans la page » est l'état d'où l'on repart en
débordant au changement de grille suivant.

## Le chemin vers data.js est fragile, et sa panne est silencieuse

`index.html` atteint les tarifs par `../../web/js/data.js` et
`../../web/js/domain.js`. Lancé depuis un autre
dossier — une copie dans `/tmp`, un fichier ouvert seul — le script ne trouve rien,
et l'affiche sortait alors **réussie en apparence** : l'illustration et le slogan
en haut, et plus un seul prix en dessous. Aucune erreur, aucun trou visible. On a
failli en tirer un PDF.

Depuis, l'affiche refuse de se dessiner sans ses tarifs et affiche en rouge
« TARIFS NON CHARGÉS — ne pas imprimer ». Si tu vois ça, tu génères depuis le
mauvais dossier.

## Relire le PDF avec ses yeux, pas avec un grep

**Le texte de ce PDF ne s'extrait pas.** Les polices sont embarquées en
sous-ensembles, et chercher une chaîne dans les flux décompressés ne retrouve
même pas le mot « rayon ». Une telle recherche rend des coïncidences — `29` et
`59` se trouvent dans n'importe quelle suite d'octets — et donne l'illusion
d'avoir vérifié. Une affiche fausse est passée en production comme ça le
29/12/2026.

Le seul contrôle qui vaut est de **regarder l'image** :

```bash
sips -s format png --out /tmp/affiche.png ../../web/assets/affiche-tarifs.pdf
open /tmp/affiche.png
```

Et de relire, ligne à ligne, ce que l'affiche promet au client : les **trois
cartes** (Journée, Week-end, Semaine), les **cinq paliers** de la Durée libre, la
demi-journée en « à la demande », le tarif et le **rayon** de livraison, les
options, le téléphone et l'adresse.

Sur une machine sans `sips` — un conteneur Linux, une session d'agent :

```bash
pdftoppm -png -r 110 -singlefile ../../web/assets/affiche-tarifs.pdf /tmp/affiche
```

## Régénérer depuis un dépôt à jour

Le PDF fige les valeurs de `web/js/data.js` **au moment du tirage**. Générer
depuis une branche en retard produit une affiche d'apparence impeccable qui
annonce les anciens chiffres.

C'est arrivé le 29/12/2026 : le PDF a été produit sur une branche partie avant
la correction du rayon de livraison, et l'affiche mise en ligne annonçait
« dans un rayon de 15 km » quand le site disait déjà 10 km.

```bash
git fetch origin main && git status   # être à jour avant de générer
```

## Couleurs

L'affiche n'emploie que la palette **« marque imprimée »** de
[`../charte-graphique.html`](../charte-graphique.html) : Blanc Brume en fond,
Sable Brière pour les encadrés de prix, Vert Rivière pour le texte.

La version au bloc vert foncé et aux cartes ambre a été refusée par le loueur le
27/12/2026 — « trop tranché ». Ce qui tranchait était le décor, pas le texte : la
couture entre le crème du haut et le bloc sombre du bas opposait 11,8:1 sans
porter un seul mot. Elle a été supprimée plutôt qu'adoucie. Le contraste ne
subsiste que là où il fait lire un prix de loin (6,9:1 sur les cartes, contre
6,85:1 avant : la lisibilité n'a pas bougé).

Si tu retouches les couleurs, garde ce partage : **peu de contraste entre les
blocs, beaucoup sous les chiffres.** C'est une affiche de comptoir, lue debout et
à deux mètres.

## La place d'une formule vient de sa forme, pas de son nom

Deux mises en page, et le tri se fait sur la donnée (`dureeLibre`), jamais sur
une liste d'identifiants écrite dans l'affiche :

- **un prix, une carte.** Créneau, gros chiffre, lu à deux mètres.
- **un barème, une bande.** La Durée libre a cinq montants, un par durée : elle
  ne tient pas dans une carte, qui est faite pour un seul chiffre.

Le nombre de colonnes suit le nombre de cartes, il n'est plus figé à trois. Une
sixième formule trouvera donc sa place toute seule, du bon côté — mais **relis
quand même le PDF** : elle prendra de la hauteur, et c'est le bandeau de
débordement qui te le dira.

Pour faire de la place aux cinq paliers, l'illustration est passée de 146 à
130 mm de large et le QR de 29 à 26 mm. Le QR garde sa zone de silence : 3,4 mm
autour d'un module de 0,77 mm, soit 4,4 modules, au-dessus des 4 exigés. Les
chiffres des cartes n'ont perdu que 2 points (36 → 34) : c'est eux qu'on lit
debout, ils ne paient pas la place des autres.

## Le porte-vélo n'est pas sur l'affiche

Retiré à la demande du loueur (27/12/2026). Il reste loué et reste dans
`VB.ACCESSOIRES` : c'est la ligne de l'affiche qu'il ne voulait plus, pas
l'option. Ne pas la remettre « parce qu'elle manque ».

C'est la **seule** exception, et elle est nommée dans le code. Tout le reste du
catalogue se déroule tel quel, libellés compris. Ils étaient recopiés, et
l'affiche a promis « Panier avant ou arrière » après que le panier arrière eut
quitté le catalogue, le 31/12/2026. Un libellé recopié est un prix recopié : il
vieillit pareil, et sans rien dire.

## Le QR code

Il mène à `http://marovelo.fr`, sans `s`, tant que le certificat HTTPS du domaine
n'est pas en place. Il restera bon après : GitHub Pages redirige.
