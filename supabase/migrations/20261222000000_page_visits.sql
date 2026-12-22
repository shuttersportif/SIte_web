-- suivi des visites de pages, utilisé par le tableau de bord admin
-- (remplace les données générées de src/lib/adminData.js)
create table if not exists page_visits (
  id uuid primary key default gen_random_uuid(),
  path text not null,
  gallery_id text references galleries(id) on delete set null,
  visitor_id text not null,
  created_at timestamptz not null default now()
);

create index if not exists page_visits_created_at_idx on page_visits (created_at);
create index if not exists page_visits_gallery_id_idx on page_visits (gallery_id);

alter table page_visits enable row level security;

-- n'importe quel visiteur (anonyme ou connecté) peut enregistrer sa propre
-- visite ; la lecture est réservée au rôle de service (admin), donc aucune
-- policy de select n'est nécessaire côté public
create policy "anyone can record a visit" on page_visits
  for insert
  to anon, authenticated
  with check (true);
