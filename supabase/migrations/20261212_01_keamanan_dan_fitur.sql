-- =====================================================================
-- UIB L&F - Upgrade UAS (bagian 1)
-- Aman dijalankan kapan saja: tidak mengubah isi 12 laporan yang ada.
-- =====================================================================

-- ---------- Helper: cek admin di database ----------
create or replace function public.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'email') = 'admin@uib.edu', false);
$$;

-- ---------- (3) Rapikan database ----------
-- Tabel users lama tidak dipakai (login memakai Supabase Auth) dan kosong.
drop table if exists public.users;

-- Kunci search_path fungsi trigger (peringatan Supabase "search_path mutable")
create or replace function public.jaga_kolom()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  return new;
end $$;

create or replace function public.batasi_laporan()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.uib_lnf
      where user_id = auth.uid() and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Batas 5 laporan per hari tercapai';
  end if;
  return new;
end $$;

-- Fungsi event trigger tidak boleh bisa dipanggil lewat API
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- ---------- (1) Foto aman: hanya pemilik foto atau admin ----------
drop policy if exists "upload foto" on storage.objects;
drop policy if exists foto_barang_auth_upload on storage.objects;
drop policy if exists foto_barang_auth_update on storage.objects;
drop policy if exists foto_barang_auth_delete on storage.objects;

-- Upload hanya ke folder milik sendiri: foto_barang/<user_id>/...
create policy foto_barang_upload_sendiri on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'foto_barang'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy foto_barang_ubah_pemilik on storage.objects
  for update to authenticated
  using (bucket_id = 'foto_barang' and (owner_id = (select auth.uid())::text or public.is_admin()))
  with check (bucket_id = 'foto_barang' and (owner_id = (select auth.uid())::text or public.is_admin()));

create policy foto_barang_hapus_pemilik on storage.objects
  for delete to authenticated
  using (bucket_id = 'foto_barang' and (owner_id = (select auth.uid())::text or public.is_admin()));

-- ---------- (2) Data pengambil aman: tabel klaim terpisah ----------
create table if not exists public.klaim_barang (
  laporan_id     bigint primary key references public.uib_lnf(id) on delete cascade,
  nama_pengambil text not null check (char_length(nama_pengambil) between 2 and 100),
  npm_pengambil  text not null check (npm_pengambil ~ '^[0-9]{5,20}$'),
  dicatat_oleh   uuid not null default auth.uid(),
  created_at     timestamptz not null default now()
);
comment on table public.klaim_barang is 'Nama & NPM pengambil barang. Hanya pemilik laporan dan admin yang bisa membaca.';

alter table public.klaim_barang enable row level security;

create or replace function public.pemilik_laporan(p_laporan_id bigint)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.uib_lnf
    where id = p_laporan_id and user_id = auth.uid()
  );
$$;
revoke execute on function public.pemilik_laporan(bigint) from public, anon;

create policy klaim_baca on public.klaim_barang
  for select to authenticated
  using (public.is_admin() or public.pemilik_laporan(laporan_id));

create policy klaim_tambah on public.klaim_barang
  for insert to authenticated
  with check (public.is_admin() or public.pemilik_laporan(laporan_id));

create policy klaim_hapus on public.klaim_barang
  for delete to authenticated
  using (public.is_admin());

-- Klaim barang: catat pengambil + pindahkan ke arsip dalam satu transaksi
create or replace function public.klaim_laporan(p_id bigint, p_nama text, p_npm text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not (public.is_admin() or public.pemilik_laporan(p_id)) then
    raise exception 'Kamu tidak punya izin untuk aksi ini' using errcode = '42501';
  end if;

  insert into public.klaim_barang (laporan_id, nama_pengambil, npm_pengambil)
  values (p_id, trim(p_nama), trim(p_npm));

  update public.uib_lnf
     set status = 'selesai', waktu_selesai = now()
   where id = p_id;
end $$;
revoke execute on function public.klaim_laporan(bigint, text, text) from public, anon;
grant execute on function public.klaim_laporan(bigint, text, text) to authenticated;

-- Aktifkan lagi (khusus admin): hapus catatan klaim + kembalikan ke katalog
create or replace function public.aktifkan_lagi(p_id bigint)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Hanya admin yang dapat mengaktifkan kembali arsip' using errcode = '42501';
  end if;
  delete from public.klaim_barang where laporan_id = p_id;
  update public.uib_lnf
     set status = 'aktif', waktu_selesai = null
   where id = p_id;
end $$;
revoke execute on function public.aktifkan_lagi(bigint) from public, anon;
grant execute on function public.aktifkan_lagi(bigint) to authenticated;

-- ---------- (4) Daftar akun: hanya email UIB ----------
create or replace function public.cek_email_uib()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(new.email) !~ '@(uib\.edu|uib\.ac\.id)$' then
    raise exception 'Pendaftaran hanya untuk email UIB (@uib.edu / @uib.ac.id)';
  end if;
  return new;
end $$;
revoke execute on function public.cek_email_uib() from public, anon, authenticated;
grant execute on function public.cek_email_uib() to supabase_auth_admin;

drop trigger if exists t_cek_email_uib on auth.users;
create trigger t_cek_email_uib
  before insert on auth.users
  for each row execute function public.cek_email_uib();

-- ---------- (7) Update otomatis (Realtime) ----------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'uib_lnf'
  ) then
    alter publication supabase_realtime add table public.uib_lnf;
  end if;
end $$;
