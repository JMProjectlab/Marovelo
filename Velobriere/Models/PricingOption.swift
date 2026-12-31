import Foundation

struct PricingOption: Identifiable, Hashable {
    let id: String
    let label: String
    /// Le créneau annoncé au client, par exemple « 9h – 13h ».
    let schedule: String
    /// Heure de départ, à Paris, le jour du début de la location. Le délai
    /// d'annulation de 48 heures se compte à partir de cet instant.
    /// Miroir de `departHour` (web/js/data.js) et `heureDepart` (functions/tarifs.js).
    let departureHour: Int
    /// Nombre de jours facturés pour les options au jour (casque, panier).
    /// La demi-journée et la journée comptent pour un, le week-end pour deux,
    /// la semaine pour sept.
    let billedDays: Int
    /// Dates de calendrier que la formule donne le droit d'immobiliser, bornes
    /// comprises. Différent de `billedDays`, et ce n'est pas une incohérence :
    /// le week-end part vendredi 19 h et rend dimanche 19 h, donc il occupe
    /// trois dates en ne facturant que deux journées d'option.
    ///
    /// Miroir de `joursCouverts` (functions/tarifs.js et web/js/data.js). C'est
    /// la copie serveur qui fait foi : `lignesFacture` refuse d'émettre une
    /// facture dont la formule ne couvre pas les dates, et l'app n'a aucun
    /// moyen de passer outre.
    let coveredDays: Int
    let price: Double
    /// La formule existe toujours, mais elle ne se réserve plus dans l'app : le
    /// client appelle (demande du loueur, 27/12/2026). Elle reste dans le
    /// catalogue parce que `CancellationPolicy` y retrouve l'heure de départ des
    /// réservations déjà prises. Miroir de `surDemande` (web/js/data.js).
    ///
    /// `var` et non `let` : un `let` déjà initialisé sort de l'initialiseur
    /// membre à membre, et `BikeCatalog` ne pourrait plus le passer.
    var onRequest: Bool = false

    var displayPrice: String {
        price.formatted(.currency(code: "EUR"))
    }
}

/// La formule décide des dates.
///
/// Miroir de `VB.finDeLaFormule`, `VB.alignerDates` et `VB.departPossible`
/// (`web/js/domain.js`). Une formule a une durée : la journée couvre une date,
/// le week-end trois, la semaine sept. Le calendrier laissait choisir
/// n'importe quel intervalle et les deux ne se parlaient pas — le loueur l'a
/// signalé le 31/12/2026 (« deux semaines ne me facturent qu'une semaine »).
/// La date de fin se déduit donc du jour de départ, elle ne se choisit plus.
extension PricingOption {
    /// La date de fin qu'impose la formule à partir d'un jour de départ.
    func endDate(from start: Date, calendar: Calendar = .current) -> Date {
        let day = calendar.startOfDay(for: start)
        return calendar.date(byAdding: .day, value: max(1, coveredDays) - 1, to: day) ?? day
    }

    /// Le week-end part le vendredi à 19 h : aucun autre jour de départ n'a de
    /// sens. `nil` = la formule part n'importe quel jour.
    /// `weekday` suit la convention de `Calendar` : dimanche = 1, vendredi = 6.
    var allowedDepartureWeekdays: Set<Int>? {
        id == "weekend" ? [6] : nil
    }

    func canDepart(on day: Date, calendar: Calendar = .current) -> Bool {
        guard let allowed = allowedDepartureWeekdays else { return true }
        return allowed.contains(calendar.component(.weekday, from: day))
    }

    /// Le premier jour de départ possible à partir d'une date, la date
    /// elle-même comprise. Sert à recaler l'écran quand on change de formule.
    func nextPossibleDeparture(from day: Date, calendar: Calendar = .current) -> Date {
        var candidate = calendar.startOfDay(for: day)
        for _ in 0..<7 {
            if canDepart(on: candidate, calendar: calendar) { return candidate }
            candidate = calendar.date(byAdding: .day, value: 1, to: candidate) ?? candidate
        }
        return candidate
    }
}
