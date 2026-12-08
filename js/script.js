/* ===================================================================
   FATOURO — script
=================================================================== */

/* -------------------------------------------------------------------
 * 1. CONFIGURATION — à personnaliser
 * ----------------------------------------------------------------- */
const CONFIG = {
  // Numéro WhatsApp au format international SANS "+" ni espaces (ex. Sénégal : 221771234567)
  whatsapp: "221784490303",
  // Identifiant Instagram (sans @)
  instagram: "fatouro_the_brand",
  // Identifiant TikTok (sans @)
  tiktok: "fatourobrand",
  // --- PAIEMENT (Wave / Orange Money) ---
  // Remplis ces valeurs quand tu les auras : les boutons s'activeront tout seuls.
  paiement: {
    wave: {
      // Lien de paiement Wave Business, ex : "https://pay.wave.com/m/XXXXXXXX/c/sn/"
      lien: "https://pay.wave.com/m/M_sn_UpZC8ZoA-Sq8/c/sn/",
    },
    orange: {
      // Code marchand Orange Money, ex : "391XXXX"  +  le numéro qui reçoit
      code: "",
      numero: "",
    },
  },
};

let ARTICLES = []; // rempli depuis la base de données
let CLIENT = null;  // { user, profil } si un client est connecté (facultatif)

const echapper = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Récupère le client connecté (s'il y en a un) et met à jour le bouton « Compte ».
async function chargerClient() {
  const sb = typeof getSupabase === "function" ? getSupabase() : null;
  if (!sb) return null;
  try {
    const { data } = await sb.auth.getSession();
    const user = data.session && data.session.user;
    if (!user) return null;
    const { data: profil } = await sb.from("clients").select("*").eq("id", user.id).maybeSingle();
    return { user, profil: profil || null };
  } catch (e) {
    return null;
  }
}

function majBoutonCompte() {
  const label = document.getElementById("accountLabel");
  if (!label) return;
  if (CLIENT) {
    const prenom = (CLIENT.profil && CLIENT.profil.prenom) || "";
    label.removeAttribute("data-fr");
    label.removeAttribute("data-en");
    label.textContent = prenom || (LANG === "en" ? "My account" : "Mon compte");
  }
}
let LANG = "fr";

/* -------------------------------------------------------------------
 * 3. Utilitaires
 * ----------------------------------------------------------------- */
const norm = (s) =>
  (s || "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function lienWhatsApp(message) {
  const texte = encodeURIComponent(message || "Bonjour Fatouro, je souhaite passer une commande.");
  return `https://wa.me/${CONFIG.whatsapp}?text=${texte}`;
}

function categorieNormale(cat) {
  const c = norm(cat);
  if (c.startsWith("femme")) return "Femmes";
  if (c.startsWith("homme")) return "Hommes";
  if (c.startsWith("enfant")) return "Enfants";
  return cat || "";
}

function estEpuise(p) {
  const s = (p.stock == null ? "" : p.stock).toString().trim();
  if (s === "") return false;
  const n = parseInt(s, 10);
  return !isNaN(n) && n <= 0;
}

// Prix : un nombre "25000" -> "25 000 FCFA" ; un texte est gardé tel quel ; vide -> null
function formatPrix(v) {
  const s = (v || "").toString().trim();
  if (!s) return null;
  const digits = s.replace(/[\s.]/g, "");
  if (/^\d+$/.test(digits)) {
    return Number(digits).toLocaleString("fr-FR").replace(/ /g, " ") + " FCFA";
  }
  return s;
}

/* -------------------------------------------------------------------
 * 4. Liens WhatsApp / Instagram
 * ----------------------------------------------------------------- */
function appliquerLiens() {
  const wa = lienWhatsApp();
  const insta = `https://instagram.com/${CONFIG.instagram}`;
  const tiktok = `https://www.tiktok.com/@${CONFIG.tiktok}`;
  ["whatsappLink", "fabWhatsapp", "ctaWhatsapp", "footerWhatsapp"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.href = wa;
  });
  ["instagramLink", "footerInstagram"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.href = insta;
  });
  ["tiktokLink", "footerTiktok"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.href = tiktok;
  });
}

/* -------------------------------------------------------------------
 * 5. Lecture des articles depuis la base de données (Supabase)
 * ----------------------------------------------------------------- */
// Convertit une ligne de la base au format utilisé par les cartes produit.
function depuisBase(r) {
  return {
    id: r.id,
    nom: r.nom || "",
    en: r.nom_en || "",
    categorie: categorieNormale(r.categorie),
    prix: r.prix == null ? "" : String(r.prix),
    stock: r.stock == null ? "" : String(r.stock),
    images: (r.photos || []).map(urlPhoto).filter(Boolean),
    couleurs: (r.couleurs || []).join(", "),
    nouveaute: !!r.nouveaute,
  };
}

// Images du site personnalisées par l'admin (bannières, cartes…) : remplace les images par défaut.
async function appliquerImagesSite() {
  if (typeof DB === "undefined" || !DB.url || !DB.anonKey) return;
  if (!document.querySelector("[data-img]")) return;
  try {
    const res = await fetch(`${DB.url}/rest/v1/site_images?select=cle,chemin`, { headers: { apikey: DB.anonKey }, cache: "no-store" });
    if (!res.ok) return;
    (await res.json()).forEach((r) =>
      document.querySelectorAll(`[data-img="${r.cle}"]`).forEach((img) => {
        if (!img.dataset.imgDefaut) img.dataset.imgDefaut = img.getAttribute("src");
        img.src = urlPhoto(r.chemin);
      })
    );
  } catch (e) {
    console.warn("Fatouro : images du site non chargées.", e);
  }
}

async function chargerArticles() {
  if (typeof DB === "undefined" || !DB.url || !DB.anonKey) {
    console.warn("Fatouro : base de données non configurée (js/db-config.js).");
    return [];
  }
  try {
    const url = `${DB.url}/rest/v1/articles?select=*&en_vente=eq.true&order=created_at.desc`;
    const res = await fetch(url, {
      headers: { apikey: DB.anonKey },
      cache: "no-store",
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return (await res.json()).map(depuisBase);
  } catch (e) {
    console.warn("Fatouro : impossible de charger les articles.", e);
    return [];
  }
}

/* -------------------------------------------------------------------
 * 6. Rendu d'une carte produit
 * ----------------------------------------------------------------- */
// Liste des produits affichés (pour la fiche détaillée)
let VUE = [];

// Liens des photos de l'article (la 1re = photo principale)
function imagesDe(p) {
  return Array.isArray(p.images) ? p.images : [];
}

// Liste des couleurs disponibles (champ « Couleurs » de l'article),
// séparées par virgule / point-virgule / barre verticale / retour ligne.
function couleursDe(p) {
  return (p.couleurs || "")
    .split(/[,;|\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Correspondance « nom de couleur » -> code hexadécimal pour la pastille.
// Le nom reste toujours affiché en toutes lettres ; ceci ne sert qu'au point coloré.
const COULEURS_HEX = {
  rouge: "#c0392b", bordeaux: "#6d1f2c", rose: "#e78ba8", fuchsia: "#c2185b", corail: "#ff6f5e",
  orange: "#e67e22", jaune: "#f1c40f", moutarde: "#c9962f", or: "#d4af37", dore: "#d4af37",
  vert: "#2e8b57", kaki: "#6b7b3a", olive: "#808000", turquoise: "#1abc9c", emeraude: "#0f8a5f",
  bleu: "#2c5fa8", marine: "#1f2d50", ciel: "#7fb6e6", indigo: "#3f51b5",
  violet: "#8e44ad", parme: "#b497bd", mauve: "#b784a7",
  marron: "#7b4a2b", brun: "#5e3a1e", chocolat: "#4e342e", taupe: "#8b7e6a", camel: "#c19a6b",
  beige: "#d8c3a5", creme: "#efe6d3", ivoire: "#f4efe6", sable: "#dcc9a0", nude: "#e3c4a8",
  blanc: "#f3f0e9", gris: "#9a958c", argent: "#c4c4c4", noir: "#1c1a17", multicolore: "",
};
function hexCouleur(nom) {
  const clean = norm(nom);
  const k = clean.replace(/[^a-z]/g, "");
  if (k in COULEURS_HEX) return COULEURS_HEX[k] || null;
  // Sinon, on tente chaque mot (ex. « bleu ciel » -> « bleu » ou « ciel »).
  for (const m of clean.split(/\s+/)) {
    const w = m.replace(/[^a-z]/g, "");
    if (COULEURS_HEX[w]) return COULEURS_HEX[w];
  }
  return null;
}

// Liste des couleurs contenues dans un libellé.
// « bleu et jaune » -> 2 couleurs (cercle bi-couleur) ; « bleu ciel » -> 1 seule couleur.
function hexsCouleur(nom) {
  const clean = norm(nom);
  const whole = clean.replace(/[^a-z]/g, "");
  if (whole in COULEURS_HEX) return COULEURS_HEX[whole] ? [COULEURS_HEX[whole]] : [];
  // On ne découpe que s'il y a un séparateur explicite ( et  /  &  +  , ).
  if (/\bet\b|[/&+,]/.test(clean)) {
    const out = [];
    for (const m of clean.split(/\bet\b|[\s/&+,-]+/)) {
      const w = m.replace(/[^a-z]/g, "");
      if (w && COULEURS_HEX[w]) out.push(COULEURS_HEX[w]);
    }
    if (out.length) return out;
  }
  const h = hexCouleur(nom);
  return h ? [h] : [];
}

// Fond CSS d'une pastille : couleur unie, ou dégradé à tranches nettes si plusieurs couleurs.
function fondCouleur(nom) {
  const hs = hexsCouleur(nom);
  if (!hs.length) return null;
  if (hs.length === 1) return hs[0];
  const n = hs.length;
  const stops = hs
    .map((h, i) => `${h} ${((i * 100) / n).toFixed(2)}% ${(((i + 1) * 100) / n).toFixed(2)}%`)
    .join(", ");
  return `linear-gradient(135deg, ${stops})`;
}

function carteProduit(p, i) {
  const nom = p.nom;
  const nomEn = p.en || nom;
  const cat = p.categorie || "";
  const epuise = estEpuise(p);
  const prix = formatPrix(p.prix);
  const stockNum = parseInt((p.stock == null ? "" : p.stock).toString().trim(), 10);
  const images = imagesDe(p);
  const couleurs = couleursDe(p);
  const prixNum = (p.prix || "").toString().replace(/[^\d]/g, "");

  // Enregistre le produit pour la fiche détaillée
  const idx = VUE.push({
    id: p.id || null,
    nom, nomEn, cat, prix, epuise,
    stock: isNaN(stockNum) ? null : stockNum,
    prixNum: prixNum ? parseInt(prixNum, 10) : null,
    images,
    couleurs,
  }) - 1;

  const visuel = images.length
    ? `<img src="${images[0]}" alt="${nom}" loading="lazy" />`
    : `<div class="product__placeholder">F</div>`;
  const badge = epuise ? `<span class="product__badge" data-fr="Épuisé" data-en="Sold out">Épuisé</span>` : "";
  const multi = images.length > 1 ? `<span class="product__count">📷 ${images.length}</span>` : "";

  const meta = prix
    ? `<p class="product__meta">${prix}</p>`
    : `<p class="product__meta" data-fr="Sur commande" data-en="Made to order">Sur commande</p>`;

  let stockLine = "";
  if (epuise) {
    stockLine = `<p class="product__stock product__stock--out" data-fr="Épuisé" data-en="Sold out">Épuisé</p>`;
  } else if (!isNaN(stockNum)) {
    stockLine = `<p class="product__stock" data-fr="${stockNum} en stock" data-en="${stockNum} in stock">${stockNum} en stock</p>`;
  }

  const cta = `<span class="product__order" data-fr="Voir l'article →" data-en="View item →">Voir l'article →</span>`;

  const swatches = couleurs.length
    ? `<div class="product__swatches" aria-label="Couleurs disponibles">${couleurs
        .slice(0, 6)
        .map((c) => {
          const bg = fondCouleur(c);
          return `<span class="product__swatch" title="${c}" style="background:${bg || "transparent"}"></span>`;
        })
        .join("")}${couleurs.length > 6 ? `<span class="product__swatch-more">+${couleurs.length - 6}</span>` : ""}</div>`
    : "";

  return `
    <div class="product${epuise ? " product--out" : ""}" role="button" tabindex="0" data-vue="${idx}" data-reveal style="--i:${i % 4}">
      <div class="product__frame">${visuel}${badge}${multi}</div>
      <h4 class="product__name" data-fr="${nom}" data-en="${nomEn}">${nom}</h4>
      ${meta}
      ${stockLine}
      ${swatches}
      ${cta}
    </div>`;
}

/* -------------------------------------------------------------------
 * Fiche détaillée (fenêtre modale) + galerie photos
 * ----------------------------------------------------------------- */
let modalEtat = { images: [], i: 0 };

function creerModal() {
  if (document.getElementById("produitModal")) return;
  const el = document.createElement("div");
  el.id = "produitModal";
  el.className = "modal";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = `
    <div class="modal__overlay" data-close></div>
    <div class="modal__box" role="dialog" aria-modal="true">
      <button class="modal__close" data-close aria-label="Fermer">×</button>
      <div class="modal__gallery">
        <div class="modal__stage">
          <button class="modal__nav modal__nav--prev" id="modalPrev" aria-label="Précédent">‹</button>
          <div class="modal__img" id="modalImg"></div>
          <button class="modal__nav modal__nav--next" id="modalNext" aria-label="Suivant">›</button>
        </div>
        <div class="modal__thumbs" id="modalThumbs"></div>
      </div>
      <div class="modal__info">
        <p class="modal__cat" id="modalCat"></p>
        <h3 class="modal__name" id="modalName"></h3>
        <p class="modal__price" id="modalPrice"></p>
        <p class="modal__stock" id="modalStock"></p>
        <div class="modal__colors" id="modalColors" hidden></div>
        <div class="modal__actions" id="modalActions">
          <button class="btn btn--gold" id="modalPay" data-fr="Payer" data-en="Pay">Payer</button>
          <a class="btn btn--ghost" id="modalOrder" href="#" target="_blank" rel="noopener"></a>
        </div>
        <form class="checkout" id="orderForm" hidden>
          <p class="pay__title" data-fr="Vos informations" data-en="Your details">Vos informations</p>
          <p class="checkout__account" id="checkoutAccount"></p>
          <div class="checkout__row">
            <input name="prenom" required autocomplete="given-name" data-fr-ph="Prénom" data-en-ph="First name" placeholder="Prénom" />
            <input name="nom" required autocomplete="family-name" data-fr-ph="Nom" data-en-ph="Last name" placeholder="Nom" />
          </div>
          <input name="email" type="email" required autocomplete="email" placeholder="Email" />
          <input name="tel" required inputmode="tel" autocomplete="tel" data-fr-ph="Téléphone" data-en-ph="Phone" placeholder="Téléphone" />
          <button type="submit" class="btn btn--gold" data-fr="Continuer vers le paiement" data-en="Continue to payment">Continuer vers le paiement</button>
          <button type="button" class="pay__back" id="formBack" data-fr="← Retour" data-en="← Back">← Retour</button>
        </form>
        <div class="pay" id="payPanel" hidden>
          <p class="pay__title" data-fr="Choisir le mode de paiement" data-en="Choose a payment method">Choisir le mode de paiement</p>
          <div class="pay__methods">
            <button class="pay__method" id="payWave">
              <img class="pay__logo" src="assets/paiement/wave.png" alt="Wave" onerror="this.remove()" />
              <span>Wave</span>
            </button>
            <button class="pay__method" id="payOrange">
              <img class="pay__logo" src="assets/paiement/orange-money.png" alt="Orange Money" onerror="this.remove()" />
              <span>Orange Money</span>
            </button>
          </div>
          <div class="pay__details" id="payDetails"></div>
          <button class="pay__back" id="payBack" data-fr="← Retour" data-en="← Back">← Retour</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(el);

  el.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", fermerModal));
  document.getElementById("modalPrev").addEventListener("click", () => changerImage(-1));
  document.getElementById("modalNext").addEventListener("click", () => changerImage(1));
  document.getElementById("modalPay").addEventListener("click", ouvrirPaiement);
  document.getElementById("orderForm").addEventListener("submit", soumettreFormulaire);
  document.getElementById("formBack").addEventListener("click", fermerPaiement);
  document.getElementById("payBack").addEventListener("click", retourFormulaire);
  document.getElementById("payWave").addEventListener("click", payerWave);
  document.getElementById("payOrange").addEventListener("click", payerOrange);
  document.addEventListener("keydown", (e) => {
    if (el.getAttribute("aria-hidden") === "true") return;
    if (e.key === "Escape") fermerModal();
    if (e.key === "ArrowLeft") changerImage(-1);
    if (e.key === "ArrowRight") changerImage(1);
  });
}

function afficherImage() {
  const stage = document.getElementById("modalImg");
  const imgs = modalEtat.images;
  stage.innerHTML = imgs.length
    ? `<img src="${imgs[modalEtat.i]}" alt="" />`
    : `<div class="modal__placeholder">F</div>`;
  const multi = imgs.length > 1;
  document.getElementById("modalPrev").style.display = multi ? "" : "none";
  document.getElementById("modalNext").style.display = multi ? "" : "none";
  document.querySelectorAll("#modalThumbs .modal__thumb").forEach((t, k) =>
    t.classList.toggle("is-active", k === modalEtat.i)
  );
  majLienCommande();
}

// Transforme un lien d'image DIRECT en lien « page » : WhatsApp affiche alors la photo en aperçu.
// postimages :  https://i.postimg.cc/<ID>/<fichier>.jpg  ->  https://postimg.cc/<ID>
function lienApercu(url) {
  const m = (url || "").match(/^https?:\/\/i\.postimg\.cc\/([^/]+)\//i);
  return m ? `https://postimg.cc/${m[1]}` : url;
}

// Met à jour le lien WhatsApp avec le nom, la couleur, le prix ET la photo affichée.
function majLienCommande() {
  const p = modalEtat.p;
  if (!p) return;
  const order = document.getElementById("modalOrder");
  if (!order) return;
  const img = modalEtat.images[modalEtat.i];
  const coul = modalEtat.couleur ? ` en ${modalEtat.couleur}` : "";
  const base = p.epuise
    ? `Bonjour Fatouro, le modèle « ${p.nom} »${coul} (${p.cat}) est-il de nouveau disponible ?`
    : `Bonjour Fatouro, je suis intéressé(e) par le modèle « ${p.nom} »${coul} (${p.cat})${p.prix ? " à " + p.prix : ""}. Est-il disponible ?`;
  // L'URL de la photo (convertie en lien « page ») est placée SEULE sur sa ligne :
  // WhatsApp affiche alors la photo en aperçu au-dessus du message.
  const msg = img ? `${base}\n${lienApercu(img)}` : base;
  order.href = lienWhatsApp(msg);
}

// Affiche les pastilles de couleur dans la fiche et gère la sélection.
function rendreCouleurs() {
  const wrap = document.getElementById("modalColors");
  if (!wrap) return;
  const cs = modalEtat.couleurs || [];
  if (!cs.length) { wrap.hidden = true; wrap.innerHTML = ""; return; }
  wrap.hidden = false;
  const titre = LANG === "en" ? "Color" : "Couleur";
  wrap.innerHTML =
    `<p class="modal__colors-title">${titre}${modalEtat.couleur ? ` : <span>${modalEtat.couleur}</span>` : ""}</p>` +
    `<div class="swatches">` +
    cs.map((c, k) => {
      const bg = fondCouleur(c);
      const dot = bg
        ? `<span class="swatch__dot" style="background:${bg}"></span>`
        : `<span class="swatch__dot swatch__dot--unknown"></span>`;
      return `<button type="button" class="swatch${c === modalEtat.couleur ? " is-active" : ""}" data-c="${k}" title="${c}">${dot}<span class="swatch__name">${c}</span></button>`;
    }).join("") +
    `</div>`;
  wrap.querySelectorAll(".swatch").forEach((b) =>
    b.addEventListener("click", () => {
      modalEtat.couleur = cs[+b.dataset.c];
      rendreCouleurs();
      majLienCommande();
    })
  );
}

function changerImage(d) {
  const n = modalEtat.images.length;
  if (!n) return;
  modalEtat.i = (modalEtat.i + d + n) % n;
  afficherImage();
}

function ouvrirModal(p) {
  creerModal();
  const enAnglais = LANG === "en";
  modalEtat = {
    images: p.images || [],
    i: 0,
    p,
    couleurs: p.couleurs || [],
    couleur: (p.couleurs && p.couleurs[0]) || null,
  };

  document.getElementById("modalCat").textContent = p.cat || "";
  document.getElementById("modalName").textContent = enAnglais ? p.nomEn : p.nom;
  document.getElementById("modalPrice").textContent = p.prix || (enAnglais ? "Made to order" : "Sur commande");

  const stockEl = document.getElementById("modalStock");
  if (p.epuise) {
    stockEl.textContent = enAnglais ? "Sold out" : "Épuisé";
    stockEl.className = "modal__stock modal__stock--out";
  } else if (p.stock != null) {
    stockEl.textContent = enAnglais ? `${p.stock} in stock` : `${p.stock} en stock`;
    stockEl.className = "modal__stock";
  } else {
    stockEl.textContent = "";
  }

  const order = document.getElementById("modalOrder");
  order.textContent = p.epuise
    ? enAnglais ? "Ask availability" : "Demander la disponibilité"
    : enAnglais ? "Order on WhatsApp" : "Commander sur WhatsApp";

  const thumbs = document.getElementById("modalThumbs");
  thumbs.innerHTML =
    modalEtat.images.length > 1
      ? modalEtat.images
          .map((src, k) => `<button class="modal__thumb" data-k="${k}"><img src="${src}" alt="" /></button>`)
          .join("")
      : "";
  thumbs.querySelectorAll(".modal__thumb").forEach((t) =>
    t.addEventListener("click", () => { modalEtat.i = +t.dataset.k; afficherImage(); })
  );

  rendreCouleurs();
  fermerPaiement(); // repart sur le choix d'actions, panneau paiement masqué
  afficherImage();
  const el = document.getElementById("produitModal");
  el.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function fermerModal() {
  const el = document.getElementById("produitModal");
  if (el) el.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

/* ----- Paiement : formulaire -> choix Wave/Orange -> capture envoyée sur WhatsApp ----- */

// Clic sur « Payer » : on affiche le formulaire d'infos client
function ouvrirPaiement() {
  document.getElementById("modalActions").hidden = true;
  document.getElementById("payPanel").hidden = true;
  document.getElementById("payDetails").innerHTML = "";
  document.getElementById("orderForm").hidden = false;
  preRemplirFormulaire();
  traduire();
}

// Compte client (facultatif) : pré-remplit le formulaire si le client est connecté.
function preRemplirFormulaire() {
  const f = document.getElementById("orderForm");
  const info = document.getElementById("checkoutAccount");
  const en = LANG === "en";
  const c = CLIENT;
  if (c) {
    const prof = c.profil || {};
    const val = { prenom: prof.prenom, nom: prof.nom, email: prof.email || c.user.email, tel: prof.telephone };
    Object.entries(val).forEach(([k, v]) => { if (v && f[k] && !f[k].value) f[k].value = v; });
    info.innerHTML = en
      ? `Signed in as <strong>${echapper(prof.prenom || c.user.email)}</strong>, this order will be saved in <a href="compte.html">your account</a>.`
      : `Connecté(e) : <strong>${echapper(prof.prenom || c.user.email)}</strong>. Cette commande sera enregistrée dans <a href="compte.html">votre compte</a>.`;
  } else {
    info.innerHTML = en
      ? `No account needed. <a href="compte.html">Sign in</a> (optional) to fill this in automatically.`
      : `Pas besoin de compte. <a href="compte.html">Se connecter</a> (facultatif) pour remplir automatiquement.`;
  }
}

// Validation du formulaire -> choix du mode de paiement (Wave / Orange Money)
function soumettreFormulaire(e) {
  e.preventDefault();
  const f = e.target;
  modalEtat.buyer = {
    prenom: f.prenom.value.trim(),
    nom: f.nom.value.trim(),
    email: f.email.value.trim(),
    tel: f.tel.value.trim(),
  };
  f.hidden = true;
  const titre = document.querySelector("#payPanel .pay__title");
  const methodes = document.querySelector("#payPanel .pay__methods");
  if (titre) titre.style.display = "";
  if (methodes) methodes.style.display = "";
  document.getElementById("payDetails").innerHTML = "";
  document.getElementById("payPanel").hidden = false;
  traduire();
}

// Retour : du choix de paiement vers le formulaire
function retourFormulaire() {
  document.getElementById("payPanel").hidden = true;
  document.getElementById("payDetails").innerHTML = "";
  document.getElementById("orderForm").hidden = false;
}

// Réinitialise tout (à l'ouverture de la fiche, ou « Retour » depuis le formulaire)
function fermerPaiement() {
  ["payPanel", "orderForm"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  });
  const actions = document.getElementById("modalActions");
  if (actions) actions.hidden = false;
  const d = document.getElementById("payDetails");
  if (d) d.innerHTML = "";
}

/* ----- Enregistrement de la commande (vérification du paiement : manuelle, par capture WhatsApp) ----- */
// Enregistre la commande dans la base (avec ou sans compte client).
async function enregistrerCommande(methode) {
  const sb = typeof getSupabase === "function" ? getSupabase() : null;
  if (!sb) return false;
  const b = modalEtat.buyer || {};
  const p = modalEtat.p || {};
  const ligne = {
    article_id: p.id || null,
    article: p.nom || "",
    couleur: modalEtat.couleur || null,
    categorie: p.cat || null,
    prix: p.prixNum || null,
    photo: (p.images && p.images[0]) || null,
    client_nom: `${b.prenom || ""} ${b.nom || ""}`.trim(),
    client_email: b.email || null,
    client_tel: b.tel || null,
    paiement: methode,
  };
  if (CLIENT) ligne.client_id = CLIENT.user.id;
  try {
    const { error } = await sb.from("commandes").insert(ligne);
    if (error) { console.warn("Fatouro : commande non enregistrée.", error); return false; }
    return true;
  } catch (e) {
    console.warn("Fatouro : commande non enregistrée.", e);
    return false;
  }
}

function noteCommande(ok) {
  const en = LANG === "en";
  return ok
    ? `<p class="pay__recu">${en ? "✓ Order recorded. Don't forget to attach your payment screenshot in WhatsApp." : "✓ Commande enregistrée. N'oubliez pas de joindre la capture de votre paiement dans WhatsApp."}</p>`
    : "";
}

function msgBientot(nom) {
  const t = LANG === "en" ? `${nom} payment coming soon.` : `Paiement ${nom} bientôt disponible.`;
  return `<div class="pay__box"><p>${t}</p></div>`;
}

// Message WhatsApp prêt à envoyer avec la capture du paiement (vérification manuelle par la boutique).
function lienCaptureWhatsApp(methode) {
  const p = modalEtat.p || {};
  const b = modalEtat.buyer || {};
  const coul = modalEtat.couleur ? ` en ${modalEtat.couleur}` : "";
  const prix = p.prixNum ? p.prixNum.toLocaleString("fr-FR").replace(/\s/g, " ") + " FCFA" : p.prix || "";
  const nomClient = `${b.prenom || ""} ${b.nom || ""}`.trim();
  const lignes = [
    `Bonjour Fatouro, j'ai payé le modèle « ${p.nom} »${coul}${prix ? " (" + prix + ")" : ""} par ${methode}.`,
    "Voici ma capture de paiement 👇",
    "",
    `Nom : ${nomClient}`,
  ];
  if (b.tel) lignes.push(`Téléphone : ${b.tel}`);
  return lienWhatsApp(lignes.join("\n"));
}

// Bloc « J'ai payé → envoyer la capture sur WhatsApp » (commun à Wave et Orange Money)
function blocCapture(methode) {
  const en = LANG === "en";
  return `
      <p class="pay__steps">${en
        ? "Once paid, send us a <strong>screenshot of your payment</strong> on WhatsApp. The shop will confirm your order after checking it."
        : "Une fois le paiement fait, envoyez-nous la <strong>capture d'écran du paiement</strong> sur WhatsApp. La boutique confirmera votre commande après vérification."}</p>
      <a class="btn btn--gold" id="captureBtn" href="${lienCaptureWhatsApp(methode)}" target="_blank" rel="noopener">${en ? "I've paid — send my screenshot on WhatsApp" : "J'ai payé — envoyer ma capture sur WhatsApp"}</a>
      <div id="captureNote"></div>`;
}

// Au clic : la commande est enregistrée (statut « en attente ») et WhatsApp s'ouvre.
function activerCapture(methode) {
  const btn = document.getElementById("captureBtn");
  if (!btn) return;
  let fait = false;
  btn.addEventListener("click", async () => {
    if (fait) return; // une seule commande, même si on clique plusieurs fois
    fait = true;
    const ok = await enregistrerCommande(methode);
    const note = document.getElementById("captureNote");
    if (note) note.innerHTML = noteCommande(ok);
  });
}

async function payerWave() {
  const p = modalEtat.p;
  const lien = CONFIG.paiement.wave.lien;
  const details = document.getElementById("payDetails");
  if (!lien) { details.innerHTML = msgBientot("Wave"); return; }
  const en = LANG === "en";
  let url = lien;
  if (p && p.prixNum) url += (lien.includes("?") ? "&" : "?") + "amount=" + p.prixNum;
  window.open(url, "_blank", "noopener");
  const montant = p && p.prixNum ? p.prixNum.toLocaleString("fr-FR") + " FCFA" : (p && p.prix) || "";
  details.innerHTML = `
    <div class="pay__box">
      ${montant ? `<p class="pay__line">${en ? "Amount to pay" : "Montant à payer"} : <strong>${montant}</strong></p>` : ""}
      <p class="pay__steps">${en ? "Pay in the Wave window that just opened." : "Payez dans la fenêtre Wave qui vient de s'ouvrir."}</p>
      <a class="btn btn--ghost" href="${url}" target="_blank" rel="noopener">${en ? "Reopen Wave" : "Rouvrir Wave"}</a>
      ${blocCapture("Wave")}
    </div>`;
  activerCapture("Wave");
}

async function payerOrange() {
  const p = modalEtat.p;
  const o = CONFIG.paiement.orange;
  const details = document.getElementById("payDetails");
  if (!o.code) { details.innerHTML = msgBientot("Orange Money"); return; }
  const en = LANG === "en";
  const montant = p && p.prixNum ? p.prixNum.toLocaleString("fr-FR") + " FCFA" : p ? p.prix : "";
  details.innerHTML = `
    <div class="pay__box">
      <p class="pay__line">${en ? "Merchant code" : "Code marchand"} : <strong>${o.code}</strong></p>
      ${o.numero ? `<p class="pay__line">${en ? "Number" : "Numéro"} : <strong>${o.numero}</strong></p>` : ""}
      ${montant ? `<p class="pay__line">${en ? "Amount" : "Montant"} : <strong>${montant}</strong></p>` : ""}
      <p class="pay__steps">${en ? "Pay via your Orange Money app (or #144#)." : "Payez via l'appli Orange Money (ou #144#)."}</p>
      ${blocCapture("Orange Money")}
    </div>`;
  activerCapture("Orange Money");
}

// Clic / clavier sur une carte produit -> ouvre la fiche
function activerFiches() {
  document.addEventListener("click", (e) => {
    const card = e.target.closest(".product[data-vue]");
    if (!card) return;
    e.preventDefault();
    const p = VUE[+card.dataset.vue];
    if (p) ouvrirModal(p);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = document.activeElement;
    if (card && card.classList && card.classList.contains("product") && card.dataset.vue != null) {
      e.preventDefault();
      const p = VUE[+card.dataset.vue];
      if (p) ouvrirModal(p);
    }
  });
}

/* Catalogue filtré (pages collections) */
function rendreCatalogue() {
  const grid = document.getElementById("productGrid");
  if (!grid) return;
  const cat = grid.dataset.categorie;
  const source = ARTICLES || [];
  const liste = cat ? source.filter((p) => categorieNormale(p.categorie) === cat) : source;

  if (!liste.length) {
    grid.innerHTML = `<p class="catalogue__note" data-fr="Bientôt de nouveaux modèles." data-en="New pieces coming soon.">Bientôt de nouveaux modèles.</p>`;
  } else {
    grid.innerHTML = liste.map(carteProduit).join("");
  }
  traduire();
  observeReveal(grid);
}

/* Nouveautés (accueil) : articles cochés « Nouveauté » (sinon les 4 plus récents) */
function rendreNouveautes() {
  const grid = document.getElementById("nouveautesGrid");
  if (!grid) return;
  const tous = ARTICLES || [];
  if (!tous.length) {
    grid.innerHTML = `<p class="catalogue__note" data-fr="Bientôt de nouveaux modèles." data-en="New pieces coming soon.">Bientôt de nouveaux modèles.</p>`;
    traduire();
    return;
  }
  const nouv = tous.filter((p) => p.nouveaute);
  const liste = (nouv.length ? nouv : tous).slice(0, 4);
  grid.innerHTML = liste.map(carteProduit).join("");
  traduire();
  observeReveal(grid);
}

/* -------------------------------------------------------------------
 * 7. Sélecteur de langue FR / EN (mémorisé)
 * ----------------------------------------------------------------- */
function traduire() {
  document.querySelectorAll("[data-en]").forEach((el) => {
    const fr = el.getAttribute("data-fr");
    const en = el.getAttribute("data-en");
    el.textContent = LANG === "en" ? en : fr != null ? fr : el.textContent;
  });
  // Placeholders des champs (formulaire)
  document.querySelectorAll("[data-en-ph]").forEach((el) => {
    el.placeholder = LANG === "en" ? el.getAttribute("data-en-ph") : el.getAttribute("data-fr-ph");
  });
  const btn = document.getElementById("langToggle");
  if (btn) btn.textContent = LANG === "en" ? "FR" : "EN";
  document.documentElement.setAttribute("lang", LANG);
}

function selecteurLangue() {
  try { LANG = localStorage.getItem("fatouro_lang") || "fr"; } catch (e) {}
  traduire();
  const btn = document.getElementById("langToggle");
  if (btn) {
    btn.addEventListener("click", () => {
      LANG = LANG === "fr" ? "en" : "fr";
      try { localStorage.setItem("fatouro_lang", LANG); } catch (e) {}
      traduire();
    });
  }
}

/* -------------------------------------------------------------------
 * 8. Menu mobile
 * ----------------------------------------------------------------- */
function menuMobile() {
  const toggle = document.getElementById("navToggle");
  const menu = document.getElementById("navMenu");
  if (!toggle || !menu) return;
  toggle.addEventListener("click", () => {
    const ouvert = menu.classList.toggle("open");
    toggle.setAttribute("aria-expanded", ouvert ? "true" : "false");
  });
  menu.querySelectorAll("a").forEach((a) =>
    a.addEventListener("click", () => {
      menu.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    })
  );
}

/* -------------------------------------------------------------------
 * 9. Animations au défilement
 * ----------------------------------------------------------------- */
let revealObs = null;
function setupReveal() {
  if ("IntersectionObserver" in window) {
    revealObs = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("is-visible"); revealObs.unobserve(e.target); }
      }),
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
  }
  observeReveal(document);
}
function observeReveal(root) {
  const els = root.querySelectorAll("[data-reveal]");
  if (!revealObs) { els.forEach((el) => el.classList.add("is-visible")); return; }
  els.forEach((el) => revealObs.observe(el));
}

/* -------------------------------------------------------------------
 * 10. Barre de progression
 * ----------------------------------------------------------------- */
function effetsDefilement() {
  const barre = document.getElementById("scrollProgress");
  if (!barre) return;
  const onScroll = () => {
    const h = document.documentElement;
    const total = h.scrollHeight - h.clientHeight;
    barre.style.width = (total > 0 ? (h.scrollTop / total) * 100 : 0).toFixed(2) + "%";
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

/* -------------------------------------------------------------------
 * 11. Initialisation
 * ----------------------------------------------------------------- */
document.addEventListener("DOMContentLoaded", async () => {
  appliquerLiens();
  selecteurLangue();
  menuMobile();
  setupReveal();
  effetsDefilement();
  activerFiches();
  const y = document.getElementById("year");
  if (y) y.textContent = new Date().getFullYear();

  chargerClient().then((c) => { CLIENT = c; majBoutonCompte(); });
  appliquerImagesSite();
  if (document.getElementById("productGrid") || document.getElementById("nouveautesGrid")) {
    ARTICLES = await chargerArticles();
    rendreCatalogue();
    rendreNouveautes();
  }
});
