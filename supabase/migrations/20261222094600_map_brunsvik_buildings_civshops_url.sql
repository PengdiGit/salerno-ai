-- Optional CivShops listing URL for store buildings on the Brunsvik map.
alter table public.map_brunsvik_buildings
  add column if not exists civshops_url text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'map_brunsvik_buildings_civshops_url_check'
      and conrelid = 'public.map_brunsvik_buildings'::regclass
  ) then
    alter table public.map_brunsvik_buildings
      add constraint map_brunsvik_buildings_civshops_url_check
      check (
        civshops_url is null
        or (
          char_length(civshops_url) <= 500
          and civshops_url ~* '^https?://'
        )
      );
  end if;
end $$;

comment on column public.map_brunsvik_buildings.civshops_url is
  'Optional CivShops listing URL for store buildings; public map shows the link only when set.';
