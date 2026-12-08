// Dữ liệu TikTok qua API oEmbed chính thức (https://www.tiktok.com/oembed) — không cào dữ liệu.
// Người dùng dán link video review; app lấy tiêu đề, tác giả, ảnh bìa và lưu theo quán.
const KEY = 'tiktokVideos';

export function loadAll() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
function saveAll(all) { localStorage.setItem(KEY, JSON.stringify(all)); }

export function videosFor(placeId) { return loadAll()[placeId] || []; }

export function isTiktokUrl(u) {
  try { return /(^|\.)tiktok\.com$/.test(new URL(u).hostname); } catch { return false; }
}

export async function fetchOembed(url) {
  const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`TikTok trả lỗi HTTP ${res.status}`);
  const j = await res.json();
  if (!j.html && !j.title) throw new Error('Không đọc được video (link sai hoặc video riêng tư)');
  return {
    url,
    title: j.title || '',
    author: j.author_name || '',
    authorUrl: j.author_url || '',
    thumb: j.thumbnail_url || '',
    added: Date.now(),
  };
}

export async function addVideo(placeId, url) {
  url = url.trim();
  if (!isTiktokUrl(url)) throw new Error('Link phải là video trên tiktok.com');
  const all = loadAll();
  const list = all[placeId] || [];
  if (list.some((v) => v.url === url)) throw new Error('Video này đã được gắn');
  const v = await fetchOembed(url);
  all[placeId] = [...list, v];
  saveAll(all);
  return v;
}

export function removeVideo(placeId, url) {
  const all = loadAll();
  all[placeId] = (all[placeId] || []).filter((v) => v.url !== url);
  if (!all[placeId].length) delete all[placeId];
  saveAll(all);
}
