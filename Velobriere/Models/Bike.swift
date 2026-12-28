import Foundation

/// Une option proposée à la réservation, facturée au jour et par vélo.
struct BikeExtra: Identifiable, Hashable {
    let id: String
    let label: String
    let pricePerDay: Double

    var displayPricePerDay: String {
        pricePerDay.formatted(.currency(code: "EUR"))
    }
}

struct Bike: Identifiable, Hashable {
    let id: String
    let brand: String
    let name: String
    let tagline: String
    let highlights: [String]
    let variants: [BikeVariant]
    let pricingOptions: [PricingOption]
    /// Options facturées au jour et par vélo. L'antivol, lui, est inclus avec
    /// chaque vélo : il n'est donc pas une option.
    let extras: [BikeExtra]
    let deliveryFee: Double
    let deliveryRadiusKm: Int
    /// Somme des exemplaires de toutes les tailles.
    var totalUnits: Int { variants.reduce(0) { $0 + $1.units } }
    let productURL: URL?

    /// Taille correspondant à l'identifiant, la première du catalogue à défaut
    /// (identifiant inconnu ou réservation antérieure aux deux tailles).
    func variant(withID id: String?) -> BikeVariant {
        variants.first { $0.id == id } ?? variants[0]
    }

    var sizesLabel: String {
        variants.map(\.size).joined(separator: " · ")
    }

    /// Les formules réservables dans l'app. Miroir de `VB.formulesEnLigne`
    /// (web/js/data.js) : `pricingOptions` garde tout, y compris ce qui ne se
    /// vend qu'au téléphone, pour que les réservations déjà prises restent
    /// lisibles.
    var onlinePricingOptions: [PricingOption] {
        pricingOptions.filter { !$0.onRequest }
    }

    /// Les formules qui ne se prennent qu'au téléphone. Affichées, jamais
    /// sélectionnables.
    var onRequestPricingOptions: [PricingOption] {
        pricingOptions.filter { $0.onRequest }
    }

    /// Le plus bas prix **réservable**. Annoncer 19 € quand la demi-journée ne
    /// se prend qu'au téléphone afficherait un tarif que l'écran suivant
    /// refuse.
    var startingPriceLabel: String {
        guard let lowest = onlinePricingOptions.min(by: { $0.price < $1.price }) else { return "" }
        return "À partir de \(lowest.displayPrice)"
    }
}
