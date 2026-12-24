import Foundation

/// Textes légaux de l'application.
///
/// ⚠️ Ces documents sont des **squelettes** : ils posent la structure et les
/// clauses usuelles, mais chaque `[À COMPLÉTER : …]` doit être renseigné par
/// Mar'O Velo, et l'ensemble doit être relu par un professionnel du droit
/// avant publication sur l'App Store.
///
/// L'adresse et le téléphone pré-remplis proviennent de la charte graphique
/// fournie par le client ; ils restent à confirmer.
enum LegalContent {

    static let all: [LegalDocument] = [mentionsLegales, confidentialite, conditionsLocation]

    // MARK: - Mentions légales

    static let mentionsLegales = LegalDocument(
        id: "mentions-legales",
        title: "Mentions légales",
        summary: "Identification de l'éditeur de l'application et de l'hébergeur des données.",
        lastUpdated: "[À COMPLÉTER : date de mise à jour]",
        sections: [
            .init(
                id: "editeur",
                heading: "Éditeur de l'application",
                body: """
                Mar'O Velo — location de vélos électriques
                135 Kermouraud, 44410 Saint-Lyphard, France
                Téléphone : 06 07 34 37 97

                Forme juridique : [À COMPLÉTER : SARL, EI, SAS…]
                Capital social : [À COMPLÉTER : montant, si société]
                SIRET : [À COMPLÉTER : numéro SIRET]
                RCS : [À COMPLÉTER : ville et numéro d'immatriculation]
                TVA : non applicable, article 293 B du CGI (franchise en base)
                Adresse e-mail : [À COMPLÉTER : adresse de contact]
                Directeur de la publication : [À COMPLÉTER : nom et prénom]
                """
            ),
            .init(
                id: "hebergement",
                heading: "Hébergement des données",
                body: """
                Dans cette version de l'application, les demandes de réservation sont enregistrées uniquement sur l'appareil de l'utilisateur. Aucune donnée n'est transmise à un serveur distant.

                Lorsqu'un service de réception des réservations sera mis en place, l'hébergeur sera :
                [À COMPLÉTER : raison sociale, adresse et téléphone de l'hébergeur]
                """
            ),
            .init(
                id: "propriete",
                heading: "Propriété intellectuelle",
                body: """
                La marque Mar'O Velo, son logo, sa charte graphique ainsi que les contenus de l'application sont protégés. Toute reproduction, même partielle, sans autorisation écrite préalable est interdite.

                Les marques et visuels des vélos présentés appartiennent à leurs titulaires respectifs.
                """
            ),
            .init(
                id: "contact",
                heading: "Nous contacter",
                body: """
                Pour toute question relative à l'application ou à une réservation :
                Téléphone : 06 07 34 37 97
                E-mail : [À COMPLÉTER : adresse de contact]
                """
            )
        ]
    )

    // MARK: - Politique de confidentialité

    static let confidentialite = LegalDocument(
        id: "confidentialite",
        title: "Politique de confidentialité",
        summary: "Quelles données sont collectées, pourquoi, combien de temps, et vos droits.",
        lastUpdated: "[À COMPLÉTER : date de mise à jour]",
        sections: [
            .init(
                id: "responsable",
                heading: "Responsable du traitement",
                body: """
                Mar'O Velo, 135 Kermouraud, 44410 Saint-Lyphard.
                Contact : [À COMPLÉTER : adresse e-mail dédiée aux demandes RGPD]

                Compte tenu de la taille de l'activité, aucun délégué à la protection des données (DPO) n'a été désigné.
                """
            ),
            .init(
                id: "donnees",
                heading: "Données collectées",
                body: """
                Lors d'une demande de réservation, l'application recueille :
                • votre prénom et votre nom ;
                • votre indicatif pays et votre numéro de téléphone ;
                • votre adresse e-mail ;
                • les dates, la formule et le nombre de vélos souhaités ;
                • les remarques que vous saisissez librement.

                L'application ne collecte aucune donnée de localisation, n'utilise aucun traceur publicitaire et ne réalise aucune mesure d'audience.
                """
            ),
            .init(
                id: "finalite",
                heading: "Finalité et base légale",
                body: """
                Ces données servent exclusivement à traiter votre demande de réservation, à vous recontacter pour la confirmer et à exécuter la location.

                La base légale est l'exécution de mesures précontractuelles et du contrat de location, au sens de l'article 6.1.b du RGPD. Aucun consentement distinct n'est requis pour ces données, qui sont nécessaires à la réservation.
                """
            ),
            .init(
                id: "stockage",
                heading: "Où sont stockées vos données",
                body: """
                Dans cette version, vos données restent enregistrées localement sur votre appareil et ne sont transmises à aucun serveur. Désinstaller l'application les efface.

                [À COMPLÉTER : à réécrire dès qu'un service d'envoi des réservations sera mis en place — préciser le destinataire, l'hébergeur et le lieu d'hébergement des données.]
                """
            ),
            .init(
                id: "destinataires",
                heading: "Destinataires",
                body: """
                Vos données sont destinées aux seules personnes habilitées de Mar'O Velo chargées de la gestion des locations. Elles ne sont ni vendues, ni cédées, ni transmises à des tiers à des fins commerciales.

                [À COMPLÉTER : lister les éventuels sous-traitants — outil d'e-mailing, prestataire de paiement, logiciel de gestion.]
                """
            ),
            .init(
                id: "conservation",
                heading: "Durée de conservation",
                body: """
                [À COMPLÉTER : durée retenue — par exemple 3 ans à compter de la dernière location pour les données clients, et la durée légale applicable pour les pièces comptables.]
                """
            ),
            .init(
                id: "droits",
                heading: "Vos droits",
                body: """
                Vous disposez d'un droit d'accès, de rectification, d'effacement, de limitation et d'opposition, ainsi que d'un droit à la portabilité de vos données.

                Pour les exercer, écrivez à [À COMPLÉTER : adresse e-mail dédiée] ou à l'adresse postale ci-dessus. Une réponse vous sera apportée dans un délai d'un mois.

                Vous pouvez également supprimer directement une demande de réservation depuis l'onglet « Réservations » de l'application.

                Si vous estimez que vos droits ne sont pas respectés, vous pouvez introduire une réclamation auprès de la CNIL (www.cnil.fr).
                """
            ),
            .init(
                id: "securite",
                heading: "Sécurité",
                body: """
                Vos données bénéficient des protections offertes par le système d'exploitation de votre appareil.

                [À COMPLÉTER : décrire les mesures de sécurité mises en place côté serveur lorsque celui-ci existera — chiffrement, contrôle d'accès, sauvegardes.]
                """
            )
        ]
    )

    // MARK: - Conditions générales de location

    static let conditionsLocation = LegalDocument(
        id: "cgl",
        title: "Conditions générales de location",
        summary: "Réservation, tarifs, garantie, responsabilité, annulation et restitution.",
        lastUpdated: "[À COMPLÉTER : date de mise à jour]",
        sections: [
            .init(
                id: "objet",
                heading: "1. Objet",
                body: """
                Les présentes conditions régissent la location de vélos à assistance électrique proposée par Mar'O Velo via l'application, à l'exclusion de toute autre condition.

                Toute réservation implique l'acceptation sans réserve des présentes conditions.
                """
            ),
            .init(
                id: "reservation",
                heading: "2. Réservation",
                body: """
                Le contrat est formé au paiement de l'acompte. Un acompte de 30 % du prix total est réglé en ligne à la réservation ; le solde est réglé à la remise du vélo.

                [À COMPLÉTER : qualification de la somme versée à la réservation — « acompte » ou « arrhes » (article L214-1 du Code de la consommation), à faire valider par un juriste. Le terme n'est pas indifférent : il fixe ce que chaque partie peut faire en cas de désistement.]

                Mar'O Velo vous recontacte pour arrêter les modalités de retrait ou de livraison.

                Âge minimum du locataire : [À COMPLÉTER : âge requis]
                Pièces à présenter au retrait : [À COMPLÉTER : pièce d'identité, justificatif de domicile…]
                """
            ),
            .init(
                id: "tarifs",
                heading: "3. Tarifs",
                body: """
                • Demi-journée (9h – 13h) : 19 €
                • Journée (9h – 19h) : 29 €
                • Week-end (du vendredi 19h au dimanche 19h) : 59 €
                • Semaine (7 jours consécutifs) : 139 €

                L'antivol est inclus avec chaque vélo.
                Le casque et le panier sont proposés en option, à 1 € par jour et par vélo. Les jours facturés suivent la formule : un jour pour la demi-journée et la journée, deux pour le week-end, sept pour la semaine.
                La livraison est proposée en option à 15 €, dans un rayon de 15 km.

                Tarifs en euros, par vélo. Les prix affichés sont nets et définitifs : TVA non applicable, article 293 B du CGI.

                Modalités de paiement : [À COMPLÉTER : moment du paiement et moyens acceptés.]
                """
            ),
            .init(
                id: "garantie",
                heading: "4. Dépôt de garantie",
                body: """
                [À COMPLÉTER : montant du dépôt de garantie, forme — empreinte bancaire, chèque non encaissé —, et délai de restitution après retour du vélo.]
                """
            ),
            .init(
                id: "usage",
                heading: "5. Conditions d'utilisation",
                body: """
                Le locataire s'engage à :
                • respecter le code de la route ;
                • ne pas prêter le vélo à un tiers non déclaré ;
                • utiliser systématiquement l'antivol fourni avec le vélo lors de tout stationnement ;
                • ne pas transporter de passager ni de charge excédant les préconisations du constructeur ;
                • ne pas pratiquer d'usage sportif intensif ou tout-terrain.

                Le port du casque est obligatoire pour les enfants de moins de 12 ans. Il est vivement recommandé à tous ; un casque peut être ajouté à la réservation, en option.

                Les vélos sont des vélos à assistance électrique conformes à la réglementation applicable, dont l'assistance se coupe à 25 km/h. Toute tentative de débridage est interdite et engage la seule responsabilité du locataire.
                """
            ),
            .init(
                id: "responsabilite",
                heading: "6. Responsabilité, vol et détérioration",
                body: """
                Le vélo est remis en bon état de fonctionnement. Un état des lieux est établi au départ et au retour.

                Le locataire est responsable du vélo et des accessoires pendant toute la durée de la location.

                [À COMPLÉTER : conditions de prise en charge en cas de vol — dépôt de plainte, franchise applicable, restitution de l'antivol.]
                [À COMPLÉTER : conditions de facturation en cas de casse ou de détérioration, et grille de refacturation le cas échéant.]
                """
            ),
            .init(
                id: "assurance",
                heading: "7. Assurance",
                body: """
                Mar'O Velo est couvert par une assurance responsabilité civile professionnelle :
                [À COMPLÉTER : nom de l'assureur, numéro de contrat et étendue géographique.]

                [À COMPLÉTER : préciser ce qui reste à la charge du locataire et si sa propre responsabilité civile est requise.]
                """
            ),
            .init(
                id: "annulation",
                heading: "8. Annulation et rétractation",
                body: """
                Conditions appliquées par l'application :
                • annulation plus de 48 heures avant l'heure de départ : l'acompte est remboursé intégralement, sans frais ;
                • annulation 48 heures ou moins avant l'heure de départ : 50 % de l'acompte sont retenus ;
                • après l'heure de départ, la location est commencée : aucun remboursement.

                Aucun frais de dossier n'est retenu sur un remboursement.

                Heure de départ : 9 h pour la demi-journée et la journée, 19 h pour le week-end, 9 h pour la semaine.

                Le remboursement est effectué sur le moyen de paiement d'origine et donne lieu à l'émission d'un avoir.

                [À COMPLÉTER : clause de rétractation, à faire rédiger ou valider par un juriste. La réservation à distance ouvre en principe un droit de rétractation de 14 jours. L'article L221-28, 12° du Code de la consommation en excepte les activités de loisirs qui doivent être fournies à une date ou une période déterminée, ce qui est susceptible de s'appliquer ici — mais l'exception ne joue que si elle est portée à la connaissance du client avant qu'il valide sa réservation.]
                """
            ),
            .init(
                id: "restitution",
                heading: "9. Restitution",
                body: """
                Le vélo est restitué à la date, à l'heure et au lieu convenus, dans l'état où il a été remis.

                [À COMPLÉTER : pénalité applicable en cas de retard et conditions de restitution anticipée.]
                """
            ),
            .init(
                id: "donnees",
                heading: "10. Données personnelles",
                body: """
                Le traitement des données personnelles est décrit dans la politique de confidentialité, accessible depuis cette même rubrique de l'application.
                """
            ),
            .init(
                id: "litiges",
                heading: "11. Réclamations et litiges",
                body: """
                Toute réclamation peut être adressée à [À COMPLÉTER : adresse e-mail de contact].

                Conformément au Code de la consommation, le client peut recourir gratuitement à un médiateur de la consommation :
                [À COMPLÉTER : nom, adresse et site du médiateur auquel Mar'O Velo adhère — l'adhésion à un dispositif de médiation est obligatoire pour les professionnels vendant à des particuliers.]

                Les présentes conditions sont soumises au droit français.
                """
            )
        ]
    )
}
