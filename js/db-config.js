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
  if (!chemin) return "";
  if (/^https?:\/\//i.test(chemin)) return chemin;
  return `${DB.url}/storage/v1/object/public/${DB.bucket}/${chemin.split("/").map(encodeURIComponent).join("/")}`;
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
