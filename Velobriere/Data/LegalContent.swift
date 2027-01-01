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
                Adresse e-mail : marovelo.location@gmail.com
                Directeur de la publication : [À COMPLÉTER : nom et prénom]
                """
            ),
            .init(
                id: "hebergement",
                heading: "Hébergement des données",
                body: """
                Dans cette version de l'application, les demandes de réservation sont enregistrées uniquement sur l'appareil de l'utilisateur. Aucune donnée n'est transmise à un serveur distant : l'application n'a pas d'hébergeur.

                Le site marovelo.fr a ses propres hébergeurs, indiqués dans ses mentions légales.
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
                E-mail : marovelo.location@gmail.com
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

                Au retrait du vélo, Mar'O Velo prend une photo de votre pièce d'identité (carte nationale d'identité, passeport ou France Identité), comme l'indiquent les conditions générales de location. L'application ne la demande pas et ne l'enregistre pas.
                Cette photo sert à vous identifier en cas de vol, de dommage ou de litige. Elle est effacée une fois la caution libérée, ou à la fin du dossier si un dommage, un vol ou un litige est en cours.
                [À COMPLÉTER : appareil ou service où la photo est conservée, et personnes qui y ont accès.]

                Aucune donnée de carte bancaire n'est enregistrée ni transmise par l'application : le paiement y est encore simulé.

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

                Les réservations faites sur le site marovelo.fr suivent la politique de confidentialité du site.
                """
            ),
            .init(
                id: "destinataires",
                heading: "Destinataires",
                body: """
                Vos données sont destinées aux seules personnes habilitées de Mar'O Velo chargées de la gestion des locations. Elles ne sont ni vendues, ni cédées, ni transmises à des tiers à des fins commerciales.

                Des prestataires interviennent pour les échanges et la location :
                • Google (Gmail), pour les échanges par e-mail ;
                • Revolut, pour le paiement et la caution. Le paiement dans l'application n'est pas encore actif.

                [À COMPLÉTER : logiciel de gestion ou de comptabilité, une fois choisi par Mar'O Velo.]
                """
            ),
            .init(
                id: "conservation",
                heading: "Durée de conservation",
                body: """
                • Coordonnées et réservations de moins de 120 € : trois ans à compter de la dernière location.
                • Réservations de 120 € et plus : dix ans à compter de la fin de la location, comme l'impose l'article L213-1 du Code de la consommation pour les contrats conclus en ligne.
                • Factures et avoirs : dix ans à compter de la clôture de l'exercice comptable, comme l'impose l'article L123-22 du Code de commerce.

                Les données gardées sur votre appareil s'effacent quand vous désinstallez l'application.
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
                Vos données restent sur votre appareil et bénéficient des protections offertes par son système d'exploitation. Aucune n'est transmise à un serveur.
                """
            )
        ]
    )

    // MARK: - Conditions générales de location

    static let conditionsLocation = LegalDocument(
        id: "cgl",
        title: "Conditions générales de location",
        summary: "Réservation, tarifs, garantie, responsabilité, annulation et restitution.",
        lastUpdated: "1er janvier 2027",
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
                Une demande effectuée dans l'application ne vaut pas confirmation. Mar'O Velo vous recontacte pour valider la disponibilité et arrêter les modalités de retrait ou de livraison.

                Le contrat est formé à la confirmation expresse par Mar'O Velo.

                Âge minimum du locataire : 18 ans
                Pièce à présenter sur place au retrait du vélo, obligatoire : carte nationale d'identité, passeport ou identité numérique France Identité. Mar'O Velo en prend une photo.
                """
            ),
            .init(
                id: "tarifs",
                heading: "3. Tarifs",
                body: """
                • Demi-journée (9h – 13h) : 19 €, sur demande par téléphone
                • Journée (9h – 19h) : 29 €
                • Week-end (du vendredi 19h au dimanche 19h) : 59 €
                • Semaine (7 jours consécutifs) : 139 €

                L'antivol et le support téléphone sont inclus avec chaque vélo.
                Le casque et le panier sont proposés en option, à 1 € par jour et par vélo. Les jours facturés suivent la formule : un jour pour la demi-journée et la journée, deux pour le week-end, sept pour la semaine.
                La livraison est proposée en option à 10 €, dans un rayon de 10 km.

                Tarifs en euros, par vélo. Les prix affichés sont nets et définitifs : TVA non applicable, article 293 B du CGI.

                Modalités de paiement : à la réservation, directement sur le site, par carte bancaire via Revolut, au choix un acompte de 30 % ou la totalité du montant.
                En cas d'acompte, le solde est réglé au retrait du vélo.
                """
            ),
            .init(
                id: "garantie",
                heading: "4. Dépôt de garantie",
                body: """
                Une caution de 500 € par vélo est demandée avant la remise du vélo. Elle est gérée via Revolut.

                • Location de moins de 7 jours : une empreinte bancaire est prise. Aucun débit n'est effectué, sauf mise en œuvre de la caution.
                • Location de 7 jours ou plus : le locataire enregistre sa carte avec authentification forte (3D Secure) et autorise Mar'O Velo à renouveler l'empreinte ou à débiter les sommes dues au titre de la caution jusqu'à la clôture du contrat.

                La carte doit être une carte physique Visa ou Mastercard au nom du locataire, valable jusqu'à la fin de la location. Les cartes virtuelles, prépayées ou rechargeables sont refusées. Sans carte conforme ou sans plafond suffisant, Mar'O Velo peut refuser de remettre le vélo.

                Après un retour sans dégât, la caution est libérée sous 48 heures. La banque peut mettre quelques jours de plus à faire réapparaître le montant.
                """
            ),
            .init(
                id: "usage",
                heading: "5. Conditions d'utilisation",
                body: """
                Le locataire s'engage à :
                • respecter le code de la route ;
                • ne pas prêter le vélo à un tiers non déclaré ;
                • utiliser systématiquement l'antivol fourni avec le vélo lors de tout stationnement, en attachant le cadre à un point fixe — un vélo seulement cadenassé sur lui-même n'est pas couvert par l'assurance ;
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

                En cas de vol, le locataire dépose plainte sous 48 heures et transmet le récépissé à Mar'O Velo. La somme de 500 € reste due.

                En cas de dégât, de perte ou de vol imputable au locataire, sont dus :
                • le coût réel de remise en état ou de remplacement, sur devis, facture ou selon le barème ci-dessous ;
                • 25 € de frais de dossier ;
                • une indemnité d'immobilisation de 14,50 € par jour (50 % du tarif journée), dans la limite de 7 jours.

                L'usure normale et les pannes dues à un défaut d'entretien ne sont pas facturées.

                Barème indicatif (le montant retenu ne dépasse pas le coût réel justifié) :
                • Vol ou non-restitution du vélo : 500 €
                • Cadre plié, fissuré ou cassé : 500 €
                • Batterie volée, perdue ou détruite : 450 à 500 €
                • Moteur endommagé (choc ou immersion) : 400 à 500 €
                • Écran ou console : 130 €
                • Chargeur : 80 €
                • Câblage ou capteur arraché : 65 €
                • Antivol : 40 €
                • Clé : 25 €
                • Casque, panier, porte-bagages ou siège enfant : 30 à 60 €
                • Porte-vélo de voiture : prix de remplacement, sur justificatif
                • Roue hors d'usage : 80 à 130 €
                • Roue voilée : 25 €
                • Dérailleur ou patte de dérailleur : 55 €
                • Pneu, selle, levier ou disque de frein : 35 €
                • Chaîne : 30 €
                • Éclairage : 25 €
                • Pédale, poignée ou béquille : 20 €
                • Crevaison : 15 €

                Avant tout prélèvement, le locataire reçoit par e-mail le détail des sommes et les justificatifs. Si le montant dépasse la caution, le solde est à payer sous 15 jours après réception du devis ou de la facture.
                """
            ),
            .init(
                id: "assurance",
                heading: "7. Assurance",
                body: """
                Mar'O Velo est couvert par une assurance responsabilité civile professionnelle :
                [À COMPLÉTER : nom de l'assureur, numéro de contrat et étendue géographique.]

                Le locataire doit disposer de sa propre assurance responsabilité civile.
                """
            ),
            .init(
                id: "annulation",
                heading: "8. Annulation et rétractation",
                body: """
                Conditions appliquées par l'application :
                • annulation plus de 48 heures avant l'heure de départ : remboursement intégral ;
                • annulation 48 heures ou moins avant l'heure de départ : 50 % du montant sont retenus ;
                • après l'heure de départ, la location est commencée : aucun remboursement.

                Heure de départ : 9 h pour la demi-journée et la journée, 19 h pour le week-end, 9 h pour la semaine.

                En cas d'acompte, la somme retenue ne dépasse pas le montant déjà versé.

                Le remboursement est effectué sur le moyen de paiement d'origine et donne lieu à l'émission d'un avoir.

                [À COMPLÉTER : clause de rétractation, à faire rédiger ou valider par un juriste. La réservation à distance ouvre en principe un droit de rétractation de 14 jours. L'article L221-28, 12° du Code de la consommation en excepte les activités de loisirs qui doivent être fournies à une date ou une période déterminée, ce qui est susceptible de s'appliquer ici — mais l'exception ne joue que si elle est portée à la connaissance du client avant qu'il valide sa réservation.]
                """
            ),
            .init(
                id: "restitution",
                heading: "9. Restitution",
                body: """
                Le vélo est restitué à la date, à l'heure et au lieu convenus, dans l'état où il a été remis.

                • Retard non signalé : au-delà de 30 minutes de tolérance, 10 € par heure entamée.
                • Vélo rendu anormalement sale (boue épaisse, sable incrusté) : 20 €.

                Une restitution anticipée ne donne lieu à aucun remboursement.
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
                Toute réclamation peut être adressée à marovelo.location@gmail.com.

                Conformément au Code de la consommation, le client peut recourir gratuitement à un médiateur de la consommation :
                [À COMPLÉTER : nom, adresse et site du médiateur auquel Mar'O Velo adhère — l'adhésion à un dispositif de médiation est obligatoire pour les professionnels vendant à des particuliers.]

                Les présentes conditions sont soumises au droit français.
                """
            )
        ]
    )
}
