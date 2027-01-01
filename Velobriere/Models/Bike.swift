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
    /// Options facturées au jour et par vélo. L'antivol et le support téléphone,
    /// eux, sont inclus avec chaque vélo : ils ne sont donc pas des options.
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

    /// Le parc a-t-il plusieurs tailles ? Non depuis décembre 2026 : quatre
    /// vélos identiques. Tout ce qui parle de taille à l'écran s'efface alors,
    /// parce qu'il n'y a plus rien à choisir ni à préciser. Une deuxième taille
    /// ajoutée à `variants` le fait reparaître tout seul.
    /// Miroir de `VB.hasSizeChoice` (web/js/domain.js).
    var hasSizeChoice: Bool { variants.count > 1 }

    /// Faut-il afficher la taille d'une réservation déjà prise ? Oui si le parc
    /// a plusieurs tailles, et oui aussi pour une réservation d'AVANT que le
    /// parc devienne homogène : elle porte encore « S / M » ou « L / XL », et
    /// masquer cette ligne réécrirait l'histoire du client.
    /// Miroir de `VB.showSizeOf` (web/js/domain.js).
    func showsSize(of reservation: Reservation) -> Bool {
        guard let label = reservation.variantLabel, !label.isEmpty else { return false }
        return hasSizeChoice || reservation.variantId != variants.first?.id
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
