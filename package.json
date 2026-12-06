const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const supabase = createClient(supabaseUrl, supabaseKey);

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Bisa dibuka langsung di browser untuk cek apakah server aktif
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      message: 'API Presensi RFID v2 aktif dan siap menerima tap kartu.'
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({
      ok: false,
      code: 'METHOD_NOT_ALLOWED',
      buzzer: 2,
      lcd_line1: 'Error Server',
      lcd_line2: 'Method Invalid'
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const uid = (body.uid || req.query?.uid || '').toString().trim().toUpperCase();

    if (!uid) {
      return res.status(400).json({
        ok: false,
        code: 'EMPTY_UID',
        buzzer: 2,
        lcd_line1: 'Scan Gagal',
        lcd_line2: 'UID Kosong'
      });
    }

    const { data, error } = await supabase.rpc('proses_tap', { p_uid: uid });

    if (error) {
      console.error('Supabase RPC Error:', error);
      return res.status(500).json({
        ok: false,
        code: 'DB_ERROR',
        buzzer: 2,
        lcd_line1: 'Server Error',
        lcd_line2: 'Cek Database'
      });
    }

    return res.status(200).json(data);
  } catch (err) {
    console.error('Handler Error:', err);
    return res.status(500).json({
      ok: false,
      code: 'INTERNAL_ERROR',
      buzzer: 2,
      lcd_line1: 'Server Error',
      lcd_line2: 'Gagal Proses'
    });
  }
};