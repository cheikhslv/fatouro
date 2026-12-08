/* ===================================================================
   FATOURO — page « Mon compte » (compte client FACULTATIF)
   Inscription / connexion par email, profil, historique des commandes.
   Chargé après db-config.js et script.js.
=================================================================== */
(function () {
  const $ = (id) => document.getElementById(id);
  const en = () => LANG === "en";
  const sb = getSupabase();

  function vue(id) {
    ["compteChargement", "compteInvite", "compteConnecte"].forEach((v) => ($(v).hidden = v !== id));
  }

  function message(el, texte, ok = false) {
    el.className = "account__msg" + (ok ? " ok" : "");
    el.textContent = texte;
  }

  function erreurLisible(e) {
    const m = (e && e.message) || String(e);
    if (/Invalid login credentials/i.test(m)) return en() ? "Wrong email/username or password." : "Email / nom d'utilisateur ou mot de passe incorrect.";
    if (/already registered|already exists/i.test(m)) return en() ? "An account already exists with this email." : "Un compte existe déjà avec cet email : connectez-vous.";
    if (/Email not confirmed/i.test(m)) return en() ? "Please confirm your email first (check your inbox)." : "Confirmez d'abord votre email (lien reçu dans votre boîte mail).";
    if (/Password should be|weak/i.test(m)) return en() ? "Password too weak (8 characters min.)." : "Mot de passe trop faible (8 caractères minimum).";
    if (/rate limit/i.test(m)) return en() ? "Too many attempts, try again later." : "Trop d'essais, réessayez dans quelques minutes.";
    if (/Failed to fetch|NetworkError/i.test(m)) return en() ? "No internet connection." : "Pas de connexion internet.";
    return m;
  }

  if (!sb) {
    $("compteChargement").textContent = "Les comptes clients ne sont pas encore disponibles.";
    return;
  }

  /* ---------- Onglets connexion / inscription ---------- */
  document.querySelectorAll(".account__tab").forEach((t) =>
    t.addEventListener("click", () => {
      document.querySelectorAll(".account__tab").forEach((x) => x.classList.toggle("is-active", x === t));
      $("connexionForm").hidden = t.dataset.onglet !== "connexion";
      $("inscriptionForm").hidden = t.dataset.onglet !== "inscription";
    })
  );

  /* ---------- Profil ---------- */
  // Crée la fiche client à partir des infos données à l'inscription, si elle n'existe pas encore.
  async function profilDe(user) {
    let { data } = await sb.from("clients").select("*").eq("id", user.id).maybeSingle();
    if (!data) {
      const m = user.user_metadata || {};
      const ligne = { id: user.id, prenom: m.prenom || null, nom: m.nom || null, telephone: m.telephone || null, email: user.email };
      const r = await sb.from("clients").upsert(ligne).select().maybeSingle();
      data = r.data || ligne;
    }
    return data;
  }

  async function estAdmin(user) {
    const { data } = await sb.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
    return !!data;
  }

  async function afficherConnecte(user) {
    $("lienAdmin").hidden = !(await estAdmin(user));
    const profil = await profilDe(user);
    CLIENT = { user, profil };
    majBoutonCompte();

    const prenom = profil.prenom || "";
    $("bonjour").textContent = en() ? `Hello${prenom ? " " + prenom : ""}` : `Bonjour${prenom ? " " + prenom : ""}`;
    const f = $("profilForm");
    f.prenom.value = profil.prenom || "";
    f.nom.value = profil.nom || "";
    f.email.value = user.email;
    f.tel.value = profil.telephone || "";
    vue("compteConnecte");
    await chargerCommandes();
  }

  const STATUTS = {
    "en attente": ["En attente de vérification", "Awaiting verification", ""],
    "payée": ["Payée", "Paid", "payee"],
    "livrée": ["Livrée", "Delivered", "livree"],
    "annulée": ["Annulée", "Cancelled", "annulee"],
  };

  async function chargerCommandes() {
    const box = $("mesCommandes");
    box.innerHTML = `<p class="orders__empty">${en() ? "Loading…" : "Chargement…"}</p>`;
    const { data, error } = await sb.from("commandes").select("*").order("created_at", { ascending: false });
    if (error) { box.innerHTML = `<p class="orders__empty">${echapper(erreurLisible(error))}</p>`; return; }
    if (!data.length) {
      box.innerHTML = `<p class="orders__empty">${en()
        ? "No orders yet. Orders placed while signed in will appear here."
        : "Aucune commande pour le moment. Les commandes passées en étant connecté(e) apparaîtront ici."}</p>`;
      return;
    }
    box.innerHTML = data.map((c) => {
      const st = STATUTS[c.statut] || [c.statut, c.statut, ""];
      const date = new Date(c.created_at).toLocaleDateString(en() ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric" });
      const prix = c.prix ? Number(c.prix).toLocaleString("fr-FR") + " FCFA" : "";
      const img = c.photo
        ? `<img class="order__img" src="${echapper(c.photo)}" alt="" loading="lazy" />`
        : `<div class="order__img order__ph">F</div>`;
      return `
        <div class="order">
          ${img}
          <div>
            <p class="order__name">${echapper(c.article)}${c.couleur ? ` · ${echapper(c.couleur)}` : ""}</p>
            <p class="order__meta">${date}${prix ? " · " + prix : ""}${c.paiement ? " · " + echapper(c.paiement) : ""}</p>
          </div>
          <span class="order__status${st[2] ? " order__status--" + st[2] : ""}">${en() ? st[1] : st[0]}</span>
        </div>`;
    }).join("");
  }

  /* ---------- Connexion ---------- */
  $("connexionForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector("button");
    btn.disabled = true;
    message($("connexionMsg"), "");
    const { data, error } = await sb.auth.signInWithPassword({ email: identifiantVersEmail(f.email.value), password: f.password.value });
    btn.disabled = false;
    if (error) return message($("connexionMsg"), erreurLisible(error));
    f.reset();
    // Compte admin -> direction l'espace admin
    if (await estAdmin(data.user)) { location.href = "admin.html"; return; }
    await afficherConnecte(data.user);
  });

  /* ---------- Inscription ---------- */
  $("inscriptionForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector("button");
    btn.disabled = true;
    message($("inscriptionMsg"), "");
    const { data, error } = await sb.auth.signUp({
      email: f.email.value.trim(),
      password: f.password.value,
      options: {
        data: { prenom: f.prenom.value.trim(), nom: f.nom.value.trim(), telephone: f.tel.value.trim() },
        emailRedirectTo: location.href.split("#")[0],
      },
    });
    btn.disabled = false;
    if (error) return message($("inscriptionMsg"), erreurLisible(error));
    if (data.session) {
      f.reset();
      await afficherConnecte(data.user);
    } else {
      message($("inscriptionMsg"), en()
        ? "Account created! Check your inbox to confirm your email, then sign in."
        : "Compte créé ! Confirmez votre email (lien reçu dans votre boîte mail), puis connectez-vous.", true);
    }
  });

  /* ---------- Modifier le profil ---------- */
  $("profilForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const ligne = { id: CLIENT.user.id, prenom: f.prenom.value.trim(), nom: f.nom.value.trim(), telephone: f.tel.value.trim(), email: CLIENT.user.email };
    const { error } = await sb.from("clients").upsert(ligne);
    if (error) return message($("profilMsg"), erreurLisible(error));
    CLIENT.profil = ligne;
    majBoutonCompte();
    $("bonjour").textContent = (en() ? "Hello " : "Bonjour ") + ligne.prenom;
    message($("profilMsg"), en() ? "Saved." : "Enregistré.", true);
  });

  /* ---------- Changer de mot de passe ---------- */
  $("mdpForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.auth.updateUser({ password: f.password.value });
    if (error) return message($("mdpMsg"), erreurLisible(error));
    f.reset();
    message($("mdpMsg"), en() ? "Password changed." : "Mot de passe changé.", true);
  });

  /* ---------- Déconnexion ---------- */
  $("deconnexionBtn").addEventListener("click", async () => {
    await sb.auth.signOut();
    location.reload();
  });

  /* ---------- Démarrage ---------- */
  (async () => {
    // Retour depuis le lien de confirmation email : on nettoie l'adresse.
    const { data } = await sb.auth.getSession();
    if (location.hash.includes("access_token")) history.replaceState(null, "", location.pathname);
    if (data.session) await afficherConnecte(data.session.user);
    else vue("compteInvite");
  })();
})();
