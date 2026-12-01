import Foundation

/// Facture ou avoir rattaché à une réservation.
///
/// **La numérotation appartient au serveur, plus à l'appareil.**
///
/// Ce que disait ce commentaire avant : « séquentielle, chronologique et sans
/// rupture, comme l'exige la réglementation française ». L'implémentation ne
/// pouvait pas le tenir — le compteur vivait dans les `UserDefaults` de chaque
/// iPhone, donc chaque appareil ouvrait sa propre série à partir de
/// `FA-2026-0001`, et une réinstallation la remettait à zéro. Un numéro de
/// facture est frappé par le vendeur ; il ne peut pas naître sur le téléphone
/// de l'acheteur.
///
/// Désormais `InvoiceStore` demande la pièce à la Cloud Function
/// `emettreFacture` / `emettreAvoir` (dossier `functions/` du dépôt), qui
/// alloue le numéro dans une transaction Firestore. Pendant exact de
/// `VB.issueInvoice` côté web : les deux doivent évoluer ensemble.
///
/// Tant que les fonctions ne sont pas déployées — elles exigent le plan Blaze —
/// l'app fabrique un document local au numéro préfixé `DEMO-`, qui n'a aucune
/// valeur comptable et que l'écran signale comme tel.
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

    /// Référence de l'encaissement chez le prestataire de paiement.
    ///
    /// C'est un **pointeur, pas un montant**. L'application n'enregistre pas
    /// les règlements : le prestataire le fait, et c'est lui qui fait foi pour
    /// l'argent. Figée à l'émission sur la pièce, que les règles Firestore
    /// rendent non modifiable.
    var paymentReference: String?

    /// Qui a émis la pièce : `"server"` pour la Cloud Function, `"local"` pour
    /// un document de démonstration fabriqué par cet appareil. Optionnel pour
    /// rester compatible avec les factures enregistrées avant la bascule —
    /// qui sont, précisément, locales.
    var source: String?

    var total: Double { lines.reduce(0) { $0 + $1.total }.roundedToCents }

    /// Préfixe des numéros fabriqués par l'appareil. Il n'est pas cosmétique :
    /// il rend impossible de prendre un numéro local pour un numéro réel.
    static let demoNumberPrefix = "DEMO-"

    /// Vrai pour un document sans valeur comptable. Les factures d'avant la
    /// bascule n'ont pas de `source` : elles ont été numérotées par l'appareil,
    /// donc elles en sont aussi.
    var isDemo: Bool {
        source != "server" || number.hasPrefix(Self.demoNumberPrefix)
    }

    /// Mention de TVA. Mar'O Velo est en franchise en base : aucune TVA n'est
    /// facturée, et la mention de l'article 293 B est obligatoire sur la facture.
    /// Confirmé par les propriétaires le 30/11/2026.
    static let vatNote = "TVA non applicable, article 293 B du CGI."

    static let sellerIdentityNote = "[À COMPLÉTER : forme juridique, SIRET et RCS. Pas de n° de TVA intracommunautaire en franchise en base.]"
}
