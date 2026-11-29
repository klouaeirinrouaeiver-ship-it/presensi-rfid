/**
 * Service Worker — Presensi RFID Polnes
 * Strategi:
 *  - Network-First dengan timeout: HTML dokumen, API (Supabase REST / api/*)
 *  - Cache-First: Aset statis lokal (logo, kampus, gambar MK) + CDN (Supabase JS, SheetJS, Google Fonts)
 *  - BYPASS: Request auth Supabase (token refresh, session) dilewati ke browser native
 */

const CACHE_NAME = 'presensi-rfid-v2'; // bump version agar SW lama ter-update
const STATIC_ASSETS = [
  './logo-polnes.png',
  './kampus.jpg',
  './mikroprosesor.jpg',
  './Mikroprosesor.jpg',
  './rangkaian_digital.jpg',
  './Rangkaian_digital.jpg',
  './administrator_jaringan.jpg',
  './Administrator_jaringan.jpg',
  './telekomunikasi.jpg',
  './Telekomunikasi.jpg',
  './organisasi_dan_arsitektur_komputer.jpg',
  './Organisasi_dan_arsitektur_komputer.jpg',
  './pemrograman_berorientasi_obyek.jpg',
  './Pemrograman_berorientasi_obyek.jpg',
  './pemrograman_web.jpg',
  './Pemrograman_web.jpg'
];

const CDN_ORIGINS = [
  'https://cdn.jsdelivr.net',
  'https://cdn.sheetjs.com',
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com'
];

const API_ORIGINS = [
  'https://muwlrysxpuygrinrnere.supabase.co',
  'https://presensi-rfid-polnes-kelompok3.vercel.app'
];

// Helper: apakah URL termasuk origin yang diizinkan untuk Network-First API
function isApiRequest(url) {
  try {
    const u = new URL(url);
    return API_ORIGINS.some(o => u.origin === o);
  } catch {
    return false;
  }
}

// Helper: apakah request ke endpoint auth Supabase (harus bypass SW)
function isSupabaseAuthRequest(url) {
  try {
    const u = new URL(url);
    return u.origin === 'https://muwlrysxpuygrinrnere.supabase.co' &&
           u.pathname.startsWith('/auth/v1/');
  } catch {
    return false;
  }
}

// Helper: apakah URL termasuk CDN yang diizinkan untuk Cache-First
function isCdnRequest(url) {
  try {
    const u = new URL(url);
    return CDN_ORIGINS.some(o => u.origin === o);
  } catch {
    return false;
  }
}

// Helper: apakah URL aset statis lokal
function isLocalStaticAsset(url) {
  try {
    const u = new URL(url);
    return u.origin === location.origin && STATIC_ASSETS.some(a => u.pathname.endsWith(a.replace('./', '/')));
  } catch {
    return false;
  }
}

// Install: pre-cache aset statis penting (TANPA index.html)
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// Activate: bersihkan cache lama & claim client
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Fetch: routing strategi
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = request.url;

  // Hanya handle GET
  if (request.method !== 'GET') return;

  // 0) BYPASS: Supabase auth endpoints (session, token refresh, dll) — biarkan browser native handle
  if (isSupabaseAuthRequest(url)) {
    return; // tidak event.respondWith → browser lanjut ke jaringan langsung
  }

  // 1) HTML navigasi / dokumen → Network-First dengan timeout (fallback ke cache offline page)
  if (request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(networkFirstHtml(request));
    return;
  }

  // 2) API / Supabase REST → Network-First dengan timeout
  if (isApiRequest(url)) {
    event.respondWith(networkFirstApi(request));
    return;
  }

  // 3) CDN (Supabase JS, SheetJS, Google Fonts) → Cache-First
  if (isCdnRequest(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // 4) Aset statis lokal (gambar, logo, dll) → Cache-First
  if (isLocalStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Default: Network-First untuk request lain
  event.respondWith(networkFirst(request));
});

const FETCH_TIMEOUT_MS = 8000; // 8 detik timeout jaringan

function fetchWithTimeout(request, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal })
    .finally(() => clearTimeout(id));
}

/** Network-First untuk HTML (dengan fallback offline) */
async function networkFirstHtml(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetchWithTimeout(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    // Fallback minimal offline page
    return new Response(`
<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline — Presensi RFID Polnes</title>
<style>body{font-family:system-ui;padding:2rem;text-align:center;background:#071510;color:#E6F2EC}
.card{background:#0B1F18;border:1px solid #10B981;border-radius:16px;padding:2rem;max-width:400px;margin:auto}
h1{color:#10B981}</style></head>
<body><div class="card"><h1>📴 Mode Offline</h1>
<p>Aplikasi tidak dapat memuat halaman karena tidak ada koneksi internet.</p>
<p>Silakan periksa koneksi Anda dan coba lagi.</p></div></body></html>
`, { headers: { 'Content-Type': 'text/html' }, status: 503, statusText: 'Service Unavailable' });
  }
}

/** Network-First untuk API (tanpa fallback HTML offline) */
async function networkFirstApi(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetchWithTimeout(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({ error: 'Offline', message: 'Tidak ada koneksi dan tidak ada cache untuk request ini' }),
      { headers: { 'Content-Type': 'application/json' }, status: 503 });
  }
}

/** Cache-First untuk aset statis & CDN */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    // Stale-while-revalidate di background
    fetchWithTimeout(request).then(resp => {
      if (resp.ok) cache.put(request, resp.clone());
    }).catch(() => {});
    return cached;
  }
  try {
    const response = await fetchWithTimeout(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('', { status: 504, statusText: 'Gateway Timeout' });
  }
}

/** Network-First generik (fallback) */
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetchWithTimeout(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response('', { status: 504, statusText: 'Gateway Timeout' });
  }
}
