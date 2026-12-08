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

  /* ---------- Recadrer / zoomer une image du site ---------- */
  async function recadrer(img, box) {
    if (typeof Cadrage === "undefined") return toast("Outil de recadrage non chargé : recharge la page (Ctrl+F5).", true);
    box.remove();
    document.body.classList.add("admin-cropping");
    const cle = img.dataset.img;
    const ligne = IMAGES[cle] || { cle, chemin: null };
    const res = await Cadrage.ouvrir(img, { cadre: lireCadre(ligne.position) });
    document.body.classList.remove("admin-cropping");
    if (!res) return basculerEdition(true);
    const position = estCadreNeutre(res) ? null : `${res.x}% ${res.y}% ${res.z}`;
    const { error } = await sb.from("site_images").upsert({ cle, chemin: ligne.chemin, position, updated_at: new Date().toISOString() });
    if (error) {
      appliquerCadre(img, lireCadre(ligne.position));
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
  }

  /* ---------- Recadrer / zoomer la photo principale d'un article (sur la carte) ---------- */
  async function recadrerArticle(p, card) {
    if (typeof Cadrage === "undefined") return toast("Outil de recadrage non chargé : recharge la page (Ctrl+F5).", true);
    const img = card.querySelector(".product__frame img");
    if (!img) return toast("Cet article n'a pas de photo.", true);
    card.classList.add("is-cropping");
    document.body.classList.add("admin-cropping");
    const res = await Cadrage.ouvrir(img, { cadre: p.cadres && p.cadres[0] });
    card.classList.remove("is-cropping");
    document.body.classList.remove("admin-cropping");
    if (!res) return;
    const { data: ligne, error: e1 } = await sb.from("articles").select("photos").eq("id", p.id).maybeSingle();
    if (e1 || !ligne || !(ligne.photos || []).length) {
      appliquerCadre(img, p.cadres && p.cadres[0]);
      return toast("Échec : " + ((e1 && e1.message) || "article introuvable"), true);
    }
    const photos = [...ligne.photos];
    photos[0] = joindrePhoto(separerPhoto(photos[0]).chemin, res);
    const { error } = await sb.from("articles").update({ photos }).eq("id", p.id);
    if (error) {
      appliquerCadre(img, p.cadres && p.cadres[0]);
      return toast("Échec : " + error.message, true);
    }
    p.cadres = [...(p.cadres || [])];
    p.cadres[0] = estCadreNeutre(res) ? null : res;
    toast("Cadrage enregistré ✓");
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
        ${p.images && p.images.length ? `<button type="button" data-a="cadrer" title="Recadrer / zoomer la photo">✥ Cadrer</button>` : ""}
        <button type="button" data-a="suppr" title="Supprimer l'article">🗑 Supprimer</button>`;
      box.addEventListener("click", (e) => e.stopPropagation()); // n'ouvre pas la fiche produit
      box.addEventListener("keydown", (e) => e.stopPropagation());
      box.querySelector('[data-a="suppr"]').addEventListener("click", () => supprimerArticle(p, card));
      const bc = box.querySelector('[data-a="cadrer"]');
      if (bc) bc.addEventListener("click", () => recadrerArticle(p, card));
      card.appendChild(box);
    });
  }

  async function supprimerArticle(p, card) {
    if (!confirm(`Supprimer définitivement « ${p.nom} » et ses photos ?`)) return;
    const { data: ligne } = await sb.from("articles").select("photos").eq("id", p.id).maybeSingle();
    const { error } = await sb.from("articles").delete().eq("id", p.id);
    if (error) return toast("Échec : " + error.message, true);
    const chemins = ((ligne && ligne.photos) || []).map((c) => separerPhoto(c).chemin).filter((c) => c && !/^https?:/i.test(c));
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
