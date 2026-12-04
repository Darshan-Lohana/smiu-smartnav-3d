/**
 * searchAlgorithms.js
 * ---------------------------------------------------------------------------
 * Classical AI search (AIMA-style GRAPH-SEARCH) implemented as generator
 * functions (`function*`). Each generator yields a *step snapshot* after every
 * node expansion so the UI can animate the search frame-by-frame:
 *
 *   { type, current, children, replaced, frontier, explored, tree, metrics,
 *     actions, path, pathNodeIds, cost, message }
 *
 * and finally RETURNS a result object { success, path, cost, hops, metrics, tree }.
 * Pass { trace: false } to run headless (no snapshots) for benchmarking.
 *
 *   BFS     — FIFO queue,  goal test on generation (AIMA Fig. 3.11)
 *   DFS     — LIFO stack,  goal test on expansion (graph-search, Fig. 3.7)
 *   UCS     — min-PQ by g(n)            ┐
 *   Greedy  — min-PQ by h(n)            ├ shared best-first graph-search core
 *   A*      — min-PQ by f(n)=g(n)+h(n)  ┘ (goal test on expansion, frontier replacement)
 *
 * No three.js dependency — the module is unit-testable in any JS runtime.
 */

/* ------------------------------------------------------------------------- */
/* Problem formulation                                                        */
/* ------------------------------------------------------------------------- */
export class SearchProblem {
  /**
   * @param {import('./campusData.js').CampusGraph} graph  weighted state space
   * @param {string} start  initial state S0
   * @param {string} goal   goal state SG
   */
  constructor(graph, start, goal) {
    this.graph = graph;
    this.start = start;
    this.goal = goal;
  }
  /** A(s): applicable actions — MoveTo / TakeStairs / TakeElevator / BoardElevator. */
  actions(s) { return this.graph.neighbors(s); }
  /** T(s, a) -> s' (deterministic). */
  result(s, a) { return a.to; }
  /** c(s, a, s'). */
  stepCost(s, a) { return a.cost; }
  /** h(n): straight-line 3D Euclidean distance to the goal (admissible & consistent). */
  h(s) { return this.graph.dist(s, this.goal); }
  isGoal(s) { return s === this.goal; }
}

/* ------------------------------------------------------------------------- */
/* Binary-heap min-priority queue with FIFO tie-breaking                      */
/* ------------------------------------------------------------------------- */
export class PriorityQueue {
  constructor() { this.heap = []; this.seq = 0; }
  get size() { return this.heap.length; }
  static less(a, b) { return a.p < b.p - 1e-12 || (Math.abs(a.p - b.p) <= 1e-12 && a.s < b.s); }
  push(item, priority) {
    const h = this.heap;
    h.push({ item, p: priority, s: this.seq++ });
    let i = h.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!PriorityQueue.less(h[i], h[parent])) break;
      [h[i], h[parent]] = [h[parent], h[i]];
      i = parent;
    }
  }
  pop() {
    const h = this.heap;
    if (!h.length) return undefined;
    const top = h[0];
    const last = h.pop();
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && PriorityQueue.less(h[l], h[m])) m = l;
        if (r < h.length && PriorityQueue.less(h[r], h[m])) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m], h[i]];
        i = m;
      }
    }
    return top.item;
  }
  /** Entries in pop order (copy) — used only for visualisation. */
  ordered() { return [...this.heap].sort((a, b) => (PriorityQueue.less(a, b) ? -1 : 1)); }
}

/* ------------------------------------------------------------------------- */
/* Shared bookkeeping: search tree, metrics, snapshots                        */
/* ------------------------------------------------------------------------- */
class SearchTrace {
  constructor(problem, algorithm, trace) {
    this.problem = problem;
    this.algorithm = algorithm;
    this.trace = trace;
    this.tree = new Map();          // search-node id -> node
    this.explored = new Set();      // closed set (states)
    this.nextId = 0;
    this.metrics = { expanded: 0, generated: 0, maxFrontier: 0, frontierSize: 0, exploredSize: 0 };
  }

  makeNode(state, parent, action) {
    const g = parent ? parent.g + action.cost : 0;
    const h = this.problem.h(state);
    const node = {
      id: this.nextId++, state,
      parent: parent ? parent.id : null,
      action: action ? action.name : null,
      edgeId: action ? action.edge.id : null,
      stepCost: action ? action.cost : 0,
      g, h, f: g + h, priority: 0,
      depth: parent ? parent.depth + 1 : 0,
      status: 'frontier', onPath: false, expandOrder: null,
    };
    this.tree.set(node.id, node);
    this.metrics.generated++;
    return node;
  }

  expand(node) {
    node.status = 'expanded';
    node.expandOrder = ++this.metrics.expanded;
    this.explored.add(node.state);
    this.metrics.exploredSize = this.explored.size;
  }

  observeFrontier(size) {
    this.metrics.frontierSize = size;
    if (size > this.metrics.maxFrontier) this.metrics.maxFrontier = size;
  }

  pathTo(node) {
    const states = [], nodeIds = [];
    for (let n = node; n; n = n.parent === null ? null : this.tree.get(n.parent)) {
      states.push(n.state);
      nodeIds.push(n.id);
    }
    return { states: states.reverse(), nodeIds: nodeIds.reverse() };
  }

  snapshot(type, extra = {}) {
    return {
      type, algorithm: this.algorithm,
      step: this.metrics.expanded,
      current: null, children: [], replaced: [], frontier: [], actions: [],
      explored: [...this.explored],
      tree: this.tree,
      metrics: { ...this.metrics },
      path: null, pathNodeIds: null, cost: null, message: '',
      ...extra,
    };
  }

  result(success, goalNode) {
    const res = {
      success, algorithm: this.algorithm, start: this.problem.start, goal: this.problem.goal,
      path: null, pathNodeIds: null, cost: Infinity, hops: 0,
      metrics: { ...this.metrics }, tree: this.tree,
    };
    if (success) {
      const { states, nodeIds } = this.pathTo(goalNode);
      for (const id of nodeIds) this.tree.get(id).onPath = true;
      goalNode.status = 'goal';
      Object.assign(res, { path: states, pathNodeIds: nodeIds, cost: goalNode.g, hops: states.length - 1 });
    }
    return res;
  }

  *succeed(goalNode, extra = {}) {
    const res = this.result(true, goalNode);
    if (this.trace) {
      const name = this.problem.graph.node(goalNode.state).name;
      yield this.snapshot('goal', {
        ...extra, goalNode, path: res.path, pathNodeIds: res.pathNodeIds, cost: res.cost,
        message: `Goal reached: ${name} — path cost ${res.cost.toFixed(1)} m in ${res.hops} moves.`,
      });
    }
    return res;
  }

  *fail(extra = {}) {
    const res = this.result(false);
    if (this.trace) {
      yield this.snapshot('fail', { ...extra, message: 'Frontier exhausted — no path exists under current conditions.' });
    }
    return res;
  }
}

const nameOf = (problem, s) => problem.graph.node(s).short;
const fmt = (v) => (Number.isFinite(v) ? v.toFixed(1) : '∞');

/* ------------------------------------------------------------------------- */
/* 1. Breadth-First Search — FIFO queue, layer by layer                       */
/* ------------------------------------------------------------------------- */
export function* breadthFirstSearch(problem, { trace = true } = {}) {
  const T = new SearchTrace(problem, 'bfs', trace);
  const root = T.makeNode(problem.start, null, null);
  if (problem.isGoal(root.state)) return yield* T.succeed(root);

  const queue = [root];                 // FIFO queue (head pointer = O(1) dequeue)
  let head = 0;
  const inFrontier = new Set([root.state]);
  T.observeFrontier(1);
  const view = () => queue.slice(head).map((n) => ({ id: n.id, state: n.state, priority: n.depth }));
  if (trace) yield T.snapshot('init', { frontier: view(), message: `Frontier ← [${nameOf(problem, root.state)}]` });

  while (head < queue.length) {
    const node = queue[head++];
    inFrontier.delete(node.state);
    T.expand(node);
    const children = [], actions = [];
    for (const a of problem.actions(node.state)) {
      const s2 = problem.result(node.state, a);
      if (T.explored.has(s2)) { actions.push({ ...a, why: 'explored' }); continue; }
      if (inFrontier.has(s2)) { actions.push({ ...a, why: 'in frontier' }); continue; }
      const child = T.makeNode(s2, node, a);
      children.push(child);
      actions.push({ ...a, why: 'generated' });
      if (problem.isGoal(s2)) {           // early goal test (on generation)
        T.observeFrontier(queue.length - head + 1);
        return yield* T.succeed(child, { current: node, children, actions, frontier: view() });
      }
      queue.push(child);
      inFrontier.add(s2);
    }
    T.observeFrontier(queue.length - head);
    if (trace) {
      yield T.snapshot('expand', {
        current: node, children, actions, frontier: view(),
        message: `Dequeue ${nameOf(problem, node.state)} (depth ${node.depth}) → enqueue ${children.length} successor(s)`,
      });
    }
  }
  return yield* T.fail();
}

/* ------------------------------------------------------------------------- */
/* 2. Depth-First Search — LIFO stack, deepest node first                     */
/* ------------------------------------------------------------------------- */
export function* depthFirstSearch(problem, { trace = true } = {}) {
  const T = new SearchTrace(problem, 'dfs', trace);
  const root = T.makeNode(problem.start, null, null);
  const stack = [root];
  const inFrontier = new Set([root.state]);
  T.observeFrontier(1);
  const view = () => [...stack].reverse().map((n) => ({ id: n.id, state: n.state, priority: n.depth }));
  if (trace) yield T.snapshot('init', { frontier: view(), message: `Stack ← [${nameOf(problem, root.state)}]` });

  while (stack.length) {
    const node = stack.pop();
    inFrontier.delete(node.state);
    if (problem.isGoal(node.state)) return yield* T.succeed(node, { current: node, frontier: view() });
    T.expand(node);
    const children = [], actions = [];
    const acts = problem.actions(node.state);
    // Push in reverse so the first listed successor is explored first.
    for (let i = acts.length - 1; i >= 0; i--) {
      const a = acts[i];
      const s2 = problem.result(node.state, a);
      if (T.explored.has(s2)) { actions.unshift({ ...a, why: 'explored' }); continue; }
      if (inFrontier.has(s2)) { actions.unshift({ ...a, why: 'in frontier' }); continue; }
      const child = T.makeNode(s2, node, a);
      stack.push(child);
      inFrontier.add(s2);
      children.unshift(child);
      actions.unshift({ ...a, why: 'generated' });
    }
    T.observeFrontier(stack.length);
    if (trace) {
      yield T.snapshot('expand', {
        current: node, children, actions, frontier: view(),
        message: `Pop ${nameOf(problem, node.state)} (depth ${node.depth}) → push ${children.length} successor(s)`,
      });
    }
  }
  return yield* T.fail();
}

/* ------------------------------------------------------------------------- */
/* Best-first graph search core (UCS / Greedy / A*)                           */
/* ------------------------------------------------------------------------- */
function* bestFirstGraphSearch(problem, key, f, label, trace) {
  const T = new SearchTrace(problem, key, trace);
  const root = T.makeNode(problem.start, null, null);
  root.priority = f(root);
  const pq = new PriorityQueue();
  pq.push(root, root.priority);
  const live = new Map([[root.state, root]]);   // state -> live frontier node
  T.observeFrontier(1);
  const view = () => pq.ordered()
    .filter((e) => e.item.status === 'frontier')
    .map((e) => ({ id: e.item.id, state: e.item.state, priority: e.p }));
  if (trace) yield T.snapshot('init', { frontier: view(), message: `PQ ← [${nameOf(problem, root.state)} : ${label}=${fmt(root.priority)}]` });

  while (pq.size) {
    const node = pq.pop();
    if (node.status === 'replaced') continue;     // lazy deletion of superseded entries
    live.delete(node.state);
    if (problem.isGoal(node.state)) return yield* T.succeed(node, { current: node, frontier: view() });
    T.expand(node);
    const children = [], replaced = [], actions = [];
    for (const a of problem.actions(node.state)) {
      const s2 = problem.result(node.state, a);
      if (T.explored.has(s2)) { actions.push({ ...a, why: 'explored' }); continue; }
      const g2 = node.g + problem.stepCost(node.state, a, s2);
      const prio = f({ g: g2, h: problem.h(s2) });
      const old = live.get(s2);
      if (old) {
        if (prio >= old.priority - 1e-9) { actions.push({ ...a, why: 'in frontier (no better)' }); continue; }
        old.status = 'replaced';                  // better path found: replace frontier entry
        replaced.push(old.id);
      }
      const child = T.makeNode(s2, node, a);
      child.priority = prio;
      pq.push(child, prio);
      live.set(s2, child);
      children.push(child);
      actions.push({ ...a, why: old ? 'replaced (better)' : 'generated' });
    }
    T.observeFrontier(live.size);
    if (trace) {
      yield T.snapshot('expand', {
        current: node, children, replaced, actions, frontier: view(),
        message: `Pop ${nameOf(problem, node.state)} (${label}=${fmt(node.priority)}) → ${children.length} new, ${replaced.length} improved`,
      });
    }
  }
  return yield* T.fail();
}

/* 3. Uniform Cost Search — min-PQ ordered by g(n) */
export function* uniformCostSearch(problem, { trace = true } = {}) {
  return yield* bestFirstGraphSearch(problem, 'ucs', (n) => n.g, 'g', trace);
}

/* 4. Greedy Best-First Search — min-PQ ordered by h(n) only */
export function* greedyBestFirstSearch(problem, { trace = true } = {}) {
  return yield* bestFirstGraphSearch(problem, 'greedy', (n) => n.h, 'h', trace);
}

/* 5. A* Search — min-PQ ordered by f(n) = g(n) + h(n) */
export function* aStarSearch(problem, { trace = true } = {}) {
  return yield* bestFirstGraphSearch(problem, 'astar', (n) => n.g + n.h, 'f', trace);
}

/* ------------------------------------------------------------------------- */
/* Metadata used by the HUD / benchmark                                       */
/* ------------------------------------------------------------------------- */
export const ALGORITHMS = {
  bfs: {
    key: 'bfs', name: 'Breadth-First Search', short: 'BFS', fn: breadthFirstSearch,
    frontier: 'FIFO Queue', evaluation: 'none — shallowest node first', goalTest: 'on generation (early)',
    complete: 'Yes (finite graph)', optimal: 'Only for uniform step costs (fewest hops)', time: 'O(b^d)', space: 'O(b^d)',
    color: '#38bdf8',
  },
  dfs: {
    key: 'dfs', name: 'Depth-First Search', short: 'DFS', fn: depthFirstSearch,
    frontier: 'LIFO Stack', evaluation: 'none — deepest node first', goalTest: 'on expansion',
    complete: 'Yes in finite graphs (graph search)', optimal: 'No', time: 'O(b^m)', space: 'O(b·m)',
    color: '#a78bfa',
  },
  ucs: {
    key: 'ucs', name: 'Uniform Cost Search', short: 'UCS', fn: uniformCostSearch,
    frontier: 'Min-Priority Queue', evaluation: 'f(n) = g(n)', goalTest: 'on expansion',
    complete: 'Yes (costs ≥ ε > 0)', optimal: 'Yes', time: 'O(b^(1+⌊C*/ε⌋))', space: 'O(b^(1+⌊C*/ε⌋))',
    color: '#fb923c',
  },
  greedy: {
    key: 'greedy', name: 'Greedy Best-First Search', short: 'Greedy', fn: greedyBestFirstSearch,
    frontier: 'Min-Priority Queue', evaluation: 'f(n) = h(n)', goalTest: 'on expansion',
    complete: 'Yes in finite graphs (graph search)', optimal: 'No', time: 'O(b^m)', space: 'O(b^m)',
    color: '#f472b6',
  },
  astar: {
    key: 'astar', name: 'A* Search', short: 'A*', fn: aStarSearch,
    frontier: 'Min-Priority Queue', evaluation: 'f(n) = g(n) + h(n)', goalTest: 'on expansion',
    complete: 'Yes', optimal: 'Yes (h admissible & consistent)', time: 'O(b^d) — sharply reduced by h', space: 'O(b^d)',
    color: '#34d399',
  },
};
export const ALGORITHM_ORDER = ['bfs', 'dfs', 'ucs', 'greedy', 'astar'];

/** Run an algorithm to completion without tracing; returns its result object. */
export function runSearch(key, problem) {
  const it = ALGORITHMS[key].fn(problem, { trace: false });
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/** Average wall-clock time of a headless run (repeats until `minMs` elapsed). */
export function benchmarkSearch(key, problem, minMs = 25, maxIter = 5000) {
  runSearch(key, problem); // warm-up (JIT)
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let iter = 0, result;
  const t0 = now();
  do { result = runSearch(key, problem); iter++; } while (now() - t0 < minMs && iter < maxIter);
  return { result, avgMs: (now() - t0) / iter, iterations: iter };
}
