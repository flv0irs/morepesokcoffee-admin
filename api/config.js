// Vercel Serverless Function — yönetici paneli için yalnızca herkese açık yapılandırmayı döner.
// DİKKAT: service_role anahtarı veya yönetici şifreleri BURAYA ASLA EKLENMEZ.
export default function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  return res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
    orderBaseUrl: process.env.ORDER_BASE_URL || ''
  });
}
