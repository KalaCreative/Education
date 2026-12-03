-- Jadikan akun tertentu sebagai ADMIN.
-- Langkah: 1) buka website, klik "Buat Akun", daftar dengan username pilihan Anda
--          2) ganti GANTI_USERNAME di bawah dengan username itu, lalu Run di SQL Editor
update public.profiles
set role = 'admin'
where lower(username) = lower('GANTI_USERNAME');

-- Cek hasilnya:
select username, name, role from public.profiles order by created_at;
