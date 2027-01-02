/* Données de référence : catalogue, indicatifs, textes légaux.
   Miroir de Velobriere/Data/*.swift et Velobriere/Models/*.swift. */

window.VB = window.VB || {};

VB.BIKE = {
  id: 'crossover-e',
  brand: 'Nakamura',
  name: 'Crossover E',
  tagline: 'Vélo à assistance électrique, cadre bas',
  /* Une seule taille et une seule couleur depuis décembre 2026 : les quatre
     vélos du parc sont identiques et interchangeables.

     La structure `variants` est conservée telle quelle, pour deux raisons :
     c'est elle qui porte le compteur de disponibilité
     (`availability/{variantId}` côté Firestore), et une deuxième taille au
     parc n'aurait qu'à s'ajouter ici pour que le sélecteur et le stock par
     taille reparaissent d'eux-mêmes. Voir `VB.hasSizeChoice`. */
  variants: [
    { id: 'unique', size: 'Taille unique', color: 'Beige', image: 'assets/bike-crossover-e.jpg', units: 4 }
  ],
  highlights: [
    'Cadre bas, facile à enfourcher',
    'Assistance électrique, cinq niveaux réglables au guidon',
    'Jusqu\'à 60 km d\'autonomie, batterie intégrée au cadre',
    'Freins à disque hydrauliques, éclairage et garde-boue',
    'Taille unique : quatre vélos identiques, aucun choix à faire',
    'Antivol et support téléphone inclus avec chaque vélo',
    'Casque et panier en option, 1 € par jour'
  ],
  /* `billedDays` est le nombre de jours facturés pour les options casque et
     panier, qui sont au jour : la demi-journée et la journée comptent pour un,
     le week-end pour deux, la semaine pour sept. `schedule` est le créneau
     annoncé au client. */
  pricingOptions: [
    /* `surDemande` : la formule existe toujours, mais elle ne se réserve plus en
       ligne — le client appelle (demande du loueur, 27/12/2026). Elle reste dans
       cette liste parce que `VB.departHourFor` y retrouve l'heure de départ des
       réservations déjà prises. Voir `VB.formulesEnLigne`. */
    /* `departHour` : heure de départ, à Paris, le jour du début. Le délai
       d'annulation de 48 heures se compte à partir de cet instant. Miroir de
       `heureDepart` (functions/tarifs.js) et `departureHour` (BikeCatalog.swift). */
    /* `joursCouverts` : dates de calendrier que la formule donne le droit
       d'immobiliser, bornes comprises. Différent de `billedDays` — le week-end
       part vendredi 19 h et rend dimanche 19 h, donc il occupe trois dates en
       ne facturant que deux journées d'option. Miroir de `joursCouverts`
       (functions/tarifs.js), où il fait foi : le serveur refuse d'émettre une
       facture dont la formule ne couvre pas les dates. */
    { id: 'half-day', label: 'Demi-journée', schedule: '9h – 13h', departHour: 9, billedDays: 1, joursCouverts: 1, price: 19, surDemande: true },
    { id: 'day', label: 'Journée', schedule: '9h – 19h', departHour: 9, billedDays: 1, joursCouverts: 1, price: 29 },
    { id: 'weekend', label: 'Week-end', schedule: 'Vendredi 19h au dimanche 19h', departHour: 19, billedDays: 2, joursCouverts: 3, price: 59 },
    // La Semaine part à 9 h (décision du 12/12/2026), même si son libellé ne le dit pas.
    { id: 'week', label: 'Semaine', schedule: '7 jours consécutifs', departHour: 9, billedDays: 7, joursCouverts: 7, price: 139 },
    /* `dureeLibre` : seule formule dont la durée ne vient PAS de la grille mais
       du calendrier — le client choisit son jour de départ et son jour de
       retour. `billedDays`, `joursCouverts` et `price` n'ont donc pas de valeur
       fixe : ils se lisent par `VB.joursFactures`, `VB.joursCouvertsDe` et
       `VB.prixFormule`, qui sont les seuls points de lecture autorisés.

       `paliers` : le prix total, une entrée par durée. Il ne se multiplie pas,
       il se lit. Ce sont les montants du loueur, donnés par mail le
       01/01/2027 : ils remplacent la grille provisoire du même jour, qui les
       interpolait entre la Journée et la Semaine et tombait 8 à 15 € trop bas
       sur chaque palier. Au jour, cela fait 27,50 / 26,33 / 24,75 / 23 /
       21,50 €, contre 29 € pour une journée seule et 19,86 € pour la semaine :
       dégressif de bout en bout.

       Ils sont écrits en clair plutôt que calculés, pour que les trois
       exemplaires de la grille ne puissent pas diverger sur un arrondi : le
       serveur refuse une facture dont le montant ne tombe pas sur le sien.

       Bornes : de deux à six jours. Un jour est la Journée, sept la Semaine —
       le loueur confirme 139 € au septième jour, donc le prix de la Semaine.
       Au-delà, il annonce 15 € par jour ; ce n'est pas ouvert à la
       réservation, et la location de deux semaines reste sans tarif. */
    { id: 'libre', label: 'Durée libre', schedule: 'De 2 à 6 jours, 9h – 19h',
      departHour: 9, dureeLibre: true, joursMin: 2, joursMax: 6,
      paliers: { 2: 55, 3: 79, 4: 99, 5: 115, 6: 129 } }
  ],
  /* Options facturées par vélo et par jour de location, valables pour
     toute la réservation. L'antivol, lui, est inclus et n'apparaît donc
     pas ici.

     Le panier a quitté cette liste pour `VB.ACCESSOIRES` : il se choisit
     maintenant par emplacement, à l'avant ou à l'arrière, et il n'y a pas
     de sens à en louer un sans dire où on le met. Les réservations
     d'avant ce changement gardent leur ligne « Panier » — la grille
     serveur la connaît toujours. */
  extras: [
    { id: 'casque', label: 'Casque', pricePerDay: 1 }
  ],
  deliveryFee: 10,
  deliveryRadiusKm: 10,
  totalUnits: 4, // = somme des exemplaires de chaque variante

  /* Ce qui part avec chaque vélo sans supplément. Lu par le site et par
     l'affiche (`brand/affiche/`). */
  inclus: ['Antivol', 'Support téléphone'],

  /* La fiche technique vit ici, et plus chez Intersport : le client ne quitte
     pas le site. Contrepartie : si le parc change de vélo, elle se met à jour
     à la main. Valeurs annoncées par le constructeur (réf. YJ60W9). */
  ficheTechnique: [
    { titre: 'Assistance', lignes: [
      ['Moteur', 'Moyeu arrière, 42 Nm'],
      ['Niveaux d\'assistance', '5, réglables au guidon'],
      ['Vitesse assistée', 'Jusqu\'à 25 km/h'],
      ['Batterie', '375 Wh, intégrée au cadre'],
      ['Autonomie annoncée', 'Jusqu\'à 60 km'],
      ['Temps de charge', '6 h environ']
    ] },
    { titre: 'Cadre et roulage', lignes: [
      ['Cadre', 'Aluminium, cadre bas'],
      ['Taille', 'Unique'],
      ['Roues', '27,5 pouces'],
      ['Fourche', 'Suspendue, 65 mm'],
      ['Vitesses', '6'],
      ['Freins', 'À disque, hydrauliques']
    ] },
    { titre: 'Équipement', lignes: [
      ['Porte-bagages', 'Fixation MIK, 27 kg maximum'],
      ['Éclairage', 'LED, avant et arrière'],
      ['De série', 'Garde-boue, béquille, sonnette'],
      ['Inclus à la location', 'Antivol et support téléphone']
    ] }
  ]
};

/* Les formules que le client réserve lui-même. */
VB.formulesEnLigne = () => VB.BIKE.pricingOptions.filter(o => !o.surDemande);

/* ---------- Balades ----------
 *
 * Des liens, pas des copies : l'office de tourisme et la mairie tiennent leurs
 * tracés à jour, un résumé recopié ici ne le serait plus au bout d'une saison.
 */
VB.BALADES = [
  { nom: 'Circuit des Ker', detail: 'De Kerhinet à Bréca · boucle de 8,8 km',
    source: 'Office de tourisme La Baule-Guérande',
    url: 'https://www.labaule-guerande.com/circuit-des-ker-de-kerhinet-a-breca-itineraire.html' },
  { nom: 'Entre eaux douces et eaux salées', detail: 'De Saint-Lyphard à Mesquer · 20 km',
    source: 'Office de tourisme La Baule-Guérande',
    url: 'https://www.labaule-guerande.com/entre-eaux-douces-et-eaux-salees-itineraire.html' },
  { nom: 'Entre chaumières et marais', detail: 'D\'Herbignac à Kerhinet',
    source: 'Cirkwi',
    url: 'https://www.cirkwi.com/fr/circuit/49090-entre-chaumieres-et-marais-a-velo-d-herbignac-a-kerhinet' },
  { nom: 'Tous les circuits de Saint-Lyphard', detail: 'À vélo ou à pied, au départ de la commune',
    source: 'Mairie de Saint-Lyphard',
    url: 'https://www.mairie-saintlyphard.fr/decouvrir/decouvrir-saint-lyphard/les-randonnees-a-velo-ou-a-pieds' },
  { nom: 'Tous les circuits vélo en Brière', detail: 'Le choix complet, de la petite boucle à la journée',
    source: 'Office de tourisme La Baule-Guérande',
    url: 'https://www.labaule-guerande.com/randonnee-circuits-velo-en-briere.html' }
];

/* ---------- Accessoires ----------
 *
 * Le vélo a deux emplacements, et chacun ne reçoit qu'une chose : à
 * l'avant la potence, à l'arrière l'unique fixation MIK du
 * porte-bagages. Un siège arrière et un panier arrière ne peuvent donc
 * pas y tenir ensemble. S'y ajoute un article qui ne s'accroche pas au
 * vélo mais à la réservation : le porte-vélo de voiture.
 *
 * `units` est le nombre d'exemplaires au parc.
 *
 * `compteur` est la distinction qui tient tout le reste. À `false`, il
 * y en a toujours assez pour quatre vélos — quatre paniers avant pour
 * quatre vélos ne manqueront jamais — donc on ne compte pas. À `true`,
 * la ressource est rare : elle a son document `availability/{id}` et
 * elle est décrémentée dans la MÊME transaction que les vélos. Sans
 * cela, deux familles repartiraient avec le même siège enfant.
 *
 * Le parc n'a pas de siège enfant à l'avant : le loueur n'en propose
 * pas, et l'emplacement avant ne reçoit donc qu'un panier.
 */
VB.ACCESSOIRES = [
  { id: 'panier-avant',    emplacement: 'avant',   label: 'Panier avant',
    note: 'Pour les courses et les sacs',
    pricePerDay: 1, units: 4, compteur: false },

  /* Le panier arrière a quitté le catalogue le 31/12/2026 : le loueur n'en
     achètera pas. Il reste connu de `functions/tarifs.js`, qui doit pouvoir
     refacturer une réservation prise avant cette date, et de `scene3d.js`,
     qui sait encore le poser sur le porte-bagages. Rien ici ne le propose
     plus : l'arrière ne reçoit donc qu'un siège enfant. */

  { id: 'siege-yepp-maxi', emplacement: 'arriere', label: 'Siège enfant',
    note: 'Thule Yepp Maxi — enfant de 22 kg au plus, 3 à 6 ans',
    pricePerDay: 4, units: 1, compteur: true, casque: 'enfant-s' },

  { id: 'siege-qibbel',    emplacement: 'arriere', label: 'Siège grand enfant',
    note: 'Qibbel Junior — 6 à 10 ans',
    pricePerDay: 4, units: 1, compteur: true, casque: 'enfant-m' },

  { id: 'porte-velo',      emplacement: 'reservation', label: 'Porte-vélo de voiture',
    note: 'Un seul au parc, pour la réservation entière',
    pricePerDay: 2, units: 1, compteur: true }
];

/* Les emplacements du vélo, dans l'ordre où on les propose. */
VB.EMPLACEMENTS = [
  { id: 'avant',   label: "À l'avant",   vide: "Rien à l'avant" },
  { id: 'arriere', label: "À l'arrière", vide: "Rien à l'arrière" }
];

/* Les casques enfants ne sont pas encore au parc. Tant que ce tableau
   reste vide, choisir un siège affiche l'avertissement : le casque est
   obligatoire pour tout enfant de moins de douze ans, passager compris,
   et louer le siège sans lui met le loueur en défaut. */
VB.CASQUES_ENFANT = [];

VB.COUNTRY_CODES = [
  { code: '+33', flag: '🇫🇷', label: 'France' },
  { code: '+32', flag: '🇧🇪', label: 'Belgique' },
  { code: '+41', flag: '🇨🇭', label: 'Suisse' },
  { code: '+352', flag: '🇱🇺', label: 'Luxembourg' },
  { code: '+49', flag: '🇩🇪', label: 'Allemagne' },
  { code: '+44', flag: '🇬🇧', label: 'Royaume-Uni' },
  { code: '+31', flag: '🇳🇱', label: 'Pays-Bas' },
  { code: '+34', flag: '🇪🇸', label: 'Espagne' },
  { code: '+39', flag: '🇮🇹', label: 'Italie' },
  { code: '+351', flag: '🇵🇹', label: 'Portugal' },
  { code: '+353', flag: '🇮🇪', label: 'Irlande' },
  { code: '+1', flag: '🇺🇸', label: 'États-Unis / Canada' }
];
VB.DEFAULT_COUNTRY_CODE = '+33';

/* Le vélo cargo — ANNONCE SEULEMENT, pas réservable en ligne.
 *
 * Le loueur l'ajoute au parc et a donné ses tarifs le 01/01/2027, par un mail
 * « Rectificatif » qui remplace une première grille envoyée vingt minutes plus
 * tôt. Ce sont ceux-ci qui font foi.
 *
 * Pourquoi une annonce et pas une deuxième entrée du catalogue : `VB.BIKE` est
 * un objet unique, lu en une quarantaine d'endroits, et ses `pricingOptions`
 * valent pour toutes ses `variants`. Le cargo a sa propre grille, donc il ne
 * peut pas être une variante — et en faire un deuxième vélo réservable demande
 * son propre compteur `availability/{id}`, sa place dans la transaction de
 * `commitReservation`, un choix de vélo dans le parcours, les règles Firestore
 * qui figent la variante, et le nom du vélo sur la facture. C'est un chantier,
 * pas une ligne de données.
 *
 * D'ici là il se réserve par téléphone, comme la demi-journée depuis le
 * 27/12/2026. Le jour où il devient réservable, la grille doit entrer dans les
 * TROIS exemplaires (web/js/data.js, functions/tarifs.js,
 * Velobriere/Data/BikeCatalog.swift) : elle n'est ici que parce que le serveur
 * ne peut pas en facturer une ligne. */
VB.CARGO = {
  id: 'cargo',
  name: 'Vélo cargo',
  tagline: 'Électrique, pour transporter les enfants ou les courses',
  tarifs: [
    { label: 'Journée', schedule: '9h – 19h', price: 39 },
    { label: '2 jours', schedule: '9h – 19h', price: 75 },
    { label: '3 jours', schedule: '9h – 19h', price: 115 },
    { label: '4 jours', schedule: '9h – 19h', price: 145 },
    { label: '5 jours', schedule: '9h – 19h', price: 175 },
    { label: '6 jours', schedule: '9h – 19h', price: 200 },
    { label: 'Semaine', schedule: '7 jours consécutifs', price: 225 }
  ],
  jourSupplementaire: 25
};

VB.CONTACT = {
  name: "Mar'O Velo",
  address: '135 Kermouraud',
  postal: '44410 Saint-Lyphard',
  phone: '06 07 34 37 97',
  phoneHref: 'tel:+33607343797',
  email: 'marovelo.location@gmail.com'
};

/* L'app mobile n'est pas encore publiée. Tant que les deux adresses restent
   nulles, le bloc d'accueil affiche les badges en « bientôt » au lieu de les
   rendre cliquables : le jour de la publication, il suffit de les renseigner
   ici, et rien d'autre ne bouge. */
VB.APP = {
  appStore: null,  // ex. 'https://apps.apple.com/fr/app/mar-o-velo/id0000000000'
  playStore: null  // ex. 'https://play.google.com/store/apps/details?id=com.marovelo.app'
};

/* Le compte Instagram est ouvert depuis le 29/12/2026 ; la page Facebook ne
   l'est pas. Même principe que ci-dessus — tant qu'une adresse reste nulle, la
   tuile s'affiche en « bientôt » plutôt qu'en lien mort. Sur le site d'un
   loueur, un profil qui n'existe pas coûte plus cher qu'un lien absent : le
   visiteur qui tombe sur une page vide doute de l'enseigne entière.

   L'adresse est donnée sans ses paramètres de suivi : celle que partage
   Instagram traîne un « knvt » et un « utm_source=qr » qui identifient le QR
   code scanné par le loueur. Les recopier ici ferait compter chaque visiteur
   du site comme un scan de ce QR, et fausserait ses propres statistiques.

   La fiche Google n'est pas un réseau social, c'est le premier levier de la
   recherche locale. Elle se crée début 2027 : Google vérifie par vidéo sur
   place, donc après que l'enseigne physique porte le nouveau nom. */
VB.SOCIAL = {
  instagram: 'https://www.instagram.com/maro_o_velo',
  facebook: null,  // ex. 'https://www.facebook.com/marovelo'
  google: null     // fiche d'établissement, ex. 'https://g.page/r/XXXXXXXXXXXX'
};

/* ⚠️ Squelettes juridiques : chaque « [À COMPLÉTER : … ] » doit être renseigné
   par Mar'O Velo, puis l'ensemble relu par un professionnel du droit. */
VB.PLACEHOLDER_MARKER = '[À COMPLÉTER';
VB.VAT_NOTE = "TVA non applicable, article 293 B du CGI.";
VB.SELLER_NOTE = "[À COMPLÉTER : forme juridique, SIRET et RCS. Pas de n° de TVA intracommunautaire en franchise en base.]";

VB.LEGAL_DOCS = [
  {
    id: 'mentions-legales',
    title: 'Mentions légales',
    summary: "Identification de l'éditeur de l'application et de l'hébergeur des données.",
    lastUpdated: '[À COMPLÉTER : date de mise à jour]',
    sections: [
      { heading: "Éditeur de l'application", body:
`Mar'O Velo — location de vélos électriques
135 Kermouraud, 44410 Saint-Lyphard, France
Téléphone : 06 07 34 37 97

Forme juridique : [À COMPLÉTER : SARL, EI, SAS…]
Capital social : [À COMPLÉTER : montant, si société]
SIRET : [À COMPLÉTER : numéro SIRET]
RCS : [À COMPLÉTER : ville et numéro d'immatriculation]
TVA : non applicable, article 293 B du CGI (franchise en base)
Adresse e-mail : marovelo.location@gmail.com
Directeur de la publication : [À COMPLÉTER : nom et prénom]` },
      { heading: 'Hébergement', body:
`Les pages, les images et le code du site sont publiés par GitHub Pages — GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, États-Unis. GitHub sert le site ; aucune réservation, aucun compte, aucune facture n'y sont stockés.

Les comptes, les réservations et les factures sont hébergés par Google Ireland Limited — Gordon House, Barrow Street, Dublin 4, Irlande — sur l'infrastructure Firebase et Google Cloud. Les traitements serveur s'exécutent en région \`europe-west1\` (Belgique) et la base de données est située dans l'Union européenne.` },
      { heading: 'Propriété intellectuelle', body:
`La marque Mar'O Velo, son logo, sa charte graphique ainsi que les contenus de l'application sont protégés. Toute reproduction, même partielle, sans autorisation écrite préalable est interdite.

Les marques et visuels des vélos présentés appartiennent à leurs titulaires respectifs.` },
      { heading: 'Nous contacter', body:
`Pour toute question relative à l'application ou à une réservation :
Téléphone : 06 07 34 37 97
E-mail : marovelo.location@gmail.com` }
    ]
  },
  {
    id: 'confidentialite',
    title: 'Politique de confidentialité',
    summary: 'Quelles données sont collectées, pourquoi, combien de temps, et vos droits.',
    lastUpdated: '[À COMPLÉTER : date de mise à jour]',
    sections: [
      { heading: 'Responsable du traitement', body:
`Mar'O Velo, 135 Kermouraud, 44410 Saint-Lyphard.
Contact : [À COMPLÉTER : adresse e-mail dédiée aux demandes RGPD]

Compte tenu de la taille de l'activité, aucun délégué à la protection des données (DPO) n'a été désigné.` },
      { heading: 'Données collectées', body:
`Lors d'une demande de réservation, l'application recueille :
• votre prénom et votre nom ;
• votre indicatif pays et votre numéro de téléphone ;
• votre adresse e-mail ;
• les dates, la formule, le nombre de vélos, les accessoires et la livraison souhaités ;
• les remarques que vous saisissez librement.

Si vous créez un compte, elle enregistre aussi votre prénom, votre nom, votre téléphone et votre adresse e-mail. Avec la connexion Google, votre nom et votre adresse e-mail viennent de votre compte Google.

Au retrait du vélo, Mar'O Velo prend une photo de votre pièce d'identité (carte nationale d'identité, passeport ou France Identité), comme l'indiquent les conditions générales de location. Le site ne la demande pas et ne l'enregistre pas.
Cette photo sert à vous identifier en cas de vol, de dommage ou de litige. Elle est effacée une fois la caution libérée, ou à la fin du dossier si un dommage, un vol ou un litige est en cours.
[À COMPLÉTER : appareil ou service où la photo est conservée, et personnes qui y ont accès.]

L'application ne collecte aucune donnée de localisation, n'utilise aucun traceur publicitaire et ne réalise aucune mesure d'audience.` },
      { heading: 'Finalité et base légale', body:
`Ces données servent exclusivement à traiter votre demande de réservation, à vous recontacter pour la confirmer et à exécuter la location.

La base légale est l'exécution de mesures précontractuelles et du contrat de location, au sens de l'article 6.1.b du RGPD.` },
      { heading: 'Où sont stockées vos données', body:
`Si vous êtes connecté à un compte, vos réservations, votre compte et vos factures sont enregistrés chez Google Ireland Limited — Gordon House, Barrow Street, Dublin 4, Irlande — dans la base Firestore du projet Firebase de Mar'O Velo. Les traitements serveur, qui numérotent et émettent les factures puis expédient les confirmations, s'exécutent en région \`europe-west1\` (Belgique).

Si vous n'êtes pas connecté, votre réservation reste dans votre navigateur et n'est transmise à aucun serveur.

La gestion des comptes et de la connexion, assurée par Google, peut être traitée aux États-Unis.

Le site lui-même est servi par GitHub Pages. GitHub ne reçoit aucune réservation, mais il reçoit votre adresse IP et les pages consultées.

Votre navigateur garde en plus une copie locale de vos réservations, pour vous les afficher. Vider les données du site efface cette copie ; celle qui est enregistrée chez l'hébergeur subsiste, et s'efface sur demande.` },
      { heading: 'Destinataires et sous-traitants', body:
`Vos données sont destinées aux seules personnes habilitées de Mar'O Velo chargées de la gestion des locations. Elles ne sont ni vendues, ni cédées, ni transmises à des tiers à des fins commerciales.

Les prestataires suivants interviennent :

• Google Ireland Limited (Firebase, Google Cloud) — héberge la base de données, exécute les traitements serveur et achemine les mails de confirmation depuis la messagerie de l'activité (Gmail).
• GitHub, Inc. (GitHub Pages) — publie le site. Reçoit les requêtes de consultation des pages, dont votre adresse IP, mais aucune donnée de réservation.
• Cloudflare (cdnjs), jsDelivr et Google — fournissent des composants techniques chargés par les pages du site. Reçoivent votre adresse IP, aucune donnée de réservation.
• Revolut — encaissera le paiement et portera l'empreinte bancaire de la caution. Le paiement en ligne n'est pas encore actif : il est simulé, et aucune donnée de carte n'est transmise. Une fois actif, les coordonnées de votre carte seront saisies chez lui et ne transiteront pas par Mar'O Velo.
  [À COMPLÉTER : entité juridique et adresse de Revolut retenues, à relever sur le contrat à l'ouverture du compte marchand.]

GitHub, Cloudflare et Google sont des groupes américains : ces données techniques peuvent être traitées aux États-Unis.

Il n'y a pas d'outil d'e-mailing tiers, pas de logiciel de gestion externe, pas de mesure d'audience.` },
      { heading: 'Durée de conservation', body:
`• Compte client et coordonnées : trois ans à compter de la dernière location ou de la dernière connexion.
• Réservations de moins de 120 € : trois ans à compter de la fin de la location.
• Réservations de 120 € et plus : dix ans à compter de la fin de la location. Cette durée est imposée par l'article L213-1 du Code de la consommation pour les contrats conclus en ligne.
• Factures, avoirs et encaissements : dix ans à compter de la clôture de l'exercice comptable. Cette durée est imposée par l'article L123-22 du Code de commerce.
• Mails de confirmation déposés pour envoi : un an, le temps de prouver qu'un envoi a bien eu lieu.

Passé ces durées, les données sont effacées automatiquement, sauf litige en cours. Une demande d'effacement reçue avant l'échéance est exécutée pour tout ce que la loi n'oblige pas à conserver.` },
      { heading: 'Vos droits', body:
`Vous disposez d'un droit d'accès, de rectification, d'effacement, de limitation et d'opposition, ainsi que d'un droit à la portabilité de vos données.

Pour les exercer, écrivez à [À COMPLÉTER : adresse e-mail dédiée] ou à l'adresse postale ci-dessus. Une réponse vous sera apportée dans un délai d'un mois.

Si vous estimez que vos droits ne sont pas respectés, vous pouvez introduire une réclamation auprès de la CNIL (www.cnil.fr).` },
      { heading: 'Sécurité', body:
`• Chiffrement : les échanges entre votre navigateur et les serveurs passent en HTTPS. Les données sont chiffrées au repos par l'hébergeur.
• Contrôle d'accès : chaque réservation est rattachée à un compte, et des règles serveur limitent ce que chacun peut lire ou écrire. Un client ne voit que ses propres réservations. Seul le loueur voit le planning complet, à partir d'une liste d'adresses tenue côté serveur.
• Pièces comptables : les factures et les compteurs de numérotation sont écrits par le serveur seul. Aucun navigateur ne peut les créer ni les modifier.
• Mails : la file d'envoi n'est accessible à aucun client, afin que l'adresse de Mar'O Velo ne puisse pas servir de relais.
• Paiement : Mar'O Velo ne conserve aucun numéro de carte bancaire.
• Identifiants : les mots de passe et les clés d'accès aux services ne figurent dans aucun code publié.` }
    ]
  },
  {
    id: 'cgl',
    title: 'Conditions générales de location',
    summary: 'Réservation, tarifs, garantie, responsabilité, annulation et restitution.',
    lastUpdated: '1er janvier 2027',
    sections: [
      { heading: '1. Objet', body:
`Les présentes conditions régissent la location de vélos à assistance électrique proposée par Mar'O Velo, à l'exclusion de toute autre condition.

Toute réservation implique l'acceptation sans réserve des présentes conditions.` },
      { heading: '2. Réservation', body:
`Le contrat est formé au paiement de la réservation. Mar'O Velo vous recontacte pour arrêter les modalités de retrait ou de livraison.

Âge minimum du locataire : 18 ans
Pièce à présenter sur place au retrait du vélo, obligatoire : carte nationale d'identité, passeport ou identité numérique France Identité. Mar'O Velo en prend une photo.` },
      { heading: '3. Tarifs', body:
`• Demi-journée (9h – 13h) : 19 €, sur demande par téléphone
• Journée (9h – 19h) : 29 €
• Week-end (du vendredi 19h au dimanche 19h) : 59 €
• Semaine (7 jours consécutifs) : 139 €

L'antivol et le support téléphone sont inclus avec chaque vélo.
Le casque et le panier sont proposés en option, à 1 € par jour et par vélo. Les jours facturés suivent la formule : un jour pour la demi-journée et la journée, deux pour le week-end, sept pour la semaine.
Le siège enfant est proposé à 4 € par jour et par vélo, le porte-vélo de voiture à 2 € par jour et par réservation.
La livraison est proposée en option à 10 €, dans un rayon de 10 km.

Tarifs en euros, par vélo. Les prix affichés sont nets et définitifs : TVA non applicable, article 293 B du CGI.

Modalités de paiement : à la réservation, directement sur le site, par carte bancaire via Revolut, au choix un acompte de 30 % ou la totalité du montant.
En cas d'acompte, le solde est réglé au retrait du vélo.` },
      { heading: '4. Dépôt de garantie', body:
`Une caution de 500 € par vélo est demandée avant la remise du vélo. Elle est gérée via Revolut.

• Location de moins de 7 jours : une empreinte bancaire est prise. Aucun débit n'est effectué, sauf mise en œuvre de la caution.
• Location de 7 jours ou plus : le locataire enregistre sa carte avec authentification forte (3D Secure) et autorise Mar'O Velo à renouveler l'empreinte ou à débiter les sommes dues au titre de la caution jusqu'à la clôture du contrat.

La carte doit être une carte physique Visa ou Mastercard au nom du locataire, valable jusqu'à la fin de la location. Les cartes virtuelles, prépayées ou rechargeables sont refusées. Sans carte conforme ou sans plafond suffisant, Mar'O Velo peut refuser de remettre le vélo.

Après un retour sans dégât, la caution est libérée sous 48 heures. La banque peut mettre quelques jours de plus à faire réapparaître le montant.` },
      { heading: "5. Conditions d'utilisation", body:
`Le locataire s'engage à :
• respecter le code de la route ;
• ne pas prêter le vélo à un tiers non déclaré ;
• utiliser systématiquement l'antivol fourni avec le vélo lors de tout stationnement, en attachant le cadre à un point fixe — un vélo seulement cadenassé sur lui-même n'est pas couvert par l'assurance ;
• ne pas transporter de passager ni de charge excédant les préconisations du constructeur ;
• ne pas pratiquer d'usage sportif intensif ou tout-terrain.

Le port du casque est obligatoire pour les enfants de moins de 12 ans. Il est vivement recommandé à tous ; un casque peut être ajouté à la réservation, en option.

Les vélos sont des vélos à assistance électrique conformes à la réglementation applicable, dont l'assistance se coupe à 25 km/h. Toute tentative de débridage est interdite et engage la seule responsabilité du locataire.` },
      { heading: '6. Responsabilité, vol et détérioration', body:
`Le vélo est remis en bon état de fonctionnement. Un état des lieux est établi au départ et au retour.

Le locataire est responsable du vélo et des accessoires pendant toute la durée de la location.

En cas de vol, le locataire dépose plainte sous 48 heures et transmet le récépissé à Mar'O Velo. La somme de 500 € reste due.

En cas de dégât, de perte ou de vol imputable au locataire, sont dus :
• le coût réel de remise en état ou de remplacement, sur devis, facture ou selon le barème ci-dessous ;
• 25 € de frais de dossier ;
• une indemnité d'immobilisation de 14,50 € par jour (50 % du tarif journée), dans la limite de 7 jours.

L'usure normale et les pannes dues à un défaut d'entretien ne sont pas facturées.

Barème indicatif (le montant retenu ne dépasse pas le coût réel justifié) :
• Vol ou non-restitution du vélo : 500 €
• Cadre plié, fissuré ou cassé : 500 €
• Batterie volée, perdue ou détruite : 450 à 500 €
• Moteur endommagé (choc ou immersion) : 400 à 500 €
• Écran ou console : 130 €
• Chargeur : 80 €
• Câblage ou capteur arraché : 65 €
• Antivol : 40 €
• Clé : 25 €
• Casque, panier, porte-bagages ou siège enfant : 30 à 60 €
• Porte-vélo de voiture : prix de remplacement, sur justificatif
• Roue hors d'usage : 80 à 130 €
• Roue voilée : 25 €
• Dérailleur ou patte de dérailleur : 55 €
• Pneu, selle, levier ou disque de frein : 35 €
• Chaîne : 30 €
• Éclairage : 25 €
• Pédale, poignée ou béquille : 20 €
• Crevaison : 15 €

Avant tout prélèvement, le locataire reçoit par e-mail le détail des sommes et les justificatifs. Si le montant dépasse la caution, le solde est à payer sous 15 jours après réception du devis ou de la facture.` },
      { heading: '7. Assurance', body:
`Mar'O Velo est couvert par une assurance responsabilité civile professionnelle :
[À COMPLÉTER : nom de l'assureur, numéro de contrat et étendue géographique.]

Le locataire doit disposer de sa propre assurance responsabilité civile.` },
      { heading: '8. Annulation et rétractation', body:
`Conditions appliquées par l'application :
• annulation plus de 48 heures avant l'heure de départ : remboursement intégral ;
• annulation 48 heures ou moins avant l'heure de départ : 50 % du montant sont retenus ;
• après l'heure de départ, la location est commencée : aucun remboursement.

Heure de départ : 9 h pour la demi-journée et la journée, 19 h pour le week-end, 9 h pour la semaine.

En cas d'acompte, la somme retenue ne dépasse pas le montant déjà versé.

Le remboursement est effectué sur le moyen de paiement d'origine et donne lieu à l'émission d'un avoir.

[À COMPLÉTER : clause de rétractation, à faire rédiger ou valider par un juriste. La réservation à distance ouvre en principe un droit de rétractation de 14 jours. L'article L221-28, 12° du Code de la consommation en excepte les activités de loisirs qui doivent être fournies à une date ou une période déterminée, ce qui est susceptible de s'appliquer ici — mais l'exception ne joue que si elle est portée à la connaissance du client avant qu'il valide sa réservation.]` },
      { heading: '9. Restitution', body:
`Le vélo est restitué à la date, à l'heure et au lieu convenus, dans l'état où il a été remis.

• Retard non signalé : au-delà de 30 minutes de tolérance, 10 € par heure entamée.
• Vélo rendu anormalement sale (boue épaisse, sable incrusté) : 20 €.

Une restitution anticipée ne donne lieu à aucun remboursement.` },
      { heading: '10. Données personnelles', body:
`Le traitement des données personnelles est décrit dans la politique de confidentialité, accessible depuis cette même rubrique.` },
      { heading: '11. Réclamations et litiges', body:
`Toute réclamation peut être adressée à marovelo.location@gmail.com.

Conformément au Code de la consommation, le client peut recourir gratuitement à un médiateur de la consommation :
[À COMPLÉTER : nom, adresse et site du médiateur auquel Mar'O Velo adhère.]

Les présentes conditions sont soumises au droit français.` }
    ]
  }
];
