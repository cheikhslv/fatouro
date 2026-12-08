/* ===================================================================
   FATOURO — outil de recadrage des photos (réservé à l'admin)
   · glisser la photo (souris ou doigt) pour choisir la partie visible
   · zoomer / dézoomer : curseur, boutons − +, molette, ou pincer à 2 doigts
   Cadrage.ouvrir(img, { cadre, barre }) -> Promise<{x,y,z} | null (annulé)>
=================================================================== */
const Cadrage = (() => {
  const borne = (v, a, b) => Math.min(b, Math.max(a, v));
  const ZOOM_MAX = 4;

  // Taille affichée de la photo et zoom minimum (photo entière visible)
  function mesures(img, z) {
    const bw = img.offsetWidth, bh = img.offsetHeight;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh || !bw || !bh) return null;
    const cover = Math.max(bw / nw, bh / nh);
    const contain = Math.min(bw / nw, bh / nh);
    const fit = getComputedStyle(img).objectFit === "contain" ? contain : cover;
    return { bw, bh, w: nw * fit * z, h: nh * fit * z, zMin: Math.min(1, contain / fit) };
  }

  async function ouvrir(img, opts = {}) {
    try { if (!img.complete || !img.naturalWidth) await img.decode(); } catch (e) {}
    const avant = { pos: img.style.objectPosition, origin: img.style.transformOrigin, scale: img.style.scale };
    const init = opts.cadre || { x: 50, y: 50, z: 1 };
    let c = { x: init.x, y: init.y, z: init.z };
    const m0 = mesures(img, 1);
    const zMin = m0 ? Math.round(m0.zMin * 100) / 100 : 1;

    return new Promise((fin) => {
      img.classList.add("is-cropping");

      // Zone posée sur la photo : on y fait glisser la photo
      const zone = document.createElement("div");
      zone.className = "crop-zone";
      img.parentElement.appendChild(zone);

      // Barre d'outils (en bas de l'écran, ou dans un conteneur donné)
      const barre = document.createElement("div");
      barre.className = "crop-bar" + (opts.barre ? " crop-bar--inline" : "");
      barre.innerHTML = `
        <p class="crop-bar__hint">✥ Fais glisser la photo pour la déplacer · zoome avec le curseur</p>
        <div class="crop-bar__zoom">
          <button type="button" data-a="moins" aria-label="Dézoomer">−</button>
          <input type="range" min="${zMin}" max="${ZOOM_MAX}" step="0.01" aria-label="Zoom" />
          <button type="button" data-a="plus" aria-label="Zoomer">+</button>
          <span class="crop-bar__val"></span>
        </div>
        <div class="crop-bar__btns">
          <button type="button" data-a="reset">Réinitialiser</button>
          <button type="button" data-a="annuler">Annuler</button>
          <button type="button" data-a="ok" class="is-main">✓ Enregistrer</button>
        </div>`;
      (opts.barre || document.body).appendChild(barre);
      const curseur = barre.querySelector("input");
      const val = barre.querySelector(".crop-bar__val");

      const dessiner = () => {
        c.x = borne(c.x, 0, 100); c.y = borne(c.y, 0, 100); c.z = borne(c.z, zMin, ZOOM_MAX);
        appliquerCadre(img, c);
        curseur.value = c.z;
        val.textContent = Math.round(c.z * 100) + " %";
      };
      const zoomer = (z) => { c.z = z; dessiner(); };

      // --- glisser (1 doigt / souris) et pincer (2 doigts)
      const doigts = new Map();
      let depart = null;
      const nouveauDepart = () => {
        const pts = [...doigts.values()];
        const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
        const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
        const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
        depart = { cx, cy, dist, x: c.x, y: c.y, z: c.z };
      };
      zone.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        zone.setPointerCapture(e.pointerId);
        doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        zone.classList.add("is-drag");
        nouveauDepart();
      });
      zone.addEventListener("pointermove", (e) => {
        if (!doigts.has(e.pointerId) || !depart) return;
        doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...doigts.values()];
        if (pts.length > 1 && depart.dist) {
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          c.z = borne(depart.z * (dist / depart.dist), zMin, ZOOM_MAX);
        }
        const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
        const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
        const m = mesures(img, c.z);
        if (m) {
          // Le point x % de la photo est posé sur le point x % du cadre :
          // déplacer de dx pixels change x de dx * 100 / (largeur cadre − largeur photo).
          if (Math.abs(m.bw - m.w) > 1) c.x = depart.x + ((cx - depart.cx) * 100) / (m.bw - m.w);
          if (Math.abs(m.bh - m.h) > 1) c.y = depart.y + ((cy - depart.cy) * 100) / (m.bh - m.h);
        }
        dessiner();
      });
      const lacher = (e) => {
        doigts.delete(e.pointerId);
        if (doigts.size) nouveauDepart();
        else { depart = null; zone.classList.remove("is-drag"); }
      };
      zone.addEventListener("pointerup", lacher);
      zone.addEventListener("pointercancel", lacher);
      zone.addEventListener("wheel", (e) => {
        e.preventDefault();
        zoomer(c.z * Math.exp(-e.deltaY * 0.0015));
      }, { passive: false });
      // Le clic sur la zone ne doit pas ouvrir le lien / la fiche en dessous
      zone.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
      barre.addEventListener("click", (e) => e.stopPropagation());

      curseur.addEventListener("input", () => zoomer(+curseur.value));
      barre.querySelector('[data-a="moins"]').addEventListener("click", () => zoomer(c.z / 1.15));
      barre.querySelector('[data-a="plus"]').addEventListener("click", () => zoomer(c.z * 1.15));
      barre.querySelector('[data-a="reset"]').addEventListener("click", () => { c = { x: 50, y: 50, z: 1 }; dessiner(); });

      const fermer = (resultat) => {
        document.removeEventListener("keydown", clavier, true);
        zone.remove();
        barre.remove();
        img.classList.remove("is-cropping");
        if (!resultat) {
          img.style.objectPosition = avant.pos;
          img.style.transformOrigin = avant.origin;
          img.style.scale = avant.scale;
        }
        fin(resultat);
      };
      const clavier = (e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fermer(null); }
      };
      document.addEventListener("keydown", clavier, true);
      barre.querySelector('[data-a="annuler"]').addEventListener("click", () => fermer(null));
      barre.querySelector('[data-a="ok"]').addEventListener("click", () => {
        fermer({ x: Math.round(c.x * 10) / 10, y: Math.round(c.y * 10) / 10, z: Math.round(c.z * 100) / 100 });
      });

      dessiner();
    });
  }

  return { ouvrir };
})();
