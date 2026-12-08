// Đọc giờ mở cửa dạng OSM opening_hours đơn giản (vd "Mo-Su 06:00-22:00; Sa 08:00-12:00", "24/7").
// Trả về true/false, hoặc null nếu không hiểu được định dạng.
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function dayMatches(spec, day) {
  if (!spec) return true;
  return spec.split(',').some((part) => {
    const [a, b] = part.trim().split('-');
    const ia = DAYS.indexOf(a), ib = b ? DAYS.indexOf(b) : ia;
    if (ia < 0 || ib < 0) throw new Error('unparsed');
    return ia <= ib ? day >= ia && day <= ib : day >= ia || day <= ib;
  });
}

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function isOpenNow(oh, now = new Date()) {
  try {
    const s = oh.trim();
    if (s === '24/7') return true;
    const day = now.getDay(), mins = now.getHours() * 60 + now.getMinutes();
    let result = null;
    for (const rule of s.split(';').map((r) => r.trim()).filter(Boolean)) {
      if (/^(PH|SH)/.test(rule)) continue;
      const m = rule.match(/^((?:[A-Z][a-z](?:-[A-Z][a-z])?,?)+)?\s*(.*)$/);
      if (!m) return null;
      const daysSpec = m[1], times = m[2].trim();
      const prevDay = (day + 6) % 7;
      if (/^off$/i.test(times)) { if (dayMatches(daysSpec, day)) result = false; continue; }
      if (!/^\d{1,2}:\d{2}-\d{1,2}:\d{2}(\s*,\s*\d{1,2}:\d{2}-\d{1,2}:\d{2})*$/.test(times)) return null;
      const ranges = times.split(',').map((r) => r.trim().split('-').map(toMin));
      if (dayMatches(daysSpec, day)) {
        result = ranges.some(([a, b]) => (b > a ? mins >= a && mins < b : mins >= a));
      }
      // khoảng qua nửa đêm của hôm trước (vd 18:00-02:00)
      if (!result && dayMatches(daysSpec, prevDay) && ranges.some(([a, b]) => b <= a && mins < b)) result = true;
    }
    return result;
  } catch {
    return null;
  }
}
