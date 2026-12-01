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
| `emettreFacture` | `{ reservationId, paymentMethod }` | numéro `FA-AAAA-NNNN` alloué dans une transaction Firestore, lignes recalculées depuis la grille du serveur |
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
   réservation (`{reservationId}`, `{reservationId}-AV`). Un double clic ou un
   réseau qui repart renvoie la facture déjà émise, sans consommer de numéro.

Pas de TVA : Mar'O Velo est en franchise en base (article 293 B du CGI). Aucun
taux, aucune ligne de TVA, aucun total hors taxes nulle part.

## Le modèle de données ajouté

```
invoices/{reservationId}        la facture de location
invoices/{reservationId}-AV     l'avoir d'annulation
counters/FA-2026                { prefix: "FA", year: 2026, dernier: 12 }
counters/AV-2026                { prefix: "AV", year: 2026, dernier: 3 }
```

`counters` est **fermé en lecture comme en écriture** à tout client, loueur
compris. L'Admin SDK, qui n'est pas soumis aux règles, est seul à y toucher.

---

## Déploiement, étape par étape

### 1. Activer le plan Blaze

Console Firebase → *Paramètres du projet* → *Utilisation et facturation* →
*Modifier le forfait* → **Blaze**.

Une carte bancaire est demandée. À l'échelle de Mar'O Velo — quelques dizaines
de factures par saison — la consommation reste dans le quota gratuit mensuel
(2 millions d'invocations). Poser tout de même un **budget d'alerte** à quelques
euros : *Facturation Google Cloud → Budgets et alertes*.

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
npm test         # 24 tests : numérotation, lignes, paliers d'annulation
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

Dans cet ordre. Les règles ferment `invoices` et `counters` : les déployer en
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
