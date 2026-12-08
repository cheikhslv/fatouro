/* ===================================================================
   FATOURO — connexion à la base de données (Supabase)
   Colle ici : l'URL du projet + la clé PUBLIQUE (sb_publishable_... ou anon).
   ⚠️ JAMAIS la clé secrète (sb_secret_... / service_role) : ce fichier est public.
=================================================================== */
const DB = {
  url: "https://vapzxgczwcottqjnnqeg.supabase.co",
  anonKey: "sb_publishable_FNFg45tUa3XdXzN9Lt_CSg_DY2TNHr5",  // clé « Publishable key » (commence par sb_publishable_) ou « anon public »
  bucket: "photos",
  // Les comptes admin utilisent un simple nom d'utilisateur (ex : FATOURO).
  // Supabase exigeant un email, il est converti en : fatouro@<ce domaine> (aucun email n'y est envoyé).
  domaineIdentifiant: "admin.fatouro.sn",
};

// Lien public d'une photo (chemin dans le stockage, ou lien complet déjà prêt)
function urlPhoto(chemin) {
  chemin = separerPhoto(chemin).chemin;
  if (!chemin) return "";
  if (/^https?:\/\//i.test(chemin)) return chemin;
  return `${DB.url}/storage/v1/object/public/${DB.bucket}/${chemin.split("/").map(encodeURIComponent).join("/")}`;
}

/* ---------- Cadrage des photos (choisi par l'admin) ----------
   cadre = { x, y, z } : x/y = point de la photo gardé visible (0 à 100 %), z = zoom (1 = normal).
   Images du site : colonne « position » = "x% y% z".  Photos d'articles : "chemin#x,y,z". */
function lireCadre(txt) {
  const n = String(txt || "").match(/-?\d+(?:\.\d+)?/g) || [];
  if (!n.length) return null;
  return { x: +n[0], y: n[1] != null ? +n[1] : 50, z: n[2] != null ? +n[2] : 1 };
}
function estCadreNeutre(c) {
  return !c || (Math.abs(c.x - 50) < 0.5 && Math.abs(c.y - 50) < 0.5 && Math.abs(c.z - 1) < 0.005);
}
function texteCadre(c) {
  return `${Math.round(c.x * 10) / 10},${Math.round(c.y * 10) / 10},${Math.round(c.z * 100) / 100}`;
}
// "dossier/photo.jpg#40,30,1.5" -> { chemin: "dossier/photo.jpg", cadre: { x: 40, y: 30, z: 1.5 } }
function separerPhoto(valeur) {
  const s = String(valeur || "");
  const i = s.indexOf("#");
  return i < 0 ? { chemin: s, cadre: null } : { chemin: s.slice(0, i), cadre: lireCadre(s.slice(i + 1)) };
}
function joindrePhoto(chemin, cadre) {
  return estCadreNeutre(cadre) ? chemin : `${chemin}#${texteCadre(cadre)}`;
}
// Applique le cadrage sur une balise <img> (ou l'enlève si cadre vide)
function appliquerCadre(img, c) {
  const pos = c ? `${c.x}% ${c.y}%` : "";
  img.style.objectPosition = pos;
  img.style.transformOrigin = pos;
  img.style.scale = c && Math.abs(c.z - 1) > 0.005 ? String(c.z) : "";
}
// Même chose sous forme d'attribut style="" (pour le HTML généré)
function styleCadre(c) {
  if (estCadreNeutre(c)) return "";
  const pos = `${c.x}% ${c.y}%`;
  return ` style="object-position:${pos};transform-origin:${pos};${Math.abs(c.z - 1) > 0.005 ? `scale:${c.z};` : ""}"`;
}

// « FATOURO » -> fatouro@admin.fatouro.sn ; un vrai email (avec @) est gardé tel quel.
function identifiantVersEmail(identifiant) {
  const s = String(identifiant || "").trim().toLowerCase();
  if (s.includes("@")) return s;
  return s.replace(/[^a-z0-9._-]/g, "") + "@" + DB.domaineIdentifiant;
}

// Client Supabase partagé (connexion admin / client). null si non configuré.
let _sb = null;
function getSupabase() {
  if (_sb) return _sb;
  if (!DB.url || !DB.anonKey || !window.supabase) return null;
  _sb = window.supabase.createClient(DB.url, DB.anonKey);
  return _sb;
}
