import Foundation

/// Conditions d'annulation appliquées par Mar'O Velo.
///
/// Les délais se comptent en HEURES jusqu'à l'instant de départ : la date de
/// début, à l'heure de départ de la formule (`PricingOption.departureHour`),
/// à l'heure de Paris.
/// - Plus de 48 heures avant le départ : remboursement intégral.
/// - 48 heures ou moins avant le départ : 50 % retenus.
/// - Heure de départ atteinte : location commencée, aucun remboursement.
///
/// Miroir de `functions/facturation.js` (qui fait foi pour l'avoir) et de
/// `web/js/domain.js`.
enum CancellationPolicy {

    enum Tier {
        /// Annulation sans frais.
        case free
        /// 50 % du montant sont retenus.
        case partial
        /// Location commencée : rien n'est remboursé.
        case started

        var feeRatio: Double {
            switch self {
            case .free: 0
            case .partial: 0.5
            case .started: 1
            }
        }
    }

    /// Nombre d'heures avant le départ à partir duquel les frais s'appliquent.
    static let feeWindowHours = 48

    private static let paris = TimeZone(identifier: "Europe/Paris")!

    /// Heure de départ de la formule d'une réservation, retrouvée par
    /// identifiant puis par libellé. Formule inconnue : 9 h, l'heure
    /// d'ouverture — le serveur, lui, refuse d'émettre l'avoir sans formule.
    static func departureHour(for reservation: Reservation) -> Int {
        let options = BikeCatalog.eActv100.pricingOptions
        let option = options.first(where: { $0.id == reservation.pricingOptionId })
            ?? options.first(where: { $0.label == reservation.pricingLabel })
        return option?.departureHour ?? 9
    }

    /// Instant de départ : le jour calendaire de `startDate`, à `hour` h, à Paris.
    static func departure(startDate: Date, hour: Int) -> Date {
        let day = Calendar.current.dateComponents([.year, .month, .day], from: startDate)
        var parisCalendar = Calendar(identifier: .gregorian)
        parisCalendar.timeZone = paris
        var components = DateComponents()
        components.year = day.year
        components.month = day.month
        components.day = day.day
        components.hour = hour
        return parisCalendar.date(from: components) ?? startDate
    }

    static func departure(for reservation: Reservation) -> Date {
        departure(startDate: reservation.startDate, hour: departureHour(for: reservation))
    }

    /// « samedi 5 décembre à 9 h », à l'heure de Paris.
    static func formatted(departure: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "fr_FR")
        formatter.timeZone = paris
        formatter.dateFormat = "EEEE d MMMM"
        var parisCalendar = Calendar(identifier: .gregorian)
        parisCalendar.timeZone = paris
        let hour = parisCalendar.component(.hour, from: departure)
        return "\(formatter.string(from: departure)) à \(hour) h"
    }

    /// La location a-t-elle déjà commencé ?
    static func hasStarted(departure: Date, from now: Date = .now) -> Bool {
        departure <= now
    }

    static func tier(departure: Date, from now: Date = .now) -> Tier {
        let remaining = departure.timeIntervalSince(now)
        if remaining <= 0 { return .started }
        if remaining <= TimeInterval(feeWindowHours * 3600) { return .partial }
        return .free
    }

    /// L'annulation entraîne-t-elle une retenue ?
    static func incursFee(departure: Date, from now: Date = .now) -> Bool {
        tier(departure: departure, from: now) != .free
    }

    /// Montant retenu par Mar'O Velo en cas d'annulation.
    static func fee(amount: Double, departure: Date, from now: Date = .now) -> Double {
        (amount * tier(departure: departure, from: now).feeRatio).roundedToCents
    }

    /// Montant remboursé au client.
    static func refund(amount: Double, departure: Date, from now: Date = .now) -> Double {
        (amount - fee(amount: amount, departure: departure, from: now)).roundedToCents
    }

    /// Bandeau affiché dans le détail d'une réservation encore active.
    static func noticeTitle(departure: Date, from now: Date = .now) -> String {
        switch tier(departure: departure, from: now) {
        case .started: return "Location en cours"
        case .partial: return "Départ dans moins de \(feeWindowHours) heures"
        case .free: return "Départ \(formatted(departure: departure))"
        }
    }

    static func noticeBody(amount: Double, departure: Date, from now: Date = .now) -> String {
        switch tier(departure: departure, from: now) {
        case .started:
            return "La location a commencé : elle ne peut plus être remboursée. Une annulation ne donnera lieu à aucun remboursement."
        case .partial:
            return "Votre location débute \(formatted(departure: departure)). Vous êtes dans la période de frais d'annulation : toute annulation entraîne une retenue de 50 %, soit \(fee(amount: amount, departure: departure, from: now).eur)."
        case .free:
            return "L'annulation est encore sans frais."
        }
    }

    /// Phrase affichée dans la boîte de dialogue de confirmation.
    static func warningMessage(amount: Double, departure: Date, from now: Date = .now) -> String {
        let feeAmount = fee(amount: amount, departure: departure, from: now)
        let refundAmount = refund(amount: amount, departure: departure, from: now)
        let when = formatted(departure: departure)

        switch tier(departure: departure, from: now) {
        case .started:
            return "Votre location a déjà commencé : elle ne peut pas être remboursée. En confirmant, la réservation sera annulée et aucun remboursement ne sera effectué (\(amount.eur) restent dus)."
        case .partial:
            return "Votre location débute \(when). À \(feeWindowHours) heures ou moins du départ, des frais d'annulation de 50 % s'appliquent : \(feeAmount.eur) seront retenus et \(refundAmount.eur) vous seront remboursés."
        case .free:
            return "Votre location débute \(when). L'annulation est sans frais : vous serez remboursé de \(amount.eur)."
        }
    }

    /// Message affiché une fois l'annulation effectuée.
    static func resultMessage(fee: Double, refund: Double, creditNoteNumber: String?) -> String {
        if refund <= 0 {
            return "Votre réservation est annulée. La location ayant déjà commencé, aucun remboursement n'est effectué."
        }
        let creditNoteSentence = creditNoteNumber.map { " L'avoir \($0) est disponible dans le détail de la réservation." } ?? ""
        if fee > 0 {
            return "Votre réservation est annulée. \(fee.eur) ont été retenus au titre des frais d'annulation ; \(refund.eur) vous sont remboursés.\(creditNoteSentence)"
        }
        return "Votre réservation est annulée et intégralement remboursée (\(refund.eur)).\(creditNoteSentence)"
    }
}

/// Acompte de 30 % à la réservation, solde à la remise du vélo (décision du
/// 01/12/2026). Arrondi au centime SUPÉRIEUR, en centimes entiers : 30 % est un
/// minimum. Miroir de `functions/acompte.js` (qui fait foi pour l'encaissement)
/// et de `VB.depositAmount` (web).
enum DepositPolicy {
    static let percent = 30

    static func deposit(for total: Double) -> Double {
        let cents = Int((total * 100).rounded())
        guard cents > 0 else { return 0 }
        return Double((cents * percent + 99) / 100) / 100
    }

    static func balance(for total: Double) -> Double {
        Double(Int((total * 100).rounded()) - Int((deposit(for: total) * 100).rounded())) / 100
    }
}

extension Double {
    var roundedToCents: Double { (self * 100).rounded() / 100 }
    var eur: String { formatted(.currency(code: "EUR")) }
}
