// Tiện ích hình học. Toạ độ GeoJSON là [lon, lat].

export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Danh sách đa giác dạng [[outerRing, ...holes], ...] */
export function polygonsOf(geometry) {
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInGeometry(lat, lon, geometry) {
  return polygonsOf(geometry).some(([outer, ...holes]) => inRing(lon, lat, outer) && !holes.some((h) => inRing(lon, lat, h)));
}

export function bboxOf(geometry) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const poly of polygonsOf(geometry)) for (const [lon, lat] of poly[0]) {
    if (lat < s) s = lat; if (lat > n) n = lat; if (lon < w) w = lon; if (lon > e) e = lon;
  }
  return { s, w, n, e };
}

export function circlePolygon(center, radiusM, steps = 64) {
  const ring = [];
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.cos((center.lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    ring.push([center.lng + dLon * Math.cos(a), center.lat + dLat * Math.sin(a)]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

/** Diện tích gần đúng (km²) của vùng */
export function areaKm2(geometry) {
  let total = 0;
  for (const [outer, ...holes] of polygonsOf(geometry)) {
    total += ringArea(outer) - holes.reduce((a, h) => a + ringArea(h), 0);
  }
  return total;
}
function ringArea(ring) {
  if (ring.length < 3) return 0;
  const lat0 = ring[0][1] * Math.PI / 180;
  const kx = 111.32 * Math.cos(lat0), ky = 110.57;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] * kx) * (ring[i][1] * ky) - (ring[i][0] * kx) * (ring[j][1] * ky);
  }
  return Math.abs(a / 2);
}

/** Lấy mẫu vòng ngoài để còn tối đa maxPts điểm (dùng cho bộ lọc poly của Overpass) */
export function sampleRing(ring, maxPts = 180) {
  if (ring.length <= maxPts) return ring;
  const step = ring.length / maxPts;
  const out = [];
  for (let i = 0; i < ring.length; i += step) out.push(ring[Math.floor(i)]);
  return out;
}

/** Lưới các vòng tròn phủ vùng — dùng cho Google Nearby Search (tối đa 20 kết quả/lượt) */
export function gridCircles(geometry, maxCells = 16) {
  const b = bboxOf(geometry);
  const midLat = (b.s + b.n) / 2;
  const mPerLat = 111320, mPerLon = 111320 * Math.cos((midLat * Math.PI) / 180);
  const W = (b.e - b.w) * mPerLon, H = (b.n - b.s) * mPerLat;
  let step = Math.max(500, Math.sqrt((W * H) / maxCells));
  let cells;
  for (let tries = 0; tries < 20; tries++) {
    cells = [];
    const nx = Math.max(1, Math.ceil(W / step)), ny = Math.max(1, Math.ceil(H / step));
    for (let ix = 0; ix < nx; ix++) for (let iy = 0; iy < ny; iy++) {
      const x0 = b.w + (ix * step) / mPerLon, y0 = b.s + (iy * step) / mPerLat;
      const x1 = x0 + step / mPerLon, y1 = y0 + step / mPerLat;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const probes = [[cx, cy], [x0, y0], [x1, y0], [x0, y1], [x1, y1]];
      if (probes.some(([lon, lat]) => pointInGeometry(lat, lon, geometry))) {
        cells.push({ lat: cy, lng: cx, radius: Math.round(step * 0.72) });
      }
    }
    if (cells.length <= maxCells) break;
    step *= 1.12;
  }
  return cells;
}
