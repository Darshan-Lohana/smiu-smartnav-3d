/**
 * assistant.js — the "Smart Uni Assistant" language layer (rule-based NLU, offline).
 *  • parse(text)        -> intent { type, start, goal, algorithms, avoidStairs, command ... }
 *  • buildDirections()  -> turn-by-turn campus directions from a node path
 *  • speak() / listen() -> Web Speech API text-to-speech & speech recognition
 */
import { BUILDINGS, EVENTS, floorName } from './campusData.js';

const norm = (s) => ` ${s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()} `;

const ALGO_PATTERNS = [
  ['astar', /\ba\s*\*|\ba[\s-]?star\b|\bastar\b/i],
  ['bfs', /\bbfs\b|breadth/i],
  ['dfs', /\bdfs\b|depth[\s-]?first/i],
  ['ucs', /\bucs\b|uniform[\s-]?cost|dijkstra/i],
  ['greedy', /greedy|best[\s-]?first|\bgbfs\b/i],
];

export class SmartAssistant {
  constructor(graph) {
    this.graph = graph;
    // alias table, longest first so "lecture hall" wins over "hall"
    this.aliases = [];
    for (const n of graph.nodeList) {
      const names = new Set([n.name, n.short, ...n.aliases]);
      for (const a of names) { const k = norm(a).trim(); if (k) this.aliases.push({ k, id: n.id }); }
    }
    for (const b of Object.values(BUILDINGS)) {
      for (const a of [b.name, ...b.aliases]) this.aliases.push({ k: norm(a).trim(), id: b.entryNode });
    }
    this.aliases.sort((a, b) => b.k.length - a.k.length);
    this.voice = null;
  }

  /** Find node mentions with their position in the text. */
  mentions(text) {
    const t = norm(text);
    const taken = [];
    const found = [];
    for (const { k, id } of this.aliases) {
      let from = 0;
      for (;;) {
        const i = t.indexOf(` ${k} `, from);
        if (i < 0) break;
        const s = i + 1, e = s + k.length;
        from = e;
        if (taken.some(([a, b]) => s < b && e > a)) continue;
        taken.push([s, e]);
        found.push({ id, s, e });
      }
    }
    return { t, found: found.sort((a, b) => a.s - b.s) };
  }

  parse(text) {
    const raw = text.trim();
    const low = raw.toLowerCase();
    const intent = { raw, type: 'unknown', algorithms: [], avoidStairs: /avoid(ing)? (the )?stairs|no stairs|without stairs|wheelchair|step[\s-]?free|accessib|elevator only|lift only/.test(low) };
    for (const [k, re] of ALGO_PATTERNS) if (re.test(raw)) intent.algorithms.push(k);
    if (/^(help|\?|what can you do|commands)/.test(low)) return { ...intent, type: 'help' };
    // environment / event commands
    const on = !/\b(off|stop|end|disable|clear|no more|remove)\b/.test(low);
    if (/\b(night|dark)\b/.test(low) && !/\bto\b|route|where/.test(low)) return { ...intent, type: 'time', mode: 'night' };
    if (/golden|sunset|evening/.test(low)) return { ...intent, type: 'time', mode: 'golden' };
    if (/\b(day|daylight|morning|noon)\b/.test(low) && /mode|time|switch|make|set|turn/.test(low)) return { ...intent, type: 'time', mode: 'day' };
    if (/\brain(y|ing)?\b|weather/.test(low) && !/route|to the|take me/.test(low)) return { ...intent, type: 'event', event: 'rain', on };
    if (/convocation|graduation/.test(low) && !/route|take me|go to/.test(low)) return { ...intent, type: 'event', event: 'convocation', on };
    if (/lunch|rush/.test(low) && /rush|crowd|event|simulate/.test(low)) return { ...intent, type: 'event', event: 'lunchRush', on };
    if (/(elevator|lift).*(out|broken|closed|down|maintenance)|outage/.test(low)) return { ...intent, type: 'event', event: 'elevatorOutage', on };
    if (/^(reset|clear|start over)/.test(low)) return { ...intent, type: 'reset' };
    if (/^stop\b|^halt|^pause/.test(low)) return { ...intent, type: 'stop' };
    if (/run all|benchmark|compare all|all (five|5|algorithms)/.test(low)) return { ...intent, type: 'benchmark', ...this._places(raw) };
    if (/where am i|my location|current location/.test(low)) return { ...intent, type: 'whereami' };

    const places = this._places(raw);
    Object.assign(intent, places);
    if (!intent.goal) {
      if (intent.algorithms.length) return { ...intent, type: 'algorithm' };
      return intent;
    }
    if (/compare|\bvs\b|versus/.test(low) || intent.algorithms.length > 1) {
      intent.type = 'compare';
      if (intent.algorithms.length < 2) intent.algorithms = ['astar', 'bfs'];
      return intent;
    }
    if (!intent.algorithms.length && /fastest|shortest|quickest|optimal|best route/.test(low)) intent.algorithms = ['astar'];
    intent.type = /^(where is|where's|what is|tell me about|info|show me)/.test(low) ? 'where' : 'navigate';
    return intent;
  }

  _places(raw) {
    const { t, found } = this.mentions(raw);
    const kw = (re, s) => { const before = t.slice(0, s); const m = [...before.matchAll(re)]; return m.length ? m[m.length - 1].index : -1; };
    let start = null, goal = null;
    for (const f of found) {
      const fromAt = kw(/ from /g, f.s), toAt = kw(/ (to|towards|till|until|reach|for) /g, f.s);
      if (fromAt > toAt && !start) start = f.id;
      else if (!goal) goal = f.id;
      else if (!start) start = f.id;
    }
    const between = / between /.test(t);
    if (between && found.length >= 2) { start = found[0].id; goal = found[1].id; }
    else if (!/ from /.test(t) && found.length >= 2) { start = found[0].id; goal = found[found.length - 1].id; }
    if (start && start === goal) start = null;
    return { start, goal };
  }

  helpText() {
    return [
      '<b>Try asking:</b>',
      '• “Take me to my AI Lab in IT-201”',
      '• “Where is Sir Shahnawaz Bhutto Auditorium?”',
      '• “Find fastest route from Talpur House to IT-201 avoiding stairs”',
      '• “Compare A* vs BFS to Library”  ·  “Run all algorithms to the Cafeteria”',
      '• “Use DFS to go to Jinnah Museum”',
      '• “Night mode”, “Golden hour”, “Start rain”, “Convocation crowd on”, “Elevator out of service”',
      '• “Where am I?”, “Stop”, “Reset”',
    ].join('<br>');
  }

  describe(id) {
    const n = this.graph.node(id);
    const b = n.building ? BUILDINGS[n.building] : null;
    const where = b ? `${b.name}${b.floors > 1 ? `, ${floorName(n.floor)}` : ''}` : 'campus grounds';
    return { title: n.name, where, info: n.info || (b ? b.info : ''), building: b };
  }

  /* ------------------------------------------------------------ directions */
  buildDirections(path) {
    const G = this.graph;
    if (!path || path.length < 2) return { steps: [], distance: 0, minutes: 0 };
    const compass = (dx, dz) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360 / 45) % 8];
    const heading = (a, b) => Math.atan2(b.x - a.x, -(b.z - a.z));
    const steps = [];
    let dist = 0, seconds = 0;
    let i = 1;
    let prevHeading = null;
    const nameOf = (id) => `<b>${G.node(id).name}</b>`;
    while (i < path.length) {
      const a = G.node(path[i - 1]), b = G.node(path[i]);
      const e = G.findEdge(a.id, b.id);
      const len = e.length;
      // vertical runs: merge consecutive stairs / elevator moves
      if (e.type === 'stairs' || e.type === 'elevator' || (e.type === 'elevator_door' && b.kind === 'elevator')) {
        const lift = e.type !== 'stairs';
        let j = i, startFloor = a.floor;
        let v = 0;
        if (e.type === 'elevator_door') { seconds += 25; dist += len; j++; }
        while (j < path.length) {
          const ej = G.findEdge(path[j - 1], path[j]);
          if (ej.type !== (lift ? 'elevator' : 'stairs')) break;
          v += Math.abs(G.node(path[j]).y - G.node(path[j - 1]).y);
          dist += ej.length;
          j++;
        }
        const endNode = G.node(path[j - 1]);
        const up = endNode.y >= a.y;
        seconds += lift ? v / 1.5 : v * 4;
        steps.push({ icon: lift ? '⚠️' : '⬆️', text: lift
          ? `Board the elevator and ride ${up ? 'up' : 'down'} from ${floorName(startFloor)} to the <b>${floorName(endNode.floor)}</b>.`
          : `Take the stairs ${up ? 'up' : 'down'} from ${floorName(startFloor)} to the <b>${floorName(endNode.floor)}</b>.` });
        i = j;
        prevHeading = null;
        continue;
      }
      // horizontal run: merge nearly straight consecutive edges of same in/outdoor class
      const h0 = heading(a, b);
      let j = i + 1, runLen = len;
      const outdoor = !a.building || !b.building;
      while (j < path.length) {
        const p = G.node(path[j - 1]), q = G.node(path[j]);
        const ej = G.findEdge(p.id, q.id);
        if (['stairs', 'elevator', 'elevator_door'].includes(ej.type)) break;
        let d = heading(p, q) - h0; d = Math.atan2(Math.sin(d), Math.cos(d));
        if (Math.abs(d) > 0.35 || (q.building !== b.building)) break;
        runLen += ej.length; j++;
      }
      const end = G.node(path[j - 1]);
      dist += runLen;
      seconds += runLen / 1.35;
      const m = `${Math.round(runLen)} m`;
      const surface = e.type === 'lawn' ? ' across the lawn path' : outdoor ? '' : ' along the corridor';
      let text;
      const entering = !a.building && end.building, leaving = a.building && !end.building;
      if (prevHeading === null) {
        text = steps.length ? `Head ${compass(b.x - a.x, b.z - a.z)}${surface} for ${m} to ${nameOf(end.id)}.`
          : `Start at ${nameOf(a.id)} and head <b>${compass(b.x - a.x, b.z - a.z)}</b>${surface} for ${m} to ${nameOf(end.id)}.`;
      } else {
        let d = h0 - prevHeading; d = Math.atan2(Math.sin(d), Math.cos(d));
        const deg = (d * 180) / Math.PI;
        const turn = Math.abs(deg) < 25 ? 'continue straight' : Math.abs(deg) > 140 ? 'make a U-turn' : `turn ${Math.abs(deg) < 55 ? 'slightly ' : Math.abs(deg) > 115 ? 'sharply ' : ''}${deg > 0 ? 'right' : 'left'}`;
        text = `At ${nameOf(a.id)}, ${turn}${surface} and walk ${m} to ${nameOf(end.id)}.`;
      }
      if (entering) text += ` Enter the <b>${BUILDINGS[end.building].name}</b>.`;
      if (leaving) text += ` You are now outside ${BUILDINGS[a.building].name}.`;
      steps.push({ icon: entering ? '🚪' : e.type === 'lawn' ? '🌿' : outdoor ? '🚶' : '🏛️', text });
      prevHeading = heading(G.node(path[j - 2]), end);
      i = j;
    }
    const goal = this.describe(path[path.length - 1]);
    steps.push({ icon: '🎯', text: `Arrive at <b>${goal.title}</b> (${goal.where}). ${goal.info}` });
    return { steps, distance: dist, minutes: Math.max(1, Math.round(seconds / 60)) };
  }

  /* ------------------------------------------------------------ speech */
  speak(text) {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text.replace(/<[^>]+>/g, ''));
    const voices = speechSynthesis.getVoices();
    this.voice = this.voice || voices.find((v) => /en[-_](GB|IN|US)/i.test(v.lang)) || voices[0];
    if (this.voice) u.voice = this.voice;
    u.rate = 1.03;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  static get canListen() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }

  listen(onResult, onEnd) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => onResult(e.results[0][0].transcript);
    rec.onend = onEnd;
    rec.onerror = onEnd;
    rec.start();
    return rec;
  }
}

export const EVENT_LIST = Object.values(EVENTS);
