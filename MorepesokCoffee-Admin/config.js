// Yerel geliştirme/önizleme yapılandırması.
// Vercel üzerinde /api/config serverless endpoint'i üzerinden Environment Variables otomatik okunur.
// Yalnızca herkese açık ANON key kullanın; şifre veya service_role anahtarı ASLA eklemeyin!
window.MOREPESOK_ADMIN_CONFIG = window.MOREPESOK_ADMIN_CONFIG || {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  ORDER_BASE_URL: ''
};
