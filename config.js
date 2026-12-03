/* Konfigurasi Supabase.
   Aman ditaruh di GitHub: "publishable key" memang dirancang untuk dipakai di browser.
   Keamanan data dijaga oleh Row Level Security (RLS) di supabase/schema.sql.
   JANGAN PERNAH menaruh "secret key" / "service_role key" di file ini. */
window.KALA_CONFIG = {
  SUPABASE_URL: 'https://snqrvbbkjwwmeimjsdto.supabase.co',
  SUPABASE_KEY: 'sb_publishable_yafTq_-PyjsI3z83fgNQlA_o-_6KTf5',
  /* Supabase Auth butuh email. Username diubah menjadi username@EMAIL_DOMAIN (email internal, tidak dikirimi apa pun). */
  EMAIL_DOMAIN: 'kala-lms.app'
};
