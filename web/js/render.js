// Draws one frame of a leg on a canvas: the house, both animals, cheese and the overlays
// (sight, scent, bell, debugTiles, event markers), from God's point of view or as one bot saw it.
//
// Drawing only: everything it shows comes from a Frame (replay.js). The static house is drawn
// once per size into an offscreen canvas and copied on every frame.

export const VIEWS = ['god', 'cat', 'mouse'];

const COLORS = {
  background: '#090c16',
  floorA: '#1a2133',
  floorB: '#1d2538',
  wall: '#252c45',
  wallEdge: '#3b4568',
  table: '#6d4c33',
  tableEdge: '#8f6a48',
  hole: '#020308',
  holeRim: '#4a3d35',
  holeLabel: '#c8b8a6',
  cheese: '#f7c948',
  cheeseDark: '#c9971c',
  cat: '#f0883e',
  catDark: '#b95d1d',
  mouse: '#c7cbd6',
  mouseEar: '#e8a1b4',
  sight: 'rgba(255, 214, 102, 0.17)',
  scent: [126, 224, 150],
  bell: '#7fb2ff',
  catDebug: [255, 159, 67],
  mouseDebug: [77, 214, 232],
  fog: 'rgba(3, 5, 12, 0.74)',
  caught: '#ff5d6c',
  delivered: '#f7c948',
  tax: '#b18cff',
};

const FACING_ANGLE = { E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 };

export class BoardRenderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.map = null;
    this.staticLayer = null;
    this.tile = 0;
  }

  /**
   * params: the hidden house parameters, or null for a real game (then no bell range is drawn).
   * Sizes the canvas to fit `maxWidth` x `maxHeight` CSS pixels with square tiles.
   * Returns the tile size in CSS pixels.
   */
  layout(map, params, maxWidth, maxHeight) {
    const tile = Math.max(8, Math.floor(Math.min(maxWidth / map.width, maxHeight / map.height)));
    const dpr = window.devicePixelRatio || 1;
    const width = tile * map.width;
    const height = tile * map.height;
    if (this.map !== map || this.tile !== tile || this.dpr !== dpr) {
      this.map = map;
      this.params = params;
      this.tile = tile;
      this.dpr = dpr;
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      this.staticLayer = this.drawHouse(map, tile, dpr);
    }
    return tile;
  }

  /**
   * @param {object} frame   replay.js Frame
   * @param {{ view: string, layers: object }} options
   *   layers: { sight, scent, bell, catDebug, mouseDebug, markers } booleans
   */
  draw(frame, { view, layers }) {
    const { ctx, tile, map } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, map.width * tile, map.height * tile);
    ctx.drawImage(this.staticLayer, 0, 0, map.width * tile, map.height * tile);

    const record = frame.record;
    const seesMouse = view !== 'cat' || frame.catSeesMouse;
    const seesCat = view !== 'mouse' || frame.mouseSeesCat;

    if (view === 'cat') this.drawFog(frame.catVisible);
    if (view === 'mouse') this.drawFog(frame.mouseVisible);
    if (view === 'god' && layers.sight) this.fillTiles(frame.catVisible, COLORS.sight);
    if (layers.scent) this.drawScent(view === 'god' ? frame.scent : view === 'cat' ? frame.smelled : []);
    if (record && layers.catDebug && record.catDebugTiles) this.drawDebugTiles(record.catDebugTiles, COLORS.catDebug);
    if (record && layers.mouseDebug && record.mouseDebugTiles) this.drawDebugTiles(record.mouseDebugTiles, COLORS.mouseDebug);
    for (const [x, y] of frame.cheese) this.drawCheese(x + 0.5, y + 0.5, 0.32);
    if (layers.bell) this.drawBell(frame, view);
    if (seesMouse) this.drawMouse(frame.mouse, frame.mouseFacing, frame.tunnelProgress);
    if (seesCat) this.drawCat(frame.cat);
    if (layers.markers) this.drawMarkers(frame.received, frame);
  }

  // ------------------------------------------------------------ the house

  drawHouse(map, tile, dpr) {
    const layer = document.createElement('canvas');
    layer.width = Math.round(map.width * tile * dpr);
    layer.height = Math.round(map.height * tile * dpr);
    const ctx = layer.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.fillStyle = COLORS.background;
    ctx.fillRect(0, 0, map.width * tile, map.height * tile);

    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const ch = map.rows[y][x];
        const px = x * tile;
        const py = y * tile;
        if (ch === '#') {
          ctx.fillStyle = COLORS.wall;
          ctx.fillRect(px, py, tile, tile);
          // A thin edge where a wall meets the floor below it gives the walls some depth.
          if (y + 1 < map.height && map.rows[y + 1][x] !== '#') {
            ctx.fillStyle = COLORS.wallEdge;
            ctx.fillRect(px, py + tile - Math.max(2, tile * 0.12), tile, Math.max(2, tile * 0.12));
          }
          continue;
        }
        // Kitchen floor: a soft checkerboard.
        ctx.fillStyle = (x + y) % 2 ? COLORS.floorA : COLORS.floorB;
        ctx.fillRect(px, py, tile, tile);
        if (ch === 'T') {
          const inset = tile * 0.1;
          ctx.fillStyle = COLORS.table;
          roundRect(ctx, px + inset, py + inset, tile - 2 * inset, tile - 2 * inset, tile * 0.14);
          ctx.fill();
          ctx.strokeStyle = COLORS.tableEdge;
          ctx.lineWidth = Math.max(1, tile * 0.06);
          ctx.stroke();
        }
      }
    }
    map.holes.forEach((hole, i) => {
      const cx = (hole.x + 0.5) * tile;
      const cy = (hole.y + 0.5) * tile;
      ctx.fillStyle = COLORS.wall;
      ctx.fillRect(hole.x * tile, hole.y * tile, tile, tile);
      ctx.beginPath();
      ctx.ellipse(cx, cy + tile * 0.08, tile * 0.36, tile * 0.3, 0, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.hole;
      ctx.fill();
      ctx.strokeStyle = COLORS.holeRim;
      ctx.lineWidth = Math.max(1, tile * 0.08);
      ctx.stroke();
      ctx.fillStyle = COLORS.holeLabel;
      ctx.font = `600 ${Math.max(8, Math.round(tile * 0.42))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i), cx, cy + tile * 0.08);
    });
    return layer;
  }

  // ------------------------------------------------------------ overlays

  fillTiles(keys, color) {
    const { ctx, tile, map } = this;
    ctx.fillStyle = color;
    for (const k of keys) ctx.fillRect((k % map.width) * tile, Math.floor(k / map.width) * tile, tile, tile);
  }

  /** Darkens every tile the bot cannot see; walls stay as they are (the bots know the map). */
  drawFog(visible) {
    const { ctx, tile, map } = this;
    ctx.fillStyle = COLORS.fog;
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (map.rows[y][x] === '#' || visible.has(y * map.width + x)) continue;
        ctx.fillRect(x * tile, y * tile, tile, tile);
      }
    }
  }

  drawScent(tiles) {
    const { ctx, tile } = this;
    const [r, g, b] = COLORS.scent;
    for (const [x, y, strength] of tiles) {
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.12 + 0.5 * strength})`;
      ctx.beginPath();
      ctx.arc((x + 0.5) * tile, (y + 0.5) * tile, tile * (0.18 + 0.22 * strength), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** debugTiles are [x, y, weight?]: weight (0..1, default 1) sets how strongly a tile lights up. */
  drawDebugTiles(tiles, [r, g, b]) {
    const { ctx, tile, map } = this;
    ctx.lineWidth = Math.max(1.5, tile * 0.1);
    for (const [x, y, weight] of tiles) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const w = Number.isFinite(weight) ? Math.min(1, Math.max(0.1, weight)) : 1;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.12 + 0.3 * w})`;
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.45 + 0.5 * w})`;
      const inset = tile * 0.12;
      ctx.fillRect(x * tile + inset, y * tile + inset, tile - 2 * inset, tile - 2 * inset);
      ctx.strokeRect(x * tile + inset, y * tile + inset, tile - 2 * inset, tile - 2 * inset);
    }
  }

  /**
   * God view: the farthest the mouse can hear the bell this turn (bigger right after a sprint).
   * Mouse view: the bell reading itself, a rough distance to the cat.
   */
  drawBell(frame, view) {
    const { ctx, tile, params } = this;
    const { mouse, record } = frame;
    if (!record || mouse.tunneling || view === 'cat') return;
    const cx = (mouse.x + 0.5) * tile;
    const cy = (mouse.y + 0.5) * tile;
    ctx.save();
    ctx.strokeStyle = COLORS.bell;
    ctx.lineWidth = Math.max(1, tile * 0.07);
    if (view === 'god' && params) {
      const radius = params.bellRange + (frame.catSprinted ? params.sprintBellBonus : 0);
      ctx.setLineDash([tile * 0.3, tile * 0.25]);
      ctx.globalAlpha = 0.55;
      circle(ctx, cx, cy, radius * tile);
      ctx.stroke();
    }
    if (record.bell !== null && record.bell !== undefined) {
      ctx.setLineDash([]);
      ctx.globalAlpha = record.bellLoud ? 0.95 : 0.7;
      ctx.lineWidth = Math.max(1.5, tile * (record.bellLoud ? 0.16 : 0.09));
      circle(ctx, cx, cy, record.bell * tile);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawMarkers(events, frame) {
    const { ctx, tile, map } = this;
    for (const e of events) {
      if (e.type === 'caught') {
        this.drawBurst(e.x + 0.5, e.y + 0.5, COLORS.caught);
        this.drawLabel('+3', e.x + 0.5, e.y - 0.15, COLORS.caught);
      } else if (e.type === 'delivered') {
        const hole = map.holes[e.hole];
        this.drawBurst(hole.x + 0.5, hole.y + 0.5, COLORS.delivered);
        this.drawLabel('+3', hole.x + 0.5, hole.y - 0.15, COLORS.delivered);
      } else if (e.type === 'hidingTax') {
        this.drawLabel('+1 tax', frame.cat.x + 0.5, frame.cat.y - 0.25, COLORS.tax);
      } else if (e.type === 'dropped' || e.type === 'pickup') {
        ctx.strokeStyle = COLORS.cheese;
        ctx.lineWidth = Math.max(1, tile * 0.08);
        ctx.setLineDash([tile * 0.15, tile * 0.12]);
        circle(ctx, (e.x + 0.5) * tile, (e.y + 0.5) * tile, tile * 0.48);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  drawBurst(cx, cy, color) {
    const { ctx, tile } = this;
    ctx.save();
    ctx.translate(cx * tile, cy * tile);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, tile * 0.1);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * tile * 0.42, Math.sin(a) * tile * 0.42);
      ctx.lineTo(Math.cos(a) * tile * 0.72, Math.sin(a) * tile * 0.72);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawLabel(text, cx, cy, color) {
    const { ctx, tile } = this;
    ctx.font = `700 ${Math.max(10, Math.round(tile * 0.5))}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLORS.background;
    ctx.strokeText(text, cx * tile, cy * tile);
    ctx.fillStyle = color;
    ctx.fillText(text, cx * tile, cy * tile);
  }

  // ------------------------------------------------------------ pieces

  drawCheese(cx, cy, size) {
    const { ctx, tile } = this;
    const s = size * tile;
    ctx.save();
    ctx.translate(cx * tile, cy * tile);
    ctx.beginPath();
    ctx.moveTo(-s, s * 0.6);
    ctx.lineTo(s, s * 0.6);
    ctx.lineTo(s * 0.7, -s * 0.7);
    ctx.closePath();
    ctx.fillStyle = COLORS.cheese;
    ctx.fill();
    ctx.strokeStyle = COLORS.cheeseDark;
    ctx.lineWidth = Math.max(1, tile * 0.05);
    ctx.stroke();
    ctx.fillStyle = COLORS.cheeseDark;
    circle(ctx, s * 0.25, s * 0.2, s * 0.16);
    ctx.fill();
    ctx.restore();
  }

  drawCat(cat) {
    const { ctx, tile } = this;
    const r = tile * 0.38;
    ctx.save();
    ctx.translate((cat.x + 0.5) * tile, (cat.y + 0.5) * tile);
    ctx.rotate(FACING_ANGLE[cat.facing] ?? 0);
    // Local frame: the cat faces +x.
    ctx.fillStyle = COLORS.cat;
    ctx.strokeStyle = COLORS.catDark;
    ctx.lineWidth = Math.max(1, tile * 0.06);
    for (const side of [-1, 1]) { // ears, towards the front
      ctx.beginPath();
      ctx.moveTo(r * 0.05, side * r * 0.35);
      ctx.lineTo(r * 0.95, side * r * 0.95);
      ctx.lineTo(r * 0.55, side * r * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    circle(ctx, 0, 0, r * 0.82);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1b1206';
    for (const side of [-1, 1]) {
      circle(ctx, r * 0.4, side * r * 0.3, Math.max(1, r * 0.11));
      ctx.fill();
    }
    ctx.restore();
  }

  drawMouse(mouse, facing, tunnelProgress) {
    const { ctx, tile, map } = this;
    let { x, y } = mouse;
    let alpha = 1;
    let scale = 1;
    if (mouse.tunneling) {
      // Shown travelling inside the walls, from the departure hole (where x, y stay) to the destination.
      const to = map.holes[mouse.tunneling.to];
      ctx.save();
      ctx.strokeStyle = COLORS.mouse;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = Math.max(1, tile * 0.06);
      ctx.setLineDash([tile * 0.2, tile * 0.2]);
      ctx.beginPath();
      ctx.moveTo((mouse.x + 0.5) * tile, (mouse.y + 0.5) * tile);
      ctx.lineTo((to.x + 0.5) * tile, (to.y + 0.5) * tile);
      ctx.stroke();
      ctx.restore();
      x = mouse.x + (to.x - mouse.x) * tunnelProgress;
      y = mouse.y + (to.y - mouse.y) * tunnelProgress;
      alpha = 0.55;
      scale = 0.8;
    } else if (mouse.inHole !== null) {
      alpha = 0.7;
      scale = 0.75;
    }

    const r = tile * 0.3 * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate((x + 0.5) * tile, (y + 0.5) * tile);
    ctx.rotate(FACING_ANGLE[facing] ?? 0);
    ctx.strokeStyle = COLORS.mouse; // tail
    ctx.lineWidth = Math.max(1, tile * 0.05);
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, 0);
    ctx.quadraticCurveTo(-r * 1.6, r * 0.6, -r * 1.7, -r * 0.1);
    ctx.stroke();
    ctx.fillStyle = COLORS.mouseEar;
    for (const side of [-1, 1]) {
      circle(ctx, r * 0.35, side * r * 0.62, r * 0.36);
      ctx.fill();
    }
    ctx.fillStyle = COLORS.mouse;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.05, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1b1d24';
    circle(ctx, r * 0.95, 0, Math.max(1, r * 0.13));
    ctx.fill();
    ctx.restore();
    if (mouse.carrying) this.drawCheese(x + 0.72, y + 0.3, 0.2);
  }
}

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
