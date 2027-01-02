/* Rendu des écrans. Chaque vue renvoie du HTML ; les gestionnaires sont
   attachés après insertion (voir app.js). */

window.VB = window.VB || {};

VB.esc = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

VB.docNeedsCompletion = doc => doc.sections.some(s => s.body.includes(VB.PLACEHOLDER_MARKER));

/* ---------- Fiche vélo ---------- */

VB.viewBike = () => {
  const bike = VB.BIKE;
  const variant = VB.variantById(VB.selectedVariantId);
  const avail = VB.availableOn(new Date(), variant.id);
  const level = VB.levelFor(avail, variant.units);

  return `
    <button class="back-link" data-action="go-home">‹ Accueil</button>

    <div class="split">
      <div>
        <!-- Une photo, pas la 3D : la 3D sert à composer, elle est dans le
             formulaire, là où l'on choisit les accessoires. -->
        <div class="hero-visual">
          <img src="${variant.image}" alt="${VB.esc(bike.name)}${VB.hasSizeChoice() ? ` taille ${VB.esc(variant.size)}` : ''}, ${VB.esc(variant.color)}">
        </div>

        ${VB.hasSizeChoice() ? `
        <div class="size-picker" role="group" aria-label="Taille du vélo">
          ${bike.variants.map(v => {
            const a = VB.availableOn(new Date(), v.id);
            return `
            <button class="size-option" data-variant="${v.id}" aria-pressed="${v.id === variant.id}">
              <img src="${v.image}" alt="" loading="lazy">
              <span class="size-name">${VB.esc(v.size)}</span>
              <span class="size-color">${VB.esc(v.color)}</span>
              <span class="avail-pill ${VB.levelFor(a, v.units)}"><i></i>${a}/${v.units}</span>
            </button>`;
          }).join('')}
        </div>
        <p class="visual-note">Un doute sur la taille ? Appelez-nous au
          <a href="${VB.CONTACT.phoneHref}">${VB.esc(VB.CONTACT.phone)}</a>.</p>` : `
        <p class="visual-note">Un seul modèle, une seule taille : tous nos vélos sont identiques.
          Une question ? Appelez-nous au
          <a href="${VB.CONTACT.phoneHref}">${VB.esc(VB.CONTACT.phone)}</a>.</p>`}

        <div class="page-head" style="margin-top:26px;">
          <p class="eyebrow">${VB.esc(bike.brand)}</p>
          <h1>${VB.esc(bike.name)}</h1>
          <p class="lede">${VB.esc(bike.tagline)}</p>
          <p style="margin:12px 0 0;">
            <span class="avail-pill ${level}"><i></i>${VB.hasSizeChoice() ? `Taille ${VB.esc(variant.size)} — ` : ''}${avail}/${variant.units} disponibles aujourd'hui</span>
          </p>
        </div>

        <div class="card">
          <p class="section-label">Points forts</p>
          <ul class="highlights">
            ${bike.highlights.map(h => `<li><span class="dot"></span>${VB.esc(h)}</li>`).join('')}
          </ul>
        </div>

        <!-- Le cargo s'annonce, il ne se réserve pas encore en ligne : voir le
             commentaire de VB.CARGO dans data.js. Pas de pastille de
             disponibilité, donc, puisque aucun compteur ne le suit. -->
        <div class="card">
          <p class="section-label">Autre vélo</p>
          <h2 style="margin:2px 0 4px; font-size:28px;">${VB.esc(VB.CARGO.name)}</h2>
          <p class="lede" style="margin:0 0 16px;">${VB.esc(VB.CARGO.tagline)}</p>
          ${VB.CARGO.tarifs.map(t => `
            <div class="price-row">
              <span class="label">${VB.esc(t.label)}<br><small class="price-schedule">${VB.esc(t.schedule)}</small></span>
              <span class="amount">${VB.formatEUR(t.price)}</span>
            </div>`).join('')}
          <p class="fine-print">Jour supplémentaire au-delà d'une semaine :
            +${VB.formatEUR(VB.CARGO.jourSupplementaire)}.<br>
            Réservation par téléphone uniquement, au
            <a href="${VB.CONTACT.phoneHref}">${VB.esc(VB.CONTACT.phone)}</a>.</p>
        </div>
      </div>

      <div class="split-sticky">
        <div class="card">
          <p class="section-label">Tarifs</p>
          ${bike.pricingOptions.map(o => `
            <div class="price-row">
              <span class="label">${VB.esc(o.label)}<br><small class="price-schedule">${VB.esc(o.schedule)}</small></span>
              ${o.surDemande
                ? `<a class="amount" href="${VB.CONTACT.phoneHref}">Sur demande</a>`
                : `<span class="amount">${VB.prixAffiche(o)}</span>`}
            </div>`).join('')}
          <p class="fine-print">${VB.esc(VB.joinFr(bike.inclus).toLowerCase().replace(/^./, c => c.toUpperCase()))} inclus avec chaque vélo.<br>
          ${bike.extras.map(x => VB.esc(x.label.toLowerCase())).join(' et ').replace(/^./, c => c.toUpperCase())} en option : +${VB.formatEUR(1)} par jour et par vélo.<br>
          Livraison en option : +${VB.formatEUR(bike.deliveryFee)} (rayon ${bike.deliveryRadiusKm} km).</p>
          <button class="btn btn-primary btn-block" style="margin-top:18px;" data-action="start-booking">
            Réserver ce vélo
          </button>
          <p style="text-align:center; margin:12px 0 0;">
            <button class="btn-link" type="button" data-action="go-fiche">Voir la fiche technique</button>
          </p>
        </div>
      </div>
    </div>
  `;
};

/* ---------- Fiche technique ---------- */

VB.viewFiche = () => {
  const bike = VB.BIKE;
  return `
    <button class="back-link" data-action="open-bike">‹ Retour au vélo</button>
    <div class="page-head">
      <p class="eyebrow">${VB.esc(bike.brand)}</p>
      <h1>Fiche technique</h1>
      <p class="lede">${VB.esc(bike.name)} — ${VB.esc(bike.tagline.toLowerCase())}</p>
    </div>

    <div class="split">
      <div>
        ${bike.ficheTechnique.map(g => `
        <div class="card">
          <h2 class="section-label">${VB.esc(g.titre)}</h2>
          <dl class="fiche">
            ${g.lignes.map(([nom, valeur]) => `
            <div class="price-row"><dt>${VB.esc(nom)}</dt><dd>${VB.esc(valeur)}</dd></div>`).join('')}
          </dl>
        </div>`).join('')}
        <p class="visual-note">Valeurs annoncées par le constructeur. L'autonomie varie selon
          le vent, le poids transporté et le niveau d'assistance.</p>
      </div>
      <div class="split-sticky">
        <div class="hero-visual"><img src="${bike.variants[0].image}" alt="${VB.esc(bike.name)}, ${VB.esc(bike.variants[0].color)}"></div>
        <button class="btn btn-primary btn-block" style="margin-top:18px;" data-action="start-booking">Réserver ce vélo</button>
      </div>
    </div>
  `;
};

/* ---------- Calendrier ---------- */

VB.renderCalendar = draft => {
  const cal = draft.visibleMonth;
  const year = cal.getFullYear(), month = cal.getMonth();
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leading = (first.getDay() + 6) % 7;
  const today = VB.startOfDay(new Date());
  const monthLabel = VB.capitalize(new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(cal));
  const canGoBack = !(cal.getFullYear() === today.getFullYear() && cal.getMonth() === today.getMonth());
  const start = VB.startOfDay(draft.start), end = VB.startOfDay(draft.end);
  /* On ne choisit plus qu'un jour : celui du DÉPART. La formule donne la
     date de fin, et la traînée grisée la montre. Un jour qui ne peut pas
     être un départ — le week-end part le vendredi — n'est pas cliquable.

     La Durée libre est la seule à demander deux clics, parce qu'elle est la
     seule dont la durée n'est pas écrite dans la grille : le premier clic pose
     le départ, le second le retour. Tant que `poseRetour` est armé, chaque
     case est jugée comme un RETOUR possible — assez de vélos sur toute la
     période, et une durée qui tombe dans les paliers tarifés. */
  const option = VB.currentOption(draft);
  const libre = option.dureeLibre === true;
  const poseRetour = libre && draft.poseRetour === true;
  const quantite = Math.max(1, draft.quantity || 1);
  const joursMiniDeLaFormule = libre ? option.joursMin : option.joursCouverts;

  let cells = '';
  for (let i = 0; i < leading; i++) cells += '<span class="day-cell empty"></span>';
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    const iso = VB.toISO(date);
    const isPast = date < today;
    const avail = VB.availableOn(date, draft.variantId);
    const isEdge = VB.sameDay(date, start) || VB.sameDay(date, end);
    const inRange = date >= start && date <= end;
    const level = VB.levelFor(avail, VB.unitsFor(draft.variantId));
    const departOk = VB.departPossible(date, option);
    /* Ce qui compte n'est pas la disponibilité de ce jour-là, mais celle de
       toute la période que la formule en déduirait, pour le nombre de vélos
       demandé. Un vendredi libre dont le dimanche est complet n'est pas un
       départ de week-end possible — le loueur demandait le 31/12/2026 que
       les dispos tiennent compte du nombre de vélos. */
    const joursSiRetour = poseRetour
      ? Math.round((date - start) / 86400000) + 1 : 0;
    const dureeTarifee = poseRetour
      && joursSiRetour >= option.joursMin && joursSiRetour <= option.joursMax;
    const dispoFormule = isPast ? 0
      : poseRetour
        ? (dureeTarifee ? VB.availableRange(start, date, draft.variantId) : 0)
        : (departOk ? VB.availableRange(date, VB.finDeLaFormule(date, option), draft.variantId) : 0);
    const assez = dispoFormule >= quantite;
    const disabled = isPast || avail <= 0 || !assez
      || (poseRetour ? !dureeTarifee : !departOk);
    const classes = ['day-cell'];
    if (isPast) classes.push('past');
    if (isEdge) classes.push('edge'); else if (inRange) classes.push('in-range');
    const label = `${d} ${monthLabel} — ${isPast ? 'passé'
      : poseRetour && !dureeTarifee
        ? `un retour ce jour-là ferait ${joursSiRetour} jour${joursSiRetour > 1 ? 's' : ''}, hors des ${option.joursMin} à ${option.joursMax} jours de la Durée libre`
      : !poseRetour && !departOk ? `la formule « ${option.label} » ne part pas ce jour-là`
      : !assez ? (poseRetour
          ? `pas assez de vélos sur les ${joursSiRetour} jours`
          : `pas assez de vélos sur les ${joursMiniDeLaFormule} jour${joursMiniDeLaFormule > 1 ? 's' : ''} de la formule`)
      : poseRetour ? `retour possible, ${joursSiRetour} jours`
      : avail + ' vélo' + (avail > 1 ? 's' : '') + ' disponible' + (avail > 1 ? 's' : '')}`;
    cells += `
      <button type="button" class="${classes.join(' ')}" ${disabled ? 'disabled' : ''}
              data-day="${iso}" aria-label="${VB.esc(label)}">
        <span class="day-num">${d}</span>
        <span class="day-dot ${isPast ? '' : level}"></span>
      </button>`;
  }

  const rangeAvail = VB.availableRange(draft.start, draft.end, draft.variantId);
  const ok = rangeAvail > 0;
  const size = VB.variantById(draft.variantId).size;

  return `
    <div class="cal-head">
      <button type="button" class="cal-nav" data-month="-1" ${canGoBack ? '' : 'disabled'} aria-label="Mois précédent">‹</button>
      <span class="cal-month">${VB.esc(monthLabel)}</span>
      <button type="button" class="cal-nav" data-month="1" aria-label="Mois suivant">›</button>
    </div>
    <div class="cal-weekdays">${['L','M','M','J','V','S','D'].map(w => `<span>${w}</span>`).join('')}</div>
    <div class="cal-grid">${cells}</div>
    <div class="cal-legend">
      <span><i class="good"></i>Disponible</span>
      <span><i class="limited"></i>Places limitées</span>
      <span><i class="full"></i>Complet</span>
    </div>
    <p class="cal-help">${libre
      ? (poseRetour
          ? `Choisissez maintenant le jour de retour, de ${option.joursMin} à ${option.joursMax} jours après le départ.`
          : 'Choisissez le jour de départ, puis le jour de retour.')
      : `Choisissez le jour de départ : la formule « ${VB.esc(option.label)} » couvre ${option.joursCouverts}
         jour${option.joursCouverts > 1 ? 's' : ''}${VB.joursDeDepartPossibles(option) ? ' et part le vendredi' : ''}.`}
      Seuls les jours où ${draft.quantity > 1 ? `les ${draft.quantity} vélos sont libres` : 'un vélo est libre'}
      sur toute la période sont proposés. ${VB.formatShort(start)} → ${VB.formatShort(end)}.</p>
    <p class="cal-summary ${ok ? 'ok' : 'ko'}">
      <span>${ok ? '✓' : '⚠'}</span>
      <span>${ok
        ? `${rangeAvail} vélo${rangeAvail > 1 ? 's' : ''}${VB.hasSizeChoice() ? ` en ${VB.esc(size)}` : ''} disponible${rangeAvail > 1 ? 's' : ''} sur la période choisie`
        : VB.hasSizeChoice()
          ? `Taille ${VB.esc(size)} complète sur une partie de cette période`
          : `Complet sur une partie de cette période`}</span>
    </p>
  `;
};

/* ---------- Résumé tarifaire ---------- */

/** Une ligne de résumé par option retenue : « Casque × 14 ». */
VB.renderExtraLines = draft => VB.selectedExtras(draft).concat(VB.accessoiresFactures(draft)).map(x => `
    <div class="summary-line"><span>${VB.esc(x.label)} × ${x.quantity}</span><span class="amt">${VB.formatEUR(x.total)}</span></div>`).join('');

VB.renderSummary = draft => {
  const option = VB.currentOption(draft);
  const base = VB.round2((VB.prixFormuleDuBrouillon(draft) || 0) * draft.quantity);
  const total = VB.computeTotal(draft);
  return `
    ${VB.hasSizeChoice() ? `<div class="summary-line"><span>Taille ${VB.esc(VB.variantById(draft.variantId).size)}</span><span class="amt"></span></div>` : ''}
    <div class="summary-line"><span>${VB.esc(option.label)} × ${draft.quantity}</span><span class="amt">${VB.formatEUR(base)}</span></div>
    ${VB.renderExtraLines(draft)}
    ${draft.includesDelivery ? `<div class="summary-line"><span>Livraison</span><span class="amt">${VB.formatEUR(VB.BIKE.deliveryFee)}</span></div>` : ''}
    <div class="summary-total"><span>Total</span><span class="amt">${VB.formatEUR(total)}</span></div>
  `;
};

VB.renderStepper = draft => {
  const max = Math.max(1, VB.availableRange(draft.start, draft.end, draft.variantId));
  return `
    <button type="button" class="stepper-btn" data-qty="-1" ${draft.quantity <= 1 ? 'disabled' : ''} aria-label="Retirer un vélo">−</button>
    <span class="stepper-value">${draft.quantity}</span>
    <button type="button" class="stepper-btn" data-qty="1" ${draft.quantity >= max ? 'disabled' : ''} aria-label="Ajouter un vélo">+</button>
    <span class="stepper-label">vélo${draft.quantity > 1 ? 's' : ''}</span>
  `;
};

/* ---------- Configurateur d'accessoires ----------
 *
 * Une réservation n'est pas plate : chaque vélo porte sa combinaison.
 * Quand on en loue plusieurs, un onglet par vélo apparaît — sans lui, on
 * ne pourrait exprimer qu'« un siège quelque part », ce qui n'est pas
 * une réservation.
 */

VB.renderSlot = (draft, emplacement) => {
  const def = VB.EMPLACEMENTS.find(e => e.id === emplacement);
  const ligne = draft.lignes[draft.ligneActive];
  const choisi = ligne[emplacement];

  const choix = [{ id: null, label: def.vide, note: '', pricePerDay: 0 }]
    .concat(VB.accessoiresDe(emplacement)
      // Ce que le loueur ne possède pas n'apparaît pas : proposer puis
      // refuser est une promesse rompue.
      .filter(a => a.units > 0));

  return `
    <p class="section-label">${VB.esc(def.label)}<span class="cfg-hint">un seul élément</span></p>
    <div class="cfg-options" role="group" aria-label="${VB.esc(def.label)}">
      ${choix.map(a => {
        const reste = a.id ? VB.accessoireDisponible(draft, a.id, draft.ligneActive) : null;
        const indispo = reste !== null && reste <= 0;
        // Deux refus différents, qui n'appellent pas la même réaction :
        // changer de dates, ou changer de vélo.
        const parAutreClient = indispo && VB.availableRange(draft.start, draft.end, a.id) <= 0;
        const note = indispo
          ? (parAutreClient ? 'Déjà loué sur ces dates'
                            : 'Déjà monté sur un autre vélo de votre réservation')
          : a.note;
        return `
        <button type="button" class="cfg-option" data-slot="${emplacement}" data-acc="${a.id || ''}"
                aria-pressed="${choisi === a.id}" ${indispo ? 'disabled' : ''}>
          <span class="cfg-tick" aria-hidden="true"></span>
          <span class="cfg-nom">${VB.esc(a.label)}</span>
          <span class="cfg-prix">${a.id ? '+' + VB.formatEUR(a.pricePerDay) + ' / jour' : ''}</span>
          ${note ? `<span class="cfg-note">${VB.esc(note)}</span>` : ''}
        </button>`;
      }).join('')}
    </div>`;
};

VB.renderConfigurateur = draft => {
  VB.ajusterLignes(draft);
  const manquants = VB.casquesManquants(draft);

  return `
    ${draft.lignes.length > 1 ? `
    <div class="cfg-velos" role="group" aria-label="Vélo à équiper">
      ${draft.lignes.map((l, i) => {
        const pieces = [l.avant, l.arriere].filter(Boolean)
          .map(id => VB.accessoireById(id).label);
        return `
        <button type="button" class="cfg-velo" data-ligne="${i}" aria-pressed="${i === draft.ligneActive}">
          <span class="cfg-velo-nom">Vélo ${i + 1}</span>
          <span class="cfg-velo-sub">${pieces.length ? VB.esc(pieces.join(' + ')) : 'sans accessoire'}</span>
        </button>`;
      }).join('')}
    </div>` : ''}

    ${VB.renderSlot(draft, 'avant')}
    ${VB.renderSlot(draft, 'arriere')}

    <p class="fine-print">Le porte-bagages n'a qu'une fixation : un siège et un panier
      ne peuvent pas y tenir ensemble.</p>

    ${manquants.length ? `
    <div class="cfg-alerte" role="alert">
      <strong>Casque enfant à prévoir</strong>
      Le casque est obligatoire pour tout enfant de moins de douze ans, passager compris.
      Nous n'en avons pas encore à la location : merci d'apporter le vôtre pour
      ${VB.esc(manquants.join(' et '))}.
    </div>` : ''}`;
};

/* ---------- Réservation ---------- */

VB.viewBooking = draft => {
  const bike = VB.BIKE;
  const rangeAvail = VB.availableRange(draft.start, draft.end, draft.variantId);

  return `
    <button class="back-link" data-action="open-bike">‹ Retour au vélo</button>
    <div class="page-head">
      <h1>Réserver</h1>
      <p class="lede">${VB.esc(bike.name)} — choisissez vos dates, votre formule, puis ${VB.peutPayer() ? 'réglez en ligne' : 'appelez-nous pour réserver'}.</p>
    </div>

    <div id="formAlert" class="form-alert" role="alert"></div>

    <div class="split">
      <div class="stack">
        ${VB.hasSizeChoice() ? `
        <div class="card">
          <p class="section-label">Taille</p>
          <div class="size-picker" id="sizePicker" role="group" aria-label="Taille du vélo">
            ${bike.variants.map(v => {
              const a = VB.availableRange(draft.start, draft.end, v.id);
              return `
              <button class="size-option" data-variant="${v.id}" aria-pressed="${v.id === draft.variantId}">
                <img src="${v.image}" alt="" loading="lazy">
                <span class="size-name">${VB.esc(v.size)}</span>
                <span class="size-color">${VB.esc(v.color)}</span>
                <span class="avail-pill ${VB.levelFor(a, v.units)}"><i></i>${a}/${v.units}</span>
              </button>`;
            }).join('')}
          </div>
        </div>` : ''}

        <div class="card">
          <p class="section-label">Formule</p>
          <div class="segmented" role="group" aria-label="Durée de location">
            ${VB.formulesEnLigne().map(o => `
              <button type="button" class="segment" data-option="${o.id}"
                      aria-pressed="${o.id === draft.pricingOptionId}">${VB.esc(o.label)}</button>`).join('')}
          </div>
          <p class="fine-print" id="optionSchedule">${VB.esc(VB.currentOption(draft).schedule)}</p>
          ${bike.pricingOptions.filter(o => o.surDemande).map(o => `
          <p class="fine-print">${VB.esc(o.label)} : sur demande, au
            <a href="${VB.CONTACT.phoneHref}">${VB.esc(VB.CONTACT.phone)}</a>.</p>`).join('')}
          ${bike.extras.map(x => `
          <label class="toggle-row">
            <input type="checkbox" class="field-extra" data-extra="${x.id}" ${draft.extraIds.includes(x.id) ? 'checked' : ''}>
            <span class="toggle-track"></span>
            <span class="toggle-label">${VB.esc(x.label)} (+${VB.formatEUR(x.pricePerDay)} par jour et par vélo)</span>
          </label>`).join('')}
          <label class="toggle-row">
            <input type="checkbox" id="fieldDelivery" ${draft.includesDelivery ? 'checked' : ''}>
            <span class="toggle-track"></span>
            <span class="toggle-label">Livraison à domicile (+${VB.formatEUR(bike.deliveryFee)} · rayon ${bike.deliveryRadiusKm} km)</span>
          </label>
        </div>

        <div class="card">
          <p class="section-label">Nombre de vélos</p>
          <div class="stepper" id="stepper">${VB.renderStepper(draft)}</div>
          <p class="fine-print" id="stepperWarning" style="${rangeAvail > 0 ? 'display:none' : 'color:var(--warning)'}">
            Complet sur cette période. Merci de choisir d'autres dates.
          </p>
        </div>

        <div class="card">
          <p class="section-label">Dates${VB.hasSizeChoice() ? ` · taille ${VB.esc(VB.variantById(draft.variantId).size)}` : ''}</p>
          <div id="calendar">${VB.renderCalendar(draft)}</div>
        </div>

        <div class="card">
          <p class="section-label">Accessoires</p>
          <div class="hero-visual hero-visual-compact" id="scene3d">
            <img src="${VB.variantById(draft.variantId).image}" alt="${VB.esc(VB.BIKE.name)}">
            <div class="vues-3d">
              <button type="button" class="vue-3d-btn" data-vue3d="-34" aria-pressed="true">Trois-quarts</button>
              <button type="button" class="vue-3d-btn" data-vue3d="0">Profil</button>
            </div>
          </div>
          <div id="configurateur">${VB.renderConfigurateur(draft)}</div>
        </div>

        <div class="card">
          <p class="section-label">Vos coordonnées</p>
          <div class="two-col">
            <div class="field-group">
              <label class="field-label" for="fieldFirstName">Prénom</label>
              <input class="field" id="fieldFirstName" autocomplete="given-name" value="${VB.esc(draft.firstName)}">
            </div>
            <div class="field-group">
              <label class="field-label" for="fieldLastName">Nom</label>
              <input class="field" id="fieldLastName" autocomplete="family-name" value="${VB.esc(draft.lastName)}">
            </div>
          </div>
          <div class="field-group">
            <label class="field-label" for="fieldPhone">Téléphone</label>
            <div class="field-row">
              <select class="field" id="fieldCountryCode" aria-label="Indicatif pays">
                ${VB.COUNTRY_CODES.map(c => `<option value="${c.code}" ${c.code === draft.countryCode ? 'selected' : ''}>${c.flag} ${c.code}</option>`).join('')}
              </select>
              <input class="field" id="fieldPhone" type="tel" autocomplete="tel" value="${VB.esc(draft.phone)}">
            </div>
          </div>
          <div class="field-group">
            <label class="field-label" for="fieldEmail">E-mail</label>
            <input class="field" id="fieldEmail" type="email" autocomplete="email" value="${VB.esc(draft.email)}">
          </div>
          <p class="fine-print">Ces informations servent uniquement à traiter votre réservation et à vous recontacter.
            Elles restent enregistrées dans votre navigateur.
            <button class="btn-link" data-legal="confidentialite">En savoir plus sur vos données</button>
          </p>
        </div>

        <div class="card">
          <p class="section-label">Remarques</p>
          <textarea class="field" id="fieldNotes" placeholder="Taille, itinéraire souhaité, horaire de retrait…">${VB.esc(draft.notes)}</textarea>
        </div>
      </div>

      <div class="split-sticky stack">
        <div class="card">
          <p class="section-label">Résumé</p>
          <div id="summary">${VB.renderSummary(draft)}</div>
        </div>

        <div class="card">
          <label class="consent-row" id="consentRow">
            <input type="checkbox" id="fieldTerms" ${draft.acceptedTerms ? 'checked' : ''}>
            <span class="consent-box">✓</span>
            <span class="consent-text">J'ai lu et j'accepte les conditions générales de location.</span>
          </label>
          <p style="margin:10px 0 0;">
            <button class="btn-link" data-legal="cgl">Lire les conditions générales de location</button>
          </p>
          <button class="btn btn-primary btn-block" style="margin-top:18px;" data-action="go-checkout">
            ${VB.peutPayer() ? 'Continuer vers le paiement' : 'Voir le récapitulatif'}
          </button>
        </div>
      </div>
    </div>
  `;
};

/* ---------- Paiement ---------- */

/** Ce que voit un client tant que la vente en ligne est fermée. */
VB.renderAppelReserver = () => `
        <div class="card">
          <p class="section-label">Pour réserver</p>
          <p>Rien n'est encore réservé ni débité. Appelez ${VB.esc(VB.CONTACT.name)} avec les dates et les
          options de votre récapitulatif : nous confirmons votre location de vive voix.</p>
          <a class="btn btn-primary btn-block" style="margin-top:16px;" href="${VB.CONTACT.phoneHref}">
            Appeler le ${VB.esc(VB.CONTACT.phone)}
          </a>
        </div>`;

VB.viewCheckout = draft => {
  const option = VB.currentOption(draft);
  const base = VB.round2((VB.prixFormuleDuBrouillon(draft) || 0) * draft.quantity);
  const total = VB.computeTotal(draft);
  const plan = draft.paymentPlan === 'deposit' ? 'deposit' : 'full';
  const due = VB.dueNow(total, plan);
  const payable = VB.peutPayer();

  return `
    <button class="back-link" data-action="back-to-booking">‹ Modifier ma réservation</button>
    <div class="page-head">
      <h1>${payable ? 'Paiement' : 'Réserver par téléphone'}</h1>
      <p class="lede">${payable
        ? 'Dernière étape : réglez votre location pour la confirmer.'
        : "La réservation en ligne n'est pas encore ouverte. Appelez-nous pour réserver."}</p>
    </div>

    <div class="split">
      <div class="stack">
        ${payable ? `
        <div class="notice notice-warning">
          <span aria-hidden="true">⚠</span>
          <span><strong>Paiement simulé</strong> — aucun montant n'est réellement débité.
          Le branchement de Revolut reste à faire.</span>
        </div>

        <div class="card">
          <p class="section-label">Montant à régler</p>
          <div class="segmented" role="group" aria-label="Montant à régler">
            <button type="button" class="segment" data-plan="full" aria-pressed="${plan === 'full'}">Totalité</button>
            <button type="button" class="segment" data-plan="deposit" aria-pressed="${plan === 'deposit'}">Acompte 30 %</button>
          </div>
          <p class="section-label" style="margin-top:16px;">Moyen de paiement</p>
          <button class="applepay-btn" id="applePayBtn" data-pay="applePay">
            <span aria-hidden="true"></span><span>Pay</span>
          </button>

          <div class="pay-divider">ou payer par carte</div>

          <div class="field-group">
            <label class="field-label" for="cardNumber">Numéro de carte</label>
            <input class="field" id="cardNumber" inputmode="numeric" placeholder="1234 5678 9012 3456" autocomplete="off">
          </div>
          <div class="two-col">
            <div class="field-group">
              <label class="field-label" for="cardExpiry">Expiration</label>
              <input class="field" id="cardExpiry" inputmode="numeric" placeholder="MM/AA" autocomplete="off">
            </div>
            <div class="field-group">
              <label class="field-label" for="cardCVC">CVC</label>
              <input class="field" id="cardCVC" inputmode="numeric" placeholder="123" autocomplete="off">
            </div>
          </div>
          <button class="btn btn-primary btn-block" id="payCardBtn" style="margin-top:16px;" data-pay="card" disabled>
            Payer ${VB.formatEUR(due)}
          </button>
          <p class="fine-print">Aucune donnée de carte n'est transmise ni conservée : ce formulaire est une maquette.
          En production, la saisie doit être confiée au SDK du prestataire de paiement.</p>
        </div>
        ` : VB.renderAppelReserver()}
      </div>

      <div class="split-sticky">
        <div class="card">
          <p class="section-label">Votre commande</p>
          <div class="summary-line"><span>${VB.esc(VB.BIKE.name)}${VB.hasSizeChoice() ? ` — taille ${VB.esc(VB.variantById(draft.variantId).size)}` : ''}</span><span class="amt"></span></div>
          <div class="summary-line"><span>Du ${VB.formatShort(draft.start)} au ${VB.formatShort(draft.end)}</span><span class="amt"></span></div>
          <div class="summary-line"><span>${VB.esc(option.label)} × ${draft.quantity}</span><span class="amt">${VB.formatEUR(base)}</span></div>
          ${VB.renderExtraLines(draft)}
          ${draft.includesDelivery ? `<div class="summary-line"><span>Livraison</span><span class="amt">${VB.formatEUR(VB.BIKE.deliveryFee)}</span></div>` : ''}
          <div class="summary-total"><span>Total</span><span class="amt">${VB.formatEUR(total)}</span></div>
          ${payable ? `
          <div class="summary-line"><span>À payer maintenant</span><span class="amt" id="dueNow">${VB.formatEUR(due)}</span></div>
          <div class="summary-line"><span>Solde au retrait</span><span class="amt" id="balanceLater">${VB.formatEUR(VB.round2(total - due))}</span></div>
          <p class="fine-print">Le paiement vaut acceptation des conditions générales de location.
          En cas d'annulation ${VB.CANCELLATION.feeWindowHours} heures ou moins avant l'heure de départ
          (${option.departHour} h le jour du début), ${VB.feePercent()} % du montant est retenu, dans la limite des sommes versées ;
          une location commencée n'est pas remboursable.</p>` : `<p class="fine-print">Prix indicatif. La disponibilité vous est confirmée au téléphone.</p>`}
        </div>
      </div>
    </div>
  `;
};

/* ---------- Confirmation ---------- */

VB.viewConfirmation = (reservation, invoice) => `
  <div class="confirmation">
    <div class="check-badge" aria-hidden="true">✓</div>
    <h1>Réservation confirmée</h1>
    <p>${VB.esc(VB.BIKE.name)} · du ${VB.formatLong(reservation.start)} au ${VB.formatLong(reservation.end)}</p>
    <p class="amount-line">${VB.esc(reservation.pricingLabel)} · Total ${VB.formatEUR(reservation.totalPrice)}</p>
    ${VB.balanceDue(reservation) > 0 ? `<p>Acompte versé : ${VB.formatEUR(VB.amountPaid(reservation))} · solde au retrait : ${VB.formatEUR(VB.balanceDue(reservation))}</p>` : ''}
    ${invoice ? `<p>Facture <strong>${VB.esc(invoice.number)}</strong> — disponible dans « Mes réservations ».</p>` : ''}
    <div class="actions">
      <button class="btn btn-primary" data-action="go-reservations">Voir mes réservations</button>
      <button class="btn btn-secondary" data-action="go-home">Retour à l'accueil</button>
    </div>
  </div>
`;

/* ---------- Mes réservations ---------- */

/** Enregistrée, mais aucun encaissement constaté : l'onglet a pu être fermé
    pendant le paiement. À ne jamais afficher comme payée. */
VB.isUnpaid = r => r.paymentStatus === 'pending';

VB.badgeLabel = r => (r.status === 'cancelled' ? 'Annulée'
  : VB.isUnpaid(r) ? 'En attente de paiement'
    : VB.balanceDue(r) > 0 ? 'Acompte versé' : 'Payée');

VB.statusLabel = r => {
  if (VB.isUnpaid(r)) return r.status === 'cancelled' ? 'Annulée · non payée' : 'En attente de paiement';
  if (r.status === 'confirmed') return VB.balanceDue(r) > 0 ? 'Confirmée · acompte versé' : 'Confirmée · payée';
  if (r.status === 'cancelled') {
    return r.cancellationFee > 0
      ? `Annulée · ${VB.formatEUR(r.refundedAmount || 0)} remboursés`
      : 'Annulée · remboursement intégral';
  }
  return 'En attente de paiement';
};

VB.viewReservations = () => {
  const account = VB.Accounts.current();
  const list = [...VB.visibleReservations()].sort((a, b) => a.start - b.start);

  // Invitation à créer un compte : seulement hors connexion, et seulement
  // s'il y a quelque chose à rattacher.
  const claimBanner = !account && list.length > 0 ? `
    <div class="notice notice-info" style="margin-bottom:20px;">
      <span aria-hidden="true">ℹ</span>
      <span>Ces réservations ne sont rattachées à aucun compte.
      <button class="btn-link" data-action="go-signup">Créez un compte</button> avec la même adresse e-mail
      pour les retrouver après vous être déconnecté.</span>
    </div>` : '';

  if (list.length === 0) {
    return `
      <div class="empty-state">
        <div class="glyph" aria-hidden="true">📅</div>
        <h2>Aucune réservation</h2>
        <p>${account
          ? "Aucune réservation rattachée à votre compte pour le moment."
          : "Vos réservations apparaîtront ici une fois payées depuis la fiche d'un vélo."}</p>
        <p style="margin-top:20px;">
          <button class="btn btn-primary" data-action="open-bike">Réserver un vélo</button>
          ${account ? '' : '<button class="btn btn-secondary" data-action="go-signin" style="margin-left:10px;">J\'ai déjà un compte</button>'}
        </p>
      </div>`;
  }

  return `
    <div class="page-head">
      <h1>Mes réservations</h1>
      <p class="lede">${account
        ? `Locations rattachées au compte ${VB.esc(account.email)}.`
        : 'Retrouvez vos locations, vos factures et vos avoirs.'}</p>
    </div>
    ${claimBanner}
    <div class="reservation-list">
      ${list.map(r => `
        <div class="reservation-card">
          <span class="status-dot ${r.status}"></span>
          <button class="reservation-open" data-reservation="${r.id}">
            <span class="reservation-title">${VB.esc(VB.BIKE.name)}</span>
            <span class="reservation-dates">${VB.formatShort(r.start)} → ${VB.formatShort(r.end)} · ${r.quantity} vélo${r.quantity > 1 ? 's' : ''}${VB.showSizeOf(r) ? ` · taille ${VB.esc(r.variantLabel)}` : ''}</span>
            <span class="reservation-amount">${VB.esc(r.pricingLabel)} · ${VB.formatEUR(r.totalPrice)}</span>
          </button>
          <span class="status-badge ${r.status}">${VB.badgeLabel(r)}</span>
          ${r.status === 'cancelled'
            ? `<button class="btn btn-secondary" data-remove="${r.id}">Retirer</button>`
            : `<button class="btn btn-danger" data-cancel="${r.id}">Annuler</button>`}
        </div>`).join('')}
    </div>
  `;
};

VB.viewReservationDetail = id => {
  const r = VB.reservationById(id);
  if (!r) return VB.viewReservations();
  const docs = VB.invoicesFor(r.id);
  const showNotice = r.status !== 'cancelled' && VB.incursCancellationFee(VB.departureInstant(r));

  return `
    <button class="back-link" data-action="go-reservations">‹ Mes réservations</button>
    <div class="page-head">
      <h1>Réservation</h1>
      <p><span class="status-badge ${r.status}">${VB.badgeLabel(r)}</span></p>
    </div>

    <div class="split">
      <div class="stack">
        <div class="card">
          <p class="section-label">Votre location</p>
          <div class="detail-row"><span class="k">Vélo</span><span class="v">${VB.esc(VB.BIKE.name)}</span></div>
          ${VB.showSizeOf(r) ? `<div class="detail-row"><span class="k">Taille</span><span class="v">${VB.esc(r.variantLabel)}</span></div>` : ''}
          <div class="detail-row"><span class="k">Du</span><span class="v">${VB.formatDate(r.start)}</span></div>
          <div class="detail-row"><span class="k">Au</span><span class="v">${VB.formatDate(r.end)}</span></div>
          <div class="detail-row"><span class="k">Formule</span><span class="v">${VB.esc(r.pricingLabel)}</span></div>
          <div class="detail-row"><span class="k">Vélos</span><span class="v">${r.quantity}</span></div>
          ${(r.extras || []).map(x => `<div class="detail-row"><span class="k">${VB.esc(x.label)}</span><span class="v">× ${x.quantity}</span></div>`).join('')}
          ${r.includesDelivery ? '<div class="detail-row"><span class="k">Livraison</span><span class="v">Incluse</span></div>' : ''}
          <div class="summary-total"><span>Montant payé</span><span class="amt">${VB.formatEUR(VB.amountPaid(r))}</span></div>
          ${r.status !== 'cancelled' && VB.balanceDue(r) > 0 ? `<div class="detail-row"><span class="k">Solde au retrait</span><span class="v">${VB.formatEUR(VB.balanceDue(r))}</span></div>` : ''}
          ${r.paymentMethod ? `<p class="fine-print">Réglé par ${r.paymentMethod === 'applePay' ? 'Apple Pay' : 'carte bancaire'}.</p>` : ''}
        </div>

        ${r.status === 'cancelled' ? `
        <div class="card">
          <p class="section-label">Annulation</p>
          ${r.cancelledAt ? `<div class="detail-row"><span class="k">Annulée le</span><span class="v">${VB.formatDate(r.cancelledAt)}</span></div>` : ''}
          ${r.cancellationFee > 0 ? `<div class="detail-row"><span class="k">Frais retenus</span><span class="v">${VB.formatEUR(r.cancellationFee)}</span></div>` : ''}
          <div class="summary-total"><span>Remboursé</span><span class="amt">${VB.formatEUR(r.refundedAmount || 0)}</span></div>
        </div>` : ''}

        <div class="card">
          <p class="section-label">Coordonnées</p>
          <div class="detail-row"><span class="k">Client</span><span class="v">${VB.esc(r.firstName)} ${VB.esc(r.lastName)}</span></div>
          <div class="detail-row"><span class="k">Téléphone</span><span class="v">${VB.esc(r.countryCode)} ${VB.esc(r.phone)}</span></div>
          <div class="detail-row"><span class="k">E-mail</span><span class="v">${VB.esc(r.email)}</span></div>
          ${r.notes ? `<div class="detail-row"><span class="k">Remarques</span><span class="v">${VB.esc(r.notes)}</span></div>` : ''}
        </div>
      </div>

      <div class="split-sticky stack">
        ${showNotice ? `
        <div class="notice notice-warning">
          <span aria-hidden="true">⚠</span>
          <span><strong>${VB.esc(VB.cancellationNoticeTitle(VB.departureInstant(r)))}.</strong>
          ${VB.esc(VB.cancellationNoticeBody(r.totalPrice, VB.departureInstant(r), VB.amountPaid(r)))}</span>
        </div>` : ''}

        <div class="card">
          <p class="section-label">Factures et avoirs</p>
          ${docs.length === 0
            ? '<p class="invoice-note">Aucun document pour cette réservation.</p>'
            : docs.map(inv => `
              <button class="doc-link" data-invoice="${inv.id}">
                <span>
                  <span class="doc-name">${inv.kind === 'creditNote' ? 'Avoir' : 'Facture'} ${VB.esc(inv.number)}</span>
                  <span class="doc-amount">${VB.formatEUR(VB.invoiceTotal(inv))} · ${VB.formatDate(inv.issuedAt)}</span>
                </span>
                <span class="chevron" aria-hidden="true">›</span>
              </button>`).join('')}
        </div>

        ${r.status !== 'cancelled'
          ? `<button class="btn btn-danger btn-block" data-cancel="${r.id}">Annuler ma réservation</button>`
          : ''}
      </div>
    </div>
  `;
};

/* ---------- Vue du loueur ----------

   La moitié de l'application qui manquait. Jusqu'ici, `estLoueur()` ne vivait
   que dans `firestore.rules` : le magasin partagé existait, mais personne ne
   pouvait voir le planning complet depuis l'application elle-même.

   Ce que cet écran montre vient de `VB.state.reservations`, que `VB.boot`
   remplit avec TOUTES les réservations quand le compte est celui du loueur.
   Les règles Firestore n'acceptent cette requête non filtrée que pour lui ;
   pour tout autre compte, elle échoue. La sécurité est là, pas ici.

   Pas de bouton « Annuler » dans la liste : annuler rend les vélos au stock,
   émet un avoir et rembourse. À un geste près du planning de tous les clients,
   c'est trop facile à déclencher par erreur. L'annulation reste sur l'écran de
   détail, où l'on a sous les yeux ce qu'on annule. */

VB.viewLoueur = () => {
  const today = VB.startOfDay(new Date());
  const filtre = VB.state.loueurFiltre || 'avenir';
  const list = VB.reservationsLoueur(filtre);

  const departs = VB.departsLe(today);
  const retours = VB.retoursLe(today);
  const dehors = VB.reservedQuantity(today);

  const compte = f => f === 'toutes'
    ? VB.state.reservations.length
    : VB.state.reservations.filter(r => VB.periodeReservation(r) === f).length;

  const ligne = (label, valeur) =>
    `<div class="summary-line"><span>${label}</span><span class="amt">${valeur}</span></div>`;

  return `
    <div class="page-head">
      <h1>Loueur</h1>
      <p class="lede">Toutes les réservations de ${VB.esc(VB.CONTACT.name)}, tous comptes confondus.</p>
    </div>

    <div class="split">
      <div class="stack">
        <div class="segmented" role="group" aria-label="Filtrer le planning">
          ${VB.LOUEUR_FILTRES.map(f => `
            <button type="button" class="segment" data-loueur-filtre="${f.id}"
                    aria-pressed="${f.id === filtre}">${VB.esc(f.label)} (${compte(f.id)})</button>`).join('')}
        </div>

        ${list.length === 0
          ? `<div class="card"><p class="invoice-note">Aucune réservation dans cette vue.</p></div>`
          : `<div class="reservation-list">
              ${list.map(r => `
                <div class="reservation-card">
                  <span class="status-dot ${r.status}"></span>
                  <button class="reservation-open" data-reservation="${r.id}">
                    <span class="reservation-title">${VB.esc(r.lastName || '')} ${VB.esc(r.firstName || '')}</span>
                    <span class="reservation-dates">${VB.formatShort(r.start)} → ${VB.formatShort(r.end)} · ${r.quantity} vélo${r.quantity > 1 ? 's' : ''}${VB.showSizeOf(r) ? ` · taille ${VB.esc(r.variantLabel)}` : ''}${r.includesDelivery ? ' · livraison' : ''}</span>
                    <span class="reservation-amount">${VB.esc(r.pricingLabel || '')} · ${VB.formatEUR(r.totalPrice)}${r.invoiceNumber ? ' · ' + VB.esc(r.invoiceNumber) : ''}</span>
                  </button>
                  <span class="status-badge ${r.status}">${VB.badgeLabel(r)}</span>
                </div>`).join('')}
            </div>`}
      </div>

      <div class="split-sticky stack">
        <div class="card">
          <p class="section-label">Aujourd'hui</p>
          ${ligne('Départs', departs.reduce((n, r) => n + r.quantity, 0) + ` (${departs.length} résa.)`)}
          ${ligne('Retours', retours.reduce((n, r) => n + r.quantity, 0) + ` (${retours.length} résa.)`)}
          ${ligne('Vélos dehors', `${dehors} / ${VB.BIKE.totalUnits}`)}
          ${VB.BIKE.variants.map(v =>
            ligne(`Disponibles ${VB.esc(v.size)}`, `${VB.availableOn(today, v.id)} / ${v.units}`)).join('')}
        </div>

        <div class="card">
          <p class="section-label">Affiche du comptoir</p>
          <!-- Une seule ligne dans la source : .invoice-note est en
               white-space: pre-line, et un retour à la ligne écrit ici se
               retrouverait tel quel au milieu d'une phrase à l'écran. -->
          <p class="invoice-note">Les tarifs sont ceux du site au moment où l'affiche a été produite. Le papier ne se met pas à jour tout seul : après un changement de prix, il faut la réimprimer.</p>
          <a class="btn btn-secondary btn-block" style="margin-top:12px;"
             href="assets/affiche-tarifs.pdf" target="_blank" rel="noopener">
            Ouvrir l'affiche (PDF, A4)</a>
        </div>

        ${departs.length > 0 ? `
          <div class="card">
            <p class="section-label">À préparer ce matin</p>
            ${departs.sort((a, b) => a.start - b.start).map(r => `
              <p class="invoice-note">${VB.esc(r.lastName || '')} ${VB.esc(r.firstName || '')} — ${r.quantity} × ${VB.esc(r.variantLabel || '—')}
${VB.esc(r.countryCode || '')} ${VB.esc(r.phone || '')}${r.includesDelivery ? ' · livraison à domicile' : ''}</p>`).join('')}
          </div>` : ''}
      </div>
    </div>
  `;
};

/* ---------- Facture / avoir ---------- */

VB.viewInvoice = id => {
  const inv = VB.state.invoices.find(i => i.id === id);
  if (!inv) return VB.viewReservations();
  const isCredit = inv.kind === 'creditNote';

  const estDemo = VB.isDemoInvoice(inv);

  return `
    <button class="back-link" data-action="back-to-reservation" data-reservation="${inv.reservationId}">‹ Retour à la réservation</button>
    <div class="page-head">
      <p class="eyebrow">${isCredit ? 'Avoir' : 'Facture'}</p>
      <h1>${VB.esc(inv.number)}</h1>
      <p class="lede">Émis le ${VB.formatDate(inv.issuedAt)}${inv.relatedInvoiceNumber ? ` — se rapporte à la facture ${VB.esc(inv.relatedInvoiceNumber)}` : ''}</p>
    </div>

    ${estDemo ? `
      <div class="notice notice-warning" style="margin-bottom:20px;">
        <span aria-hidden="true">⚠</span>
        <span><strong>Document de démonstration</strong> — ce numéro a été fabriqué par
        ce navigateur, pas par ${VB.esc(VB.CONTACT.name)}. Il n'a aucune valeur comptable et ne
        fait partie d'aucune série. Les ${isCredit ? 'avoirs' : 'factures'} réelles sont
        numérotées côté serveur, une fois l'émission déployée.</span>
      </div>` : ''}

    <div class="split">
      <div class="card">
        <p class="section-label">Détail</p>
        ${inv.lines.map(l => l.quantity === 0
          ? `<p class="invoice-note">${VB.esc(l.label)}</p>`
          : `<div class="invoice-line">
               <span>
                 <span class="lbl">${VB.esc(l.label)}</span>
                 ${l.quantity > 1 ? `<span class="qty">${l.quantity} × ${VB.formatEUR(l.unitPrice)}</span>` : ''}
               </span>
               <span class="amt">${VB.formatEUR(VB.round2(l.unitPrice * l.quantity))}</span>
             </div>`).join('')}
        <div class="summary-total">
          <span>${isCredit ? 'Total de l’avoir' : 'Total'}</span>
          <span class="amt">${VB.formatEUR(VB.invoiceTotal(inv))}</span>
        </div>
        <p class="fine-print">${VB.esc(VB.VAT_NOTE)}</p>
        ${inv.balanceDue > 0 ? `<p class="fine-print">Acompte versé : ${VB.formatEUR(inv.amountPaid)}. Solde à régler au retrait : ${VB.formatEUR(inv.balanceDue)}.</p>` : ''}
        ${inv.paymentMethodLabel ? `<p class="fine-print">${inv.balanceDue > 0 ? 'Acompte réglé' : 'Réglé'} par ${VB.esc(inv.paymentMethodLabel)}.</p>` : ''}
        ${isCredit ? '<p class="fine-print">Le remboursement est effectué sur le moyen de paiement d’origine.</p>' : ''}
      </div>

      <div class="stack">
        <div class="card">
          <p class="section-label">Émetteur</p>
          <p class="invoice-note">${VB.esc(VB.CONTACT.name)}
${VB.esc(VB.CONTACT.address)}
${VB.esc(VB.CONTACT.postal)}
${VB.esc(VB.CONTACT.phone)}</p>
          <p class="invoice-todo">${VB.esc(VB.SELLER_NOTE)}</p>
        </div>
        <div class="card">
          <p class="section-label">Client</p>
          <p class="invoice-note">${VB.esc(inv.customerName)}
${VB.esc(inv.customerEmail || '')}</p>
        </div>
      </div>
    </div>
  `;
};

/* ---------- Informations légales ---------- */

VB.viewLegalIndex = () => `
  <div class="page-head">
    <h1>Informations</h1>
    <p class="lede">Informations légales de Mar'O Velo et détail du traitement de vos données.</p>
  </div>
  <div class="legal-grid">
    ${VB.LEGAL_DOCS.map(doc => `
      <button class="legal-card" data-legal="${doc.id}">
        <span class="legal-card-title">${VB.esc(doc.title)}${VB.docNeedsCompletion(doc) ? '<i class="todo-dot"></i>' : ''}</span>
        <span class="legal-card-summary">${VB.esc(doc.summary)}</span>
      </button>`).join('')}
  </div>

  <div class="card" style="margin-top:26px; max-width:420px;">
    <p class="section-label">Nous contacter</p>
    <p class="invoice-note">${VB.esc(VB.CONTACT.name)}
${VB.esc(VB.CONTACT.address)}
${VB.esc(VB.CONTACT.postal)}</p>
    <p style="margin:10px 0 0;"><a href="${VB.CONTACT.phoneHref}" style="font-weight:600;">${VB.esc(VB.CONTACT.phone)}</a></p>
    <p style="margin:6px 0 0;"><a href="mailto:${VB.CONTACT.email}" style="font-weight:600;">${VB.esc(VB.CONTACT.email)}</a></p>
  </div>
`;

VB.viewLegalDoc = id => {
  const doc = VB.LEGAL_DOCS.find(d => d.id === id);
  if (!doc) return VB.viewLegalIndex();
  return `
    <button class="back-link" data-action="go-legal">‹ Informations</button>
    <div class="page-head">
      <h1>${VB.esc(doc.title)}</h1>
      <p class="lede">Dernière mise à jour : ${VB.esc(doc.lastUpdated)}</p>
    </div>
    ${VB.docNeedsCompletion(doc) ? `
      <div class="notice notice-warning" style="margin-bottom:20px;">
        <span aria-hidden="true">⚠</span>
        <span>Document incomplet : les passages signalés « À COMPLÉTER » doivent être renseignés,
        puis l'ensemble relu par un professionnel du droit avant mise en ligne.</span>
      </div>` : ''}
    ${doc.sections.map(s => {
      const todo = s.body.includes(VB.PLACEHOLDER_MARKER);
      return `
      <div class="card legal-section ${todo ? 'todo' : ''}">
        <div class="legal-section-head">
          <span class="legal-section-title">${VB.esc(s.heading)}</span>
          ${todo ? '<span class="todo-badge">À compléter</span>' : ''}
        </div>
        <p class="legal-body">${VB.esc(s.body)}</p>
      </div>`;
    }).join('')}
  `;
};

/* ---------- Comptes ---------- */

/* Logo Google officiel, en SVG inline : aucune requête réseau, et il reste net
   à toutes les tailles. Les quatre couleurs sont imposées par les règles de
   marque de Google — on ne les recolore pas. */
VB.LOGO_GOOGLE = `
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.49h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92a8.78 8.78 0 0 0 2.68-6.63Z"/>
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.17l-2.92-2.26c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/>
    <path fill="#FBBC05" d="M3.97 10.73a5.4 5.4 0 0 1 0-3.46V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.32Z"/>
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.32C4.68 5.16 6.66 3.58 9 3.58Z"/>
  </svg>`;

/** Écran de complément : une connexion Google donne une identité vérifiée,
    pas un dossier client. Ces champs manquent, et ils ne sont pas décoratifs —
    la facture porte le nom, le loueur appelle le numéro. */
VB.viewCompleteProfile = () => {
  const account = VB.Accounts.current();
  if (!account) return VB.viewAuth('signin');

  return `
    <div class="auth-wrap">
      <div class="page-head">
        <p class="eyebrow">Dernière étape</p>
        <h1>Complétez vos coordonnées</h1>
        <p class="lede">Connecté avec <strong>${VB.esc(account.email)}</strong>.
        Google ne transmet pas de numéro de téléphone : le loueur en a besoin
        pour vous joindre, et votre nom figure sur les factures.</p>
      </div>

      <div id="formAlert" class="form-alert" role="alert"></div>

      <div class="card">
        <div class="two-col">
          <div class="field-group">
            <label class="field-label" for="cpFirstName">Prénom</label>
            <input class="field" id="cpFirstName" autocomplete="given-name" value="${VB.esc(account.firstName || '')}">
          </div>
          <div class="field-group">
            <label class="field-label" for="cpLastName">Nom</label>
            <input class="field" id="cpLastName" autocomplete="family-name" value="${VB.esc(account.lastName || '')}">
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="cpPhone">Téléphone</label>
          <div class="field-row">
            <select class="field" id="cpCountryCode" aria-label="Indicatif pays">
              ${VB.COUNTRY_CODES.map(c => `<option value="${c.code}" ${c.code === (account.countryCode || VB.DEFAULT_COUNTRY_CODE) ? 'selected' : ''}>${c.flag} ${c.code}</option>`).join('')}
            </select>
            <input class="field" id="cpPhone" type="tel" autocomplete="tel" value="${VB.esc(account.phone || '')}">
          </div>
        </div>

        <button class="btn btn-primary btn-block" style="margin-top:18px;" data-auth="complete-profile">
          Enregistrer et continuer
        </button>
      </div>
    </div>
  `;
};

VB.viewAuth = mode => {
  const isSignUp = mode === 'signup';
  return `
    <div class="auth-wrap">
      <div class="page-head">
        <p class="eyebrow">${isSignUp ? 'Créer un compte' : 'Se connecter'}</p>
        <h1>${isSignUp ? 'Créez votre compte' : 'Bon retour parmi nous'}</h1>
        <p class="lede">${isSignUp
          ? "Votre compte regroupe vos réservations, vos factures et vos avoirs, et pré-remplit vos coordonnées."
          : "Connectez-vous pour retrouver vos réservations et vos factures."}</p>
      </div>

      <div id="formAlert" class="form-alert" role="alert"></div>

      <div class="card">
        ${isSignUp ? `
          <div class="two-col">
            <div class="field-group">
              <label class="field-label" for="authFirstName">Prénom</label>
              <input class="field" id="authFirstName" autocomplete="given-name">
            </div>
            <div class="field-group">
              <label class="field-label" for="authLastName">Nom</label>
              <input class="field" id="authLastName" autocomplete="family-name">
            </div>
          </div>
          <div class="field-group">
            <label class="field-label" for="authPhone">Téléphone</label>
            <div class="field-row">
              <select class="field" id="authCountryCode" aria-label="Indicatif pays">
                ${VB.COUNTRY_CODES.map(c => `<option value="${c.code}" ${c.code === VB.DEFAULT_COUNTRY_CODE ? 'selected' : ''}>${c.flag} ${c.code}</option>`).join('')}
              </select>
              <input class="field" id="authPhone" type="tel" autocomplete="tel">
            </div>
          </div>` : ''}

        <div class="field-group">
          <label class="field-label" for="authEmail">Adresse e-mail</label>
          <input class="field" id="authEmail" type="email" autocomplete="email">
        </div>

        <div class="field-group">
          <label class="field-label" for="authPassword">Mot de passe</label>
          <input class="field" id="authPassword" type="password"
                 autocomplete="${isSignUp ? 'new-password' : 'current-password'}">
          ${isSignUp ? `<span class="field-hint">Au moins ${VB.PASSWORD_MIN_LENGTH} caractères.</span>` : ''}
        </div>

        ${isSignUp ? `
        <div class="field-group">
          <label class="field-label" for="authPassword2">Confirmer le mot de passe</label>
          <input class="field" id="authPassword2" type="password" autocomplete="new-password">
        </div>` : ''}

        <button class="btn btn-primary btn-block" style="margin-top:18px;"
                data-auth="${isSignUp ? 'signup' : 'signin'}">
          ${isSignUp ? 'Créer mon compte' : 'Se connecter'}
        </button>

        ${VB.Accounts.distant() ? `
        <div class="auth-sep"><span>ou</span></div>
        <button class="btn btn-secondary btn-block btn-google" data-auth="google">
          ${VB.LOGO_GOOGLE}
          <span>Continuer avec Google</span>
        </button>` : ''}

        <p class="auth-switch">
          ${isSignUp
            ? `Vous avez déjà un compte ? <button class="btn-link" data-action="go-signin">Se connecter</button>`
            : `Pas encore de compte ? <button class="btn-link" data-action="go-signup">En créer un</button>`}
        </p>
      </div>

      ${VB.Accounts.distant() ? '' : `
      <div class="notice notice-info" style="margin-top:18px;">
        <span aria-hidden="true">ℹ</span>
        <span><strong>Démonstration</strong> — le compte est enregistré dans ce navigateur uniquement.
        Il ne permet pas encore de retrouver ses réservations depuis un autre appareil :
        cela demandera un serveur.</span>
      </div>`}
    </div>
  `;
};

VB.viewAccount = () => {
  const account = VB.Accounts.current();
  if (!account) return VB.viewAuth('signin');
  const mine = VB.visibleReservations();
  const active = mine.filter(r => r.status !== 'cancelled').length;

  return `
    <div class="page-head">
      <p class="eyebrow">Mon compte</p>
      <h1>${VB.esc(account.firstName)} ${VB.esc(account.lastName)}</h1>
      <p class="lede">Compte créé le ${VB.formatDate(account.createdAt)}.</p>
    </div>

    <div id="formAlert" class="form-alert" role="alert"></div>

    <div class="split">
      <div class="stack">
        <div class="card">
          <p class="section-label">Coordonnées</p>
          <div class="detail-row"><span class="k">Prénom</span><span class="v">${VB.esc(account.firstName)}</span></div>
          <div class="detail-row"><span class="k">Nom</span><span class="v">${VB.esc(account.lastName)}</span></div>
          <div class="detail-row"><span class="k">E-mail</span><span class="v">${VB.esc(account.email)}</span></div>
          <div class="detail-row"><span class="k">Téléphone</span><span class="v">${VB.esc(account.countryCode)} ${VB.esc(account.phone)}</span></div>
        </div>

        ${VB.Accounts.aUnMotDePasse() ? `
        <div class="card">
          <p class="section-label">Changer de mot de passe</p>
          <div class="field-group">
            <label class="field-label" for="pwCurrent">Mot de passe actuel</label>
            <input class="field" id="pwCurrent" type="password" autocomplete="current-password">
          </div>
          <div class="field-group">
            <label class="field-label" for="pwNew">Nouveau mot de passe</label>
            <input class="field" id="pwNew" type="password" autocomplete="new-password">
            <span class="field-hint">Au moins ${VB.PASSWORD_MIN_LENGTH} caractères.</span>
          </div>
          <button class="btn btn-secondary btn-block" style="margin-top:14px;" data-auth="change-password">
            Mettre à jour le mot de passe
          </button>
        </div>` : `
        <div class="card">
          <p class="section-label">Connexion</p>
          <p class="fine-print" style="margin:0;">Vous vous connectez avec Google.
          Il n'y a pas de mot de passe à gérer ici : il se change depuis votre
          compte Google.</p>
        </div>`}
      </div>

      <div class="split-sticky stack">
        <div class="card">
          <p class="section-label">Vos locations</p>
          <div class="detail-row"><span class="k">Réservations actives</span><span class="v">${active}</span></div>
          <div class="detail-row"><span class="k">Total enregistré</span><span class="v">${mine.length}</span></div>
          <button class="btn btn-primary btn-block" style="margin-top:14px;" data-action="go-reservations">
            Voir mes réservations
          </button>
        </div>

        <button class="btn btn-secondary btn-block" data-auth="signout">Se déconnecter</button>
      </div>
    </div>
  `;
};

/* ---------- Page d'accueil ---------- */

/* Icônes tracées à la couleur courante : elles suivent le thème,
   contrairement aux émojis qui imposent leurs propres couleurs. */
VB.ICONS = {
  bike: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="5.5" cy="17.5" r="3.3"></circle><circle cx="18.3" cy="17.5" r="3.3"></circle>
    <path d="M5.5 17.5 10 9h4l3 4.5 4.8 4"></path><path d="M8.2 9h3"></path></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="4" y="5.5" width="16" height="15" rx="2.6"></rect>
    <path d="M4 10h16M8 3.5v3.5M16 3.5v3.5"></path>
    <path d="M8 14.2h.01M12 14.2h.01M16 14.2h.01M8 17.4h.01M12 17.4h.01"></path></svg>`,
  person: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="8.2" r="3.7"></circle>
    <path d="M4.8 20.2c.9-3.6 3.8-5.6 7.2-5.6s6.3 2 7.2 5.6"></path></svg>`,
  info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9"></circle><path d="M12 11v5.5"></path><path d="M12 7.6h.01"></path></svg>`,
  receipt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 3.2h12v17.6l-3-1.8-3 1.8-3-1.8-3 1.8z"></path>
    <path d="M9.2 8.4h5.6M9.2 12.2h5.6M9.2 16h3.2"></path></svg>`,
  phone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6.4 3.6h2.9l1.5 3.7-2 1.4a11 11 0 0 0 4.5 4.5l1.4-2 3.7 1.5v2.9a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.4 5.8a2 2 0 0 1 2-2.2z"></path></svg>`
};



/* Formes décoratives posées sur les cartes de l'accueil. Elles débordent du
   cadre, comme chez le modèle : c'est ce débord qui fait le style. */
VB.DECOS = {
  soleilPointu: `<svg viewBox="0 0 100 100" fill="#E6D3A3" aria-hidden="true"><path d="M50 2l7 22 15-18-4 23 21-11-14 19 23 1-21 9 19 13-23-4 12 20-19-14 1 23-9-21-13 19 4-23-20 12 14-19-23-1 21-9-19-13 23 4-12-20 19 14-1-23z"/></svg>`,
  soleilSouple: `<svg viewBox="0 0 100 100" fill="#E8F2EF" aria-hidden="true"><g><circle cx="50" cy="50" r="17"/><path d="M50 30q4-22 22-27-10 16-8 29zM70 40q20-10 36 2-19 1-28 11zM72 60q19 9 19 28-12-15-26-16zM58 73q10 19 1 34-3-18-15-25zM40 72q-11 18-30 18 15-10 17-24zM30 57q-20 3-29-14 16 8 29 2zM32 41q-15-14-9-32 4 18 17 24z"/></g></svg>`,
  soleilAjoure: `<svg viewBox="0 0 100 100" fill="none" stroke="#E6D3A3" stroke-width="7" aria-hidden="true"><circle cx="50" cy="50" r="26"/><g fill="#E6D3A3" stroke="none"><circle cx="50" cy="13" r="9"/><circle cx="76" cy="24" r="9"/><circle cx="87" cy="50" r="9"/><circle cx="76" cy="76" r="9"/><circle cx="50" cy="87" r="9"/><circle cx="24" cy="76" r="9"/><circle cx="13" cy="50" r="9"/><circle cx="24" cy="24" r="9"/></g></svg>`,
  fleur: `<svg viewBox="0 0 100 100" fill="#CFE3D4" aria-hidden="true"><g><ellipse cx="50" cy="22" rx="16" ry="21"/><ellipse cx="78" cy="50" rx="21" ry="16"/><ellipse cx="50" cy="78" rx="16" ry="21"/><ellipse cx="22" cy="50" rx="21" ry="16"/><ellipse cx="29" cy="29" rx="14" ry="18" transform="rotate(-45 29 29)"/><ellipse cx="71" cy="71" rx="14" ry="18" transform="rotate(-45 71 71)"/></g><ellipse cx="50" cy="50" rx="11" ry="8" fill="#FDF9F6"/></svg>`
};

/* ---------- Le bloc « notre app mobile » ---------- */

/* Repris de lokki.rent : panneau teal, quatre bénéfices à picto, les deux
   badges, une maquette de téléphone à droite. Les bénéfices, eux, ne sont pas
   ceux du modèle. Lokki vend un choix de loueurs et une couverture nationale ;
   nous avons un loueur et quatre vélos. L'argument est donc l'inverse : pas le
   choix, mais la disponibilité réelle et le suivi de sa location. */
VB.APP_BENEFITS = [
  { icon: 'calendar', text: 'Les disponibilités en direct, jour par jour.' },
  { icon: 'bike', text: 'Votre vélo réservé et payé en quelques minutes.' },
  { icon: 'receipt', text: 'Vos factures et vos avoirs toujours avec vous.' },
  { icon: 'phone', text: 'Le loueur à portée de main, à Saint-Lyphard.' }
];

/* Un badge est un lien tant que son adresse existe. Sinon c'est la même
   pilule, éteinte, marquée « bientôt » : on annonce l'app sans promettre un
   lien qui tomberait dans le vide. */
VB.storeBadge = ({ href, glyph, small, strong, aria }) => {
  const inner = `${glyph}<span class="store-badge-text">
      <small>${VB.esc(small)}</small><strong>${VB.esc(strong)}</strong></span>`;
  return href
    ? `<a class="store-badge" href="${VB.esc(href)}" target="_blank" rel="noopener">${inner}</a>`
    : `<span class="store-badge store-badge-soon" role="img"
             aria-label="${VB.esc(aria)} — bientôt disponible">${inner}<span class="store-soon">bientôt</span></span>`;
};

/* Les glyphes sont les nôtres, pas les badges officiels d'Apple et de Google :
   leur usage est encadré, et ils n'auront de sens que le jour où les liens
   existeront. À remplacer par les artworks officiels à la publication. */
VB.STORE_GLYPHS = {
  apple: `<svg class="store-glyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16.5 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9s-1.8-.9-3-.8c-1.5 0-2.9.9-3.7 2.3-1.6 2.7-.4 6.8 1.1 9 .8 1.1 1.7 2.3 2.9 2.2 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.2.9-1.3 1.3-2.5 1.3-2.6 0 0-2.5-.9-2.5-3.5z"></path>
    <path d="M14.3 5.8c.6-.8 1.1-1.9 1-3-.9 0-2.1.6-2.8 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.8-1.3z"></path></svg>`,
  play: `<svg class="store-glyph" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3.9 2.3 14.3 12 3.9 21.7a1.5 1.5 0 0 1-.6-1.2V3.5c0-.5.2-.9.6-1.2z" fill="#34D1E0"></path>
    <path d="M3.9 2.3 14.3 12l2.9-2.7-11.6-6.6a1.6 1.6 0 0 0-1.7-.4z" fill="#64E88C"></path>
    <path d="M3.9 21.7 14.3 12l2.9 2.7-11.6 6.6a1.6 1.6 0 0 1-1.7.4z" fill="#F24C53"></path>
    <path d="M17.2 9.3 14.3 12l2.9 2.7 3-1.7c.9-.5.9-1.5 0-2l-3-1.7z" fill="#FFCB4D"></path></svg>`
};

/* La maquette est une illustration de l'app, pas une capture : elle se nourrit
   du catalogue réel, donc elle ne peut pas annoncer un prix ou une taille que
   l'app ne pratique plus. Décorative, elle est masquée aux lecteurs d'écran —
   les quatre bénéfices disent déjà ce qu'elle montre. */
VB.appMockup = () => {
  const variant = VB.BIKE.variants[0];
  const day = VB.BIKE.pricingOptions.find(o => o.id === 'day');
  const avail = VB.availableOn(new Date());

  /* Un week-end à venir, jamais une date passée : la maquette ne doit pas
     vieillir sur la page. */
  const label = d => new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const start = new Date();
  start.setDate(start.getDate() + ((6 - start.getDay() + 7) % 7 || 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  return `
    <div class="app-phone" aria-hidden="true">
      <div class="app-phone-notch"></div>
      <div class="app-phone-screen">
        <div class="app-phone-head">
          <img src="assets/logo-mark.svg" alt="" width="24" height="24">
          <span>Mar'O Velo</span>
        </div>
        <div class="app-phone-search">
          <span class="app-phone-dates">${label(start)} → ${label(end)}</span>
          <span class="app-phone-place">Saint-Lyphard, Brière</span>
        </div>
        <div class="app-phone-tabs">
          <span class="is-on">Vélos</span><span>Formules</span><span>Options</span>
        </div>
        <div class="app-phone-card">
          <img src="${variant.image}" alt="" loading="lazy">
          <div class="app-phone-card-body">
            <strong>${VB.esc(VB.BIKE.name)}</strong>
            <span>${VB.esc(variant.size)} · ${VB.esc(variant.color)}</span>
            <span class="app-phone-pill">${avail}/${VB.BIKE.totalUnits} disponibles</span>
            <span class="app-phone-price">${VB.prixAffiche(day)} la journée</span>
          </div>
        </div>
        ${VB.BIKE.variants[1] ? `
        <div class="app-phone-card app-phone-card-cut">
          <img src="${VB.BIKE.variants[1].image}" alt="" loading="lazy">
          <div class="app-phone-card-body">
            <strong>${VB.esc(VB.BIKE.name)}</strong>
            <span>${VB.esc(VB.BIKE.variants[1].size)} · ${VB.esc(VB.BIKE.variants[1].color)}</span>
          </div>
        </div>` : ''}
      </div>
    </div>`;
};

VB.viewHomeApp = () => `
  <section class="home-app" aria-labelledby="homeAppTitle">
    <div class="home-app-text">
      <h2 class="home-app-title" id="homeAppTitle">Découvrez notre app mobile</h2>
      <p class="home-app-lede">Le même vélo, les mêmes tarifs, dans votre poche. Réservez,
      retrouvez vos locations et vos factures, où que vous soyez en Brière.</p>
      <ul class="home-app-list">
        ${VB.APP_BENEFITS.map(b => `
          <li><span class="home-app-icon">${VB.ICONS[b.icon]}</span>${VB.esc(b.text)}</li>`).join('')}
      </ul>
      <div class="home-app-badges">
        ${VB.storeBadge({
          href: VB.APP.appStore, glyph: VB.STORE_GLYPHS.apple,
          small: 'Télécharger dans', strong: "l'App Store", aria: 'App Store'
        })}
        ${VB.storeBadge({
          href: VB.APP.playStore, glyph: VB.STORE_GLYPHS.play,
          small: 'Disponible sur', strong: 'Google Play', aria: 'Google Play'
        })}
      </div>
      ${VB.APP.appStore || VB.APP.playStore ? '' : `
        <p class="home-app-note">L'app n'est pas encore publiée. En attendant,
        le site fait tout ce qu'elle fera —
        <button class="btn-link" data-nav="bike" type="button">réserver un vélo</button>.</p>`}
    </div>
    ${VB.appMockup()}
  </section>`;

/* ---------- Le bloc « Suivez-nous » ---------- */

/* Les marques officielles d'Instagram, de Facebook et de Google, redessinées
   en SVG. C'est l'usage que leurs chartes prévoient — identifier un lien vers
   son propre compte — contrairement aux badges App Store et Google Play plus
   haut, dont l'artwork est fourni et ne se redessine pas.

   Elles gardent leurs couleurs de marque, donc leur pastille est blanche dans
   les deux thèmes : posées sur le teal, le bleu Facebook et le dégradé
   Instagram deviendraient illisibles. */
VB.SOCIAL_GLYPHS = {
  instagram: `<svg class="social-glyph" viewBox="0 0 24 24" aria-hidden="true">
    <defs>
      <radialGradient id="igGrad" cx="30%" cy="107%" r="150%">
        <stop offset="0%" stop-color="#FDF497"></stop>
        <stop offset="5%" stop-color="#FDF497"></stop>
        <stop offset="45%" stop-color="#FD5949"></stop>
        <stop offset="60%" stop-color="#D6249F"></stop>
        <stop offset="90%" stop-color="#285AEB"></stop>
      </radialGradient>
    </defs>
    <g fill="url(#igGrad)">
      <path d="M12 2.16c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9
        1.38.16.42.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.41
        2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.41-.56-.22-.96-.48-1.38-.9-.42-.42-.68-.82-.9-1.38-.16-.42-.36-1.06-.41-2.23C2.17
        15.58 2.16 15.2 2.16 12s.01-3.58.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68
        1.38-.9.42-.16 1.06-.36 2.23-.41C8.42 2.17 8.8 2.16 12 2.16M12 0C8.74 0 8.33.01 7.05.07 5.78.13
        4.9.33 4.14.63c-.79.3-1.46.72-2.13 1.38C1.35 2.68.93 3.35.63 4.14.33 4.9.13 5.78.07 7.05.01 8.33
        0 8.74 0 12s.01 3.67.07 4.95c.06 1.27.26 2.15.56 2.91.3.79.72 1.46 1.38 2.13.67.67 1.34 1.08
        2.13 1.38.76.3 1.64.5 2.91.56C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c1.27-.06 2.15-.26
        2.91-.56.79-.3 1.46-.72 2.13-1.38.67-.67 1.08-1.34 1.38-2.13.3-.76.5-1.64.56-2.91.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.06-1.27-.26-2.15-.56-2.91-.3-.79-.72-1.46-1.38-2.13C21.32
        1.35 20.65.93 19.86.63c-.76-.3-1.64-.5-2.91-.56C15.67.01 15.26 0 12 0z"></path>
      <path d="M12 5.84A6.16 6.16 0 1 0 12 18.16 6.16 6.16 0 0 0 12 5.84zm0 10.16A4 4 0 1 1 12 8a4 4 0 0 1 0 8z"></path>
      <circle cx="18.41" cy="5.6" r="1.44"></circle>
    </g></svg>`,
  facebook: `<svg class="social-glyph" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#1877F2" d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.09 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02
      1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.48 0-1.95.93-1.95 1.87v2.25h3.32l-.53
      3.49h-2.79V24C19.61 23.09 24 18.1 24 12.07z"></path>
    <path fill="#FFFFFF" d="M16.67 15.56l.53-3.49h-3.32V9.82c0-.94.47-1.87 1.95-1.87h1.5V4.98s-1.37-.24-2.68-.24c-2.74
      0-4.53 1.67-4.53 4.69v2.64H7.08v3.49h3.05V24a12.1 12.1 0 0 0 3.75 0v-8.44z"></path></svg>`,
  google: `<svg class="social-glyph" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3.01h3.88c2.27-2.09
      3.58-5.17 3.58-8.82z"></path>
    <path fill="#34A853" d="M12 24c3.24 0 5.96-1.08 7.94-2.91l-3.88-3.01c-1.08.72-2.45 1.15-4.06 1.15-3.13
      0-5.78-2.11-6.73-4.96H1.27v3.11A12 12 0 0 0 12 24z"></path>
    <path fill="#FBBC05" d="M5.27 14.27a7.2 7.2 0 0 1 0-4.54V6.62H1.27a12 12 0 0 0 0 10.76l4-3.11z"></path>
    <path fill="#EA4335" d="M12 4.77c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27
      6.62l4 3.11C6.22 6.88 8.87 4.77 12 4.77z"></path></svg>`
};

/* Même règle que les badges de magasin : lien quand l'adresse existe, tuile
   éteinte sinon. Le texte secondaire dit ce qu'on va y chercher, pas le nom
   du réseau répété. */
VB.socialTile = ({ href, glyph, name, desc, soon }) => {
  const inner = `<span class="social-tile-glyph">${glyph}</span>
    <span class="social-tile-text">
      <strong>${VB.esc(name)}</strong><small>${VB.esc(href ? desc : soon)}</small>
    </span>`;
  return href
    ? `<a class="social-tile" href="${VB.esc(href)}" target="_blank" rel="noopener">${inner}</a>`
    : `<span class="social-tile social-tile-soon" role="img"
             aria-label="${VB.esc(name)} — bientôt disponible">${inner}
         <span class="social-soon">bientôt</span></span>`;
};

VB.viewHomeSocial = () => {
  const s = VB.SOCIAL;
  return `
  <section class="home-social" aria-labelledby="homeSocialTitle">
    <div class="home-social-head">
      <h2 class="home-social-title" id="homeSocialTitle">Suivez-nous</h2>
      <p class="home-social-lede">Les balades du moment, l'état des chemins et les
      nouveautés de la saison.</p>
    </div>
    <div class="home-social-tiles">
      ${VB.socialTile({
        href: s.instagram, glyph: VB.SOCIAL_GLYPHS.instagram, name: 'Instagram',
        desc: 'Nos balades en images', soon: 'Compte à venir'
      })}
      ${VB.socialTile({
        href: s.facebook, glyph: VB.SOCIAL_GLYPHS.facebook, name: 'Facebook',
        desc: 'Horaires et actualités', soon: 'Page à venir'
      })}
      ${VB.socialTile({
        href: s.google, glyph: VB.SOCIAL_GLYPHS.google, name: 'Avis Google',
        desc: 'Nous trouver et nous noter', soon: 'Fiche à venir'
      })}
    </div>
    ${s.instagram || s.facebook || s.google ? '' : `
      <p class="home-social-note">Nos comptes ouvrent avant la saison.</p>`}
  </section>`;
};

/* ---------- Le bloc « Balades » ---------- */

VB.viewHomeBalades = () => `
  <section class="home-social" aria-labelledby="homeBaladesTitle">
    <div class="home-social-head">
      <h2 class="home-social-title" id="homeBaladesTitle">Où rouler en Brière</h2>
      <p class="home-social-lede">Des parcours tenus à jour par ceux qui les balisent.
      Chaque lien s'ouvre sur leur site.</p>
    </div>
    <div class="home-social-tiles">
      ${VB.BALADES.map(b => `
      <a class="social-tile" href="${VB.esc(b.url)}" target="_blank" rel="noopener">
        <span class="social-tile-text">
          <strong>${VB.esc(b.nom)} ↗</strong>
          <small>${VB.esc(b.detail)}</small>
          <small>${VB.esc(b.source)}</small>
        </span>
      </a>`).join('')}
    </div>
  </section>`;

VB.viewHome = () => {
  const account = VB.Accounts.current();
  const avail = VB.availableOn(new Date());
  const level = VB.levelFor(avail, VB.BIKE.totalUnits);
  const mine = VB.visibleReservations().filter(r => r.status !== 'cancelled').length;

  const entries = [
    {
      nav: 'bike',
      icon: VB.ICONS.bike,
      image: 'assets/home/velos.jpg',
      imageAlt: 'Deux vélos à assistance électrique sur un chemin, au bord du marais',
      deco: VB.DECOS.soleilPointu,
      title: 'Vélos',
      desc: `${VB.esc(VB.BIKE.brand)} ${VB.esc(VB.BIKE.name)}. Tarifs et réservation.`,
      meta: `<span class="avail-pill ${level}"><i></i>${avail}/${VB.BIKE.totalUnits} disponibles</span>`,
      primary: true
    },
    {
      nav: 'reservations',
      icon: VB.ICONS.calendar,
      image: 'assets/home/cyclistes.jpg',
      imageAlt: 'Deux cyclistes sur un chemin de halage, un moulin au loin',
      imagePos: '22% center',
      deco: VB.DECOS.soleilSouple,
      title: 'Mes réservations',
      desc: 'Vos locations, vos factures et vos avoirs.',
      meta: mine > 0
        ? `<span class="home-count">${mine} en cours</span>`
        : `<span class="home-muted">Aucune en cours</span>`
    },
    account
      ? {
          nav: 'account',
          icon: VB.ICONS.person,
          image: 'assets/bike-crossover-e.jpg',
          imageAlt: 'Vélo à assistance électrique à cadre bas, beige',
          deco: VB.DECOS.soleilAjoure,
          title: 'Mon compte',
          desc: 'Vos coordonnées et votre mot de passe.',
          meta: `<span class="home-muted">${VB.esc(account.email)}</span>`
        }
      : {
          action: 'go-signin',
          icon: VB.ICONS.person,
          image: 'assets/bike-crossover-e.jpg',
          imageAlt: 'Vélo à assistance électrique à cadre bas, beige',
          deco: VB.DECOS.soleilAjoure,
          title: 'Se connecter',
          desc: 'Retrouvez vos réservations passées.',
          meta: `<span class="home-muted">Ou créer un compte</span>`
        },
    {
      nav: 'legal',
      icon: VB.ICONS.info,
      image: 'assets/home/briere.jpg',
      imageAlt: 'Une barque sur le marais, le village en arrière-plan',
      deco: VB.DECOS.fleur,
      title: 'Informations',
      desc: 'Mentions légales, confidentialité et CGL.',
      meta: `<span class="home-muted">Nous contacter</span>`
    }
  ];

  return `
    <div class="home">
      <div class="home-hero">
        <div class="home-hero-text">
          <p class="home-tagline">Saint-Lyphard, au cœur de la Brière</p>
          <h1 class="home-title">roulez. respirez. revenez.</h1>
          <p class="home-lede">Des vélos à assistance électrique pour parcourir les marais, les villages
          et les chemins de Brière. Antivol et support téléphone inclus, casque et panier en option, livraison possible dans
          un rayon de ${VB.BIKE.deliveryRadiusKm} km.</p>
          <div class="home-hero-actions">
            <button class="btn btn-primary" data-nav="bike" type="button">Réserver un vélo</button>
            <a class="btn btn-ghost" href="${VB.CONTACT.phoneHref}">${VB.esc(VB.CONTACT.phone)}</a>
          </div>
        </div>
      </div>

      <p class="home-section-pill">Préparez votre balade</p>

      <div class="home-grid">
        ${entries.map(e => `
          <button class="home-card ${e.primary ? 'home-card-primary' : ''}"
                  ${e.nav ? `data-nav="${e.nav}"` : `data-action="${e.action}"`}>
            <img class="home-card-photo" src="${e.image}" alt="${VB.esc(e.imageAlt)}" loading="lazy"
                 ${e.imagePos ? `style="object-position:${e.imagePos}"` : ''}>
            <span class="home-card-deco">${e.deco}</span>
            <span class="home-card-icon">${e.icon}</span>
            <span class="home-card-body">
              <span class="home-card-title">${VB.esc(e.title)}</span>
              <span class="home-card-desc">${VB.esc(e.desc)}</span>
              <span class="home-card-meta">${e.meta}</span>
            </span>
          </button>`).join('')}
      </div>

      ${VB.viewHomeBalades()}

      ${VB.viewHomeApp()}

      ${VB.viewHomeSocial()}
    </div>
  `;
};
