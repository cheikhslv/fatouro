/* ===================================================================
   FATOURO — outils admin SUR le site public
   Si un admin est connecté : barre admin en haut de chaque page
   + mode « Modifier les images » (bannières, cartes, photos des pages).
   Les visiteurs et les clients ne voient rien de tout ça.
=================================================================== */
(function () {
  const sb = typeof getSupabase === "function" ? getSupabase() : null;
  if (!sb) return;

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let IMAGES = {};    // cle -> { chemin, position } (images personnalisées ou recadrées)
  let edition = false;

  // Réduit la photo avant l'envoi (max 2000 px, JPEG)
  async function compresser(file, max = 2000, qualite = 0.85) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const r = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * r); c.height = Math.round(bmp.height * r);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      return (await new Promise((ok) => c.toBlob(ok, "image/jpeg", qualite))) || file;
    } catch { return file; }
  }

  function toast(texte, erreur = false) {
    let t = document.getElementById("adminToast");
    if (!t) { t = document.createElement("div"); t.id = "adminToast"; document.body.appendChild(t); }
    t.textContent = texte;
    t.className = "admin-toast" + (erreur ? " admin-toast--err" : "");
    t.hidden = false;
    clearTimeout(t._timer);
    t._timer = setTimeout(() => (t.hidden = true), erreur ? 6000 : 3000);
  }

  async function chargerImages() {
    const { data } = await sb.from("site_images").select("*");
    IMAGES = {};
    (data || []).forEach((r) => (IMAGES[r.cle] = r));
  }

  /* ---------- Barre admin ---------- */
  function afficherBarre(nom) {
    const page = location.pathname.split("/").pop() || "index.html";
    const lien = (href, texte) => `<a href="${href}"${page === href ? ' class="is-here"' : ""}>${texte}</a>`;
    const bar = document.createElement("div");
    bar.className = "admin-bar";
    bar.innerHTML = `
      <span class="admin-bar__who">⚙ Admin · <strong>${esc(nom)}</strong></span>
      <nav class="admin-bar__links">
        ${lien("index.html", "Accueil")}
        ${lien("femmes.html", "Femmes")}
        ${lien("hommes.html", "Hommes")}
        ${lien("enfants.html", "Enfants")}
        <span class="admin-bar__sep"></span>
        <a href="admin.html#articles">Articles</a>
        <a href="admin.html#commandes">Commandes</a>
        <a href="admin.html#admins">Admins</a>
      </nav>
      <div class="admin-bar__right">
        ${document.querySelector("[data-img]") ? `<button type="button" class="admin-bar__btn" id="adminEditBtn">📷 Modifier les images</button>` : ""}
        <button type="button" class="admin-bar__btn admin-bar__btn--ghost" id="adminLogout">Déconnexion</button>
      </div>`;
    document.body.prepend(bar);
    document.body.classList.add("has-admin-bar");

    const btn = document.getElementById("adminEditBtn");
    if (btn) btn.addEventListener("click", () => basculerEdition(!edition));
    document.getElementById("adminLogout").addEventListener("click", async () => {
      await sb.auth.signOut();
      location.reload();
    });
  }

  /* ---------- Mode « Modifier les images » ---------- */
  function basculerEdition(on) {
    edition = on;
    document.body.classList.toggle("admin-editing", on);
    const btn = document.getElementById("adminEditBtn");
    if (btn) btn.textContent = on ? "✓ Terminer" : "📷 Modifier les images";
    document.querySelectorAll(".img-edit").forEach((el) => el.remove());
    document.querySelectorAll(".img-crop").forEach((el) => el.remove());
    if (on) document.querySelectorAll("img[data-img]").forEach(ajouterOutils);
  }

  function ajouterOutils(img) {
    const cle = img.dataset.img;
    const box = document.createElement("div");
    box.className = "img-edit";
    box.innerHTML = `
      <span class="img-edit__label">${esc(img.dataset.imgLabel || cle)}</span>
      <button type="button" data-a="changer">📷 Changer l'image</button>
      <button type="button" data-a="recadrer">✥ Recadrer</button>
      ${IMAGES[cle] ? `<button type="button" data-a="origine">↺ Image d'origine</button>` : ""}
      <input type="file" accept="image/*" hidden />`;
    // Empêche le clic d'ouvrir le lien de la carte (ex : carte « Femmes »)
    box.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
    const input = box.querySelector("input");
    box.querySelector('[data-a="changer"]').addEventListener("click", () => input.click());
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("change", () => input.files[0] && remplacer(img, input.files[0], box));
    box.querySelector('[data-a="recadrer"]').addEventListener("click", () => recadrer(img, box));
    const orig = box.querySelector('[data-a="origine"]');
    if (orig) orig.addEventListener("click", () => retablir(img, box));
    img.parentElement.appendChild(box);
  }

  async function remplacer(img, file, box) {
    const cle = img.dataset.img;
    box.classList.add("is-busy");
    try {
      const blob = await compresser(file);
      const chemin = `site/${cle}-${Date.now()}.jpg`;
      const up = await sb.storage.from(DB.bucket).upload(chemin, blob, { contentType: "image/jpeg" });
      if (up.error) throw up.error;
      const ligne = { cle, chemin, updated_at: new Date().toISOString() };
      if (IMAGES[cle] && IMAGES[cle].position) ligne.position = null; // nouvelle photo -> cadrage remis au centre
      const { error } = await sb.from("site_images").upsert(ligne);
      if (error) { await sb.storage.from(DB.bucket).remove([chemin]); throw error; }
      const ancien = IMAGES[cle] && IMAGES[cle].chemin;
      if (ancien && !/^https?:/i.test(ancien)) await sb.storage.from(DB.bucket).remove([ancien]);
      IMAGES[cle] = { cle, chemin, position: null };
      img.style.objectPosition = "";
      try { localStorage.removeItem("fatouro_images_site"); } catch (e) {}
      if (!img.dataset.imgDefaut) img.dataset.imgDefaut = img.getAttribute("src");
      img.src = urlPhoto(chemin);
      toast("Image remplacée ✓ (visible par tous les visiteurs)");
    } catch (e) {
      toast("Échec : " + ((e && e.message) || e), true);
    }
    basculerEdition(true);
  }

  async function retablir(img, box) {
    const cle = img.dataset.img;
    if (!confirm("Remettre l'image d'origine (et son cadrage d'origine) à cet endroit ?")) return;
    box.classList.add("is-busy");
    const { error } = await sb.from("site_images").delete().eq("cle", cle);
    if (error) { toast("Échec : " + error.message, true); return basculerEdition(true); }
    const ancien = IMAGES[cle] && IMAGES[cle].chemin;
    if (ancien && !/^https?:/i.test(ancien)) await sb.storage.from(DB.bucket).remove([ancien]);
    delete IMAGES[cle];
    img.style.objectPosition = "";
    try { localStorage.removeItem("fatouro_images_site"); } catch (e) {}
    if (img.dataset.imgDefaut) img.src = img.dataset.imgDefaut;
    toast("Image d'origine rétablie.");
    basculerEdition(true);
  }

  /* ---------- Recadrer : on fait glisser la photo dans son cadre ---------- */
  function lirePosition(img) {
    const v = (img.style.objectPosition || getComputedStyle(img).objectPosition || "").split(/\s+/);
    const pct = (t) => (t && t.endsWith("%") ? parseFloat(t) : 50);
    return [pct(v[0]), pct(v[1])];
  }

  // Combien la photo dépasse du cadre (en pixels) : c'est la marge dans laquelle on peut la déplacer.
  function debord(img) {
    const r = img.getBoundingClientRect();
    const nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return { ox: 0, oy: 0 };
    const k = Math.max(r.width / nw, r.height / nh);
    return { ox: nw * k - r.width, oy: nh * k - r.height };
  }

  function recadrer(img, box) {
    box.remove();
    const cle = img.dataset.img;
    const avant = img.style.objectPosition;
    let [x, y] = lirePosition(img);
    const { ox, oy } = debord(img);
    const sens = ox > 1 && oy > 1 ? "dans tous les sens" : ox > 1 ? "vers la gauche ou la droite" : oy > 1 ? "vers le haut ou le bas" : "";
    const zone = document.createElement("div");
    zone.className = "img-crop";
    zone.innerHTML = `
      <span class="img-crop__hint">${sens
        ? `✥ Fais glisser la photo ${sens} pour choisir la partie visible`
        : "Cette photo a déjà la forme du cadre : il n'y a rien à recadrer."}</span>
      <div class="img-crop__btns">
        <button type="button" data-a="ok">✓ Enregistrer</button>
        <button type="button" data-a="centre">Centrer</button>
        <button type="button" data-a="annuler">Annuler</button>
      </div>`;
    const appliquer = () => (img.style.objectPosition = `${x.toFixed(1)}% ${y.toFixed(1)}%`);
    const borne = (v) => Math.min(100, Math.max(0, v));
    let depart = null;
    zone.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
    zone.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);
      const d = debord(img);
      depart = { px: e.clientX, py: e.clientY, x, y, ox: d.ox, oy: d.oy };
      zone.classList.add("is-drag");
    });
    zone.addEventListener("pointermove", (e) => {
      if (!depart) return;
      // On « tire » la photo : glisser vers la droite montre davantage la partie gauche.
      if (depart.ox > 1) x = borne(depart.x - ((e.clientX - depart.px) / depart.ox) * 100);
      if (depart.oy > 1) y = borne(depart.y - ((e.clientY - depart.py) / depart.oy) * 100);
      appliquer();
    });
    const fin = () => { depart = null; zone.classList.remove("is-drag"); };
    zone.addEventListener("pointerup", fin);
    zone.addEventListener("pointercancel", fin);

    zone.querySelector('[data-a="centre"]').addEventListener("click", () => { x = 50; y = 50; appliquer(); });
    zone.querySelector('[data-a="annuler"]').addEventListener("click", () => {
      img.style.objectPosition = avant;
      basculerEdition(true);
    });
    zone.querySelector('[data-a="ok"]').addEventListener("click", async () => {
      zone.classList.add("is-busy");
      const position = `${Math.round(x)}% ${Math.round(y)}%`;
      const ligne = IMAGES[cle] || { cle, chemin: null };
      const { error } = await sb.from("site_images").upsert({ cle, chemin: ligne.chemin, position, updated_at: new Date().toISOString() });
      if (error) {
        img.style.objectPosition = avant;
        const manque = /position|null value|chemin/i.test(error.message || "");
        toast(manque
          ? "Recadrage impossible : relance d'abord le fichier supabase/schema.sql dans Supabase (SQL Editor → Run)."
          : "Échec : " + error.message, true);
        return basculerEdition(true);
      }
      IMAGES[cle] = { ...ligne, cle, position };
      try { localStorage.removeItem("fatouro_images_site"); } catch (e) {}
      toast("Cadrage enregistré ✓ (visible par tous les visiteurs)");
      basculerEdition(true);
    });
    img.parentElement.appendChild(zone);
  }

  /* ---------- Articles : ajouter / modifier / supprimer depuis les pages ---------- */
  const PAGE = location.pathname.split("/").pop() || "index.html";

  function outilsArticles() {
    const grid = document.getElementById("productGrid");
    if (grid) {
      const cat = grid.dataset.categorie || "";
      const bar = document.createElement("div");
      bar.className = "admin-add";
      bar.innerHTML = `
        <a class="btn btn--gold" href="admin.html?nouveau=${encodeURIComponent(cat)}&retour=${PAGE}">+ Ajouter un article${cat ? " (" + esc(cat) + ")" : ""}</a>
        <span>Les articles masqués ne s'affichent pas ici : retrouve-les dans <a href="admin.html#articles">Articles</a>.</span>`;
      grid.parentElement.insertBefore(bar, grid);
    }
    // Les cartes sont créées après le chargement des articles : on les équipe au fur et à mesure.
    ["productGrid", "nouveautesGrid"].forEach((id) => {
      const g = document.getElementById(id);
      if (!g) return;
      equiperCartes(g);
      new MutationObserver(() => equiperCartes(g)).observe(g, { childList: true });
    });
  }

  function equiperCartes(grid) {
    if (typeof VUE === "undefined") return;
    grid.querySelectorAll(".product[data-vue]").forEach((card) => {
      if (card.querySelector(".admin-card")) return;
      const p = VUE[+card.dataset.vue];
      if (!p || !p.id) return;
      const box = document.createElement("div");
      box.className = "admin-card";
      box.innerHTML = `
        <a href="admin.html?modifier=${encodeURIComponent(p.id)}&retour=${PAGE}">✏ Modifier</a>
        <button type="button">🗑 Supprimer</button>`;
      box.addEventListener("click", (e) => e.stopPropagation()); // n'ouvre pas la fiche produit
      box.addEventListener("keydown", (e) => e.stopPropagation());
      box.querySelector("button").addEventListener("click", () => supprimerArticle(p, card));
      card.appendChild(box);
    });
  }

  async function supprimerArticle(p, card) {
    if (!confirm(`Supprimer définitivement « ${p.nom} » et ses photos ?`)) return;
    const { data: ligne } = await sb.from("articles").select("photos").eq("id", p.id).maybeSingle();
    const { error } = await sb.from("articles").delete().eq("id", p.id);
    if (error) return toast("Échec : " + error.message, true);
    const chemins = ((ligne && ligne.photos) || []).filter((c) => !/^https?:/i.test(c));
    if (chemins.length) await sb.storage.from(DB.bucket).remove(chemins);
    card.remove();
    toast("Article supprimé.");
  }

  /* ---------- Démarrage : uniquement pour un admin connecté ---------- */
  (async () => {
    try {
      const { data } = await sb.auth.getSession();
      const user = data.session && data.session.user;
      if (!user) return;
      const { data: adm } = await sb.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
      if (!adm) return;
      const email = user.email || "";
      const suffixe = "@" + DB.domaineIdentifiant;
      const nom = email.toLowerCase().endsWith(suffixe) ? email.slice(0, -suffixe.length).toUpperCase() : email;
      await chargerImages();
      afficherBarre(nom);
      outilsArticles();
      if (new URLSearchParams(location.search).has("edit")) basculerEdition(true);
    } catch (e) {
      console.warn("Fatouro : outils admin indisponibles.", e);
    }
  })();
})();
