/**
 * searchTreeView.js — live 2D search-tree panel (Canvas 2D, HiDPI, pan/zoom).
 * Mirrors the generator's search tree in real time with the same colour code
 * as the 3D overlay. Layout: tidy layered tree (leaves left-to-right, parents
 * centred over their children). Drag to pan, wheel to zoom, hover for details.
 */
import { STATE_COLORS } from './graphOverlay.js';

export class SearchTreeView {
  constructor(canvas, tooltip, graph) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tip = tooltip;
    this.graph = graph;
    this.tree = null;
    this.current = null;
    this.pathIds = new Set();
    this.view = { x: 0, y: 0, k: 1 };
    this.autoFit = true;
    this.layout = new Map();
    this._bind();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  _bind() {
    let drag = null;
    this.canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener('pointerup', () => { drag = null; });
    this.canvas.addEventListener('pointermove', (e) => {
      if (drag) {
        this.view.x += e.clientX - drag.x; this.view.y += e.clientY - drag.y;
        drag = { x: e.clientX, y: e.clientY };
        this.autoFit = false;
        this.draw();
      }
      this._hover(e);
    });
    this.canvas.addEventListener('pointerleave', () => { this.tip.hidden = true; });
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.canvas.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const f = Math.exp(-e.deltaY * 0.0015);
      this.view.x = mx - (mx - this.view.x) * f;
      this.view.y = my - (my - this.view.y) * f;
      this.view.k *= f;
      this.autoFit = false;
      this.draw();
    }, { passive: false });
  }

  fit() { this.autoFit = true; this.draw(); }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.canvas.width = w * dpr; this.canvas.height = h * dpr;
    this.dpr = dpr;
    this.draw();
  }

  reset() { this.tree = null; this.current = null; this.pathIds = new Set(); this.layout.clear(); this.autoFit = true; this.draw(); }

  update(step) {
    this.tree = step.tree;
    this.current = step.current ? step.current.id : null;
    this.pathIds = new Set(step.pathNodeIds || []);
    this._layout();
    this.draw();
  }

  _layout() {
    const kids = new Map();
    let root = null;
    for (const n of this.tree.values()) {
      if (n.parent === null) root = n;
      else { if (!kids.has(n.parent)) kids.set(n.parent, []); kids.get(n.parent).push(n); }
    }
    this.layout.clear();
    if (!root) return;
    let leaf = 0;
    const place = (n) => {
      const ch = kids.get(n.id) || [];
      let x;
      if (!ch.length) x = leaf++;
      else { const xs = ch.map(place); x = (xs[0] + xs[xs.length - 1]) / 2; }
      this.layout.set(n.id, { x, y: n.depth, node: n });
      return x;
    };
    place(root);
    this.leaves = Math.max(1, leaf);
    this.depth = Math.max(...[...this.layout.values()].map((p) => p.y), 0) + 1;
  }

  _screen(p) { return { x: this.view.x + p.x * 46 * this.view.k, y: this.view.y + p.y * 64 * this.view.k }; }

  draw() {
    const { ctx, canvas } = this;
    const dpr = this.dpr || 1;
    const W = canvas.width / dpr, H = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!this.tree || !this.layout.size) {
      ctx.fillStyle = 'rgba(200,215,240,0.55)';
      ctx.font = '13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Run a search to grow the state-space search tree', W / 2, H / 2);
      return;
    }
    if (this.autoFit) {
      const tw = (this.leaves - 1) * 46 + 80, th = (this.depth - 1) * 64 + 70;
      const k = Math.min(1.6, (W - 20) / tw, (H - 20) / th);
      this.view.k = k;
      this.view.x = (W - (this.leaves - 1) * 46 * k) / 2;
      this.view.y = 30 * Math.min(1, k) + 8;
    }
    const k = this.view.k;
    // edges
    for (const p of this.layout.values()) {
      const n = p.node;
      if (n.parent === null) continue;
      const pp = this.layout.get(n.parent);
      if (!pp) continue;
      const a = this._screen(pp), b = this._screen(p);
      const onPath = this.pathIds.has(n.id) && this.pathIds.has(n.parent);
      ctx.strokeStyle = onPath ? STATE_COLORS.path : n.status === 'replaced' ? 'rgba(120,130,145,0.5)' : 'rgba(160,180,210,0.45)';
      ctx.lineWidth = onPath ? 3 : 1.2;
      ctx.setLineDash(n.status === 'replaced' ? [4, 4] : []);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.bezierCurveTo(a.x, (a.y + b.y) / 2, b.x, (a.y + b.y) / 2, b.x, b.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // nodes
    const r = Math.max(3, 9 * Math.min(1.3, k));
    for (const p of this.layout.values()) {
      const n = p.node, s = this._screen(p);
      let col = n.status === 'frontier' ? STATE_COLORS.frontier : n.status === 'replaced' ? STATE_COLORS.replaced : STATE_COLORS.explored;
      if (n.parent === null) col = STATE_COLORS.start;
      if (n.status === 'goal') col = STATE_COLORS.goal;
      if (this.pathIds.has(n.id) && n.status !== 'goal' && n.parent !== null) col = STATE_COLORS.path;
      if (n.id === this.current) {
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath(); ctx.arc(s.x, s.y, r + 6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = n.id === this.current ? '#fff' : 'rgba(0,0,0,0.45)';
      ctx.lineWidth = n.id === this.current ? 2.5 : 1;
      ctx.stroke();
      if (n.expandOrder && k > 0.55) {
        ctx.fillStyle = '#0b1020';
        ctx.font = `bold ${Math.round(r * 0.95)}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n.expandOrder), s.x, s.y + 0.5);
      }
      if (k > 0.45) {
        ctx.fillStyle = 'rgba(225,235,255,0.92)';
        ctx.font = `${Math.round(10 * Math.min(1.25, k))}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(this.graph.node(n.state).short, s.x, s.y + r + 3);
        if (k > 0.85) {
          ctx.fillStyle = 'rgba(170,190,220,0.8)';
          ctx.font = `${Math.round(9 * Math.min(1.2, k))}px Consolas, monospace`;
          ctx.fillText(`g${n.g.toFixed(0)} h${n.h.toFixed(0)}`, s.x, s.y + r + 15);
        }
      }
    }
  }

  _hover(e) {
    if (!this.layout.size) return;
    const rc = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rc.left, my = e.clientY - rc.top;
    let best = null, bd = 14;
    for (const p of this.layout.values()) {
      const s = this._screen(p), d = Math.hypot(s.x - mx, s.y - my);
      if (d < bd) { bd = d; best = p.node; }
    }
    if (!best) { this.tip.hidden = true; return; }
    const nd = this.graph.node(best.state);
    this.tip.hidden = false;
    this.tip.innerHTML = `<b>${nd.name}</b><br>search node #${best.id} · depth ${best.depth}<br>` +
      `${best.action ? `action: <code>${best.action}</code><br>` : 'root (S₀)<br>'}` +
      `g(n) = ${best.g.toFixed(1)} · h(n) = ${best.h.toFixed(1)} · f(n) = ${(best.g + best.h).toFixed(1)}<br>` +
      `status: ${best.status}${best.expandOrder ? ` (expanded #${best.expandOrder})` : ''}`;
    const pr = this.canvas.parentElement.getBoundingClientRect();
    this.tip.style.left = `${Math.min(e.clientX - pr.left + 14, pr.width - 230)}px`;
    this.tip.style.top = `${e.clientY - pr.top + 14}px`;
  }
}
