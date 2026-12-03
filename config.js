/* Konfigurasi Supabase.
   Aman ditaruh di GitHub: "publishable key" memang dirancang untuk dipakai di browser.
   JANGAN PERNAH menaruh "secret key" / "service_role key" di file ini. */
window.KALA_CONFIG = {
  SUPABASE_URL: 'https://snqrvbbkjwwmeimjsdto.supabase.co',
  SUPABASE_KEY: 'sb_publishable_yafTq_-PyjsI3z83fgNQlA_o-_6KTf5',
  /* Supabase Auth butuh email berdomain valid. Username "adm" menjadi "adm@gmail.com" (hanya label internal,
     tidak ada email yang dikirim). Domain ini harus SAMA dengan yang dipakai di create_admin.sql. */
  EMAIL_DOMAIN: 'gmail.com'
};
