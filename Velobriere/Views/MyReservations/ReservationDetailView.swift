import SwiftUI

struct ReservationDetailView: View {
    let reservationID: UUID

    @EnvironmentObject private var reservationStore: ReservationStore
    @EnvironmentObject private var invoiceStore: InvoiceStore

    @State private var showsCancelConfirmation = false
    @State private var isCancelling = false
    @State private var cancellationResultMessage: String?

    private let paymentService: PaymentService = SimulatedPaymentService()

    private static let dateFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateStyle = .long
        formatter.locale = Locale(identifier: "fr_FR")
        return formatter
    }()

    private var reservation: Reservation? {
        reservationStore.reservation(withID: reservationID)
    }

    var body: some View {
        Group {
            if let reservation {
                content(for: reservation)
            } else {
                EmptyStateView(
                    title: "Réservation introuvable",
                    message: "Cette réservation a été supprimée.",
                    systemImage: "calendar.badge.exclamationmark"
                )
            }
        }
        .background(Theme.Colors.background)
        .navigationTitle("Réservation")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func content(for reservation: Reservation) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Spacing.md) {
                summaryCard(reservation)

                if reservation.status == .cancelled {
                    cancelledCard(reservation)
                } else if CancellationPolicy.incursFee(departure: CancellationPolicy.departure(for: reservation)) {
                    feeWarningCard(reservation)
                }

                documentsCard(reservation)

                if reservation.status != .cancelled {
                    cancelButton(reservation)
                }
            }
            .padding(Theme.Spacing.md)
        }
        .confirmationDialog(
            "Annuler cette réservation ?",
            isPresented: $showsCancelConfirmation,
            titleVisibility: .visible
        ) {
            Button("Confirmer l'annulation", role: .destructive) {
                cancel(reservation)
            }
            Button("Conserver ma réservation", role: .cancel) {}
        } message: {
            Text(CancellationPolicy.warningMessage(amount: reservation.paidAmount, departure: CancellationPolicy.departure(for: reservation)))
        }
        .alert("Réservation annulée", isPresented: Binding(
            get: { cancellationResultMessage != nil },
            set: { if !$0 { cancellationResultMessage = nil } }
        )) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(cancellationResultMessage ?? "")
        }
    }

    // MARK: - Cartes

    private func summaryCard(_ reservation: Reservation) -> some View {
        card(title: "Votre location") {
            row("Vélo", reservation.bikeName)
            if let variantLabel = reservation.variantLabel {
                row("Taille", variantLabel)
            }
            row("Du", Self.dateFormatter.string(from: reservation.startDate))
            row("Au", Self.dateFormatter.string(from: reservation.endDate))
            row("Formule", reservation.pricingLabel)
            row("Vélos", "\(reservation.quantity)")
            ForEach(reservation.extras ?? []) { extra in
                row(extra.label, "× \(extra.quantity)")
            }
            if reservation.includesDelivery {
                row("Livraison", "Incluse")
            }
            Divider()
            HStack {
                Text(reservation.depositPaid == nil ? "Montant payé" : "Acompte payé")
                    .font(Theme.Fonts.body(15, weight: .semibold))
                    .foregroundStyle(Theme.Colors.ink)
                Spacer()
                Text(reservation.paidAmount.eur)
                    .font(Theme.Fonts.body(17, weight: .bold))
                    .foregroundStyle(Theme.Colors.primaryStrong)
            }
            if reservation.depositPaid != nil {
                HStack {
                    Text("Solde à la remise du vélo")
                        .font(Theme.Fonts.body(14))
                        .foregroundStyle(Theme.Colors.inkSoft)
                    Spacer()
                    Text(reservation.balanceDue.eur)
                        .font(Theme.Fonts.body(14))
                        .foregroundStyle(Theme.Colors.inkSoft)
                }
            }
            if let method = reservation.paymentMethod {
                Text("Réglé par \(method.label)")
                    .font(Theme.Fonts.body(12))
                    .foregroundStyle(Theme.Colors.inkSoft)
            }
        }
    }

    private func feeWarningCard(_ reservation: Reservation) -> some View {
        HStack(alignment: .top, spacing: Theme.Spacing.sm) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(Theme.Colors.warning)
            VStack(alignment: .leading, spacing: 4) {
                Text(CancellationPolicy.noticeTitle(departure: CancellationPolicy.departure(for: reservation)))
                    .font(Theme.Fonts.body(13, weight: .semibold))
                    .foregroundStyle(Theme.Colors.ink)
                Text(CancellationPolicy.noticeBody(amount: reservation.paidAmount, departure: CancellationPolicy.departure(for: reservation)))
                    .font(Theme.Fonts.body(12))
                    .foregroundStyle(Theme.Colors.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(Theme.Spacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.Colors.warning.opacity(0.1))
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous)
                .stroke(Theme.Colors.warning, lineWidth: 1)
        )
    }

    private func cancelledCard(_ reservation: Reservation) -> some View {
        card(title: "Annulation") {
            if let cancelledAt = reservation.cancelledAt {
                row("Annulée le", Self.dateFormatter.string(from: cancelledAt))
            }
            if let fee = reservation.cancellationFee, fee > 0 {
                row("Frais retenus", fee.eur)
            }
            if let refunded = reservation.refundedAmount {
                HStack {
                    Text("Remboursé")
                        .font(Theme.Fonts.body(15, weight: .semibold))
                        .foregroundStyle(Theme.Colors.ink)
                    Spacer()
                    Text(refunded.eur)
                        .font(Theme.Fonts.body(17, weight: .bold))
                        .foregroundStyle(Theme.Colors.primaryStrong)
                }
            }
        }
    }

    private func documentsCard(_ reservation: Reservation) -> some View {
        let documents = invoiceStore.invoices(for: reservation.id)
        return card(title: "Factures et avoirs") {
            if documents.isEmpty {
                Text("Aucun document pour cette réservation.")
                    .font(Theme.Fonts.body(13))
                    .foregroundStyle(Theme.Colors.inkSoft)
            } else {
                ForEach(documents) { invoice in
                    NavigationLink(value: invoice) {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(invoice.kind.label) \(invoice.number)")
                                    .font(Theme.Fonts.body(13, weight: .semibold))
                                    .foregroundStyle(Theme.Colors.ink)
                                Text(invoice.total.eur)
                                    .font(Theme.Fonts.body(12))
                                    .foregroundStyle(Theme.Colors.inkSoft)
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(Theme.Colors.sage)
                        }
                    }
                    .buttonStyle(.plain)
                    if invoice.id != documents.last?.id { Divider() }
                }
            }
        }
    }

    private func cancelButton(_ reservation: Reservation) -> some View {
        Button {
            showsCancelConfirmation = true
        } label: {
            Text(isCancelling ? "Annulation en cours…" : "Annuler ma réservation")
                .font(Theme.Fonts.body(15, weight: .semibold))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 14)
                .foregroundStyle(Theme.Colors.warning)
                .background(Theme.Colors.surface)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                        .stroke(Theme.Colors.warning, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .disabled(isCancelling)
    }

    // MARK: - Actions

    private func cancel(_ reservation: Reservation) {
        isCancelling = true
        let fee = CancellationPolicy.fee(amount: reservation.paidAmount, departure: CancellationPolicy.departure(for: reservation))
        let refund = CancellationPolicy.refund(amount: reservation.paidAmount, departure: CancellationPolicy.departure(for: reservation))

        Task {
            var creditNoteNumber: String?
            // Rien à rembourser (location commencée) : pas d'avoir à émettre.
            if refund > 0 {
                if let reference = reservation.paymentReference {
                    _ = try? await paymentService.refund(amount: refund, originalReference: reference)
                }
                // L'avoir est demandé au serveur, qui le numérote et recalcule
                // frais et remboursement depuis la facture déjà émise.
                creditNoteNumber = await invoiceStore.issueCreditNote(
                    for: reservation,
                    refundAmount: refund,
                    feeAmount: fee
                ).number
            }
            do {
                try await reservationStore.cancelSynchronised(
                    reservation.id, fee: fee, refund: refund, creditNoteNumber: creditNoteNumber
                )
            } catch {
                isCancelling = false
                cancellationResultMessage = "Annulation impossible : " + error.localizedDescription
                return
            }
            isCancelling = false
            cancellationResultMessage = CancellationPolicy.resultMessage(
                fee: fee,
                refund: refund,
                creditNoteNumber: creditNoteNumber
            )
        }
    }

    // MARK: - Helpers

    private func row(_ label: String, _ value: String) -> some View {
        HStack(alignment: .top) {
            Text(label)
                .font(Theme.Fonts.body(13))
                .foregroundStyle(Theme.Colors.inkSoft)
            Spacer(minLength: Theme.Spacing.sm)
            Text(value)
                .font(Theme.Fonts.body(13, weight: .semibold))
                .foregroundStyle(Theme.Colors.ink)
                .multilineTextAlignment(.trailing)
        }
    }

    private func card<Content: View>(title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Theme.Spacing.sm) {
            Text(title.uppercased())
                .font(Theme.Fonts.body(12, weight: .semibold))
                .tracking(1.5)
                .foregroundStyle(Theme.Colors.sage)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Theme.Spacing.md)
        .background(Theme.Colors.surface)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous)
                .stroke(Theme.Colors.line, lineWidth: 1)
        )
    }
}
