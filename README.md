# UIB L&F: Lost & Found Portal for Universitas Internasional Batam

A web app where students at Universitas Internasional Batam (UIB) can report **lost** or **found** items on campus, search a shared catalog, contact the reporter on WhatsApp, and record when an item has been claimed.

**Live demo:** https://uib-lnf.netlify.app (sign-in needs a campus email)

![HTML](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white) ![CSS](https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white) ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black) ![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?logo=supabase&logoColor=white) ![Netlify](https://img.shields.io/badge/Netlify-00C7B7?logo=netlify&logoColor=white)

## What it does
- **Campus accounts:** sign up, sign in and reset password. Only `@uib.edu` / `@uib.ac.id` emails are accepted, checked in the browser and again in the database.
- **Catalog:** keyword search, filters by type and category, sorting, load more, item details and sharing.
- **Report an item:** optional photo that is compressed automatically before upload (kept under 2 MB).
- **Possible matches:** while you report a lost item, the app suggests similar found items (and the other way round) with a match score.
- **Live updates:** the catalog refreshes by itself when reports are added or changed (Supabase Realtime).
- **My Reports:** a page to see and manage your own reports, including editing and replacing the photo.
- **Claims and archive:** the picker's name and student ID are recorded and the item moves to the archive.
- **Admin dashboard:** totals, claim rate, average time to claim, charts by month and category, top locations, CSV export.
- Light and dark mode.

## Tech stack
| Part | Used |
|---|---|
| Frontend | Plain HTML, CSS and JavaScript (no framework), Lucide icons |
| Backend and database | Supabase: PostgreSQL, Auth, Storage, Realtime |
| Security | Row Level Security policies and database triggers |
| Hosting | Netlify, deployed from the `main` branch |

## Security in short
- Everyone signed in can read reports; only the owner or an admin can edit or delete them, with a limit of 5 reports per day.
- Picker details (`klaim_barang`) are readable only by the report owner and admins.
- Photos are public to view, but users can only upload, replace or delete files in their own folder.
- All database changes live in [`supabase/migrations`](supabase/migrations).

## Project structure
```
index.html             pages and forms
style.css              styling, including dark mode
app.js                 app logic and Supabase calls
supabase/migrations/   database changes (SQL)
tests/                 automated tests with a fake Supabase (never touches real data)
```

## Run the tests
```
cd tests
npm install
npm test
```

---

## Bahasa Indonesia

Web untuk melaporkan barang **hilang** atau **ditemukan** di kampus UIB, mencari di katalog, menghubungi pelapor lewat WhatsApp, dan mencatat klaim ke arsip.

**Live:** https://uib-lnf.netlify.app

### Teknologi
| Bagian | Dipakai |
|---|---|
| Frontend | HTML, CSS, JavaScript murni (tanpa framework), ikon Lucide |
| Backend & database | Supabase (PostgreSQL, Auth, Storage, Realtime) |
| Hosting | Netlify (deploy otomatis dari GitHub branch `main`) |

### Fitur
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

### Keamanan (Row Level Security Supabase)
| Data | Siapa yang boleh |
|---|---|
| Laporan (`uib_lnf`) | Semua user login boleh baca. Tambah atas nama sendiri. Ubah/hapus hanya pemilik atau admin. Maks 5 laporan/hari. |
| Data pengambil (`klaim_barang`) | **Hanya pemilik laporan dan admin** yang bisa baca. Dicatat lewat fungsi `klaim_laporan` dalam satu transaksi. |
| Foto (`foto_barang`) | Publik bisa lihat. Upload hanya ke folder milik sendiri. Ganti/hapus hanya pemilik foto atau admin. |
| Pendaftaran akun | Trigger database menolak email selain `@uib.edu` / `@uib.ac.id`. |

Semua perubahan database ada di folder [`supabase/migrations`](supabase/migrations).

### Struktur file
```
index.html   halaman & form
style.css    tampilan (termasuk mode gelap)
app.js       logika web + koneksi Supabase
supabase/migrations/   perubahan database (SQL)
tests/       uji otomatis (Supabase tiruan, tidak menyentuh data asli)
```

### Menjalankan uji
```
cd tests
npm install
npm test
```
