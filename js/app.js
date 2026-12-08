import { MODES, getIsochrone, geocode, reverseGeocode, fetchOsmPlaces, fetchGooglePlaces, mergePlaces } from './sources.js';
import { haversine, pointInGeometry, areaKm2 } from './geo.js';
import { DISHES, DISH_BY_ID, classify, dishesForQuery, plain } from './dishes.js';
import { isOpenNow } from './hours.js';
import { videosFor, addVideo, removeVideo } from './tiktok.js';
import { createWheel } from './wheel.js';

const $ = (id) => document.getElementById(id);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DEFAULT_CENTER = { lat: 21.0285, lng: 105.8542 }; // Hồ Gươm, Hà Nội
const PAGE = 15;

const state = {
  center: null,
  place: { label: '', area: '', city: '' },
  mode: localStorage.getItem('mode') || 'motor_scooter',
  minutes: +(localStorage.getItem('minutes') || 15),
  iso: null,
  places: [],
  query: '',
  dish: null,
  sort: 'distance',
  minRating: 0,
  prices: new Set([0, 1, 2, 3, 4]),
  openNow: false,
  hasReview: false,
  hasTiktok: false,
  filter: '',
  view: 'group',
  shown: {},
  focusId: null,
};

// ---------------- Bản đồ ----------------
const map = L.map('map', { zoomControl: true }).setView([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], 14);
// Nền OpenStreetMap, được làm nhạt màu bằng CSS (.leaflet-tile-pane) để ghim quán nổi bật
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);

// Chú thích màu ghim
const legend = L.control({ position: 'bottomleft' });
legend.onAdd = () => {
  const d = L.DomUtil.create('div', 'map-legend');
  d.innerHTML = '<span><i class="k-food"></i>Món ăn</span><span><i class="k-generic"></i>Quán ăn chung</span><span><i class="k-drink"></i>Đồ uống</span>';
  return d;
};
legend.addTo(map);

const centerMarker = L.marker([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], {
  draggable: false,
  icon: L.divIcon({ className: 'center-pin', html: '📍', iconSize: [30, 30], iconAnchor: [15, 28] }),
  zIndexOffset: 1000,
});
let isoLayer = null;
const cluster = L.markerClusterGroup({
  showCoverageOnHover: false,
  maxClusterRadius: 45,
  disableClusteringAtZoom: 18,
  iconCreateFunction: (c) => {
    const n = c.getChildCount();
    const size = n < 10 ? 34 : n < 100 ? 40 : 46;
    return L.divIcon({ className: 'pin-cluster', html: `<span>${n}</span>`, iconSize: [size, size] });
  },
});
map.addLayer(cluster);
const markerById = new Map();

// Tâm bản đồ được KHÓA mặc định: bấm vào bản đồ (hay bấm hụt vào quán) không làm đổi vị trí.
// Muốn đổi tâm thì bật chế độ "Chọn tâm", bấm một điểm (hoặc kéo ghim), tâm tự khóa lại.
let pickMode = false;
const lockCtl = L.control({ position: 'topright' });
lockCtl.onAdd = () => {
  const b = L.DomUtil.create('button', 'lock-ctl');
  b.type = 'button';
  L.DomEvent.disableClickPropagation(b);
  b.onclick = () => setPickMode(!pickMode);
  return b;
};
lockCtl.addTo(map);

function setPickMode(on) {
  pickMode = on;
  map.getContainer().classList.toggle('picking', on);
  on ? centerMarker.dragging?.enable() : centerMarker.dragging?.disable();
  const txt = on ? '📌 Bấm bản đồ để chọn tâm · Hủy' : '🔒 Tâm đã khóa · Đổi tâm';
  const ctl = lockCtl.getContainer();
  if (ctl) { ctl.textContent = txt; ctl.classList.toggle('on', on); }
  $('pickBtn').textContent = on ? '✖ Hủy chọn tâm' : '📌 Chọn tâm trên bản đồ';
  $('pickBtn').classList.toggle('on', on);
}

map.on('click', (e) => {
  if (!pickMode) return;
  setPickMode(false);
  setCenter(e.latlng, { pan: false });
});
centerMarker.on('dragend', () => { setPickMode(false); setCenter(centerMarker.getLatLng(), { pan: false }); });

// ---------------- Vị trí ----------------
let isoTimer, isoCtrl;
async function setCenter(latlng, { pan = true, label } = {}) {
  state.center = { lat: latlng.lat, lng: latlng.lng };
  centerMarker.setLatLng(latlng);
  if (!map.hasLayer(centerMarker)) centerMarker.addTo(map);
  if (pan) map.setView(latlng, Math.max(map.getZoom(), 15));
  $('centerLabel').textContent = label || `📍 ${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)} — đang lấy địa chỉ…`;
  reverseGeocode(latlng.lat, latlng.lng).then((r) => {
    if (state.center?.lat !== latlng.lat) return;
    state.place = r;
    $('centerLabel').textContent = '📍 ' + (label || r.label);
  });
  scheduleIso();
}

function scheduleIso() {
  clearTimeout(isoTimer);
  isoTimer = setTimeout(updateIso, 350);
}

async function updateIso() {
  if (!state.center) return;
  isoCtrl?.abort();
  isoCtrl = new AbortController();
  const m = MODES[state.mode];
  $('areaInfo').textContent = `Đang tính vùng ${m.label.toLowerCase()} ${state.minutes} phút…`;
  try {
    const iso = await getIsochrone(state.center, state.mode, state.minutes, isoCtrl.signal);
    state.iso = iso;
    drawIso();
    const km2 = areaKm2(iso.geometry);
    $('areaInfo').textContent = iso.source === 'valhalla'
      ? `Vùng đi được trong ${state.minutes} phút ${m.label.toLowerCase()} theo đường thực tế (OSM/Valhalla) · ~${km2.toFixed(1)} km²`
      : `⚠️ Không lấy được vùng theo đường (${iso.error}). Đang dùng vòng tròn ước tính · ~${km2.toFixed(1)} km²`;
    if (state.places.length) $('status').textContent = 'Vùng đã đổi — bấm "Tìm quán ăn" để cập nhật kết quả.';
  } catch (e) {
    if (e.name !== 'AbortError') $('areaInfo').textContent = 'Lỗi tính vùng: ' + e.message;
  }
}

function drawIso() {
  if (isoLayer) map.removeLayer(isoLayer);
  isoLayer = L.geoJSON(state.iso.geometry, {
    style: { color: '#e8590c', weight: 2, fillColor: '#ff922b', fillOpacity: 0.12, dashArray: state.iso.source === 'circle' ? '6 6' : null },
    interactive: false,
  }).addTo(map);
  map.fitBounds(isoLayer.getBounds(), { padding: [20, 20] });
}

function locateMe(silent = false) {
  if (!navigator.geolocation) {
    if (!silent) alert('Trình duyệt không hỗ trợ định vị.');
    return;
  }
  $('centerLabel').textContent = '📡 Đang định vị…';
  navigator.geolocation.getCurrentPosition(
    (pos) => setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
    (err) => {
      $('centerLabel').textContent = `Không định vị được (${err.message}). Hãy nhập địa chỉ hoặc bấm vào bản đồ.`;
      if (!state.center) setCenter(DEFAULT_CENTER, { label: 'Hồ Gươm, Hà Nội (mặc định — đổi bằng cách bấm bản đồ)' });
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
  );
}

$('locateBtn').onclick = () => { setPickMode(false); locateMe(); };
$('pickBtn').onclick = () => setPickMode(!pickMode);
$('geocodeForm').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('addressInput').value.trim();
  if (!q) return;
  const box = $('geocodeResults');
  box.innerHTML = '<span class="hint">Đang tìm…</span>';
  try {
    const res = await geocode(q);
    box.innerHTML = res.length ? '' : '<span class="hint">Không tìm thấy địa chỉ.</span>';
    for (const r of res) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = r.label;
      b.onclick = () => { box.innerHTML = ''; setCenter(r, { label: r.label }); };
      box.appendChild(b);
    }
    if (res.length === 1) res[0] && box.firstChild.click();
  } catch (err) {
    box.innerHTML = `<span class="hint">Lỗi: ${esc(err.message)}</span>`;
  }
};

// ---------------- Phương tiện & thời gian ----------------
function syncModeUi() {
  for (const b of $('modeSeg').querySelectorAll('button')) b.classList.toggle('active', b.dataset.mode === state.mode);
  $('minutesInput').value = state.minutes;
  $('minutesLabel').textContent = `${state.minutes} phút`;
}
$('modeSeg').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.mode = b.dataset.mode;
  localStorage.setItem('mode', state.mode);
  syncModeUi();
  scheduleIso();
};
$('minutesInput').oninput = (e) => {
  state.minutes = +e.target.value;
  localStorage.setItem('minutes', state.minutes);
  syncModeUi();
  scheduleIso();
};

// ---------------- Google key ----------------
function syncGoogle() {
  const on = !!$('googleKeyInput').value.trim();
  $('googleState').textContent = on ? 'bật' : 'tắt';
  $('googleState').className = 'badge ' + (on ? 'on' : 'off');
}
$('googleKeyInput').value = localStorage.getItem('gkey') || '';
$('googleKeyInput').oninput = () => { localStorage.setItem('gkey', $('googleKeyInput').value.trim()); syncGoogle(); };
syncGoogle();

// ---------------- Tìm quán ----------------
let searchCtrl;
async function search() {
  if (!state.center) { setStatus('Hãy chốt vị trí trước.', true); return; }
  searchCtrl?.abort();
  searchCtrl = new AbortController();
  const signal = searchCtrl.signal;
  const btn = $('searchBtn');
  btn.disabled = true;
  // Ô "Muốn ăn gì?" đang ẩn → tìm tất cả các món
  state.query = $('queryBox').classList.contains('hidden') ? '' : $('queryInput').value.trim();
  if (state.filterFromQuery) { state.filter = ''; state.filterFromQuery = false; $('filterInput').value = ''; }
  try {
    if (!state.iso) {
      setStatus('Đang tính vùng di chuyển…');
      await updateIso();
    }
    const geometry = state.iso.geometry;
    const searchedIso = state.iso;
    const key = $('googleKeyInput').value.trim();
    const notes = [];

    setStatus('Đang tải quán từ OpenStreetMap' + (key ? ' và Google Maps' : '') + '…');
    const osmP = fetchOsmPlaces(geometry, signal, (m) => setStatus(m)).catch((e) => { if (signal.aborted) throw e; notes.push('⚠️ ' + e.message); return { places: [] }; });
    const gP = key
      ? fetchGooglePlaces({
          key, geometry, query: state.query, signal,
          deepScan: $('deepScan').checked, gridMax: +$('gridMax').value,
          onProgress: (d, t) => setStatus(`Đang tải… Google Maps ${d}/${t} lượt`),
        }).catch((e) => { notes.push('⚠️ ' + e.message); return { places: [], calls: 0, errors: [] }; })
      : Promise.resolve(null);
    const [osmRes, g] = await Promise.all([osmP, gP]);
    const osm = osmRes.places;
    if (g?.errors?.length) notes.push(`⚠️ ${g.errors.length}/${g.calls} lượt gọi Google lỗi: ${g.errors[0]}`);

    let places = g ? mergePlaces(osm, g.places) : osm;
    places = places.filter((p) => pointInGeometry(p.lat, p.lon, geometry));
    const mode = MODES[state.mode];
    for (const p of places) {
      p.dist = haversine(state.center.lat, state.center.lng, p.lat, p.lon);
      p.etaMin = Math.max(1, Math.round(((p.dist * 1.35) / 1000 / mode.kmh) * 60));
      p.dishes = classify(p);
      if (p.openNow == null && p.openingHours) p.openNow = isOpenNow(p.openingHours);
      p.tiktok = videosFor(p.id);
    }
    state.places = places;
    state.searchedIso = searchedIso;
    state.dish = null;
    // Nếu người dùng gõ món → tự chọn nhóm món đó; nếu không khớp món nào thì lọc theo tên
    const qd = dishesForQuery(state.query);
    if (state.query) {
      if (qd.length) state.dish = qd[0];
      else { state.filter = state.query; state.filterFromQuery = true; }
      $('filterInput').value = state.filter;
    }
    state.shown = {};
    const srcCount = { osm: osm.length, google: g ? g.places.length : 0 };
    state.summaryNote =
      `Nguồn: OpenStreetMap ${srcCount.osm} quán${osmRes.cached ? ' (bộ nhớ đệm)' : ''}` +
      (g ? ` · Google Maps ${srcCount.google} quán (${g.calls} lượt gọi)` : ' · Google Maps: chưa bật (thêm API key để có sao/review/giá)');
    setStatus(notes.join('\n'), notes.length > 0 && !places.length);
    $('results').classList.remove('hidden');
    render();
  } catch (e) {
    if (e.name !== 'AbortError') setStatus('Lỗi: ' + e.message, true);
  } finally {
    btn.disabled = false;
  }
}
$('searchBtn').onclick = search;
$('queryInput').onkeydown = (e) => { if (e.key === 'Enter') search(); };

// ---------------- Ô "Muốn ăn gì?" (ẩn mặc định) ----------------
function showQueryBox(show) {
  $('queryBox').classList.toggle('hidden', !show);
  $('queryToggle').classList.toggle('hidden', show);
  $('queryToggle').setAttribute('aria-expanded', String(show));
  if (show) $('queryInput').focus();
  else $('queryInput').value = '';
}
$('queryToggle').onclick = () => showQueryBox(true);
$('queryHide').onclick = () => showQueryBox(false);

// ---------------- Chiếc nón kỳ diệu ----------------
const WHEEL_MAX = 16;
const wheel = createWheel($('wheelCanvas'));
const wheelState = { mode: 'dish', items: [], dish: null };

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Các món ăn (không tính đồ uống, nhóm "nhà hàng khác") đang có quán trong vùng & bộ lọc */
function wheelDishes() {
  const counts = new Map();
  for (const p of state.places) {
    if (!passesFilters(p)) continue;
    for (const d of p.dishes) counts.set(d, (counts.get(d) || 0) + 1);
  }
  return [...counts.entries()]
    .filter(([id]) => !DISH_BY_ID[id].drink && !DISH_BY_ID[id].last)
    .map(([id, n]) => ({ id, n, label: `${DISH_BY_ID[id].emoji} ${DISH_BY_ID[id].name}` }));
}

function wheelPlaces(dishId) {
  return state.places
    .filter((p) => passesFilters(p) && (dishId ? p.dishes.includes(dishId) : !p.dishes.every((d) => DISH_BY_ID[d].drink)))
    .map((p) => ({ id: p.id, p, label: p.name }));
}

function setWheelMode(mode, dishId = wheelState.dish) {
  wheelState.mode = mode;
  wheelState.dish = mode === 'place' ? dishId : null;
  for (const b of $('wheelMode').querySelectorAll('button')) b.classList.toggle('active', b.dataset.wm === mode);
  let all;
  if (mode === 'dish') {
    all = wheelDishes();
    $('wheelHint').textContent = all.length
      ? `Quay ngẫu nhiên trong ${all.length} món có quán trong vùng ${state.minutes} phút ${MODES[state.mode].label.toLowerCase()}` +
        (all.length > WHEEL_MAX ? ` (mỗi lượt lấy ngẫu nhiên ${WHEEL_MAX} món)` : '')
      : 'Không có món nào trong vùng — thử tăng thời gian hoặc bỏ bớt bộ lọc.';
  } else {
    all = wheelPlaces(dishId);
    const d = dishId && DISH_BY_ID[dishId];
    $('wheelHint').textContent = all.length
      ? `Quay ngẫu nhiên trong ${all.length} quán ${d ? d.emoji + ' ' + d.name : 'ăn'}` +
        (all.length > WHEEL_MAX ? ` (mỗi lượt lấy ngẫu nhiên ${WHEEL_MAX} quán)` : '')
      : 'Không có quán nào khớp — thử quay món khác.';
  }
  wheelState.pool = all;
  wheelState.items = shuffle([...all]).slice(0, WHEEL_MAX);
  wheel.setItems(wheelState.items);
  $('spinBtn').disabled = !wheelState.items.length;
  $('spinBtn').textContent = mode === 'dish' ? '🎡 Quay món!' : '🎡 Quay quán!';
  $('wheelResult').innerHTML = '';
  $('wheelNext').innerHTML = '';
}

async function openWheel() {
  if (!state.center) { setStatus('Hãy chốt vị trí trước.', true); return; }
  // Chưa có kết quả, hoặc vùng đã đổi từ lần tìm trước → tìm lại trước khi quay
  if (!state.places.length || state.searchedIso !== state.iso) {
    $('wheelBtn').disabled = true;
    await search();
    $('wheelBtn').disabled = false;
    if (!state.places.length) return;
  }
  $('wheelModal').classList.remove('hidden');
  // Đã chọn món ở danh sách → quay quán của món đó; chưa thì quay món
  setWheelMode(state.dish ? 'place' : 'dish', state.dish);
  wheel.draw();
  $('spinBtn').focus();
}

function closeWheel() {
  if (wheel.spinning) return;
  $('wheelModal').classList.add('hidden');
}

async function spinWheel() {
  if (wheel.spinning || !wheelState.items.length) return;
  // Mỗi lượt xáo lại để món/quán ngoài 16 ô cũng có cơ hội
  if (wheelState.pool.length > WHEEL_MAX) {
    wheelState.items = shuffle([...wheelState.pool]).slice(0, WHEEL_MAX);
    wheel.setItems(wheelState.items);
  }
  $('spinBtn').disabled = true;
  $('wheelResult').innerHTML = '<span class="hint">Đang quay…</span>';
  $('wheelNext').innerHTML = '';
  const idx = Math.floor(Math.random() * wheelState.items.length);
  const it = await wheel.spin(idx);
  $('spinBtn').disabled = false;
  $('spinBtn').textContent = '🔁 Quay lại';
  if (!it) return;
  if (wheelState.mode === 'dish') {
    const d = DISH_BY_ID[it.id];
    $('wheelResult').innerHTML = `Hôm nay ăn <b>${d.emoji} ${esc(d.name)}</b>${it.n} quán trong vùng`;
    $('wheelNext').innerHTML =
      `<button type="button" class="secondary" data-wn="list" data-id="${it.id}">Xem ${it.n} quán</button>` +
      `<button type="button" class="secondary" data-wn="place" data-id="${it.id}">🎡 Quay quán ${esc(d.name)}</button>`;
  } else {
    const p = it.p;
    const r = p.rating != null ? ` · ★ ${p.rating.toFixed(1)} (${fmtCount(p.reviews || 0)})` : '';
    $('wheelResult').innerHTML = `Đi ăn ở <b>${esc(p.name)}</b>${fmtDist(p.dist)} · ~${p.etaMin} phút ${MODES[state.mode].emoji}${r}` +
      (p.address ? `<div class="hint">${esc(p.address)}</div>` : '');
    const gmaps = p.gmapsUri || `https://www.google.com/maps/search/${encodeURIComponent(p.name)}/@${p.lat},${p.lon},18z`;
    $('wheelNext').innerHTML =
      `<button type="button" class="secondary" data-wn="show" data-id="${esc(p.id)}">📍 Xem trên bản đồ</button>` +
      `<a class="secondary btn-link" href="${esc(gmaps)}" target="_blank" rel="noopener">Google Maps ↗</a>`;
  }
}

$('wheelBtn').onclick = openWheel;
$('spinBtn').onclick = spinWheel;
$('wheelClose').onclick = closeWheel;
$('wheelModal').onclick = (e) => { if (e.target === $('wheelModal')) closeWheel(); };
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('wheelModal').classList.contains('hidden')) closeWheel();
});
$('wheelMode').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b || wheel.spinning) return;
  // "Quay quán" dùng món đang chọn ở danh sách (nếu có), không thì quay trong mọi quán ăn
  setWheelMode(b.dataset.wm, b.dataset.wm === 'place' ? state.dish : null);
};
$('wheelNext').onclick = (e) => {
  const b = e.target.closest('[data-wn]');
  if (!b) return;
  const id = b.dataset.id;
  if (b.dataset.wn === 'list') {
    state.dish = id;
    render();
    closeWheel();
    $('results').scrollIntoView({ behavior: 'smooth' });
  } else if (b.dataset.wn === 'place') {
    state.dish = id;
    render();
    setWheelMode('place', id);
  } else if (b.dataset.wn === 'show') {
    const p = state.places.find((x) => x.id === id);
    if (!p) return;
    if (state.dish && !p.dishes.includes(state.dish)) state.dish = null;
    render();
    closeWheel();
    focusCard(id, true);
    document.querySelector(`.card[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
};

function setStatus(msg, err = false) {
  $('status').textContent = msg;
  $('status').classList.toggle('err', err);
}

// ---------------- Lọc & sắp xếp ----------------
function bayes(p) {
  if (p.rating == null) return -1;
  const m = 30, C = 4.0, v = p.reviews || 0;
  return (v / (v + m)) * p.rating + (m / (v + m)) * C;
}
const SORTS = {
  distance: (a, b) => a.dist - b.dist,
  score: (a, b) => bayes(b) - bayes(a) || a.dist - b.dist,
  rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || (b.reviews ?? 0) - (a.reviews ?? 0),
  reviews: (a, b) => (b.reviews ?? -1) - (a.reviews ?? -1),
  tiktok: (a, b) => b.tiktok.length - a.tiktok.length || bayes(b) - bayes(a) || a.dist - b.dist,
  cheap: (a, b) => (a.priceLevel ?? 9) - (b.priceLevel ?? 9) || a.priceEstimated - b.priceEstimated || a.dist - b.dist,
  expensive: (a, b) => (b.priceLevel ?? -1) - (a.priceLevel ?? -1) || a.priceEstimated - b.priceEstimated || a.dist - b.dist,
};

function passesFilters(p) {
  if (state.minRating && !(p.rating >= state.minRating)) return false;
  if (state.hasReview && !p.reviews) return false;
  if (state.hasTiktok && !p.tiktok.length) return false;
  if (!state.prices.has(p.priceLevel ?? 0)) return false;
  if (state.openNow && p.openNow !== true) return false;
  if (state.filter) {
    const f = plain(state.filter);
    if (!plain(`${p.name} ${p.altName || ''} ${p.address || ''}`).includes(f)) return false;
  }
  return true;
}

// ---------------- Hiển thị ----------------
const priceStr = (p) => (p.priceLevel ? '₫'.repeat(p.priceLevel) : '');
const fmtDist = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const fmtCount = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace('.0', '')}k` : String(n));

function tiktokUrl(q) {
  return `https://www.tiktok.com/search?q=${encodeURIComponent(q)}`;
}
function areaName() {
  return state.place.area || state.place.city || '';
}

function cardHtml(p) {
  const dishTags = p.dishes.map((id) => `<span>${DISH_BY_ID[id].emoji} ${esc(DISH_BY_ID[id].name)}</span>`).join('');
  const rating = p.rating != null ? `<span class="star">★ ${p.rating.toFixed(1)}</span> <span class="muted">(${fmtCount(p.reviews || 0)} review)</span>` : '<span class="muted">chưa có review</span>';
  const price = p.priceLevel
    ? `<span>${priceStr(p)}${p.priceText ? ' · ' + esc(p.priceText) : ''}${p.priceEstimated ? ' <span class="est">(ước tính)</span>' : ''}</span>`
    : '<span class="muted">giá ?</span>';
  const open = p.openNow === true ? '<span class="open">● Đang mở</span>' : p.openNow === false ? '<span class="closed">● Đã đóng</span>' : '';
  const gmaps = p.gmapsUri || `https://www.google.com/maps/search/${encodeURIComponent(p.name)}/@${p.lat},${p.lon},18z`;
  const dir = `https://www.google.com/maps/dir/?api=1&origin=${state.center.lat},${state.center.lng}&destination=${p.lat},${p.lon}&travelmode=${MODES[state.mode].gmode === 'two-wheeler' ? 'driving' : MODES[state.mode].gmode}`;
  const tk = tiktokUrl(`${p.name} ${areaName()}`.trim());
  return `<div class="card" data-id="${esc(p.id)}">
    <div class="name">${esc(p.name)} ${p.sources.map((s) => `<span class="src">${s === 'google' ? 'Google' : 'OSM'}</span>`).join(' ')}</div>
    <div class="meta">${rating}${price}<span>📏 ${fmtDist(p.dist)} · ~${p.etaMin} phút ${MODES[state.mode].emoji}</span>${open}</div>
    ${p.address ? `<div class="addr">${esc(p.address)}</div>` : ''}
    <div class="tags">${dishTags}</div>
    ${tiktokHtml(p)}
    <div class="links">
      <a href="${esc(gmaps)}" target="_blank" rel="noopener">Google Maps</a>
      <a href="${esc(dir)}" target="_blank" rel="noopener">Chỉ đường</a>
      <a href="${esc(tk)}" target="_blank" rel="noopener">Tìm trên TikTok</a>
      <a href="#" data-addtk="${esc(p.id)}">＋ Gắn video TikTok</a>
      ${p.osmUrl ? `<a href="${esc(p.osmUrl)}" target="_blank" rel="noopener">OSM</a>` : ''}
      ${p.phone ? `<a href="tel:${esc(p.phone)}">${esc(p.phone)}</a>` : ''}
    </div>
  </div>`;
}

function tiktokHtml(p) {
  if (!p.tiktok.length) return '';
  return `<div class="tk"><div class="tk-head">🎵 ${p.tiktok.length} video review TikTok</div>${p.tiktok.map((v) => `
    <div class="tk-item">
      ${v.thumb ? `<a href="${esc(v.url)}" target="_blank" rel="noopener"><img src="${esc(v.thumb)}" alt="" loading="lazy"></a>` : ''}
      <div><a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title || v.url)}</a>
      ${v.author ? `<div class="hint">@${esc(v.author)}</div>` : ''}
      <a href="#" class="hint" data-rmtk="${esc(p.id)}" data-url="${esc(v.url)}">gỡ</a></div>
    </div>`).join('')}</div>`;
}

function render() {
  const filtered = state.places.filter(passesFilters);
  // Đếm số quán theo món (sau khi áp bộ lọc)
  const counts = new Map();
  for (const p of filtered) for (const d of p.dishes) counts.set(d, (counts.get(d) || 0) + 1);
  const dishOrder = [...counts.keys()].sort((a, b) => {
    // món cụ thể → nhóm chung → đồ uống
    const rank = (d) => (d.drink ? 2 : d.generic ? 1 : 0);
    const ga = rank(DISH_BY_ID[a]), gb = rank(DISH_BY_ID[b]);
    return ga - gb || counts.get(b) - counts.get(a);
  });

  const m = MODES[state.mode];
  $('summary').innerHTML = `<b>${filtered.length}</b> quán trong vùng <b>${state.minutes} phút ${m.label.toLowerCase()}</b>` +
    (filtered.length !== state.places.length ? ` <span class="muted">(lọc từ ${state.places.length})</span>` : '') +
    `<br><span class="hint">${esc(state.summaryNote || '')}</span>`;

  // Chip món: "Bún riêu 4", "Pizza 2"…
  const chips = [`<button type="button" class="chip ${state.dish ? '' : 'active'}" data-dish="">Tất cả <b>${filtered.length}</b></button>`];
  const CHIP_LIMIT = 14;
  dishOrder.forEach((id, i) => {
    if (!state.allChips && i >= CHIP_LIMIT && state.dish !== id) return;
    const d = DISH_BY_ID[id];
    chips.push(`<button type="button" class="chip ${state.dish === id ? 'active' : ''}" data-dish="${id}">${d.emoji} ${esc(d.name)} <b>${counts.get(id)}</b></button>`);
  });
  if (dishOrder.length > CHIP_LIMIT) {
    chips.push(`<button type="button" class="chip more-chip" data-toggle="1">${state.allChips ? '− Thu gọn' : `+ ${dishOrder.length - CHIP_LIMIT} món khác`}</button>`);
  }
  if (state.dish && !counts.has(state.dish)) {
    const d = DISH_BY_ID[state.dish];
    chips.push(`<button type="button" class="chip active" data-dish="${d.id}">${d.emoji} ${esc(d.name)} <b>0</b></button>`);
  }
  $('dishChips').innerHTML = chips.join('');

  const sorter = SORTS[state.sort];
  const visible = state.dish ? filtered.filter((p) => p.dishes.includes(state.dish)) : filtered;
  let html = '';
  if (!visible.length) {
    html = `<p class="hint">Không có quán nào khớp. Thử tăng thời gian di chuyển, đổi phương tiện hoặc bỏ bớt bộ lọc.</p>`;
    if (state.dish || state.query) {
      const q = state.dish ? DISH_BY_ID[state.dish].name : state.query;
      html += `<p class="hint"><a target="_blank" rel="noopener" href="${tiktokUrl(`${q} ${areaName()}`)}">Tìm “${esc(q)}” quanh ${esc(areaName() || 'đây')} trên TikTok</a></p>`;
    }
  } else if (state.view === 'list' || state.dish) {
    const key = state.dish || '_all';
    html = groupHtml(state.dish ? DISH_BY_ID[state.dish] : null, [...visible].sort(sorter), key);
  } else {
    for (const id of dishOrder) {
      const items = filtered.filter((p) => p.dishes.includes(id)).sort(sorter);
      html += groupHtml(DISH_BY_ID[id], items, id);
    }
  }
  $('list').innerHTML = html;
  drawMarkers(visible);
}

function groupHtml(dish, items, key) {
  const n = state.shown[key] || PAGE;
  const title = dish ? `${dish.emoji} ${esc(dish.name)} <span>· ${items.length} quán</span>` : `Tất cả <span>· ${items.length} quán</span>`;
  const tk = dish ? `<a target="_blank" rel="noopener" href="${tiktokUrl(`${dish.name} ${areaName()}`.trim())}">TikTok: ${esc(dish.name)} ngon quanh đây ↗</a>` : '';
  return `<div class="group"><div class="group-head"><h3>${title}</h3>${tk}</div>
    ${items.slice(0, n).map(cardHtml).join('')}
    ${items.length > n ? `<button type="button" class="more" data-more="${key}">Xem thêm ${Math.min(PAGE, items.length - n)} / còn ${items.length - n} quán</button>` : ''}
  </div>`;
}

function pinKind(d) {
  return d.drink ? 'drink' : d.generic ? 'generic' : 'food';
}
function pinIcon(p, selected = false) {
  const d = DISH_BY_ID[state.dish && p.dishes.includes(state.dish) ? state.dish : p.dishes[0]];
  const s = selected ? 44 : 34;
  return L.divIcon({
    className: `pin pin-${pinKind(d)}${selected ? ' pin-sel' : ''}`,
    html: `<span class="pin-head">${d.emoji}</span>`,
    iconSize: [s, s + 9],
    iconAnchor: [s / 2, s + 9],   // đầu đuôi ghim chỉ đúng vị trí quán
    popupAnchor: [0, -(s + 4)],
  });
}
let selectedMarkerId = null;

function drawMarkers(list) {
  cluster.clearLayers();
  markerById.clear();
  const markers = list.map((p) => {
    const mk = L.marker([p.lat, p.lon], {
      icon: pinIcon(p, p.id === selectedMarkerId),
      title: p.name,
      riseOnHover: true,
    });
    const r = p.rating != null ? ` · ★ ${p.rating.toFixed(1)} (${fmtCount(p.reviews || 0)})` : '';
    mk.bindPopup(`<b>${esc(p.name)}</b><br>${p.dishes.map((id) => esc(DISH_BY_ID[id].name)).join(', ')}${r}<br>${fmtDist(p.dist)} · ~${p.etaMin} phút ${priceStr(p) ? '· ' + priceStr(p) : ''}`);
    mk.on('click', () => focusCard(p.id, false));
    markerById.set(p.id, mk);
    return mk;
  });
  cluster.addLayers(markers);
}

function focusCard(id, fromList) {
  state.focusId = id;
  for (const el of document.querySelectorAll('.card.focus')) el.classList.remove('focus');
  const cards = document.querySelectorAll(`.card[data-id="${CSS.escape(id)}"]`);
  cards.forEach((c) => c.classList.add('focus'));
  if (!fromList && cards[0]) cards[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
  // Làm nổi ghim đang chọn, trả ghim trước về bình thường
  const prev = markerById.get(selectedMarkerId);
  const prevPlace = state.places.find((x) => x.id === selectedMarkerId);
  if (prev && prevPlace) { prev.setIcon(pinIcon(prevPlace)); prev.setZIndexOffset(0); }
  selectedMarkerId = id;
  const mk = markerById.get(id);
  const place = state.places.find((x) => x.id === id);
  if (mk && place) { mk.setIcon(pinIcon(place, true)); mk.setZIndexOffset(900); }
  if (fromList && mk) cluster.zoomToShowLayer(mk, () => mk.openPopup());
}

// ---------------- Sự kiện kết quả ----------------
$('dishChips').onclick = (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  if (b.dataset.toggle) { state.allChips = !state.allChips; render(); return; }
  state.dish = b.dataset.dish || null;
  render();
};
$('list').onclick = (e) => {
  const more = e.target.closest('[data-more]');
  if (more) {
    const k = more.dataset.more;
    state.shown[k] = (state.shown[k] || PAGE) + PAGE;
    render();
    return;
  }
  const add = e.target.closest('[data-addtk]');
  if (add) {
    e.preventDefault();
    const p = state.places.find((x) => x.id === add.dataset.addtk);
    const url = prompt(`Dán link video TikTok review "${p.name}":`);
    if (!url) return;
    setStatus('Đang lấy thông tin video từ TikTok…');
    addVideo(p.id, url)
      .then((v) => { p.tiktok = videosFor(p.id); setStatus(`Đã gắn video TikTok: ${v.title || v.url}`); render(); })
      .catch((err) => setStatus('TikTok: ' + err.message, true));
    return;
  }
  const rm = e.target.closest('[data-rmtk]');
  if (rm) {
    e.preventDefault();
    removeVideo(rm.dataset.rmtk, rm.dataset.url);
    const p = state.places.find((x) => x.id === rm.dataset.rmtk);
    if (p) p.tiktok = videosFor(p.id);
    render();
    return;
  }
  if (e.target.closest('a')) return;
  const card = e.target.closest('.card');
  if (card) focusCard(card.dataset.id, true);
};
$('sortSelect').onchange = (e) => { state.sort = e.target.value; render(); };
$('minRating').onchange = (e) => { state.minRating = +e.target.value; render(); };
$('openNow').onchange = (e) => { state.openNow = e.target.checked; render(); };
$('hasReview').onchange = (e) => { state.hasReview = e.target.checked; render(); };
$('hasTiktok').onchange = (e) => { state.hasTiktok = e.target.checked; render(); };
$('filterInput').oninput = (e) => { state.filter = e.target.value.trim(); render(); };
$('priceFilter').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const v = +b.dataset.p;
  state.prices.has(v) ? state.prices.delete(v) : state.prices.add(v);
  b.classList.toggle('on', state.prices.has(v));
  render();
};
$('viewSeg').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.view = b.dataset.view;
  for (const x of $('viewSeg').querySelectorAll('button')) x.classList.toggle('active', x === b);
  render();
};

// ---------------- Khởi động: tự định vị khi vào app ----------------
syncModeUi();
setPickMode(false);
locateMe(true);

// Cho phép kiểm thử từ console
window.__food = { state, search, setCenter, DISHES, openWheel };
