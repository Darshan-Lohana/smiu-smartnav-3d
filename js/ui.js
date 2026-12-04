/**
 * ui.js — DOM rendering for the glassmorphism HUD:
 * formal problem panel, telemetry, frontier list, benchmark matrix (+CSV),
 * chat log, toasts, context menu, event toggles.
 */
import { BUILDINGS, EVENTS, TERRAIN, floorName, selectableNodes } from './campusData.js';
import { ALGORITHMS } from './searchAlgorithms.js';

const $ = (id) => document.getElementById(id);
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '∞');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class UI {
  constructor(graph) {
    this.graph = graph;
    this.benchRows = [];
  }

  populateSelects() {
    for (const sel of [$('startSel'), $('goalSel')]) {
      sel.innerHTML = '';
      for (const [group, nodes] of selectableNodes(this.graph)) {
        const og = document.createElement('optgroup');
        og.label = group;
        for (const n of nodes) {
          const o = document.createElement('option');
          o.value = n.id;
          o.textContent = n.building && BUILDINGS[n.building].floors > 1 && n.floor ? `${n.name} · ${floorName(n.floor)}` : n.name;
          og.appendChild(o);
        }
        sel.appendChild(og);
      }
    }
  }

  /** Ensure non-key nodes chosen in 3D also appear in the selects. */
  ensureOption(sel, id) {
    if ([...sel.options].some((o) => o.value === id)) return;
    const n = this.graph.node(id);
    const o = document.createElement('option');
    o.value = id;
    o.textContent = `${n.name}${n.floor ? ` · ${floorName(n.floor)}` : ''}`;
    sel.appendChild(o);
  }

  renderEvents(active, onToggle) {
    const box = $('eventList');
    box.innerHTML = '';
    for (const ev of Object.values(EVENTS)) {
      const d = document.createElement('div');
      d.className = `event${active.has(ev.id) ? ' on' : ''}`;
      d.innerHTML = `<span class="ic">${ev.icon}</span><div><b>${esc(ev.name)}</b><div class="desc">${esc(ev.desc)}</div></div><span class="switch"></span>`;
      d.addEventListener('click', () => onToggle(ev.id));
      box.appendChild(d);
    }
  }

  algoInfo(key) {
    const a = ALGORITHMS[key];
    $('algoInfo').innerHTML = `<b>${a.name}</b> — frontier: ${a.frontier}; ${a.evaluation}.<br>Complete: ${a.complete} · Optimal: ${a.optimal}`;
  }

  toast(msg, ms = 2600) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = msg;
    $('toasts').appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 450); }, ms);
  }

  chat(role, html) {
    const log = $('chatLog');
    const m = document.createElement('div');
    m.className = `msg ${role}`;
    m.innerHTML = html;
    log.appendChild(m);
    while (log.children.length > 30) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    return m;
  }

  /* --------------------------------------------------------- telemetry */
  telemetry(status, step) {
    $('tStatus').textContent = status;
    const m = step?.metrics;
    $('tExpanded').textContent = m ? m.expanded : 0;
    $('tFrontier').textContent = m ? m.frontierSize : 0;
    $('tMaxFrontier').textContent = m ? m.maxFrontier : 0;
    $('tExplored').textContent = m ? m.exploredSize : 0;
    $('tCost').textContent = step?.cost != null && Number.isFinite(step.cost) ? `${step.cost.toFixed(1)} m` : '—';
    $('tMessage').textContent = step?.message || '';
  }

  /* --------------------------------------------------------- formalism */
  formalism({ start, goal, algoKey, step }) {
    const G = this.graph;
    const S = G.node(start), T = G.node(goal);
    const a = ALGORITHMS[algoKey];
    const loc = (n) => `(${n.x.toFixed(0)}, ${n.y.toFixed(1)}, ${n.z.toFixed(0)})`;
    const where = (n) => (n.building ? `${BUILDINGS[n.building].name}, ${floorName(n.floor)}` : 'Campus grounds');
    const cur = step?.current ? G.node(step.current.state) : S;
    const curNode = step?.current;
    const consistent = G.heuristicIsConsistent();
    const ev = [...G.activeEvents].map((id) => EVENTS[id].icon + ' ' + EVENTS[id].name);
    let actions = '';
    const acts = step?.actions?.length ? step.actions : G.neighbors(cur.id).map((x) => ({ ...x, why: '' }));
    actions = acts.map((x) => `<li><span>${esc(x.name)}</span><span>c = ${f1(x.cost)}${x.why ? ` <span class="${x.why === 'generated' || x.why.startsWith('replaced') ? 'gen' : 'why'}">· ${esc(x.why)}</span>` : ''}</span></li>`).join('');
    let transition = '<span class="muted">—</span>';
    if (step?.children?.length) {
      transition = step.children.slice(0, 4).map((c) => {
        const to = G.node(c.state);
        return `T(${esc(cur.short)}, ${esc(c.action)}) → <b>${esc(to.short)}</b> · g: ${f1(curNode.g)} → ${f1(c.g)} · ${loc(to)}`;
      }).join('<br>') + (step.children.length > 4 ? `<br><span class="muted">+${step.children.length - 4} more</span>` : '');
    }
    let costLine = '';
    if (step?.children?.length) {
      const c = step.children[0];
      const e = G.edges[c.edgeId];
      const br = G.costBreakdown(e, curNode.state, c.state);
      costLine = `<div class="v small">Last edge: ${f1(br.base)} m × ${br.terrain} (${esc(TERRAIN[e.type].label)})${br.event > 1 ? ` × ${br.event.toFixed(2)} (events)` : ''}${br.penalty ? ` + ${br.penalty} (lift wait)` : ''} = <b>${f1(br.total)}</b></div>`;
    }
    const h = curNode ? curNode.h : G.dist(S.id, T.id);
    const g = curNode ? curNode.g : 0;
    const frontierChips = (step?.frontier || []).slice(0, 14).map((x) => `<span>${esc(G.node(x.state).short)}${a.key === 'bfs' || a.key === 'dfs' ? '' : ` ${f1(x.priority)}`}</span>`).join('');
    const exploredChips = (step?.explored || []).slice(-24).map((s) => `<span>${esc(G.node(s).short)}</span>`).join('');
    $('tabFormal').innerHTML = `
      <div class="fm-block"><div class="k">Initial state S₀</div><div class="v"><b class="c-start">${esc(S.name)}</b> · ${where(S)} · ${loc(S)}</div></div>
      <div class="fm-block"><div class="k">Goal state S<sub>G</sub></div><div class="v"><b class="c-goal">${esc(T.name)}</b> · ${where(T)} · ${loc(T)}<br><span class="muted small">Goal test: s = S<sub>G</sub> (${a.goalTest})</span></div></div>
      <div class="fm-block"><div class="k">State space S</div><div class="v">Weighted 3D graph <span class="math">G = (V, E)</span>, |V| = ${G.nodes.size} walkable nodes, |E| = ${G.edges.length} edges across ground & upper floors.${ev.length ? `<br>Active events: ${ev.join(', ')}` : ''}${G.avoidStairs ? '<br>♿ Step-free mode: stairs and entrance steps closed' : ''}</div></div>
      <div class="fm-block"><div class="k">Actions A(s) — s = ${esc(cur.short)}</div><ul class="fm-actions">${actions}</ul></div>
      <div class="fm-block"><div class="k">Transition model T(s, a) → s′</div><div class="v small">${transition}</div></div>
      <div class="fm-block"><div class="k">Path cost c(s, a, s′)</div><div class="v"><span class="math">c = segment length × terrain × events (+ lift wait)</span><br><span class="small muted">paved 1.0 · lawn 1.15 · steps/ramp 1.1 · stairs 2.5 · elevator 1.0 + 8 boarding</span></div>${costLine}</div>
      <div class="fm-block"><div class="k">Heuristic h(n)</div><div class="v"><span class="math">h(n) = √((x−x_G)² + (y−y_G)² + (z−z_G)²)</span><br>h(${esc(cur.short)}) = <b>${f1(h)}</b> · g = ${f1(g)} · f = g + h = <b>${f1(g + h)}</b><br><span class="${consistent ? 'ok' : 'bad'} small">${consistent ? '✔ admissible & consistent — every c(s,a,s′) ≥ d₃(s,s′)' : '✘ heuristic not consistent'}</span></div></div>
      <div class="fm-block"><div class="k">${esc(a.name)} — ${esc(a.frontier)}</div><div class="v small">Evaluation: <span class="math">${esc(a.evaluation)}</span> · Complete: ${esc(a.complete)} · Optimal: ${esc(a.optimal)} · Time ${esc(a.time)}, Space ${esc(a.space)}</div>
        <div class="small muted" style="margin-top:6px">Frontier (pop order${a.key === 'bfs' || a.key === 'dfs' ? '' : ', priority'}):</div><div class="chiplist fr">${frontierChips || '<span>—</span>'}</div>
        <div class="small muted" style="margin-top:6px">Explored / closed set (${step?.explored?.length || 0}):</div><div class="chiplist">${exploredChips || '<span>—</span>'}</div></div>`;
  }

  frontierList(step) {
    const G = this.graph;
    const fr = step?.frontier || [];
    $('frontierList').innerHTML = fr.length
      ? `<b>Frontier (${fr.length})</b>: ` + fr.slice(0, 20).map((x) => `${esc(G.node(x.state).short)}<span class="muted">${step.algorithm === 'bfs' || step.algorithm === 'dfs' ? '' : `(${f1(x.priority)})`}</span>`).join(' → ')
      : '';
  }

  /* --------------------------------------------------------- benchmark */
  addBench(rows) {
    rows.forEach((r, i) => { r.groupStart = i === 0; });
    this.benchRows = [...rows, ...this.benchRows].slice(0, 60);
    this.renderBench(rows);
  }

  renderBench(latest) {
    const tb = document.querySelector('#benchTable tbody');
    const G = this.graph;
    // best values within each group
    const groups = [];
    let cur = [];
    for (const r of this.benchRows) { if (r.groupStart && cur.length) { groups.push(cur); cur = []; } cur.push(r); }
    if (cur.length) groups.push(cur);
    tb.innerHTML = '';
    for (const grp of groups) {
      const best = (k) => Math.min(...grp.map((r) => r[k]));
      const bExp = best('expanded'), bF = best('maxFrontier'), bC = best('cost'), bT = best('ms');
      grp.forEach((r, i) => {
        const tr = document.createElement('tr');
        if (i === 0) tr.className = 'group-start';
        const a = ALGORITHMS[r.algo];
        const cls = (v, b) => (grp.length > 1 && Math.abs(v - b) < 1e-9 ? 'best' : '');
        tr.innerHTML = `<td><span class="dot" style="background:${a.color}"></span>${a.short}</td>
          <td title="${esc(r.conditions)}">${esc(G.node(r.start).short)} → ${esc(G.node(r.goal).short)}${r.conditions ? ' ⚡' : ''}</td>
          <td class="${cls(r.expanded, bExp)}">${r.expanded}</td><td>${r.generated}</td><td class="${cls(r.maxFrontier, bF)}">${r.maxFrontier}</td>
          <td class="${cls(r.cost, bC)}">${f1(r.cost)}</td><td>${r.hops}</td><td class="${cls(r.ms, bT)}">${r.ms.toFixed(3)}</td>
          <td>${!r.success ? '<span class="bad">no path</span>' : r.optimal ? '<span class="ok">✔ optimal</span>' : `<span class="bad">✘ +${(100 * (r.cost / r.optimalCost - 1)).toFixed(1)}%</span>`}</td>`;
        tb.appendChild(tr);
      });
    }
    if (latest?.length) this.benchChart(latest);
  }

  benchChart(rows) {
    const max = Math.max(1, ...rows.map((r) => r.expanded));
    const maxC = Math.max(1, ...rows.filter((r) => r.success).map((r) => r.cost));
    $('benchChart').innerHTML = `<div class="small muted">Nodes expanded (bar) · path cost — latest run</div>` + rows.map((r) => {
      const a = ALGORITHMS[r.algo];
      return `<div class="bar-row"><span>${a.short}</span><div class="track"><div class="fill" style="width:${(100 * r.expanded) / max}%;background:${a.color}"></div></div><span>${r.expanded}</span></div>` +
        `<div class="bar-row" style="opacity:.7"><span></span><div class="track" style="height:5px"><div class="fill" style="width:${(100 * (r.success ? r.cost : 0)) / maxC}%;background:${a.color}"></div></div><span>${f1(r.cost)}m</span></div>`;
    }).join('');
  }

  clearBench() { this.benchRows = []; this.renderBench([]); $('benchChart').innerHTML = ''; }

  exportCSV() {
    const G = this.graph;
    const head = ['algorithm', 'start', 'goal', 'conditions', 'nodes_expanded', 'nodes_generated', 'max_frontier', 'path_cost_m', 'hops', 'time_ms', 'optimal', 'path'];
    const lines = [head.join(',')].concat(this.benchRows.map((r) => [ALGORITHMS[r.algo].short, G.node(r.start).name, G.node(r.goal).name, r.conditions || 'none',
      r.expanded, r.generated, r.maxFrontier, r.cost.toFixed(2), r.hops, r.ms.toFixed(4), r.optimal, (r.path || []).join(' > ')].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'smiu-search-benchmark.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* --------------------------------------------------------- context menu */
  contextMenu(x, y, html) {
    const m = $('contextMenu');
    m.innerHTML = html;
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(x + 12, innerWidth - r.width - 10)}px`;
    m.style.top = `${Math.min(y + 12, innerHeight - r.height - 10)}px`;
    return m;
  }
  hideMenu() { $('contextMenu').hidden = true; }
}
