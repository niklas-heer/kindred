// The whole-family view draws everyone once under their own card, whatever branch they belong to, shows every recorded
// link and no other, and never puts a card or a line over another card. All families here are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFamily, type Family } from './graph.ts';
import { CARD_H, CARD_W, ROW_H, layout, type LNode, type Layout } from './layout.ts';
import type { GParent, GPerson, GUnion, Graph } from './types.ts';

type Link = [child: string, parent: string, kind?: GParent['kind'], confidence?: GParent['confidence']];

function family(people: (string | [string, string])[], links: Link[], couples: [string, string, string?][] = []): Family {
  const persons = people.map((p): GPerson => {
    const [id, born] = typeof p === 'string' ? [p, undefined] : p;
    return { id, given: id, sex: 'f', born, living: true, stories: 0, contacts: 0 };
  });
  const parents = links.map(([child, parent, kind = 'biological', confidence = 'certain']): GParent => ({ child, parent, kind, confidence }));
  const unions = couples.map(([a, b, start], i): GUnion => ({ id: `u${i}`, a, b, kind: 'marriage', start }));
  const graph: Graph = {
    tree: { id: 't', name: 'T', tagline: '', theme: 'modern', focus: persons[0].id, people: persons.length },
    houses: [], places: [], people: persons, parents, unions,
  };
  return buildFamily(graph);
}

const whole = (f: Family, focus = f.graph.people[0].id): Layout =>
  layout(f, { view: 'whole', focus, line: 'all', up: 4, down: 3, collapsed: new Set() });
const own = (l: Layout, id: string): LNode => l.nodes.find((n) => n.id === id && n.role !== 'dup')!;

/** The straight pieces of an edge's path. */
function pieces(d: string): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  let x = 0, y = 0;
  for (const [, c, a, b] of d.matchAll(/([MHV])(-?[\d.e-]+)(?:,(-?[\d.e-]+))?/g)) {
    const [nx, ny] = c === 'M' ? [+a, +b] : c === 'H' ? [+a, y] : [x, +a];
    if (c !== 'M') out.push([Math.min(x, nx), Math.min(y, ny), Math.max(x, nx), Math.max(y, ny)]);
    [x, y] = [nx, ny];
  }
  return out;
}

/** What holds for every family, however tangled. */
function assertWhole(f: Family, l: Layout, label = '') {
  const cards = l.nodes.filter((n) => n.role !== 'dup').map((n) => n.id).sort();
  assert.deepEqual(cards, f.graph.people.map((p) => p.id).sort(), `${label}: everyone has one card of their own`);
  assert.equal(new Set(l.nodes.map((n) => n.key)).size, l.nodes.length, `${label}: card keys are unique`);
  assert.equal(new Set(l.edges.map((e) => e.key)).size, l.edges.length, `${label}: line keys are unique`);

  const lines = l.edges.filter((e) => e.kind === 'line');
  for (const p of f.graph.parents) assert.ok(lines.some((e) => e.ids.includes(p.child) && e.ids.includes(p.parent)), `${label}: ${p.child} hangs from ${p.parent}`);
  const related = new Set(f.graph.parents.flatMap((p) => [`${p.child}>${p.parent}`, `${p.parent}>${p.child}`]));
  for (const e of lines) for (const id of e.ids) assert.ok(e.ids.some((o) => related.has(`${id}>${o}`)), `${label}: ${e.key} invents a link for ${id}`);
  assert.deepEqual(l.edges.filter((e) => e.kind === 'marriage').map((e) => e.key.split(':marriage:')[1]).sort(), f.graph.unions.map((u) => u.id).sort(), `${label}: every union once`);

  const rows = new Map<number, LNode[]>();
  for (const n of l.nodes) {
    assert.equal(n.y, n.row * ROW_H);
    (rows.get(n.row) ?? rows.set(n.row, []).get(n.row)!).push(n);
  }
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    for (let i = 1; i < row.length; i++) assert.ok(row[i].x - row[i - 1].x >= CARD_W, `${label}: ${row[i - 1].key} and ${row[i].key} overlap`);
  }
  for (const e of l.edges) for (const [x0, y0, x1, y1] of pieces(e.d)) for (const n of l.nodes) {
    const over = x0 < n.x + CARD_W / 2 - 1 && x1 > n.x - CARD_W / 2 + 1 && y0 < n.y + CARD_H - 1 && y1 > n.y + 1;
    assert.ok(!over, `${label}: ${e.key} runs over ${n.key}`);
  }
  // Two lines side by side in the same place would read as one: only lines that share a parent may run together.
  const at = lines.flatMap((e) => pieces(e.d).map((p) => ({ e, p })));
  const flat = new Map<string, typeof at>();
  for (const one of at) {
    const key = one.p[1] === one.p[3] ? `h${one.p[1].toFixed(1)}` : `v${one.p[0].toFixed(1)}`;
    (flat.get(key) ?? flat.set(key, []).get(key)!).push(one);
  }
  for (const [key, same] of flat) for (let i = 0; i < same.length; i++) for (let j = i + 1; j < same.length; j++) {
    const [a, b] = [same[i], same[j]], n = key[0] === 'h' ? 0 : 1;
    if (Math.min(a.p[n + 2], b.p[n + 2]) - Math.max(a.p[n], b.p[n]) < 2) continue;
    const parentsOf = (e: (typeof lines)[number]) => e.ids.filter((id) => e.ids.some((o) => f.graph.parents.some((p) => p.parent === id && p.child === o)));
    assert.ok(parentsOf(a.e).some((id) => parentsOf(b.e).includes(id)), `${label}: ${a.e.key} runs along ${b.e.key}`);
  }
  assert.equal(Math.min(...rows.keys()), 0, `${label}: the first generation is row 0`);
}

/** No line crosses, or runs along, the line of other parents. */
function assertNoCrossings(l: Layout, label = '') {
  const all = l.edges.filter((e) => e.kind === 'line').map((e) => ({ key: e.key, base: e.key.replace(/(:fork:\d+):.*$/, '$1'), at: pieces(e.d) }));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    if (all[i].base === all[j].base) continue;
    for (const a of all[i].at) for (const b of all[j].at)
      assert.ok(a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3], `${label}: ${all[i].key} crosses ${all[j].key}`);
  }
}

test('both sides of a family show, whoever is selected', () => {
  const f = family(
    [['me', '1980'], ['ma', '1950'], ['pa', '1948'], ['mas-ma', '1920'], ['mas-pa', '1919'], ['aunt', '1955'], ['pas-ma', '1922'], ['pas-pa', '1918'], ['uncle', '1951'], ['cousin', '1984']],
    [['me', 'ma'], ['me', 'pa'], ['ma', 'mas-ma'], ['ma', 'mas-pa'], ['aunt', 'mas-ma'], ['aunt', 'mas-pa'], ['pa', 'pas-ma'], ['pa', 'pas-pa'], ['uncle', 'pas-ma'], ['uncle', 'pas-pa'], ['cousin', 'uncle']],
    [['ma', 'pa', '1975'], ['mas-ma', 'mas-pa', '1945'], ['pas-ma', 'pas-pa', '1946']],
  );
  const l = whole(f, 'me');
  assertWhole(f, l);
  assertNoCrossings(l);
  // One of the couple is repeated under their own parents; generations line up across both sides.
  assert.deepEqual(l.nodes.filter((n) => n.role === 'dup').length, 1);
  for (const [row, ids] of [['mas-ma', 'mas-pa', 'pas-ma', 'pas-pa'], ['ma', 'pa', 'aunt', 'uncle'], ['me', 'cousin']].entries()) for (const id of ids) assert.equal(own(l, id).row, row, id);
  assert.deepEqual(whole(f, 'cousin'), l);
});

test('people with no known link show, in their own time, with no line to anyone', () => {
  const f = family([['a', '1900'], ['b', '1930'], ['c', '1960'], ['x', '1931'], ['y', '1958'], ['old', '1902'], 'nameless', 'other'], [['b', 'a'], ['c', 'b'], ['y', 'x']]);
  const l = whole(f);
  assertWhole(f, l);
  assert.equal(own(l, 'x').row, own(l, 'b').row);
  assert.equal(own(l, 'y').row, own(l, 'c').row);
  assert.equal(own(l, 'old').row, own(l, 'a').row);
  for (const id of ['old', 'nameless', 'other']) assert.ok(!l.edges.some((e) => e.ids.includes(id)), id);
});

test('a tree of people nobody has linked yet is a block, not one long row', () => {
  const f = family(Array.from({ length: 100 }, (_, i) => `p${i}`), []);
  const l = whole(f);
  assertWhole(f, l);
  assert.ok(l.bounds.w < 5 * l.bounds.h && l.bounds.h < 5 * l.bounds.w, `${l.bounds.w} × ${l.bounds.h}`);
});

test('a tree of one person', () => {
  const f = family(['solo'], []);
  assertWhole(f, whole(f));
});

test('children hang from the marriage or the parent they were born to', () => {
  const f = family(
    [['pa', '1920'], ['first', '1922'], ['second', '1930'], ['one', '1945'], ['two', '1955'], ['alone', '1950']],
    [['one', 'pa'], ['one', 'first'], ['two', 'pa'], ['two', 'second'], ['alone', 'pa'], ['one', 'second', 'step']],
    [['pa', 'first', '1943'], ['pa', 'second', '1953']],
  );
  const l = whole(f);
  assertWhole(f, l);
  const start = (child: string, ...from: string[]) => pieces(l.edges.find((e) => e.kind === 'line' && !e.dashed && e.ids.includes(child) && from.every((p) => e.ids.includes(p)))!.d)[0][0];
  const middle = (a: string, b: string) => (own(l, a).x + own(l, b).x) / 2;
  assert.equal(start('one', 'pa', 'first'), middle('pa', 'first'));
  assert.equal(start('two', 'pa', 'second'), middle('pa', 'second'));
  assert.equal(start('alone', 'pa'), own(l, 'pa').x);
  // The step-parent's line is a dashed one of its own.
  assert.ok(l.edges.some((e) => e.dashed && e.ids.includes('one') && e.ids.includes('second')));
});

test('a child hangs from the parents it was born to, not from an earlier marriage of one of them', () => {
  for (const [kind, confidence] of [['adoptive', 'certain'], ['foster', 'certain'], ['step', 'certain'], ['biological', 'disputed']] as const) {
    const f = family(['a', 'b', 'd', 'c'], [['c', 'a'], ['c', 'b', kind, confidence], ['c', 'd']], [['a', 'b', '1980'], ['a', 'd', '1990']]);
    const l = whole(f);
    assertWhole(f, l, kind);
    const born = l.edges.find((e) => e.kind === 'line' && !e.dashed && e.ids.includes('c'))!;
    assert.deepEqual([...born.ids].sort(), ['a', 'c', 'd'], kind);
    assert.ok(l.edges.some((e) => e.dashed && e.ids.includes('b') && e.ids.includes('c')), kind);
  }
  // A couple who adopted together: from their marriage, dashed.
  const f = family(['a', 'b', 'c'], [['c', 'a', 'adoptive'], ['c', 'b', 'adoptive']], [['a', 'b']]);
  assert.ok(whole(f).edges.some((e) => e.dashed && ['a', 'b', 'c'].every((id) => e.ids.includes(id))));
});

test('two step-parents of two children have a line each', () => {
  const f = family([['a', '1950'], ['b', '1951'], ['c', '1952'], ['d', '1975'], ['e', '1978']], [['d', 'a'], ['e', 'a'], ['d', 'b', 'step'], ['e', 'c', 'step']], [['a', 'b', '1980'], ['a', 'c', '1990']]);
  const l = whole(f);
  assertWhole(f, l);
  const bar = (step: string) => pieces(l.edges.find((e) => e.dashed && e.ids.includes(step))!.d).find((p) => p[1] === p[3])![1];
  assert.notEqual(bar('b'), bar('c'));
});

test('every marriage of the same two people is a line between their cards', () => {
  for (let n = 1; n <= 7; n++) {
    const f = family(['a', 'b'], [], Array.from({ length: n }, (_, i) => ['a', 'b', String(1950 + i)]));
    const l = whole(f);
    const ys = l.edges.map((e) => pieces(e.d)[0][1]);
    assert.equal(new Set(ys).size, n);
    // A label of two lines is 41 tall, centred on its line: on the cards, give or take the shadow under them.
    for (const y of ys) assert.ok(y - 20.5 > -1 && y + 20.5 < CARD_H + 4, `${n}: ${y}`);
    ys.sort((p, q) => p - q);
    if (n <= 4) for (let i = 1; i < n; i++) assert.ok(ys[i] - ys[i - 1] >= 41, `${n}: labels overlap`);
  }
});

test('unmarried parents each keep a line to their child', () => {
  const f = family(['ma', 'pa', 'child'], [['child', 'ma'], ['child', 'pa']]);
  const l = whole(f);
  assertWhole(f, l);
  assert.equal(l.edges.filter((e) => e.kind === 'marriage').length, 0);
});

test('tangled families keep every link: cousins who marry, a couple married twice, a circle of marriages, an impossible ancestor', () => {
  const cousins = family(['top', 'l', 'r', 'lk', 'rk', 'kid'], [['l', 'top'], ['r', 'top'], ['lk', 'l'], ['rk', 'r'], ['kid', 'lk'], ['kid', 'rk']], [['lk', 'rk']]);
  assertWhole(cousins, whole(cousins), 'cousins');
  const twice = family(['a', 'b', 'c'], [['c', 'a'], ['c', 'b']], [['a', 'b', '1950'], ['a', 'b', '1960']]);
  assertWhole(twice, whole(twice), 'twice');
  const circle = family(['a', 'b', 'c', 'k'], [['k', 'c'], ['k', 'a']], [['a', 'b', '1950'], ['b', 'c', '1960'], ['c', 'a', '1970']]);
  assertWhole(circle, whole(circle), 'circle');
  const loop = family(['a', 'b', 'c'], [['b', 'a'], ['c', 'b'], ['a', 'c']]);
  assertWhole(loop, whole(loop), 'loop');
});

/** The same numbers every run. */
function dice(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((s / 0x80000000) * n);
  };
}

test('any mix of links keeps the rules', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const roll = dice(seed);
    const n = 2 + roll(45);
    const people = Array.from({ length: n }, (_, i): string | [string, string] => (roll(3) ? [`p${i}`, String(1850 + Math.floor((i / n) * 150) + roll(20))] : `p${i}`));
    const links = new Map<string, Link>();
    for (let i = 1; i < n; i++) for (let k = roll(4); k > 0; k--) {
      const p = roll(20) ? roll(i) : roll(n);
      if (p !== i) links.set(`${i}>${p}`, [`p${i}`, `p${p}`, roll(6) ? 'biological' : 'step', roll(8) ? 'certain' : 'disputed']);
    }
    const couples: [string, string, string?][] = [];
    for (let k = roll(n); k > 0; k--) {
      const [a, b] = [roll(n), roll(n)];
      if (a !== b) couples.push([`p${a}`, `p${b}`, roll(2) ? String(1900 + roll(90)) : undefined]);
    }
    const f = family(people, [...links.values()], couples);
    assertWhole(f, whole(f), `seed ${seed}`);
  }
});

/** A family of `n`, generation by generation: couples who marry in, second marriages, and in-laws with parents of their own. */
function grown(n: number, seed: number): Family {
  const roll = dice(seed);
  const people: [string, string][] = [];
  const links: Link[] = [];
  const couples: [string, string, string?][] = [];
  const add = (year: number) => { people.push([`p${people.length}`, String(year)]); return people[people.length - 1][0]; };
  let row = [add(1700)];
  for (let year = 1700; people.length < n; year += 28) {
    const next: string[] = [];
    for (const id of row) for (let m = 0; m < 1 + Number(!roll(8)); m++) {
      const partner = add(year + roll(6));
      couples.push([id, partner, String(year + 22 + m * 10)]);
      if (!roll(4)) for (const p of [add(year - 28), add(year - 26)]) links.push([partner, p]);
      for (let k = 1 + roll(4); k > 0 && people.length < n; k--) {
        const child = add(year + 25 + roll(12));
        links.push([child, id], [child, partner]);
        next.push(child);
      }
      if (people.length >= n) break;
    }
    row = next;
  }
  return family(people, links, couples);
}

test('no line crosses another in a family without tangles', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const f = grown(120, seed);
    const l = whole(f);
    assertWhole(f, l, `seed ${seed}`);
    assertNoCrossings(l, `seed ${seed}`);
  }
});

test('thousands of people are laid out without a wait, whatever shape the family has', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
  const shapes: Record<string, Family> = {
    grown: grown(3000, 7),
    // Everyone's two parents, and no marriages: a branch of its own for each.
    pedigree: family(ids(8191), ids(4095).flatMap((id, i): Link[] => [[id, `p${2 * i + 1}`], [id, `p${2 * i + 2}`]])),
    partners: family(ids(3000), [], ids(2999).map((id, i) => [id, `p${i + 1}`])),
    line: family(ids(3000), ids(2999).map((id, i): Link => [`p${i + 1}`, id])),
    strangers: family(ids(5000), []),
    remarried: family(ids(3000), ids(1000).flatMap((_, i): Link[] => [[`p${2000 + i}`, 'p0'], [`p${2000 + i}`, `p${i + 1}`]]), ids(1000).map((_, i) => ['p0', `p${i + 1}`])),
  };
  for (const [shape, f] of Object.entries(shapes)) {
    const t = performance.now();
    const l = whole(f);
    const took = performance.now() - t;
    assert.equal(l.nodes.filter((n) => n.role !== 'dup').length, f.graph.people.length, shape);
    // Far above what it takes here (a tenth of this or less), so a slow machine passes and a runaway loop does not.
    assert.ok(took < 3000, `${shape}: ${Math.round(took)} ms`);
    if (process.env.KINDRED_TIMES) console.log(shape, Math.round(took), 'ms');
  }
});
