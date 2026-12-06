// Icons are drawn on canvas at runtime (no image assets) and registered as SDF images,
// so every layer can recolour them with icon-color.

const PX = 2; // pixel ratio for crispness

function make(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size * PX;
  const g = c.getContext('2d');
  g.scale(PX, PX);
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  g.lineJoin = 'round';
  g.lineCap = 'round';
  draw(g, size);
  return g.getImageData(0, 0, c.width, c.height);
}

const ICONS = {
  // airliner silhouette pointing north
  plane: make(32, (g) => {
    g.beginPath();
    g.moveTo(16, 2);
    g.bezierCurveTo(17.6, 2, 18, 4, 18, 6);
    g.lineTo(18, 12.5);
    g.lineTo(29, 19);
    g.lineTo(29, 21.5);
    g.lineTo(18, 18);
    g.lineTo(17.6, 25);
    g.lineTo(21.5, 28);
    g.lineTo(21.5, 30);
    g.lineTo(16, 28.6);
    g.lineTo(10.5, 30);
    g.lineTo(10.5, 28);
    g.lineTo(14.4, 25);
    g.lineTo(14, 18);
    g.lineTo(3, 21.5);
    g.lineTo(3, 19);
    g.lineTo(14, 12.5);
    g.lineTo(14, 6);
    g.bezierCurveTo(14, 4, 14.4, 2, 16, 2);
    g.fill();
  }),
  // fighter-style delta for military traffic
  jet: make(32, (g) => {
    g.beginPath();
    g.moveTo(16, 1);
    g.lineTo(18.2, 10);
    g.lineTo(29, 22);
    g.lineTo(29, 24.5);
    g.lineTo(18.5, 21);
    g.lineTo(19.5, 27);
    g.lineTo(23, 30);
    g.lineTo(16, 28.5);
    g.lineTo(9, 30);
    g.lineTo(12.5, 27);
    g.lineTo(13.5, 21);
    g.lineTo(3, 24.5);
    g.lineTo(3, 22);
    g.lineTo(13.8, 10);
    g.closePath();
    g.fill();
  }),
  // ship hull pointing north
  ship: make(24, (g) => {
    g.beginPath();
    g.moveTo(12, 1.5);
    g.lineTo(17.5, 9);
    g.lineTo(17.5, 22);
    g.lineTo(6.5, 22);
    g.lineTo(6.5, 9);
    g.closePath();
    g.fill();
  }),
  dot: make(16, (g) => { g.beginPath(); g.arc(8, 8, 5.5, 0, Math.PI * 2); g.fill(); }),
  sat: make(28, (g) => {
    g.fillRect(11, 10, 6, 8);
    g.fillRect(1.5, 11.5, 8, 5);
    g.fillRect(18.5, 11.5, 8, 5);
    g.fillRect(13.3, 5, 1.4, 5);
    g.beginPath(); g.arc(14, 4.5, 2, 0, Math.PI * 2); g.fill();
  }),
  diamond: make(24, (g) => {
    g.beginPath(); g.moveTo(12, 1.5); g.lineTo(22.5, 12); g.lineTo(12, 22.5); g.lineTo(1.5, 12); g.closePath(); g.fill();
  }),
  star: make(26, (g) => {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 5 : 11.5;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      g.lineTo(13 + r * Math.cos(a), 13.5 + r * Math.sin(a));
    }
    g.closePath(); g.fill();
  }),
  hex: make(24, (g) => {
    g.beginPath();
    for (let i = 0; i < 6; i++) { const a = (Math.PI / 3) * i; g.lineTo(12 + 10.5 * Math.cos(a), 12 + 10.5 * Math.sin(a)); }
    g.closePath(); g.fill();
  }),
  square: make(20, (g) => { g.fillRect(3, 3, 14, 14); }),
  triangle: make(24, (g) => { g.beginPath(); g.moveTo(12, 2); g.lineTo(22.5, 21); g.lineTo(1.5, 21); g.closePath(); g.fill(); }),
  shield: make(24, (g) => {
    g.beginPath();
    g.moveTo(12, 1.5); g.lineTo(21.5, 5); g.lineTo(21, 12.5);
    g.quadraticCurveTo(19.5, 19.5, 12, 23); g.quadraticCurveTo(4.5, 19.5, 3, 12.5); g.lineTo(2.5, 5);
    g.closePath(); g.fill();
  }),
  trefoil: make(26, (g) => {
    g.beginPath(); g.arc(13, 13, 2.6, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 3; i++) {
      const a0 = (i * 2 * Math.PI) / 3 - Math.PI / 2 - Math.PI / 6;
      g.beginPath(); g.moveTo(13, 13); g.arc(13, 13, 11.5, a0, a0 + Math.PI / 3); g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(13, 13, 4.2, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
    g.beginPath(); g.arc(13, 13, 2.6, 0, Math.PI * 2); g.fill();
  }),
  camera: make(24, (g) => {
    g.beginPath(); g.roundRect(2, 7, 15, 11, 2.5); g.fill();
    g.beginPath(); g.moveTo(17, 10.5); g.lineTo(22.5, 7.5); g.lineTo(22.5, 17.5); g.lineTo(17, 14.5); g.closePath(); g.fill();
  }),
  ring: make(32, (g) => { g.lineWidth = 3; g.beginPath(); g.arc(16, 16, 12, 0, Math.PI * 2); g.stroke(); }),
  cross: make(22, (g) => { g.lineWidth = 3.5; g.beginPath(); g.moveTo(4, 4); g.lineTo(18, 18); g.moveTo(18, 4); g.lineTo(4, 18); g.stroke(); }),
  bolt: make(24, (g) => {
    g.beginPath(); g.moveTo(14, 1.5); g.lineTo(4, 13.5); g.lineTo(11, 13.5); g.lineTo(9, 22.5); g.lineTo(20, 9.5); g.lineTo(13, 9.5); g.closePath(); g.fill();
  }),
  skull: make(24, (g) => {
    g.beginPath(); g.arc(12, 10, 8.5, Math.PI, 0); g.lineTo(20.5, 13); g.lineTo(17, 16); g.lineTo(17, 21); g.lineTo(7, 21); g.lineTo(7, 16); g.lineTo(3.5, 13); g.closePath(); g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(8.5, 11, 2.3, 0, Math.PI * 2); g.arc(15.5, 11, 2.3, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
  }),
};

export function registerIcons(map) {
  for (const [name, img] of Object.entries(ICONS)) {
    if (!map.hasImage(name)) map.addImage(name, img, { pixelRatio: PX, sdf: true });
  }
  if (!map.hasImage('pulse')) map.addImage('pulse', pulsingDot(map, 90), { pixelRatio: 2 });
}

// Animated pulsing halo (MapLibre StyleImageInterface). Throttled to ~30 fps.
function pulsingDot(map, size) {
  return {
    width: size,
    height: size,
    data: new Uint8Array(size * size * 4),
    last: 0,
    onAdd() {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      this.ctx = c.getContext('2d', { willReadFrequently: true });
    },
    render() {
      const now = performance.now();
      if (now - this.last < 33) { map.triggerRepaint(); return false; }
      this.last = now;
      const t = (now % 1600) / 1600;
      const ctx = this.ctx;
      const r0 = (size / 2) * 0.25;
      const r = (size / 2) * 0.25 + (size / 2) * 0.7 * t;
      ctx.clearRect(0, 0, size, size);
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 40, 80, ${1 - t})`;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, r0 + (r - r0) * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 40, 80, ${0.18 * (1 - t)})`;
      ctx.fill();
      this.data = ctx.getImageData(0, 0, size, size).data;
      map.triggerRepaint();
      return true;
    },
  };
}
