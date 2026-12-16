import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// Constants
const HARI_ARRAY = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const GAMBAR_MATKUL = [
  '/rangkaian_digital.jpg',
  '/pemrograman_web.jpg',
  '/pemrograman_berorientasi_obyek.jpg',
  '/mikroprosesor.jpg',
  '/organisasi_dan_arsitektur_komputer.jpg',
  '/administrator_jaringan.jpg',
  '/telekomunikasi.jpg'
];

let supabase = null;
let currentUser = null;
let currentAnggota = null;
let activeTab = '';
let activeRolePreview = null; // for admin preview mode
let isModalOpen = false;
let cache = {
  prodi: [],
  ruangan: [],
  anggota: [],
  kartu: [],
  matkul: [],
  presensi: [],
  ringkas: [],
  pengaturan: null
};

// UI Components: Toast
class ToastManager {
  constructor() {
    this.container = document.getElementById('toast');
    if (!this.container) {
      this.container = document.createElement('div');
      this.container.id = 'toast';
      this.container.className = 'fixed top-5 right-5 z-50 flex flex-col gap-2 pointer-events-none';
      document.body.appendChild(this.container);
    }
  }

  show(message, type = 'info') {
    const toast = document.createElement('div');
    const colors = {
      success: 'bg-emerald-950/90 border-emerald-700 text-emerald-200',
      error: 'bg-red-950/90 border-red-700 text-red-200',
      info: 'bg-slate-900/90 border-slate-700 text-slate-200'
    };
    toast.className = `max-w-sm px-4 py-3 rounded-xl shadow-2xl border text-sm font-medium pointer-events-auto transition transform translate-y-2 opacity-0 ${colors[type] || colors.info}`;
    toast.textContent = message;
    this.container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.remove('translate-y-2', 'opacity-0');
    });

    setTimeout(() => {
      toast.classList.add('translate-y-2', 'opacity-0');
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }
}

const toast = new ToastManager();

// UI Components: Modal
class ModalManager {
  constructor() {
    this.backdrop = document.getElementById('modal-backdrop');
    if (!this.backdrop) {
      this.backdrop = document.createElement('div');
      this.backdrop.id = 'modal-backdrop';
      this.backdrop.className = 'hidden fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
      this.backdrop.innerHTML = `
        <div class="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto focus:outline-none" tabindex="-1" role="dialog">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
            <h3 id="modal-title" class="text-lg font-bold text-white"></h3>
            <button type="button" id="modal-close-btn" class="text-slate-400 hover:text-white text-xl leading-none">&times;</button>
          </div>
          <div id="modal-body"></div>
        </div>
      `;
      document.body.appendChild(this.backdrop);
    }

    document.getElementById('modal-close-btn')?.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isModalOpen) {
        this.close();
      }
    });
  }

  open(title, htmlContent) {
    isModalOpen = true;
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = htmlContent;
    this.backdrop.classList.remove('hidden');
    const modalBox = this.backdrop.querySelector('div[role="dialog"]');
    if (modalBox) modalBox.focus();
  }

  close() {
    isModalOpen = false;
    this.backdrop.classList.add('hidden');
  }
}

const modal = new ModalManager();

// Helpers
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

function fmtWaktuWITA(ts) {
  if (!ts) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(new Date(ts));
}

function badgeStatus(st) {
  const map = {
    HADIR_AWAL: 'bg-cyan-950 text-cyan-300 border-cyan-800',
    TEPAT_WAKTU: 'bg-emerald-950 text-emerald-300 border-emerald-800',
    TERLAMBAT: 'bg-amber-950 text-amber-300 border-amber-800',
    IZIN: 'bg-blue-950 text-blue-300 border-blue-800',
    SAKIT: 'bg-purple-950 text-purple-300 border-purple-800',
    ALPHA: 'bg-red-950 text-red-300 border-red-800'
  };
  return `<span class="px-2 py-0.5 text-xs font-semibold rounded-md border ${map[st] || 'bg-slate-800 text-slate-300 border-slate-700'}">${esc(st)}</span>`;
}

// App Initialization
async function initApp() {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) throw new Error('Gagal memuat konfigurasi /api/config');
    const cfg = await res.json();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      throw new Error('SUPABASE_URL atau SUPABASE_ANON_KEY belum diatur di Environment Variables Vercel.');
    }

    supabase = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

    document.getElementById('btn-login-google')?.addEventListener('click', async () => {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin }
      });
      if (error) {
        showLoginError('Login Google gagal: ' + error.message);
      }
    });

    document.getElementById('btn-logout')?.addEventListener('click', async () => {
      await supabase.auth.signOut();
      window.location.reload();
    });

    const { data: { session } } = await supabase.auth.getSession();
    await handleAuthSession(session);

    supabase.auth.onAuthStateChange(async (_event, newSession) => {
      if (newSession && !currentUser) {
        await handleAuthSession(newSession);
      } else if (!newSession && currentUser) {
        window.location.reload();
      }
    });

    // Auto-Refresh Silent every 5000ms
    setInterval(() => {
      const activeEl = document.activeElement;
      const isTyping = activeEl && ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeEl.tagName);
      if (currentAnggota && currentAnggota.status_verifikasi === 'VERIFIED' && !isModalOpen && !isTyping) {
        loadRoleData(true);
      }
    }, 5000);

  } catch (err) {
    hideLoading();
    showLoginView();
    showLoginError(err.message);
  }
}

function showLoginError(msg) {
  const errBox = document.getElementById('login-error');
  if (errBox) {
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
  } else {
    toast.show(msg, 'error');
  }
}

function hideLoading() {
  document.getElementById('view-loading')?.classList.add('hidden');
}

function showLoginView() {
  hideLoading();
  document.getElementById('view-login')?.classList.remove('hidden');
  document.getElementById('view-pending')?.classList.add('hidden');
  document.getElementById('view-app')?.classList.add('hidden');
}

async function handleAuthSession(session) {
  hideLoading();
  if (!session) {
    showLoginView();
    return;
  }

  currentUser = session.user;
  document.getElementById('view-login')?.classList.add('hidden');

  let { data: prof } = await supabase.from('anggota').select('*').eq('user_id', currentUser.id).maybeSingle();
  if (!prof) {
    await new Promise(r => setTimeout(r, 1000));
    const retry = await supabase.from('anggota').select('*').eq('user_id', currentUser.id).maybeSingle();
    prof = retry.data;
  }

  if (!prof) {
    toast.show('Profil anggota tidak ditemukan. Hubungi admin.', 'error');
    return;
  }

  currentAnggota = prof;

  // Header update
  const headerUser = document.getElementById('header-user');
  if (headerUser) {
    headerUser.classList.remove('hidden');
    headerUser.classList.add('flex');
  }
  document.getElementById('hdr-nama').textContent = currentAnggota.nama;
  document.getElementById('hdr-role').textContent = `${currentAnggota.role} • ${currentAnggota.status_verifikasi}`;

  const { data: prodiList } = await supabase.from('prodi').select('*').order('id');
  cache.prodi = prodiList || [];

  if (currentAnggota.status_verifikasi !== 'VERIFIED') {
    renderPendingView();
  } else {
    setupVerifiedApp();
  }
}

// PENDING VIEW (Lengkapi Profil)
function renderPendingView() {
  document.getElementById('view-pending')?.classList.remove('hidden');
  document.getElementById('pend-nama').value = currentAnggota.nama || '';
  document.getElementById('pend-nim').value = currentAnggota.nim_nidn || '';

  const selProdi = document.getElementById('pend-prodi');
  selProdi.innerHTML = `<option value="">-- Pilih Program Studi --</option>` +
    cache.prodi.map(p => `<option value="${p.id}" ${currentAnggota.prodi_id === p.id ? 'selected' : ''}>${esc(p.kode_prodi)} - ${esc(p.nama_prodi)}</option>`).join('');
  document.getElementById('pend-kelas').value = currentAnggota.kelas || '';

  const formPending = document.getElementById('form-pending');
  formPending.onsubmit = async (e) => {
    e.preventDefault();
    const payload = {
      nama: document.getElementById('pend-nama').value.trim(),
      nim_nidn: document.getElementById('pend-nim').value.trim() || null,
      prodi_id: document.getElementById('pend-prodi').value ? Number(document.getElementById('pend-prodi').value) : null,
      kelas: document.getElementById('pend-kelas').value || null
    };

    const { error } = await supabase.from('anggota').update(payload).eq('id', currentAnggota.id);
    if (error) {
      toast.show('Gagal menyimpan profil: ' + error.message, 'error');
      return;
    }
    toast.show('Profil berhasil disimpan! Silakan temui Admin untuk verifikasi kartu RFID.');
    const { data: updated } = await supabase.from('anggota').select('*').eq('id', currentAnggota.id).single();
    if (updated) {
      currentAnggota = updated;
      if (currentAnggota.status_verifikasi === 'VERIFIED') {
        document.getElementById('view-pending').classList.add('hidden');
        setupVerifiedApp();
      }
    }
  };
}

// VERIFIED APP SHELL & TABS
function setupVerifiedApp() {
  document.getElementById('view-app')?.classList.remove('hidden');
  renderRoleTabs();
  loadRoleData(false);
}

function renderRoleTabs() {
  const roleToUse = activeRolePreview || currentAnggota.role;
  const menus = {
    mahasiswa: [
      { id: 'mhs_presensi', label: 'Riwayat' },
      { id: 'mhs_jadwal', label: 'Jadwal' },
      { id: 'kartu_saya', label: 'Kartu RFID' }
    ],
    dosen: [
      { id: 'dsn_presensi', label: 'Kehadiran' },
      { id: 'dsn_jadwal', label: 'Jadwal' },
      { id: 'kartu_saya', label: 'Kartu RFID' }
    ],
    admin: [
      { id: 'adm_presensi', label: 'Log Presensi' },
      { id: 'adm_users', label: 'Verifikasi User & RFID' },
      { id: 'adm_akademik', label: 'Akademik' }
    ]
  };

  const roleTabs = menus[roleToUse] || menus.mahasiswa;
  if (!activeTab || !roleTabs.some(t => t.id === activeTab)) {
    activeTab = roleTabs[0].id;
  }

  const navContainer = document.getElementById('role-tabs');
  let html = roleTabs.map(t => `
    <button type="button" onclick="switchTab('${t.id}')"
      class="px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
        activeTab === t.id ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
      }">${esc(t.label)}</button>
  `).join('');

  // Admin Preview Dropdown
  if (currentAnggota.role === 'admin') {
    html += `
      <div class="ml-auto flex items-center gap-2">
        <span class="text-xs text-slate-400">Preview:</span>
        <select onchange="changeAdminPreview(this.value)" class="bg-slate-900 border border-slate-700 text-xs text-white rounded-xl px-2.5 py-1.5 focus:outline-none">
          <option value="" ${!activeRolePreview ? 'selected' : ''}>Admin (Normal)</option>
          <option value="mahasiswa" ${activeRolePreview === 'mahasiswa' ? 'selected' : ''}>Mahasiswa</option>
          <option value="dosen" ${activeRolePreview === 'dosen' ? 'selected' : ''}>Dosen</option>
        </select>
      </div>
    `;
  }

  navContainer.innerHTML = html;
}

window.switchTab = function(tabId) {
  activeTab = tabId;
  renderRoleTabs();
  renderActiveTabContent();
};

window.changeAdminPreview = function(role) {
  activeRolePreview = role || null;
  activeTab = '';
  renderRoleTabs();
  loadRoleData(false);
};

// Data Fetching
async function loadRoleData(silent = false) {
  const roleToUse = activeRolePreview || currentAnggota.role;

  try {
    if (roleToUse === 'mahasiswa') {
      const [r1, r2, r3] = await Promise.all([
        supabase.from('v_presensi_ringkas').select('*').order('tanggal', { ascending: false }),
        supabase.from('mata_kuliah').select('*, ruangan(nama_ruangan), dosen:anggota(nama)').order('hari').order('jam_mulai'),
        supabase.from('kartu_rfid').select('*').eq('anggota_id', currentAnggota.id)
      ]);
      cache.ringkas = r1.data || [];
      cache.matkul = r2.data || [];
      cache.kartu = r3.data || [];
    } else if (roleToUse === 'dosen') {
      const [r1, r2, r3] = await Promise.all([
        supabase.from('v_presensi_ringkas').select('*').order('tanggal', { ascending: false }),
        supabase.from('mata_kuliah').select('*, prodi(kode_prodi), ruangan(nama_ruangan)').eq('dosen_id', currentAnggota.id).order('hari').order('jam_mulai'),
        supabase.from('kartu_rfid').select('*').eq('anggota_id', currentAnggota.id)
      ]);
      cache.ringkas = r1.data || [];
      cache.matkul = r2.data || [];
      cache.kartu = r3.data || [];
    } else if (roleToUse === 'admin') {
      const [r1, r2, r3, r4, r5, r6] = await Promise.all([
        supabase.from('presensi').select('*, anggota(nama, nim_nidn, role, kelas, prodi(kode_prodi)), mata_kuliah(nama_matkul, kelas)').order('tanggal', { ascending: false }).order('waktu_masuk', { ascending: false, nullsFirst: false }).limit(200),
        supabase.from('anggota').select('*, prodi(kode_prodi)').order('status_verifikasi', { ascending: true }).order('created_at', { ascending: false }),
        supabase.from('kartu_rfid').select('*').order('created_at', { ascending: false }),
        supabase.from('mata_kuliah').select('*, prodi(kode_prodi), ruangan(nama_ruangan), dosen:anggota(nama)').order('prodi_id').order('kelas').order('hari').order('jam_mulai'),
        supabase.from('ruangan').select('*').order('id'),
        supabase.from('pengaturan_sistem').select('*').eq('id', 1).single()
      ]);
      cache.presensi = r1.data || [];
      cache.anggota = r2.data || [];
      cache.kartu = r3.data || [];
      cache.matkul = r4.data || [];
      cache.ruangan = r5.data || [];
      cache.pengaturan = r6.data;
    }
    renderActiveTabContent();
  } catch (err) {
    if (!silent) toast.show('Gagal memuat data: ' + err.message, 'error');
  }
}

function renderActiveTabContent() {
  const container = document.getElementById('tab-content');
  if (!container) return;

  if (activeTab === 'mhs_presensi') {
    container.innerHTML = renderRingkasTable(false);
  } else if (activeTab === 'dsn_presensi') {
    container.innerHTML = renderRingkasTable(true);
  } else if (activeTab === 'mhs_jadwal' || activeTab === 'dsn_jadwal') {
    container.innerHTML = renderJadwalCards();
  } else if (activeTab === 'kartu_saya') {
    container.innerHTML = renderKartuRfidView();
  } else if (activeTab === 'adm_presensi') {
    container.innerHTML = renderAdminPresensi();
  } else if (activeTab === 'adm_users') {
    container.innerHTML = renderAdminUsers();
  } else if (activeTab === 'adm_akademik') {
    container.innerHTML = renderAdminAkademik();
  }
}

// MAHASISWA & DOSEN TAB: RIWAYAT / KEHADIRAN (Today & Yesterday only, no seconds)
function renderRingkasTable(canEdit) {
  return `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <div class="p-4 border-b border-slate-800 flex items-center justify-between">
        <div>
          <h3 class="font-bold text-white">Riwayat Kehadiran (Hari Ini &amp; Kemarin)</h3>
          <p class="text-xs text-slate-400">Menampilkan catatan kehadiran ringkas tanpa detik.</p>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-sm text-left">
          <thead class="bg-slate-950/70 text-slate-400 text-xs uppercase">
            <tr>
              <th class="px-4 py-3">Tanggal</th>
              <th class="px-4 py-3">Nama</th>
              <th class="px-4 py-3">Role</th>
              <th class="px-4 py-3">Mata Kuliah</th>
              <th class="px-4 py-3">Status</th>
              ${canEdit ? '<th class="px-4 py-3">Aksi Kehadiran</th>' : ''}
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800">
            ${cache.ringkas.length === 0 ? `<tr><td colspan="6" class="px-4 py-8 text-center text-slate-500">Belum ada data presensi.</td></tr>` :
              cache.ringkas.map(r => `
                <tr class="hover:bg-slate-800/40">
                  <td class="px-4 py-3 whitespace-nowrap">${esc(r.tanggal)}</td>
                  <td class="px-4 py-3 font-medium text-white">${esc(r.nama)} <span class="text-xs text-slate-400 block">${esc(r.nim_nidn || '')}</span></td>
                  <td class="px-4 py-3 uppercase text-xs">${esc(r.role)}</td>
                  <td class="px-4 py-3">${esc(r.nama_matkul)} <span class="text-xs text-slate-400">(${esc(r.kode_prodi)}-${esc(r.kelas)})</span></td>
                  <td class="px-4 py-3">${badgeStatus(r.status)}</td>
                  ${canEdit ? `<td class="px-4 py-3">
                    ${r.anggota_id !== currentAnggota.id && r.role === 'mahasiswa' ? `
                      <div class="flex gap-1.5">
                        <button onclick="ubahStatusPresensiAction('${r.anggota_id}', ${r.matkul_id}, '${r.tanggal}', 'IZIN')" class="px-2 py-1 text-xs bg-blue-950 hover:bg-blue-800 text-blue-200 border border-blue-800 rounded">Izin</button>
                        <button onclick="ubahStatusPresensiAction('${r.anggota_id}', ${r.matkul_id}, '${r.tanggal}', 'SAKIT')" class="px-2 py-1 text-xs bg-purple-950 hover:bg-purple-800 text-purple-200 border border-purple-800 rounded">Sakit</button>
                        <button onclick="ubahStatusPresensiAction('${r.anggota_id}', ${r.matkul_id}, '${r.tanggal}', 'ALPHA')" class="px-2 py-1 text-xs bg-red-950 hover:bg-red-800 text-red-200 border border-red-800 rounded">Alpha</button>
                      </div>
                    ` : '<span class="text-xs text-slate-500">-</span>'}
                  </td>` : ''}
                </tr>
              `).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

// JADWAL CARDS (with Unsplash fallback)
function renderJadwalCards() {
  if (cache.matkul.length === 0) {
    return `
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center text-slate-400">
        <svg class="w-12 h-12 mx-auto mb-3 opacity-40" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg>
        <p>Belum ada jadwal mata kuliah yang tersedia.</p>
      </div>`;
  }
  return `
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
      ${cache.matkul.map(m => `
        <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg flex flex-col">
          <img src="${esc(m.gambar_url || 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=600&auto=format&fit=crop&q=80')}" alt="${esc(m.nama_matkul)}" class="h-36 w-full object-cover bg-slate-800" />
          <div class="p-4 flex-1 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between text-xs text-blue-400 font-semibold mb-1">
                <span>${HARI_ARRAY[m.hari] || 'Hari'} • ${esc((m.jam_mulai || '').slice(0,5))} - ${esc((m.jam_selesai || '').slice(0,5))}</span>
                <span>Kelas ${esc(m.kelas)}</span>
              </div>
              <h4 class="font-bold text-white text-base mb-1">${esc(m.nama_matkul)}</h4>
              <p class="text-xs text-slate-400">Ruangan: ${esc(m.ruangan?.nama_ruangan || 'Belum diatur')}</p>
              ${m.dosen?.nama ? `<p class="text-xs text-slate-400">Dosen: ${esc(m.dosen.nama)}</p>` : ''}
            </div>
            <div class="mt-4 pt-3 border-t border-slate-800 text-xs text-slate-500">Toleransi keterlambatan: ${m.toleransi_menit} menit</div>
          </div>
        </div>
      `).join('')}
    </div>`;
}

// KARTU RFID SAYA (Max 3, UID monospace)
function renderKartuRfidView() {
  return `
    <div class="max-w-xl bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
      <h3 class="font-bold text-white mb-1">Kartu RFID Terdaftar (${cache.kartu.length} / 3)</h3>
      <p class="text-xs text-slate-400 mb-4">Setiap anggota maksimal memiliki 3 kartu RFID untuk presensi.</p>
      <div class="space-y-3">
        ${cache.kartu.length === 0 ? '<p class="text-sm text-slate-500 py-4">Belum ada kartu RFID yang ditautkan ke akun Anda.</p>' :
          cache.kartu.map((k, idx) => `
            <div class="flex items-center justify-between p-3.5 bg-slate-950 border border-slate-800 rounded-xl">
              <div>
                <div class="font-mono font-bold text-blue-400 text-base tracking-wider">${esc(k.uid_kartu)}</div>
                <div class="text-xs text-slate-400 mt-0.5">${esc(k.keterangan || 'Kartu RFID #' + (idx + 1))}</div>
              </div>
              <span class="px-2.5 py-1 text-xs font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800 rounded-lg">Aktif</span>
            </div>
          `).join('')}
      </div>
    </div>`;
}

// ADMIN TAB 1: LOG PRESENSI (Full presensi table with waktu_masuk/waktu_pulang to seconds, filters, sinkronisasi_alpha, ubah status)
function renderAdminPresensi() {
  return `
    <div class="space-y-4">
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xl">
        <div>
          <h3 class="font-bold text-white">Log Presensi Lengkap (Presisi Detik)</h3>
          <p class="text-xs text-slate-400">Pantau seluruh catatan masuk dan pulang seluruh civitas.</p>
        </div>
        <button onclick="aksiSinkronisasiAlpha()" class="px-4 py-2.5 bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold rounded-xl transition cursor-pointer shadow-lg shadow-amber-600/20">
          ⚡ Jalankan Sinkronisasi Alpha
        </button>
      </div>

      <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-950/70 text-slate-400 text-xs uppercase">
              <tr>
                <th class="px-4 py-3">Tanggal</th>
                <th class="px-4 py-3">Nama &amp; NIM/NIDN</th>
                <th class="px-4 py-3">Role / Kelas</th>
                <th class="px-4 py-3">Mata Kuliah</th>
                <th class="px-4 py-3">Masuk (Detik)</th>
                <th class="px-4 py-3">Pulang (Detik)</th>
                <th class="px-4 py-3">Status</th>
                <th class="px-4 py-3">Ubah Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800">
              ${cache.presensi.length === 0 ? `<tr><td colspan="8" class="px-4 py-8 text-center text-slate-500">Belum ada log presensi tercatat.</td></tr>` :
                cache.presensi.map(p => `
                  <tr class="hover:bg-slate-800/40">
                    <td class="px-4 py-3 whitespace-nowrap">${esc(p.tanggal)}</td>
                    <td class="px-4 py-3 font-medium text-white">${esc(p.anggota?.nama)} <span class="text-xs text-slate-400 block">${esc(p.anggota?.nim_nidn || '-')}</span></td>
                    <td class="px-4 py-3 text-xs uppercase">${esc(p.anggota?.role)} • ${esc(p.anggota?.prodi?.kode_prodi || '-')} ${esc(p.anggota?.kelas || '')}</td>
                    <td class="px-4 py-3">${esc(p.mata_kuliah?.nama_matkul)}</td>
                    <td class="px-4 py-3 font-mono text-xs text-emerald-400">${fmtWaktuWITA(p.waktu_masuk)}</td>
                    <td class="px-4 py-3 font-mono text-xs text-blue-400">${fmtWaktuWITA(p.waktu_pulang)}</td>
                    <td class="px-4 py-3">${badgeStatus(p.status)}</td>
                    <td class="px-4 py-3">
                      ${p.anggota_id !== currentAnggota.id ? `
                        <select onchange="if(this.value) ubahStatusPresensiAction('${p.anggota_id}', ${p.matkul_id}, '${p.tanggal}', this.value)" class="bg-slate-950 border border-slate-700 text-xs rounded-lg px-2 py-1 text-slate-200 focus:outline-none">
                          <option value="">-- Ubah --</option>
                          <option value="HADIR_AWAL">HADIR_AWAL</option>
                          <option value="TEPAT_WAKTU">TEPAT_WAKTU</option>
                          <option value="TERLAMBAT">TERLAMBAT</option>
                          <option value="IZIN">IZIN</option>
                          <option value="SAKIT">SAKIT</option>
                          <option value="ALPHA">ALPHA</option>
                        </select>
                      ` : '<span class="text-xs text-slate-500">-</span>'}
                    </td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;
}

// ADMIN TAB 2: VERIFIKASI USER & RFID (Opsi A, Opsi B, hapus_anggota_palsu, custom confirmation modal)
function renderAdminUsers() {
  const mode = cache.pengaturan?.mode_scan || 'PRESENSI';
  const targetUser = cache.anggota.find(a => a.id === cache.pengaturan?.target_anggota_id);
  const kartuBebas = cache.kartu.filter(k => !k.anggota_id);

  return `
    <div class="space-y-6">
      <!-- Mode Control Panel -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div>
          <div class="text-xs text-slate-400 uppercase font-semibold">Mode Scan Hardware RFID</div>
          <div class="text-base font-bold text-white mt-0.5">
            ${mode === 'PRESENSI' ? '🟢 Mode Presensi Normal' :
              mode === 'REGISTER_TARGET' ? `🔵 Opsi A: Menunggu Tap Kartu untuk <span class="text-blue-400">${esc(targetUser?.nama || 'User')}</span>` :
              '🟣 Opsi B: Mode Bebas Tap Kartu Baru'}
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button onclick="setModeScan('REGISTER_BEBAS', null)" class="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded-xl transition cursor-pointer shadow-lg shadow-purple-600/20">
            + Aktifkan Opsi B (Bebas Tap Kartu)
          </button>
          ${mode !== 'PRESENSI' ? `
            <button onclick="setModeScan('PRESENSI', null)" class="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold rounded-xl transition cursor-pointer">
              Kembali ke Mode Presensi
            </button>` : ''}
        </div>
      </div>

      <!-- Kartu Bebas (Opsi B) Unassigned List -->
      ${kartuBebas.length > 0 ? `
        <div class="bg-purple-950/40 border border-purple-700/60 rounded-2xl p-5 shadow-xl">
          <h4 class="font-bold text-purple-300 text-sm mb-3">Kartu RFID Baru Terdeteksi (${kartuBebas.length}) — Tautkan ke Pengguna:</h4>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            ${kartuBebas.map(k => `
              <div class="bg-slate-900 border border-slate-800 p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <span class="font-mono font-bold text-purple-300 text-sm">${esc(k.uid_kartu)}</span>
                <div class="flex items-center gap-2">
                  <select id="assign-${k.id}" class="bg-slate-950 border border-slate-700 text-xs rounded-lg px-2.5 py-1.5 text-white max-w-[180px] focus:outline-none">
                    <option value="">-- Pilih User --</option>
                    ${cache.anggota.map(a => `<option value="${a.id}">${esc(a.nama)} (${esc(a.nim_nidn || a.email)})</option>`).join('')}
                  </select>
                  <button onclick="tautkanKartuBebasAction('${k.id}')" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg">Tautkan</button>
                  <button onclick="hapusKartuAction('${k.id}')" class="px-2.5 py-1.5 bg-red-950 hover:bg-red-800 text-red-200 text-xs rounded-lg">Hapus</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>` : ''}

      <!-- Anggota Table -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div class="p-4 border-b border-slate-800">
          <h3 class="font-bold text-white">Verifikasi Pengguna &amp; Kartu RFID</h3>
          <p class="text-xs text-slate-400">Periksa kecocokan data civitas sebelum memberikan status VERIFIED.</p>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-950/70 text-slate-400 text-xs uppercase">
              <tr>
                <th class="px-4 py-3">Nama &amp; Email</th>
                <th class="px-4 py-3">NIM/NIDN &amp; Akademik</th>
                <th class="px-4 py-3">Kartu RFID (Maks 3)</th>
                <th class="px-4 py-3">Status</th>
                <th class="px-4 py-3">Aksi Admin</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800">
              ${cache.anggota.map(u => {
                const userCards = cache.kartu.filter(k => k.anggota_id === u.id);
                return `
                  <tr class="hover:bg-slate-800/40">
                    <td class="px-4 py-3">
                      <div class="font-bold text-white">${esc(u.nama)}</div>
                      <div class="text-xs text-slate-400">${esc(u.email)}</div>
                      <span class="inline-block mt-1 px-2 py-0.5 text-[11px] uppercase font-semibold rounded bg-slate-800 text-blue-300">${esc(u.role)}</span>
                    </td>
                    <td class="px-4 py-3 text-xs">
                      <div class="text-white font-mono">${esc(u.nim_nidn || 'Belum diisi')}</div>
                      <div class="text-slate-400 mt-0.5">Prodi: ${esc(u.prodi?.kode_prodi || '-')} | Kelas: ${esc(u.kelas || '-')}</div>
                    </td>
                    <td class="px-4 py-3">
                      <div class="space-y-1">
                        ${userCards.map(c => `
                          <div class="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-700 px-2 py-0.5 rounded text-xs font-mono text-emerald-300 mr-1">
                            <span>${esc(c.uid_kartu)}</span>
                            <button onclick="hapusKartuAction('${c.id}')" class="text-red-400 hover:text-red-300 font-bold" title="Hapus Kartu">&times;</button>
                          </div>
                        `).join('') || '<span class="text-xs text-slate-500">0 Kartu</span>'}
                      </div>
                      ${userCards.length < 3 ? `
                        <button onclick="setModeScan('REGISTER_TARGET', '${u.id}')" class="mt-1.5 px-2.5 py-1 bg-blue-950 hover:bg-blue-800 border border-blue-700 text-blue-200 text-xs rounded-lg cursor-pointer">
                          📡 Opsi A: Scan Kartu
                        </button>` : ''}
                    </td>
                    <td class="px-4 py-3">
                      <span class="px-2.5 py-1 text-xs font-bold rounded-full ${
                        u.status_verifikasi === 'VERIFIED' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-amber-950 text-amber-300 border border-amber-800'
                      }">${esc(u.status_verifikasi)}</span>
                    </td>
                    <td class="px-4 py-3">
                      <div class="flex flex-wrap gap-1.5">
                        <button onclick="openEditUserModal('${u.id}')" class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-white text-xs rounded-lg">Edit</button>
                        ${u.status_verifikasi === 'PENDING' ? `
                          <button onclick="openVerificationModal('${u.id}')" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg shadow-lg shadow-emerald-600/20">
                            ✔ Verifikasi
                          </button>` : ''}
                        ${u.role !== 'admin' ? `
                          <button onclick="hapusAnggotaPalsuAction('${u.id}', '${esc(u.nama)}')" class="px-2.5 py-1 bg-red-950 hover:bg-red-800 text-red-200 text-xs rounded-lg">
                            Hapus
                          </button>` : ''}
                      </div>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;
}

// ADMIN TAB 3: AKADEMIK (CRUD prodi, ruangan, mata_kuliah, terapkan_paket_matkul RPC)
function renderAdminAkademik() {
  return `
    <div class="space-y-6">
      <!-- Paket Matkul Otomatis -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-end justify-between gap-4 shadow-xl">
        <div>
          <h3 class="font-bold text-white">Terapkan Paket 7 Mata Kuliah Otomatis</h3>
          <p class="text-xs text-slate-400">Generate 7 mata kuliah standar secara instan untuk prodi &amp; kelas tertentu.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <select id="pkg-prodi" class="bg-slate-950 border border-slate-700 text-xs rounded-xl px-3 py-2 text-white focus:outline-none">
            ${cache.prodi.map(p => `<option value="${p.id}">${esc(p.kode_prodi)} - ${esc(p.nama_prodi)}</option>`).join('')}
          </select>
          <select id="pkg-kelas" class="bg-slate-950 border border-slate-700 text-xs rounded-xl px-3 py-2 text-white focus:outline-none">
            <option value="A">Kelas A</option>
            <option value="B">Kelas B</option>
            <option value="C">Kelas C</option>
          </select>
          <button onclick="terapkanPaketAction()" class="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl transition cursor-pointer shadow-lg shadow-blue-600/20">
            Terapkan Paket
          </button>
        </div>
      </div>

      <!-- Jadwal Mata Kuliah Table -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div class="p-4 border-b border-slate-800 flex items-center justify-between">
          <h3 class="font-bold text-white">Daftar Mata Kuliah (${cache.matkul.length})</h3>
          <button onclick="openMatkulModal(null)" class="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition cursor-pointer shadow-lg shadow-emerald-600/20">
            + Tambah Mata Kuliah
          </button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-950/70 text-slate-400 text-xs uppercase">
              <tr>
                <th class="px-4 py-3">Prodi / Kelas</th>
                <th class="px-4 py-3">Mata Kuliah</th>
                <th class="px-4 py-3">Hari &amp; Jam</th>
                <th class="px-4 py-3">Dosen Pengampu</th>
                <th class="px-4 py-3">Ruangan</th>
                <th class="px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800">
              ${cache.matkul.map(m => `
                <tr class="hover:bg-slate-800/40">
                  <td class="px-4 py-3 font-bold text-blue-400">${esc(m.prodi?.kode_prodi)} - ${esc(m.kelas)}</td>
                  <td class="px-4 py-3 font-medium text-white">${esc(m.nama_matkul)}</td>
                  <td class="px-4 py-3 text-xs">${HARI_ARRAY[m.hari] || 'Hari'}, ${esc((m.jam_mulai || '').slice(0,5))} - ${esc((m.jam_selesai || '').slice(0,5))} <span class="text-slate-400">(Tol: ${m.toleransi_menit}m)</span></td>
                  <td class="px-4 py-3 text-xs">${esc(m.dosen?.nama || '⚠️ Belum dipilih')}</td>
                  <td class="px-4 py-3 text-xs">${esc(m.ruangan?.nama_ruangan || '-')}</td>
                  <td class="px-4 py-3 flex gap-1.5">
                    <button onclick="openMatkulModal(${m.id})" class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-white text-xs rounded-lg">Edit</button>
                    <button onclick="hapusMatkulAction(${m.id})" class="px-2.5 py-1 bg-red-950 hover:bg-red-800 text-red-200 text-xs rounded-lg">Hapus</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Prodi & Ruangan Master -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
          <div class="flex items-center justify-between mb-3">
            <h4 class="font-bold text-white">Master Program Studi</h4>
            <button onclick="openProdiModal(null)" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-lg">+ Prodi</button>
          </div>
          <div class="space-y-2">
            ${cache.prodi.map(p => `
              <div class="flex items-center justify-between p-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs">
                <div><strong class="text-blue-400">${esc(p.kode_prodi)}</strong> — ${esc(p.nama_prodi)}</div>
                <div class="flex gap-1">
                  <button onclick="openProdiModal(${p.id})" class="px-2 py-1 bg-slate-800 rounded">Edit</button>
                  <button onclick="hapusProdiAction(${p.id})" class="px-2 py-1 bg-red-950 text-red-300 rounded">Hapus</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
          <div class="flex items-center justify-between mb-3">
            <h4 class="font-bold text-white">Master Ruangan</h4>
            <button onclick="openRuanganModal(null)" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-lg">+ Ruangan</button>
          </div>
          <div class="space-y-2">
            ${cache.ruangan.map(r => `
              <div class="flex items-center justify-between p-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs">
                <div><strong class="text-emerald-400">${esc(r.kode_ruangan)}</strong> — ${esc(r.nama_ruangan)}</div>
                <div class="flex gap-1">
                  <button onclick="openRuanganModal(${r.id})" class="px-2 py-1 bg-slate-800 rounded">Edit</button>
                  <button onclick="hapusRuanganAction(${r.id})" class="px-2 py-1 bg-red-950 text-red-300 rounded">Hapus</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </div>`;
}

// Action Handlers & RPC Wrappers
window.ubahStatusPresensiAction = async function(anggotaId, matkulId, tanggal, status) {
  const { error } = await supabase.rpc('ubah_status_presensi', {
    p_anggota_id: anggotaId,
    p_matkul_id: matkulId,
    p_tanggal: tanggal,
    p_status: status,
    p_catatan: 'Diubah manual via web portal'
  });
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show('Status presensi berhasil diubah ke ' + status);
  loadRoleData(true);
};

window.aksiSinkronisasiAlpha = async function() {
  const { data, error } = await supabase.rpc('sinkronisasi_alpha');
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show(`Sinkronisasi selesai: ${data} record ALPHA ditambahkan.`);
  loadRoleData(true);
};

window.setModeScan = async function(mode, targetAnggotaId) {
  const { error } = await supabase.from('pengaturan_sistem').update({
    mode_scan: mode,
    target_anggota_id: targetAnggotaId
  }).eq('id', 1);
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show('Mode scan alat RFID diperbarui ke ' + mode);
  loadRoleData(true);
};

window.tautkanKartuBebasAction = async function(cardId) {
  const selectEl = document.getElementById('assign-' + cardId);
  const anggotaId = selectEl ? selectEl.value : '';
  if (!anggotaId) {
    toast.show('Pilih pemilik kartu terlebih dahulu.', 'error');
    return;
  }
  const { error } = await supabase.from('kartu_rfid').update({ anggota_id: anggotaId }).eq('id', cardId);
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show('Kartu RFID berhasil ditautkan.');
  loadRoleData(true);
};

window.hapusKartuAction = async function(cardId) {
  if (!confirm('Hapus kartu RFID ini?')) return;
  const { error } = await supabase.from('kartu_rfid').delete().eq('id', cardId);
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show('Kartu RFID berhasil dihapus.');
  loadRoleData(true);
};

window.hapusAnggotaPalsuAction = async function(id, nama) {
  if (!confirm(`Hapus permanen akun "${nama}" beserta data login & kartunya?`)) return;
  const { error } = await supabase.rpc('hapus_anggota_palsu', { p_anggota_id: id });
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show('Akun berhasil dihapus.');
  loadRoleData(true);
};

window.openEditUserModal = function(id) {
  const u = cache.anggota.find(a => a.id === id);
  if (!u) return;

  modal.open('Edit Data Pengguna', `
    <form id="form-edit-user" class="space-y-3 text-sm">
      <div>
        <label class="block text-xs text-slate-400 mb-1">Nama Lengkap</label>
        <input id="eu-nama" value="${esc(u.nama)}" required class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none" />
      </div>
      <div>
        <label class="block text-xs text-slate-400 mb-1">NIM atau NIDN/NIP</label>
        <input id="eu-nim" value="${esc(u.nim_nidn || '')}" class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none" />
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="block text-xs text-slate-400 mb-1">Role</label>
          <select id="eu-role" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            <option value="mahasiswa" ${u.role === 'mahasiswa' ? 'selected' : ''}>Mahasiswa</option>
            <option value="dosen" ${u.role === 'dosen' ? 'selected' : ''}>Dosen</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
          </select>
        </div>
        <div>
          <label class="block text-xs text-slate-400 mb-1">Prodi</label>
          <select id="eu-prodi" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            <option value="">-</option>
            ${cache.prodi.map(p => `<option value="${p.id}" ${u.prodi_id === p.id ? 'selected' : ''}>${esc(p.kode_prodi)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs text-slate-400 mb-1">Kelas</label>
          <select id="eu-kelas" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            <option value="">-</option>
            <option value="A" ${u.kelas === 'A' ? 'selected' : ''}>A</option>
            <option value="B" ${u.kelas === 'B' ? 'selected' : ''}>B</option>
            <option value="C" ${u.kelas === 'C' ? 'selected' : ''}>C</option>
          </select>
        </div>
      </div>
      <button type="submit" class="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl mt-3 transition">Simpan Perubahan</button>
    </form>
  `);

  document.getElementById('form-edit-user').onsubmit = async (e) => {
    e.preventDefault();
    const payload = {
      nama: document.getElementById('eu-nama').value.trim(),
      nim_nidn: document.getElementById('eu-nim').value.trim() || null,
      role: document.getElementById('eu-role').value,
      prodi_id: document.getElementById('eu-prodi').value ? Number(document.getElementById('eu-prodi').value) : null,
      kelas: document.getElementById('eu-kelas').value || null
    };

    const { error } = await supabase.from('anggota').update(payload).eq('id', id);
    if (error) {
      toast.show(error.message, 'error');
      return;
    }
    modal.close();
    toast.show('Data pengguna berhasil diperbarui.');
    loadRoleData(true);
  };
};

// Custom Confirmation Modal before setting status_verifikasi = 'VERIFIED'
window.openVerificationModal = function(id) {
  const u = cache.anggota.find(a => a.id === id);
  const cards = cache.kartu.filter(k => k.anggota_id === id);
  if (!u) return;

  modal.open('Konfirmasi Verifikasi Akun', `
    <div class="space-y-4 text-sm">
      <div class="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2 text-xs">
        <div><span class="text-slate-400">Nama:</span> <strong class="text-white">${esc(u.nama)}</strong></div>
        <div><span class="text-slate-400">Email:</span> <span class="text-slate-200">${esc(u.email)}</span></div>
        <div><span class="text-slate-400">NIM/NIDN:</span> <strong class="text-white">${esc(u.nim_nidn || '⚠️ BELUM DIISI')}</strong></div>
        <div><span class="text-slate-400">Role / Prodi / Kelas:</span> <strong class="text-blue-400 uppercase">${esc(u.role)} • ${esc(u.prodi?.kode_prodi || '-')} ${esc(u.kelas || '')}</strong></div>
        <div><span class="text-slate-400">Kartu RFID:</span> <strong class="text-emerald-400 font-mono">${cards.map(c => c.uid_kartu).join(', ') || '⚠️ BELUM ADA KARTU'}</strong></div>
      </div>
      <p class="font-bold text-amber-300 text-center text-sm">Apakah data mahasiswa/dosen ini sudah benar?</p>
      <div class="grid grid-cols-2 gap-3 pt-2">
        <button type="button" onclick="modal.close(); openEditUserModal('${id}')" class="py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-xl text-xs transition">Edit Dulu</button>
        <button type="button" onclick="confirmVerificationFinal('${id}')" class="py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition shadow-lg shadow-emerald-600/20">Ya, Verifikasi Akun</button>
      </div>
    </div>
  `);
};

window.confirmVerificationFinal = async function(id) {
  const { error } = await supabase.from('anggota').update({ status_verifikasi: 'VERIFIED' }).eq('id', id);
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  modal.close();
  toast.show('Akun berhasil diverifikasi!');
  loadRoleData(true);
};

window.terapkanPaketAction = async function() {
  const prodiId = Number(document.getElementById('pkg-prodi').value);
  const kelas = document.getElementById('pkg-kelas').value;
  const { data, error } = await supabase.rpc('terapkan_paket_matkul', { p_prodi_id: prodiId, p_kelas: kelas });
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show(`${data} mata kuliah paket berhasil diterapkan.`);
  loadRoleData(true);
};

window.openMatkulModal = function(id) {
  const m = id ? cache.matkul.find(x => x.id === id) : {};
  const dosenList = cache.anggota.filter(a => a.role === 'dosen');

  modal.open(id ? 'Edit Mata Kuliah' : 'Tambah Mata Kuliah', `
    <form id="form-matkul" class="space-y-3 text-sm">
      <div>
        <label class="block text-xs text-slate-400 mb-1">Nama Mata Kuliah</label>
        <input id="mk-nama" value="${esc(m.nama_matkul || '')}" required class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-xs text-slate-400 mb-1">Prodi</label>
          <select id="mk-prodi" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            ${cache.prodi.map(p => `<option value="${p.id}" ${m.prodi_id === p.id ? 'selected' : ''}>${esc(p.kode_prodi)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs text-slate-400 mb-1">Kelas</label>
          <select id="mk-kelas" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            <option value="A" ${m.kelas === 'A' ? 'selected' : ''}>A</option>
            <option value="B" ${m.kelas === 'B' ? 'selected' : ''}>B</option>
            <option value="C" ${m.kelas === 'C' ? 'selected' : ''}>C</option>
          </select>
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="block text-xs text-slate-400 mb-1">Hari</label>
          <select id="mk-hari" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            ${[1,2,3,4,5,6,7].map(h => `<option value="${h}" ${m.hari === h ? 'selected' : ''}>${HARI_ARRAY[h]}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs text-slate-400 mb-1">Jam Mulai</label>
          <input id="mk-mulai" type="time" value="${esc((m.jam_mulai || '08:00').slice(0,5))}" required class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none" />
        </div>
        <div>
          <label class="block text-xs text-slate-400 mb-1">Jam Selesai</label>
          <input id="mk-selesai" type="time" value="${esc((m.jam_selesai || '10:30').slice(0,5))}" required class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none" />
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-xs text-slate-400 mb-1">Dosen Pengampu</label>
          <select id="mk-dosen" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            <option value="">-- Pilih Dosen --</option>
            ${dosenList.map(d => `<option value="${d.id}" ${m.dosen_id === d.id ? 'selected' : ''}>${esc(d.nama)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs text-slate-400 mb-1">Ruangan</label>
          <select id="mk-ruang" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            <option value="">-- Pilih Ruangan --</option>
            ${cache.ruangan.map(r => `<option value="${r.id}" ${m.ruangan_id === r.id ? 'selected' : ''}>${esc(r.nama_ruangan)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-xs text-slate-400 mb-1">Toleransi (Menit)</label>
          <input id="mk-tol" type="number" value="${m.toleransi_menit ?? 15}" required class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none" />
        </div>
        <div>
          <label class="block text-xs text-slate-400 mb-1">Cover Gambar</label>
          <select id="mk-img" class="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none">
            ${GAMBAR_MATKUL.map(g => `<option value="${g}" ${m.gambar_url === g ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </div>
      </div>
      <button type="submit" class="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl mt-3 transition">Simpan Mata Kuliah</button>
    </form>
  `);

  document.getElementById('form-matkul').onsubmit = async (e) => {
    e.preventDefault();
    const payload = {
      nama_matkul: document.getElementById('mk-nama').value.trim(),
      prodi_id: Number(document.getElementById('mk-prodi').value),
      kelas: document.getElementById('mk-kelas').value,
      hari: Number(document.getElementById('mk-hari').value),
      jam_mulai: document.getElementById('mk-mulai').value,
      jam_selesai: document.getElementById('mk-selesai').value,
      dosen_id: document.getElementById('mk-dosen').value || null,
      ruangan_id: document.getElementById('mk-ruang').value ? Number(document.getElementById('mk-ruang').value) : null,
      toleransi_menit: Number(document.getElementById('mk-tol').value),
      gambar_url: document.getElementById('mk-img').value
    };

    const query = id ? supabase.from('mata_kuliah').update(payload).eq('id', id) : supabase.from('mata_kuliah').insert(payload);
    const { error } = await query;
    if (error) {
      toast.show(error.message, 'error');
      return;
    }
    modal.close();
    toast.show('Mata kuliah berhasil disimpan.');
    loadRoleData(true);
  };
};

window.hapusMatkulAction = async function(id) {
  if (!confirm('Hapus mata kuliah ini?')) return;
  const { error } = await supabase.from('mata_kuliah').delete().eq('id', id);
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show('Mata kuliah dihapus.');
  loadRoleData(true);
};

window.openProdiModal = function(id) {
  const p = id ? cache.prodi.find(x => x.id === id) : {};
  modal.open(id ? 'Edit Prodi' : 'Tambah Prodi', `
    <form id="form-prodi" class="space-y-3 text-sm">
      <div>
        <label class="block text-xs text-slate-400 mb-1">Kode Prodi (Cth: TRK)</label>
        <input id="pr-kode" value="${esc(p.kode_prodi || '')}" required class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white uppercase focus:outline-none" />
      </div>
      <div>
        <label class="block text-xs text-slate-400 mb-1">Nama Program Studi</label>
        <input id="pr-nama" value="${esc(p.nama_prodi || '')}" required class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none" />
      </div>
      <button type="submit" class="w-full py-2.5 bg-blue-600 text-white font-bold rounded-xl mt-3">Simpan Prodi</button>
    </form>
  `);
  document.getElementById('form-prodi').onsubmit = async (e) => {
    e.preventDefault();
    const payload = {
      kode_prodi: document.getElementById('pr-kode').value.trim().toUpperCase(),
      nama_prodi: document.getElementById('pr-nama').value.trim()
    };
    const q = id ? supabase.from('prodi').update(payload).eq('id', id) : supabase.from('prodi').insert(payload);
    const { error } = await q;
    if (error) {
      toast.show(error.message, 'error');
      return;
    }
    modal.close();
    toast.show('Prodi disimpan.');
    loadRoleData(true);
  };
};

window.hapusProdiAction = async function(id) {
  if (!confirm('Hapus prodi ini?')) return;
  const { error } = await supabase.from('prodi').delete().eq('id', id);
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show('Prodi dihapus.');
  loadRoleData(true);
};

window.openRuanganModal = function(id) {
  const r = id ? cache.ruangan.find(x => x.id === id) : {};
  modal.open(id ? 'Edit Ruangan' : 'Tambah Ruangan', `
    <form id="form-ruang" class="space-y-3 text-sm">
      <div>
        <label class="block text-xs text-slate-400 mb-1">Kode Ruangan</label>
        <input id="rg-kode" value="${esc(r.kode_ruangan || '')}" required class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white uppercase focus:outline-none" />
      </div>
      <div>
        <label class="block text-xs text-slate-400 mb-1">Nama Ruangan</label>
        <input id="rg-nama" value="${esc(r.nama_ruangan || '')}" required class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white focus:outline-none" />
      </div>
      <button type="submit" class="w-full py-2.5 bg-blue-600 text-white font-bold rounded-xl mt-3">Simpan Ruangan</button>
    </form>
  `);
  document.getElementById('form-ruang').onsubmit = async (e) => {
    e.preventDefault();
    const payload = {
      kode_ruangan: document.getElementById('rg-kode').value.trim().toUpperCase(),
      nama_ruangan: document.getElementById('rg-nama').value.trim()
    };
    const q = id ? supabase.from('ruangan').update(payload).eq('id', id) : supabase.from('ruangan').insert(payload);
    const { error } = await q;
    if (error) {
      toast.show(error.message, 'error');
      return;
    }
    modal.close();
    toast.show('Ruangan disimpan.');
    loadRoleData(true);
  };
};

window.hapusRuanganAction = async function(id) {
  if (!confirm('Hapus ruangan ini?')) return;
  const { error } = await supabase.from('ruangan').delete().eq('id', id);
  if (error) {
    toast.show(error.message, 'error');
    return;
  }
  toast.show('Ruangan dihapus.');
  loadRoleData(true);
};

// Start app on DOM load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
