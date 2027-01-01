import Foundation

/// Une taille de vélo, avec son propre stock.
///
/// Depuis décembre 2026 le parc n'a plus qu'une taille, en quatre exemplaires
/// identiques. La structure est gardée telle quelle : c'est elle qui porte le
/// stock, et une deuxième taille n'aurait qu'à s'ajouter au catalogue pour que
/// le sélecteur reparaisse (voir `Bike.hasSizeChoice`).
///
/// La disponibilité se calcule toujours pour une taille donnée : du temps des
/// deux tailles, réserver un S/M ne réduisait pas la disponibilité des L/XL.
struct BikeVariant: Identifiable, Hashable {
    let id: String
    /// Taille affichée au client, par exemple « S / M ».
    let size: String
    let colorName: String
    /// Nom de l'image dans le catalogue d'assets.
    let imageName: String
    let units: Int
}
