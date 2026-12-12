-- =====================================================================
-- UIB L&F - Upgrade UAS (bagian 2)
-- Dijalankan BERSAMAAN dengan deploy web baru.
-- Memindahkan nama & NPM pengambil ke tabel klaim_barang (yang dikunci RLS),
-- lalu menghapus kolom lama di uib_lnf supaya tidak bisa dibaca semua user.
-- =====================================================================

insert into public.klaim_barang (laporan_id, nama_pengambil, npm_pengambil, dicatat_oleh, created_at)
select id,
       nama_pengambil,
       npm_pengambil,
       coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid),
       coalesce(waktu_selesai, now())
  from public.uib_lnf
 where status = 'selesai'
   and nama_pengambil is not null
   and npm_pengambil is not null
on conflict (laporan_id) do nothing;

alter table public.uib_lnf drop column if exists nama_pengambil;
alter table public.uib_lnf drop column if exists npm_pengambil;
