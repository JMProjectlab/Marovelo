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
