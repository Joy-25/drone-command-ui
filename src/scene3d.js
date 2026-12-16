// Interactive 3D Cartesian view of the maneuver, drawn in SVG with an orthographic camera.
// Drag to rotate, wheel to zoom, preset buttons for Iso / Top / Front / Side.
// World frame: x, y horizontal, z up (metres). Start = origin (solid drone), target = dashed ghost drone.

const W = 420;
const H = 300;
const C = [W / 2, H / 2 + 20];
const DEG = Math.PI / 180;

export const VIEWS = {
  iso: { yaw: -125, pitch: 25 },
  top: { yaw: 0, pitch: 90 },
  front: { yaw: 0, pitch: 0 },
  side: { yaw: -90, pitch: 0 },
};

const fmt = (v) => String(+(+v).toFixed(2));
const niceStep = (span) => {
  const raw = span / 5;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
};

export function createScene(svg) {
  const cam = { ...VIEWS.iso, zoom: 1 };
  let data = { d: [0, 0, 0], L: 1, label: '' };

  // world -> screen
  const project = ([x, y, z], s) => {
    const cy = Math.cos(cam.yaw * DEG), sy = Math.sin(cam.yaw * DEG);
    const cp = Math.cos(cam.pitch * DEG), sp = Math.sin(cam.pitch * DEG);
    const xr = x * cy - y * sy;          // screen right
    const yr = x * sy + y * cy;          // into the screen (before pitch)
    const up = z * cp + yr * sp;         // screen up
    return [C[0] + xr * s, C[1] - up * s];
  };

  function draw() {
    const d = data.d;
    const ext = Math.max(1, ...d.map(Math.abs));           // metres shown on each axis
    const s = (105 / ext) * cam.zoom;                      // px per metre
    const P = (v) => project(v, s);
    const line = (a, b, cls, extra = '') => {
      const [x1, y1] = P(a); const [x2, y2] = P(b);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}" ${extra}/>`;
    };
    const text = (v, str, cls, dx = 0, dy = 0) => {
      const [x, y] = P(v);
      return `<text x="${x + dx}" y="${y + dy}" class="${cls}">${str}</text>`;
    };

    // ground grid (z = 0) covering origin and target
    const step = niceStep(ext);
    const lo = (i) => Math.min(0, Math.floor(Math.min(0, d[i]) / step) * step) - step;
    const hi = (i) => Math.max(0, Math.ceil(Math.max(0, d[i]) / step) * step) + step;
    let grid = '';
    for (let x = lo(0); x <= hi(0) + 1e-9; x += step) grid += line([x, lo(1), 0], [x, hi(1), 0], 'grid');
    for (let y = lo(1); y <= hi(1) + 1e-9; y += step) grid += line([lo(0), y, 0], [hi(0), y, 0], 'grid');

    // axes with arrow heads, ticks and labels
    const A = ext * 1.25;
    const axes = [['x', [1, 0, 0]], ['y', [0, 1, 0]], ['z', [0, 0, 1]]].map(([n, u]) => {
      const tip = u.map((c) => c * A);
      let ticks = '';
      for (let t = step; t <= ext + 1e-9; t += step) {
        ticks += text(u.map((c) => c * t), fmt(t), `tick tick-${n}`, 3, 10);
      }
      return line(u.map((c) => -c * A * 0.35), [0, 0, 0], `axis-neg axis-${n}`)
        + line([0, 0, 0], tip, `axis axis-${n}`, `marker-end="url(#ah-${n})"`)
        + text(tip, `+${n}`, `axis-label axis-${n}`, 6, 4) + ticks;
    }).join('');

    // target guides: drop line to the ground and ground projection to the axes
    const n = Math.hypot(...d);
    const ground = [d[0], d[1], 0];
    const guides = n > 0
      ? line(d, ground, 'guide') + line(ground, [d[0], 0, 0], 'guide') + line(ground, [0, d[1], 0], 'guide')
      : '';
    const path = n > 0 ? line([0, 0, 0], d, 'path', 'marker-end="url(#ah-path)"') : '';

    // drones are billboards; the cable hangs along world -z
    const cablePx = (14 + Math.min(Math.max(data.L, 0.2), 2) * 12) * Math.cos(cam.pitch * DEG);
    const drone = (v, ghost) => {
      const [x, y] = P(v);
      const by = y - 4 - Math.max(cablePx, 0) - 9; // payload bottom sits on the point
      return `<g class="drone ${ghost ? 'ghost' : 'solid'}" transform="translate(${x},${y}) scale(0.7) translate(0,${by - y})">
        <line x1="-15" y1="0" x2="15" y2="0" class="frame"/>
        <ellipse cx="-15" cy="-4" rx="9" ry="2.5" class="rotor"/><ellipse cx="15" cy="-4" rx="9" ry="2.5" class="rotor"/>
        <rect x="-6" y="-4" width="12" height="8" rx="2" class="body"/>
        <line x1="0" y1="4" x2="0" y2="${4 + Math.max(cablePx, 0)}" class="cable"/>
        <rect x="-5" y="${4 + Math.max(cablePx, 0)}" width="10" height="9" rx="2" class="load"/>
      </g>`;
    };
    const [ox, oy] = P([0, 0, 0]);

    // reference frame gizmo (top right): body axes with the origin at the drone's centre,
    // turning with the camera like the view cube in CAD tools
    const G = [W - 46, 58], gr = 26;
    const gdir = (u) => { const [px, py] = project(u, gr); return [G[0] + px - C[0], G[1] + py - C[1]]; };
    const gaxes = [['x', [1, 0, 0]], ['y', [0, 1, 0]], ['z', [0, 0, 1]]]
      .map(([k, u]) => ({ k, p: gdir(u), depth: (() => { const cy = Math.cos(cam.yaw * DEG), sy = Math.sin(cam.yaw * DEG), cp = Math.cos(cam.pitch * DEG), sp = Math.sin(cam.pitch * DEG); const yr = u[0] * sy + u[1] * cy; return yr * cp - u[2] * sp; })() }))
      .sort((a, b) => b.depth - a.depth); // far axes first
    const gizmo = `<g class="gizmo">
        <circle cx="${G[0]}" cy="${G[1]}" r="${gr + 14}" class="gz-bg"/>
        ${gaxes.map(({ k, p: [x, y] }) => `<line x1="${G[0]}" y1="${G[1]}" x2="${x}" y2="${y}" class="gz-axis axis-${k}"/>
          <circle cx="${x}" cy="${y}" r="7.5" class="gz-tip gz-${k}"/><text x="${x}" y="${y + 3.6}" class="gz-lbl">${k}</text>`).join('')}
        <circle cx="${G[0]}" cy="${G[1]}" r="3" class="gz-o"/>
        <text x="${G[0]}" y="${G[1] + gr + 28}" class="gz-cap">origin: drone centre</text>
      </g>`;
    const [tx, ty] = P(d);

    svg.innerHTML = `
      <defs>
        ${['x', 'y', 'z', 'path'].map((k) => `<marker id="ah-${k}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ah-${k}"/></marker>`).join('')}
      </defs>
      <rect width="${W}" height="${H}" class="bg"/>
      ${grid}${axes}${guides}${path}
      ${drone([0, 0, 0], false)}
      ${n > 0 ? drone(d, true) : ''}
      <circle cx="${ox}" cy="${oy}" r="3.5" class="pt-start"/>
      ${n > 0 ? `<circle cx="${tx}" cy="${ty}" r="3.5" class="pt-end"/>` : ''}
      <text x="${ox + 8}" y="${oy + 16}" class="pt-label">Start (0, 0, 0)</text>
      ${n > 0 ? `<text x="${tx + 8}" y="${ty + 16}" class="pt-label">Target (${d.map(fmt).join(', ')})</text>` : ''}
      ${gizmo}
      <text x="12" y="20" class="hud">|d| = ${fmt(n)} m, L = ${fmt(data.L)} m</text>
      <text x="12" y="36" class="hud dim">${data.label}</text>
      <text x="${W - 10}" y="${H - 10}" text-anchor="end" class="hud dim">yaw ${Math.round(cam.yaw)}°, pitch ${Math.round(cam.pitch)}°</text>`;
  }

  // interaction
  let drag = null;
  svg.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch };
    svg.setPointerCapture(e.pointerId);
    svg.classList.add('dragging');
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    cam.yaw = drag.yaw - (e.clientX - drag.x) * 0.5;
    cam.pitch = Math.max(-20, Math.min(90, drag.pitch + (e.clientY - drag.y) * 0.5));
    draw();
  });
  const end = () => { drag = null; svg.classList.remove('dragging'); };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.zoom = Math.max(0.3, Math.min(4, cam.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    draw();
  }, { passive: false });

  return {
    update(next) { data = { ...data, ...next }; draw(); },
    setView(name) { Object.assign(cam, VIEWS[name], { zoom: 1 }); draw(); },
  };
}
