# Brancher Mar'O Velo sur Firebase

Aujourd'hui, l'application **n'a aucun serveur** : les réservations vivent dans
un fichier local sur iOS et dans le `localStorage` du navigateur sur le web.
Conséquence : deux appareils ne voient pas les réservations l'un de l'autre, et
**aucune vérification côté client ne peut empêcher une double réservation**.

Ce document décrit la bascule. Elle se fait en trois temps, et seul le premier
est terminé.

---

## Où on en est

| Étape | État |
|---|---|
| 1. Fondation : modèle de données, règles de sécurité, couche Firestore web | **Faite** |
| 2. Comptes : `VB.Accounts` bascule sur Firebase Auth | **Faite** |
| 3. Bascule des écritures de réservation, web et iOS | **Faite** (Swift non compilé) |
| 4. Émission des factures par le serveur | **Écrite, pas déployée** — exige le plan Blaze |
| 5. Vue loueur : planning complet, web et iOS | **Faite** (Swift non compilé) |

Tant que `web/js/firebase-config.js` n'est pas renseigné, le site fonctionne
exactement comme avant : `VB.Remote.init()` ne télécharge rien, `VB.Accounts`
reste en simulation locale. **Rien n'est cassé, rien n'est encore actif.**

Dès que la configuration est en place, les comptes deviennent réels sans qu'une
ligne d'écran change.

---

## Le modèle de données

```
reservations/{id}         { uid, variantId, startDay, endDay, quantity,
                            status, payload, invoiceNumber?, creditNoteNumber? }
availability/{variantId}  { units: 2, days: { "2026-08-14": 1, … } }
invoices/{reservationId}-acompte  la facture d'acompte ; `{reservationId}-AV` l'avoir
paiements/{reservationId}-acompte l'encaissement de l'acompte — serveur seul
counters/{FA-2026}        { prefix, year, dernier } — la numérotation
mail/{id}                 la file d'envoi des mails — serveur seul
config/public             paramètres lisibles par tous
config/admins             { uids: ["…"] } — les comptes du loueur
```

`invoices` et `counters` sont **fermés au client** par les règles : seules les
Cloud Functions y écrivent, et `counters` n'est même pas lisible. Voir l'étape 4.

`payload` porte la réservation complète en JSON (client, tarif, facture). Les
champs sortis à côté sont exactement ceux dont les règles de sécurité et le
calcul de disponibilité ont besoin.

### Pourquoi un compteur par jour

C'est le cœur du dispositif. Le SDK client de Firestore **ne sait pas exécuter
de requête dans une transaction** — seulement lire des documents précis. On ne
peut donc pas, de façon sûre, « chercher les réservations qui chevauchent »
avant d'écrire.

D'où un seul document par taille, contenant le nombre de vélos pris chaque
jour. Réserver, c'est : lire ce document, vérifier chaque jour de la période,
incrémenter, écrire — le tout dans une transaction. Si quelqu'un réserve
entre-temps, Firestore rejoue la transaction avec les valeurs à jour. Deux
réservations simultanées ne peuvent pas passer toutes les deux.

C'est l'équivalent de la contrainte d'exclusion qu'on aurait eue gratuitement
en SQL. C'est aussi la seule raison sérieuse de brancher un serveur.

---

## Étape 1 — la console (30 min)

1. **Créer le projet** sur console.firebase.google.com. Un projet distinct de
   Scornade : les données d'une activité commerciale ne se mélangent pas avec
   celles d'une app perso.
2. **Authentication → Sign-in method** : activer *Adresse e-mail / Mot de passe*
   **et *Google*** (le site propose les deux). Google ne demande qu'un nom
   public et une adresse d'assistance.

   *Apple* n'est pas activé : sur le web, il réclame un Services ID dédié, la
   clé `.p8`, le Key ID et un domaine vérifié chez Apple. À faire le jour où
   l'app iOS proposera une connexion tierce — la règle 4.8 de l'App Store
   impose alors Sign in with Apple à côté de Google.
3. **Authentication → Settings → Domaines autorisés** : ajouter
   `jmprojectlab.github.io`, sinon la connexion sera refusée depuis le site.
4. **Firestore Database** : créer la base en mode production, région
   `europe-west` (les données sont françaises, autant qu'elles restent en
   Europe — c'est aussi ce que demande le RGPD par défaut).
5. **Déployer les règles** : copier `firestore.rules` dans l'onglet Règles, ou
   `firebase deploy --only firestore:rules`. **À faire avant la première
   écriture**, pas après.
6. **Créer les documents de départ**, à la main dans la console :
   - `availability/sm` → `{ units: 2, days: {} }`
   - `availability/lxl` → `{ units: 2, days: {} }`
   - `config/admins` → `{ emails: ["adresse.du.loueur@example.com"] }`
     — en **minuscules**, et l'adresse doit être **vérifiée** côté Firebase
     (voir l'étape 5).
7. **Application web** : Paramètres du projet → Vos applications → Web,
   enregistrer l'app, copier la configuration dans `web/js/firebase-config.js`
   à la place des `REMPLACER`.

Ces clés ne sont pas des secrets : elles partent dans le navigateur de chaque
visiteur. Ce qui protège les données, ce sont les règles.

---

## Étape 2 — les comptes (faite)

`VB.Accounts` a désormais deux modes derrière la même API : Firebase Auth si la
configuration est présente, simulation locale sinon. Aucun écran n'a changé.

Ce que la bascule corrige, une fois la configuration en place :

- l'identité est **vérifiée côté serveur** — le `localStorage` ne suffit plus à
  se faire passer pour quelqu'un ;
- la session **suit d'un appareil à l'autre** ;
- le mot de passe n'est plus stocké ni haché ici : Firebase s'en charge, avec
  une vraie fonction de dérivation ;
- changer de mot de passe exige une authentification récente.

Le profil (nom, téléphone) vit dans `users/{uid}`, Auth ne conservant que
l'e-mail. Les getters `current()` et `currentId()` restent synchrones : le
compte est tenu en cache et rafraîchi par `onAuthStateChanged`, qui déclenche
un réaffichage — la session Firebase se restaure de façon asynchrone, donc
personne n'est encore connecté au premier rendu.

Une chose à ne pas oublier côté console : activer **Authentication → Sign-in
method → Adresse e-mail / Mot de passe**, sinon toute inscription échouera.

---

## Étape 3 — les écritures et iOS (faite)

**Web.** Création et annulation passent par les transactions de `VB.Remote` dès
qu'un compte est connecté. Les réservations affichées viennent de Firestore, en
écoute temps réel : le client et le loueur voient enfin la même chose, depuis
n'importe quel appareil. Sans compte connecté, tout retombe sur le mode local.

**iOS.** `ReservationStore` gagne les mêmes transactions, encadrées par
`#if canImport(FirebaseFirestore)`. **Sans le paquet Firebase, ce code n'existe
pas et le projet compile exactement comme avant** — rien n'est cassé tant que
tu n'as pas fait la manipulation ci-dessous.

Pour activer le mode partagé sur iOS :

1. Xcode → *File → Add Package Dependencies* →
   `https://github.com/firebase/firebase-ios-sdk`, produits **FirebaseAuth** et
   **FirebaseFirestore**.
2. Déposer `GoogleService-Info.plist` dans la cible. Il est couvert par le
   `.gitignore` du dépôt : il ne part pas sur GitHub. **Vérifie quand même
   `git status` avant de committer** — sur Scornade, l'intégration Git de
   Xcode l'avait mis en zone d'attente malgré l'exclusion.
3. L'écran de connexion existe (`AccountView`, accessible depuis l'onglet
   Réservations). Le compte y est **facultatif** : réserver, consulter et
   annuler fonctionnent sans, en local. Se connecter ne fait qu'une chose, mais
   elle est décisive — les réservations deviennent partagées avec le loueur.

### Ce qui manque encore côté iOS

L'app **écrit** dans Firestore une fois connectée. Elle en **lit** désormais,
mais seulement pour le loueur : `LoueurStore` écoute tout le magasin (voir
l'étape 5). Le **client**, lui, ne lit toujours pas — il n'y a pas d'écoute de
ses propres réservations comme côté web (`VB.Remote.watchReservations`).

Conséquence, inchangée pour le client : s'il se connecte depuis un nouvel
iPhone, il ne retrouve pas ses réservations passées.

C'est le dernier maillon. À faire après avoir vérifié le modèle de données en
conditions réelles sur le web — inutile de porter une deuxième fois une forme
de document qui bougerait encore.

`ReservationStore.validate(_:)` et `VB.validateDraft()` restent utiles après la
bascule : ils donnent un message immédiat sans aller-retour réseau. Ils cessent
simplement d'être la seule protection.

---

## Étape 4 — les factures (écrite, pas déployée)

### Le défaut corrigé

La numérotation des factures vivait dans le `localStorage` du navigateur du
client, et dans les `UserDefaults` de chaque iPhone. Chaque appareil ouvrait donc
sa propre série à partir de `FA-2026-0001` ; le bouton « Réinitialiser » de la
démonstration effaçait le compteur **puis renumérotait** les réservations ; et un
démarrage avec une liste de factures vide réémettait rétroactivement.

Autrement dit, c'était le navigateur du client qui frappait le numéro de facture
du vendeur. Une facture est une pièce que le vendeur émet.

### Ce qui remplace

Deux Cloud Functions, dans `functions/` :

| Fonction | Appel | Rôle |
|---|---|---|
| `emettreFacture` | `{ reservationId, paymentMethod }` | numérote `FA-AAAA-NNNN` dans une transaction Firestore, recalcule les lignes |
| `emettreAvoir` | `{ reservationId }` | numérote `AV-AAAA-NNNN`, déduit le montant de la facture émise et de l'horloge du serveur |

Le client ne numérote plus : il demande. Il n'envoie **aucun montant** — les prix
viennent de `functions/tarifs.js`, pas de ce que le navigateur prétend.

Les règles Firestore ferment `invoices` en écriture et `counters` dans les deux
sens, pour tout le monde. L'Admin SDK, lui, n'est pas soumis aux règles : c'est
exactement ce qui permet de les fermer à clé.

### Ce qu'il reste à faire, et qui n'est pas de l'outil

Le déploiement exige le plan **Blaze**, donc une carte bancaire : il appartient à
Jimmy. La marche à suivre complète est dans **[`functions/README.md`](functions/README.md)**.
En résumé :

```bash
cd functions && npm install && npm test
firebase deploy --only firestore:rules
firebase deploy --only functions
```

Dans cet ordre : les règles d'abord.

### Tant que ce n'est pas déployé

Rien n'est cassé. Les deux applications retombent sur une numérotation locale
dont le numéro est **préfixé `DEMO-`**, et les deux écrans de facture affichent
un avertissement : ce numéro a été fabriqué par l'appareil, il n'a aucune valeur
comptable. Le préfixe n'est pas cosmétique — il rend impossible de prendre un
numéro local pour un numéro réel.

### Côté iOS

L'app a besoin d'un produit de plus : **FirebaseFunctions**, à ajouter à côté de
*FirebaseAuth* et *FirebaseFirestore* (Xcode → *Add Package Dependencies* →
`https://github.com/firebase/firebase-ios-sdk`). Sans lui, le code d'émission
serveur n'existe pas — il est encadré par
`#if canImport(FirebaseFunctions) && canImport(FirebaseFirestore)` — et l'app
compile exactement comme avant, en numérotation `DEMO-`.

---

## Étape 5 — la vue loueur (faite)

Jusqu'ici, `estLoueur()` ne vivait que dans `firestore.rules`. Le magasin était
partagé, mais **aucune des deux applications ne savait afficher le planning
complet** : le web filtrait sur `uid ==`, et iOS ne lisait rien. Le loueur
devait ouvrir la console Firebase pour voir ses propres réservations.

Les deux applications ont maintenant un écran « Loueur » : les chiffres du
jour (départs, retours, vélos dehors, disponibilités par taille), la liste à
préparer le matin avec les téléphones, et le planning filtrable.

### Ce qu'il faut dans la console pour qu'il apparaisse

Le document `config/admins` de l'étape 1, point 6 : **une liste finie
d'adresses e-mail**.

```
config/admins → { emails: ["adresse.du.loueur@example.com",
                           "adresse.de.son.conjoint@example.com"] }
```

**Au moins deux personnes.** Une liste à un seul compte fait dépendre tout
l'accès d'une seule boîte mail : mot de passe perdu, adresse fermée, téléphone
cassé le jour d'un départ, et plus personne ne voit le planning. Deux comptes
coûtent une ligne de plus et suppriment ce point unique de défaillance.

Trois exigences, et les trois comptent :

1. **En minuscules.** La comparaison abaisse l'adresse du compte connecté, pas
   les entrées de la liste — les règles Firestore n'ont pas de boucle. Une
   entrée avec une majuscule ne correspondra jamais. Le défaut se produit à
   l'identique côté client et côté règles, donc il se voit tout de suite : pas
   de menu, pas de données.

2. **L'adresse doit être vérifiée.** C'est le point à ne pas rater.

3. **Ce sont des adresses personnelles, et la liste est publique.** `config` est
   en `allow read: if true` : n'importe quel visiteur peut lire qui y figure.
   Ça ne donne aucun accès — il faut *être* ce compte — mais c'est une adresse
   exposée. Si cela gêne, utiliser des adresses dédiées à l'activité plutôt que
   des adresses privées.

### ⚠️ Pourquoi l'adresse doit être vérifiée

Firebase Auth laisse créer un compte avec **n'importe quelle adresse sans la
prouver** : avec *E-mail / mot de passe*, `email_verified` reste faux tant que
le lien de confirmation n'a pas été ouvert.

Une liste comparée sur la seule adresse serait donc une porte ouverte : il
suffirait de s'inscrire avec l'adresse du loueur pour devenir le loueur. Les
règles exigent `email_verified == true`, et les deux applications font la même
vérification avant d'afficher quoi que ce soit.

**Conséquence pratique, à connaître avant d'essayer :** l'application n'envoie
pas encore d'e-mail de vérification. Deux façons d'avoir une adresse vérifiée :

- **Se connecter avec Google** — l'adresse arrive déjà vérifiée. C'est le plus
  simple, et c'est ce que je recommande pour le compte du loueur.
- Ou garder l'identifiant dans `uids` (voir ci-dessous), qui n'exige pas de
  vérification.

### `uids` reste accepté

```
config/admins → { uids: ["<uid du compte>"], emails: ["…"] }
```

Les deux listes cohabitent ; être dans l'une suffit. L'uid se lit dans
*Authentication → Users*. Il est conservé pour ne pas enfermer dehors une
configuration déjà en place, et comme porte de secours si la vérification
d'adresse pose problème. **Les adresses e-mail sont la façon normale de
faire** : elles se relisent, un uid non.

Tant que le compte connecté n'est dans aucune des deux listes, l'entrée de menu
et l'onglet n'existent pas.

### Ce qui protège, et ce qui ne protège pas

L'entrée de menu masquée **ne protège rien** : cacher un bouton n'empêche
personne d'appeler l'API. Ce qui protège, ce sont les règles — elles refusent
les requêtes non filtrées sur `reservations` et `invoices` à tout compte absent
de `config/admins`. Un navigateur qui forcerait le drapeau verrait un menu de
plus et des requêtes refusées.

`config/admins` est lisible par tous (`allow read: if true`) : c'est voulu, et
sans conséquence. Savoir quel identifiant est celui du loueur ne donne aucun
accès ; seul le fait d'**être** ce compte en donne.

### Asymétrie connue entre les deux applications

Côté web, le loueur qui ouvre une réservation retrouve le bouton d'annulation,
que les règles l'autorisent à utiliser. Côté iOS, la fiche est en **lecture
seule** : annuler pour le compte d'un client demande de câbler le chemin
distant sur une réservation absente du magasin local. À refermer.

---

### Une question qui n'est pas tranchée

**Qui est l'émetteur légal des factures ?** L'application, ou l'outil du
comptable ? Ce dossier construit le mécanisme ; il ne répond pas à la question,
qui dépend d'une réponse attendue du comptable de Mar'O Velo. Tant qu'elle n'est
pas tranchée, ne pas déployer serait une décision parfaitement défendable : le
code attend sans rien casser.

### L'ordre des opérations, et pourquoi il compte

À l'annulation, le serveur est appelé **avant** la mise à jour locale. L'inverse
laisserait une réservation annulée sur l'appareil mais toujours active côté
serveur : un vélo bloqué pour rien, invisible depuis l'app.

À la réservation, c'est le contraire : le serveur écrit d'abord, et la
réservation n'entre dans la liste locale qu'ensuite, sans repasser par la
validation — la décision du serveur fait autorité, et la copie locale est
partielle.

---

## La limite assumée

Les règles autorisent un client authentifié à écrire sa réservation et à mettre
à jour les compteurs. Quelqu'un qui parlerait directement à l'API pourrait donc
fausser un compteur : les règles vérifient la forme des données, pas toute la
cohérence métier.

Fermer complètement cela demande des Cloud Functions, donc le plan **Blaze**
(facturation à l'usage). Ce n'est pas justifié pour un loueur familial avec
quatre vélos ; ça le deviendra le jour d'un client payant. La décision est
consignée dans le second cerveau, avec sa condition de réouverture.
