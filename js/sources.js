// Nguồn dữ liệu: Valhalla (vùng di chuyển), Nominatim (địa chỉ), Overpass/OSM (quán), Google Places (review, giá).
import { circlePolygon, gridCircles, bboxOf, haversine } from './geo.js';
import { plain, DEEP_SCAN_QUERIES } from './dishes.js';
import { getCovering, put } from './cache.js';

export const MODES = {
  pedestrian: { label: 'Đi bộ', emoji: '🚶', kmh: 4.5, gmode: 'walking' },
  motor_scooter: { label: 'Xe máy', emoji: '🛵', kmh: 22, gmode: 'two-wheeler' },
  auto: { label: 'Ô tô', emoji: '🚗', kmh: 18, gmode: 'driving' },
};

async function fetchJson(url, opts = {}, timeoutMs = 45000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  if (opts.signal) opts.signal.addEventListener('abort', () => ctrl.abort());
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = null; }
    if (!res.ok) {
      const msg = data?.error?.message || data?.error || text.slice(0, 200);
      throw new Error(`HTTP ${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    }
    if (data === null) throw new Error('Phản hồi không phải JSON');
    return data;
  } finally {
    clearTimeout(t);
  }
}

// ---------------- Vùng di chuyển (isochrone) ----------------
const VALHALLA = 'https://valhalla1.openstreetmap.de/isochrone';

export async function getIsochrone(center, mode, minutes, signal) {
  const body = {
    locations: [{ lat: center.lat, lon: center.lng }],
    costing: mode,
    contours: [{ time: minutes }],
    polygons: true,
    denoise: 0.4,
    generalize: 30,
  };
  try {
    const gj = await fetchJson(`${VALHALLA}?json=${encodeURIComponent(JSON.stringify(body))}`, { signal }, 30000);
    const f = (gj.features || []).find((x) => /Polygon/.test(x.geometry?.type));
    if (!f) throw new Error('Valhalla không trả về vùng');
    return { geometry: f.geometry, source: 'valhalla' };
  } catch (e) {
    if (signal?.aborted) throw e;
    // Dự phòng: vòng tròn theo tốc độ trung bình (đường đi thực tế ~ 1.35 lần đường chim bay)
    const r = (MODES[mode].kmh * 1000 * minutes) / 60 / 1.35;
    return { geometry: circlePolygon(center, r), source: 'circle', error: e.message };
  }
}

// ---------------- Địa chỉ ----------------
export async function geocode(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=vn&accept-language=vi&q=${encodeURIComponent(q)}`;
  let res = await fetchJson(url, {}, 15000);
  if (!res.length) {
    res = await fetchJson(url.replace('&countrycodes=vn', ''), {}, 15000);
  }
  return res.map((r) => ({ lat: +r.lat, lng: +r.lon, label: r.display_name }));
}

export async function reverseGeocode(lat, lng) {
  try {
    const r = await fetchJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=vi&lat=${lat}&lon=${lng}`, {}, 10000);
    const a = r.address || {};
    return {
      label: r.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      area: a.suburb || a.quarter || a.city_district || a.district || a.town || a.city || a.state || '',
      city: a.city || a.town || a.state || '',
    };
  } catch {
    return { label: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, area: '', city: '' };
  }
}

// ---------------- OpenStreetMap (Overpass) ----------------
// Các máy chủ Overpass công cộng còn hoạt động ổn (kumi/private.coffee hiện trả lỗi nên không dùng)
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

function estimatePrice(tags) {
  const name = plain(tags.name || '');
  const cuisine = (tags.cuisine || '').toLowerCase();
  if (/fine_dining|steak|sushi|french|japanese/.test(cuisine) || /\b(nha hang|restaurant|bistro|steakhouse)\b/.test(name)) {
    return /fine_dining|steak/.test(cuisine) ? 3 : 2;
  }
  if (['fast_food', 'food_court', 'ice_cream'].includes(tags.amenity)) return 1;
  if (tags.amenity === 'cafe') return 1;
  if (tags.shop) return 1;
  if (/^(quan|bun|pho|com|xoi|banh|chao|mien|che)\b/.test(name)) return 1;
  return 2;
}

function osmAddress(t) {
  const parts = [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:subdistrict'] || t['addr:quarter'], t['addr:district']];
  const s = parts.filter(Boolean).join(', ');
  return s || t['addr:full'] || '';
}

export async function fetchOsmPlaces(geometry, signal, onStatus) {
  // Làm tròn khung ra ngoài (lưới 0.01°) để tái dùng cache khi đổi thời gian / phương tiện
  const b0 = bboxOf(geometry), g = 0.01;
  const bbox = { s: Math.floor(b0.s / g) * g, w: Math.floor(b0.w / g) * g, n: Math.ceil(b0.n / g) * g, e: Math.ceil(b0.e / g) * g };
  const cached = await getCovering(bbox);
  if (cached) return { places: cached.places, cached: true };

  const bb = `${bbox.s.toFixed(4)},${bbox.w.toFixed(4)},${bbox.n.toFixed(4)},${bbox.e.toFixed(4)}`;
  const query = `[out:json][timeout:120][bbox:${bb}];(` +
    `nwr["amenity"~"^(restaurant|fast_food|cafe|food_court|ice_cream|bar|pub|biergarten)$"]["name"];` +
    `nwr["shop"~"^(bakery|pastry|confectionery)$"]["name"];` +
    `);out center tags;`;

  const errors = [];
  const ROUNDS = 4;
  for (let round = 0; round < ROUNDS; round++) {
    if (round) {
      const wait = [0, 3, 6, 10][round];
      onStatus?.(`Máy chủ OpenStreetMap đang bận — thử lại lần ${round + 1}/${ROUNDS} sau ${wait}s…`);
      await sleep(wait * 1000, signal);
    }
    try {
      const data = await hedged(query, signal, errors);
      const places = (data.elements || []).map(osmToPlace).filter(Boolean);
      put(bbox, places);
      return { places, cached: false };
    } catch (e) {
      if (signal?.aborted) throw e;
    }
  }
  throw new Error('Không tải được dữ liệu OpenStreetMap (máy chủ công cộng quá tải). Thử lại sau ít phút. Chi tiết: ' + errors.slice(-2).join(' | '));
}

function sleep(ms, signal) {
  return new Promise((ok, fail) => {
    const t = setTimeout(ok, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); fail(new DOMException('aborted', 'AbortError')); });
  });
}

// Gửi "so le" tới các máy chủ: máy chủ sau được gọi khi máy chủ trước lỗi hoặc quá 8s chưa trả lời; lấy kết quả về trước.
function hedged(query, signal, errors) {
  return new Promise((resolve, reject) => {
    const ctrls = [];
    let next = 0, pending = 0, finished = false, timer;
    const stopAll = () => { finished = true; clearTimeout(timer); ctrls.forEach((c) => c.abort()); };
    signal?.addEventListener('abort', () => { stopAll(); reject(new DOMException('aborted', 'AbortError')); });
    const launch = () => {
      if (finished || next >= OVERPASS.length) return;
      const ep = OVERPASS[next++];
      const ctrl = new AbortController();
      ctrls.push(ctrl);
      pending++;
      clearTimeout(timer);
      timer = setTimeout(launch, 8000);
      fetchJson(ep, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: ctrl.signal,
      }, 120000)
        .then((data) => {
          if (data.remark && /error|timed out|out of memory/i.test(data.remark) && !(data.elements || []).length) throw new Error(data.remark);
          if (!finished) { stopAll(); resolve(data); }
        })
        .catch((e) => {
          if (finished) return;
          errors.push(`${new URL(ep).host}: ${String(e.message).split('\n')[0].slice(0, 80)}`);
          pending--;
          if (next < OVERPASS.length) launch();
          else if (!pending) { stopAll(); reject(new Error('all failed')); }
        });
    };
    launch();
  });
}

function osmToPlace(el) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  if (lat == null || !t.name) return null; // bỏ điểm không tên
  return {
    id: `osm:${el.type}/${el.id}`,
    name: t.name,
    altName: [t['name:vi'], t['name:en'], t.brand].filter((x) => x && x !== t.name).join(' · '),
    lat, lon,
    amenity: t.amenity || null,
    shop: t.shop || null,
    cuisine: (t.cuisine || '').toLowerCase().split(/[;,]\s*/).filter(Boolean),
    types: [],
    rating: null, reviews: null,
    priceLevel: estimatePrice(t), priceEstimated: true, priceText: '',
    address: osmAddress(t),
    openingHours: t.opening_hours || '',
    openNow: null,
    phone: t.phone || t['contact:phone'] || '',
    website: t.website || t['contact:website'] || t['contact:facebook'] || '',
    gmapsUri: '',
    sources: ['osm'],
    osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
  };
}

// ---------------- Google Places API (New) ----------------
const G_FIELDS = [
  'places.id', 'places.displayName', 'places.location', 'places.rating', 'places.userRatingCount',
  'places.priceLevel', 'places.priceRange', 'places.primaryType', 'places.primaryTypeDisplayName', 'places.types',
  'places.shortFormattedAddress', 'places.formattedAddress', 'places.googleMapsUri',
  'places.currentOpeningHours.openNow', 'places.businessStatus', 'places.nationalPhoneNumber', 'places.websiteUri',
].join(',');

const G_PRICE = { PRICE_LEVEL_FREE: 1, PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4 };

function money(m) {
  if (!m) return '';
  const v = Number(m.units || 0);
  if (m.currencyCode === 'VND') return v >= 1000 ? `${Math.round(v / 1000)}k` : String(v);
  return `${v} ${m.currencyCode}`;
}

function normGoogle(p) {
  if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') return null;
  const pr = p.priceRange;
  return {
    id: `g:${p.id}`,
    name: p.displayName?.text || '(không tên)',
    altName: '',
    gTypeLabel: p.primaryTypeDisplayName?.text || '',
    lat: p.location.latitude, lon: p.location.longitude,
    amenity: null, shop: null, cuisine: [],
    types: p.types || [],
    rating: p.rating ?? null,
    reviews: p.userRatingCount ?? null,
    priceLevel: G_PRICE[p.priceLevel] ?? null,
    priceEstimated: false,
    priceText: pr ? `${money(pr.startPrice)}${pr.endPrice ? '–' + money(pr.endPrice) : '+'}${pr.startPrice?.currencyCode === 'VND' ? '₫' : ''}` : '',
    address: p.shortFormattedAddress || p.formattedAddress || '',
    openingHours: '',
    openNow: p.currentOpeningHours?.openNow ?? null,
    phone: p.nationalPhoneNumber || '',
    website: p.websiteUri || '',
    gmapsUri: p.googleMapsUri || '',
    sources: ['google'],
  };
}

async function gPost(path, key, body, signal) {
  return fetchJson(`https://places.googleapis.com/v1/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': G_FIELDS + ',nextPageToken' },
    body: JSON.stringify(body),
    signal,
  }, 20000);
}

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

export async function fetchGooglePlaces({ key, geometry, query, deepScan, gridMax, signal, onProgress }) {
  const cells = gridCircles(geometry, gridMax);
  const b = bboxOf(geometry);
  const rect = { rectangle: { low: { latitude: b.s, longitude: b.w }, high: { latitude: b.n, longitude: b.e } } };
  const tasks = [];
  if (!query) {
    for (const c of cells) {
      tasks.push(() => gPost('places:searchNearby', key, {
        includedTypes: ['restaurant', 'cafe', 'bakery', 'meal_takeaway', 'coffee_shop', 'fast_food_restaurant', 'ice_cream_shop', 'bar'],
        maxResultCount: 20,
        rankPreference: 'POPULARITY',
        languageCode: 'vi',
        locationRestriction: { circle: { center: { latitude: c.lat, longitude: c.lng }, radius: c.radius } },
      }, signal));
    }
  }
  const texts = query ? [query] : deepScan ? DEEP_SCAN_QUERIES : [];
  for (const q of texts) {
    tasks.push(async () => {
      const all = { places: [] };
      let pageToken;
      for (let page = 0; page < (query ? 3 : 1); page++) {
        const r = await gPost('places:searchText', key, { textQuery: q, pageSize: 20, languageCode: 'vi', locationRestriction: rect, ...(pageToken ? { pageToken } : {}) }, signal);
        all.places.push(...(r.places || []));
        pageToken = r.nextPageToken;
        if (!pageToken) break;
        await new Promise((ok) => setTimeout(ok, 1200));
      }
      return all;
    });
  }
  let done = 0, errors = [];
  const results = await pool(tasks, 4, async (t) => {
    try { return await t(); }
    catch (e) { if (signal?.aborted) throw e; errors.push(e.message); return { places: [] }; }
    finally { onProgress?.(++done, tasks.length); }
  });
  if (errors.length === tasks.length && tasks.length) throw new Error('Google Places lỗi: ' + errors[0]);
  const map = new Map();
  for (const r of results) for (const p of r.places || []) {
    const n = normGoogle(p);
    if (n) map.set(n.id, n);
  }
  return { places: [...map.values()], calls: tasks.length, errors };
}

// ---------------- Gộp quán trùng giữa OSM và Google ----------------
function nameTokens(s) {
  return new Set(plain(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !['quan', 'nha', 'hang', 'tiem', 'restaurant', 'cafe', 'coffee', 'the'].includes(w)));
}
function similar(a, b) {
  const pa = plain(a).replace(/[^a-z0-9]/g, ''), pb = plain(b).replace(/[^a-z0-9]/g, '');
  if (pa && pb && (pa.includes(pb) || pb.includes(pa))) return 1;
  const A = nameTokens(a), B = nameTokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size);
}

export function mergePlaces(osm, google) {
  const used = new Set();
  const merged = google.map((g) => {
    let best = null, bestScore = 0;
    for (const o of osm) {
      if (used.has(o.id)) continue;
      const d = haversine(g.lat, g.lon, o.lat, o.lon);
      if (d > 120) continue;
      const s = similar(g.name, o.name) - d / 1000;
      if (s > 0.55 && s > bestScore) { best = o; bestScore = s; }
    }
    if (!best) return g;
    used.add(best.id);
    return {
      ...g,
      altName: [best.name !== g.name ? best.name : '', best.altName].filter(Boolean).join(' · '),
      amenity: best.amenity, shop: best.shop, cuisine: best.cuisine,
      openingHours: best.openingHours,
      phone: g.phone || best.phone, website: g.website || best.website,
      priceLevel: g.priceLevel ?? best.priceLevel,
      priceEstimated: g.priceLevel == null,
      osmUrl: best.osmUrl,
      sources: ['google', 'osm'],
    };
  });
  return [...merged, ...osm.filter((o) => !used.has(o.id))];
}
