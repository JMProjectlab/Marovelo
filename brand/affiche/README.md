# Affiche tarifs (A4)

`index.html` lit les prix, les options et le contact dans `web/js/data.js` :
aucun prix n'est recopié dans l'affiche.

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

## Le chemin vers data.js est fragile, et sa panne est silencieuse

`index.html` atteint les tarifs par `../../web/js/data.js`. Lancé depuis un autre
dossier — une copie dans `/tmp`, un fichier ouvert seul — le script ne trouve rien,
et l'affiche sortait alors **réussie en apparence** : l'illustration et le slogan
en haut, et plus un seul prix en dessous. Aucune erreur, aucun trou visible. On a
failli en tirer un PDF.

Depuis, l'affiche refuse de se dessiner sans ses tarifs et affiche en rouge
« TARIFS NON CHARGÉS — ne pas imprimer ». Si tu vois ça, tu génères depuis le
mauvais dossier.

Vérifie quand même le PDF produit avant de l'envoyer : les trois prix doivent y
être.

```bash
python3 - << 'EOF'
import re, zlib
d = open('../../web/assets/affiche-tarifs.pdf','rb').read()
t = b''
for m in re.finditer(rb'stream\r?\n(.*?)endstream', d, re.S):
    try: t += zlib.decompress(m.group(1))
    except Exception: pass
s = t.decode('latin-1')
print('prix presents :', all(p in s for p in ('29','59','139')))
print('alerte        :', 'NON CHARG' in s)
EOF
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

## Le porte-vélo n'est pas sur l'affiche

Retiré à la demande du loueur (27/12/2026). Il reste loué et reste dans
`VB.ACCESSOIRES` : c'est la ligne de l'affiche qu'il ne voulait plus, pas
l'option. Ne pas la remettre « parce qu'elle manque ».

## Le QR code

Il mène à `http://marovelo.fr`, sans `s`, tant que le certificat HTTPS du domaine
n'est pas en place. Il restera bon après : GitHub Pages redirige.
