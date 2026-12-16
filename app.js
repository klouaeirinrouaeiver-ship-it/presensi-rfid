'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const STATUS = ['HADIR_AWAL', 'TEPAT_WAKTU', 'TERLAMBAT', 'IZIN', 'SAKIT', 'ALPHA'];
const IMG = ['rangkaian_digital', 'pemrograman_web', 'pemrograman_berorientasi_obyek', 'mikroprosesor', 'organisasi_dan_arsitektur_komputer', 'administrator_jaringan', 'telekomunikasi'];
const MENU = { mahasiswa: ['Dashboard', 'Portal Saya', 'Mata Kuliah'], dosen: ['Dashboard', 'Portal Saya', 'Mata Kuliah'], admin: ['Dashboard', 'Portal Saya', 'Mata Kuliah', 'Anggota', 'Registrasi RFID', 'Log Presensi'] };

let db, me, role, page = 'Dashboard', D = {}, last = '', q = '', fRole = '', busy = false;

const toast = (msg, err) => {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4000);
};
const run = async (promise, ok) => {
  const { error } = await promise;
  if (error) toast(error.message, true); else if (ok) toast(ok);
  await load();
  return !error;
};

// Modal: mengembalikan objek isian jika disetujui, atau null jika dibatalkan.
function modal(title, body = '', yes = 'Simpan') {
  const m = $('#modal');
  m.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${body}<div class="row" style="justify-content:flex-end;margin:14px 0 0"><button class="btn ghost" value="no" formnovalidate>Batal</button><button class="btn" value="yes">${esc(yes)}</button></div></form>`;
  m.returnValue = '';
  m.showModal();
  return new Promise(res => m.onclose = () => res(m.returnValue === 'yes' ? Object.fromEntries(new FormData(m.querySelector('form'))) : null));
}

const opts = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('');
const field = (name, label, val = '', type = 'text', list) => `<label>${label}${list
  ? `<select class="input" name="${name}">${opts(list, val)}</select>`
  : `<input class="input" name="${name}" type="${type}" value="${esc(val)}" ${type === 'url' ? '' : 'required'}>`}</label>`;

const table = (head, rows) => rows.length
  ? `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
  : '<p>Belum ada data.</p>';
const tag = s => `<span class="tag ${esc(s)}">${esc(String(s ?? '-').replace('_', ' '))}</span>`;
const jam = t => !t ? '-' : String(t).includes('T') ? new Date(t).toLocaleTimeString('id-ID', { hour12: false }).replace(/\./g, ':') : String(t).slice(0, 8);
const find = (list, id) => (D[list] || []).find(x => String(x.id) === String(id));
const card = (title, inner) => `<section class="card"><h2>${title}</h2>${inner}</section>`;
const btn = (act, label, id = '', cls = '') => `<button class="btn ${cls}" data-act="${act}" data-id="${esc(id)}">${label}</button>`;
const prodiOpts = () => D.prodi.map(p => [p.id, `${p.kode_prodi} - ${p.nama_prodi}`]);
const kelasOpts = ['A', 'B', 'C'].map(k => [k, k]);

async function load() {
  if (!me) return;
  const all = (t, order = 'id') => db.from(t).select('*').order(order);
  const req = {
    me: db.from('anggota').select('*').eq('user_id', me.user_id).single(),
    prodi: all('prodi'), ruangan: all('ruangan'), matkul: all('mata_kuliah', 'hari'),
    ringkas: all('v_presensi_ringkas', 'tanggal'),
    kartu: all('kartu_rfid')
  };
  if (me.role === 'admin') Object.assign(req, {
    anggota: all('anggota', 'nama'),
    set: db.from('pengaturan_sistem').select('*').eq('id', 1).single(),
    log: db.from('presensi').select('*').order('tanggal', { ascending: false }).order('waktu_masuk', { ascending: false }).limit(500)
  });
  const keys = Object.keys(req);
  const res = await Promise.all(Object.values(req));
  res.forEach((r, i) => { if (r.error) console.warn(keys[i], r.error.message); else D[keys[i]] = r.data; });
  me = D.me || me;
  render();
}

function courses(list, crud) {
  if (!list.length) return '<p>Belum ada mata kuliah untuk ditampilkan.</p>';
  return `<div class="courses">${list.map(m => {
    const slug = String(m.nama_matkul).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    const img = m.gambar_url || (IMG.includes(slug) ? `/${slug}.jpg` : '/kampus.jpg');
    return `<article class="card course"><div class="shot" style="padding:0"><img src="${esc(img)}" alt=""></div><div><strong>${esc(m.nama_matkul)}</strong><p>${HARI[m.hari] || ''}, ${jam(m.jam_mulai).slice(0, 5)}–${jam(m.jam_selesai).slice(0, 5)}</p><p>${esc(find('prodi', m.prodi_id)?.kode_prodi)} ${esc(m.kelas)} di ${esc(find('ruangan', m.ruangan_id)?.nama_ruangan || 'ruangan belum diatur')}</p>${crud ? `<div class="row" style="margin:8px 0 0">${btn('matkul', 'Ubah', m.id, 'ghost')}${btn('del', 'Hapus', 'mata_kuliah:' + m.id, 'danger')}</div>` : ''}</div></article>`;
  }).join('')}</div>`;
}

const myCourses = () => role === 'admin' ? D.matkul : D.matkul.filter(m => me.role !== 'admin' ? true : role === 'dosen' ? m.dosen_id === me.id : m.prodi_id === me.prodi_id && m.kelas === me.kelas);

const statusSelect = (r, list) => `<select class="input" data-status="${esc(r.anggota_id)}|${esc(r.matkul_id)}|${esc(r.tanggal)}" aria-label="Ubah status"><option value="">Ubah status</option>${opts(list.map(s => [s, s.replace('_', ' ')]))}</select>`;

const views = {
  Dashboard() {
    const day = new Date().getDay() || 7;
    const next = myCourses().filter(m => m.hari === day);
    let rows = [...D.ringkas].reverse();
    if (role === 'mahasiswa') rows = rows.filter(r => me.role === 'admin' ? r.role === 'mahasiswa' : r.anggota_id === me.id);
    const hero = `<section class="hero"><div><h1>Halo, ${esc(me.nama)}</h1><p>${next.length ? 'Jadwal hari ini: ' + next.map(m => `${esc(m.nama_matkul)} (${jam(m.jam_mulai).slice(0, 5)})`).join(', ') : 'Tidak ada jadwal kuliah hari ini.'}</p></div><img src="/kampus.jpg" alt="Kampus Polnes"></section>`;
    const body = rows.map(r => `<tr><td>${esc(r.tanggal)}</td><td>${esc(r.nama)}</td><td class="mono">${esc(r.nim_nidn)}</td><td>${esc(r.nama_matkul)}</td><td>${tag(r.status)}</td>${role === 'dosen' ? `<td>${r.anggota_id === me.id || r.role === 'dosen' ? '-' : statusSelect(r, ['IZIN', 'SAKIT', 'ALPHA'])}</td>` : ''}</tr>`);
    return hero + card('Kehadiran hari ini dan kemarin', table(['Tanggal', 'Nama', 'NIM/NIDN', 'Mata kuliah', 'Status', ...(role === 'dosen' ? ['Aksi'] : [])], body));
  },
  'Portal Saya'() {
    const admin = me.role === 'admin';
    const cards = D.kartu.filter(k => k.anggota_id === me.id);
    const filled = !!(me.nama && (admin || (me.nim_nidn && me.prodi_id && (me.role === 'dosen' || me.kelas))));
    const check = [['Masuk dengan Google', true], ['Profil lengkap', filled], ['Diverifikasi admin', me.status_verifikasi === 'VERIFIED'], ['Kartu RFID terdaftar', cards.length > 0]];
    const ktm = `<section class="card ktm"><img src="/logo-polnes.png" alt="Logo Polnes"><div><h2>${esc(me.nama)}</h2><p class="mono">${admin ? esc(me.email) : esc(me.nim_nidn || 'NIM/NIDN belum diisi')}</p><p>Role: ${esc(me.role)}${admin ? '' : `, ${esc(find('prodi', me.prodi_id)?.kode_prodi || '-')} ${esc(me.kelas)}`}</p><p>Status Akses: ${esc(me.status_verifikasi)}</p><p class="mono">${cards.map(k => esc(k.uid_kartu)).join(', ')}</p></div></section>`;
    const todo = card('Checklist aktivasi', check.map(([t, ok]) => `<p>${ok ? '✅' : '⬜'} ${t}</p>`).join(''));
    const form = card('Profil', `<form id="profil">${field('nama', 'Nama lengkap', me.nama)}${admin ? '' : field('nim_nidn', 'NIM/NIDN', me.nim_nidn) + field('prodi_id', 'Program studi', me.prodi_id, '', prodiOpts()) + (me.role === 'mahasiswa' ? field('kelas', 'Kelas', me.kelas, '', kelasOpts) : '')}<button class="btn">Simpan profil</button></form>`);
    return `<div class="grid2">${ktm}${todo}</div>${form}`;
  },
  'Mata Kuliah'() {
    const admin = role === 'admin';
    let html = card('Mata kuliah', (admin ? `<div class="row">${btn('matkul', 'Tambah mata kuliah')}${btn('paket', 'Terapkan Paket 7 Matkul', '', 'ghost')}</div>` : '') + courses(myCourses(), admin));
    if (admin) html += `<div class="grid2">${[['prodi', 'Program studi', 'kode_prodi', 'nama_prodi'], ['ruangan', 'Ruangan', 'kode_ruangan', 'nama_ruangan']].map(([t, title, k, n]) => card(title, `<div class="row">${btn(t, 'Tambah')}</div>` + table(['Kode', 'Nama', 'Aksi'], D[t].map(x => `<tr><td>${esc(x[k])}</td><td>${esc(x[n])}</td><td>${btn(t, 'Ubah', x.id, 'ghost')} ${btn('del', 'Hapus', t + ':' + x.id, 'danger')}</td></tr>`)))).join('')}</div>`;
    return html;
  },
  Anggota() {
    return card('Anggota', `<div class="row"><input id="search" class="input" placeholder="Cari nama, NIM, email"><select id="filter" class="input" aria-label="Filter role">${opts([['', 'Semua role'], ['mahasiswa', 'Mahasiswa'], ['dosen', 'Dosen'], ['admin', 'Admin']])}</select></div>` + table(['Nama', 'NIM/NIDN', 'Role', 'Kelas', 'Status Akses', 'Aksi'], D.anggota.map(a => `<tr data-role="${esc(a.role)}" data-find="${esc(`${a.nama} ${a.nim_nidn || ''} ${a.email}`.toLowerCase())}"><td>${esc(a.nama)}<br><small>${esc(a.email)}</small></td><td class="mono">${esc(a.nim_nidn || '-')}</td><td>${esc(a.role)}</td><td>${esc(a.kelas || '-')}</td><td>${tag(a.status_verifikasi)}</td><td>${btn('anggota', 'Ubah', a.id, 'ghost')} ${a.id === me.id ? '' : btn('fake', 'Hapus', a.id, 'danger')}</td></tr>`)));
  },
  'Registrasi RFID'() {
    const s = D.set || {};
    const people = D.anggota.map(a => [a.id, `${a.nama} (${a.role})`]);
    const free = D.kartu.filter(k => !k.anggota_id);
    return `<p class="card">Mode pemindai saat ini: <strong>${esc(s.mode_scan)}</strong>${s.target_anggota_id ? ` untuk ${esc(find('anggota', s.target_anggota_id)?.nama)}` : ''}</p><div class="grid2">${card('Cara 1: pilih anggota lalu tap', `<div class="row"><select id="target" class="input">${opts(people, s.target_anggota_id)}</select>${btn('mode', 'Mulai', 'REGISTER_TARGET')}</div>`)}${card('Cara 2: tap dulu, pasangkan nanti', `<div class="row">${btn('mode', 'Mulai', 'REGISTER_BEBAS')}${btn('mode', 'Kembali ke presensi', 'PRESENSI', 'ghost')}</div>`)}</div>` + card('Kartu belum bertuan', table(['UID', 'Aksi'], free.map(k => `<tr><td class="mono">${esc(k.uid_kartu)}</td><td>${btn('pair', 'Pasangkan', k.id)} ${btn('del', 'Hapus', 'kartu_rfid:' + k.id, 'danger')}</td></tr>`)));
  },
  'Log Presensi'() {
    return card('Log presensi', `<div class="row">${btn('alpha', 'Sinkronkan alpha')}</div>` + table(['Tanggal', 'Nama', 'Mata kuliah', 'Masuk', 'Pulang', 'Status', 'Aksi'], (D.log || []).map(r => `<tr><td>${esc(r.tanggal)}</td><td>${esc(find('anggota', r.anggota_id)?.nama)}</td><td>${esc(find('matkul', r.matkul_id)?.nama_matkul)}</td><td class="mono">${jam(r.waktu_masuk)}</td><td class="mono">${jam(r.waktu_pulang)}</td><td>${tag(r.status)}</td><td>${statusSelect(r, STATUS)}</td></tr>`)));
  }
};

function filterRows() {
  document.querySelectorAll('tr[data-find]').forEach(tr => tr.hidden = !tr.dataset.find.includes(q) || (fRole && tr.dataset.role !== fRole));
}

function render(force) {
  if (!MENU[role].includes(page)) page = 'Dashboard';
  const menu = MENU[role].map(p => `<button data-page="${p}" class="${p === page ? 'on' : ''}">${p}</button>`).join('');
  $('#nav').innerHTML = menu;
  $('#drawer').innerHTML = menu + '<button data-act="logout">Keluar</button>';
  const html = views[page]();
  if (!force && html === last) return;
  $('#main').innerHTML = last = html;
  if (page === 'Anggota') { $('#search').value = q; $('#filter').value = fRole; filterRows(); }
}

const actions = {
  logout: async () => { await db.auth.signOut(); location.reload(); },
  alpha: () => run(db.rpc('sinkronisasi_alpha'), 'Alpha disinkronkan'),
  async del(id) {
    const [t, key] = id.split(':');
    if (await modal('Hapus data ini?', '<p>Tindakan ini tidak bisa dibatalkan.</p>', 'Hapus')) await run(db.from(t).delete().eq('id', key), 'Data dihapus');
  },
  async fake(id) {
    if (await modal('Hapus anggota palsu?', `<p>${esc(find('anggota', id)?.nama)} akan dihapus.</p>`, 'Hapus')) await run(db.rpc('hapus_anggota_palsu', { p_anggota_id: id }), 'Anggota dihapus');
  },
  async paket() {
    const v = await modal('Terapkan Paket 7 Matkul', field('p', 'Program studi', '', '', prodiOpts()) + field('k', 'Kelas', 'A', '', kelasOpts), 'Terapkan');
    if (v) await run(db.rpc('terapkan_paket_matkul', { p_prodi_id: +v.p, p_kelas: v.k }), 'Paket diterapkan');
  },
  async mode(mode) {
    const target = mode === 'REGISTER_TARGET' ? $('#target').value : null;
    await run(db.from('pengaturan_sistem').update({ mode_scan: mode, target_anggota_id: target }).eq('id', 1), 'Mode pemindai diubah');
  },
  async pair(id) {
    const v = await modal('Pasangkan kartu', field('a', 'Anggota', '', '', D.anggota.map(a => [a.id, a.nama])), 'Pasangkan');
    if (v) await run(db.from('kartu_rfid').update({ anggota_id: v.a }).eq('id', id), 'Kartu dipasangkan');
  },
  async anggota(id) {
    const a = find('anggota', id);
    const v = await modal('Ubah anggota', field('nama', 'Nama', a.nama) + field('role', 'Role', a.role, '', Object.keys(MENU).map(r => [r, r])) + `<label>NIM/NIDN<input class="input" name="nim_nidn" value="${esc(a.nim_nidn)}"></label>` + field('prodi_id', 'Program studi', a.prodi_id, '', [['', '-'], ...prodiOpts()]) + field('kelas', 'Kelas', a.kelas, '', [['', '-'], ...kelasOpts]) + field('status_verifikasi', 'Status Akses', a.status_verifikasi, '', [['PENDING', 'PENDING'], ['VERIFIED', 'VERIFIED']]));
    if (!v) return;
    for (const k of ['nim_nidn', 'prodi_id', 'kelas']) v[k] = v.role === 'admin' ? null : v[k] || null;
    if (v.status_verifikasi === 'VERIFIED' && a.status_verifikasi !== 'VERIFIED' && !await modal('Konfirmasi verifikasi', '<p>Apakah data mahasiswa/dosen ini sudah benar?</p>', 'Ya, verifikasi')) return;
    await run(db.from('anggota').update(v).eq('id', id), 'Anggota disimpan');
  },
  async matkul(id) {
    const m = find('matkul', id) || { hari: 1, toleransi_menit: 15, kelas: 'A' };
    const v = await modal(id ? 'Ubah mata kuliah' : 'Tambah mata kuliah',
      field('nama_matkul', 'Nama', m.nama_matkul) + field('prodi_id', 'Program studi', m.prodi_id, '', prodiOpts()) + field('kelas', 'Kelas', m.kelas, '', kelasOpts) +
      field('dosen_id', 'Dosen', m.dosen_id, '', [['', '-'], ...D.anggota.filter(a => a.role === 'dosen').map(a => [a.id, a.nama])]) +
      field('ruangan_id', 'Ruangan', m.ruangan_id, '', [['', '-'], ...D.ruangan.map(r => [r.id, r.nama_ruangan])]) +
      field('hari', 'Hari', m.hari, '', HARI.slice(1).map((h, i) => [i + 1, h])) + field('jam_mulai', 'Jam mulai', m.jam_mulai, 'time') + field('jam_selesai', 'Jam selesai', m.jam_selesai, 'time') +
      field('toleransi_menit', 'Toleransi (menit)', m.toleransi_menit, 'number') + `<label>URL gambar (opsional)<input class="input" name="gambar_url" value="${esc(m.gambar_url)}"></label>`);
    if (!v) return;
    for (const k of ['dosen_id', 'ruangan_id', 'gambar_url']) v[k] ||= null;
    const t = db.from('mata_kuliah');
    await run(id ? t.update(v).eq('id', id) : t.insert(v), 'Mata kuliah disimpan');
  }
};
for (const t of ['prodi', 'ruangan']) actions[t] = async id => {
  const x = find(t, id) || {}, k = 'kode_' + t, n = 'nama_' + t;
  const code = t === 'prodi' ? field(k, 'Kode', x[k], '', ['TI', 'TK', 'TIM', 'TRK'].map(c => [c, c])) : field(k, 'Kode', x[k]);
  const v = await modal(id ? 'Ubah data' : 'Tambah data', code + field(n, 'Nama', x[n]));
  if (v) await run(id ? db.from(t).update(v).eq('id', id) : db.from(t).insert(v), 'Data disimpan');
};

function bind() {
  const drawer = open => { $('#app').classList.toggle('open', open); $('#burger').setAttribute('aria-expanded', open); };
  $('#burger').onclick = () => drawer(true);
  $('#backdrop').onclick = () => drawer(false);
  addEventListener('keydown', e => e.key === 'Escape' && drawer(false));
  $('#focus').onclick = () => $('#app').classList.toggle('focus');
  $('#logout').onclick = actions.logout;
  $('#preview').onchange = e => { role = e.target.value; e.target.blur(); render(true); };
  $('#app').addEventListener('click', async e => {
    const el = e.target.closest('[data-page],[data-act]');
    if (!el) return;
    if (el.dataset.page) { page = el.dataset.page; drawer(false); render(true); return; }
    if (busy) return;
    busy = true;
    try { await actions[el.dataset.act](el.dataset.id); } finally { busy = false; }
  });
  $('#main').addEventListener('input', e => {
    if (e.target.id === 'search') q = e.target.value.toLowerCase();
    if (e.target.id === 'filter') fRole = e.target.value;
    filterRows();
  });
  $('#main').addEventListener('change', async e => {
    const s = e.target.dataset.status, status = e.target.value;
    if (!s || !status) return;
    const [a, m, tgl] = s.split('|');
    e.target.blur();
    const v = await modal(`Ubah status menjadi ${status.replace('_', ' ')}?`, '<label>Catatan (opsional)<input class="input" name="catatan"></label>', 'Ubah status');
    if (v) await run(db.rpc('ubah_status_presensi', { p_anggota_id: a, p_matkul_id: +m, p_tanggal: tgl, p_status: status, p_catatan: v.catatan || null }), 'Status diubah');
    else render(true);
  });
  $('#main').addEventListener('submit', async e => {
    if (e.target.id !== 'profil') return;
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    document.activeElement.blur();
    await run(db.from('anggota').update(v).eq('id', me.id), 'Profil disimpan');
  });
  // Penyegaran senyap tiap 5 detik; dijeda saat modal, menu, atau isian aktif.
  setInterval(async () => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName);
    if (busy || typing || document.hidden || $('#modal').open || $('#app').classList.contains('open')) return;
    busy = true;
    try { await load(); } finally { busy = false; }
  }, 5000);
}

function theme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch {}
}

(async () => {
  let saved;
  try { saved = localStorage.getItem('theme'); } catch {}
  theme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  $('#theme').onclick = () => theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  try {
    const cfg = await (await fetch('/api/config')).json();
    db = supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    $('#google').onclick = async () => {
      const { error } = await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
      if (error) toast(error.message, true);
    };
    const { data: { session } } = await db.auth.getSession();
    if (!session) { $('#login').hidden = false; return; }
    const { data, error } = await db.from('anggota').select('*').eq('user_id', session.user.id).single();
    if (error) throw error;
    me = data;
    role = MENU[me.role] ? me.role : 'mahasiswa';
    $('#preview').hidden = me.role !== 'admin';
    $('#app').hidden = false;
    bind();
    await load();
  } catch (err) {
    console.error(err);
    $('#login').hidden = false;
    toast('Gagal memuat data. Muat ulang halaman.', true);
  }
})();