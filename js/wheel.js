// Vòng quay "Chiếc nón kỳ diệu": vẽ trên canvas, quay có giảm tốc, dừng đúng ô đã chọn.
const COLORS = ['#e8590c', '#f59f00', '#2b8a3e', '#1971c2', '#c2255c', '#7048e8', '#0c8599', '#e67700', '#5c940d', '#d6336c'];

export function createWheel(canvas) {
  const ctx = canvas.getContext('2d');
  let items = [];
  let angle = 0; // độ xoay hiện tại (radian)
  let spinning = false;

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const size = canvas.clientWidth || 320;
    if (canvas.width !== Math.round(size * dpr)) {
      canvas.width = canvas.height = Math.round(size * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = size / 2, n = items.length;
    ctx.clearRect(0, 0, size, size);
    if (!n) return;
    const seg = (2 * Math.PI) / n;
    const fontPx = Math.max(11, Math.min(16, 220 / n + 6));
    for (let i = 0; i < n; i++) {
      const a0 = angle + i * seg - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(r, r);
      ctx.arc(r, r, r - 4, a0, a0 + seg);
      ctx.closePath();
      ctx.fillStyle = COLORS[n % COLORS.length === 1 && i === n - 1 ? (i + 3) % COLORS.length : i % COLORS.length];
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
      // chữ chạy dọc theo bán kính
      ctx.save();
      ctx.translate(r, r);
      ctx.rotate(a0 + seg / 2);
      ctx.fillStyle = '#fff';
      ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      let label = items[i].label;
      const maxW = r - 34;
      while (label.length > 3 && ctx.measureText(label).width > maxW) label = label.slice(0, -2);
      if (label !== items[i].label) label = label.trimEnd() + '…';
      ctx.fillText(label, r - 14, 0);
      ctx.restore();
    }
    // nút giữa
    ctx.beginPath();
    ctx.arc(r, r, Math.max(18, r * 0.12), 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1f1a17';
    ctx.stroke();
  }

  /** Quay để ô `index` dừng ngay dưới kim (đỉnh vòng). */
  function spin(index, ms = 4200) {
    if (spinning || !items.length) return Promise.resolve(null);
    spinning = true;
    const n = items.length, seg = (2 * Math.PI) / n;
    // tâm ô i nằm ở góc angle + (i+0.5)*seg (tính từ đỉnh) → cần angle ≡ -(i+0.5)*seg, lệch ngẫu nhiên trong ô
    const jitter = (Math.random() - 0.5) * seg * 0.7;
    const target = -(index + 0.5) * seg + jitter;
    const start = angle;
    const turns = 5 + Math.floor(Math.random() * 3);
    let delta = ((target - start) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    delta += turns * 2 * Math.PI;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const dur = reduce ? 300 : ms;
    const t0 = performance.now();
    return new Promise((resolve) => {
      const step = (now) => {
        const t = Math.min(1, (now - t0) / dur);
        const ease = 1 - Math.pow(1 - t, 4);
        angle = start + delta * ease;
        draw();
        if (t < 1) requestAnimationFrame(step);
        else {
          angle = ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          spinning = false;
          resolve(items[index]);
        }
      };
      requestAnimationFrame(step);
    });
  }

  return {
    setItems(list) { items = list; draw(); },
    spin,
    draw,
    get spinning() { return spinning; },
  };
}
