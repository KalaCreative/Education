# Kala Creative LMS

Website LMS (HTML statis) yang terhubung ke **Supabase** (database, login, penyimpanan file) dan di-hosting di **GitHub Pages**.

## Isi paket

| File | Untuk | Keterangan |
|---|---|---|
| `index.html` | GitHub | Website utama (sudah disambungkan ke Supabase) |
| `config.js` | GitHub | URL + publishable key Supabase (aman publik) |
| `supabase-sync.js` | GitHub | Kode penghubung website ↔ Supabase |
| `.github/workflows/pages.yml` | GitHub | Otomatis publish ke GitHub Pages |
| `.nojekyll`, `.gitignore`, `README.md` | GitHub | Pelengkap |
| `supabase/schema.sql` | **Supabase** | Dijalankan SEKALI di SQL Editor (tabel, keamanan RLS, storage) |
| `supabase/make_admin.sql` | **Supabase** | Dijalankan untuk menjadikan satu akun sebagai admin |

> Hanya 2 file SQL yang masuk ke Supabase. File lain masuk ke GitHub (folder `supabase/` ikut di-upload ke GitHub juga tidak masalah, isinya tidak rahasia).

---

## LANGKAH 1 - Siapkan Supabase (±5 menit)

1. Buka <https://supabase.com/dashboard> → pilih project Anda (`snqrvbbkjwwmeimjsdto`).
2. **SQL Editor → New query** → buka `supabase/schema.sql`, salin seluruh isinya, tempel, klik **Run**. Harus muncul "Success".
3. **Authentication → Sign In / Providers → Email**:
   - **matikan "Confirm email"** (wajib, karena login memakai username, bukan email asli),
   - simpan.
4. (Disarankan) **Authentication → Rate Limits / Attack Protection**: aktifkan CAPTCHA jika website sudah dipakai publik, agar form daftar/kontak tidak diserbu bot.

## LANGKAH 2 - Upload ke GitHub

**Cara termudah (tanpa install apa pun):**
1. Buat repository baru di GitHub, mis. `kala-lms` (Public).
2. Klik **Add file → Upload files**, ekstrak ZIP ini lalu seret **semua isi folder** (termasuk folder tersembunyi `.github`) ke halaman upload. *Pastikan folder `.github` ikut, kalau tidak, cara otomatis tidak jalan.*
3. Klik **Commit changes**.

**Atau lewat Git:**
```bash
cd kala-lms
git init -b main
git add .
git commit -m "Kala Creative LMS"
git remote add origin https://github.com/USERNAME/kala-lms.git
git push -u origin main
```

## LANGKAH 3 - Aktifkan GitHub Pages
1. Di repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Buka tab **Actions**, tunggu workflow "Deploy ke GitHub Pages" hijau (±1 menit). Kalau belum jalan, klik **Run workflow**.
3. Website aktif di `https://USERNAME.github.io/kala-lms/`.

## LANGKAH 4 - Buat akun admin pertama
1. Buka website → **Buat Akun** → isi nama, username (mis. `adminkala`), kata sandi (min. 6 karakter).
2. Di Supabase **SQL Editor**, buka `supabase/make_admin.sql`, ganti `GANTI_USERNAME` dengan username tadi, klik **Run**.
3. Di website: **Keluar**, lalu **Masuk** lagi. Anda sekarang admin.
4. Saat admin pertama kali masuk, konten contoh (kursus, agenda, FAQ, dll.) otomatis dikirim ke Supabase. Setelah itu semua perubahan lewat dashboard admin tersimpan otomatis dan **langsung terlihat oleh semua pengunjung** (tidak perlu lagi "Unduh versi terbit").
5. Menu **Pengguna** di dashboard admin dipakai untuk mengubah role (`peserta` / `trainer` / `admin`) pengguna lain.

---

## Cara kerja data

- **Publik (siapa saja bisa baca):** kursus, materi, agenda, FAQ, pengaturan situs (tabel `site_content`).
- **Hanya admin & trainer yang bisa mengubah** konten di atas.
- **Pendaftar & pesan Kontak:** siapa saja bisa mengirim, **hanya admin yang bisa membaca**. Kuota pelatihan dan pendaftar ganda dicek di server.
- **Hasil kuis & progres:** peserta hanya melihat miliknya; admin/trainer melihat semua. Leaderboard hanya menampilkan nama dan total poin.
- **E-sertifikat:** peserta hanya bisa membaca sertifikat miliknya (atau yang ditujukan ke semua peserta).
- **Gambar/PDF yang diunggah** di dashboard otomatis dipindah ke Supabase Storage (bucket `media`, maks 5 MB/file), sehingga halaman tetap ringan.
- Kata sandi **tidak** disimpan di website; dikelola Supabase Auth. Akun demo lama (`pst/trn/adm`) sudah dihapus.

## Hal yang perlu Anda ketahui (batasan jujur)
1. Materi yang diatur "tampil saja / terkunci" untuk pengunjung disembunyikan di tampilan, tetapi datanya tetap bisa dibaca lewat API publik. **Jangan taruh materi yang benar-benar rahasia** (link/PDF berbayar) di konten publik; gunakan link Google Drive dengan pembatasan akses.
2. Penilaian kuis dihitung di browser. Peserta yang paham teknis bisa mengirim nilai sendiri. Untuk ujian bernilai tinggi, nilai ulang secara manual.
3. Jika dua admin/trainer mengedit bagian konten yang sama bersamaan, yang menyimpan terakhir menang.
4. Trainer hanya mengelola kursus/materi yang `owner`-nya akun trainer itu. Konten contoh bawaan dimiliki "pemilik lama", jadi dikelola admin (atau admin menduplikasi kursus lewat akun trainer).
5. Jangan pernah menaruh **secret key / service_role key** di repo. Yang ada di `config.js` adalah *publishable key* yang memang aman untuk browser.

## Mengubah konfigurasi
Edit `config.js` bila project Supabase berganti. `EMAIL_DOMAIN` hanya domain internal untuk mengubah username menjadi email (`username@kala-lms.app`); tidak ada email yang dikirim. Jika Supabase menolak domain itu, ganti dengan domain lain (mis. milik Anda sendiri) **sebelum** ada pengguna mendaftar.

## Troubleshooting
| Gejala | Solusi |
|---|---|
| "Akun dibuat, tetapi belum bisa langsung masuk" | Matikan *Confirm email* (Langkah 1.3) |
| "Email address ... is invalid" saat daftar | Ubah `EMAIL_DOMAIN` di `config.js` |
| Website kosong / "Memuat…" lama | Cek `config.js` dan pastikan `schema.sql` sudah di-Run; lihat Console browser (F12) |
| Pendaftar tidak muncul di admin | Pastikan akun Anda role `admin` (Langkah 4) lalu Keluar-Masuk lagi |
| Upload gambar/PDF gagal | Pastikan bagian Storage di `schema.sql` ikut ter-Run dan file ≤ 5 MB |
| Halaman GitHub Pages 404 | Settings → Pages → Source harus *GitHub Actions*; cek tab Actions |
