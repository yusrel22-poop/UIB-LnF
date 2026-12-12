# UIB L&F — Portal Lost & Found Universitas Internasional Batam

Web untuk melaporkan barang **hilang** atau **ditemukan** di kampus UIB, mencari di katalog, menghubungi pelapor lewat WhatsApp, dan mencatat klaim ke arsip.

**Live:** https://uib-lnf.netlify.app

## Teknologi
| Bagian | Dipakai |
|---|---|
| Frontend | HTML, CSS, JavaScript murni (tanpa framework), ikon Lucide |
| Backend & database | Supabase (PostgreSQL, Auth, Storage, Realtime) |
| Hosting | Netlify (deploy otomatis dari GitHub branch `main`) |

## Fitur
- **Akun kampus:** daftar, masuk, dan lupa password. Hanya email `@uib.edu` / `@uib.ac.id` (dicek di web **dan** di database).
- **Katalog:** cari kata kunci, filter jenis & kategori, urutkan, muat lebih banyak, detail barang, bagikan.
- **Lapor barang:** foto opsional yang **dikompres otomatis** (bertahap sampai di bawah 2 MB).
- **Saran barang cocok:** saat mengisi laporan kehilangan, web menampilkan barang temuan yang mirip (dan sebaliknya), lengkap dengan persentase kecocokan.
- **Update otomatis (Realtime):** katalog berubah sendiri saat ada laporan baru/berubah, tanpa refresh. Ada indikator **Live**.
- **Laporan Saya:** halaman khusus untuk melihat dan mengelola laporan sendiri.
- **Klaim & arsip:** nama dan NPM pengambil dicatat, barang pindah ke Arsip Selesai.
- **Edit laporan + ganti foto:** foto lama otomatis dihapus dari penyimpanan.
- **Dashboard admin:** total laporan, tingkat berhasil diklaim, rata-rata waktu klaim, grafik per bulan, per kategori, lokasi tersering, dan **export CSV**.
- Mode gelap/terang.

## Keamanan (Row Level Security Supabase)
| Data | Siapa yang boleh |
|---|---|
| Laporan (`uib_lnf`) | Semua user login boleh baca. Tambah atas nama sendiri. Ubah/hapus hanya pemilik atau admin. Maks 5 laporan/hari. |
| Data pengambil (`klaim_barang`) | **Hanya pemilik laporan dan admin** yang bisa baca. Dicatat lewat fungsi `klaim_laporan` dalam satu transaksi. |
| Foto (`foto_barang`) | Publik bisa lihat. Upload hanya ke folder milik sendiri. Ganti/hapus hanya pemilik foto atau admin. |
| Pendaftaran akun | Trigger database menolak email selain `@uib.edu` / `@uib.ac.id`. |

Semua perubahan database ada di folder [`supabase/migrations`](supabase/migrations).

## Struktur file
```
index.html   halaman & form
style.css    tampilan (termasuk mode gelap)
app.js       logika web + koneksi Supabase
supabase/migrations/   perubahan database (SQL)
tests/       uji otomatis (Supabase tiruan, tidak menyentuh data asli)
```

## Menjalankan uji
```
cd tests
npm install
npm test
```
