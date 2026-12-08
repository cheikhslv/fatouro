-- =====================================================================
--  FATOURO — base de données (Supabase)
--  À coller dans : Supabase → SQL Editor → New query → Run
--  (peut être relancé sans risque après une mise à jour de ce fichier)
-- =====================================================================

-- ---------- 1. Table des articles ----------
create table if not exists public.articles (
  id          uuid primary key default gen_random_uuid(),
  nom         text not null,
  nom_en      text,
  categorie   text not null check (categorie in ('Femmes', 'Hommes', 'Enfants')),
  prix        integer check (prix is null or prix >= 0),      -- en FCFA ; vide = « Sur commande »
  stock       integer check (stock is null or stock >= 0),    -- 0 = « Épuisé » ; vide = non affiché
  couleurs    text[] not null default '{}',
  photos      text[] not null default '{}',                    -- chemins dans le stockage « photos » (la 1re = photo principale)
  en_vente    boolean not null default true,                   -- false = caché du site
  nouveaute   boolean not null default false,                  -- true = affiché dans « Nouveautés » (accueil)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists articles_updated_at on public.articles;
create trigger articles_updated_at before update on public.articles
  for each row execute function public.touch_updated_at();

-- ---------- 2. Comptes administrateurs ----------
create table if not exists public.admins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  email    text
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------- 3. Sécurité (Row Level Security) ----------
alter table public.articles enable row level security;
alter table public.admins   enable row level security;

drop policy if exists "articles: lecture publique" on public.articles;
create policy "articles: lecture publique" on public.articles
  for select using (en_vente or public.is_admin());

drop policy if exists "articles: ajout admin" on public.articles;
create policy "articles: ajout admin" on public.articles
  for insert with check (public.is_admin());

drop policy if exists "articles: modif admin" on public.articles;
create policy "articles: modif admin" on public.articles
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "articles: suppression admin" on public.articles;
create policy "articles: suppression admin" on public.articles
  for delete using (public.is_admin());

drop policy if exists "admins: voir son propre statut" on public.admins;
drop policy if exists "admins: lecture" on public.admins;
create policy "admins: lecture" on public.admins
  for select using (user_id = auth.uid() or public.is_admin());

-- ---------- 3 bis. Gestion des admins depuis le site (sans SQL) ----------
-- Y a-t-il déjà un admin ? (sert à afficher « Créer le compte admin » sur admin.html)
create or replace function public.admin_existe() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins);
$$;

-- Le TOUT PREMIER compte connecté devient admin automatiquement.
create or replace function public.devenir_premier_admin() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  lock table public.admins in exclusive mode;
  if exists (select 1 from public.admins) then return false; end if;
  insert into public.admins (user_id, email)
    select id, email from auth.users where id = auth.uid();
  return true;
end $$;

-- Un admin donne les droits admin à un compte existant (par son email).
create or replace function public.ajouter_admin(p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare u record;
begin
  if not public.is_admin() then raise exception 'Accès refusé'; end if;
  select id, email into u from auth.users where lower(email) = lower(trim(p_email));
  if u.id is null then
    raise exception 'Aucun compte avec ce nom d''utilisateur. La personne doit d''abord créer son compte sur la page admin.';
  end if;
  insert into public.admins (user_id, email) values (u.id, u.email) on conflict do nothing;
  return u.email;
end $$;

-- Un admin retire les droits d'un autre admin (pas les siens).
create or replace function public.retirer_admin(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Accès refusé'; end if;
  if p_user = auth.uid() then raise exception 'Tu ne peux pas retirer tes propres droits.'; end if;
  delete from public.admins where user_id = p_user;
end $$;

-- ---------- 4. Stockage des photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true;

drop policy if exists "photos: ajout admin" on storage.objects;
create policy "photos: ajout admin" on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and public.is_admin());

drop policy if exists "photos: modif admin" on storage.objects;
create policy "photos: modif admin" on storage.objects
  for update to authenticated using (bucket_id = 'photos' and public.is_admin());

drop policy if exists "photos: suppression admin" on storage.objects;
create policy "photos: suppression admin" on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and public.is_admin());

-- ---------- 5. Comptes clients (FACULTATIFS) ----------
create table if not exists public.clients (
  id          uuid primary key references auth.users (id) on delete cascade,
  prenom      text,
  nom         text,
  telephone   text,
  email       text,
  created_at  timestamptz not null default now()
);
alter table public.clients enable row level security;

drop policy if exists "clients: voir son profil" on public.clients;
create policy "clients: voir son profil" on public.clients
  for select using (id = auth.uid() or public.is_admin());
drop policy if exists "clients: créer son profil" on public.clients;
create policy "clients: créer son profil" on public.clients
  for insert with check (id = auth.uid());
drop policy if exists "clients: modifier son profil" on public.clients;
create policy "clients: modifier son profil" on public.clients
  for update using (id = auth.uid()) with check (id = auth.uid());

-- ---------- 6. Commandes (avec OU sans compte client) ----------
create table if not exists public.commandes (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid references auth.users (id) on delete set null default auth.uid(),  -- vide = achat sans compte
  article_id    uuid references public.articles (id) on delete set null,
  article       text not null,
  couleur       text,
  categorie     text,
  prix          integer,
  photo         text,
  client_nom    text,
  client_email  text,
  client_tel    text,
  paiement      text,
  statut        text not null default 'en attente'
                check (statut in ('en attente', 'payée', 'livrée', 'annulée')),
  created_at    timestamptz not null default now()
);
alter table public.commandes enable row level security;

-- Tout le monde peut passer commande (le client connecté ne peut l'attacher qu'à SON compte).
drop policy if exists "commandes: passer commande" on public.commandes;
create policy "commandes: passer commande" on public.commandes
  for insert with check ((client_id is null or client_id = auth.uid()) and statut = 'en attente');
-- Le client voit SES commandes ; l'admin les voit toutes.
drop policy if exists "commandes: lecture" on public.commandes;
create policy "commandes: lecture" on public.commandes
  for select using ((client_id is not null and client_id = auth.uid()) or public.is_admin());
drop policy if exists "commandes: suivi admin" on public.commandes;
create policy "commandes: suivi admin" on public.commandes
  for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "commandes: suppression admin" on public.commandes;
create policy "commandes: suppression admin" on public.commandes
  for delete using (public.is_admin());

-- ---------- 6 bis. Images du site (bannières, cartes, photos des pages) ----------
-- cle = emplacement (ex : accueil-banniere) ; chemin = photo dans le stockage « photos ».
create table if not exists public.site_images (
  cle         text primary key,
  chemin      text not null,
  updated_at  timestamptz not null default now()
);
-- Cadrage choisi par l'admin (ex : « 50% 30% ») ; chemin vide = image d'origine recadrée.
alter table public.site_images add column if not exists position text;
alter table public.site_images alter column chemin drop not null;
alter table public.site_images enable row level security;

drop policy if exists "site_images: lecture publique" on public.site_images;
create policy "site_images: lecture publique" on public.site_images
  for select using (true);
drop policy if exists "site_images: ajout admin" on public.site_images;
create policy "site_images: ajout admin" on public.site_images
  for insert with check (public.is_admin());
drop policy if exists "site_images: modif admin" on public.site_images;
create policy "site_images: modif admin" on public.site_images
  for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "site_images: suppression admin" on public.site_images;
create policy "site_images: suppression admin" on public.site_images
  for delete using (public.is_admin());

-- ---------- 7. Droits d'accès de l'API ----------
grant select on public.site_images to anon, authenticated;
grant insert, update, delete on public.site_images to authenticated;
grant select on public.articles to anon, authenticated;
grant insert, update, delete on public.articles to authenticated;
grant select on public.admins to authenticated;
grant select, insert, update on public.clients to authenticated;
grant insert on public.commandes to anon, authenticated;
grant select, update, delete on public.commandes to authenticated;
grant execute on function public.admin_existe() to anon, authenticated;
grant execute on function public.devenir_premier_admin(), public.ajouter_admin(text), public.retirer_admin(uuid) to authenticated;

-- =====================================================================
--  COMPTES ADMIN : rien à faire ici.
--  Ouvre admin.html → « Créer le compte admin » : le 1er compte devient admin.
--  Les admins suivants s'ajoutent depuis l'espace admin (bouton « Admins »).
-- =====================================================================
