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
interface Household { cards: Card[]; marriages: Marriage[]; people: string[] }

/** A connector's start: the middle of a marriage line, or one parent's card. `kids` are indexes into the branch's children. */
interface Fork { x: number; from: string[]; married: boolean; kids: number[]; lane: number }

/** A household with everyone below it. Reaches are relative to `x` = 0, one [left, right] for each generation down. */
interface Branch {
  id: string;
  home: Household;
  kids: Branch[];
  /** Where each child branch stands. */
  at: number[];
  forks: Fork[];
  /** A recorded parent the child's own connector does not start from, such as a step-parent. */
  extra: { parent: string; x: number; kid: number }[];
  reach: [number, number][];
}

/** Sorts by birth, the unknown last. */
const byBirth = (f: Family) => (a: string, b: string) => {
  const [x, y] = [yearOf(f.byId.get(a)?.born), yearOf(f.byId.get(b)?.born)];
  return (Number.isNaN(x) ? Infinity : x) - (Number.isNaN(y) ? Infinity : y) || 0;
};

/**
 * Everyone married to `id`, and to them in turn, as a row of cards. A marriage takes the free end next to one of the
 * two when there is one; else that person is repeated, so every marriage line runs between two neighbours.
 */
function household(f: Family, id: string): Household {
  let cards: Card[] = [{ id, x: 0, again: false }];
  const marriages: Marriage[] = [];
  const people = [id];
  const seen = new Set<string>();
  const step = CARD_W + 2 * GAP_X;
  for (let i = 0; i < people.length; i++) {
    const host = people[i];
    for (const u of sortedUnions(f, host)) {
      const partner = u.a === host ? u.b : u.a;
      if (seen.has(u.id) || partner === host || !f.byId.has(partner)) continue;
      seen.add(u.id);
      const known = people.includes(partner);
      if (!known) people.push(partner);
      const first = cards[0], last = cards[cards.length - 1];
      const beside = marriages.filter((m) => {
        const pair = cards.filter((c) => c.x === m.left || c.x === m.right).map((c) => c.id);
        return pair.includes(host) && pair.includes(partner);
      });
      if (beside.length) {
        // The same two married again: one more line between the same cards.
        marriages.push({ union: u, left: beside[0].left, right: beside[0].right, lift: beside.length * REMARRIED_STEP });
      } else if (last.id === host) {
        cards.push({ id: partner, x: last.x + PAIR_W, again: known });
        marriages.push({ union: u, left: last.x, right: last.x + PAIR_W, lift: 0 });
      } else if (first.id === host) {
        cards = [{ id: partner, x: first.x - PAIR_W, again: known }, ...cards];
        marriages.push({ union: u, left: first.x - PAIR_W, right: first.x, lift: 0 });
      } else {
        const x = last.x + step;
        cards.push({ id: host, x, again: true }, { id: partner, x: x + PAIR_W, again: known });
        marriages.push({ union: u, left: x, right: x + PAIR_W, lift: 0 });
      }
    }
  }
  const middle = (cards[0].x + cards[cards.length - 1].x) / 2;
  for (const c of cards) c.x -= middle;
  for (const m of marriages) { m.left -= middle; m.right -= middle; }
  return { cards, marriages, people };
}

/** The card a person has in their household. */
const cardOf = (h: Household, id: string) => h.cards.find((c) => c.id === id && !c.again) ?? h.cards.find((c) => c.id === id)!;

function branch(f: Family, id: string, drawn: Set<string>): Branch {
  if (drawn.has(id)) {
    const home: Household = { cards: [{ id, x: 0, again: true }], marriages: [], people: [id] };
    return { id, home, kids: [], at: [], forks: [], extra: [], reach: [[-CARD_W / 2, CARD_W / 2]] };
  }
  const home = household(f, id);
  for (const p of home.people) drawn.add(p);
  const members = new Set(home.people);

  // Where each child hangs: from its parents' marriage, else from one parent's own card.
  const forks: Fork[] = [];
  const homes = new Map<string, { fork: Fork; rest: string[] }>();
  for (const child of [...new Set(home.people.flatMap((p) => children(f, p)))].sort(byBirth(f))) {
    const step = (p: string) => (f.linkKind.get(`${child}>${p}`) === 'step' ? 1 : 0);
    const own = parents(f, child).filter((p) => members.has(p)).sort((a, b) => step(a) - step(b));
    const couple = home.marriages
      .filter((m) => own.includes(m.union.a) && own.includes(m.union.b))
      .sort((a, b) => step(a.union.a) + step(a.union.b) - step(b.union.a) - step(b.union.b))[0];
    // A step-parent's marriage is not where a child of one parent was born.
    const married = !!couple && (step(couple.union.a) + step(couple.union.b) === 0 || own.every((p) => step(p)));
    const from = married ? [couple.union.a, couple.union.b] : [own[0]];
    const x = married ? (couple.left + couple.right) / 2 : cardOf(home, own[0]).x;
    let fork = forks.find((k) => k.x === x && k.married === married);
    if (!fork) forks.push((fork = { x, from, married, kids: [], lane: 0 }));
    homes.set(child, { fork, rest: own.filter((p) => !from.includes(p)) });
  }
  forks.sort((a, b) => a.x - b.x);

  const kids: Branch[] = [];
  const extra: Branch['extra'] = [];
  for (const fork of forks) {
    for (const [child, h] of homes) {
      if (h.fork !== fork) continue;
      fork.kids.push(kids.length);
      for (const p of h.rest) extra.push({ parent: p, x: cardOf(home, p).x, kid: kids.length });
      kids.push(branch(f, child, drawn));
    }
  }

  // Side by side, each as close to the ones before it as their outlines allow.
  const at: number[] = [];
  const below: [number, number][] = [];
  kids.forEach((k, i) => {
    let x = 0;
    if (i) {
      x = -Infinity;
      for (let d = 0; d < Math.min(below.length, k.reach.length); d++) x = Math.max(x, below[d][1] - k.reach[d][0] + GAP_X);
    }
    at.push(x);
    k.reach.forEach(([l, r], d) => (below[d] = below[d] ? [Math.min(below[d][0], x + l), Math.max(below[d][1], x + r)] : [x + l, x + r]));
  });
  if (kids.length) {
    // The children stand under the places they hang from: the middle of the one under the middle of the other.
    const xs = kids.map((k, i) => at[i] + cardOf(k.home, k.id).x);
    const shift = (forks[0].x + forks[forks.length - 1].x) / 2 - (Math.min(...xs) + Math.max(...xs)) / 2;
    at.forEach((x, i) => (at[i] = x + shift));
    below.forEach((r) => { r[0] += shift; r[1] += shift; });
    // The connectors' bars run over the children's row: keep the neighbours clear of them too.
    const starts = [...forks.map((k) => k.x), ...extra.map((e) => e.x)];
    below[0] = [Math.min(below[0][0], ...starts), Math.max(below[0][1], ...starts)];
  }
  lanes(forks, (k) => at[k] + cardOf(kids[k].home, kids[k].id).x);
  const edge = home.cards[home.cards.length - 1].x + CARD_W / 2;
  return { id, home, kids, at, forks, extra, reach: [[-edge, edge], ...below] };
}

/**
 * The height of each connector's bar, so that no connector runs through another. Connectors start and end in the same
 * order from left to right, so two can only meet where one reaches past the start of the other: that one runs lower.
 */
function lanes(forks: Fork[], x: (kid: number) => number) {
  const span = forks.map((k) => [Math.min(...k.kids.map(x)), Math.max(...k.kids.map(x))]);
  for (let round = 0; round < forks.length; round++) {
    let moved = false;
    for (let i = 0; i < forks.length; i++) for (let j = i + 1; j < forks.length; j++) {
      const [low, high] = span[i][1] >= forks[j].x ? [forks[i], forks[j]] : span[j][0] <= forks[i].x ? [forks[j], forks[i]] : [];
      if (low && high && low.lane <= high.lane) { low.lane = high.lane + 1; moved = true; }
    }
    if (!moved) break;
  }
}

interface Block { nodes: LNode[]; edges: LEdge[]; reach: Map<number, [number, number]> }

/** A branch as cards and lines, with its first card row at `row` 0. */
function draw(f: Family, root: Branch): Block {
  const nodes: LNode[] = [];
  const edges: LEdge[] = [];
  const reach = new Map<number, [number, number]>();
  root.reach.forEach((r, d) => reach.set(d, [r[0], r[1]]));
  const unsure = (child: string, p: string) => f.disputed.has(`${child}>${p}`) || f.linkKind.has(`${child}>${p}`);
  const walk = (b: Branch, x: number, row: number, path: string) => {
    const y = row * ROW_H;
    const key = `${path}/${b.id}`;
    b.home.cards.forEach((c, i) => nodes.push({
      key: c.again ? `${key}:again:${i}` : `whole:${c.id}`, id: c.id, x: x + c.x, y, row, role: c.again ? 'dup' : c.id === b.id ? 'main' : 'partner',
    }));
    for (const m of b.home.marriages) edges.push(marriageEdge(key, m.union, x + m.left, x + m.right, y, [m.union.a, m.union.b], m.lift));
    const kid = (i: number) => ({ id: b.kids[i].id, x: x + b.at[i] + cardOf(b.kids[i].home, b.kids[i].id).x });
    const deepest = Math.max(0, ...b.forks.map((k) => k.lane)) + (b.extra.length ? 1 : 0);
    const lane = (n: number) => y + CARD_H + 60 + (deepest ? (n - deepest / 2) * Math.min(24, 72 / deepest) : 0);
    b.forks.forEach((fork, i) => {
      const from = x + fork.x, bar = lane(fork.lane);
      const all = fork.kids.map(kid);
      const xs = [from, ...all.map((k) => k.x)];
      const sure = all.filter((k) => !fork.from.some((p) => unsure(k.id, p)));
      edges.push({
        key: `${key}:fork:${i}`,
        kind: 'line',
        d: `M${from},${y + (fork.married ? CARD_H * 0.42 : CARD_H)}V${bar}M${Math.min(...xs)},${bar}H${Math.max(...xs)}` + sure.map((k) => `M${k.x},${bar}V${y + ROW_H}`).join(''),
        ids: [...fork.from, ...all.map((k) => k.id)],
      });
      for (const k of all) if (!sure.includes(k)) edges.push({ key: `${key}:fork:${i}:${k.id}`, kind: 'line', dashed: true, d: `M${k.x},${bar}V${y + ROW_H}`, ids: [...fork.from, k.id] });
    });
    b.extra.forEach((e, i) => {
      const k = kid(e.kid);
      edges.push({ key: `${key}:extra:${i}`, kind: 'line', dashed: true, d: `M${x + e.x},${y + CARD_H}V${lane(deepest)}H${k.x + 14}V${y + ROW_H}`, ids: [e.parent, k.id] });
    });
    b.kids.forEach((k, i) => walk(k, x + b.at[i], row + 1, key));
  };
  walk(root, 0, 0, '');
  return { nodes, edges, reach };
}

/** What stands where, generation by generation, so that something new can take the nearest free place. */
class Ground {
  taken = new Map<number, [number, number][]>();

  add(block: Block, x: number, row: number) {
    for (const [d, [l, r]] of block.reach) {
      const at = this.taken.get(row + d);
      if (at) at.push([l + x, r + x]);
      else this.taken.set(row + d, [[l + x, r + x]]);
    }
  }

  /** The free place for `block` nearest to `want`; to its right only, when `right` is set. */
  free(block: Block, want: number, row: number, gap: number, right = false): number {
    const slide = (dir: 1 | -1) => {
      let x = want;
      for (let moved = true; moved;) {
        moved = false;
        for (const [d, [l, r]] of block.reach) for (const [tl, tr] of this.taken.get(row + d) ?? []) {
          if (l + x >= tr + gap - 0.01 || r + x <= tl - gap + 0.01) continue;
          x = dir > 0 ? tr + gap - l : tl - gap - r;
          moved = true;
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
function put(into: { nodes: LNode[]; edges: LEdge[] }, b: Block, dx: number, row: number, tag: string) {
  const dy = row * ROW_H;
  for (const n of b.nodes) into.nodes.push({ ...n, key: n.role === 'dup' ? `${tag}${n.key}` : n.key, x: n.x + dx, y: n.y + dy, row: n.row + row });
  for (const e of b.edges) into.edges.push({ ...e, key: `${tag}${e.key}`, d: moved(e.d, dx, dy), label: e.label && { ...e.label, x: e.label.x + dx, y: e.label.y + dy } });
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
function drawFamily(f: Family, people: string[], tag: string): Block & { first: string } {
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
    put(out, b, x, row, `${tag}${start}`);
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
    const b = drawFamily(f, people, `${i}:`);
    const rows = [...b.reach.keys()];
    const [top, bottom] = [Math.min(...rows), Math.max(...rows)];
    if (!i) {
      first = b.first;
      put(out, b, 0, 0, '');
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
    put(out, b, x, row, '');
    ground.add(b, x, row);
    year ??= firstYear(f, b.nodes, row);
  });
  // The first generation is row 0. A person's own card comes before the repeats of it.
  const up = Math.min(...out.nodes.map((n) => n.row));
  const nodes = out.nodes.map((n) => ({ ...n, row: n.row - up, y: (n.row - up) * ROW_H })).sort((a, b) => Number(a.role === 'dup') - Number(b.role === 'dup'));
  const edges = out.edges.map((e) => ({ ...e, d: moved(e.d, 0, -up * ROW_H), label: e.label && { ...e.label, y: e.label.y - up * ROW_H } }));
  return finish(nodes, edges, f, first);
}
