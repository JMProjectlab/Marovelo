import Foundation

/// Catalogue des vélos proposés à la réservation.
///
/// ⚠️ DEUXIÈME EXEMPLAIRE de la grille, entre `web/js/data.js` (VB.BIKE) et
/// `functions/tarifs.js`. Toute évolution de tarif ou de catalogue se
/// répercute aux trois. Ce fichier a précisément manqué le passage au
/// Crossover E : pendant que le site vendait le Nakamura, l'app proposait
/// encore le Decathlon E-ACTV 100 LF C2 qui n'est plus au parc.
///
/// La fiche technique détaillée n'est pas reprise ici : le site la porte
/// désormais lui-même (`VB.BIKE.ficheTechnique`), et une quatrième copie de
/// chiffres constructeur serait une de trop. L'app n'affiche donc aucun lien
/// « fiche produit » — le précédent pointait vers le vélo d'avant.
enum BikeCatalog {
    static let crossoverE = Bike(
        id: "crossover-e",
        brand: "Nakamura",
        name: "Crossover E",
        tagline: "Vélo à assistance électrique, cadre bas",
        highlights: [
            "Cadre bas, facile à enfourcher",
            "Assistance électrique, cinq niveaux réglables au guidon",
            "Jusqu'à 60 km d'autonomie, batterie intégrée au cadre",
            "Freins à disque hydrauliques, éclairage et garde-boue",
            "Taille unique : quatre vélos identiques, aucun choix à faire",
            "Antivol et support téléphone inclus avec chaque vélo",
            "Casque et panier en option, 1 € par jour"
        ],
        /* Une seule taille et une seule couleur depuis décembre 2026 : les
           quatre vélos du parc sont identiques et interchangeables.

           La structure `variants` est conservée telle quelle, pour deux
           raisons : c'est elle qui porte le compteur de disponibilité
           (`availability/{variantId}` côté Firestore), et une deuxième taille
           au parc n'aurait qu'à s'ajouter ici pour que le sélecteur et le
           stock par taille reparaissent d'eux-mêmes. Voir `Bike.hasSizeChoice`.
           Miroir de `VB.BIKE.variants` (web/js/data.js). */
        variants: [
            BikeVariant(id: "unique", size: "Taille unique", colorName: "Beige", imageName: "BikeCrossoverE", units: 4)
        ],
        pricingOptions: [
            PricingOption(id: "half-day", label: "Demi-journée", schedule: "9h – 13h", departureHour: 9, billedDays: 1, coveredDays: 1, price: 19, onRequest: true),
            PricingOption(id: "day", label: "Journée", schedule: "9h – 19h", departureHour: 9, billedDays: 1, coveredDays: 1, price: 29),
            PricingOption(id: "weekend", label: "Week-end", schedule: "Vendredi 19h au dimanche 19h", departureHour: 19, billedDays: 2, coveredDays: 3, price: 59),
            // La Semaine part à 9 h (décision du 12/12/2026), même si son libellé ne le dit pas.
            PricingOption(id: "week", label: "Semaine", schedule: "7 jours consécutifs", departureHour: 9, billedDays: 7, coveredDays: 7, price: 139),
            /* Durée libre : `billedDays`, `coveredDays` et `price` ne portent
               ici que le PLANCHER de la formule — deux jours, 55 €. La vraie
               durée vient des dates, et le vrai prix de `tiers` : on passe donc
               par `billedDays(requesting:)`, `coveredDays(requesting:)` et
               `price(requesting:)`, jamais par les propriétés. Le plancher est
               malgré tout juste, et non nul, pour qu'une lecture directe
               sous-facture au lieu de tomber à zéro.

               `tiers` porte les montants du loueur, donnés par mail le
               01/01/2027. Ils remplacent la grille provisoire du même jour,
               8 à 15 € plus basse sur chaque palier. Miroir de `paliers`
               (web/js/data.js et functions/tarifs.js). */
            PricingOption(id: "libre", label: "Durée libre", schedule: "De 2 à 6 jours, 9h – 19h",
                          departureHour: 9, billedDays: 2, coveredDays: 2, price: 55,
                          tiers: [2: 55, 3: 79, 4: 99, 5: 115, 6: 129], minDays: 2, maxDays: 6)
        ],
        extras: [
            BikeExtra(id: "casque", label: "Casque", pricePerDay: 1),
            BikeExtra(id: "panier", label: "Panier", pricePerDay: 1)
        ],
        deliveryFee: 10,
        deliveryRadiusKm: 10,
        productURL: nil
    )

    static let all: [Bike] = [crossoverE]
}
