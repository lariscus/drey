// The rings of a runtime graph and their baseline (D-198). Pure: graphs and lists in, lists out.
//
// A ring is a strongly connected component of more than one file, or a file that loads itself.
// The baseline holds the rings that stood when the checker was fixed, each as its sorted files;
// it may only shrink, as `eslint.size-baseline.mjs` holds file sizes. A ring passes when all its
// files lie in one baseline ring; a new ring, or one that took in a file, fails.

/** The rings of a graph (Map key -> keys), each sorted, the list sorted by its first file. */
export function rings(graph) {
  const tarjan = new Tarjan(graph);
  for (const start of graph.keys()) if (!tarjan.index.has(start)) tarjan.from(start);
  return tarjan.found
    .filter((c) => c.length > 1 || (graph.get(c[0]) ?? []).includes(c[0]))
    .map((c) => c.sort())
    .sort((a, b) => a[0].localeCompare(b[0]));
}

/** Tarjan's strongly connected components, iterative: a deep import chain cannot overflow the stack. */
class Tarjan {
  constructor(graph) {
    this.graph = graph;
    this.index = new Map();
    this.low = new Map();
    this.onStack = new Set();
    this.stack = [];
    this.found = [];
    this.next = 0;
  }

  from(start) {
    const work = [[start, 0]];
    this.enter(start);
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const [node, i] = frame;
      const targets = this.graph.get(node) ?? [];
      if (i < targets.length) {
        frame[1] = i + 1;
        this.step(node, targets[i], work);
      } else {
        work.pop();
        this.leave(node, work.length > 0 ? work[work.length - 1][0] : null);
      }
    }
  }

  enter(node) {
    this.index.set(node, this.next);
    this.low.set(node, this.next++);
    this.stack.push(node);
    this.onStack.add(node);
  }

  step(node, target, work) {
    if (!this.graph.has(target)) return;
    if (!this.index.has(target)) {
      this.enter(target);
      work.push([target, 0]);
    } else if (this.onStack.has(target)) {
      this.low.set(node, Math.min(this.low.get(node), this.index.get(target)));
    }
  }

  leave(node, parent) {
    if (parent !== null) this.low.set(parent, Math.min(this.low.get(parent), this.low.get(node)));
    if (this.low.get(node) !== this.index.get(node)) return;
    const component = [];
    let member;
    do {
      member = this.stack.pop();
      this.onStack.delete(member);
      component.push(member);
    } while (member !== node);
    this.found.push(component);
  }
}

/** One shortest chain inside a ring, from its first file back to it: `a -> b -> a`. */
export function chainOf(graph, ring) {
  const inside = new Set(ring);
  const start = ring[0];
  const from = new Map();
  const queue = [start];
  while (queue.length > 0) {
    const node = queue.shift();
    for (const target of graph.get(node) ?? []) {
      if (!inside.has(target)) continue;
      if (target === start) return [...pathTo(from, node, start), start];
      if (!from.has(target)) {
        from.set(target, node);
        queue.push(target);
      }
    }
  }
  return [start];
}

function pathTo(from, node, start) {
  const chain = [node];
  while (chain[0] !== start) chain.unshift(from.get(chain[0]));
  return chain;
}

/**
 * The rings against the baseline: `grown` are the rings no baseline ring holds whole (they fail),
 * `stale` the baseline rings that lost files or are gone (the baseline is behind; `--update`).
 */
export function compareWithBaseline(current, baseline) {
  const grown = current.filter((ring) => !baseline.some((held) => ring.every((f) => held.includes(f))));
  const inRings = new Set(current.flat());
  const stale = baseline.filter((held) => held.some((f) => !inRings.has(f)));
  return { grown, stale };
}
