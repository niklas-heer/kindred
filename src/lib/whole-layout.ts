// The whole family on one canvas: every person, whatever branch they are in, independent of who is selected.
//
// People who are married to each other, directly or through someone else, form one household and are drawn side by
// side, once. Its children hang below it, each from the marriage or the one parent they were born to. That makes a
// branch; a person who married into another branch is repeated under their own parents, so both links show. Branches
// that share someone are lined up by generation. Relatives without a known link to the rest, and people linked to
// nobody, stand to the right, in the generation their birth years suggest, with no line between.
import { children, parents, sortedUnions, yearOf, type Family } from './graph.ts';
import { CARD_H, CARD_W, GAP_X, PAIR_W, REMARRIED_STEP, ROW_H, finish, marriageEdge, type LEdge, type LNode, type Layout } from './layout-parts.ts';
import type { GUnion } from './types.ts';

/** Between one branch and the next: wider than between siblings, so branches read as groups. */
const BRANCH_GAP = 3 * GAP_X;
/** Between families with no known link. */
const FAMILY_GAP = 6 * GAP_X;
/** Years from one generation to the next, to place a family that has no link to the others. */
const GENERATION = 28;

interface Card { id: string; x: number; again: boolean }
interface Marriage { union: GUnion; left: number; right: number; lift: number }
interface Household {
  cards: Card[];
  marriages: Marriage[];
  people: string[];
  /** Where each person's own card stands. */
  at: Map<string, number>;
  /** Each person's marriages. */
  of: Map<string, Marriage[]>;
}

/** A connector's start: the middle of a marriage line, or one parent's card. `kids` are indexes into the branch's children. */
interface Fork { x: number; from: string[]; married: boolean; kids: number[]; lane: number }

/** A recorded parent some children's own connector does not start from, such as a step-parent. `offset` is where it meets each card. */
interface Extra { parent: string; x: number; kids: { kid: number; offset: number }[] }

/** A household with everyone below it. Reaches are relative to `x` = 0, one [left, right] for each generation down. */
interface Branch {
  id: string;
  home: Household;
  kids: Branch[];
  /** Where each child branch stands. */
  at: number[];
  forks: Fork[];
  extras: Extra[];
  reach: [number, number][];
}

/** Sorts by birth, the unknown last. */
const byBirth = (f: Family) => (a: string, b: string) => {
  const [x, y] = [yearOf(f.byId.get(a)?.born), yearOf(f.byId.get(b)?.born)];
  return (Number.isNaN(x) ? Infinity : x) - (Number.isNaN(y) ? Infinity : y) || 0;
};

const mapped = <K, V>(m: Map<K, V[]>, k: K): V[] => m.get(k) ?? m.set(k, []).get(k)!;

/**
 * Everyone married to `id`, and to them in turn, as a row of cards. A marriage takes the free end next to one of the
 * two when there is one; else that person is repeated, so every marriage line runs between two neighbours.
 */
function household(f: Family, id: string): Household {
  let cards: Card[] = [{ id, x: 0, again: false }];
  const marriages: Marriage[] = [];
  const people = [id];
  const known = new Set(people);
  const seen = new Set<string>();
  /** The marriages between the same two people, by their ids. */
  const couples = new Map<string, Marriage[]>();
  for (let i = 0; i < people.length; i++) {
    const host = people[i];
    for (const u of sortedUnions(f, host)) {
      const partner = u.a === host ? u.b : u.a;
      if (seen.has(u.id) || partner === host || !f.byId.has(partner)) continue;
      seen.add(u.id);
      const again = known.has(partner);
      if (!again) { known.add(partner); people.push(partner); }
      const first = cards[0], last = cards[cards.length - 1];
      const couple = mapped(couples, host < partner ? `${host}\n${partner}` : `${partner}\n${host}`);
      let left: number;
      if (couple.length) {
        // The same two married again: one more line between the same cards.
        left = couple[0].left;
      } else if (last.id === host) {
        left = last.x;
        cards.push({ id: partner, x: left + PAIR_W, again });
      } else if (first.id === host) {
        left = first.x - PAIR_W;
        cards = [{ id: partner, x: left, again }, ...cards];
      } else {
        left = last.x + CARD_W + 2 * GAP_X;
        cards.push({ id: host, x: left, again: true }, { id: partner, x: left + PAIR_W, again });
      }
      const m: Marriage = { union: u, left, right: left + PAIR_W, lift: 0 };
      couple.push(m);
      marriages.push(m);
    }
  }
  // Lines of the same couple stand above and below the first, all of them on the cards. Up to four keep their labels
  // clear of each other; more share the height of the cards.
  for (const couple of couples.values()) {
    const plate = REMARRIED_STEP - 7;
    couple.forEach((m, k) => (m.lift = couple.length <= 4 ? [0, 1, -1, -2][k] * REMARRIED_STEP
      : CARD_H * 0.42 - plate / 2 - (k * (CARD_H - plate)) / (couple.length - 1)));
  }
  const middle = (cards[0].x + cards[cards.length - 1].x) / 2;
  const at = new Map<string, number>();
  const of = new Map<string, Marriage[]>();
  for (const c of cards) { c.x -= middle; if (!c.again) at.set(c.id, c.x); }
  for (const m of marriages) {
    m.left -= middle;
    m.right -= middle;
    mapped(of, m.union.a).push(m);
    mapped(of, m.union.b).push(m);
  }
  return { cards, marriages, people, at, of };
}

/** Where the person a branch is about stands in it. */
const headX = (b: Branch) => b.home.at.get(b.id)!;

/** A person drawn elsewhere: one card, with nobody below it. */
const repeat = (id: string): Branch => ({
  id, home: { cards: [{ id, x: 0, again: true }], marriages: [], people: [id], at: new Map([[id, 0]]), of: new Map() }, kids: [], at: [], forks: [], extras: [], reach: [[-CARD_W / 2, CARD_W / 2]],
});

/** A household and where each of its children hangs from; the children themselves come after. */
function rooted(f: Family, id: string): { b: Branch; kids: string[] } {
  const home = household(f, id);
  const members = new Set(home.people);
  // How far a link is from a certain, biological one: a child hangs from the parents it is closest to.
  const isStep = (child: string, p: string) => f.linkKind.get(`${child}>${p}`) === 'step';
  const far = (child: string, p: string) => (isStep(child, p) ? 4 : f.linkKind.has(`${child}>${p}`) ? 2 : 0) + (f.disputed.has(`${child}>${p}`) ? 1 : 0);

  const forks = new Map<string, Fork>();
  const hung = new Map<Fork, { child: string; rest: string[] }[]>();
  for (const child of [...new Set(home.people.flatMap((p) => children(f, p)))].sort(byBirth(f))) {
    const own = parents(f, child).filter((p) => members.has(p)).sort((a, b) => far(child, a) - far(child, b));
    const distance = (m: Marriage) => far(child, m.union.a) + far(child, m.union.b);
    const couple = own.flatMap((p) => home.of.get(p) ?? [])
      .filter((m) => own.includes(m.union.a) && own.includes(m.union.b))
      .sort((a, b) => distance(a) - distance(b))[0];
    const pair = couple ? [couple.union.a, couple.union.b] : [];
    const farthest = Math.max(...pair.map((p) => far(child, p)));
    // Not from a step-parent's marriage when the child is one parent's, nor past a closer parent outside the marriage.
    const married = !!couple && (own.every((p) => isStep(child, p)) || !pair.some((p) => isStep(child, p)))
      && own.every((p) => pair.includes(p) || far(child, p) >= farthest);
    const from = married ? pair : [own[0]];
    const x = married ? (couple.left + couple.right) / 2 : home.at.get(own[0])!;
    const key = `${married}:${x}`;
    let fork = forks.get(key);
    if (!fork) forks.set(key, (fork = { x, from, married, kids: [], lane: 0 }));
    mapped(hung, fork).push({ child, rest: own.filter((p) => !from.includes(p)) });
  }

  const b: Branch = { id, home, kids: [], at: [], forks: [...forks.values()].sort((p, q) => p.x - q.x), extras: [], reach: [] };
  const kids: string[] = [];
  const extras = new Map<string, Extra>();
  for (const fork of b.forks) for (const { child, rest } of hung.get(fork)!) {
    fork.kids.push(kids.length);
    rest.forEach((p, i) => {
      let e = extras.get(p);
      if (!e) extras.set(p, (e = { parent: p, x: home.at.get(p)!, kids: [] }));
      // Beside the child's own line, and beside each other: right, left, further right.
      e.kids.push({ kid: kids.length, offset: (i % 2 ? -1 : 1) * 14 * (1 + (i >> 1)) });
    });
    kids.push(child);
  }
  b.extras = [...extras.values()];
  return { b, kids };
}

/** Stands the children of a branch side by side, each as close to the ones before it as their outlines allow. */
function pack(b: Branch) {
  const { kids, forks, home, at } = b;
  const below: [number, number][] = [];
  kids.forEach((k, i) => {
    let x = 0;
    if (i) {
      x = -Infinity;
      for (let d = 0; d < Math.min(below.length, k.reach.length); d++) x = Math.max(x, below[d][1] - k.reach[d][0] + GAP_X);
    }
    at.push(x);
    k.reach.forEach(([l, r], d) => (below[d] = below[d] ? [Math.min(below[d][0], x + l), Math.max(below[d][1], x + r)] : [x + l, x + r]));
    // Only the outline of the whole branch is needed from here on.
    k.reach = [];
  });
  if (kids.length) {
    // The children stand under the places they hang from: the middle of the one under the middle of the other.
    const xs = kids.map((k, i) => at[i] + headX(k));
    const shift = (forks[0].x + forks[forks.length - 1].x) / 2 - (xs[0] + xs[xs.length - 1]) / 2;
    at.forEach((x, i) => (at[i] = x + shift));
    below.forEach((r) => { r[0] += shift; r[1] += shift; });
    // The connectors' bars run over the children's row: keep the neighbours clear of them too.
    const starts = [...forks.map((k) => k.x), ...b.extras.map((e) => e.x)];
    below[0] = [Math.min(below[0][0], ...starts), Math.max(below[0][1], ...starts)];
  }
  lanes(forks, (k) => at[k] + headX(kids[k]));
  const edge = home.cards[home.cards.length - 1].x + CARD_W / 2;
  b.reach = [[-edge, edge], ...below];
}

/** Everyone below `id` who is not drawn yet, deepest first in the order they are met. Without recursion: a record can be any depth. */
function branch(f: Family, id: string, drawn: Set<string>): Branch {
  const start = (who: string) => {
    const r = rooted(f, who);
    for (const p of r.b.home.people) drawn.add(p);
    return r;
  };
  const root = start(id);
  const open = [root];
  while (open.length) {
    const { b, kids } = open[open.length - 1];
    const next = kids[b.kids.length];
    if (next === undefined) {
      pack(b);
      open.pop();
    } else if (drawn.has(next)) {
      b.kids.push(repeat(next));
    } else {
      const child = start(next);
      b.kids.push(child.b);
      open.push(child);
    }
  }
  return root.b;
}

/**
 * The height of each connector's bar, so that no connector runs through another. Connectors start and end in the same
 * order from left to right, so two can only meet where one reaches past the start of the other: that one runs lower.
 * One that reaches right is never reached past from the right itself, so each direction is settled in one pass.
 */
function lanes(forks: Fork[], x: (kid: number) => number) {
  const span = forks.map((k) => [x(k.kids[0]), x(k.kids[k.kids.length - 1])]);
  const right = forks.map(() => 0), left = forks.map(() => 0);
  for (let i = forks.length - 1; i >= 0; i--) for (let j = i + 1; j < forks.length && forks[j].x <= span[i][1]; j++) right[i] = Math.max(right[i], right[j] + 1);
  for (let i = 0; i < forks.length; i++) for (let j = i - 1; j >= 0 && forks[j].x >= span[i][0]; j--) left[i] = Math.max(left[i], left[j] + 1);
  forks.forEach((k, i) => (k.lane = Math.max(right[i], left[i])));
}

interface Block { nodes: LNode[]; edges: LEdge[]; reach: Map<number, [number, number]> }

/** A branch as cards and lines, with its first card row at `row` 0. */
function draw(f: Family, root: Branch): Block {
  const nodes: LNode[] = [];
  const edges: LEdge[] = [];
  const reach = new Map<number, [number, number]>();
  root.reach.forEach((r, d) => reach.set(d, [r[0], r[1]]));
  const unsure = (child: string, p: string) => f.disputed.has(`${child}>${p}`) || f.linkKind.has(`${child}>${p}`);
  const open: { b: Branch; x: number; row: number; above: string }[] = [{ b: root, x: 0, row: 0, above: '' }];
  while (open.length) {
    const { b, x, row, above } = open.pop()!;
    const y = row * ROW_H;
    // A household is drawn once, so its first person names it; someone drawn elsewhere is named by the household above.
    const key = b.home.cards[0].again && b.home.cards.length === 1 ? `${above}/${b.id}` : `whole:${b.id}`;
    b.home.cards.forEach((c, i) => nodes.push({
      key: c.again ? `${key}:again:${i}` : `whole:${c.id}`, id: c.id, x: x + c.x, y, row, role: c.again ? 'dup' : c.id === b.id ? 'main' : 'partner',
    }));
    for (const m of b.home.marriages) edges.push(marriageEdge(key, m.union, x + m.left, x + m.right, y, [m.union.a, m.union.b], m.lift));
    const kid = (i: number) => ({ id: b.kids[i].id, x: x + b.at[i] + headX(b.kids[i]) });
    // One height for each connector, the ones to further parents lowest.
    const top = b.forks.reduce((n, k) => Math.max(n, k.lane), 0);
    const deepest = top + b.extras.length;
    const lane = (n: number) => y + CARD_H + 60 + (deepest ? (n - deepest / 2) * Math.min(24, 72 / deepest) : 0);
    b.forks.forEach((fork, i) => {
      const from = x + fork.x, bar = lane(fork.lane);
      const all = fork.kids.map(kid);
      const sure = all.filter((k) => !fork.from.some((p) => unsure(k.id, p)));
      edges.push({
        key: `${key}:fork:${i}`,
        kind: 'line',
        d: `M${from},${y + (fork.married ? CARD_H * 0.42 : CARD_H)}V${bar}M${Math.min(from, all[0].x)},${bar}H${Math.max(from, all[all.length - 1].x)}` + sure.map((k) => `M${k.x},${bar}V${y + ROW_H}`).join(''),
        ids: [...fork.from, ...all.map((k) => k.id)],
      });
      for (const k of all) if (!sure.includes(k)) edges.push({ key: `${key}:fork:${i}:${k.id}`, kind: 'line', dashed: true, d: `M${k.x},${bar}V${y + ROW_H}`, ids: [...fork.from, k.id] });
    });
    // A line from a further parent's card leaves it where nothing else comes down.
    const used = [...b.kids.map((_, i) => kid(i).x), ...b.extras.flatMap((e) => e.kids.map((k) => kid(k.kid).x + k.offset)), ...b.forks.filter((k) => k.married).map((k) => x + k.x)];
    b.extras.forEach((e, i) => {
      const from = x + e.x + ([0, 1, -1, 2, -2, 3, -3].map((n) => n * 18).find((o) => used.every((u) => Math.abs(u - x - e.x - o) > 4)) ?? 0);
      for (const { kid: n, offset } of e.kids) {
        const k = kid(n);
        edges.push({
          key: `${key}:extra:${e.parent}:${k.id}`, kind: 'line', dashed: unsure(k.id, e.parent),
          d: `M${from},${y + CARD_H}V${lane(top + 1 + i)}H${k.x + offset}V${y + ROW_H}`, ids: [e.parent, k.id],
        });
      }
    });
    for (let i = b.kids.length - 1; i >= 0; i--) open.push({ b: b.kids[i], x: x + b.at[i], row: row + 1, above: key });
  }
  return { nodes, edges, reach };
}

/** A gap narrower than this holds no card with room on both sides. */
const NO_ROOM = CARD_W + 2 * GAP_X;

/** What stands where, generation by generation, so that something new can take the nearest free place. */
class Ground {
  /** For each row, what is taken from left to right, with gaps too narrow for anyone counted as taken. */
  taken = new Map<number, [number, number][]>();

  /** The place in a row of the first stretch that ends right of `x`. */
  private after(row: [number, number][], x: number): number {
    let lo = 0, hi = row.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (row[mid][1] > x) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  add(block: Block, x: number, row: number) {
    for (const [d, [l, r]] of block.reach) {
      const at = mapped(this.taken, row + d);
      const from = this.after(at, l + x - NO_ROOM);
      let to = from;
      const all: [number, number] = [l + x, r + x];
      for (; to < at.length && at[to][0] < r + x + NO_ROOM; to++) { all[0] = Math.min(all[0], at[to][0]); all[1] = Math.max(all[1], at[to][1]); }
      at.splice(from, to - from, all);
    }
  }

  /** The free place for `block` nearest to `want`; to its right only, when `right` is set. */
  free(block: Block, want: number, row: number, gap: number, right = false): number {
    const slide = (dir: 1 | -1) => {
      let x = want;
      for (let moved = true; moved;) {
        moved = false;
        for (const [d, [l, r]] of block.reach) {
          const at = this.taken.get(row + d);
          if (!at) continue;
          for (;;) {
            // Coming from the left the first stretch in the way, from the right the last.
            let i = this.after(at, l + x - gap + 0.01);
            if (dir < 0) while (i + 1 < at.length && at[i + 1][0] < r + x + gap - 0.01) i++;
            if (i >= at.length || at[i][0] >= r + x + gap - 0.01) break;
            x = dir > 0 ? at[i][1] + gap - l : at[i][0] - gap - r;
            moved = true;
          }
        }
      }
      return x;
    };
    const east = slide(1);
    if (right) return east;
    const west = slide(-1);
    return want - west < east - want ? west : east;
  }

  rows(): [number, number] {
    const rows = [...this.taken.keys()];
    return rows.length ? [Math.min(...rows), Math.max(...rows)] : [0, 0];
  }

  edge(): number {
    let x = 0;
    for (const at of this.taken.values()) for (const [, r] of at) x = Math.max(x, r);
    return x;
  }
}

const moved = (path: string, dx: number, dy: number) =>
  path.replace(/M(-?[\d.e-]+),(-?[\d.e-]+)|H(-?[\d.e-]+)|V(-?[\d.e-]+)/g, (_, mx, my, h, v) =>
    mx !== undefined ? `M${+mx + dx},${+my + dy}` : h !== undefined ? `H${+h + dx}` : `V${+v + dy}`);

/** Puts a drawn block at a place on the canvas. */
function put(into: { nodes: LNode[]; edges: LEdge[] }, b: Block, dx: number, row: number) {
  const dy = row * ROW_H;
  for (const n of b.nodes) into.nodes.push({ ...n, x: n.x + dx, y: n.y + dy, row: n.row + row });
  for (const e of b.edges) into.edges.push({ ...e, d: moved(e.d, dx, dy), label: e.label && { ...e.label, x: e.label.x + dx, y: e.label.y + dy } });
}

/** The people linked to each other by birth or marriage, the largest family first. */
function families(f: Family): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const { id } of f.graph.people) {
    if (seen.has(id)) continue;
    seen.add(id);
    const all = [id];
    for (let i = 0; i < all.length; i++) {
      const near = [...parents(f, all[i]), ...children(f, all[i]), ...(f.unionsOf.get(all[i]) ?? []).flatMap((u) => [u.a, u.b])];
      for (const n of near) if (!seen.has(n) && f.byId.has(n)) { seen.add(n); all.push(n); }
    }
    out.push(all);
  }
  return out.sort((a, b) => b.length - a.length);
}

/** One family: its largest branch, then every branch someone in it came from, as near to them as there is room. */
function drawFamily(f: Family, people: string[]): Block & { first: string } {
  const below = new Map<string, number>();
  const descendants = (id: string) => {
    let n = below.get(id);
    if (n === undefined) {
      const seen = new Set([id]);
      const all = [id];
      for (let i = 0; i < all.length; i++) for (const c of children(f, all[i])) if (!seen.has(c)) { seen.add(c); all.push(c); }
      below.set(id, (n = seen.size));
    }
    return n;
  };
  const largest = (ids: string[]) => ids.reduce((best, id) => (descendants(id) > descendants(best) ? id : best));
  const tops = people.filter((p) => !parents(f, p).length);
  const first = largest(tops.length ? tops : people);

  const drawn = new Set<string>();
  const ground = new Ground();
  const out = { nodes: [] as LNode[], edges: [] as LEdge[] };
  const real = new Map<string, LNode>();
  const add = (start: string, via?: string) => {
    const b = draw(f, branch(f, start, drawn));
    // The person both branches share stands in the same generation in both.
    const here = via ? b.nodes.find((n) => n.id === via) : undefined;
    const there = via ? real.get(via) : undefined;
    const row = here && there ? there.row - here.row : 0;
    const x = here && there ? ground.free(b, there.x - here.x, row, BRANCH_GAP) : 0;
    ground.add(b, x, row);
    const from = out.nodes.length;
    put(out, b, x, row);
    for (const n of out.nodes.slice(from)) if (n.role !== 'dup') real.set(n.id, n);
  };
  add(first);
  // `real` grows as branches are drawn, and a Map is walked in the order it grew.
  for (const id of real.keys()) {
    for (const p of parents(f, id)) {
      if (drawn.has(p)) continue;
      // Climb to where that side of the family starts.
      const seen = new Set([p]);
      const line = [p];
      for (let i = 0; i < line.length; i++) for (const q of parents(f, line[i])) if (!seen.has(q)) { seen.add(q); line.push(q); }
      const starts = line.filter((q) => !parents(f, q).length);
      add(starts.length ? largest(starts) : p, id);
    }
  }

  const reach = new Map<number, [number, number]>();
  for (const [row, at] of ground.taken) reach.set(row, [Math.min(...at.map((a) => a[0])), Math.max(...at.map((a) => a[1]))]);
  return { ...out, reach, first };
}

/** The birth year the first generation of these cards suggests, or undefined when nobody's is known. */
function firstYear(f: Family, nodes: LNode[], row = 0): number | undefined {
  const ys = nodes.filter((n) => n.role !== 'dup').map((n) => yearOf(f.byId.get(n.id)?.born) - (n.row + row) * GENERATION).filter((y) => !Number.isNaN(y)).sort((a, b) => a - b);
  return ys.length ? ys[ys.length >> 1] : undefined;
}

export function wholeLayout(f: Family): Layout {
  const groups = families(f);
  const out = { nodes: [] as LNode[], edges: [] as LEdge[] };
  const ground = new Ground();
  let first = '';
  let start = 0;
  let year: number | undefined;
  // Without a family to stand beside, people nobody is linked to make a block of their own.
  const loose = groups.filter((g) => g.length === 1).length;
  const depth = Math.max(1, Math.ceil(Math.sqrt(loose / 4)));
  let next = 0;
  groups.forEach((people, i) => {
    const b = drawFamily(f, people);
    const rows = [...b.reach.keys()];
    const [top, bottom] = [Math.min(...rows), Math.max(...rows)];
    if (!i) {
      first = b.first;
      put(out, b, 0, 0);
      ground.add(b, 0, 0);
      year = firstYear(f, b.nodes);
      start = ground.edge() + FAMILY_GAP;
      return;
    }
    const [from, to] = ground.rows();
    const theirs = firstYear(f, b.nodes);
    let row: number;
    if (theirs !== undefined && year !== undefined) {
      // In their own time, but never further off than the row next to everyone else.
      row = Math.min(to + 1 - top, Math.max(from - 1 - bottom, Math.round((theirs - year) / GENERATION)));
    } else {
      const span = Math.max(to - from + 1, depth) - (bottom - top);
      row = from - top + (span > 0 ? next++ % span : 0);
    }
    const x = ground.free(b, start - Math.min(...[...b.reach.values()].map((r) => r[0])), row, people.length > 1 ? FAMILY_GAP : GAP_X, true);
    put(out, b, x, row);
    ground.add(b, x, row);
    year ??= firstYear(f, b.nodes, row);
  });
  // The first generation is row 0. A person's own card comes before the repeats of it.
  const up = Math.min(...out.nodes.map((n) => n.row));
  const nodes = out.nodes.map((n) => ({ ...n, row: n.row - up, y: (n.row - up) * ROW_H })).sort((a, b) => Number(a.role === 'dup') - Number(b.role === 'dup'));
  const edges = out.edges.map((e) => ({ ...e, d: moved(e.d, 0, -up * ROW_H), label: e.label && { ...e.label, y: e.label.y - up * ROW_H } }));
  return finish(nodes, edges, f, first);
}
