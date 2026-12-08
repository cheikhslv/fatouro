/* ===================================================================
   FATOURO — espace admin
   Connexion (Supabase Auth) · articles (ajout / modif / suppression)
   · photos (ajout / remplacement / suppression / ordre)
=================================================================== */

const $ = (id) => document.getElementById(id);
let sb = null;
let ARTICLES = [];
let FILTRE = { cat: "", q: "" };

// État du formulaire en cours
// photos : [{ path }] = photo déjà en ligne, [{ file, preview }] = nouvelle photo à envoyer
let EDIT = { id: null, photos: [], aSupprimer: [], remplaceIndex: -1 };
// Page du site d'où l'on vient (ex : femmes.html) : on y retourne après l'enregistrement.
let RETOUR = null;

/* ---------------- Utilitaires ---------------- */
const esc = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Nom d'utilisateur (ex : FATOURO) <-> email interne exigé par Supabase.
// Un vrai email (avec @) est aussi accepté tel quel.
function versEmail(identifiant) {
  const s = String(identifiant || "").trim().toLowerCase();
  if (s.includes("@")) return s;
  return s.replace(/[^a-z0-9._-]/g, "") + "@" + DB.domaineIdentifiant;
}
function versIdentifiant(email) {
  const s = String(email || "");
  const suffixe = "@" + DB.domaineIdentifiant;
  return s.toLowerCase().endsWith(suffixe) ? s.slice(0, -suffixe.length).toUpperCase() : s;
}

const fcfa = (n) => (n == null ? "Sur commande" : Number(n).toLocaleString("fr-FR").replace(/ | /g, " ") + " FCFA");

function afficher(vue) {
  ["vueLogin", "vueInscription", "vueInfo", "vueApp"].forEach((v) => ($(v).hidden = v !== vue));
}

let toastTimer;
function toast(texte, erreur = false) {
  const t = $("toast");
  t.textContent = texte;
  t.className = "toast" + (erreur ? " err" : "");
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), erreur ? 6000 : 3000);
}

function messageErreur(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e);
  if (/Invalid login credentials/i.test(m)) return "Email / nom d'utilisateur ou mot de passe incorrect.";
  if (/row-level security|permission denied|not authorized/i.test(m)) return "Action refusée : ce compte n'a pas les droits admin.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Pas de connexion internet.";
  if (/already registered|already exists/i.test(m)) return "Ce nom d'utilisateur existe déjà : connecte-toi.";
  if (/Email not confirmed/i.test(m)) return "Compte pas encore confirmé. Dans Supabase, désactive « Confirm email » (voir GUIDE-ADMIN.md), puis recrée le compte.";
  if (/Signups not allowed|signup.*disabled/i.test(m)) return "La création de comptes est désactivée dans Supabase.";
  if (/email.*invalid|invalid.*email/i.test(m)) return "Nom d'utilisateur refusé par Supabase. Utilise seulement des lettres et chiffres.";
  if (/rate limit/i.test(m)) return "Trop d'essais. Réessaie dans quelques minutes.";
  if (/Password should be/i.test(m)) return "Mot de passe trop faible (8 caractères minimum).";
  return m;
}

// Réduit la photo (max 1600 px, JPEG) avant l'envoi : plus rapide et moins de stockage.
async function compresser(file, max = 1600, qualite = 0.85) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const ratio = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * ratio), h = Math.round(bmp.height * ratio);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    canvas.getContext("2d").drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", qualite));
    return blob || file;
  } catch {
    return file; // format non lu par le navigateur : envoyé tel quel
  }
}

/* ---------------- Connexion ---------------- */
async function demarrer() {
  if (!DB.url || !DB.anonKey) {
    $("infoMsg").innerHTML = "La base de données n'est pas encore branchée.<br>Remplis <strong>js/db-config.js</strong> (voir GUIDE-ADMIN.md).";
    return afficher("vueInfo");
  }
  if (!window.supabase) {
    $("infoMsg").textContent = "Impossible de charger Supabase. Vérifie ta connexion internet puis recharge la page.";
    return afficher("vueInfo");
  }
  sb = getSupabase();

  const { data } = await sb.auth.getSession();
  if (data.session) await ouvrirSession(data.session);
  else afficher("vueLogin");

  sb.auth.onAuthStateChange((evt) => {
    if (evt === "SIGNED_OUT") afficher("vueLogin");
  });
  if (location.hash.includes("access_token")) history.replaceState(null, "", location.pathname);
}

async function ouvrirSession(session) {
  let { data, error } = await sb.from("admins").select("user_id").eq("user_id", session.user.id).maybeSingle();
  if (!error && !data) {
    // Aucun admin encore ? Le premier compte connecté devient admin.
    const r = await sb.rpc("devenir_premier_admin");
    if (r.data === true) { data = { user_id: session.user.id }; toast("Bienvenue ! Ce compte est maintenant l'admin principal."); }
  }
  if (error || !data) {
    $("infoMsg").innerHTML = `Le compte <strong>${esc(versIdentifiant(session.user.email))}</strong> est créé, mais n'a pas encore les droits admin.<br><br>Demande à un admin de t'ajouter (bouton « Admins » de l'espace admin).`;
    $("infoLogout").hidden = false;
    return afficher("vueInfo");
  }
  $("userEmail").textContent = versIdentifiant(session.user.email);
  afficher("vueApp");
  ouvrirOngletDepuisAdresse();
  await chargerArticles();
  ouvrirDepuisSite();
  chargerCommandes();
}

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  $("loginBtn").disabled = true;
  $("loginMsg").textContent = "";
  const { data, error } = await sb.auth.signInWithPassword({ email: versEmail(f.email.value), password: f.password.value });
  $("loginBtn").disabled = false;
  if (error) { $("loginMsg").textContent = messageErreur(error); return; }
  f.password.value = "";
  await ouvrirSession(data.session);
});

async function deconnexion() { await sb.auth.signOut(); afficher("vueLogin"); }
$("logoutBtn").addEventListener("click", deconnexion);
$("infoLogout").addEventListener("click", async () => { $("infoLogout").hidden = true; await deconnexion(); });

/* ---------------- Création de compte ---------------- */
async function ouvrirInscription() {
  $("signupMsg").textContent = "";
  $("signupMsg").className = "msg";
  const { data: existe } = await sb.rpc("admin_existe");
  if (existe === false) {
    $("signupTitre").textContent = "Créer le compte admin";
    $("signupInfo").textContent = "Aucun admin n'existe encore : ce compte deviendra l'admin principal de la boutique.";
  } else {
    $("signupTitre").textContent = "Créer un compte";
    $("signupInfo").textContent = "Une fois le compte créé, un admin devra te donner l'accès.";
  }
  afficher("vueInscription");
}
$("versInscription").addEventListener("click", ouvrirInscription);
$("versConnexion").addEventListener("click", () => afficher("vueLogin"));

$("signupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = $("signupMsg");
  msg.className = "msg";
  if (f.password.value !== f.password2.value) { msg.textContent = "Les deux mots de passe sont différents."; return; }
  $("signupBtn").disabled = true;
  msg.textContent = "";
  const { data, error } = await sb.auth.signUp({
    email: versEmail(f.email.value),
    password: f.password.value,
    options: { emailRedirectTo: location.href.split("#")[0] },
  });
  $("signupBtn").disabled = false;
  if (error) { msg.textContent = messageErreur(error); return; }
  if (data.session) {
    f.reset();
    await ouvrirSession(data.session);
  } else {
    msg.className = "msg ok";
    msg.innerHTML = "Compte créé, mais Supabase demande une confirmation par email.<br>Désactive « Confirm email » dans Supabase (voir GUIDE-ADMIN.md), supprime ce compte dans Authentication → Users, puis recrée-le ici.";
  }
});

/* ---------------- Gestion des admins ---------------- */
async function chargerAdmins() {
  const { data: me } = await sb.auth.getUser();
  const { data, error } = await sb.from("admins").select("user_id, email").order("email");
  if (error) { $("adminsListe").innerHTML = `<p class="msg">${esc(messageErreur(error))}</p>`; return; }
  $("adminsListe").innerHTML = data.map((a) => `
    <div class="admins__item">
      <span>${esc(versIdentifiant(a.email))}${me.user && a.user_id === me.user.id ? " <small>(toi)</small>" : ""}</span>
      ${me.user && a.user_id === me.user.id ? "" : `<button class="btn btn--danger btn--sm" data-retirer="${a.user_id}" data-email="${esc(versIdentifiant(a.email))}">Retirer</button>`}
    </div>`).join("");
}
$("adminsBtn").addEventListener("click", async () => {
  $("adminsMsg").textContent = "";
  $("adminsListe").innerHTML = `<p class="hint">Chargement…</p>`;
  $("adminsDialog").showModal();
  await chargerAdmins();
});
$("fermerAdmins").addEventListener("click", () => $("adminsDialog").close());
$("adminsListe").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-retirer]");
  if (!b || !confirm(`Retirer les droits admin de ${b.dataset.email} ?`)) return;
  const { error } = await sb.rpc("retirer_admin", { p_user: b.dataset.retirer });
  if (error) $("adminsMsg").textContent = messageErreur(error);
  await chargerAdmins();
});
$("ajoutAdminForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = $("adminsMsg");
  msg.className = "msg";
  const { data, error } = await sb.rpc("ajouter_admin", { p_email: versEmail(f.email.value) });
  if (error) { msg.textContent = messageErreur(error); return; }
  msg.className = "msg ok";
  msg.textContent = `${versIdentifiant(data)} est maintenant admin.`;
  f.reset();
  await chargerAdmins();
});

/* ---------------- Onglets Articles / Commandes ---------------- */
document.querySelectorAll(".section-tab").forEach((t) =>
  t.addEventListener("click", () => {
    document.querySelectorAll(".section-tab").forEach((x) => x.classList.toggle("is-active", x === t));
    $("sectionArticles").hidden = t.dataset.section !== "articles";
    $("sectionCommandes").hidden = t.dataset.section !== "commandes";
    if (t.dataset.section === "commandes") chargerCommandes();
  })
);

// admin.html#commandes / #articles / #admins (liens de la barre admin du site)
function ouvrirOngletDepuisAdresse() {
  const h = location.hash.replace("#", "");
  if (h === "commandes" || h === "articles") {
    const t = document.querySelector(`.section-tab[data-section="${h}"]`);
    if (t) t.click();
  }
  if (h === "admins") $("adminsBtn").click();
}
window.addEventListener("hashchange", ouvrirOngletDepuisAdresse);

/* ---------------- Commandes ---------------- */
let COMMANDES = [];
let FILTRE_STATUT = "";
const STATUTS = ["en attente", "payée", "livrée", "annulée"];

async function chargerCommandes() {
  const { data, error } = await sb.from("commandes").select("*").order("created_at", { ascending: false }).limit(500);
  if (error) { $("listeCommandes").innerHTML = `<p class="empty">${esc(messageErreur(error))}</p>`; return; }
  COMMANDES = data || [];
  const attente = COMMANDES.filter((c) => c.statut === "en attente").length;
  $("pillCommandes").hidden = !attente;
  $("pillCommandes").textContent = attente;
  rendreCommandes();
}

function rendreCommandes() {
  const liste = COMMANDES.filter((c) => !FILTRE_STATUT || c.statut === FILTRE_STATUT);
  $("compteurCommandes").textContent = `(${COMMANDES.length})`;
  if (!liste.length) {
    $("listeCommandes").innerHTML = `<p class="empty">${COMMANDES.length ? "Aucune commande dans cette catégorie." : "Aucune commande pour le moment."}</p>`;
    return;
  }
  $("listeCommandes").innerHTML = liste.map((c) => {
    const date = new Date(c.created_at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const thumb = c.photo
      ? `<img class="item__thumb" src="${esc(c.photo)}" alt="" loading="lazy" />`
      : `<div class="item__thumb item__ph">F</div>`;
    const tel = (c.client_tel || "").replace(/[^\d+]/g, "");
    const wa = tel ? `https://wa.me/${tel.replace(/^\+/, "").replace(/^(?=7)/, "221")}` : "";
    return `
      <div class="item order${c.statut === "en attente" ? " order--attente" : ""}">
        ${thumb}
        <div>
          <p class="item__name">${esc(c.article)}${c.couleur ? ` · ${esc(c.couleur)}` : ""}</p>
          <div class="item__meta">
            <span>${date}</span>
            <span>${c.prix ? fcfa(c.prix) : "Prix non indiqué"}</span>
            ${c.paiement ? `<span>${esc(c.paiement)}</span>` : ""}
            <span>${c.client_id ? "👤 Client avec compte" : "Sans compte"}</span>
          </div>
          <p class="order__client">${esc(c.client_nom || "Client sans compte (voir WhatsApp)")}
            ${c.client_tel ? ` · ${wa ? `<a href="${wa}" target="_blank" rel="noopener">${esc(c.client_tel)}</a>` : esc(c.client_tel)}` : ""}
            ${c.client_email ? ` · <a href="mailto:${esc(c.client_email)}">${esc(c.client_email)}</a>` : ""}</p>
        </div>
        <div class="item__actions">
          <select data-statut-id="${c.id}">
            ${STATUTS.map((s) => `<option value="${s}"${s === c.statut ? " selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}
          </select>
        </div>
      </div>`;
  }).join("");
}

$("filtreStatut").addEventListener("click", (e) => {
  const b = e.target.closest(".tab");
  if (!b) return;
  FILTRE_STATUT = b.dataset.statut;
  document.querySelectorAll("#filtreStatut .tab").forEach((t) => t.classList.toggle("is-active", t === b));
  rendreCommandes();
});
$("rafraichirCommandes").addEventListener("click", chargerCommandes);
$("listeCommandes").addEventListener("change", async (e) => {
  const sel = e.target.closest("select[data-statut-id]");
  if (!sel) return;
  sel.disabled = true;
  const { error } = await sb.from("commandes").update({ statut: sel.value }).eq("id", sel.dataset.statutId);
  if (error) toast(messageErreur(error), true);
  else toast("Statut mis à jour.");
  await chargerCommandes();
});

/* ---------------- Liste des articles ---------------- */
async function chargerArticles() {
  const { data, error } = await sb.from("articles").select("*").order("created_at", { ascending: false });
  if (error) { $("liste").innerHTML = `<p class="empty">${esc(messageErreur(error))}</p>`; return; }
  ARTICLES = data || [];
  rendreListe();
}

function rendreListe() {
  const q = FILTRE.q.toLowerCase();
  const liste = ARTICLES.filter(
    (a) => (!FILTRE.cat || a.categorie === FILTRE.cat) && (!q || (a.nom + " " + (a.nom_en || "")).toLowerCase().includes(q))
  );
  $("compteur").textContent = `(${ARTICLES.length})`;
  if (!liste.length) {
    $("liste").innerHTML = `<p class="empty">${ARTICLES.length ? "Aucun article ne correspond." : "Aucun article pour le moment. Clique sur « + Nouvel article »."}</p>`;
    return;
  }
  $("liste").innerHTML = liste.map((a) => {
    const photo = a.photos && a.photos[0];
    const thumb = photo
      ? `<img class="item__thumb" src="${esc(urlPhoto(photo))}" alt="" loading="lazy" />`
      : `<div class="item__thumb item__ph">F</div>`;
    const stock = a.stock == null ? "" : a.stock === 0 ? `<span class="badge badge--off">Épuisé</span>` : `<span>${a.stock} en stock</span>`;
    return `
      <div class="item${a.en_vente ? "" : " is-hidden"}">
        ${thumb}
        <div>
          <p class="item__name">${esc(a.nom)}</p>
          <div class="item__meta">
            <span>${esc(a.categorie)}</span>
            <span>${fcfa(a.prix)}</span>
            ${stock}
            <span>📷 ${(a.photos || []).length}</span>
            ${a.nouveaute ? `<span class="badge">Nouveauté</span>` : ""}
            ${a.en_vente ? "" : `<span class="badge badge--off">Caché</span>`}
          </div>
        </div>
        <div class="item__actions">
          <button class="btn btn--ghost btn--sm" data-act="vente" data-id="${a.id}">${a.en_vente ? "Masquer" : "Afficher"}</button>
          <button class="btn btn--ghost btn--sm" data-act="modif" data-id="${a.id}">Modifier</button>
          <button class="btn btn--danger btn--sm" data-act="suppr" data-id="${a.id}">Supprimer</button>
        </div>
      </div>`;
  }).join("");
}

$("filtreCat").addEventListener("click", (e) => {
  const b = e.target.closest(".tab");
  if (!b) return;
  FILTRE.cat = b.dataset.cat;
  document.querySelectorAll("#filtreCat .tab").forEach((t) => t.classList.toggle("is-active", t === b));
  rendreListe();
});
$("recherche").addEventListener("input", (e) => { FILTRE.q = e.target.value.trim(); rendreListe(); });

$("liste").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  const a = ARTICLES.find((x) => x.id === b.dataset.id);
  if (!a) return;
  if (b.dataset.act === "modif") ouvrirEditeur(a);
  if (b.dataset.act === "suppr") supprimerArticle(a);
  if (b.dataset.act === "vente") {
    b.disabled = true;
    const { error } = await sb.from("articles").update({ en_vente: !a.en_vente }).eq("id", a.id);
    if (error) toast(messageErreur(error), true);
    else toast(a.en_vente ? "Article masqué du site." : "Article visible sur le site.");
    await chargerArticles();
  }
});

async function supprimerArticle(a) {
  if (!confirm(`Supprimer définitivement « ${a.nom} » et ses ${(a.photos || []).length} photo(s) ?`)) return;
  const { error } = await sb.from("articles").delete().eq("id", a.id);
  if (error) return toast(messageErreur(error), true);
  const chemins = (a.photos || []).map((p) => separerPhoto(p).chemin).filter((p) => p && !/^https?:/i.test(p));
  if (chemins.length) await sb.storage.from(DB.bucket).remove(chemins);
  toast("Article supprimé.");
  await chargerArticles();
}

/* ---------------- Ouverture depuis une page du site ----------------
   admin.html?nouveau=Femmes&retour=femmes.html
   admin.html?modifier=<id>&retour=femmes.html                        */
function ouvrirDepuisSite() {
  const q = new URLSearchParams(location.search);
  if (!q.has("nouveau") && !q.has("modifier")) return;
  const r = q.get("retour") || "";
  RETOUR = /^[a-z]+\.html$/.test(r) ? r : null;
  history.replaceState(null, "", location.pathname);
  if (q.has("modifier")) {
    const a = ARTICLES.find((x) => x.id === q.get("modifier"));
    if (a) ouvrirEditeur(a);
    else toast("Article introuvable (il a peut-être été supprimé).", true);
  } else {
    ouvrirEditeur(null);
    const cat = q.get("nouveau");
    if (["Femmes", "Hommes", "Enfants"].includes(cat)) $("articleForm").categorie.value = cat;
  }
}
// Fermeture du formulaire (enregistré, annulé ou Échap) -> retour sur la page du site
$("editeur").addEventListener("close", () => {
  if (RETOUR) location.href = RETOUR;
});

/* ---------------- Formulaire (ajout / modification) ---------------- */
$("nouveauBtn").addEventListener("click", () => ouvrirEditeur(null));
$("fermerEditeur").addEventListener("click", fermerEditeur);
$("annulerBtn").addEventListener("click", fermerEditeur);

function ouvrirEditeur(a) {
  const f = $("articleForm");
  f.reset();
  EDIT = { id: a ? a.id : null, photos: (a ? a.photos || [] : []).map((v) => { const x = separerPhoto(v); return { path: x.chemin, cadre: x.cadre }; }), aSupprimer: [], remplaceIndex: -1 };
  $("editeurTitre").textContent = a ? "Modifier l'article" : "Nouvel article";
  $("editeurMsg").textContent = "";
  $("editeurMsg").className = "msg";
  f.nom.value = a ? a.nom : "";
  f.nom_en.value = a ? a.nom_en || "" : "";
  f.categorie.value = a ? a.categorie : FILTRE.cat || "Femmes";
  f.prix.value = a && a.prix != null ? a.prix : "";
  f.stock.value = a && a.stock != null ? a.stock : "";
  f.couleurs.value = a ? (a.couleurs || []).join(", ") : "";
  f.en_vente.checked = a ? a.en_vente : true;
  f.nouveaute.checked = a ? a.nouveaute : false;
  rendrePhotos();
  $("editeur").showModal();
}

function fermerEditeur() {
  EDIT.photos.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
  $("editeur").close();
}

function rendrePhotos() {
  const g = $("photosGrid");
  const n = EDIT.photos.length;
  if (!n) { g.innerHTML = `<div class="photos__empty">Aucune photo. Le site affichera un « F » élégant.</div>`; return; }
  g.innerHTML = EDIT.photos.map((p, i) => `
    <div class="photo">
      <img src="${esc(p.preview || urlPhoto(p.path))}" alt=""${styleCadre(p.cadre)} />
      ${i === 0 ? `<span class="photo__main">Principale</span>` : ""}
      ${p.file ? `<span class="photo__new">Nouvelle</span>` : ""}
      ${estCadreNeutre(p.cadre) ? "" : `<span class="photo__crop">✥ Recadrée</span>`}
      <div class="photo__tools">
        <button type="button" data-ph="gauche" data-i="${i}" title="Déplacer avant" ${i === 0 ? "disabled" : ""}>←</button>
        <button type="button" data-ph="cadrer" data-i="${i}" title="Recadrer / zoomer cette photo">✥</button>
        <button type="button" data-ph="remplacer" data-i="${i}" title="Remplacer cette photo">⟳</button>
        <button type="button" class="del" data-ph="suppr" data-i="${i}" title="Supprimer cette photo">🗑</button>
        <button type="button" data-ph="droite" data-i="${i}" title="Déplacer après" ${i === n - 1 ? "disabled" : ""}>→</button>
      </div>
    </div>`).join("");
}

function retirerPhoto(i) {
  const [p] = EDIT.photos.splice(i, 1);
  if (p.path) EDIT.aSupprimer.push(p.path);
  if (p.preview) URL.revokeObjectURL(p.preview);
}

$("photosGrid").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-ph]");
  if (!b) return;
  const i = +b.dataset.i;
  const ph = EDIT.photos;
  if (b.dataset.ph === "gauche" && i > 0) [ph[i - 1], ph[i]] = [ph[i], ph[i - 1]];
  if (b.dataset.ph === "droite" && i < ph.length - 1) [ph[i + 1], ph[i]] = [ph[i], ph[i + 1]];
  if (b.dataset.ph === "suppr") retirerPhoto(i);
  if (b.dataset.ph === "remplacer") { EDIT.remplaceIndex = i; $("remplacePhoto").click(); return; }
  if (b.dataset.ph === "cadrer") { cadrerPhoto(i); return; }
  rendrePhotos();
});

const nouvellePhoto = (file) => ({ file, preview: URL.createObjectURL(file), cadre: null });

// Recadrer / zoomer une photo : aperçu au format des cartes du site (4:5)
async function cadrerPhoto(i) {
  const p = EDIT.photos[i];
  if (!p || typeof Cadrage === "undefined") return;
  const dlg = document.createElement("dialog");
  dlg.className = "cadrage";
  dlg.innerHTML = `
    <h3 class="cadrage__titre">Recadrer la photo ${i + 1}${i === 0 ? " (principale)" : ""}</h3>
    <p class="cadrage__aide">Aperçu tel qu'il s'affichera sur la carte de l'article.</p>
    <div class="cadrage__cadre"><img alt="" /></div>
    <div class="cadrage__barre"></div>`;
  document.body.appendChild(dlg);
  const img = dlg.querySelector("img");
  img.src = p.preview || urlPhoto(p.path);
  dlg.addEventListener("cancel", (e) => e.preventDefault()); // Échap est géré par l'outil
  dlg.showModal();
  const res = await Cadrage.ouvrir(img, { cadre: p.cadre, barre: dlg.querySelector(".cadrage__barre") });
  dlg.close();
  dlg.remove();
  if (res) { p.cadre = estCadreNeutre(res) ? null : res; rendrePhotos(); }
}

$("ajoutPhotos").addEventListener("change", (e) => {
  [...e.target.files].filter((f) => f.type.startsWith("image/")).forEach((f) => EDIT.photos.push(nouvellePhoto(f)));
  e.target.value = "";
  rendrePhotos();
});

$("remplacePhoto").addEventListener("change", (e) => {
  const f = e.target.files[0];
  const i = EDIT.remplaceIndex;
  e.target.value = "";
  if (!f || i < 0 || !EDIT.photos[i]) return;
  const ancien = EDIT.photos[i];
  if (ancien.path) EDIT.aSupprimer.push(ancien.path);
  if (ancien.preview) URL.revokeObjectURL(ancien.preview);
  EDIT.photos[i] = nouvellePhoto(f);
  rendrePhotos();
});

$("articleForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const btn = $("enregistrerBtn");
  const msg = $("editeurMsg");
  msg.className = "msg";
  const entier = (v) => (v.trim() === "" ? null : Math.max(0, parseInt(v, 10)));

  const ligne = {
    nom: f.nom.value.trim(),
    nom_en: f.nom_en.value.trim() || null,
    categorie: f.categorie.value,
    prix: entier(f.prix.value),
    stock: entier(f.stock.value),
    couleurs: f.couleurs.value.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean),
    en_vente: f.en_vente.checked,
    nouveaute: f.nouveaute.checked,
  };
  if (!ligne.nom) { msg.textContent = "Le nom est obligatoire."; return; }

  btn.disabled = true;
  const id = EDIT.id || crypto.randomUUID();
  const envoyes = [];
  try {
    // 1. Envoi des nouvelles photos
    const chemins = [];
    const nbNouvelles = EDIT.photos.filter((p) => p.file).length;
    let k = 0;
    for (const p of EDIT.photos) {
      if (p.path) { chemins.push(joindrePhoto(p.path, p.cadre)); continue; }
      k++;
      msg.className = "msg ok";
      msg.textContent = `Envoi de la photo ${k}/${nbNouvelles}…`;
      const blob = await compresser(p.file);
      const ext = blob.type === "image/jpeg" ? "jpg" : (p.file.name.split(".").pop() || "jpg").toLowerCase();
      const chemin = `${id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await sb.storage.from(DB.bucket).upload(chemin, blob, { contentType: blob.type || p.file.type, upsert: false });
      if (error) throw error;
      envoyes.push(chemin);
      chemins.push(joindrePhoto(chemin, p.cadre));
    }
    ligne.photos = chemins;

    // 2. Enregistrement de l'article
    msg.textContent = "Enregistrement…";
    const { error } = EDIT.id
      ? await sb.from("articles").update(ligne).eq("id", id)
      : await sb.from("articles").insert({ id, ...ligne });
    if (error) throw error;

    // 3. Suppression des photos retirées / remplacées
    const anciennes = EDIT.aSupprimer.filter((p) => !/^https?:/i.test(p));
    if (anciennes.length) await sb.storage.from(DB.bucket).remove(anciennes);

    fermerEditeur();
    toast(EDIT.id ? "Article modifié." : "Article ajouté.");
    await chargerArticles();
  } catch (err) {
    if (envoyes.length) await sb.storage.from(DB.bucket).remove(envoyes); // on annule les envois
    msg.className = "msg";
    msg.textContent = messageErreur(err);
  } finally {
    btn.disabled = false;
  }
});

demarrer();
