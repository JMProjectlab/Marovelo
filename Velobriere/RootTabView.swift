import SwiftUI
#if canImport(FirebaseFirestore)
import FirebaseAuth
import FirebaseFirestore
#endif

struct RootTabView: View {
    enum Tab: Hashable {
        case home, catalog, reservations, loueur, legal
    }

    @StateObject private var reservationStore = ReservationStore()
    @StateObject private var invoiceStore = InvoiceStore()
    @StateObject private var session = AccountSession()
    @StateObject private var loueur = LoueurStore()
    @State private var selectedTab: Tab = .home

    var body: some View {
        TabView(selection: $selectedTab) {
            HomeView(bike: BikeCatalog.crossoverE) { selectedTab = $0 }
                .tabItem {
                    Label("Accueil", systemImage: "house")
                }
                .tag(Tab.home)

            CatalogView(bikes: BikeCatalog.all)
                .tabItem {
                    Label("Vélos", systemImage: "bicycle")
                }
                .tag(Tab.catalog)

            MyReservationsView()
                .tabItem {
                    Label("Réservations", systemImage: "calendar")
                }
                .tag(Tab.reservations)

            // L'onglet du loueur n'existe que pour lui. Ce n'est pas une
            // protection — masquer un onglet n'empêche personne d'appeler
            // l'API — mais les règles Firestore refusent la requête non
            // filtrée à tout compte absent de `config/admins`.
            if loueur.estLoueur {
                LoueurView()
                    .tabItem {
                        Label("Loueur", systemImage: "list.clipboard")
                    }
                    .tag(Tab.loueur)
            }

            LegalInfoView()
                .tabItem {
                    Label("Informations", systemImage: "info.circle")
                }
                .tag(Tab.legal)
        }
        .tint(Theme.Colors.primary)
        .environmentObject(reservationStore)
        .environmentObject(invoiceStore)
        .environmentObject(session)
        .environmentObject(loueur)
        // Le rôle suit la session : il se vérifie à la connexion et tombe à la
        // déconnexion. Si l'onglet disparaît sous l'utilisateur, on le ramène
        // à l'accueil plutôt que de le laisser sur un onglet qui n'existe plus.
        .task(id: session.uid) {
            await loueur.suivre(uid: session.uid)
            if !loueur.estLoueur && selectedTab == .loueur { selectedTab = .home }
        }
    }
}

// MARK: - Compte
//
// Tout ce qui suit vit dans ce fichier plutôt que dans des fichiers dédiés
// parce que le projet Xcode référence ses sources une par une : un fichier neuf
// ne serait pas compilé tant qu'il n'a pas été ajouté à la cible à la main.
// À déplacer le jour où le projet passera aux groupes synchronisés.

/// État de connexion, publié pour que les écrans réagissent.
///
/// Sans le paquet Firebase, cet objet existe quand même mais reste vide : les
/// écrans affichent « mode local » et l'application se comporte comme avant.
@MainActor
final class AccountSession: ObservableObject {
    @Published private(set) var email: String?
    @Published private(set) var uid: String?

    var estConnecte: Bool { uid != nil }

    init() {
        #if canImport(FirebaseFirestore)
        guard FirebaseSupport.isAvailable else { return }
        // `addStateDidChangeListener` se déclenche immédiatement avec la session
        // restaurée, s'il y en a une : rien à recharger à la main au démarrage.
        Auth.auth().addStateDidChangeListener { [weak self] _, user in
            Task { @MainActor in
                self?.uid = user?.uid
                self?.email = user?.email
            }
        }
        #endif
    }

    /// Vrai quand un compte est possible : Firebase est configuré.
    var comptesDisponibles: Bool {
        #if canImport(FirebaseFirestore)
        return FirebaseSupport.isAvailable
        #else
        return false
        #endif
    }

    func creerCompte(email: String, motDePasse: String) async throws {
        #if canImport(FirebaseFirestore)
        _ = try await Auth.auth().createUser(withEmail: email, password: motDePasse)
        #else
        throw ReservationError.remote("La synchronisation n'est pas disponible sur cette version.")
        #endif
    }

    func seConnecter(email: String, motDePasse: String) async throws {
        #if canImport(FirebaseFirestore)
        _ = try await Auth.auth().signIn(withEmail: email, password: motDePasse)
        #else
        throw ReservationError.remote("La synchronisation n'est pas disponible sur cette version.")
        #endif
    }

    func seDeconnecter() throws {
        #if canImport(FirebaseFirestore)
        try Auth.auth().signOut()
        #endif
    }

    /// Traduit les erreurs Firebase. À la connexion, le message est le même
    /// quelle que soit la cause : ne pas révéler si l'adresse existe.
    static func message(for error: Error, connexion: Bool) -> String {
        #if canImport(FirebaseFirestore)
        let code = AuthErrorCode(rawValue: (error as NSError).code)
        if connexion {
            if code == .tooManyRequests {
                return "Trop de tentatives. Réessayez dans quelques minutes."
            }
            return "Adresse e-mail ou mot de passe incorrect."
        }
        switch code {
        case .emailAlreadyInUse:
            return "Un compte existe déjà avec cette adresse. Connectez-vous plutôt."
        case .invalidEmail:
            return "L'adresse e-mail n'est pas valide."
        case .weakPassword:
            return "Le mot de passe est trop court."
        case .networkError:
            return "Connexion au serveur impossible. Vérifiez votre accès à Internet."
        default:
            return error.localizedDescription
        }
        #else
        return error.localizedDescription
        #endif
    }
}

/// Connexion et création de compte.
///
/// **Le compte reste facultatif.** Réserver, consulter ses réservations et
/// annuler fonctionnent sans, en local — comme l'exige la règle 5.1.1(v) de
/// l'App Store, et comme le bon sens le veut : compter des vélos n'a pas besoin
/// d'une identité. Le compte apporte une seule chose, mais elle est décisive :
/// les réservations deviennent partagées, donc le loueur les voit.
struct AccountView: View {
    @EnvironmentObject private var session: AccountSession
    @Environment(\.dismiss) private var dismiss

    @State private var email = ""
    @State private var motDePasse = ""
    @State private var creation = false
    @State private var enCours = false
    @State private var erreur: String?

    private var champsValides: Bool {
        email.contains("@") && motDePasse.count >= 8
    }

    var body: some View {
        NavigationStack {
            Form {
                if session.estConnecte {
                    Section("Compte") {
                        HStack {
                            Text("Connecté")
                            Spacer()
                            Text(session.email ?? "").foregroundStyle(Theme.Colors.inkSoft)
                        }
                        Text("Vos réservations sont enregistrées chez le loueur et vous suivent sur vos autres appareils.")
                            .font(.footnote)
                            .foregroundStyle(Theme.Colors.inkSoft)
                        Button(role: .destructive) {
                            try? session.seDeconnecter()
                        } label: {
                            Text("Se déconnecter")
                        }
                    }
                } else if session.comptesDisponibles {
                    Section(creation ? "Créer un compte" : "Se connecter") {
                        TextField("Adresse e-mail", text: $email)
                            .keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        SecureField("Mot de passe (8 caractères minimum)", text: $motDePasse)

                        PrimaryButton(title: creation ? "Créer mon compte" : "Se connecter",
                                      isDisabled: !champsValides || enCours) {
                            valider()
                        }

                        Button(creation
                               ? "J'ai déjà un compte"
                               : "Créer un compte") {
                            creation.toggle()
                            erreur = nil
                        }
                        .font(.footnote)
                    }

                    if let erreur {
                        Section {
                            Text(erreur).foregroundStyle(Theme.Colors.warning)
                        }
                    }

                    Section {
                        Text("Le compte est facultatif : vous pouvez réserver sans. Il sert à retrouver vos réservations sur vos autres appareils et à les transmettre au loueur.")
                            .font(.footnote)
                            .foregroundStyle(Theme.Colors.inkSoft)
                    }
                } else {
                    Section {
                        Text("La synchronisation n'est pas configurée sur cette version. Vos réservations restent sur cet appareil.")
                            .font(.footnote)
                            .foregroundStyle(Theme.Colors.inkSoft)
                    }
                }
            }
            .navigationTitle("Mon compte")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Fermer") { dismiss() }
                }
            }
        }
    }

    private func valider() {
        enCours = true
        erreur = nil
        Task {
            do {
                if creation {
                    try await session.creerCompte(email: email, motDePasse: motDePasse)
                } else {
                    try await session.seConnecter(email: email, motDePasse: motDePasse)
                }
                enCours = false
                dismiss()
            } catch {
                enCours = false
                erreur = AccountSession.message(for: error, connexion: !creation)
            }
        }
    }
}

// MARK: - Planning du loueur
//
// Comme AccountSession plus haut, ce code vit dans ce fichier parce que le
// projet Xcode référence ses sources une par une : un fichier neuf ne serait
// pas compilé tant qu'il n'a pas été ajouté à la cible à la main.

/// Le planning complet, pour le compte du loueur.
///
/// Pendant de `VB.state.loueur` et des écoutes `watchToutes…` côté web : les
/// deux doivent évoluer ensemble.
///
/// ⚠️ `estLoueur` décide de ce que l'application AFFICHE, jamais de ce qu'elle
/// a le DROIT de lire. L'autorité est dans `firestore.rules` : un appareil qui
/// forcerait ce booléen verrait un onglet de plus et une requête refusée.
///
/// À noter : c'est la **première lecture temps réel** de l'application iOS.
/// Jusqu'ici elle écrivait dans Firestore sans jamais en lire — limite
/// consignée dans `SETUP-FIREBASE.md`. Le client, lui, ne lit toujours pas :
/// seul le loueur le fait. C'est le prochain maillon.
@MainActor
final class LoueurStore: ObservableObject {
    @Published private(set) var estLoueur = false
    @Published private(set) var reservations: [Reservation] = []

    #if canImport(FirebaseFirestore)
    private var ecoute: ListenerRegistration?
    #endif

    /// Vérifie le rôle du compte, puis suit tout le magasin si c'est le loueur.
    /// Appelée à chaque changement de session ; `uid` à `nil` remet à zéro.
    func suivre(uid: String?) async {
        arreter()
        guard let uid, !uid.isEmpty else {
            estLoueur = false
            reservations = []
            return
        }

        #if canImport(FirebaseFirestore)
        guard FirebaseSupport.isAvailable else { estLoueur = false; return }

        // `config/admins` est lisible par tous (`allow read: if true`) : cette
        // lecture ne demande aucun privilège, et n'en donne aucun.
        do {
            let snap = try await Firestore.firestore().collection("config").document("admins").getDocument()
            let data = snap.data() ?? [:]

            // Par adresse e-mail VÉRIFIÉE. Pendant exact de `estLoueurParEmail()`
            // dans firestore.rules et de `VB.Remote.estLoueur()` côté web.
            //
            // ⚠️ `isEmailVerified` n'est pas décoratif : Firebase Auth laisse
            // créer un compte avec n'importe quelle adresse sans la prouver.
            // Sans cette condition, il suffirait de s'inscrire avec l'adresse
            // du loueur pour devenir le loueur.
            //
            // On abaisse l'adresse du compte, jamais les entrées de la liste :
            // une entrée mal saisie échoue des deux côtés de la même façon.
            let emails = data["emails"] as? [String] ?? []
            let email = (Auth.auth().currentUser?.email ?? "")
                .trimmingCharacters(in: .whitespaces)
                .lowercased()
            let verifiee = Auth.auth().currentUser?.isEmailVerified ?? false

            if verifiee && !email.isEmpty && emails.contains(email) {
                estLoueur = true
            } else {
                // Hérité : la liste d'identifiants, conservée pour ne pas
                // enfermer dehors une configuration déjà en place.
                let uids = data["uids"] as? [String] ?? []
                estLoueur = uids.contains(uid)
            }
        } catch {
            // Indéterminé : on retombe sur « client ordinaire ». Se tromper
            // dans ce sens ne montre rien de trop ; l'inverse si.
            print("[Loueur] Rôle indéterminé : \(error.localizedDescription)")
            estLoueur = false
        }

        guard estLoueur else { return }

        // La même collection que le client, SANS le filtre `uid ==`. Les règles
        // n'acceptent cette requête que pour un compte listé dans
        // `config/admins` ; pour tout autre, elle échoue.
        ecoute = Firestore.firestore().collection("reservations")
            .addSnapshotListener { [weak self] snapshot, error in
                if let error {
                    print("[Loueur] Planning non synchronisé : \(error.localizedDescription)")
                    return
                }
                let documents = snapshot?.documents ?? []
                Task { @MainActor in
                    self?.reservations = documents.compactMap { Self.decoder($0.data()["payload"]) }
                        .sorted { $0.startDate < $1.startDate }
                }
            }
        #else
        estLoueur = false
        #endif
    }

    func arreter() {
        #if canImport(FirebaseFirestore)
        ecoute?.remove()
        ecoute = nil
        #endif
    }

    /// `payload` porte la réservation complète en JSON, encodée en ISO 8601 par
    /// `ReservationStore.encodePayload`. Un document illisible est ignoré
    /// plutôt que de faire tomber tout le planning.
    private static func decoder(_ payload: Any?) -> Reservation? {
        guard let json = payload as? String, let data = json.data(using: .utf8) else { return nil }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(Reservation.self, from: data)
    }

    // MARK: Chiffres du jour

    func departs(le jour: Date = .now) -> [Reservation] {
        let calendar = Calendar.current
        return reservations.filter {
            $0.status != .cancelled && calendar.isDate($0.startDate, inSameDayAs: jour)
        }
    }

    func retours(le jour: Date = .now) -> [Reservation] {
        let calendar = Calendar.current
        return reservations.filter {
            $0.status != .cancelled && calendar.isDate($0.endDate, inSameDayAs: jour)
        }
    }

    /// Filtre du planning. `nil` = toutes périodes confondues.
    func planning(_ periode: Reservation.Periode?) -> [Reservation] {
        reservations
            .filter { periode == nil || $0.periode() == periode }
            .sorted { $0.startDate < $1.startDate }
    }
}

/// Le planning du loueur : ce qui part aujourd'hui, et toutes les réservations.
///
/// Pendant de `VB.viewLoueur()` côté web.
///
/// Pas de bouton « Annuler » dans la liste : annuler rend les vélos au stock,
/// émet un avoir et rembourse. À un geste près du planning de tous les clients,
/// c'est trop facile à déclencher par erreur. L'annulation reste sur l'écran de
/// détail, où l'on a sous les yeux ce qu'on annule.
struct LoueurView: View {
    @EnvironmentObject private var loueur: LoueurStore
    @State private var periode: Reservation.Periode? = .avenir

    private let bike = BikeCatalog.crossoverE

    var body: some View {
        NavigationStack {
            List {
                sectionAujourdhui

                let departs = loueur.departs()
                if !departs.isEmpty {
                    Section("À préparer ce matin") {
                        ForEach(departs) { r in
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(r.customerLastName) \(r.customerFirstName)")
                                    .font(Theme.Fonts.body(14, weight: .semibold))
                                Text("\(r.quantity) vélo\(r.quantity > 1 ? "s" : "")"
                                     + (bike.showsSize(of: r) ? " · \(r.variantLabel ?? "—")" : "")
                                     + (r.includesDelivery ? " · livraison à domicile" : ""))
                                    .font(Theme.Fonts.body(12))
                                    .foregroundStyle(Theme.Colors.inkSoft)
                                Text("\(r.customerCountryCode) \(r.customerPhone)")
                                    .font(Theme.Fonts.body(12))
                                    .foregroundStyle(Theme.Colors.inkSoft)
                            }
                        }
                    }
                }

                Section {
                    Picker("Période", selection: $periode) {
                        ForEach(Reservation.Periode.allCases, id: \.self) { p in
                            Text(p.label).tag(Optional(p))
                        }
                        Text("Toutes").tag(Optional<Reservation.Periode>.none)
                    }
                    .pickerStyle(.menu)
                }

                let liste = loueur.planning(periode)
                Section(periode?.label ?? "Toutes") {
                    if liste.isEmpty {
                        Text("Aucune réservation dans cette vue.")
                            .font(Theme.Fonts.body(13))
                            .foregroundStyle(Theme.Colors.inkSoft)
                    } else {
                        ForEach(liste) { r in
                            // Vers une fiche à part, et non vers
                            // `ReservationDetailView` : celle-ci lit le magasin
                            // LOCAL, qui ne contient pas les réservations des
                            // autres clients. Le planning du loueur vient de
                            // Firestore ; la fiche prend donc la réservation
                            // telle quelle, par valeur.
                            NavigationLink { LoueurDetailView(reservation: r) } label: {
                                ligne(r)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Loueur")
        }
    }

    private var sectionAujourdhui: some View {
        Section("Aujourd'hui") {
            let departs = loueur.departs()
            let retours = loueur.retours()
            // Réutilise le calcul de disponibilité du magasin : une seule
            // implémentation, pas une copie de plus.
            let dehors = ReservationStore.reservedQuantity(
                among: loueur.reservations, bikeId: bike.id, variantId: nil, on: .now)

            chiffre("Départs", "\(departs.reduce(0) { $0 + $1.quantity }) (\(departs.count) résa.)")
            chiffre("Retours", "\(retours.reduce(0) { $0 + $1.quantity }) (\(retours.count) résa.)")
            chiffre("Vélos dehors", "\(dehors) / \(bike.totalUnits)")
            ForEach(bike.variants) { v in
                chiffre("Disponibles \(v.size)",
                        "\(ReservationStore.availableUnits(among: loueur.reservations, for: bike, variant: v, on: .now)) / \(v.units)")
            }
        }
    }

    private func chiffre(_ label: String, _ valeur: String) -> some View {
        HStack {
            Text(label).font(Theme.Fonts.body(14))
            Spacer()
            Text(valeur)
                .font(Theme.Fonts.body(14, weight: .semibold))
                .foregroundStyle(Theme.Colors.ink)
                .monospacedDigit()
        }
    }

    private func ligne(_ r: Reservation) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text("\(r.customerLastName) \(r.customerFirstName)")
                .font(Theme.Fonts.body(14, weight: .semibold))
            Text("\(r.startDate.formatted(.dateTime.day().month(.abbreviated))) → \(r.endDate.formatted(.dateTime.day().month(.abbreviated))) · \(r.quantity) vélo\(r.quantity > 1 ? "s" : "")"
                 + (bike.showsSize(of: r) ? " · \(r.variantLabel ?? "—")" : ""))
                .font(Theme.Fonts.body(12))
                .foregroundStyle(Theme.Colors.inkSoft)
            Text("\(r.pricingLabel) · \(r.totalPrice.eur)"
                 + (r.invoiceNumber.map { " · \($0)" } ?? ""))
                .font(Theme.Fonts.body(12))
                .foregroundStyle(Theme.Colors.inkSoft)
        }
    }
}

/// Fiche d'une réservation vue par le loueur. **Lecture seule.**
///
/// Asymétrie assumée avec le web, à refermer ensuite : là-bas, le loueur qui
/// ouvre une réservation retrouve le bouton d'annulation, que les règles
/// Firestore l'autorisent à utiliser. Ici, non — annuler pour le compte d'un
/// client demande de câbler le chemin distant sur une réservation qui n'est pas
/// dans le magasin local, et ce code ne peut pas être compilé dans
/// l'environnement où il a été écrit. Mieux vaut un écran qui lit honnêtement
/// qu'un bouton d'annulation jamais exécuté.
struct LoueurDetailView: View {
    let reservation: Reservation

    private static let dateFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateStyle = .long
        formatter.locale = Locale(identifier: "fr_FR")
        return formatter
    }()

    var body: some View {
        List {
            Section("Client") {
                ligne("Nom", "\(reservation.customerLastName) \(reservation.customerFirstName)")
                ligne("Téléphone", "\(reservation.customerCountryCode) \(reservation.customerPhone)")
                ligne("E-mail", reservation.customerEmail)
            }

            Section("Location") {
                ligne("Du", Self.dateFormatter.string(from: reservation.startDate))
                ligne("Au", Self.dateFormatter.string(from: reservation.endDate))
                ligne("Formule", reservation.pricingLabel)
                if BikeCatalog.crossoverE.showsSize(of: reservation) {
                    ligne("Taille", reservation.variantLabel ?? "—")
                }
                ligne("Vélos", "\(reservation.quantity)")
                ForEach(reservation.extras ?? []) { extra in
                    ligne(extra.label, "\(extra.quantity) × \(extra.unitPrice.eur)")
                }
                if reservation.includesDelivery {
                    ligne("Livraison", reservation.deliveryFee.eur)
                }
                ligne("Total", reservation.totalPrice.eur)
            }

            Section("Suivi") {
                ligne("Statut", reservation.status == .cancelled ? "Annulée" : "Confirmée")
                if let numero = reservation.invoiceNumber { ligne("Facture", numero) }
                if let avoir = reservation.creditNoteNumber { ligne("Avoir", avoir) }
                if let reference = reservation.paymentReference { ligne("Encaissement", reference) }
            }

            if !reservation.notes.isEmpty {
                Section("Remarques du client") {
                    Text(reservation.notes)
                        .font(Theme.Fonts.body(13))
                        .foregroundStyle(Theme.Colors.ink)
                }
            }
        }
        .navigationTitle("\(reservation.customerLastName) \(reservation.customerFirstName)")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func ligne(_ label: String, _ valeur: String) -> some View {
        HStack(alignment: .top) {
            Text(label).font(Theme.Fonts.body(14)).foregroundStyle(Theme.Colors.inkSoft)
            Spacer(minLength: 12)
            Text(valeur)
                .font(Theme.Fonts.body(14))
                .foregroundStyle(Theme.Colors.ink)
                .multilineTextAlignment(.trailing)
        }
    }
}
