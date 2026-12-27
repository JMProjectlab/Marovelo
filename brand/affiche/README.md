# Affiche tarifs (A4)

`index.html` lit les prix, les options et le contact dans `web/js/data.js`.
Après un changement de tarif, il faut **régénérer le PDF et le réimprimer** :

```bash
chromium --headless --no-sandbox --allow-file-access-from-files \
  --no-pdf-header-footer --virtual-time-budget=5000 \
  --print-to-pdf=affiche-tarifs.pdf "file://$PWD/index.html"
```

Le QR code mène à `http://marovelo.fr`, sans `s`, tant que le certificat HTTPS
du domaine n'est pas en place. Il restera bon après : GitHub Pages redirige.
