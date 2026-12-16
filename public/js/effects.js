// Lightweight canvas fireworks background + confetti burst + spinning wheel.
// No external dependencies: works fully offline.

function startFireworks(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  let w, h;
  function resize() {
    w = canvas.width = canvas.clientWidth * devicePixelRatio;
    h = canvas.height = canvas.clientHeight * devicePixelRatio;
  }
  resize();
  window.addEventListener('resize', resize);

  const colors = ['#f5c542', '#ffe9ad', '#e5484d', '#3ecf6a', '#5aa9ff', '#ffffff'];
  let particles = [];
  let rockets = [];
  const density = opts.density || 1;

  function spawnRocket() {
    rockets.push({
      x: w * (0.15 + Math.random() * 0.7),
      y: h,
      vy: -(h * 0.012 + Math.random() * h * 0.006),
      color: colors[(Math.random() * colors.length) | 0],
      targetY: h * (0.15 + Math.random() * 0.35)
    });
  }

  function explode(x, y, color) {
    const count = 36 + ((Math.random() * 20) | 0);
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.2;
      const speed = (Math.random() * 2.6 + 1.2) * devicePixelRatio;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        decay: 0.008 + Math.random() * 0.012,
        color
      });
    }
  }

  let lastSpawn = 0;
  let running = true;
  function tick(ts) {
    if (!running) return;
    ctx.fillStyle = 'rgba(5,10,26,0.22)';
    ctx.fillRect(0, 0, w, h);

    if (ts - lastSpawn > (1600 / density) + Math.random() * 900) {
      lastSpawn = ts;
      if (Math.random() < 0.9) spawnRocket();
    }

    rockets.forEach(r => {
      r.y += r.vy;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.2 * devicePixelRatio, 0, Math.PI * 2);
      ctx.fill();
    });
    rockets = rockets.filter(r => {
      if (r.y <= r.targetY) { explode(r.x, r.y, r.color); return false; }
      return true;
    });

    particles.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.02 * devicePixelRatio;
      p.life -= p.decay;
    });
    particles = particles.filter(p => p.life > 0);
    particles.forEach(p => {
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2 * devicePixelRatio, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  return { stop() { running = false; } };
}

function confettiBurst(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const w = (canvas.width = canvas.clientWidth * devicePixelRatio);
  const h = (canvas.height = canvas.clientHeight * devicePixelRatio);
  const colors = opts.colors || ['#f5c542', '#e5484d', '#3ecf6a', '#5aa9ff', '#ffffff'];
  const count = opts.count || 160;
  let pieces = [];
  for (let i = 0; i < count; i++) {
    pieces.push({
      x: w / 2 + (Math.random() - 0.5) * w * 0.3,
      y: h * 0.3,
      vx: (Math.random() - 0.5) * 10 * devicePixelRatio,
      vy: (Math.random() * -10 - 4) * devicePixelRatio,
      size: (Math.random() * 7 + 4) * devicePixelRatio,
      color: colors[(Math.random() * colors.length) | 0],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      life: 1
    });
  }
  let running = true;
  function tick() {
    if (!running) return;
    ctx.clearRect(0, 0, w, h);
    pieces.forEach(p => {
      p.vy += 0.18 * devicePixelRatio;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.life -= 0.006;
      ctx.save();
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    });
    pieces = pieces.filter(p => p.life > 0 && p.y < h + 40);
    if (pieces.length) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, w, h);
  }
  requestAnimationFrame(tick);
  return { stop() { running = false; } };
}

class SpinWheel {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.angle = 0;
    this.segments = [];
  }
  setSegments(segments) {
    this.segments = segments;
    this.draw();
  }
  draw(angle = this.angle) {
    const { ctx, canvas } = this;
    const size = canvas.clientWidth * devicePixelRatio;
    if (size <= 0) return; // canvas is hidden (display:none), nothing to draw yet
    canvas.width = size;
    canvas.height = size;
    const r = size / 2;
    const n = this.segments.length || 1;
    const arc = (Math.PI * 2) / n;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(r, r);
    ctx.rotate(angle);
    this.segments.forEach((seg, i) => {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r - 6, i * arc, (i + 1) * arc);
      ctx.closePath();
      ctx.fillStyle = seg.color || '#888';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.save();
      ctx.rotate(i * arc + arc / 2);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#111';
      ctx.font = `bold ${Math.max(12, r * 0.07)}px -apple-system, sans-serif`;
      ctx.fillText(seg.label, r - 20, 6);
      ctx.restore();
    });
    ctx.restore();

    // pointer
    ctx.save();
    ctx.translate(r, 4);
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(14, 0);
    ctx.lineTo(0, 26);
    ctx.closePath();
    ctx.fillStyle = '#f5c542';
    ctx.fill();
    ctx.restore();
  }
  spinTo(resultIndex, duration = 5000) {
    return new Promise(resolve => {
      const n = this.segments.length;
      if (!n) return resolve();
      const arc = (Math.PI * 2) / n;
      const targetCenter = resultIndex * arc + arc / 2;
      // pointer is at top (angle 0 / -90deg from canvas rotation perspective);
      // we rotate wheel so targetCenter lands at top (angle -PI/2 => 0 after offset)
      const extraSpins = 6 * Math.PI * 2;
      const current = this.angle % (Math.PI * 2);
      // pointer is drawn at the top of the canvas (angle -PI/2 in canvas coordinates);
      // rotating the wheel by `angle` moves a segment originally at `targetCenter`
      // to `targetCenter + angle`, so solve for angle that lands it at -PI/2.
      const desiredFinal = -Math.PI / 2 - targetCenter;
      let delta = desiredFinal - current;
      while (delta < 0) delta += Math.PI * 2;
      const totalDelta = extraSpins + delta;
      const startAngle = this.angle;
      const start = performance.now();
      const ease = t => 1 - Math.pow(1 - t, 3);
      const self = this;
      function frame(now) {
        const t = Math.min(1, (now - start) / duration);
        self.angle = startAngle + totalDelta * ease(t);
        self.draw();
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
  }
}
