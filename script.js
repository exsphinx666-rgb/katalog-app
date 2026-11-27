// ====== PENGATURAN: ubah 3 baris ini ======
var API_URL = 'https://script.google.com/macros/s/AKfycbzdmlppfribbSKRUDRqGYW6FM-3Md8xLTAXpwsH_rEmYjGTm7uqzOR30Dax5JsI2W2wmQ/exec';   // Web app URL dari Tahap 3
var BOT_USERNAME = 'Tahanpelanbot';    // tanpa @, contoh: vlogdimas_bot
var APP_SHORT = 'katalog';                  // dipakai di Tahap 5
// ==========================================

var tg = window.Telegram && window.Telegram.WebApp;
var initData = tg ? tg.initData : '';
var $ = function (id) { return document.getElementById(id); };
var videos = [], mode = 'grid', cur = null, thumbs = {}, toastTimer;
var cat = 'Semua', sortBy = 'baru';
var FAV_CHIP = '♥ Favorit';
var favs = {}, seen = {};
var queue = [], active = 0;

function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function hue(id) {
  var h = 0;
  for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
}
function grad(id) {
  var h = hue(id);
  return 'linear-gradient(160deg,hsl(' + h + ',55%,38%),hsl(' + ((h + 40) % 360) + ',60%,16%))';
}
function toast(m) {
  var e = $('toast');
  e.textContent = m;
  e.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { e.classList.remove('on'); }, 2800);
}
function setStatus(t) { $('status').textContent = t; }

// ---- penyimpanan favorit dan riwayat (Telegram CloudStorage) ----
var useCloud = !!(tg && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast('6.9'));
function storeGet(keys, cb) {
  if (useCloud) {
    tg.CloudStorage.getItems(keys, function (err, vals) { cb(err ? {} : (vals || {})); });
  } else {
    var o = {};
    keys.forEach(function (k) {
      try { o[k] = localStorage.getItem(k) || ''; } catch (e) { o[k] = ''; }
    });
    cb(o);
  }
}
function storeSet(key, val) {
  if (useCloud) {
    tg.CloudStorage.setItem(key, val, function () {});
  } else {
    try { localStorage.setItem(key, val); } catch (e) {}
  }
}
function listToObj(s) {
  var o = {};
  String(s || '').split(',').forEach(function (x) {
    x = x.trim();
    if (x) o[x] = 1;
  });
  return o;
}
function objToList(o) { return Object.keys(o).join(','); }

function updateFavBtn() {
  if (!cur) return;
  var on = !!favs[cur.id];
  var b = $('fav');
  b.textContent = on ? '♥ Tersimpan di Favorit' : '♡ Simpan ke Favorit';
  b.classList.toggle('on', on);
}
function toggleFav() {
  if (favs[cur.id]) delete favs[cur.id]; else favs[cur.id] = 1;
  storeSet('fav', objToList(favs));
  updateFavBtn();
  buildChips();
  render();
}
function markSeen(id) {
  if (seen[id]) return;
  seen[id] = 1;
  storeSet('seen', objToList(seen));
}

// ---- komunikasi dengan backend ----
function apiGet(params) {
  var q = Object.keys(params).map(function (k) {
    return k + '=' + encodeURIComponent(params[k]);
  }).join('&');
  return fetch(API_URL + '?' + q + '&initData=' + encodeURIComponent(initData))
    .then(function (r) { return r.json(); });
}
function apiSend(id) {
  return fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'send', initData: initData, id: id })
  }).then(function (r) { return r.json(); });
}

// ---- thumbnail (dimuat saat kartu terlihat, maksimal 3 sekaligus) ----
function applyThumb(el, data) {
  if (!data) return;
  el.style.backgroundImage = 'url(' + data + ')';
  el.classList.add('has');
}
function pump() {
  while (active < 3 && queue.length) {
    var job = queue.shift();
    active++;
    (function (job) {
      apiGet({ action: 'thumb', id: job.id }).then(function (r) {
        thumbs[job.id] = (r.ok && r.data) ? r.data : null;
        applyThumb(job.el, thumbs[job.id]);
      }).catch(function () {}).then(function () { active--; pump(); });
    })(job);
  }
}
function loadThumb(id, el) {
  if (thumbs[id] !== undefined) { applyThumb(el, thumbs[id]); return; }
  queue.push({ id: id, el: el });
  pump();
}
var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (es) {
  es.forEach(function (e) {
    if (e.isIntersecting) {
      io.unobserve(e.target);
      loadThumb(e.target.getAttribute('data-thumb'), e.target);
    }
  });
}, { rootMargin: '200px' }) : null;

// ---- kategori ----
function buildChips() {
  var seenCat = {}, list = ['Semua', FAV_CHIP];
  videos.forEach(function (v) {
    var k = String(v.kategori || '').trim();
    if (k && !seenCat[k]) { seenCat[k] = 1; list.push(k); }
  });
  $('chips').innerHTML = list.map(function (k) {
    return '<button class="chip' + (k === cat ? ' on' : '') + '" data-k="' + esc(k) + '">' + esc(k) + '</button>';
  }).join('');
}

// ---- katalog ----
function render() {
  var q = $('q').value.trim().toLowerCase(), L = $('list');
  var r = videos.filter(function (v) {
    if (cat === FAV_CHIP) {
      if (!favs[v.id]) return false;
    } else if (cat !== 'Semua' && String(v.kategori).trim() !== cat) {
      return false;
    }
    return (v.id + ' ' + v.judul + ' ' + v.pemeran).toLowerCase().indexOf(q) > -1;
  });
  r.sort(function (a, b) {
    if (sortBy === 'az') return String(a.judul).localeCompare(String(b.judul), 'id');
    if (sortBy === 'lama') return a.idx - b.idx;
    return b.idx - a.idx;
  });
  $('count').textContent = r.length + ' konten';
  L.className = 'list ' + (mode === 'grid' ? 'grid' : 'row');
  if (!r.length) {
    L.innerHTML = '';
    if (cat === FAV_CHIP && !q) {
      setStatus('Belum ada favorit. Buka sebuah video, lalu tekan Simpan ke Favorit.');
    } else {
      setStatus(videos.length ? 'Tidak ada hasil. Coba kode, judul, atau nama pemeran lain.' : 'Belum ada konten.');
    }
    return;
  }
  setStatus('');
  L.innerHTML = r.map(function (v) {
    var tag = ((favs[v.id] ? '♥ ' : '') + (seen[v.id] ? '✓' : '')).trim();
    return '<button class="card" data-id="' + esc(v.id) + '">' +
      '<div class="th" style="background-image:' + grad(v.id) + '"' +
      (v.ada_thumb ? ' data-thumb="' + esc(v.id) + '"' : '') + '>' +
      (tag ? '<span class="bdg">' + tag + '</span>' : '') +
      '<span class="code">' + esc(v.id) + '</span><span class="dur">' + esc(v.durasi) + '</span></div>' +
      '<div class="info"><b>' + esc(v.id) + ' · ' + esc(v.judul) + '</b><small>' + esc(v.pemeran) + '</small></div></button>';
  }).join('');
  if (io) {
    L.querySelectorAll('.th[data-thumb]').forEach(function (el) { io.observe(el); });
  }
}

// ---- halaman ----
function showView(name) {
  $('home').classList.toggle('on', name === 'home');
  $('detail').classList.toggle('on', name === 'detail');
  window.scrollTo(0, 0);
  if (tg) { if (name === 'detail') tg.BackButton.show(); else tg.BackButton.hide(); }
}
function goHome() { showView('home'); }
function openDetail(id) {
  var v = videos.filter(function (x) { return x.id === id; })[0];
  if (!v) { toast('Konten tidak ditemukan'); return; }
  cur = v;
  var b = $('dBanner');
  b.classList.remove('has');
  b.style.backgroundImage = grad(v.id);
  $('dCode').textContent = v.id;
  $('dTitle').textContent = v.id + ' · ' + v.judul;
  $('dMeta').textContent = v.pemeran + ' • ' + v.durasi + (seen[v.id] ? ' • Sudah ditonton' : '');
  $('dSyn').textContent = v.deskripsi;
  var w = $('watch');
  w.disabled = false;
  w.textContent = 'Tonton Sekarang';
  updateFavBtn();
  if (v.ada_thumb) loadThumb(v.id, b);
  showView('detail');
}

// ---- tombol ----
$('list').addEventListener('click', function (e) {
  var c = e.target.closest('.card');
  if (c) openDetail(c.getAttribute('data-id'));
});
$('chips').addEventListener('click', function (e) {
  var c = e.target.closest('.chip');
  if (!c) return;
  cat = c.getAttribute('data-k');
  buildChips();
  render();
});
$('sort').onchange = function () { sortBy = this.value; render(); };
$('q').addEventListener('input', render);
$('bGrid').onclick = function () { mode = 'grid'; $('bGrid').classList.add('on'); $('bRow').classList.remove('on'); render(); };
$('bRow').onclick = function () { mode = 'row'; $('bRow').classList.add('on'); $('bGrid').classList.remove('on'); render(); };
$('back').onclick = goHome;
$('fav').onclick = toggleFav;

$('watch').onclick = function () {
  var b = $('watch');
  if (b.disabled) return;
  b.disabled = true;
  b.textContent = 'Mengirim video...';
  apiSend(cur.id).then(function (r) {
    if (!r.ok) throw new Error(r.error || 'Gagal');
    b.textContent = 'Terkirim ✓';
    markSeen(cur.id);
    render();
    if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
    toast('Video dikirim ke chat bot');
    setTimeout(function () { if (tg) tg.close(); }, 1500);
  }).catch(function (e) {
    b.disabled = false;
    b.textContent = 'Tonton Sekarang';
    toast('Gagal: ' + e.message);
  });
};

$('share').onclick = function () {
  var link = 'https://t.me/' + BOT_USERNAME + '/' + APP_SHORT + '?startapp=' + encodeURIComponent(cur.id);
  if (tg) {
    tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(link) +
      '&text=' + encodeURIComponent('Lihat ini: ' + cur.judul));
  } else {
    toast(link);
  }
};

// ---- mulai ----
function init() {
  if (tg) {
    tg.ready();
    tg.expand();
    try { tg.setHeaderColor('#0e1621'); tg.setBackgroundColor('#0e1621'); } catch (e) {}
    tg.BackButton.onClick(goHome);
  }
  if (!initData) {
    setStatus('Buka halaman ini lewat bot Telegram, bukan lewat browser.');
    return;
  }
  setStatus('Memuat katalog...');
  storeGet(['fav', 'seen'], function (vals) {
    favs = listToObj(vals.fav);
    seen = listToObj(vals.seen);
    apiGet({ action: 'videos' }).then(function (r) {
      if (!r.ok) throw new Error(r.error);
      videos = r.videos;
      videos.forEach(function (v, i) { v.idx = i; });
      buildChips();
      render();
      var sp = tg.initDataUnsafe && tg.initDataUnsafe.start_param;
      if (sp) openDetail(sp);
    }).catch(function (e) {
      var m = String(e.message || e);
      setStatus(m.indexOf('Akses ditolak') > -1
        ? 'Akun Anda belum terdaftar. Hubungi pemilik katalog.'
        : 'Gagal memuat: ' + m + '. Tutup lalu buka ulang.');
    });
  });
}
init();
