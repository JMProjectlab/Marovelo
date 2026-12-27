/* Le vélo en trois dimensions.
 *
 * POURQUOI DEUX FICHIERS
 *
 * Aucun modèle du Nakamura Crossover E n'existe : c'est une marque
 * propre à Intersport, les fichiers du constructeur ne sortent pas. On
 * en construit donc un à partir de deux vélos du commerce, chacun pour
 * ce qu'il a de juste :
 *
 *   • `crossover-e-cadre.glb` donne le cadre et surtout ce qui dit
 *     l'électrique — la batterie sur le tube diagonal avec ses témoins
 *     de charge, le moteur dans le moyeu arrière, le porte-bagages ;
 *   • `crossover-e-roues.glb` donne les roues fines, que le Crossover E
 *     a et que le premier n'a pas, plus son panier en osier.
 *
 * Deux découpes sont faites dans les maillages, faute de nœuds
 * séparables : la barre supérieure (le Crossover E est un cadre bas) et
 * les garde-boue (ceux d'un fat bike sont trop larges pour des roues
 * fines, et ils partagent leur maillage avec le capot de la batterie —
 * tout masquer ferait disparaître la batterie). On sélectionne les
 * triangles par leur position.
 *
 * CE QUI RESTE À FAIRE
 *
 * C'est une approximation, pas le vrai vélo. Le jour où un scan
 * photogrammétrique du parc existe, il remplace ces deux fichiers et
 * les découpes disparaissent avec eux.
 *
 * CE DONT LE SITE NE DÉPEND PAS
 *
 * La réservation ne dépend jamais de la 3D. Si `THREE` n'est pas
 * chargé, si le navigateur n'a pas WebGL, si un `.glb` ne répond pas,
 * `VB.Scene3D.monter` renvoie `false` et l'appelant garde sa photo.
 */

window.VB = window.VB || {};

VB.Scene3D = (() => {
  /* Cotes relevées sur le modèle, en mètres, dans un repère où x court
     du moyeu arrière vers l'avant, y monte du sol et z traverse le
     vélo. Elles viennent du fichier lui-même, pas d'une estimation. */
  const ROTATION_Y = 90;          // le nez du modèle pointe vers +z, le mien vers +x
  const EMPATTEMENT = 1.170;
  const HUB_Y = 0.330;
  const ROUE_ECHELLE = HUB_Y / 0.357;   // les roues fines ramenées à la taille des moyeux

  const BEIGE = 0xDCD1B8;
  const RACK = { x: -0.092, y: 0.742 };

  /* Les accessoires, et où ils se posent. `osier` dit que la pièce est
     prise dans le modèle plutôt que dessinée. */
  const ANCRAGES = {
    'panier-avant':    { osier: true,  x: 1.000, y: 0.880 },
    'panier-arriere':  { osier: true,  x: RACK.x, y: RACK.y },
    'siege-yepp-maxi': { osier: false, x: RACK.x + 0.055, y: RACK.y - 0.700 },
    'siege-qibbel':    { osier: false, x: RACK.x + 0.055, y: RACK.y - 0.700 }
  };

  let renderer, scene, camera, groupe, accessoires = {}, raf = null, hote = null, observateur = null;
  let yawCible = -34, yawCourant = -34, pret = false, dernierFrame = -1e9;

  /* Un vélo qui tourne tout seul est une animation : on ne l'impose pas
     à qui a demandé qu'on lui en épargne. Le vélo reste alors sur sa vue
     de trois-quarts, et les pastilles continuent de fonctionner. */
  let autoRotate = !window.matchMedia
    || !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Matières ---------- */

  const M = {};
  function mat(color, roughness, metalness, env) {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(color), roughness, metalness,
      envMapIntensity: env === undefined ? 0.7 : env
    });
  }

  /* `envMapIntensity` compte autant que la couleur : l'environnement
     éclaire toutes les matières, et sans le brider une peinture noire
     ressort en gris moyen une fois encodée en sRGB. */
  function materiaux() {
    M.acc      = mat(0x171B18, 0.54, 0.08, 0.16);
    M.accClair = mat(0x262C28, 0.56, 0.06, 0.18);
    M.acier    = mat(0x8E897F, 0.32, 0.82, 0.95);
    M.sangle   = mat(0xA8936C, 0.80, 0.00, 0.40);
  }

  /* ---------- Petites fabriques ---------- */

  function tube(parent, a, b, r, material, seg) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const dir = new THREE.Vector3().subVectors(vb, va);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), seg || 12), material);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  /* Une coque de siège enfant n'a aucune arête vive : des ellipsoïdes la
     décrivent mieux qu'un assemblage de boîtes, et se posent sans jurer
     à côté d'un modèle soigné. */
  function ovoide(parent, c, r, material) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), material);
    m.position.set(c[0], c[1], c[2]);
    m.scale.set(r[0], r[1], r[2]);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  function siegeYeppMaxi() {
    const g = new THREE.Group();
    ovoide(g, [-0.062, 0.766, 0], [0.175, 0.062, 0.145], M.acc);
    ovoide(g, [-0.068, 0.790, 0], [0.145, 0.040, 0.115], M.accClair);
    ovoide(g, [-0.196, 0.920, 0], [0.052, 0.170, 0.130], M.acc);
    ovoide(g, [-0.206, 1.052, 0], [0.050, 0.055, 0.098], M.accClair);
    ovoide(g, [-0.070, 0.846, 0.132], [0.150, 0.058, 0.026], M.acc);
    ovoide(g, [-0.070, 0.846, -0.132], [0.150, 0.058, 0.026], M.acc);
    for (const z of [0.168, -0.168]) {
      tube(g, [-0.112, 0.760, z * 0.80], [-0.132, 0.520, z], 0.010, M.acc, 10);
      ovoide(g, [-0.136, 0.506, z], [0.044, 0.014, 0.024], M.acc);
    }
    for (const z of [0.052, -0.052])
      tube(g, [-0.158, 0.900, z], [-0.086, 0.790, z], 0.009, M.sangle, 8);
    return g;
  }

  function siegeQibbel() {
    const g = new THREE.Group();
    ovoide(g, [-0.052, 0.744, 0], [0.186, 0.044, 0.150], M.acc);
    ovoide(g, [-0.052, 0.768, 0], [0.158, 0.030, 0.122], M.accClair);
    ovoide(g, [-0.198, 0.846, 0], [0.046, 0.108, 0.132], M.acc);
    ovoide(g, [-0.052, 0.794, 0.142], [0.160, 0.040, 0.022], M.acc);
    ovoide(g, [-0.052, 0.794, -0.142], [0.160, 0.040, 0.022], M.acc);
    for (const z of [0.176, -0.176]) {
      tube(g, [-0.080, 0.738, z * 0.80], [-0.104, 0.498, z], 0.010, M.acc, 10);
      ovoide(g, [-0.108, 0.484, z], [0.050, 0.013, 0.026], M.acc);
    }
    return g;
  }

  /* ---------- Découpes dans les maillages ---------- */

  /* Un tube modélisé n'a de sommets qu'à ses jonctions : c'est pour ça
     que les cotes ci-dessous sont des extrémités et non un tracé. */
  function enleverBarreSuperieure(racine) {
    let cadre = null;
    racine.traverse(n => {
      if (n.isMesh && n.material && n.material.name === 'Paint_Orange'
          && n.parent && n.parent.name === 'Fat_Tyre_E_Bike') cadre = n;
    });
    if (!cadre) return;

    racine.updateMatrixWorld(true);
    const A = cadre.worldToLocal(new THREE.Vector3(0, 0.880, 0.300));
    const B = cadre.worldToLocal(new THREE.Vector3(0, 0.700, -0.220));
    decouper(cadre, (centre) => {
      const ab = new THREE.Vector3().subVectors(B, A);
      const u = centre.clone().sub(A).dot(ab) / ab.lengthSq();
      if (u <= 0.08 || u >= 0.92) return false;   // on épargne les jonctions
      return centre.distanceTo(ab.multiplyScalar(u).add(A)) < 0.052;
    });
  }

  /* Un garde-boue est ce qui tourne autour d'un moyeu. La mesure se fait
     dans le plan du vélo, sans tenir compte de la largeur. */
  function enleverGardeBoue(racine) {
    racine.updateMatrixWorld(true);
    const moyeux = [{ y: HUB_Y, z: EMPATTEMENT / 2 }, { y: HUB_Y, z: -EMPATTEMENT / 2 }];
    racine.traverse(n => {
      if (!n.isMesh || !n.material || n.material.name !== 'Plastic_Black') return;
      if (n.parent && n.parent.name === 'Crank') return;    // le carter de chaîne reste
      decouper(n, (centre) => moyeux.some(m =>
        Math.hypot(centre.y - m.y, centre.z - m.z) > 0.315 &&
        Math.hypot(centre.y - m.y, centre.z - m.z) < 0.560), true);
    });
  }

  /** Retire d'un maillage les triangles dont le centre satisfait `test`.
      `enMonde` dit si le test travaille en coordonnées monde. */
  function decouper(mesh, test, enMonde) {
    const geo = mesh.geometry, pos = geo.attributes.position, idx = geo.index;
    const total = idx ? idx.count : pos.count;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const centre = new THREE.Vector3();
    const garde = [];

    for (let t = 0; t < total; t += 3) {
      const i0 = idx ? idx.getX(t) : t;
      const i1 = idx ? idx.getX(t + 1) : t + 1;
      const i2 = idx ? idx.getX(t + 2) : t + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      centre.copy(a).add(b).add(c).multiplyScalar(1 / 3);
      if (enMonde) mesh.localToWorld(centre);
      if (!test(centre)) garde.push(i0, i1, i2);
    }
    geo.setIndex(garde);
    geo.computeBoundingSphere();
  }

  /* ---------- Montage ---------- */

  function habiller(o) {
    if (!o.isMesh || !o.material) return;
    o.castShadow = true; o.receiveShadow = true;
    const m = o.material;
    m.envMapIntensity = 0.55;
    if (m.map) m.map.encoding = THREE.sRGBEncoding;
    // Les deux modèles arrivent en orange et en bleu canard.
    if (m.name === 'Paint_Orange' || m.name === 'Paint_Teal' || m.name === 'Paint_Cream') {
      m.color.setHex(BEIGE).convertSRGBToLinear();
      m.roughness = 0.26; m.metalness = 0.10;
    }
  }

  /** Détache un nœud en gardant sa pose, puis le recentre sur son propre
      centre : indispensable pour aller chercher une roue dans un vélo et
      la poser dans un autre. */
  function detacher(noeud) {
    noeud.updateMatrixWorld(true);
    const pose = noeud.matrixWorld.clone();
    noeud.position.set(0, 0, 0); noeud.rotation.set(0, 0, 0); noeud.scale.set(1, 1, 1);
    noeud.applyMatrix4(pose);
    const pivot = new THREE.Group();
    pivot.add(noeud);
    const b = new THREE.Box3().setFromObject(noeud);
    noeud.position.sub(b.getCenter(new THREE.Vector3()));
    return pivot;
  }

  function lumieres() {
    scene.add(new THREE.HemisphereLight(0xE9F1EC, 0x4A443A, 0.14));

    const cle = new THREE.DirectionalLight(0xFFF6E8, 1.45);
    cle.position.set(2.6, 3.6, 2.4);
    cle.castShadow = true;
    cle.shadow.mapSize.set(2048, 2048);
    cle.shadow.camera.near = 1; cle.shadow.camera.far = 12;
    cle.shadow.camera.left = -1.8; cle.shadow.camera.right = 1.8;
    cle.shadow.camera.top = 1.8; cle.shadow.camera.bottom = -1.2;
    cle.shadow.bias = -0.0012; cle.shadow.radius = 3;
    scene.add(cle);

    const remplissage = new THREE.DirectionalLight(0xDCE8F2, 0.26);
    remplissage.position.set(-2.8, 1.6, 1.6);
    scene.add(remplissage);

    const contre = new THREE.DirectionalLight(0xFFFFFF, 0.38);
    contre.position.set(-1.4, 2.2, -3.2);
    scene.add(contre);

    // Un environnement sombre, juste pour que les chromes et la laque
    // aient quelque chose à refléter sans délaver les noirs.
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const c = document.createElement('canvas');
    c.width = 32; c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#9aa5a1'); grad.addColorStop(0.45, '#5c635f');
    grad.addColorStop(0.55, '#333835'); grad.addColorStop(1, '#0e100f');
    g.fillStyle = grad; g.fillRect(0, 0, 32, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(tex).texture;
    tex.dispose(); pmrem.dispose();
  }

  /* Peindre une image, tout de suite.

     La boucle d'animation ne suffit pas : `requestAnimationFrame` ne se
     déclenche pas dans un onglet caché, et il existe assez de contextes
     où il est bridé — onglet en arrière-plan restauré, webview, économie
     d'énergie — pour qu'un écran qui n'en dépendrait que d'elle reste
     vide. Tout changement d'état peint donc son image sans attendre. */
  function peindre() {
    if (!renderer || !scene || !camera) return;
    const a = yawCourant * Math.PI / 180;
    camera.position.set(Math.sin(a) * 3.42, 1.06, Math.cos(a) * 3.42);
    camera.lookAt(0, 0.70, 0);
    renderer.render(scene, camera);
  }

  /* `raf` dit qu'une image a été DEMANDÉE, pas qu'elle a été rendue :
     dans un onglet caché la demande reste en attente indéfiniment. Seule
     la date de la dernière image dit si la boucle vit vraiment. */
  function boucleVivante() { return performance.now() - dernierFrame < 300; }

  function boucle() {
    raf = requestAnimationFrame(boucle);
    dernierFrame = performance.now();
    if (autoRotate) yawCible -= 0.16;
    yawCourant += (yawCible - yawCourant) * (autoRotate ? 1 : 0.1);
    peindre();
  }

  let derniereTaille = '';
  function dimensionner() {
    if (!renderer || !hote) return;
    const w = hote.clientWidth, h = hote.clientHeight;
    if (!w || !h) return;
    const cle = w + 'x' + h;
    if (cle === derniereTaille) return;    // l'observateur se déclenche souvent
    derniereTaille = cle;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    peindre();
  }

  /* ---------- API ---------- */

  return {
    /** Monte la scène dans un élément. Renvoie `false` si la 3D n'est pas
        possible — l'appelant garde alors sa photo. */
    monter(element) {
      if (pret && hote === element) { dimensionner(); peindre(); return true; }
      if (!window.THREE || !THREE.GLTFLoader || !element) return false;

      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch (e) {
        return false;
      }

      hote = element;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.92;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      hote.insertBefore(renderer.domElement, hote.firstChild);

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(31, 16 / 11, 0.1, 60);
      materiaux();
      lumieres();

      const sol = new THREE.Mesh(new THREE.PlaneGeometry(14, 14),
                                 new THREE.ShadowMaterial({ opacity: 0.30 }));
      sol.rotation.x = -Math.PI / 2;
      sol.receiveShadow = true;
      scene.add(sol);

      groupe = new THREE.Group();
      groupe.position.x = -EMPATTEMENT / 2;
      scene.add(groupe);

      // Les sièges sont dessinés : aucun modèle du commerce n'en porte.
      accessoires['siege-yepp-maxi'] = siegeYeppMaxi();
      accessoires['siege-qibbel'] = siegeQibbel();
      for (const id of ['siege-yepp-maxi', 'siege-qibbel']) {
        const a = ANCRAGES[id];
        accessoires[id].position.set(a.x, a.y, 0);
        accessoires[id].visible = false;
        groupe.add(accessoires[id]);
      }

      charger();
      /* Un écouteur `resize` de fenêtre ne voit que les changements de
         fenêtre. Le bloc, lui, change aussi de taille quand la colonne
         se réorganise ou que le configurateur se redessine — et un
         canvas qui ne suit pas se retrouve étiré et flou. On observe
         donc le bloc, pas la fenêtre. */
      if (window.ResizeObserver) {
        observateur = new ResizeObserver(dimensionner);
        observateur.observe(hote);
      } else {
        window.addEventListener('resize', dimensionner);
      }
      attraper();
      dimensionner();
      boucle();
      peindre();
      pret = true;
      return true;
    },

    /** Montre la combinaison d'un vélo : `{ avant, arriere }`. */
    montrer(ligne) {
      for (const id in accessoires)
        accessoires[id].visible = !!ligne && (ligne.avant === id || ligne.arriere === id);
      peindre();
    },

    /** Oriente la caméra, en degrés, par le chemin le plus court. */
    regarder(yaw) {
      autoRotate = false;
      yawCible += ((yaw - yawCible) % 360 + 540) % 360 - 180;
      // Sans boucle vivante, pas de transition : on va droit à l'angle.
      if (!boucleVivante()) yawCourant = yawCible;
      peindre();
    },

    /** Libère le contexte WebGL quand on quitte l'écran : un GPU qui
        tourne dans une page qu'on ne regarde plus ne sert personne. */
    demonter() {
      if (raf) { cancelAnimationFrame(raf); raf = null; }
      if (renderer) { renderer.dispose(); if (renderer.domElement.parentNode) renderer.domElement.remove(); }
      if (observateur) { observateur.disconnect(); observateur = null; }
      window.removeEventListener('resize', dimensionner);
      renderer = scene = camera = groupe = hote = null;
      accessoires = {}; pret = false; autoRotate = true;
    },

    get monte() { return pret; }
  };

  /* ---------- Chargement des deux fichiers ---------- */

  function charger() {
    const loader = new THREE.GLTFLoader();

    loader.load('assets/crossover-e-cadre.glb', gltf => {
      const velo = gltf.scene;
      enleverBarreSuperieure(velo);        // avant toute rotation
      enleverGardeBoue(velo);
      velo.rotation.y = ROTATION_Y * Math.PI / 180;
      velo.position.x = EMPATTEMENT / 2;
      velo.traverse(habiller);

      // Les roues grasses partent : les fines les remplacent.
      const grasses = [];
      velo.traverse(n => { if (n.name === 'Front_Wheel' || n.name === 'Rear_Wheel') grasses.push(n); });
      for (const r of grasses) r.parent.remove(r);

      groupe.add(velo);
      peindre();
      chargerRoues(loader);
    }, undefined, () => {
      // Le cadre n'a pas répondu : on laisse la place à la photo.
      VB.Scene3D.demonter();
      document.dispatchEvent(new CustomEvent('vb:scene3d-indisponible'));
    });
  }

  function chargerRoues(loader) {
    loader.load('assets/crossover-e-roues.glb', gltf => {
      const autre = gltf.scene;
      autre.updateMatrixWorld(true);
      autre.traverse(habiller);

      let osier = null;
      const roues = {};
      autre.traverse(n => {
        if (n.name === 'Front_Wheel' || n.name === 'Rear_Wheel') roues[n.name] = n;
        if (n.isMesh && n.material && n.material.name === 'Wicker') osier = n;
      });

      for (const [nom, x] of [['Rear_Wheel', 0], ['Front_Wheel', EMPATTEMENT]]) {
        if (!roues[nom]) continue;
        const pivot = detacher(roues[nom]);
        pivot.scale.setScalar(ROUE_ECHELLE);
        pivot.rotation.y = ROTATION_Y * Math.PI / 180;
        pivot.position.set(x, HUB_Y, 0);
        groupe.add(pivot);
      }

      /* Le panier en osier sert à l'avant, et cloné sur le porte-bagages
         pour l'arrière : deux vrais paniers plutôt qu'un vrai et une
         boîte dessinée. */
      if (osier) {
        const poser = (noeud, ancre) => {
          const pivot = detacher(noeud);
          const b = new THREE.Box3().setFromObject(pivot);
          pivot.position.set(ancre.x, ancre.y + (b.max.y - b.min.y) / 2, 0);
          pivot.visible = false;
          groupe.add(pivot);
          return pivot;
        };
        accessoires['panier-avant'] = poser(osier, ANCRAGES['panier-avant']);
        accessoires['panier-arriere'] = poser(osier.clone(), ANCRAGES['panier-arriere']);
      }
      peindre();
      document.dispatchEvent(new CustomEvent('vb:scene3d-prete'));
    }, undefined, () => {
      // Les roues manquent : le cadre seul vaut mieux que rien, et la
      // réservation ne s'en trouve pas affectée.
      document.dispatchEvent(new CustomEvent('vb:scene3d-prete'));
    });
  }

  /* On attrape le vélo et on le fait tourner. */
  function attraper() {
    let actif = false, x0 = 0, y0 = 0;
    const debut = e => {
      if (e.target.closest && e.target.closest('.vue-3d-btn')) return;
      actif = true;
      x0 = (e.touches ? e.touches[0] : e).clientX;
      y0 = yawCible;
      autoRotate = false;
      hote.classList.add('tire');
    };
    const bouge = e => {
      if (!actif) return;
      yawCible = y0 - ((e.touches ? e.touches[0] : e).clientX - x0) * 0.4;
      if (e.cancelable) e.preventDefault();
    };
    const fin = () => { actif = false; if (hote) hote.classList.remove('tire'); };

    hote.addEventListener('mousedown', debut);
    window.addEventListener('mousemove', bouge);
    window.addEventListener('mouseup', fin);
    hote.addEventListener('touchstart', debut, { passive: true });
    hote.addEventListener('touchmove', bouge, { passive: false });
    hote.addEventListener('touchend', fin);
  }
})();
