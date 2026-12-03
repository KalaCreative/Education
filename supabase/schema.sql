-- =====================================================================
--  Kala Creative LMS - skema database Supabase
--  Cara pakai: Supabase Dashboard > SQL Editor > New query > tempel
--  seluruh isi file ini > Run. Aman dijalankan ulang (idempotent).
-- =====================================================================

-- ---------- 1. PROFIL PENGGUNA ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text not null,
  name        text not null default '',
  role        text not null default 'peserta' check (role in ('peserta','trainer','admin')),
  created_at  timestamptz not null default now()
);
create unique index if not exists profiles_username_key on public.profiles (lower(username));

-- fungsi bantu (security definer agar tidak terjebak RLS)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false)
$$;
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin','trainer') from public.profiles where id = auth.uid()), false)
$$;

-- profil dibuat otomatis saat akun baru dibuat. Role SELALU 'peserta'.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare uname text;
begin
  uname := lower(coalesce(nullif(new.raw_user_meta_data->>'username',''), split_part(new.email,'@',1)));
  insert into public.profiles (id, username, name, role)
  values (new.id, uname, coalesce(nullif(new.raw_user_meta_data->>'name',''), uname), 'peserta');
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(p_username))
$$;

-- ---------- 2. KONTEN WEBSITE (publik dibaca, staf menulis) ----------
create table if not exists public.site_content (
  key         text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null
);

-- ---------- 3. PROGRES & HASIL BELAJAR ----------
create table if not exists public.progress (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  enr         jsonb not null default '[]'::jsonb,
  done        jsonb not null default '[]'::jsonb,
  updated_at  timestamptz not null default now()
);

create table if not exists public.results (
  id          text primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  qid         text not null,
  score       int  not null check (score between 0 and 100),
  pass        boolean not null default false,
  date        text,
  created_at  timestamptz not null default now()
);
create index if not exists results_user_idx on public.results (user_id);

-- ---------- 4. E-SERTIFIKAT ----------
create table if not exists public.certificates (
  id          text primary key,
  u           text,
  rilis       text,
  data        jsonb not null,
  created_at  timestamptz not null default now()
);

-- ---------- 5. PENDAFTAR & PESAN (form publik, hanya admin yang membaca) ----------
create table if not exists public.registrations (
  id          text primary key,
  event       text not null default '',
  name        text not null default '',
  wa          text not null default '',
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  constraint registrations_size check (length(data::text) < 20000)
);
create unique index if not exists registrations_dedup
  on public.registrations (event, lower(btrim(name)), wa);

create table if not exists public.messages (
  id          text primary key,
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  constraint messages_size check (length(data::text) < 8000)
);

-- batas kuota pelatihan dicek di server
create or replace function public.check_reg_quota() returns trigger
language plpgsql security definer set search_path = public as $$
declare q int; n int;
begin
  select nullif(e->>'quota','')::int into q
  from public.site_content sc, jsonb_array_elements(sc.data) e
  where sc.key = 'events' and e->>'id' = new.event
  limit 1;
  if q is not null and q > 0 then
    select count(*) into n from public.registrations where event = new.event;
    if n >= q then raise exception 'quota_full' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
drop trigger if exists registrations_quota on public.registrations;
create trigger registrations_quota before insert on public.registrations
  for each row execute function public.check_reg_quota();

-- ---------- 6. FUNGSI PUBLIK (hanya mengembalikan angka ringkas) ----------
create or replace function public.event_counts() returns table (event text, total bigint)
language sql stable security definer set search_path = public as $$
  select r.event, count(*) from public.registrations r group by r.event
$$;

create or replace function public.get_leaderboard() returns table (user_id uuid, name text, points bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, sum(b.best)::bigint
  from (select r.user_id, r.qid, max(r.score) as best from public.results r group by r.user_id, r.qid) b
  join public.profiles p on p.id = b.user_id
  group by p.id, p.name
  having sum(b.best) > 0
  order by 3 desc
  limit 100
$$;

-- admin menghapus pengguna (menghapus akun login + datanya)
create or replace function public.admin_delete_user(target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'Tidak dapat menghapus akun sendiri'; end if;
  delete from auth.users where id = target;
end $$;
revoke execute on function public.admin_delete_user(uuid) from public, anon;
grant  execute on function public.admin_delete_user(uuid) to authenticated;

-- ---------- 7. ROW LEVEL SECURITY ----------
alter table public.profiles      enable row level security;
alter table public.site_content  enable row level security;
alter table public.progress      enable row level security;
alter table public.results       enable row level security;
alter table public.certificates  enable row level security;
alter table public.registrations enable row level security;
alter table public.messages      enable row level security;

-- profiles: baca milik sendiri (staf: semua); ubah nama/role hanya admin
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_staff());
drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- site_content: semua orang boleh membaca; admin & trainer boleh menulis
drop policy if exists content_read on public.site_content;
create policy content_read on public.site_content for select to anon, authenticated using (true);
drop policy if exists content_write on public.site_content;
create policy content_write on public.site_content for all to authenticated
  using (public.is_staff())
  with check (public.is_staff() and key in
    ('site','courses','mats','lits','quizzes','testis','ann','events','games','vrs','team','faq','feats','steps'));

-- progress: milik sendiri; staf boleh membaca semua
drop policy if exists progress_select on public.progress;
create policy progress_select on public.progress for select to authenticated
  using (user_id = auth.uid() or public.is_staff());
drop policy if exists progress_insert on public.progress;
create policy progress_insert on public.progress for insert to authenticated with check (user_id = auth.uid());
drop policy if exists progress_update on public.progress;
create policy progress_update on public.progress for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- results: peserta menulis & membaca miliknya; staf membaca semua; admin mengubah/menghapus
drop policy if exists results_select on public.results;
create policy results_select on public.results for select to authenticated
  using (user_id = auth.uid() or public.is_staff());
drop policy if exists results_insert on public.results;
create policy results_insert on public.results for insert to authenticated
  with check (user_id = auth.uid() or public.is_admin());
drop policy if exists results_update on public.results;
create policy results_update on public.results for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists results_delete on public.results;
create policy results_delete on public.results for delete to authenticated using (public.is_admin());

-- certificates: peserta hanya melihat sertifikatnya sendiri / untuk semua peserta; admin mengelola
drop policy if exists certs_select on public.certificates;
create policy certs_select on public.certificates for select to authenticated
  using (
    public.is_staff()
    or (
      coalesce(rilis,'auto') <> 'tutup'
      and ( btrim(coalesce(u,'')) = ''
            or lower(btrim(u)) = lower((select username from public.profiles where id = auth.uid())) )
    )
  );
drop policy if exists certs_write on public.certificates;
create policy certs_write on public.certificates for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- registrations & messages: siapa saja boleh MENGIRIM, hanya admin yang boleh MEMBACA/mengelola
drop policy if exists reg_insert on public.registrations;
create policy reg_insert on public.registrations for insert to anon, authenticated with check (true);
drop policy if exists reg_admin on public.registrations;
create policy reg_admin on public.registrations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists msg_insert on public.messages;
create policy msg_insert on public.messages for insert to anon, authenticated with check (true);
drop policy if exists msg_admin on public.messages;
create policy msg_admin on public.messages for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- 8. HAK AKSES TABEL ----------
grant usage on schema public to anon, authenticated;
grant select on public.site_content to anon, authenticated;
grant insert, update, delete on public.site_content to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.progress to authenticated;
grant select, insert, update, delete on public.results to authenticated;
grant select, insert, update, delete on public.certificates to authenticated;
grant insert on public.registrations, public.messages to anon, authenticated;
grant select, update, delete on public.registrations, public.messages to authenticated;
grant execute on function public.event_counts(), public.get_leaderboard(), public.username_available(text) to anon, authenticated;

-- ---------- 9. STORAGE: bucket "media" untuk gambar & PDF ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', true, 5242880)
on conflict (id) do update set public = true, file_size_limit = 5242880;

drop policy if exists media_staff_select on storage.objects;
create policy media_staff_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_staff());
drop policy if exists media_staff_insert on storage.objects;
create policy media_staff_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_staff());
drop policy if exists media_staff_update on storage.objects;
create policy media_staff_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_staff()) with check (bucket_id = 'media' and public.is_staff());
drop policy if exists media_staff_delete on storage.objects;
create policy media_staff_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_staff());
