# Kala Creative LMS

Website LMS statis (GitHub Pages) + Supabase (database, login, storage).

Folder ini = isi repository GitHub. SQL untuk Supabase ada di folder `2-UNTUK-SUPABASE` (dijalankan di SQL Editor, bukan di-upload ke GitHub).

## Urutan
1. Supabase → SQL Editor: jalankan `schema.sql`, lalu `create_admin.sql`.
2. Supabase → Authentication → Sign In / Providers → Email: matikan **Confirm email**.
3. GitHub: upload semua isi folder ini (termasuk `.github`), lalu Settings → Pages → Source: **GitHub Actions**.
4. Buka website → Masuk dengan username `adm`, kata sandi `admin123`.

## Ganti kata sandi admin
Di Supabase SQL Editor:
```sql
update auth.users
set encrypted_password = extensions.crypt('KATA_SANDI_BARU', extensions.gen_salt('bf'))
where email = 'adm@gmail.com';
```

## Catatan
- `EMAIL_DOMAIN` di `config.js` harus sama dengan `v_domain` di `create_admin.sql`. Jangan diubah setelah ada pengguna.
- Admin dapat mengubah role pengguna lain di Dashboard → Pengguna.
- Materi "terkunci" hanya disembunyikan di tampilan; jangan taruh materi rahasia di konten publik. Nilai kuis dihitung di browser.
