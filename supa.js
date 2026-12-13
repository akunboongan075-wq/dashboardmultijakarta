/* supa.js - penghubung Supabase untuk Dashboard Multi Brand Jakarta.
   Isi: layar login, pengecekan peran (admin / leader), dan pengambilan file data dari penyimpanan PRIVATE.
   Hanya dua nilai di bawah yang berasal dari proyek Supabase Anda. Keduanya memang publik dan aman ada di file ini.
   JANGAN PERNAH menaruh kunci "secret" atau "service_role" di sini. */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://lqfvthlfaymraodrmepy.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_UnH29qku1R-dzavsulvAdg_9q6AJwLf';
  var BUCKET = 'dashboardtoko';
  var ALLOWED = ['admin', 'leader'];   // peran yang boleh membuka dashboard

  if (!window.supabase || !window.supabase.createClient) {
    document.documentElement.style.visibility = '';
    document.body && (document.body.textContent = 'Gagal memuat supabase.js. Pastikan file supabase.js ada di folder yang sama.');
    return;
  }

  var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  var SB = window.SB = { client: sb, bucket: BUCKET, authed: false, role: null, nama: null };

  /* ---------- Keluar otomatis bila tidak dipakai ---------- */
  var BATAS_DIAM = 5 * 60 * 1000;                 // 5 menit; ubah angka 5 bila perlu
  var KUNCI_AKTIF = 'dashboardLastActive_v1', KUNCI_HABIS = 'dashboardIdleOut_v1';
  var simpanTerakhir = 0, sedangKeluar = false;
  function baca(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function tulis(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
  function kedaluwarsa() { var t = Number(baca(KUNCI_AKTIF)); return t > 0 && Date.now() - t > BATAS_DIAM; }
  function catatAktif() { simpanTerakhir = Date.now(); tulis(KUNCI_AKTIF, String(simpanTerakhir)); }
  function cekDiam() {
    if (!SB.authed || sedangKeluar || window !== window.top || !kedaluwarsa()) return;
    sedangKeluar = true;
    document.documentElement.style.visibility = 'hidden';   // data langsung disembunyikan
    tulis(KUNCI_HABIS, '1');
    SB.logout().then(function () { location.reload(); });
  }
  function adaAktivitas() {
    if (!SB.authed) return;
    if (kedaluwarsa()) return cekDiam();           // sudah lewat batas: jangan diperpanjang
    if (Date.now() - simpanTerakhir > 2000) catatAktif();
  }
  ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'touchmove', 'wheel', 'scroll', 'input'].forEach(function (n) {
    window.addEventListener(n, adaAktivitas, { capture: true, passive: true });
  });
  setInterval(cekDiam, 5000);
  document.addEventListener('visibilitychange', cekDiam);
  window.addEventListener('focus', cekDiam);

  /* ---------- Cek login + peran (dicek ke server, bukan hanya ke browser) ---------- */
  SB.verify = async function () {
    try {
      var s = await sb.auth.getSession();
      if (!s.data || !s.data.session) return { ok: false, why: 'login' };
      if (kedaluwarsa()) {                          // aplikasi ditutup / ditinggal lebih dari batas
        tulis(KUNCI_HABIS, '1'); await SB.logout();
        return { ok: false, why: 'login' };
      }
      var u = await sb.auth.getUser();
      if (u.error || !u.data || !u.data.user) {
        return { ok: false, why: u.error && !u.error.status ? 'jaringan' : 'login' };
      }
      var p = await sb.from('profiles').select('peran,nama').eq('id', u.data.user.id).maybeSingle();
      if (p.error || !p.data || ALLOWED.indexOf(p.data.peran) < 0) return { ok: false, why: 'akses' };
      SB.authed = true; SB.role = p.data.peran; SB.nama = p.data.nama;
      catatAktif(); tulis(KUNCI_HABIS, null);
      return { ok: true };
    } catch (e) {
      return { ok: false, why: 'jaringan' };
    }
  };

  /* ---------- Keluar: hapus sesi di perangkat ini + data stok yang disimpan di browser ---------- */
  SB.logout = async function () {
    try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
    try { indexedDB.deleteDatabase('stokbot'); } catch (e) {}
    SB.authed = false; SB.role = null;
  };

  /* ---------- Ambil file data dari penyimpanan private ----------
     Meniru bentuk fetch() supaya kode dashboard yang lama hampir tidak perlu diubah:
     hasilnya punya .ok, .status, .headers.get('ETag' / 'Last-Modified' / 'Content-Length') dan .arrayBuffer(). */
  SB.dataFetch = async function (name, opts) {
    await SB.ready;
    var method = (opts && opts.method) || 'GET';
    function bad(code) {
      return {
        ok: false, status: code, headers: { get: function () { return null; } },
        arrayBuffer: function () { return Promise.reject(new Error('File data tidak tersedia atau tidak ada akses')); }
      };
    }
    var L = await sb.storage.from(BUCKET).list('', { limit: 100, search: name });
    if (L.error) return bad(500);
    var f = (L.data || []).filter(function (x) { return x.name === name; })[0];
    if (!f) return bad(404);
    var md = f.metadata || {};
    var h = {
      'etag': md.eTag || md.etag || f.id || '',
      'last-modified': new Date(f.updated_at || f.created_at).toUTCString(),
      'content-length': String(md.size || md.contentLength || '')
    };
    var headers = { get: function (k) { var v = h[String(k).toLowerCase()]; return v ? v : null; } };
    if (method === 'HEAD') return { ok: true, status: 200, headers: headers };
    var S = await sb.storage.from(BUCKET).createSignedUrl(name, 120);
    if (S.error || !S.data) return bad(403);
    var r = await fetch(S.data.signedUrl, { cache: 'no-store' });
    if (!r.ok) return bad(r.status);
    return { ok: true, status: 200, headers: headers, arrayBuffer: function () { return r.arrayBuffer(); } };
  };

  /* ---------- Layar login (hanya dipakai index.html) ---------- */
  function buildLogin(pesanAwal) {
    var css = document.createElement('style');
    css.textContent =
      '#sbLogin{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;' +
      'background:#12151C;color:#F3F4F7;font:15px/1.5 "Plus Jakarta Sans","Manrope",-apple-system,"Segoe UI",Arial,sans-serif}' +
      '#sbLogin .kotak{width:100%;max-width:360px;background:#1B1F2B;border:1px solid #333B4E;border-radius:18px;padding:26px 22px;box-shadow:0 10px 28px rgba(0,0,0,.45)}' +
      '#sbLogin h1{font-size:20px;font-weight:800;margin-bottom:4px;color:#fff}' +
      '#sbLogin p.sub{color:#4ADE9C;font-weight:700;font-size:13px;margin-bottom:18px}' +
      '#sbLogin label{display:block;font-weight:700;font-size:13px;margin:12px 0 4px}' +
      '#sbLogin input{width:100%;min-height:46px;border:1px solid #333B4E;border-radius:12px;background:#232838;color:#F3F4F7;padding:10px 12px;font:inherit}' +
      '#sbLogin button{width:100%;min-height:48px;margin-top:18px;border:0;border-radius:12px;background:#2563eb;color:#fff;font:inherit;font-weight:800;cursor:pointer}' +
      '#sbLogin button:disabled{opacity:.5;cursor:default}' +
      '#sbLogin .pesan{min-height:20px;margin-top:12px;font-size:13px;font-weight:600;color:#FFA98F}' +
      '@media (prefers-color-scheme:light){#sbLogin{background:#F3F5F9;color:#2B303B}#sbLogin .kotak{background:#fff;border-color:#E3E7EF;box-shadow:0 10px 24px rgba(20,30,60,.10)}' +
      '#sbLogin h1{color:#12151C}#sbLogin p.sub{color:#0F9D66}#sbLogin input{background:#EDF0F6;border-color:#E3E7EF;color:#2B303B}#sbLogin .pesan{color:#DC5B3E}}';
    document.head.appendChild(css);

    var wrap = document.createElement('div');
    wrap.id = 'sbLogin';
    var box = document.createElement('div'); box.className = 'kotak';
    var h1 = document.createElement('h1'); h1.textContent = 'Dashboard Multi Brand Jakarta';
    var sub = document.createElement('p'); sub.className = 'sub'; sub.textContent = 'Masuk untuk melanjutkan';
    var form = document.createElement('form'); form.noValidate = true;

    var l1 = document.createElement('label'); l1.textContent = 'Email'; l1.htmlFor = 'sbEmail';
    var email = document.createElement('input'); email.id = 'sbEmail'; email.type = 'email'; email.autocomplete = 'username'; email.required = true;
    var l2 = document.createElement('label'); l2.textContent = 'Password'; l2.htmlFor = 'sbPass';
    var pass = document.createElement('input'); pass.id = 'sbPass'; pass.type = 'password'; pass.autocomplete = 'current-password'; pass.required = true;
    var btn = document.createElement('button'); btn.type = 'submit'; btn.textContent = 'Masuk';
    var msg = document.createElement('div'); msg.className = 'pesan'; msg.setAttribute('role', 'alert'); msg.textContent = pesanAwal || '';

    [l1, email, l2, pass, btn, msg].forEach(function (n) { form.appendChild(n); });
    [h1, sub, form].forEach(function (n) { box.appendChild(n); });
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    setTimeout(function () { email.focus(); }, 50);
    return { wrap: wrap, form: form, email: email, pass: pass, btn: btn, msg: msg };
  }

  /* index.html memanggil ini: tampilkan login sampai berhasil, lalu resolve. */
  SB.requireLogin = function () {
    return new Promise(function (resolve) {
      function selesai(ui) { if (ui) ui.wrap.remove(); resolve(); }
      SB.verify().then(function (v) {
        if (v.ok) return selesai(null);
        var awal = v.why === 'akses' ? 'Akun ini belum diberi akses. Hubungi admin.' :
                   v.why === 'jaringan' ? 'Tidak bisa menghubungi server. Periksa koneksi internet.' :
                   baca(KUNCI_HABIS) ? 'Tidak digunakan selama 5 menit. Silakan masuk kembali.' : '';
        if (v.why === 'akses') SB.logout();
        var ui = buildLogin(awal);
        ui.form.addEventListener('submit', async function (e) {
          e.preventDefault();
          if (!ui.email.value.trim() || !ui.pass.value) { ui.msg.textContent = 'Isi email dan password.'; return; }
          ui.btn.disabled = true; ui.msg.textContent = 'Memeriksa...';
          var r = await sb.auth.signInWithPassword({ email: ui.email.value.trim(), password: ui.pass.value });
          if (r.error) {
            ui.btn.disabled = false; ui.pass.value = '';
            ui.msg.textContent = r.error.status ? 'Email atau password salah.' : 'Tidak bisa menghubungi server. Periksa koneksi internet.';
            return;
          }
          tulis(KUNCI_AKTIF, null);                  // login baru: hitung waktu dari nol
          var v2 = await SB.verify();
          if (!v2.ok) {
            await SB.logout();
            ui.btn.disabled = false; ui.pass.value = '';
            ui.msg.textContent = v2.why === 'akses' ? 'Akun ini belum diberi akses. Hubungi admin.' : 'Gagal masuk. Coba lagi.';
            return;
          }
          selesai(ui);
        });
      });
    });
  };

  /* ---------- Halaman anak (dashboard, stokbot, olah-data, sop): wajib login ---------- */
  if (window.SB_SHELL) {
    SB.ready = new Promise(function (resolve) {
      var t = setInterval(function () { if (SB.authed) { clearInterval(t); resolve(); } }, 100);
    });
  } else {
    document.documentElement.style.visibility = 'hidden';   // sembunyikan sampai login terbukti
    SB.ready = SB.verify().then(function (v) {
      if (v.ok) { document.documentElement.style.visibility = ''; return; }
      try { (window.top || window).location.replace('index.html'); } catch (e) { location.replace('index.html'); }
      return new Promise(function () {});
    });
  }
})();
