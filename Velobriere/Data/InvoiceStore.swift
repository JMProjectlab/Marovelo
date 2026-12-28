import Foundation
#if canImport(FirebaseFunctions) && canImport(FirebaseFirestore)
import FirebaseFunctions
import FirebaseAuth
#endif

/// Émission et conservation des factures et avoirs.
///
/// **L'émission est passée côté serveur.** `issueInvoice` et `issueCreditNote`
/// appellent les Cloud Functions `emettreFacture` / `emettreAvoir` (dossier
/// `functions/` du dépôt) : c'est le serveur qui alloue le numéro, dans une
/// transaction Firestore, et qui recalcule les montants depuis sa propre
/// grille tarifaire. L'app n'envoie qu'une référence de réservation.
///
/// Ce qui a disparu : le compteur `velobriere.invoice.counters` dans les
/// `UserDefaults`. Il donnait à chaque iPhone sa propre série `FA-2026-0001`,
/// et une réinstallation la remettait à zéro. Les appareils qui le portent
/// encore le gardent sans effet — plus une ligne ne le lit.
///
/// Repli : sans paquet Firebase, sans compte connecté, ou tant que les
/// fonctions ne sont pas déployées (elles exigent le plan Blaze), l'app
/// fabrique un document local au numéro préfixé `DEMO-`. Il n'a aucune valeur
/// comptable, et `InvoiceDocumentView` le signale.
///
/// Pendant exact de `VB.issueInvoice` / `VB.issueCreditNote` côté web : les
/// deux doivent évoluer ensemble.
@MainActor
final class InvoiceStore: ObservableObject {
    @Published private(set) var invoices: [Invoice] = []

    private let fileURL: URL

    init() {
        let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        fileURL = directory.appendingPathComponent("invoices.json")
        load()
    }

    func invoices(for reservationID: UUID) -> [Invoice] {
        invoices
            .filter { $0.reservationId == reservationID }
            .sorted { $0.issuedAt < $1.issuedAt }
    }

    /// Émet la facture correspondant à une réservation payée.
    ///
    /// Demande d'abord au serveur, qui numérote et chiffre. En repli, document
    /// local marqué `DEMO-`.
    ///
    /// Le libellé du moyen de paiement est repris tel quel de `PaymentMethod` :
    /// le paiement est encore SIMULÉ (référence `SIMU-…`) et le moyen réel
    /// n'est pas arrêté. Ce libellé ne se décide pas ici.
    @discardableResult
    func issueInvoice(for reservation: Reservation, method: PaymentMethod) async -> Invoice {
        #if canImport(FirebaseFunctions) && canImport(FirebaseFirestore)
        if let distante = await emettreFactureDistante(for: reservation, method: method) {
            append(distante)
            return distante
        }
        #endif
        return issueDemoInvoice(for: reservation, method: method)
    }

    /// Document de démonstration, fabriqué par l'appareil. Sans valeur
    /// comptable : le préfixe `DEMO-` le dit, et l'écran l'affiche.
    private func issueDemoInvoice(for reservation: Reservation, method: PaymentMethod) -> Invoice {
        // La taille ne figure sur la pièce que si elle dit quelque chose.
        // `functions/tarifs.js` fait pareil en donnant un libellé vide à la
        // taille `unique` : sans ça, chaque facture porterait « Taille unique ».
        let taille: String
        if BikeCatalog.crossoverE.showsSize(of: reservation), let label = reservation.variantLabel {
            taille = " \(label)"
        } else {
            taille = ""
        }

        var lines: [Invoice.Line] = [
            .init(
                id: "location",
                label: "Location \(reservation.bikeName)\(taille) — \(reservation.pricingLabel)",
                quantity: reservation.quantity,
                unitPrice: reservation.pricePerUnit
            )
        ]
        for extra in reservation.extras ?? [] {
            lines.append(.init(id: extra.id, label: "\(extra.label) (par jour et par vélo)", quantity: extra.quantity, unitPrice: extra.unitPrice))
        }
        if reservation.includesDelivery {
            lines.append(.init(id: "livraison", label: "Livraison à domicile", quantity: 1, unitPrice: reservation.deliveryFee))
        }

        let invoice = Invoice(
            id: UUID(),
            number: demoNumber(for: .invoice),
            kind: .invoice,
            issuedAt: .now,
            reservationId: reservation.id,
            customerName: "\(reservation.customerFirstName) \(reservation.customerLastName)",
            customerEmail: reservation.customerEmail,
            lines: lines,
            relatedInvoiceNumber: nil,
            paymentMethodLabel: method.label,
            paymentReference: reservation.paymentReference,
            source: "local"
        )
        append(invoice)
        return invoice
    }

    /// Émet l'avoir correspondant au montant remboursé lors d'une annulation.
    ///
    /// Le serveur recalcule frais et remboursement depuis la facture déjà émise
    /// et depuis SON horloge : une date d'appareil faussée ne peut pas faire
    /// créditer une location déjà commencée. Les montants passés ici ne servent
    /// qu'au repli local.
    @discardableResult
    func issueCreditNote(for reservation: Reservation, refundAmount: Double, feeAmount: Double) async -> Invoice {
        #if canImport(FirebaseFunctions) && canImport(FirebaseFirestore)
        if let distant = await emettreAvoirDistant(for: reservation) {
            append(distant)
            return distant
        }
        #endif
        return issueDemoCreditNote(for: reservation, refundAmount: refundAmount, feeAmount: feeAmount)
    }

    private func issueDemoCreditNote(for reservation: Reservation, refundAmount: Double, feeAmount: Double) -> Invoice {
        var lines: [Invoice.Line] = [
            .init(
                id: "remboursement",
                label: "Remboursement — annulation de la réservation",
                quantity: 1,
                unitPrice: refundAmount
            )
        ]
        if feeAmount > 0 {
            lines.append(.init(
                id: "frais",
                label: "Frais d'annulation retenus (50 %, annulation à \(CancellationPolicy.feeWindowHours) heures ou moins du départ) : \(feeAmount.eur) — non remboursés",
                quantity: 0,
                unitPrice: 0
            ))
        }

        let creditNote = Invoice(
            id: UUID(),
            number: demoNumber(for: .creditNote),
            kind: .creditNote,
            issuedAt: .now,
            reservationId: reservation.id,
            customerName: "\(reservation.customerFirstName) \(reservation.customerLastName)",
            customerEmail: reservation.customerEmail,
            lines: lines,
            relatedInvoiceNumber: reservation.invoiceNumber,
            paymentMethodLabel: nil,
            paymentReference: nil,
            source: "local"
        )
        append(creditNote)
        return creditNote
    }

    // MARK: - Numérotation de démonstration
    //
    // Il n'y a plus de compteur persistant. Le rang se déduit des documents
    // déjà en mémoire, justement pour qu'aucun numéro local ne survive comme
    // s'il était une série. Les vrais numéros viennent du serveur.

    private func demoNumber(for kind: Invoice.Kind) -> String {
        let year = Calendar.current.component(.year, from: .now)
        let rang = invoices.filter { $0.kind == kind }.count + 1
        return String(format: "%@%@-%d-%04d", Invoice.demoNumberPrefix, kind.prefix, year, rang)
    }

    // MARK: - Persistance

    private func append(_ invoice: Invoice) {
        invoices.append(invoice)
        save()
    }

    private func load() {
        guard let data = try? Data(contentsOf: fileURL) else { return }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        invoices = (try? decoder.decode([Invoice].self, from: data)) ?? []
    }

    private func save() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        guard let data = try? encoder.encode(invoices) else { return }
        try? data.write(to: fileURL, options: .atomic)
    }
}

#if canImport(FirebaseFunctions) && canImport(FirebaseFirestore)

/// Émission serveur. Encadrée par `#if canImport` : sans le paquet Firebase,
/// ce code n'existe pas et le projet compile exactement comme avant.
///
/// Pour l'activer : Xcode → *Add Package Dependencies* →
/// `https://github.com/firebase/firebase-ios-sdk`, produit **FirebaseFunctions**
/// en plus de *FirebaseAuth* et *FirebaseFirestore*. Voir `SETUP-FIREBASE.md`.
extension InvoiceStore {

    /// Même région que Firestore et que les fonctions déployées. Se tromper de
    /// région ne donne pas une erreur de région : ça donne « introuvable ».
    private var functions: Functions { Functions.functions(region: "europe-west1") }

    /// Vrai quand l'émission serveur est joignable en principe. Ne garantit
    /// pas que les fonctions sont déployées — cela ne se sait qu'en appelant.
    private var peutEmettre: Bool {
        FirebaseSupport.isAvailable && Auth.auth().currentUser != nil
    }

    /// Demande la facture au serveur. `nil` s'il n'a pas répondu : l'appelant
    /// fait alors son repli local.
    func emettreFactureDistante(for reservation: Reservation, method: PaymentMethod) async -> Invoice? {
        guard peutEmettre else { return nil }
        return await appeler("emettreFacture", [
            "reservationId": reservation.id.uuidString,
            "paymentMethod": method.rawValue
        ])
    }

    /// Demande l'avoir au serveur. `nil` s'il n'a pas répondu, ou s'il n'y a
    /// rien à créditer.
    func emettreAvoirDistant(for reservation: Reservation) async -> Invoice? {
        guard peutEmettre else { return nil }
        return await appeler("emettreAvoir", ["reservationId": reservation.id.uuidString])
    }

    private func appeler(_ nom: String, _ arguments: [String: Any]) async -> Invoice? {
        do {
            let resultat = try await functions.httpsCallable(nom).call(arguments)
            guard let data = resultat.data as? [String: Any] else { return nil }
            return Self.decoder(data, reservationFallback: arguments["reservationId"] as? String)
        } catch {
            // Échec silencieux et repli local : fonctions pas déployées, réseau
            // coupé, compte sans droit. Le document local porte `DEMO-`, donc
            // personne ne peut le prendre pour une facture réelle.
            print("[Facturation] \(nom) indisponible : \(error.localizedDescription)")
            return nil
        }
    }

    /// Traduit la réponse de la fonction en `Invoice`.
    ///
    /// Le serveur ne numérote pas les lignes : l'identifiant de ligne est
    /// reconstruit ici, il ne sert qu'à `ForEach` dans l'écran.
    private static func decoder(_ data: [String: Any], reservationFallback: String?) -> Invoice? {
        guard let number = data["number"] as? String,
              let kindBrut = data["kind"] as? String,
              let kind = Invoice.Kind(rawValue: kindBrut),
              let lignesBrutes = data["lines"] as? [[String: Any]] else { return nil }

        let formatteur = ISO8601DateFormatter()
        formatteur.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let issuedAt = (data["issuedAt"] as? String).flatMap {
            formatteur.date(from: $0) ?? ISO8601DateFormatter().date(from: $0)
        } ?? .now

        let identifiantReservation = (data["reservationId"] as? String) ?? reservationFallback ?? ""
        guard let reservationId = UUID(uuidString: identifiantReservation) else { return nil }

        let lines: [Invoice.Line] = lignesBrutes.enumerated().map { index, ligne in
            .init(
                id: "l\(index)",
                label: ligne["label"] as? String ?? "",
                quantity: ligne["quantity"] as? Int ?? 0,
                unitPrice: (ligne["unitPrice"] as? NSNumber)?.doubleValue ?? 0
            )
        }

        return Invoice(
            id: UUID(),
            number: number,
            kind: kind,
            issuedAt: issuedAt,
            reservationId: reservationId,
            customerName: data["customerName"] as? String ?? "",
            customerEmail: data["customerEmail"] as? String ?? "",
            lines: lines,
            relatedInvoiceNumber: data["relatedInvoiceNumber"] as? String,
            paymentMethodLabel: data["paymentMethodLabel"] as? String,
            paymentReference: data["paymentReference"] as? String,
            source: data["source"] as? String ?? "server"
        )
    }
}

#endif
