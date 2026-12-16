module.exports = function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const supabaseUrl =
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    'https://muwlrysxpuygrinrnere.supabase.co';
  const supabaseAnonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';

  if (!supabaseAnonKey) {
    return res.status(500).json({
      error: 'SUPABASE_ANON_KEY belum diisi di Environment Variables Vercel.'
    });
  }

  return res.status(200).json({ supabaseUrl, supabaseAnonKey });
};