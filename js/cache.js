// Bộ nhớ đệm IndexedDB cho dữ liệu quán OSM theo khung (bbox), để đổi phương tiện/thời gian không phải tải lại.
const DB = 'food-finder', STORE = 'osm', MAX_AGE = 3 * 24 * 3600 * 1000;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out.result ?? out);
    t.onerror = () => reject(t.error);
  });
}

const contains = (a, b) => a.s <= b.s && a.w <= b.w && a.n >= b.n && a.e >= b.e;

/** Tìm bản ghi còn hạn có bbox bao trùm bbox cần dùng */
export async function getCovering(bbox) {
  try {
    const all = await tx('readonly', (s) => s.getAll());
    const now = Date.now();
    return all.find((r) => now - r.time < MAX_AGE && contains(r.bbox, bbox)) || null;
  } catch {
    return null;
  }
}

export async function put(bbox, places) {
  try {
    const key = [bbox.s, bbox.w, bbox.n, bbox.e].map((x) => x.toFixed(3)).join(',');
    const now = Date.now();
    await tx('readwrite', (s) => {
      // dọn bản ghi hết hạn hoặc bị bbox mới bao trùm
      const req = s.getAll();
      req.onsuccess = () => {
        for (const r of req.result) if (now - r.time > MAX_AGE || contains(bbox, r.bbox)) s.delete(r.key);
        s.put({ key, bbox, time: now, places });
      };
      return req;
    });
  } catch { /* bỏ qua nếu trình duyệt chặn IndexedDB */ }
}
