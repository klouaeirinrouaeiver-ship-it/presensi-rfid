'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const STATUS = ['HADIR_AWAL', 'TEPAT_WAKTU', 'TERLAMBAT', 'IZIN', 'SAKIT', 'ALPHA'];
const IMG = ['rangkaian_digital', 'pemrograman_web', 'pemrograman_berorientasi_obyek', 'mikroprosesor', 'organisasi_dan_arsitektur_komputer', 'administrator_jaringan', 'telekomunikasi'];
const MENU = { mahasiswa: ['Dashboard', 'Portal Saya', 'Mata Kuliah'], dosen: ['Dashboard', 'Portal Saya', 'Mata Kuliah'], admin: ['Dashboard', 'Portal Saya', 'Mata Kuliah', 'Anggota', 'Registrasi RFID', 'Log Presensi', 'Monitor Scan'] };

let db, me, role, page = 'Dashboard', D = { prodi: [], ruangan: [], matkul: [], ringkas: [], kartu: [], anggota: [], scan: [] }, last = '', q = '', fRole = '', busy = false, shownPage, heroAt = 0, flipped = false, dual = 'galeri';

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
function modal(title, body = '', yes = 'Simpan', no = 'Batal') {
  const m = $('#modal');
  m.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${body}<div class="row" style="flex-direction:row-reverse;margin:14px 0 0"><button class="btn" value="yes">${esc(yes)}</button><button class="btn ghost" value="no" formnovalidate>${esc(no)}</button></div></form>`;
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
  : `<div class="empty"><span></span><strong>${(EMPTY[page] || EMPTY.Dashboard)[0]}</strong><p>${(EMPTY[page] || EMPTY.Dashboard)[1]}</p></div>`;
const EMPTY = {
  Dashboard: ['Belum ada yang absen nih 👀', 'Data langsung muncul begitu ada yang tap kartu saat jam kuliah.'],
  'Mata Kuliah': ['Belum ada data', 'Yuk, mulai lewat tombol Tambah.'],
  'Registrasi RFID': ['Belum ada kartu terdeteksi', 'Tekan Scan Kartu Baru, lalu tempelkan kartunya.'],
  'Log Presensi': ['Belum ada presensi', 'Ganti filternya, atau tunggu tap pertama masuk ✨'],
  'Monitor Scan': ['Menunggu tap kartu', 'Setiap tap di alat akan muncul di sini secara langsung.']
};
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
    scan: db.from('log_scan_rfid').select('*').order('waktu_scan', { ascending: false }).limit(300),
    set: db.from('pengaturan_sistem').select('*').eq('id', 1).single(),
    log: db.from('presensi').select('*').order('tanggal', { ascending: false }).order('waktu_masuk', { ascending: false }).limit(1000)
  });
  const keys = Object.keys(req);
  const res = await Promise.all(Object.values(req));
  res.forEach((r, i) => { if (!r.error) { D[keys[i]] = r.data; failed.delete(keys[i]); return; }
    console.warn(keys[i], r.error.message);
    if (!failed.has(keys[i])) { failed.add(keys[i]); toast(`Sebagian data gagal dimuat (${keys[i]}). Dicoba lagi otomatis.`, true); }
  });
  me = D.me || me;
  if (me.role !== 'admin') role = MENU[me.role] ? me.role : 'mahasiswa';
  try { localStorage.setItem('snap', JSON.stringify({ me, kartu: D.kartu, prodi: D.prodi })); } catch {}
  render();
}

function courses(list, crud) {
  if (!list.length) return `<div class="empty"><span></span><strong>Belum ada mata kuliah</strong><p>${crud ? 'Pakai Template Kelas 7 mata kuliah atau tambahkan satu per satu.' : 'Tenang, jadwalmu muncul begitu Admin selesai mengaturnya 🗓️'}</p></div>`;
  return `<div class="courses">${list.map(m => {
    const slug = String(m.nama_matkul).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
    const img = m.gambar_url || (IMG.includes(slug) ? `/${slug}.jpg` : '/kampus.jpg');
    return `<article class="card course"><div class="shot" style="padding:0"><img src="${esc(img)}" alt=""></div><div><strong>${esc(m.nama_matkul)}</strong><p>${HARI[m.hari] || ''}, ${jam(m.jam_mulai).slice(0, 5)}–${jam(m.jam_selesai).slice(0, 5)}</p><p>${esc(find('prodi', m.prodi_id)?.kode_prodi)} ${esc(m.kelas)} di ${esc(find('ruangan', m.ruangan_id)?.nama_ruangan || 'ruangan belum diatur')}</p><p>Dosen: ${esc(dosen(m))}. Toleransi ${m.toleransi_menit ?? 0} menit</p>${crud ? `<div class="row" style="margin:8px 0 0">${btn('matkul', 'Ubah', m.id, 'ghost')}${btn('del', 'Hapus', 'mata_kuliah:' + m.id, 'danger')}</div>` : ''}</div></article>`;
  }).join('')}</div>`;
}

const myCourses = () => role === 'admin' ? D.matkul : D.matkul.filter(m => me.role !== 'admin' ? true : role === 'dosen' ? m.dosen_id === me.id : m.prodi_id === me.prodi_id && m.kelas === me.kelas);

const statusSelect = (r, list) => `<select class="input" data-status="${esc(r.anggota_id)}|${esc(r.matkul_id)}|${esc(r.tanggal)}" aria-label="Ubah status"><option value="">Ubah status</option>${opts(list.map(s => [s, s.replace('_', ' ')]))}</select>`;

const views = {
  'Mata Kuliah'() {
    const admin = role === 'admin';
    let html = card('Mata kuliah', (admin ? `<div class="row">${btn('matkul', 'Tambah mata kuliah')}${btn('paket', 'Terapkan Paket 7 Matkul', '', 'ghost')}</div>` : '') + courses(myCourses(), admin));
    if (admin) html += `<div class="grid2">${[['prodi', 'Program studi', 'kode_prodi', 'nama_prodi'], ['ruangan', 'Ruangan', 'kode_ruangan', 'nama_ruangan']].map(([t, title, k, n]) => card(title, `<div class="row">${btn(t, 'Tambah')}</div>` + table(['Kode', 'Nama', 'Aksi'], D[t].map(x => `<tr><td>${esc(x[k])}</td><td>${esc(x[n])}</td><td>${btn(t, 'Ubah', x.id, 'ghost')} ${btn('del', 'Hapus', t + ':' + x.id, 'danger')}</td></tr>`)))).join('')}</div>`;
    return html;
  },
};

function filterRows() {
  document.querySelectorAll('tr[data-find]').forEach(tr => tr.hidden = !tr.dataset.find.includes(q) || (fRole && tr.dataset.role !== fRole));
}

const sisa = s => { const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60; return d ? `${d} hari ${h} jam lagi` : h ? `${h} jam ${m} menit lagi` : `${m} menit ${s % 60} detik lagi`; };
const setHTML = (el, html) => { if (el.dataset.html !== html) el.innerHTML = el.dataset.html = html; };
const failed = new Set();

function render(force) {
  if (!MENU[role].includes(page)) page = 'Dashboard';
  const menu = MENU[role].map(p => `<button data-page="${p}" class="${p === page ? 'on' : ''}">${p}</button>`).join('');
  const nav = $('#nav');
  if (nav.dataset.role !== role) { nav.dataset.role = role; nav.innerHTML = '<span class="pill"></span>' + menu; }
  nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.page === page));
  setHTML($('#bottom'), MENU[role].slice(0, MENU[role].length > 4 ? 3 : 4).map(p => `<button data-page="${p}" class="${p === page ? 'on' : ''}">${p}</button>`).join('') + (MENU[role].length > 4 ? `<button data-act="more" class="${MENU[role].indexOf(page) > 2 ? 'on' : ''}">Lainnya</button>` : ''));
  movePill();
  setHTML($('#drawer'), menu + '<button data-act="logout">Keluar</button>');
  const html = views[page]();
  if (!force && html === last) return;
  const main = $('#main'), fresh = shownPage !== page;
  main.classList.remove('reveal');
  main.innerHTML = last = html;
  if (fresh) {
    shownPage = page; flipped = false;
    main.querySelectorAll(':scope > *:not(.bento), .bento > *, .course, .stat').forEach((el, i) => el.style.setProperty('--i', Math.min(i, 12)));
    main.classList.add('reveal');
    setTimeout(() => main.classList.remove('reveal'), 1100);
  }
  flip();
  tick();
  if (page === 'Anggota') { $('#search').value = q; $('#filter').value = fRole; filterRows(); }
}

const actions = {
  logout: async () => { try { localStorage.removeItem('snap'); } catch {} await db.auth.signOut(); location.reload(); },
  alpha: () => run(db.rpc('sinkronisasi_alpha'), 'Alpha disinkronkan'),
  async del(id) {
    const [t, key] = id.split(':');
    if (await modal('Hapus data ini?', '<p>Tindakan ini tidak bisa dibatalkan.</p>', 'Hapus')) await run(db.from(t).delete().eq('id', key), 'Data dihapus');
  },
  async fake(id) {
    if (await modal('Hapus anggota palsu?', `<p>${esc(find('anggota', id)?.nama)} akan dihapus.</p>`, 'Hapus')) await run(db.rpc('hapus_anggota_palsu', { p_anggota_id: id }), 'Anggota dihapus');
  },
  async anggota(id) {
    const a = find('anggota', id);
    const v = await modal('Ubah anggota', field('nama', 'Nama', a.nama) + field('role', 'Peran', a.role, '', Object.keys(MENU).map(r => [r, r])) + `<label>NIM/NIDN<input class="input" name="nim_nidn" value="${esc(a.nim_nidn)}"></label>` + field('prodi_id', 'Program studi', a.prodi_id, '', [['', '-'], ...prodiOpts()]) + field('kelas', 'Kelas', a.kelas, '', [['', '-'], ...kelasOpts]) + field('status_verifikasi', 'Status Akses', a.status_verifikasi, '', [['PENDING', 'PENDING'], ['VERIFIED', 'VERIFIED']]));
    if (!v) return;
    for (const k of ['nim_nidn', 'prodi_id', 'kelas']) v[k] = v.role === 'admin' || (k === 'kelas' && v.role === 'dosen') ? null : v[k] || null;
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
    if (v.role === 'dosen') v.kelas = null;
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

const movePill = () => {
  const on = $('#nav button.on'), pill = $('#nav .pill');
  if (on && pill) { pill.style.width = on.offsetWidth + 'px'; pill.style.transform = `translateX(${on.offsetLeft}px)`; }
};
const imgOf = m => {
  const slug = String(m.nama_matkul).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
  return m.gambar_url || (IMG.includes(slug) ? `/${slug}.jpg` : '/kampus.jpg');
};
function dosen(m) {
  if (m.dosen_id === me.id) return me.nama;
  return find('anggota', m.dosen_id)?.nama || D.ringkas.find(r => r.role === 'dosen' && r.matkul_id === m.id)?.nama || 'belum tersedia';
}
const at = (base, time) => { const d = new Date(base), [h, m] = String(time).split(':'); d.setHours(+h, +m, 0, 0); return d; };
const today = () => new Date().toLocaleDateString('en-CA');

// Hero: diperbarui tiap detik tanpa merender ulang halaman.
function tick() {
  const box = $('#radar');
  if (!box) return;
  const now = new Date(), dow = now.getDay() || 7, list = myCourses();
  const live = list.filter(m => m.hari === dow && now >= at(now, m.jam_mulai) - 18e5 && now < at(now, m.jam_selesai));
  let m, title, info, badge = '', bar = null;
  if (live.length) {
    m = live[(heroAt % live.length + live.length) % live.length];
    const start = at(now, m.jam_mulai), end = at(now, m.jam_selesai), late = +start + (m.toleransi_menit || 0) * 6e4;
    title = m.nama_matkul;
    info = `${jam(m.jam_mulai).slice(0, 5)}–${jam(m.jam_selesai).slice(0, 5)}, ${find('ruangan', m.ruangan_id)?.nama_ruangan || 'ruangan belum diatur'}`;
    badge = now < start ? 'Status Tap Saat Ini: HADIR AWAL' : now <= late ? `Status Tap Saat Ini: TEPAT WAKTU, sisa ${Math.ceil((late - now) / 6e4)} menit` : 'Status Tap Saat Ini: TERLAMBAT';
    if (now - start >= 18e5) badge += '. Sesi Tap Pulang Terbuka';
    bar = Math.max(0, Math.min(100, (now - start) / (end - start) * 100));
  } else {
    const next = list.map(x => {
      const d = at(now, x.jam_mulai);
      d.setDate(d.getDate() + (x.hari - dow + 7) % 7);
      if (d <= now) d.setDate(d.getDate() + 7);
      return { x, d };
    }).sort((a, b) => a.d - b.d)[0];
    m = next?.x;
    title = m ? `Kelas Berikutnya: ${m.nama_matkul}` : 'Belum ada jadwal kuliah';
    if (m) {
      const s = Math.floor((next.d - now) / 1000);
      info = `${HARI[m.hari]}, ${jam(m.jam_mulai).slice(0, 5)}, ${sisa(s)}`;
    } else info = 'Jadwal akan muncul setelah mata kuliah diatur.';
  }
  const set = (sel, text) => { const el = box.querySelector(sel); el.textContent = text; el.hidden = !text; };
  set('.clock', now.toLocaleTimeString('id-ID', { hour12: false }).replace(/\./g, ':'));
  set('h2', title); set('p', info); set('.badge', badge);
  box.querySelector('progress').hidden = bar === null;
  box.querySelector('progress').value = bar || 0;
  box.querySelector('.row').hidden = live.length < 2;
  const img = box.querySelector('img'), src = m ? imgOf(m) : '/kampus.jpg';
  if (img.getAttribute('src') !== src) img.src = src;
}
const radar = () => `<section class="radar" id="radar"><img alt=""><div><img class="seal" src="/logo-polnes.png" alt="Logo Polnes"><span class="clock"></span><h2></h2><p></p><progress max="100" aria-label="Jalannya perkuliahan"></progress><span class="badge"></span>${role === 'admin' && !D.matkul.length ? '<button class="btn cta" data-page="Mata Kuliah">Atur jadwal kuliah</button>' : ''}<div class="row">${btn('hero', '&lt;', -1)}${btn('hero', '&gt;', 1)}</div></div></section>`;

views.Dashboard = () => {
  let rows = [...D.ringkas].reverse();
  const dosenView = role === 'dosen';
  if (role === 'mahasiswa') rows = rows.filter(r => me.role === 'admin' ? r.role === 'mahasiswa' : r.anggota_id === me.id);
  let extra = '';
  if (dosenView) {
    const now = rows.filter(r => r.tanggal === today() && r.role === 'mahasiswa');
    extra = `<div class="stats">${[['Hadir', ['HADIR_AWAL', 'TEPAT_WAKTU']], ['Terlambat', ['TERLAMBAT']], ['Izin', ['IZIN']], ['Sakit', ['SAKIT']], ['Alpha', ['ALPHA']]].map(([t, s]) => `<div class="card stat">${t} hari ini<b>${now.filter(r => s.includes(r.status)).length}</b></div>`).join('')}</div>`;
  } else if (role === 'mahasiswa' && me.role === 'mahasiswa') {
    const done = rows.filter(r => r.tanggal === today() && ['HADIR_AWAL', 'TEPAT_WAKTU', 'TERLAMBAT'].includes(r.status));
    if (done.length) extra = `<p class="card">Presensi masuk hari ini sudah tercatat: ${done.map(r => esc(r.nama_matkul)).join(', ')}.</p>`;
  }
  const action = r => r.anggota_id === me.id || r.role === 'dosen'
    ? '<span class="tag">Pengampu Mata Kuliah</span>'
    : ['IZIN', 'SAKIT', 'ALPHA'].map(s => btn('st', s[0] + s.slice(1).toLowerCase(), [r.anggota_id, r.matkul_id, r.tanggal, s].join('|'), 'ghost')).join(' ');
  const body = rows.map(r => `<tr><td>${esc(r.tanggal)}</td><td>${esc(r.nama)}</td><td class="mono">${esc(r.nim_nidn)}</td><td>${esc(r.nama_matkul)}</td><td>${tag(r.status)}</td>${dosenView ? `<td>${action(r)}</td>` : ''}</tr>`);
  return radar() + extra + card('Kehadiran hari ini dan kemarin', table(['Tanggal', 'Nama', 'NIM/NIDN', 'Mata kuliah', 'Status', ...(dosenView ? ['Aksi'] : [])], body));
};
actions.st = async id => {
  const [a, m, tgl, status] = id.split('|');
  const v = await modal(`Tandai ${status}`, '<label>Alasan<textarea class="input" name="catatan" rows="3" required></textarea></label>', 'Simpan status');
  if (v) await run(db.rpc('ubah_status_presensi', { p_anggota_id: a, p_matkul_id: +m, p_tanggal: tgl, p_status: status, p_catatan: v.catatan }), 'Status diubah');
};
actions.hero = step => { heroAt += +step; tick(); };

function flip() {
  const el = $('.flip');
  if (!el) return;
  el.classList.toggle('back', flipped);
  el.children[0].inert = flipped;
  el.children[1].inert = !flipped;
}
actions.flip = () => { flipped = !flipped; flip(); };

views['Portal Saya'] = () => {
  const admin = me.role === 'admin', verified = me.status_verifikasi === 'VERIFIED', dsn = me.role === 'dosen';
  const cards = D.kartu.filter(k => k.anggota_id === me.id);
  const filled = !!(me.nama && (admin || (me.nim_nidn && me.prodi_id && (dsn || me.kelas))));
  const steps = [['Lengkapi data profil', filled], ['Verifikasi oleh Admin', verified], ['Kartu RFID aktif', cards.length > 0]];
  const done = steps.filter(s => s[1]).length;
  const slots = [0, 1, 2].map(i => `<div class="slot">${cards[i] ? `<span class="mono">${esc(cards[i].uid_kartu)}</span> ${esc(cards[i].keterangan || 'Aktif')}` : `Slot ${i + 1} kosong`}</div>`).join('');
  const info = [[dsn ? 'NIDN / NIP' : admin ? 'Nomor induk' : 'NIM', admin ? 'Tidak diperlukan' : me.nim_nidn || 'Belum diisi'], ['Status Akun', D.me ? 'Aktif & Tersambung' : 'Salinan tersimpan'], ['Status Akses', verified ? 'Terverifikasi' : 'Menunggu Verifikasi'], ['Email Gmail', me.email]];
  const ktm = `<div class="scene"><div class="flip">
    <div class="face"><div class="kh"><img src="/logo-polnes.png" alt="Logo Polnes"><div><strong>KARTU IDENTITAS ${admin ? 'ADMINISTRATOR' : dsn ? 'DOSEN' : 'MAHASISWA'}</strong><p>Politeknik Negeri Samarinda</p></div></div><h1>${esc(me.nama)}</h1><dl class="info">${info.map(([t, v]) => `<div><dt>${t}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${btn('flip', 'Balik Kartu')}</div>
    <div class="face rear"><h2>Kartu RFID</h2>${slots}<p>Tap masuk dibuka 30 menit sebelum kuliah. Tap pulang setelah minimal 30 menit di kelas.</p>${btn('flip', 'Balik Kartu')}</div></div></div>`;
  const check = card('Checklist Aktivasi Presensi', `<div class="bar" role="progressbar" aria-valuenow="${done}" aria-valuemax="3"><i style="width:${done / 3 * 100}%"></i></div><ol class="todo">${steps.map(([t, ok]) => `<li class="${ok ? 'ok' : ''}">${t}</li>`).join('')}</ol>`);
  const stepper = `<ol class="steps">${[['Data Profil', filled], [verified ? 'Terverifikasi' : 'Menunggu Verifikasi', verified], ['Kartu RFID Aktif', cards.length > 0]].map(([t, ok], i) => `<li class="${ok ? 'done' : ''}">${i + 1}. ${t}</li>`).join('')}</ol>`;
  const roleField = admin ? '' : verified ? `<p>Role: ${esc(me.role)} (terkunci setelah terverifikasi)</p>` : field('role', 'Status Akademik / Role', me.role, '', [['mahasiswa', 'Mahasiswa'], ['dosen', 'Dosen']]);
  const ids = admin ? '' : `<label><span id="idLabel">${dsn ? 'NIDN / NIP' : 'NIM'}</span><input class="input" name="nim_nidn" value="${esc(me.nim_nidn)}" required></label>${field('prodi_id', 'Program Studi', me.prodi_id, '', prodiOpts())}<div id="kelasBox" ${dsn ? 'hidden' : ''}><label>Kelas<select class="input" name="kelas" ${dsn ? 'disabled' : ''}>${opts(kelasOpts, me.kelas)}</select></label></div>`;
  const form = card('Profil', `${stepper}<form id="profil">${field('nama', 'Nama lengkap', me.nama)}${roleField}${ids}<button class="btn">Simpan profil</button></form>`);
  return `<div class="grid2" style="align-items:start"><div style="display:grid;gap:18px">${ktm}${check}</div>${form}</div>`;
};

const gallery = views['Mata Kuliah'];
views['Mata Kuliah'] = () => {
  if (role === 'admin') return gallery();
  const tabs = `<div class="row">${[['galeri', 'Tampilan Kartu'], ['matriks', 'Jadwal Mingguan']].map(([v, t]) => btn('dual', t, v, dual === v ? '' : 'ghost')).join('')}</div>`;
  if (dual === 'galeri') return tabs + gallery();
  const dow = new Date().getDay();
  return tabs + card('Jadwal mingguan', `<div class="scroll"><div class="week">${[1, 2, 3, 4, 5, 6].map(h => `<div class="day ${h === dow ? 'now' : ''}"><strong>${HARI[h]}</strong>${myCourses().filter(m => m.hari === h).sort((a, b) => String(a.jam_mulai).localeCompare(b.jam_mulai)).map(m => `<p>${jam(m.jam_mulai).slice(0, 5)}<br>${esc(m.nama_matkul)}</p>`).join('') || '<p>Belum ada kelas ☕</p>'}</div>`).join('')}</div></div>`);
};
actions.dual = v => { dual = v; render(); };

function motion() {
  setInterval(tick, 1000);
  new ResizeObserver(movePill).observe($('#nav'));
  $('#nav').addEventListener('click', () => requestAnimationFrame(movePill));
  document.fonts.ready.then(movePill);
  $('#main').addEventListener('pointermove', e => {
    const scene = e.target.closest('.scene');
    if (!scene || e.pointerType !== 'mouse') return;
    const r = scene.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, s = scene.firstElementChild.style;
    s.setProperty('--ry', (x - .5) * 10 + 'deg'); s.setProperty('--rx', (.5 - y) * 10 + 'deg');
    s.setProperty('--mx', (flipped ? 1 - x : x) * 100 + '%'); s.setProperty('--my', y * 100 + '%');
  });
  $('#main').addEventListener('pointerout', e => {
    const scene = e.target.closest('.scene');
    if (scene && !scene.contains(e.relatedTarget)) { scene.firstElementChild.style.removeProperty('--rx'); scene.firstElementChild.style.removeProperty('--ry'); }
  });
}

// ---------- Tahap 2: Portal Admin ----------
let chip = 'semua', sub2 = 'jadwal';
const keep = {}, flt = { prodi: '', kelas: '', matkul: '', tanggal: '', status: '' };
const nCards = id => D.kartu.filter(k => k.anggota_id === id).length;

views.Anggota = () => {
  const chips = [['semua', 'Semua'], ['pending', 'Menunggu Verifikasi'], ['card', 'Sudah Punya Kartu'], ['nocard', 'Belum Ada Kartu']];
  const rows = D.anggota.map(a => {
    const n = nCards(a.id), ok = a.status_verifikasi === 'VERIFIED';
    return `<tr data-role="${esc(a.role)}" data-flags="${ok ? '' : 'pending'} ${n ? 'card' : 'nocard'}" data-find="${esc(`${a.nama} ${a.nim_nidn || ''} ${a.email}`.toLowerCase())}"><td>${esc(a.nama)}<br><small>${esc(a.email)}</small></td><td class="mono">${esc(a.nim_nidn || '-')}</td><td class="cap">${esc(a.role)}</td><td>${n}</td><td>${ok ? '<span class="tag">Terverifikasi</span>' : '<span class="tag PENDING">Menunggu Verifikasi</span>'}</td><td>${ok ? '' : btn('verify', 'Verifikasi', a.id)} ${btn('anggota', svg('M4 20h4L19 9l-4-4L4 16zM13 7l4 4') + '<span class="sr">Ubah profil</span>', a.id, 'ghost icon')} ${a.id === me.id ? '' : btn('fake', svg('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13') + '<span class="sr">Hapus Akun Palsu</span>', a.id, 'danger icon')}</td></tr>`;
  });
  return card('Anggota', `<div class="row">${chips.map(([v, t]) => btn('chip', t, v, 'chip' + (chip === v ? '' : ' ghost'))).join('')}</div><div class="row"><input id="search" class="input" placeholder="Cari nama, NIM, email"><select id="filter" class="input" aria-label="Saring peran">${opts([['', 'Semua Peran'], ['mahasiswa', 'Mahasiswa'], ['dosen', 'Dosen'], ['admin', 'Admin']])}</select></div>` + table(['Nama', 'NIM/NIDN', 'Peran', 'Kartu', 'Status Akses', 'Aksi'], rows));
};
filterRows = () => document.querySelectorAll('tr[data-find]').forEach(tr => tr.hidden = !tr.dataset.find.includes(q) || (fRole && tr.dataset.role !== fRole) || (chip !== 'semua' && !tr.dataset.flags.split(' ').includes(chip)));
actions.chip = v => { chip = v; render(); };

actions.verify = async id => {
  const a = find('anggota', id), n = nCards(a.id), p = find('prodi', a.prodi_id)?.kode_prodi;
  const checks = [['Nama', a.nama], ...(a.role === 'admin' ? [] : [['NIM/NIDN', a.nim_nidn], ['Prodi', p], ...(a.role === 'mahasiswa' ? [['Kelas', a.kelas]] : [])])];
  const body = `<div class="face" style="padding-bottom:16px"><img src="/logo-polnes.png" alt=""><h2>${esc(a.nama)}</h2><p class="mono">${esc(a.nim_nidn || a.email)}</p><p>Role: ${esc(a.role)}, ${esc(p || '-')} ${esc(a.kelas || '')}</p></div>${checks.map(([t, v]) => `<p>${v ? '✅' : '⚠️'} ${t}: ${esc(v || 'belum diisi')}</p>`).join('')}<p>${n ? '✅' : '⚠️'} Kartu RFID tertaut: ${n}</p><p><strong>Apakah data mahasiswa/dosen ini sudah benar?</strong></p>`;
  if (await modal('Inspeksi verifikasi', body, 'Ya, Data Benar & Verifikasi', 'Belum, Edit Data')) await run(db.from('anggota').update({ status_verifikasi: 'VERIFIED' }).eq('id', id), 'Anggota terverifikasi');
  else if ($('#modal').returnValue === 'no') await actions.anggota(id);
};

const picker = (id, list, label) => `<select id="${id}" data-keep class="input" aria-label="${label}">${opts(list, keep[id])}</select>`;
const people = () => [...D.anggota].sort((a, b) => nCards(a.id) - nCards(b.id) || a.nama.localeCompare(b.nama)).map(a => [a.id, `${a.nama} (${nCards(a.id)}/3 kartu)`]);
views['Registrasi RFID'] = () => {
  const s = D.set || {}, free = D.kartu.filter(k => !k.anggota_id);
  const scan = s.mode_scan && s.mode_scan !== 'PRESENSI' ? `<section class="card scan"><span class="wave"></span><div><h2>Pemindai menunggu tap</h2><p>${s.mode_scan === 'REGISTER_TARGET' ? `Kartu berikutnya dihubungkan ke ${esc(find('anggota', s.target_anggota_id)?.nama)}.` : 'Kartu berikutnya masuk ke daftar belum terdaftar.'}</p></div>${btn('mode', 'Batalkan & Kembalikan ke Mode Presensi', 'PRESENSI', 'danger')}</section>` : '';
  const one = card('Pilih Dulu, Baru Tap', `<div class="row">${picker('target', people(), 'Anggota')}${btn('mode', 'Mulai Deteksi Kartu', 'REGISTER_TARGET')}</div><p>Maksimal 3 kartu per anggota.</p>`);
  const two = card('Tap Dulu, Baru Hubungkan', `<div class="row">${btn('mode', 'Scan Kartu Baru', 'REGISTER_BEBAS')}</div>` + table(['UID', 'Pemilik', 'Aksi'], free.map(k => `<tr><td class="mono">${esc(k.uid_kartu)}</td><td>${picker('own-' + k.id, people(), 'Pemilik')}</td><td>${btn('pair', 'Hubungkan', k.id)} ${btn('del', 'Hapus UID', 'kartu_rfid:' + k.id, 'danger')}</td></tr>`)));
  return scan + `<div class="grid2">${one}${two}</div>`;
};
actions.mode = async (mode, target) => {
  const id = mode === 'REGISTER_TARGET' ? target || $('#target')?.value : null;
  if (id && nCards(id) >= 3) return toast('Anggota ini sudah memiliki 3 kartu', true);
  await run(db.from('pengaturan_sistem').update({ mode_scan: mode, target_anggota_id: id }).eq('id', 1), 'Mode pemindai diubah');
};
actions.pair = async id => run(db.from('kartu_rfid').update({ anggota_id: $('#own-' + id).value }).eq('id', id), 'Kartu ditautkan');

const logRows = () => (D.log || []).filter(r => {
  const m = find('matkul', r.matkul_id) || {};
  return [['prodi', m.prodi_id], ['kelas', m.kelas], ['matkul', r.matkul_id], ['tanggal', r.tanggal], ['status', r.status]].every(([k, v]) => !flt[k] || String(v) === flt[k]);
});
views['Log Presensi'] = () => {
  const rows = logRows(), count = (...s) => rows.filter(r => s.includes(r.status)).length;
  const kpi = [['Total Scan', rows.length], ['Tepat waktu', (rows.length ? Math.round(count('HADIR_AWAL', 'TEPAT_WAKTU') / rows.length * 100) : 0) + '%'], ['Terlambat', count('TERLAMBAT')], ['Tidak hadir', count('ALPHA', 'IZIN', 'SAKIT')]];
  const sel = (k, all, list) => `<select class="input" data-flt="${k}" aria-label="${all}">${opts([['', all], ...list], flt[k])}</select>`;
  const filters = sel('prodi', 'Semua Prodi', prodiOpts()) + sel('kelas', 'Semua Kelas', kelasOpts) + sel('matkul', 'Semua Mata Kuliah', D.matkul.map(m => [m.id, `${m.nama_matkul} ${m.kelas}`])) + sel('tanggal', 'Semua Tanggal', [...new Set((D.log || []).map(r => r.tanggal))].map(t => [t, t])) + sel('status', 'Semua Status', STATUS.map(s => [s, s.replace('_', ' ')]));
  return `<div class="stats">${kpi.map(([t, v]) => `<div class="card stat">${t}<b>${v}</b></div>`).join('')}</div>` + card('Log presensi', `<div class="row noprint">${filters}</div><div class="row">${btn('alpha', 'Tandai Alpa Otomatis')}${btn('csv', 'Unduh CSV', '', 'ghost')}${btn('print', 'Cetak Rekap', '', 'ghost')}</div><div id="log">` + table(['Tanggal', 'Nama', 'Mata kuliah', 'Masuk', 'Pulang', 'Status', 'Aksi'], rows.map(r => `<tr><td>${esc(r.tanggal)}</td><td>${esc(find('anggota', r.anggota_id)?.nama)}</td><td>${esc(find('matkul', r.matkul_id)?.nama_matkul)}</td><td class="mono">${jam(r.waktu_masuk)}</td><td class="mono">${jam(r.waktu_pulang)}</td><td>${tag(r.status)}</td><td>${r.anggota_id === me.id ? '' : statusSelect(r, STATUS)}</td></tr>`)) + '</div>');
};
actions.print = () => window.print();
actions.csv = () => {
  const cell = v => { let s = String(v ?? ''); if (/^[=+@\t\r]|^-./.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const data = [['Tanggal', 'Nama', 'NIM/NIDN', 'Mata Kuliah', 'Jam Masuk', 'Jam Pulang', 'Status', 'Catatan'], ...logRows().map(r => { const a = find('anggota', r.anggota_id) || {}; return [r.tanggal, a.nama, a.nim_nidn, find('matkul', r.matkul_id)?.nama_matkul, jam(r.waktu_masuk), jam(r.waktu_pulang), r.status, r.catatan]; })];
  const url = URL.createObjectURL(new Blob(['\ufeff' + data.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `rekap-presensi-${today()}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const roleCourses = views['Mata Kuliah'];
views['Mata Kuliah'] = () => {
  if (role !== 'admin') return roleCourses();
  const tabs = `<div class="row">${[['jadwal', 'Jadwal Mata Kuliah'], ['prodi', 'Program Studi'], ['ruangan', 'Ruangan']].map(([v, t]) => btn('sub', t, v, 'chip' + (sub2 === v ? '' : ' ghost'))).join('')}</div>`;
  if (sub2 === 'jadwal') return tabs + card('Isi Otomatis Jadwal Kuliah', `<div class="row">${picker('pkProdi', prodiOpts(), 'Prodi')}${picker('pkKelas', kelasOpts, 'Kelas')}${btn('paket', 'Pakai Template Kelas')}</div>`) + card('Jadwal mata kuliah', `<div class="row">${btn('matkul', 'Tambah mata kuliah')}</div>` + courses(D.matkul, true));
  const t = sub2;
  return tabs + card(t === 'prodi' ? 'Program studi' : 'Ruangan', `<div class="row">${btn(t, 'Tambah')}</div>` + table(['Kode', 'Nama', 'Aksi'], D[t].map(x => `<tr><td>${esc(x['kode_' + t])}</td><td>${esc(x['nama_' + t])}</td><td>${btn(t, 'Ubah', x.id, 'ghost')} ${btn('del', 'Hapus', t + ':' + x.id, 'danger')}</td></tr>`)));
};
actions.sub = v => { sub2 = v; render(); };
actions.paket = async () => {
  const p = $('#pkProdi').value, k = $('#pkKelas').value;
  if (await modal('Pakai Template Kelas 7 mata kuliah?', `<p>${esc(find('prodi', p)?.nama_prodi)}, kelas ${esc(k)}</p>`, 'Terapkan')) await run(db.rpc('terapkan_paket_matkul', { p_prodi_id: +p, p_kelas: k }), 'Paket diterapkan');
};

// ---------- Command Palette ----------
let hits = [], cur = 0;
function search() {
  const term = $('#pq').value.trim().toLowerCase();
  hits = MENU[role].filter(p => p.toLowerCase().includes(term)).map(p => ({ g: 'Navigasi Cepat', t: p, go: () => { page = p; render(true); } }));
  if (role === 'admin' && term) D.anggota.filter(a => [a.nama, a.nim_nidn, a.email, ...D.kartu.filter(k => k.anggota_id === a.id).map(k => k.uid_kartu)].join(' ').toLowerCase().includes(term)).slice(0, 6).forEach(a => {
    const add = (t, go) => hits.push({ g: `${a.nama} · ${a.nim_nidn || a.email}`, t, go });
    add('Edit data', () => actions.anggota(a.id));
    add('Scan kartu (Opsi A)', () => { page = 'Registrasi RFID'; render(true); return actions.mode('REGISTER_TARGET', a.id); });
    if (a.status_verifikasi !== 'VERIFIED') add('Verifikasi', () => actions.verify(a.id));
  });
  cur = 0;
  paint();
}
function paint() {
  let g;
  $('#pl').innerHTML = hits.map((h, i) => `${h.g !== g ? `<small>${esc(g = h.g)}</small>` : ''}<button role="option" aria-selected="${i === cur}" data-i="${i}">${esc(h.t)}</button>`).join('') || '<p>Tidak ada hasil.</p>';
  $('#pl [aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
}
const openPalette = () => {
  if (!me || $('#modal').open || $('#palette').open) return;
  $('#pq').value = '';
  $('#palette').showModal();
  search();
};
const choose = i => { const h = hits[i]; if (h) { $('#palette').close(); document.activeElement?.blur(); h.go(); } };

const baseRender = render;
render = force => {
  baseRender(force);
  document.querySelectorAll('#main table').forEach(t => {
    const heads = [...t.querySelectorAll('th')].map(th => th.textContent);
    t.querySelectorAll('tbody tr').forEach(tr => [...tr.cells].forEach((td, i) => td.dataset.label = heads[i]));
  });
  document.querySelectorAll('[data-keep]').forEach(el => { if (keep[el.id] && [...el.options].some(o => o.value === keep[el.id])) el.value = keep[el.id]; });
};
const baseMotion = motion;
motion = () => {
  baseMotion();
  $('#find').onclick = openPalette;
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); } });
  $('#pq').oninput = search;
  $('#pq').onkeydown = e => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && hits.length) { e.preventDefault(); cur = (cur + step + hits.length) % hits.length; paint(); }
    if (e.key === 'Enter') { e.preventDefault(); choose(cur); }
  };
  $('#pl').onclick = e => { const b = e.target.closest('[data-i]'); if (b) choose(+b.dataset.i); };
  $('#palette').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };
  $('#main').addEventListener('change', e => {
    const el = e.target;
    if (el.matches('[data-keep]')) { keep[el.id] = el.value; el.blur(); }
    if (el.dataset.flt) { flt[el.dataset.flt] = el.value; el.blur(); render(); }
  });
};

// ---------- Monitor Scan ----------
let scanFilter = 'semua';
const OK_CODES = ['HADIR_AWAL', 'TEPAT_WAKTU', 'TERLAMBAT', 'PULANG', 'KARTU_TERTAUT'];
function diagnose() {
  const all = D.scan.map(r => ({ r, t: Date.parse(r.waktu_scan) }));
  return all.map(({ r, t }) => {
    const repeat = all.filter(x => x.r.uid_kartu === r.uid_kartu && x.t <= t && t - x.t <= 3e5).length > 2;
    const kind = r.kode_hasil === 'SUDAH_SCAN' || repeat ? 'spam' : OK_CODES.includes(r.kode_hasil) || r.berhasil ? 'ok' : 'bad';
    return { ...r, kind };
  });
}
views['Monitor Scan'] = () => {
  const list = diagnose(), spam = list.filter(r => r.kind === 'spam' && new Date(r.waktu_scan).toLocaleDateString('en-CA') === today());
  const rows = list.filter(r => scanFilter === 'semua' || (scanFilter === 'ok' ? r.kind === 'ok' : r.kind !== 'ok'));
  const badge = r => r.kind === 'ok' ? '<span class="tag">BERHASIL</span>' : r.kind === 'spam' ? '<span class="tag spam">⚠️ SPAM / TAP BERULANG</span>' : `<span class="tag bad">DITOLAK / MASALAH</span>`;
  const warn = spam.length ? `<section class="card warn" role="alert"><strong>⚠️ Terdeteksi ${spam.length} tap berulang hari ini.</strong><p>UID: ${[...new Set(spam.map(r => r.uid_kartu))].map(esc).join(', ')}</p></section>` : '';
  return warn + card('Pantauan Tap Live', `<div class="row">${[['semua', 'Semua Aktivitas'], ['masalah', 'Gagal / Ditolak'], ['ok', 'Hanya Berhasil']].map(([v, t]) => btn('scanf', t, v, 'chip' + (scanFilter === v ? '' : ' ghost'))).join('')}${btn('demo', 'Simulasi Layar Tap', '', 'ghost')}${btn('clean', 'Bersihkan Log Lama', '', 'danger push')}</div>` + table(['Waktu', 'Nama', 'Peran', 'UID', 'Mata kuliah', 'Mode', 'Hasil cek', 'Pesan'], rows.map(r => `<tr><td class="mono">${jam(r.waktu_scan)}<br><small>${esc(new Date(r.waktu_scan).toLocaleDateString('id-ID'))}</small></td><td>${esc(r.nama_terdeteksi || 'Kartu Tidak Dikenal')}</td><td class="cap">${esc(r.role_terdeteksi || '-')}</td><td class="mono">${esc(r.uid_kartu)}</td><td>${esc(r.matkul_nama || '-')}</td><td>${esc(r.mode_scan)}</td><td>${badge(r)}</td><td>${esc(r.kode_hasil)}<br><small>${esc(r.pesan_lcd)}</small></td></tr>`)));
};
actions.scanf = v => { scanFilter = v; render(); };
actions.clean = async () => {
  if (!await modal('Bersihkan log lama?', '<p>Semua log scan sebelum hari ini akan dihapus permanen. Rekap presensi tidak berubah.</p>', 'Hapus log')) return;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const { data, error } = await db.from('log_scan_rfid').delete().lt('waktu_scan', start.toISOString()).select('id');
  if (error) toast(error.message, true); else toast(`${data.length} log dihapus`);
  await load();
};
const motion2 = motion;
motion = () => {
  motion2();
  if (me.role === 'admin') db.channel('scan-live').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'log_scan_rfid' }, ({ new: row }) => {
    D.scan = [row, ...D.scan.filter(x => x.id !== row.id)].slice(0, 300);
    showTap(row);
    ticker();
    if (page === 'Monitor Scan') render();
  }).subscribe();
  $('#main').addEventListener('change', e => {
    if (e.target.name !== 'role' || !e.target.closest('#profil')) return;
    const dsn = e.target.value === 'dosen';
    $('#idLabel').textContent = dsn ? 'NIDN / NIP' : 'NIM';
    $('#kelasBox').hidden = dsn;
    $('#kelasBox select').disabled = dsn;
  });
};

// ---------- Lapisan tampilan high-end ----------
const svg = d => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  'Dashboard': 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  'Portal Saya': 'M3 6h18v12H3zM7 10h4v4H7zM14 10h4M14 14h3',
  'Mata Kuliah': 'M4 5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2zM4 20h16',
  'Anggota': 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 4a4 4 0 0 1 0 7M18 15c3 .5 4 3 4 6',
  'Registrasi RFID': 'M5 12a7 7 0 0 1 7-7M8 12a4 4 0 0 1 4-4M12 12h.01M19 12a7 7 0 0 1-7 7M16 12a4 4 0 0 1-4 4',
  'Log Presensi': 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
  'Monitor Scan': 'M3 12h4l3-8 4 16 3-8h4'
};

const baseDash = views.Dashboard;
views.Dashboard = () => {
  const now = new Date(), dow = now.getDay() || 7;
  const list = myCourses().filter(m => m.hari === dow).sort((a, b) => String(a.jam_mulai).localeCompare(b.jam_mulai));
  const agenda = `<section class="card agenda"><h2>Agenda hari ini</h2>${list.length ? `<ol class="line">${list.map(m => `<li class="${now >= at(now, m.jam_selesai) ? 'past' : now >= at(now, m.jam_mulai) ? 'live' : ''}"><strong>${esc(m.nama_matkul)}</strong><p>${jam(m.jam_mulai).slice(0, 5)}–${jam(m.jam_selesai).slice(0, 5)}, ${esc(find('ruangan', m.ruangan_id)?.nama_ruangan || 'ruangan belum diatur')}</p></li>`).join('')}</ol>` : '<p>Tidak ada kuliah hari ini.</p>'}</section>`;
  let tiles = '';
  if (role === 'admin') {
    const t = [['Total anggota', D.anggota.length, 'Anggota'], ['Menunggu verifikasi', D.anggota.filter(a => a.status_verifikasi !== 'VERIFIED').length, 'Anggota'], ['Kartu belum terdaftar', D.kartu.filter(k => !k.anggota_id).length, 'Registrasi RFID'], ['Scan hari ini', D.scan.filter(r => new Date(r.waktu_scan).toLocaleDateString('en-CA') === today()).length, 'Monitor Scan']];
    tiles = `<div class="tiles">${t.map(([label, n, to]) => `<button class="card tile" data-page="${to}">${label}<b data-count="${n}">${n}</b></button>`).join('')}</div>`;
  }
  return `<div class="bento">${baseDash().replace('</section>', () => '</section>' + agenda + tiles)}</div>`;
};

const lastRender = render;
render = force => {
  lastRender(force);
  const bento = $('#main > .bento');
  if (bento && !bento.dataset.split) { bento.dataset.split = '1'; $('#main').append(bento.lastElementChild); }
  if (D.scan[0]) showTap(D.scan[0]);
  document.querySelectorAll('#drawer button, #bottom button').forEach(b => {
    if (!b.querySelector('svg')) b.insertAdjacentHTML('afterbegin', svg(ICON[b.dataset.page] || (b.dataset.act === 'more' ? 'M5 12h.01M12 12h.01M19 12h.01' : 'M10 4H4v16h6M15 8l4 4-4 4M19 12H9')));
  });
  if (page === 'Anggota') $('#main table')?.classList.add('people');
  if (page === 'Anggota' || page === 'Monitor Scan') {
    const col = page === 'Anggota' ? 0 : 1;
    document.querySelectorAll('#main tbody tr').forEach(tr => {
      const td = tr.cells[col];
      if (td.querySelector('.ava')) return;
      const name = td.childNodes[0]?.textContent.trim() || '?';
      td.insertAdjacentHTML('afterbegin', `<span class="ava" aria-hidden="true">${esc(name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</span>`);
    });
  }
};

actions.more = () => { $('#app').classList.add('open'); $('#burger').setAttribute('aria-expanded', true); };
const setTheme = theme;
// ---------- Momen tap langsung ----------
let tapId, tapTimer;
const closeTap = () => { clearTimeout(tapTimer); $('#tap')?.remove(); };
function showTap(r, demo) {
  if (!demo && (role !== 'admin' || r.id === tapId || Date.now() - Date.parse(r.waktu_scan) > 15000)) return;
  tapId = r.id;
  closeTap();
  const kind = demo ? 'ok' : diagnose().find(x => x.id === r.id)?.kind || (r.berhasil ? 'ok' : 'bad');
  const name = r.nama_terdeteksi || 'Kartu Tidak Dikenal';
  const el = Object.assign(document.createElement('div'), { id: 'tap', className: kind, onclick: closeTap });
  el.setAttribute('role', 'alert');
  el.innerHTML = `<span class="orb">${esc(name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</span><h1>${esc(name)}</h1><strong>${kind === 'spam' ? 'TAP BERULANG' : esc(String(r.kode_hasil).replace(/_/g, ' '))}</strong><time>${jam(r.waktu_scan)}</time><p>${esc([r.matkul_nama, r.pesan_lcd].filter(Boolean).join(' · '))}</p><p><small>${demo ? 'Contoh tampilan, tidak disimpan. ' : ''}Ketuk untuk menutup</small></p>`;
  document.body.append(el);
  tapTimer = setTimeout(closeTap, 4500);
}
actions.demo = () => showTap({ id: 'demo', nama_terdeteksi: 'Mahasiswa Contoh', kode_hasil: 'TEPAT_WAKTU', waktu_scan: new Date().toISOString(), matkul_nama: 'Mikroprosesor', pesan_lcd: 'Presensi masuk tercatat' }, true);
addEventListener('keydown', e => e.key === 'Escape' && closeTap());

const paintTheme = t => {
  setTheme(t);
  $('#theme').innerHTML = svg(t === 'dark' ? 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.500 17.500L5 19' : 'M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z');
};
theme = t => {
  if (!document.startViewTransition || !document.documentElement.dataset.theme) return paintTheme(t);
  document.startViewTransition(() => paintTheme(t));
};

const lastMotion = motion;
motion = () => {
  lastMotion();
  if (!$('.ticker')) $('.top').insertAdjacentHTML('afterend', '<div class="ticker"><div></div></div>');
  ticker();
  $('.top').append($('#theme'));
  $('#burger').innerHTML = svg('M4 7h16M4 12h16M4 17h10');
  $('#find').innerHTML = svg('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4');
  $('#focus').innerHTML = svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5');
  $('#main').addEventListener('pointermove', e => {
    const el = e.target.closest('.tile, .stat, .course');
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--x', e.clientX - r.left + 'px');
    el.style.setProperty('--y', e.clientY - r.top + 'px');
  });
};

// ---------- Ringkasan khusus tiap Role ----------
const mine = () => {
  const now = new Date(), dow = now.getDay() || 7;
  const list = myCourses().filter(m => m.hari === dow);
  const row = (k, v) => `<div class="kv"><span>${k}</span>${v}</div>`;
  if (role === 'mahasiswa') return card('Kehadiran saya hari ini', list.map(m => {
    const r = D.ringkas.find(x => x.anggota_id === me.id && x.matkul_id === m.id && x.tanggal === today());
    return row(esc(m.nama_matkul), r ? tag(r.status) : `<span class="tag PENDING">${now < at(now, m.jam_selesai) ? 'Belum tap' : 'Belum tercatat'}</span>`);
  }).join('') || '<p>Tidak ada kuliah hari ini. Selamat beristirahat.</p>');
  if (role === 'dosen') return card('Kelas saya hari ini', list.map(m => {
    const r = D.ringkas.filter(x => x.matkul_id === m.id && x.tanggal === today() && x.role === 'mahasiswa');
    return row(`${esc(m.nama_matkul)} ${esc(m.kelas)}`, `<strong>${r.filter(x => ['HADIR_AWAL', 'TEPAT_WAKTU', 'TERLAMBAT'].includes(x.status)).length} hadir dari ${r.length} tercatat</strong>`);
  }).join('') || '<p>Tidak ada jadwal mengajar hari ini.</p>');
  const last = D.scan[0], scans = D.scan.filter(r => new Date(r.waktu_scan).toLocaleDateString('en-CA') === today());
  return card('Status Sistem', row('Mode alat saat ini', `<span class="tag ${D.set?.mode_scan === 'PRESENSI' ? '' : 'PENDING'}">${esc(D.set?.mode_scan || '-')}</span>`)
    + row('Tap terakhir', `<strong>${last ? esc(new Date(last.waktu_scan).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })) : 'Belum ada'}</strong>`)
    + row('Tap ditolak', `<strong>${scans.filter(r => !r.berhasil).length} dari ${scans.length}</strong>`)
    + row('Belum punya kartu', `<strong>${D.anggota.filter(a => !nCards(a.id)).length}</strong>`));
};
const dashBase = views.Dashboard;
views.Dashboard = () => dashBase().replace(/<section class="card agenda">[\s\S]*?<\/section>/, a => a + mine());

// ---------- Teks berjalan & isi Dashboard ----------
const onToday = r => new Date(r.waktu_scan).toLocaleDateString('en-CA') === today();
function ticker() {
  const box = $('.ticker div');
  if (!box) return;
  // Jam scan hanya tersedia bagi Admin; Role lain melihat status dari rekap yang boleh mereka baca.
  const items = role === 'admin'
    ? D.scan.filter(onToday).slice(0, 12).map(r => `${r.nama_terdeteksi || 'Kartu tidak dikenal'} tap pukul ${jam(r.waktu_scan)}${r.berhasil ? '' : ' (ditolak)'}`)
    : D.ringkas.filter(r => r.tanggal === today()).slice(-12).reverse().map(r => `${r.nama} tercatat ${String(r.status).replace(/_/g, ' ')} di ${r.nama_matkul}`);
  const list = items.length ? items : ['Menunggu scan pertama hari ini', 'POLNES SmartAttend siap menerima kartu'];
  const h = new Date().getHours();
  const sapa = h < 11 ? 'Selamat pagi ☀️' : h < 15 ? 'Selamat siang 🌤️' : h < 18 ? 'Selamat sore 🌇' : 'Selamat malam 🌙';
  const isi = [sapa, ...list, 'Tips: tap pulang minimal 30 menit setelah masuk 💡'];
  const set1 = isi.map(t => `<span>${esc(t)}</span>`).join('');
  const html = set1 + set1;
  if (box.dataset.html !== html) box.style.setProperty('--t', Math.max(24, isi.join('').length / 5) + 's');
  setHTML(box, html);
}
function extras() {
  const seg = [['Hadir', ['HADIR_AWAL', 'TEPAT_WAKTU'], '#34a36b'], ['Terlambat', ['TERLAMBAT'], '#e0a526'], ['Tidak hadir', ['IZIN', 'SAKIT', 'ALPHA'], '#d6493e']];
  const rows = role === 'mahasiswa' ? D.ringkas.filter(r => r.anggota_id === me.id) : D.ringkas;
  const n = seg.map(s => rows.filter(r => s[1].includes(r.status)).length), total = n.reduce((a, b) => a + b, 0);
  let at0 = 0;
  const cone = total ? n.map((v, i) => `${seg[i][2]} ${at0}% ${at0 += v / total * 100}%`).join(',') : 'var(--line) 0 100%';
  const donut = card('Sebaran kehadiran', `<div class="row"><div class="donut" style="background:conic-gradient(${cone})" aria-hidden="true"></div><div>${seg.map((s, i) => `<p><b style="color:${s[2]}">●</b> ${s[0]}: <strong>${n[i]}</strong></p>`).join('')}<p>Hari ini dan kemarin</p></div></div>`);
  let second;
  if (role === 'admin') {
    const hrs = Array.from({ length: 15 }, (_, i) => D.scan.filter(r => onToday(r) && new Date(r.waktu_scan).getHours() === i + 6).length), max = Math.max(1, ...hrs);
    second = card('Tap per jam hari ini', `<div class="hours">${hrs.map((v, i) => `<i style="height:${v / max * 100}%;animation-delay:${i * 40}ms" title="${i + 6}.00: ${v} tap"></i>`).join('')}</div><p class="mono">06.00 sampai 20.00</p>`);
  } else second = card('Aturan tap', '<p>Tap masuk dibuka 30 menit sebelum kuliah.</p><p>Tap pulang setelah minimal 30 menit di kelas.</p><p>Tempelkan kartu cukup satu kali.</p>');
  const shots = IMG.map(x => `<figure><img src="/${x}.jpg" alt="" loading="lazy"><figcaption>${x.replace(/_/g, ' ').toUpperCase()}</figcaption></figure>`).join('');
  return donut + second + `<section class="card gallery wide"><h2>Mata kuliah di kampus</h2><div class="track">${shots}${shots}</div></section>`;
}
const extraRender = render;
render = force => {
  extraRender(force);
  ticker();
  let box = $('#main > .extra');
  if (page !== 'Dashboard') return box?.remove();
  if (!box) { box = Object.assign(document.createElement('div'), { className: 'extra' }); $('#main').append(box); }
  setHTML(box, extras());
};

(async () => {
  let saved;
  try { saved = localStorage.getItem('theme'); } catch {}
  theme(saved || 'light');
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
    $('#app').hidden = false;
    $('#main').innerHTML = '<div class="skel"></div>'.repeat(3);
    let snap;
    try { snap = JSON.parse(localStorage.getItem('snap')); } catch {}
    if (snap?.me?.user_id !== session.user.id) snap = null;
    let ready = false;
    const start = data => {
      me = data;
      role = MENU[me.role] ? me.role : 'mahasiswa';
      $('#preview').hidden = me.role !== 'admin';
      if (!ready) { ready = true; bind(); motion(); }
    };
    if (snap) { Object.assign(D, { kartu: snap.kartu, prodi: snap.prodi }); start(snap.me); render(); $('#main').innerHTML = '<div class="skel"></div>'.repeat(3); last = ''; shownPage = null; }
    const { data, error } = await db.from('anggota').select('*').eq('user_id', session.user.id).single();
    if (error) throw error;
    start(data);
    await load();
  } catch (err) {
    console.error(err);
    $('#login').hidden = !!me;
    toast('Gagal memuat data. Muat ulang halaman.', true);
  }
})();
// ---------- Lapisan tampilan: sapaan, emoji, angka naik (tidak menyentuh data) ----------
(() => {
  const EMO = { 'Status Sistem': ['📡', 'Kondisi alat RFID'], 'Tampilan Kartu': ['🎴', 'Daftar kelas'], 'Pantauan Tap Live': ['🛰️', 'Tap masuk otomatis'], 'Anggota': ['🧑‍🎓', 'Warga kampus terdaftar'], 'Log presensi': ['🗂️', 'Rekap kehadiran'], 'Pilih Dulu, Baru Tap': ['👉', 'Pilih nama, lalu tempel kartu'], 'Tap Dulu, Baru Hubungkan': ['💳', 'Tempel kartu, lalu pilih pemilik'], 'Jadwal mata kuliah': ['📚', 'Jadwal kelas'], 'Isi Otomatis Jadwal Kuliah': ['⚡', 'Template 7 mata kuliah'] };
  let shown; const seen = new Map(), still = matchMedia('(prefers-reduced-motion: reduce)');
  const paint = () => {
    const main = document.getElementById('main');
    main.querySelectorAll('h2').forEach(h => {
      const e = EMO[h.textContent.trim()];
      if (e) h.insertAdjacentHTML('afterbegin', `<button type="button" class="emo" title="${e[1]}" aria-label="${e[1]}" data-tip="${e[1]}">${e[0]}</button>`);
    });
    const h1 = main.querySelector('.kh ~ h1');
    if (h1 && !h1.dataset.hi) { const j = new Date().getHours(); h1.dataset.hi = `Selamat ${j < 11 ? 'pagi' : j < 15 ? 'siang' : j < 18 ? 'sore' : 'malam'} 👋`; }
    const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (n.parentNode.tagName !== 'OPTION' && /obyek/i.test(n.data)) n.data = n.data.replace(/OBYEK/g, 'OBJEK').replace(/Obyek/g, 'Objek');
    if (shown !== page) { shown = page; seen.clear(); }
    main.querySelectorAll('.stat b, .tile b').forEach(b => {
      const key = [...b.parentNode.childNodes].filter(n => n !== b).map(n => n.textContent).join(''), end = b.textContent;
      if (seen.get(key) === end) return;
      seen.set(key, end);
      const m = end.match(/^(\d+)(%?)$/);
      if (!m || still.matches) return;
      const t0 = performance.now();
      const step = t => { const k = Math.min(1, (t - t0) / 700); b.firstChild.data = Math.round(m[1] * (1 - (1 - k) ** 3)) + m[2]; if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  };
  new MutationObserver(paint).observe(document.getElementById('main'), { childList: true, subtree: true });
  document.addEventListener('click', ev => { const b = ev.target.closest('.emo'); if (b) toast(b.dataset.tip); });
})();