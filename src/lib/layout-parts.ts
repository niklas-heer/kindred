// What every tree layout is made of: the sizes of cards and gaps, the cards and lines placed, and the marriage line.
import { yearOf, type Family } from './graph.ts';
import type { GUnion } from './types.ts';

export const CARD_W = 148;
export const CARD_H = 196;
export const GAP_X = 44;
export const ROW_H = CARD_H + 120;
/** Centre to centre of two people married to each other: the marriage line fills the space between the cards. */
export const PAIR_W = CARD_W + 124;

export interface LNode {
  key: string; // unique per placement (a person can appear twice through cousin marriages)
  id: string;
  x: number; // centre
  y: number; // top
  row: number;
  role: 'main' | 'sibling' | 'partner' | 'kin' | 'dup' | 'ghost';
  /** Empty ancestor slot: whose parent is missing, and which one. */
  ghost?: { child: string; as: 'father' | 'mother' };
  /** Hidden descendants (collapsed) or children outside the house. */
  folded?: number;
  outOfHouse?: number;
  hasMore?: boolean; // there is more above/below than this view shows
}

export interface LEdge {
  key: string;
  d: string; // SVG path
  kind: 'line' | 'marriage';
  label?: { x: number; y: number; text: string; status?: string };
  dashed?: boolean; // disputed or not biological
  ids: string[]; // people this edge connects, for highlighting
}

export interface Layout {
  nodes: LNode[];
  edges: LEdge[];
  bounds: { x: number; y: number; w: number; h: number };
  rows: { row: number; y: number; year?: number }[];
  root: string;
}

/** How far apart the lines of a couple who married more than once are stacked: clear of a two-line plate (41 tall). */
export const REMARRIED_STEP = 48;

/** The marriage line between two cards on one row, labelled with the years it lasted. `lift` raises a repeat union. */
export function marriageEdge(key: string, u: GUnion, lx: number, rx: number, y: number, ids: string[], lift = 0): LEdge {
  const start = yearOf(u.start), end = yearOf(u.end);
  const cy = y + CARD_H * 0.42 - lift;
  return {
    key: `${key}:marriage:${u.id}`,
    kind: 'marriage',
    ids,
    dashed: !!u.end,
    d: `M${lx + CARD_W / 2},${cy}H${rx - CARD_W / 2}`,
    label: {
      x: (lx + rx) / 2,
      y: cy - 9,
      text: `${u.kind === 'marriage' ? '⚭' : '◇'}${Number.isFinite(start) ? ` ${start}` : ''}${Number.isFinite(end) ? `–${end}` : ''}`,
      status: u.endReason === 'death' ? 'widowed' : u.endReason === 'divorce' ? 'divorced' : u.endReason ? 'ended' : undefined,
    },
  };
}

/** The layout of these cards and lines: its size, and the year each row suggests. */
export function finish(nodes: LNode[], edges: LEdge[], f: Family, root: string): Layout {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const byRow = new Map<number, number[]>();
  for (const n of nodes) {
    x0 = Math.min(x0, n.x - CARD_W / 2);
    x1 = Math.max(x1, n.x + CARD_W / 2);
    y0 = Math.min(y0, n.y);
    y1 = Math.max(y1, n.y + CARD_H);
    const y = yearOf(f.byId.get(n.id)?.born);
    if (!isNaN(y) && n.role !== 'dup') (byRow.get(n.row) ?? byRow.set(n.row, []).get(n.row)!).push(y);
  }
  const rows = [...new Set(nodes.map((n) => n.row))].sort((a, b) => a - b).map((row) => {
    const ys = (byRow.get(row) ?? []).sort((a, b) => a - b);
    return { row, y: row * ROW_H, year: ys.length ? ys[Math.floor(ys.length / 2)] : undefined };
  });
  return { nodes, edges, bounds: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, rows, root };
}
