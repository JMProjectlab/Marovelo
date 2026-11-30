import Foundation

/// Facture ou avoir rattaché à une réservation.
///
/// La numérotation est séquentielle, chronologique et sans rupture, comme
/// l'exige la réglementation française sur la facturation.
struct Invoice: Identifiable, Codable, Hashable {

    enum Kind: String, Codable, Hashable {
        case invoice
        case creditNote

        var label: String {
            switch self {
            case .invoice: "Facture"
            case .creditNote: "Avoir"
            }
        }

        var prefix: String {
            switch self {
            case .invoice: "FA"
            case .creditNote: "AV"
            }
        }
    }

    struct Line: Identifiable, Codable, Hashable {
        let id: String
        let label: String
        let quantity: Int
        let unitPrice: Double

        var total: Double { (unitPrice * Double(quantity)).roundedToCents }
    }

    let id: UUID
    let number: String
    let kind: Kind
    let issuedAt: Date
    let reservationId: UUID
    let customerName: String
    let customerEmail: String
    let lines: [Line]
    /// Référence de la facture d'origine, pour un avoir.
    let relatedInvoiceNumber: String?
    let paymentMethodLabel: String?

    var total: Double { lines.reduce(0) { $0 + $1.total }.roundedToCents }

    /// Mention de TVA. Mar'O Velo est en franchise en base : aucune TVA n'est
    /// facturée, et la mention de l'article 293 B est obligatoire sur la facture.
    /// Confirmé par les propriétaires le 30/11/2026.
    static let vatNote = "TVA non applicable, article 293 B du CGI."

    static let sellerIdentityNote = "[À COMPLÉTER : forme juridique, SIRET et RCS. Pas de n° de TVA intracommunautaire en franchise en base.]"
}
