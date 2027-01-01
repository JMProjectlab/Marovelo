import Foundation

/// Une option retenue sur une réservation, figée à l'enregistrement : le
/// libellé et le prix unitaire sont recopiés pour que la facture reste lisible
/// même si le tarif change ensuite.
struct ReservationExtra: Identifiable, Codable, Hashable {
    let id: String
    let label: String
    /// Nombre d'unités facturées = nombre de vélos × jours facturés.
    let quantity: Int
    let unitPrice: Double

    var total: Double { Double(quantity) * unitPrice }
}

struct Reservation: Identifiable, Codable {
    enum Status: String, Codable, Hashable {
        case pending
        case confirmed
        case cancelled
    }

    /// Classement d'une réservation dans le temps, pour le planning du loueur.
    ///
    /// Pendant exact de `VB.periodeReservation` côté web : les deux doivent
    /// évoluer ensemble.
    ///
    /// Une annulation sort du temps : elle n'est ni à venir ni passée, elle est
    /// annulée. Sans quoi une location annulée réapparaîtrait dans les départs
    /// du jour — et le loueur préparerait un vélo pour personne.
    enum Periode: String, CaseIterable, Hashable {
        case avenir, encours, passee, annulee

        var label: String {
            switch self {
            case .avenir: "À venir"
            case .encours: "En cours"
            case .passee: "Passées"
            case .annulee: "Annulées"
            }
        }
    }

    func periode(from now: Date = .now) -> Periode {
        if status == .cancelled { return .annulee }
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)
        if calendar.startOfDay(for: endDate) < today { return .passee }
        if calendar.startOfDay(for: startDate) > today { return .avenir }
        return .encours
    }

    let id: UUID
    let bikeId: String
    let bikeName: String
    /// Taille réservée. Optionnel pour rester compatible avec les réservations
    /// enregistrées avant l'introduction des deux tailles : `ReservationStore`
    /// les rattache à la première taille du catalogue au chargement.
    var variantId: String?
    /// Libellé de la taille tel qu'affiché au client, par exemple « S / M ».
    var variantLabel: String?
    var startDate: Date
    var endDate: Date
    var quantity: Int
    /// Identifiant de la formule retenue (`half-day`, `day`, `weekend`,
    /// `week`). Il part avec la réservation jusqu'au serveur : c'est par lui
    /// que la Cloud Function retrouve la formule dans SA grille tarifaire pour
    /// recalculer la facture. Optionnel pour rester compatible avec les
    /// réservations enregistrées avant son introduction — le serveur retombe
    /// alors sur le libellé.
    var pricingOptionId: String?
    var pricingLabel: String
    var pricePerUnit: Double
    /// Options retenues (casque, panier). Optionnel pour rester compatible avec
    /// les réservations enregistrées avant leur introduction.
    var extras: [ReservationExtra]?
    var includesDelivery: Bool
    var deliveryFee: Double
    var totalPrice: Double
    var customerFirstName: String
    var customerLastName: String
    var customerCountryCode: String
    var customerPhone: String
    var customerEmail: String
    var notes: String
    var createdAt: Date
    /// Horodatage de l'acceptation des conditions générales de location,
    /// conservé comme preuve du consentement au contrat.
    var acceptedTermsAt: Date?
    var status: Status

    // MARK: - Paiement

    var paymentStatus: PaymentStatus
    var paymentMethod: PaymentMethod?
    var paymentReference: String?
    var paidAt: Date?
    var invoiceNumber: String?

    // MARK: - Annulation

    var cancelledAt: Date?
    /// Montant retenu au titre des frais d'annulation.
    var cancellationFee: Double?
    /// Montant effectivement remboursé au client.
    var refundedAmount: Double?
    var creditNoteNumber: String?

    var customerFullName: String {
        "\(customerFirstName) \(customerLastName)"
    }

    /// « Crossover E » dans le cas courant, « Crossover E — taille S / M » pour
    /// une réservation d'avant que le parc devienne homogène. Préciser la taille
    /// quand il n'y en a qu'une écrirait « taille Taille unique ».
    /// Même règle que `Bike.showsSize(of:)`, qui la porte pour les vues.
    var bikeDescription: String {
        guard BikeCatalog.crossoverE.showsSize(of: self),
              let variantLabel, !variantLabel.isEmpty else { return bikeName }
        return "\(bikeName) — taille \(variantLabel)"
    }
}

/// Les raisons pour lesquelles une réservation peut être refusée à
/// l'enregistrement par `ReservationStore.validate(_:)`.
///
/// Ces cas sont normalement écartés par l'écran de saisie, qui désactive le
/// bouton et affiche un message. Ils existent quand même parce qu'un écran peut
/// évoluer, se tromper, ou être contourné : la règle appartient au magasin,
/// l'écran ne fait que l'anticiper pour le confort de l'utilisateur.
enum ReservationError: LocalizedError, Equatable {
    /// La date de fin précède la date de début.
    case invalidDateRange
    /// La location commencerait avant aujourd'hui.
    case startsInThePast
    /// Quantité nulle ou négative.
    case invalidQuantity
    /// Le stock de la taille demandée est insuffisant sur au moins un jour de
    /// la période.
    case notEnoughUnits(available: Int, requested: Int)
    /// La formule choisie ne couvre pas toutes les dates retenues — une semaine
    /// de dates déclarée en « Journée », par exemple. Le serveur refuse
    /// d'émettre une telle facture : autant le dire avant le paiement.
    case formulaDoesNotCoverDates(formula: String, covered: Int, selected: Int)
    /// Mode partagé : personne n'est connecté, la réservation ne peut pas être
    /// rattachée à un compte.
    case notSignedIn
    /// Mode partagé : la taille demandée n'a pas de compteur côté serveur.
    case unknownVariant
    /// Mode partagé : le serveur a refusé l'écriture.
    case remote(String)

    var errorDescription: String? {
        switch self {
        case .invalidDateRange:
            return "La date de fin doit être postérieure à la date de début."
        case .startsInThePast:
            return "La période choisie commence dans le passé."
        case .invalidQuantity:
            return "Le nombre de vélos doit être d'au moins un."
        case .notEnoughUnits(let available, let requested):
            if available <= 0 {
                return "Plus aucun vélo de cette taille n'est disponible sur la période choisie."
            }
            return "Il ne reste que \(available) vélo\(available > 1 ? "s" : "") de cette taille "
                 + "sur la période choisie, pour \(requested) demandé\(requested > 1 ? "s" : "")."
        case .formulaDoesNotCoverDates(let formula, let covered, let selected):
            return "La formule « \(formula) » couvre \(covered) jour\(covered > 1 ? "s" : ""), "
                 + "or vous avez choisi \(selected) dates : choisissez la formule qui "
                 + "correspond à vos dates, ou réduisez la période."
        case .notSignedIn:
            return "Connectez-vous pour enregistrer votre réservation."
        case .unknownVariant:
            return "Cette taille de vélo n'est pas configurée. Contactez le loueur."
        case .remote(let message):
            return message
        }
    }
}
