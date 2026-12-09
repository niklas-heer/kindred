// The Atlas: where the family was born, died and married, on a world map drawn locally (d3-geo +
// world-atlas, no tile server). A time slider replays the family spreading out; arcs show moves
// from a mother's birthplace to her child's. "Events" are the life events the family recorded (baptisms, moves, service…)
// that name a place; they come from their own read (events.functions.ts), with the pins of their places.
//
// Layout: the map always fills the page. The place list (left, or a bottom sheet on narrow screens),
// the time bar and the chronicle (right column, or a bottom sheet) sit over it, and the map is told
// which rectangle they leave free: fitting, centring and labels all live inside that rectangle, and
// the camera glides when it changes.
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { geoGraticule10, geoMercator, geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import {
  ArrowLeft, ChevronDown, Expand, ChevronUp, Gauge, Layers, List, Map as MapIcon, Pause, Play, Route as RouteIcon, ScrollText, Shield, Shrink, X,
} from 'lucide-react';
import { PageHeader, Range, usePageHotkey } from '~/components/ui';
import { setPref, usePref } from '~/lib/prefs';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { feature, mesh } from 'topojson-client';
import { z } from 'zod';
import { GameIcon } from '~/components/GameIcon';
import { compareText, richText, translate, useT, type Key, type Locale, type Translator } from '~/lib/i18n';
import { Arms } from '~/components/Heraldry';
import { MapAttribution, MapTiles, useMapTiles } from '~/components/MapTiles';
import type { House } from '~/lib/types';
import { Portrait } from '~/components/Portrait';
import { useFamily, useTreeId } from '~/lib/family';
import { displayName, lifespan, parents, yearOf } from '~/lib/graph';
import { maxTileScale, type MapTileConfig } from '~/lib/map-tiles';
import { play } from '~/lib/sfx';
import type { GPerson, Place } from '~/lib/types';
import { eventPlacesQuery } from '~/lib/events.functions';
import { eventTitle } from '~/components/life/records';
import '~/styles/atlas.css';
import { treeTitle } from '~/lib/title';

type Kind = 'births' | 'deaths' | 'weddings' | 'events';
type Mode = Kind | 'all';

export const Route = createFileRoute('/$tree/atlas')({
  head: (ctx) => ({ meta: [{ title: treeTitle(ctx, translate((ctx.match.context as { locale?: Locale }).locale ?? 'en', 'atlas.title')) }] }),
  validateSearch: z.object({ mode: z.enum(['all', 'births', 'deaths', 'weddings', 'events']).optional(), place: z.string().optional() }),
  component: Atlas,
});

/** `what` names a recorded life event ("Baptism", "Residence"), for the chronicle's sentence. */
interface Event { kind: Kind; place: string; year: number; people: string[]; what?: string }
interface FeedRow { year: number; event?: Event; summary?: Event[] }
interface Pin { place: Place; people: string[]; first: number; entries: { kind: Kind; id: string }[]; kinds: Record<Kind, number>; house?: string; /** Events here: a wedding counts once. */ n: number }
/** The part of the map no panel covers, as insets from each edge of the atlas, in pixels. */
interface Free { l: number; t: number; r: number; b: number }
interface Arc { from: Place; to: Place; n: number }

const KINDS: Kind[] = ['births', 'deaths', 'weddings', 'events'];
const ICON: Record<Kind, 'cake-slice' | 'candle-light' | 'linked-rings' | 'quill-ink'> = { births: 'cake-slice', deaths: 'candle-light', weddings: 'linked-rings', events: 'quill-ink' };
/** Each kind's noun, singular and plural (by count). */
const KIND_COUNT: Record<Kind, Key> = { births: 'atlas.count.births', deaths: 'atlas.count.deaths', weddings: 'atlas.count.weddings', events: 'events.atlas.count' };
const MODES: { id: Mode; label: Key; icon?: 'cake-slice' | 'candle-light' | 'linked-rings' | 'quill-ink' }[] = [
  { id: 'all', label: 'atlas.mode.all' },
  { id: 'births', label: 'atlas.mode.births', icon: 'cake-slice' },
  { id: 'deaths', label: 'atlas.mode.deaths', icon: 'candle-light' },
  { id: 'weddings', label: 'atlas.mode.weddings', icon: 'linked-rings' },
  { id: 'events', label: 'events.atlas.mode', icon: 'quill-ink' },
];
const SPEEDS = [0.5, 1, 2, 4];
const speedLabel = (s: number) => (s === 0.5 ? '½×' : `${s}×`);

// ---------- small browser hooks ----------

const NARROW = '(max-width: 900px)';
function useMedia(query: string) {
  return useSyncExternalStore(
    (l) => { const m = window.matchMedia(query); m.addEventListener('change', l); return () => m.removeEventListener('change', l); },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The theme on <html>, kept live: label widths depend on its display font. */
function useThemeAttr() {
  return useSyncExternalStore(
    (l) => { const o = new MutationObserver(l); o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); return () => o.disconnect(); },
    () => document.documentElement.dataset.theme ?? 'codex',
    () => 'codex',
  );
}

/** Round, labelled years for the slider: centuries for a long chronicle, decades for a short one. */
function eraTicks(y0: number, y1: number) {
  const span = y1 - y0;
  if (span <= 0) return [];
  const step = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => span / s <= 4) ?? 1000;
  const out: { value: number; label: string }[] = [];
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) {
    // Ticks hard against either end would print their label half outside the bar.
    if ((v - y0) / span > 0.05 && (y1 - v) / span > 0.05) out.push({ value: v, label: String(v) });
  }
  return out;
}

function Atlas() {
  const f = useFamily();
  const tr = useT();
  const tree = useTreeId();
  const navigate = useNavigate({ from: '/$tree/atlas' });
  const search = Route.useSearch();
  const mode: Mode = search.mode ?? 'births';
  // The recorded events with a place, and their pins: a guest's graph only carries the places its own records name.
  const recorded = useQuery(eventPlacesQuery(tree)).data;
  const placeBy = useMemo(() => new Map([...(recorded?.places ?? []), ...f.graph.places].map((p) => [p.name, p])), [f, recorded]);
  const narrow = useMedia(NARROW);

  // Every event of this kind, with a year and a place we can draw.
  const { events, unplaced } = useMemo(() => {
    const out: Event[] = [];
    let unplaced = 0;
    const add = (kind: Kind, place: string | undefined, year: number, people: string[]) => {
      if (!place || !placeBy.has(place) || isNaN(year)) unplaced += people.length;
      else out.push({ kind, place, year, people });
    };
    const want = (k: Kind) => mode === 'all' || mode === k;
    if (want('births')) for (const p of f.graph.people) add('births', p.bornPlace, yearOf(p.born), [p.id]);
    if (want('deaths')) for (const p of f.graph.people) { if (!p.living && (p.died || p.diedPlace)) add('deaths', p.diedPlace, yearOf(p.died), [p.id]); }
    if (want('weddings')) for (const u of f.graph.unions) if (u.kind === 'marriage') add('weddings', u.place, yearOf(u.start), [u.a, u.b]);
    if (want('events')) {
      for (const e of recorded?.events ?? []) {
        if (!f.byId.has(e.person)) continue;
        const year = yearOf(e.date ?? undefined);
        if (e.place && placeBy.has(e.place) && !isNaN(year)) out.push({ kind: 'events', place: e.place, year, people: [e.person], what: eventTitle(e, tr) });
        else unplaced += 1;
      }
    }
    return { events: out.sort((a, b) => a.year - b.year), unplaced };
  }, [f, mode, placeBy, recorded, tr]);

  // How much happened at each place, of every kind and in every year: the map opens on where most of it was.
  const weight = useMemo(() => {
    const w = new Map<string, number>();
    const add = (place?: string) => { if (place && placeBy.has(place)) w.set(place, (w.get(place) ?? 0) + 1); };
    for (const p of f.graph.people) { add(p.bornPlace); if (!p.living) add(p.diedPlace); }
    for (const u of f.graph.unions) if (u.kind === 'marriage') add(u.place);
    for (const e of recorded?.events ?? []) add(e.place ?? undefined);
    return w;
  }, [f, placeBy, recorded]);

  const [y0, y1] = events.length ? [events[0].year, events[events.length - 1].year] : [0, 0];
  const [year, setYear] = useState<number | null>(null);
  const cursor = year ?? y1;
  const [playing, setPlaying] = useState(false);
  // Playback speed, remembered: ½×, 1×, 2× or 4× the base pace.
  const speedPref = usePref('atlas-speed');
  const speed = SPEEDS.includes(Number(speedPref)) ? Number(speedPref) : 1;
  const [feedOpen, setFeedOpen] = useState(false);
  // On a narrow screen the chronicle and the place list are bottom sheets that fold to their header.
  const [feedFolded, setFeedFolded] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  // After a replay reaches the end, the chronicle bows out a few seconds later, unless the reader
  // scrubs or opens it themselves meanwhile. (Its own effect: the replay's cleanup must not cancel it.)
  const finished = useRef(false);
  useEffect(() => {
    if (playing || !finished.current || year !== y1 || feedOpen) return;
    const t = window.setTimeout(() => { finished.current = false; setYear((y) => (y === y1 ? null : y)); }, 4000);
    return () => clearTimeout(t);
  }, [playing, year, y1, feedOpen]);
  const [feedLimit, setFeedLimit] = useState(300);
  const [moves, setMoves] = useState(true);
  const [heraldry, setHeraldry] = useState(false);
  const { tiles: mapTiles, osm, setBg } = useMapTiles();
  useEffect(() => { setYear(null); setPlaying(false); }, [mode, tree]);

  // Replay, paced by events rather than years: busy centuries get the time they need (15–60 s).
  const duration = Math.min(60000, Math.max(15000, events.length * 25));
  useEffect(() => {
    if (!playing || !events.length) return;
    const n = events.length;
    // Resume from the cursor: the share of events already past it.
    let past = 0;
    while (past < n && events[past].year <= cursor && cursor < y1) past++;
    const span = duration / speed;
    const start = performance.now() - (past / n) * span;
    let raf = 0;
    finished.current = false;
    const step = (t: number) => {
      const idx = Math.min(n - 1, Math.floor(((t - start) / span) * n));
      setYear(events[idx].year);
      if (idx >= n - 1) {
        setPlaying(false);
        finished.current = true;
      } else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pins: people per place up to the cursor year.
  const pins = useMemo(() => {
    const m = new Map<string, Pin>();
    for (const e of events) {
      if (e.year > cursor) break;
      const pin = m.get(e.place) ?? m.set(e.place, { place: placeBy.get(e.place)!, people: [], first: e.year, entries: [], kinds: { births: 0, deaths: 0, weddings: 0, events: 0 }, n: 0 }).get(e.place)!;
      pin.people.push(...e.people);
      pin.kinds[e.kind] += 1;
      pin.n += 1;
      for (const id of e.people) pin.entries.push({ kind: e.kind, id });
    }
    // The house most of a place's people belong to, for the heraldry view.
    for (const pin of m.values()) {
      const n = new Map<string, number>();
      for (const id of pin.people) { const h = f.byId.get(id)?.house; if (h) n.set(h, (n.get(h) ?? 0) + 1); }
      pin.house = [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [events, cursor, placeBy, f]);

  // A new place appearing during the replay gets a small tick.
  const seen = useRef(0);
  useEffect(() => {
    if (playing && pins.length > seen.current) play('tick', { pitch: 1 + Math.min(pins.length, 30) / 60 });
    seen.current = pins.length;
  }, [pins.length, playing]);

  // Moves: from the mother's (else father's) birthplace to the child's, one arc per pair of places.
  const arcs = useMemo(() => {
    if ((mode !== 'births' && mode !== 'all') || !moves) return [];
    const m = new Map<string, Arc>();
    for (const p of f.graph.people) {
      if (!p.bornPlace || yearOf(p.born) > cursor) continue;
      // The mother's birthplace when known, else the father's; no move when the child was born there too.
      const ps = parents(f, p.id).map((id) => f.byId.get(id)!).filter((q) => q?.bornPlace);
      const from = (ps.find((q) => q.sex === 'f') ?? ps[0])?.bornPlace;
      if (!from || from === p.bornPlace || !placeBy.has(from) || !placeBy.has(p.bornPlace)) continue;
      // Either direction is the same road: one arc, drawn the same way whichever came first.
      const [a, b] = from < p.bornPlace ? [from, p.bornPlace] : [p.bornPlace, from];
      const k = `${a}↔${b}`;
      const arc = m.get(k) ?? m.set(k, { from: placeBy.get(a)!, to: placeBy.get(b)!, n: 0 }).get(k)!;
      arc.n++;
    }
    // With many roads, only the busiest: a web of one-off arcs says nothing.
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 40);
  }, [f, mode, moves, cursor, placeBy]);

  // The chronicle: the latest events up to the cursor, newest first. A year with more than three
  // events becomes one summary line, so a busy century stays readable.
  const upto = useMemo(() => {
    let hi = events.length;
    for (let lo = 0; lo < hi; ) { const mid = (lo + hi) >> 1; if (events[mid].year <= cursor) lo = mid + 1; else hi = mid; }
    return hi;
  }, [events, cursor]);
  const feed = useMemo(() => {
    const rows: FeedRow[] = [];
    let k = upto - 1;
    while (k >= 0 && rows.length < feedLimit) {
      const yr = events[k].year;
      let a = k;
      while (a > 0 && events[a - 1].year === yr) a--;
      const year = events.slice(a, k + 1);
      if (year.length > 3) rows.push({ year: yr, summary: year });
      else for (const e of [...year].reverse()) if (rows.length < feedLimit) rows.push({ year: yr, event: e });
      k = a - 1;
    }
    return { rows, more: k >= 0 };
  }, [events, upto, feedLimit]);
  const showFeed = (feedOpen || playing || year !== null) && feed.rows.length > 0;
  // A chronicle opened by a new replay starts unfolded.
  useEffect(() => { if (showFeed) setFeedFolded(false); }, [showFeed]);

  const togglePlay = () => {
    if (!events.length) return;
    if (cursor >= y1 && !playing) setYear(y0);
    setPlaying((p) => !p);
  };
  const scrub = (v: number) => { setPlaying(false); finished.current = false; setYear(v >= y1 ? null : v); };
  const closeFeed = () => { setPlaying(false); setYear(null); setFeedOpen(false); };

  // Keys: space plays and pauses, arrows step to the previous or next year with an event.
  const stepTo = (dir: -1 | 1) => {
    setPlaying(false);
    finished.current = false;
    if (!events.length) return;
    const target = dir > 0 ? events.find((e) => e.year > cursor)?.year : [...events].reverse().find((e) => e.year < cursor)?.year;
    if (target !== undefined) setYear(target >= y1 ? y1 : target);
  };
  usePageHotkey('Space', togglePlay);
  usePageHotkey('ArrowRight', () => stepTo(1));
  usePageHotkey('ArrowLeft', () => stepTo(-1));
  // Places touched in the last few years of the replay pulse on the map (every event in that window).
  const recent = useMemo(() => {
    if (!playing) return new Set<string>();
    const window = Math.max(1, Math.round((y1 - y0) / 60));
    const out = new Set<string>();
    for (let k = upto - 1; k >= 0 && events[k].year > cursor - window; k--) out.add(events[k].place);
    return out;
  }, [playing, events, upto, cursor, y0, y1]);

  const selected = search.place ? pins.find((p) => p.place.name === search.place) : undefined;
  const total = mode === 'weddings' ? new Set(pins.flatMap((p) => p.people)).size : pins.reduce((n, p) => n + p.n, 0);
  const select = (name?: string) => {
    if (name) play('tick');
    navigate({ search: (s) => ({ ...s, place: name }), replace: true });
  };

  // What the panels leave free of the map, measured from their real boxes. Offsets, not client
  // rects: the panels' entrance animations use transforms, which must not move the map.
  const atlasEl = useRef<HTMLDivElement>(null);
  const sideEl = useRef<HTMLElement>(null);
  const timeBar = useRef<HTMLDivElement>(null);
  const feedEl = useRef<HTMLElement>(null);
  const [free, setFree] = useState<Free>({ l: 340, t: 0, r: 0, b: 100 });
  const measure = useCallback(() => {
    const a = atlasEl.current;
    if (!a) return;
    const W = a.clientWidth, H = a.clientHeight;
    const shown = (e: HTMLElement | null): e is HTMLElement => !!e && e.offsetParent !== null;
    const side = sideEl.current, bar = timeBar.current, feed = feedEl.current;
    let next: Free;
    if (window.matchMedia(NARROW).matches) {
      // Bottom sheets: the time bar rides on whichever sheet is showing; the map is what is above it.
      const sheet = shown(feed) ? feed : shown(side) ? side : null;
      a.style.setProperty('--sheet-h', `${sheet ? sheet.offsetHeight : 0}px`);
      const top = shown(bar) ? bar.offsetTop : sheet ? sheet.offsetTop : H;
      next = { l: 0, t: 0, r: 0, b: Math.max(0, H - top) };
    } else {
      a.style.removeProperty('--sheet-h');
      next = {
        l: shown(side) ? side.offsetLeft + side.offsetWidth : 0,
        t: 0,
        r: shown(feed) ? Math.max(0, W - feed.offsetLeft) : 0,
        b: shown(bar) ? Math.max(0, H - bar.offsetTop) : 0,
      };
    }
    setFree((p) => (p.l === next.l && p.t === next.t && p.r === next.r && p.b === next.b ? p : next));
  }, []);
  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    for (const el of [atlasEl.current, sideEl.current, timeBar.current, feedEl.current]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [measure, showFeed, feedFolded, listOpen, narrow, events.length > 0, !!selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const ticks = useMemo(() => eraTicks(y0, y1), [y0, y1]);
  const what: Key = mode === 'all' ? 'atlas.what_all' : mode === 'weddings' ? 'atlas.what_weddings' : mode === 'births' ? 'atlas.what_births' : mode === 'events' ? 'events.atlas.what' : 'atlas.what_deaths';
  const countText = `${tr('atlas.count_text', { total, what: tr(what), places: tr('atlas.places_n', { count: pins.length }) })}${cursor < y1 ? tr('atlas.by_year', { year: cursor }) : ''}`;

  return (
    <div className={`atlas${showFeed ? ' feed-on' : ''}${listOpen ? ' list-open' : ''}${feedFolded ? ' feed-folded' : ''}${osm ? ' osm-on' : ''}`} ref={atlasEl}>
      <aside className="atlas-side panel" ref={sideEl} aria-label={tr('atlas.places')}>
        {/* On a narrow screen: the sheet's handle, folding the list away to show the map. */}
        <button className="atlas-handle" data-tour="atlas-handle" aria-expanded={listOpen} onClick={() => setListOpen((o) => !o)}>
          <span className="atlas-grip" aria-hidden />
          <span className="atlas-handle-text">
            <b className="display">{tr('atlas.title')}</b>
            <span className="subtle">{tr('atlas.places_n', { count: pins.length })}{cursor < y1 ? tr('atlas.by_year', { year: cursor }) : ''}</span>
          </span>
          <span className="atlas-handle-act">
            {listOpen ? <><MapIcon size={16} aria-hidden /> {tr('atlas.show_map')}</> : <><List size={16} aria-hidden /> {tr('atlas.show_list')}</>}
          </span>
        </button>
        <div className="atlas-head">
          <PageHeader title={tr('atlas.title')} subtitle={<>{countText}{unplaced > 0 && <span className="subtle"> · {tr('atlas.unplaced', { count: unplaced })}</span>}</>} />
        </div>
        <div className="atlas-seg" role="group" aria-label={tr('atlas.events_shown')}>
          {MODES.map((m) => (
            <button key={m.id} className="atlas-seg-btn" aria-pressed={mode === m.id} onClick={() => navigate({ search: { mode: m.id }, replace: true })}>
              {m.icon ? <GameIcon name={m.icon} size={15} /> : <Layers size={15} aria-hidden />} <span>{tr(m.label)}</span>
            </button>
          ))}
        </div>
        <div className="atlas-side-body">
          {selected ? (
            <PlaceDetail pin={selected} f={f} tree={tree} mode={mode} onBack={() => select(undefined)} />
          ) : pins.length === 0 ? (
            <p className="atlas-empty muted">{events.length === 0 ? tr('atlas.none_yet') : tr('atlas.nothing_by', { year: cursor })}</p>
          ) : (
            <ol className="atlas-places">
              {pins.map((p, i) => (
                <li key={p.place.name}>
                  <button onClick={() => select(p.place.name)}>
                    <span className="atlas-rank subtle">{i + 1}</span>
                    <span className="atlas-place-name">
                      <span className="atlas-place-text">{p.place.name}</span>
                      {mode === 'all' && (
                        <small className="atlas-kinds">
                          {KINDS.filter((k) => p.kinds[k]).map((k) => (
                            <span key={k} className={`k-${k}`} title={tr(KIND_COUNT[k], { count: p.kinds[k] })}>
                              <GameIcon name={ICON[k]} size={11} />{p.kinds[k]}
                            </span>
                          ))}
                        </small>
                      )}
                    </span>
                    <span className="atlas-bar" aria-hidden><i style={{ width: `${(p.n / (pins[0]?.n || 1)) * 100}%` }} /></span>
                    <b>{p.n}</b>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </aside>

      <div className="atlas-map">
        <WorldMap
          places={f.graph.places}
          weight={weight}
          pins={pins}
          arcs={arcs}
          selected={search.place}
          onSelect={select}
          rings={mode === 'all' && !heraldry}
          heraldry={heraldry ? f.house : null}
          recent={recent}
          playing={playing}
          free={free}
          mode={mode}
          mapTiles={osm ? mapTiles : null}
        />
      </div>

      {events.length > 0 && (
        <div className="atlas-time panel" ref={timeBar} role="group" aria-label={tr('atlas.time')}>
          <button className="btn primary atlas-play" onClick={togglePlay} aria-label={playing ? tr('atlas.pause_replay') : tr('atlas.replay')} title={playing ? tr('atlas.pause_key') : tr('atlas.replay_key')}>
            {playing ? <Pause size={18} fill="currentColor" strokeWidth={1.5} aria-hidden /> : <Play size={18} fill="currentColor" strokeWidth={1.5} aria-hidden />}
          </button>
          <span className="atlas-year display" aria-hidden>{cursor}</span>
          <Range className="atlas-range" value={cursor} onChange={scrub} min={y0} max={y1} ticks={ticks} aria-label={tr('atlas.year')} format={(v) => String(v)} />
          <div className="atlas-tools">
            <button
              className="btn atlas-tool"
              onClick={() => setPref('atlas-speed', String(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]))}
              aria-label={tr('atlas.speed_aria', { speed: speedLabel(speed) })}
              title={tr('atlas.speed_title')}
            >
              <Gauge size={16} aria-hidden /> <span className="atlas-speed">{speedLabel(speed)}</span>
            </button>
            <button className="btn atlas-tool" aria-pressed={showFeed} onClick={() => (showFeed ? closeFeed() : setFeedOpen(true))} aria-label={tr('atlas.chronicle')} title={tr('atlas.chronicle_title')}>
              <ScrollText size={16} aria-hidden /> <span className="tb-label">{tr('atlas.chronicle')}</span>
            </button>
            <button className="btn atlas-tool" aria-pressed={heraldry} onClick={() => { if (!heraldry) play('seal'); setHeraldry((h) => !h); }} aria-label={tr('atlas.arms')} title={tr('atlas.arms_title')}>
              <Shield size={16} aria-hidden /> <span className="tb-label">{tr('atlas.arms')}</span>
            </button>
            {(mode === 'births' || mode === 'all') && (
              <button className="btn atlas-tool" aria-pressed={moves} onClick={() => setMoves((m) => !m)} aria-label={tr('atlas.moves')} title={tr('atlas.moves_title')}>
                <RouteIcon size={16} aria-hidden /> <span className="tb-label">{tr('atlas.moves')}</span>
              </button>
            )}
            {mapTiles && (
              <button
                className="btn atlas-tool"
                aria-pressed={osm}
                onClick={() => setBg(osm ? 'offline' : 'osm')}
                aria-label={tr('atlas.osm')}
                title={mapTiles.osm ? tr('atlas.osm_title') : tr('atlas.osm_custom_title', { host: mapTiles.host })}
              >
                <MapIcon size={16} aria-hidden /> <span className="tb-label">{tr('atlas.osm')}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {showFeed && (
        <Chronicle
          ref={feedEl}
          rows={feed.rows}
          more={feed.more}
          onMore={() => setFeedLimit((l) => l + 300)}
          cursor={cursor}
          playing={playing}
          f={f}
          tree={tree}
          heraldry={heraldry}
          onSelect={select}
          onClose={closeFeed}
          folded={feedFolded}
          onFold={() => setFeedFolded((x) => !x)}
        />
      )}
    </div>
  );
}

function PlaceDetail({ pin, f, tree, mode, onBack }: { pin: Pin; f: ReturnType<typeof useFamily>; tree: string; mode: Mode; onBack: () => void }) {
  const tr = useT();
  const WHAT: Record<Kind, Key> = { births: 'atlas.born_here', deaths: 'atlas.died_here', weddings: 'atlas.married_here', events: 'events.atlas.here' };
  const groups = KINDS.filter((k) => mode === 'all' || mode === k)
    .map((k) => [k, [...new Set(pin.entries.filter((e) => e.kind === k).map((e) => e.id))].map((id) => f.byId.get(id)).filter((p): p is GPerson => !!p)] as const)
    .filter(([, ps]) => ps.length);
  const house = pin.house ? f.house.get(pin.house) : undefined;
  return (
    <div className="atlas-detail">
      <button className="btn ghost atlas-back" onClick={onBack}><ArrowLeft size={16} aria-hidden /> {tr('atlas.all_places')}</button>
      <div className="ui-card atlas-place-card">
        {house ? (
          <Link className="atlas-place-mark" to="/$tree/house/$house" params={{ tree, house: house.id }} title={tr('atlas.open_house', { name: house.name })} aria-label={tr('atlas.open_house', { name: house.name })}>
            <Arms arms={house.arms} size={34} />
          </Link>
        ) : (
          <span className="atlas-place-mark" aria-hidden><PlaceToken size={38} /></span>
        )}
        <div>
          <h2 className="display">{pin.place.name}</h2>
          <p className="muted">{tr('atlas.first_recorded', { year: pin.first })}{house ? <> · {tr('atlas.mostly')} <Link className="atlas-house" to="/$tree/house/$house" params={{ tree, house: house.id }}>{house.name}</Link></> : null}</p>
          <p className="atlas-place-kinds">
            {KINDS.filter((k) => pin.kinds[k]).map((k) => (
              <span key={k} className={`k-${k}`}><GameIcon name={ICON[k]} size={13} /> {tr(KIND_COUNT[k], { count: pin.kinds[k] })}</span>
            ))}
          </p>
        </div>
      </div>
      {groups.map(([k, people]) => (
        <section key={k}>
          <h3 className={`rule k-${k}`}><GameIcon name={ICON[k]} size={14} /> {tr(WHAT[k])} <span className="subtle">{people.length}</span></h3>
          <ul>
            {people.map((p) => (
              <li key={p.id}>
                <Link to="/$tree" params={{ tree }} search={{ focus: p.id }}>
                  <Portrait person={p} tree={tree} size={40} />
                  <span>
                    <b className="atlas-name">{displayName(p, f)}</b>
                    <small className="muted">{lifespan(p, tr.locale)}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A place with no ruling house: a tower on a roundel, in the map's own colours. */
function PlaceToken({ size }: { size: number }) {
  return (
    <svg className="place-token" width={size} height={size} viewBox="-20 -20 40 40" aria-hidden>
      <TokenBody r={18} />
    </svg>
  );
}
function TokenBody({ r, stroke = 1.5 }: { r: number; stroke?: number }) {
  return (
    <g className="token">
      <circle r={r} className="token-disc" style={{ strokeWidth: stroke }} />
      <circle r={r * 0.82} className="token-inner" style={{ strokeWidth: stroke * 0.5 }} />
      <g transform={`translate(${-r * 0.6},${-r * 0.62})`} className="token-ink">
        <GameIcon name="tower-flag" size={r * 1.2} />
      </g>
    </g>
  );
}

// ---------- the map ----------

type World = { land: GeoPermissibleObjects; borders: GeoPermissibleObjects };
let worldCache: Promise<World> | null = null;
// Only the browser draws it (in an effect), so the server's bundle leaves the map out.
const loadWorld = () =>
  (worldCache ??= (import.meta.env.SSR ? new Promise<never>(() => {}) : import('world-atlas/countries-110m.json')).then((m) => {
    const topo = (m as { default?: unknown }).default ?? m;
    const t = topo as Parameters<typeof feature>[0] & { objects: { countries: Parameters<typeof feature>[1]; land?: unknown } };
    return { land: feature(t, t.objects.countries) as GeoPermissibleObjects, borders: mesh(t, t.objects.countries as never, (a, b) => a !== b) as GeoPermissibleObjects };
  }));

type Cam = { x: number; y: number; k: number };
type Box = [number, number, number, number];
type Label = { dx: number; dy: number; anchor: 'middle' | 'start' | 'end' };
const LABEL_PX = 13;

// Label widths from the real display font, cached per font and name.
let measureCtx: CanvasRenderingContext2D | null | undefined;
const widthCache = new Map<string, number>();
function textWidth(text: string, font: string) {
  if (typeof document === 'undefined') return text.length * 7.6;
  const key = `${font}|${text}`;
  let w = widthCache.get(key);
  if (w === undefined) {
    measureCtx ??= document.createElement('canvas').getContext('2d');
    if (!measureCtx) return text.length * 7.6;
    measureCtx.font = font;
    w = measureCtx.measureText(text).width;
    widthCache.set(key, w);
  }
  return w;
}

/** The projection works in a fixed 1000-unit frame; the camera maps it onto the screen. */
const FRAME = 1000;

/**
 * The places that hold most of what happened: nearest first from the weighted middle of all events,
 * until 80% of the events are in. Far-flung outliers (an emigrant's grave, one wedding abroad) are
 * left for the "show all" view, so the busy heartland is not a pile of bubbles at world scale.
 */
function corePlaces(places: Place[], weight: Map<string, number>): Place[] {
  const used = places.filter((p) => (weight.get(p.name) ?? 0) > 0);
  const total = used.reduce((s, p) => s + weight.get(p.name)!, 0);
  if (used.length < 4 || !total) return places;
  const median = (key: 'lng' | 'lat') => {
    const sorted = [...used].sort((a, b) => a[key] - b[key]);
    let acc = 0;
    for (const p of sorted) if ((acc += weight.get(p.name)!) >= total / 2) return p[key];
    return sorted[sorted.length - 1][key];
  };
  const mx = median('lng'), my = median('lat');
  const dist = (p: Place) => Math.hypot((p.lng - mx) * Math.cos((p.lat * Math.PI) / 180), p.lat - my);
  const byDist = [...used].sort((a, b) => dist(a) - dist(b));
  let acc = 0, cut = Infinity;
  for (const p of byDist) if ((acc += weight.get(p.name)!) >= total * 0.8) { cut = dist(p); break; }
  // Everything as close as the place that crossed 80% belongs, with a little slack for neighbours.
  const core = byDist.filter((p) => dist(p) <= cut * 1.15 + 1);
  return core.length >= 2 ? core : places;
}

function WorldMap({ places, weight, pins, arcs, selected, onSelect, rings, heraldry, recent, playing, free, mode, mapTiles }: {
  recent: ReadonlySet<string>;
  places: Place[];
  /** Events per place, all kinds and years: the opening view frames the busiest 80%. */
  weight: Map<string, number>;
  pins: Pin[];
  rings: boolean;
  /** When set, pins are drawn as the arms of each place's main house. */
  heraldry: Map<string, House> | null;
  arcs: Arc[];
  selected?: string;
  onSelect: (name?: string) => void;
  playing: boolean;
  free: Free;
  mode: Mode;
  /** Non-null when the reader chose the OpenStreetMap / raster tile background. */
  mapTiles: MapTileConfig | null;
}) {
  const osm = !!mapTiles;
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1100, h: 800, measured: false });
  const [world, setWorld] = useState<World | null>(null);
  const theme = useThemeAttr();
  const [fontsReady, setFontsReady] = useState(0);
  useEffect(() => { loadWorld().then(setWorld); }, []);
  useEffect(() => { document.fonts?.ready.then(() => { widthCache.clear(); setFontsReady((n) => n + 1); }); }, [theme]);
  useLayoutEffect(() => {
    const el = host.current!;
    const read = () => setSize((s) => (s.measured && s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight, measured: true }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The projection, fitted to the family's places in a fixed frame (screen fitting is the camera's job).
  // Natural Earth for the offline vector map; Web Mercator in the same FRAME for slippy map tiles.
  const { projection, bounds, coreBounds, beyond } = useMemo(() => {
    const p = osm
      ? geoMercator().scale(FRAME / (2 * Math.PI)).translate([FRAME / 2, FRAME / 2])
      : geoNaturalEarth1();
    const pts = places.map((pl) => [pl.lng, pl.lat]);
    if (!pts.length) {
      if (osm) {
        const b: [[number, number], [number, number]] = [[0, 120], [FRAME, FRAME - 120]];
        return { projection: p, bounds: b, coreBounds: b, beyond: new Set<string>() };
      }
      p.fitSize([FRAME, FRAME / 2], { type: 'Sphere' });
      const b = geoPath(p).bounds({ type: 'Sphere' });
      return { projection: p, bounds: b, coreBounds: b, beyond: new Set<string>() };
    }
    // Every place, each with a little neighbourhood (clamped to the globe) so a tight cluster is not over-zoomed.
    const clampLng = (x: number) => Math.max(-179.9, Math.min(179.9, x));
    const clampLat = (y: number) => Math.max(-85, Math.min(85, y));
    const around = (ps: Place[]) => ({ type: 'MultiPoint' as const, coordinates: ps.flatMap((pl) => [[clampLng(pl.lng - 2.5), clampLat(pl.lat - 2)], [clampLng(pl.lng + 2.5), clampLat(pl.lat + 2)]]) });
    const shape = around(places);
    if (!osm) p.fitExtent([[0, 0], [FRAME, FRAME]], shape);
    const bounds = geoPath(p).bounds(shape);
    const core = corePlaces(places, weight);
    const beyond = new Set(places.filter((pl) => (weight.get(pl.name) ?? 0) > 0 && !core.includes(pl)).map((pl) => pl.name));
    return { projection: p, bounds, coreBounds: beyond.size ? geoPath(p).bounds(around(core)) : bounds, beyond };
  }, [places, weight, osm]);
  // The opening view frames where most of the family was ('core'); the reader can widen it to every place.
  const [scope, setScope] = useState<'core' | 'all'>('core');
  const [handled, setHandled] = useState(false);
  const path = useMemo(() => geoPath(projection), [projection]);
  const paths = useMemo(
    () => (world ? { land: path(world.land) ?? '', borders: path(world.borders) ?? '', grid: path(geoGraticule10()) ?? '', sphere: path({ type: 'Sphere' }) ?? '' } : null),
    [world, path],
  );

  // The camera that fits every place into the free rectangle, with room for pins and their labels.
  const fit = useCallback((sz: { w: number; h: number }, fr: Free, which: 'core' | 'all' = scope): Cam => {
    const fw = Math.max(80, sz.w - fr.l - fr.r), fh = Math.max(80, sz.h - fr.t - fr.b);
    const [[x0, y0], [x1, y1]] = which === 'core' ? coreBounds : bounds;
    const padX = Math.min(70, fw * 0.12), padTop = Math.min(56, fh * 0.14), padBottom = Math.min(30, fh * 0.08);
    const k = Math.max(0.05, Math.min((fw - padX * 2) / Math.max(1, x1 - x0), (fh - padTop - padBottom) / Math.max(1, y1 - y0)));
    return { k, x: fr.l + fw / 2 - ((x0 + x1) / 2) * k, y: fr.t + padTop + (fh - padTop - padBottom) / 2 - ((y0 + y1) / 2) * k };
  }, [bounds, coreBounds, scope]);

  const [cam, setCamState] = useState<Cam>(() => fit({ w: 1100, h: 800 }, free));
  const camRef = useRef(cam);
  const goal = useRef<Cam | null>(null);
  const anim = useRef(0);
  const touched = useRef(false);
  /** The reader moved the map themselves: the scope hint has done its job. */
  const touch = () => { touched.current = true; setHandled(true); };
  const kFit = useRef(cam.k);
  // Zooming out stops a little beyond the view of every place; zooming in reaches street level on OSM tiles.
  const kMin = useRef(cam.k * 0.5);
  const kMax = useRef(cam.k * 14);
  const setCam = (c: Cam) => { camRef.current = c; setCamState(c); };
  const stop = () => { cancelAnimationFrame(anim.current); goal.current = null; };
  /** Move the camera smoothly (or at once, for reduced motion). */
  const glide = (to: Cam, ms = 520) => {
    cancelAnimationFrame(anim.current);
    goal.current = to;
    if (reducedMotion()) { setCam(to); goal.current = null; return; }
    const from = camRef.current, t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      setCam({ k: from.k * Math.pow(to.k / from.k, e), x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
      if (p < 1) anim.current = requestAnimationFrame(step);
      else goal.current = null;
    };
    anim.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  // When the window or the free rectangle changes: an untouched map refits; a map the reader has
  // panned or zoomed keeps showing the same things, moved (and scaled) into the new free area.
  const prev = useRef<{ size: typeof size; free: Free; projection: typeof projection; places: Place[] } | null>(null);
  useLayoutEffect(() => {
    const was = prev.current;
    prev.current = { size, free, projection, places };
    if (!size.measured) return;
    const target = fit(size, free);
    const core = fit(size, free, 'core');
    kFit.current = core.k;
    kMin.current = Math.min(core.k * 0.5, fit(size, free, 'all').k * 0.8);
    kMax.current = mapTiles ? Math.max(core.k * 14, maxTileScale(FRAME, mapTiles.maxZoom)) : core.k * 14;
    if (!was || !was.size.measured || was.projection !== projection) {
      // Toggling Offline ↔ OpenStreetMap on the same family keeps the panned centre and scale.
      if (was && was.size.measured && was.places === places && touched.current) {
        const c = goal.current ?? camRef.current;
        const fw = size.w - free.l - free.r, fh = size.h - free.t - free.b;
        const cx = free.l + fw / 2, cy = free.t + fh / 2;
        const sample = Math.min(fw / 4, 100);
        const center = was.projection.invert?.([(cx - c.x) / c.k, (cy - c.y) / c.k]);
        const leftPt = was.projection.invert?.([(cx - sample - c.x) / c.k, (cy - c.y) / c.k]);
        const rightPt = was.projection.invert?.([(cx + sample - c.x) / c.k, (cy - c.y) / c.k]);
        const nextCenter = center && projection(center);
        const nextL = leftPt && projection(leftPt);
        const nextR = rightPt && projection(rightPt);
        if (nextCenter && nextL && nextR) {
          const nextDist = Math.abs(nextR[0] - nextL[0]);
          const k = nextDist > 0.001 ? Math.min(kMax.current, Math.max(kMin.current, (sample * 2) / nextDist)) : target.k;
          stop();
          setCam({ k, x: cx - nextCenter[0] * k, y: cy - nextCenter[1] * k });
          return;
        }
      }
      touched.current = false;
      setHandled(false);
      stop();
      setCam(target);
      return;
    }
    const resized = was.size.w !== size.w || was.size.h !== size.h;
    if (!touched.current) return resized ? (stop(), setCam(target)) : glide(target);
    const c = goal.current ?? camRef.current;
    const ow = was.size.w - was.free.l - was.free.r, oh = was.size.h - was.free.t - was.free.b;
    const nw = size.w - free.l - free.r, nh = size.h - free.t - free.b;
    const rw = nw / Math.max(1, ow), rh = nh / Math.max(1, oh);
    // Growing on both sides zooms in by the larger gain; any shrink zooms out by the larger loss.
    const s = resized ? 1 : rw >= 1 && rh >= 1 ? Math.max(rw, rh) : Math.min(rw, rh);
    const wx = (was.free.l + ow / 2 - c.x) / c.k, wy = (was.free.t + oh / 2 - c.y) / c.k;
    const k = c.k * s;
    const to = { k, x: free.l + nw / 2 - wx * k, y: free.t + nh / 2 - wy * k };
    if (resized) { stop(); setCam(to); } else glide(to);
  }, [size, free, projection]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Widen to every place, or back to where most of the family lived. */
  const showScope = (to: 'core' | 'all') => {
    setScope(to);
    touched.current = false;
    setHandled(false);
    glide(fit(size, free, to));
  };

  // Choosing a place brings it to the middle of the free map area, close enough to read its neighbours.
  // Only on a new choice: a resize keeps whatever panning happened since.
  const centred = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (centred.current === selected) return;
    centred.current = selected;
    const pin = selected && places.find((p) => p.name === selected);
    const xy = pin && projection([pin.lng, pin.lat]);
    if (!xy) return;
    touch();
    const c = goal.current ?? camRef.current;
    const k = Math.max(c.k, kFit.current * 2.5);
    const fw = size.w - free.l - free.r, fh = size.h - free.t - free.b;
    glide({ k, x: free.l + fw / 2 - xy[0] * k, y: free.t + fh / 2 - xy[1] * k });
  }, [selected, projection]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pan and zoom.
  const drag = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(0);
  const zoomBy = (factor: number, sx: number, sy: number) => {
    stop();
    touch();
    const c = camRef.current;
    const k = Math.min(kMax.current, Math.max(kMin.current, c.k * factor));
    const f = k / c.k;
    setCam({ k, x: sx - (sx - c.x) * f, y: sy - (sy - c.y) * f });
  };
  useEffect(() => {
    const el = host.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Two fingers pinch.
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);

  const max = Math.max(1, ...pins.map((p) => p.n));
  const screenR = (n: number) => 5 + Math.sqrt(n / max) * 18;

  // Labels: a collision pass in screen space. Every pin's body (dot and ring, or shield and its
  // count) is an obstacle. Busiest place first (the selected one before all), each label tries
  // above, below, right, then left of its pin, and must stay inside the free part of the map.
  const labelled = useMemo(() => {
    // Measured text: only after mounting, so the server and the hydrating client draw the same (no labels).
    if (!size.measured) return new Map<string, Label>();
    const hit = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    const inside: Box = [free.l + 6, free.t + 6, size.w - free.r - 6, size.h - free.b - 6];
    const within = (b: Box) => b[0] >= inside[0] && b[1] >= inside[1] && b[2] <= inside[2] && b[3] <= inside[3];
    const fontFamily = typeof document === 'undefined' ? 'serif' : getComputedStyle(document.documentElement).getPropertyValue('--font-title') || 'serif';
    const font = `600 ${LABEL_PX}px ${fontFamily}`;
    type Item = { name: string; body: Box | null; x: number; y: number; r: number };
    const items = pins.flatMap((p): Item[] => {
      const xy = projection([p.place.lng, p.place.lat]);
      if (!xy) return [];
      const x = xy[0] * cam.k + cam.x, y = xy[1] * cam.k + cam.y;
      const r = screenR(p.n);
      if (x < inside[0] || x > inside[2] || y < inside[1] || y > inside[3]) return [{ name: p.place.name, body: null, x, y, r }];
      const ring = rings ? 5 : 1.5;
      const token = heraldry && !(p.house && heraldry.get(p.house));
      let body: Box;
      if (!heraldry || token) body = [x - r - ring, y - r - ring, x + r + ring, y + r + ring];
      else {
        // The shield, and its count underneath when one is drawn.
        const foot = y + r * 1.32 + (p.n > 1 && r > 11 ? 14 : 0);
        body = [x - r * 1.1, y - r * 1.32, x + r * 1.1, foot];
      }
      if (token && p.n > 1 && r > 11) body[3] += 14;
      return [{ name: p.place.name, body, x, y, r }];
    });
    const bodies = items.flatMap((q) => (q.body ? [{ box: q.body, small: q.r < 10 }] : []));
    const labels: Box[] = [];
    const out = new Map<string, Label>();
    const order = [...items].sort((a, b) => (a.name === selected ? -1 : b.name === selected ? 1 : 0));
    order.forEach((q, rank) => {
      if (!q.body) return;
      const body = q.body;
      const w = textWidth(q.name, font) + 4, h = LABEL_PX + 4;
      // Baseline offsets: a 13px label's box runs from 12px above its baseline to 4px below.
      const cands: { box: Box; label: Label }[] = [
        { box: [q.x - w / 2, body[1] - 3 - h, q.x + w / 2, body[1] - 3], label: { dx: 0, dy: body[1] - 3 - 4 - q.y, anchor: 'middle' } },
        { box: [q.x - w / 2, body[3] + 2, q.x + w / 2, body[3] + 2 + h], label: { dx: 0, dy: body[3] + 2 + 12 - q.y, anchor: 'middle' } },
        { box: [body[2] + 4, q.y - h / 2, body[2] + 4 + w, q.y + h / 2], label: { dx: body[2] + 6 - q.x, dy: 4.5, anchor: 'start' } },
        { box: [body[0] - 4 - w, q.y - h / 2, body[0] - 4, q.y + h / 2], label: { dx: body[0] - 6 - q.x, dy: 4.5, anchor: 'end' } },
      ];
      const freeOf = (b: Box, strict: boolean) =>
        within(b) && !labels.some((o) => hit(b, o)) && !bodies.some((o) => hit(b, o.box) && (strict || o.box === body || !o.small));
      // The selected and the three busiest places may cover a small pin when nothing else is free.
      const vip = q.name === selected || rank < 3;
      const spot = cands.find((c) => freeOf(c.box, true)) ?? (vip ? cands.find((c) => freeOf(c.box, false)) : undefined);
      if (!spot) return;
      labels.push(spot.box);
      out.set(q.name, spot.label);
    });
    return out;
  }, [pins, projection, cam, max, selected, heraldry, rings, free, size, theme, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const tr = useT();
  const kindWord = tr(mode === 'all' ? 'atlas.kindword.all' : mode === 'births' ? 'atlas.kindword.births' : mode === 'deaths' ? 'atlas.kindword.deaths' : mode === 'events' ? 'events.atlas.kindword' : 'atlas.kindword.weddings');
  const arcMax = Math.max(1, ...arcs.map((a) => a.n));
  // Screen-constant pin sizes: zooming in spreads places apart instead of inflating them.
  const radius = (n: number) => screenR(n) / cam.k;
  return (
    <div
      ref={host}
      className="atlas-canvas"
      onPointerDown={(e) => {
        // A pin, or a button drawn over the map ("Show all"), is not the start of a drag: capturing the pointer here would
        // send its click to the map instead, so the button would do nothing.
        if ((e.target as Element).closest('.pin, button, a')) return;
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.current.size === 2) {
          const [a, b] = [...touches.current.values()];
          pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
          drag.current = null;
        } else {
          stop();
          drag.current = { x: e.clientX, y: e.clientY };
          moved.current = 0;
        }
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.current.size === 2 && pinch.current) {
          const [a, b] = [...touches.current.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const r = host.current!.getBoundingClientRect();
          zoomBy(d / pinch.current, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
          pinch.current = d;
          moved.current = 99;
          return;
        }
        const d = drag.current;
        if (!d) return;
        moved.current += Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y);
        if (moved.current > 3 && !touched.current) touch();
        const c = camRef.current;
        setCam({ ...c, x: c.x + e.clientX - d.x, y: c.y + e.clientY - d.y });
        drag.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        touches.current.delete(e.pointerId);
        if (touches.current.size < 2) pinch.current = null;
        if (drag.current && moved.current < 4 && selected) onSelect(undefined);
        drag.current = null;
      }}
      onPointerCancel={(e) => { touches.current.delete(e.pointerId); pinch.current = null; drag.current = null; }}
    >
      {osm && mapTiles && size.measured && (
        <MapTiles
          config={mapTiles}
          viewport={{ width: size.w, height: size.h, worldSize: FRAME * cam.k, originX: cam.x, originY: cam.y }}
        />
      )}
      <svg width={size.w} height={size.h} role="group" aria-label={tr('atlas.map_label')}>
        <defs>
          <radialGradient id="sea-glow" cx="50%" cy="45%" r="75%">
            <stop offset="0%" className="sea-hi" />
            <stop offset="100%" className="sea-lo" />
          </radialGradient>
          {/* Night's land: a faint stipple, so the coast reads against the dark sea. */}
          <pattern id="land-stipple" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform={`scale(${1 / cam.k})`}>
            <circle cx="1.5" cy="1.5" r="0.7" className="stipple-dot" />
            <circle cx="4.5" cy="4.5" r="0.55" className="stipple-dot" />
          </pattern>
        </defs>
        {!osm && <rect width={size.w} height={size.h} fill="url(#sea-glow)" />}
        <g transform={`translate(${cam.x},${cam.y}) scale(${cam.k})`}>
          {!osm && paths ? (
            <>
              <path d={paths.grid} className="graticule" />
              <path d={paths.land} className="land" />
              <path d={paths.land} className="land-stipple" fill="url(#land-stipple)" />
              <path d={paths.borders} className="borders" />
            </>
          ) : null}
          <g className={`arcs${playing ? ' flowing' : ''}`}>
            {arcs.map((a) => {
              const p0 = projection([a.from.lng, a.from.lat]), p1 = projection([a.to.lng, a.to.lat]);
              if (!p0 || !p1) return null;
              const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
              const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
              const bend = 0.2;
              const w = 1 + 4 * Math.sqrt(a.n / arcMax);
              return (
                <path
                  key={`${a.from.name}↔${a.to.name}`}
                  className="arc"
                  d={`M${p0[0]},${p0[1]}Q${mx - dy * bend},${my + dx * bend} ${p1[0]},${p1[1]}`}
                  style={{ strokeWidth: w / cam.k, strokeDasharray: `${6 / cam.k} ${5 / cam.k}` }}
                >
                  <title>{tr('atlas.move_title', { from: a.from.name, to: a.to.name, count: a.n })}</title>
                </path>
              );
            })}
          </g>
          {/* Stable order (first appearance): reordering would move DOM nodes and restart their animation. */}
          {[...pins].sort((a, b) => a.first - b.first || compareText(tr.locale)(a.place.name, b.place.name)).map((p) => {
            const xy = projection([p.place.lng, p.place.lat]);
            if (!xy) return null;
            const r = radius(p.n);
            const on = selected === p.place.name;
            const arms = heraldry && p.house ? heraldry.get(p.house) : undefined;
            const showN = p.n > 1 && r * cam.k > 11;
            return (
              <g
                key={p.place.name}
                className={`pin${on ? ' on' : ''}${recent.has(p.place.name) ? ' recent' : ''}`}
                transform={`translate(${xy[0]},${xy[1]})`}
                role="button"
                tabIndex={0}
                aria-pressed={on}
                aria-label={`${tr('atlas.pin_label', { place: p.place.name, n: p.n, kind: kindWord })}${arms ? tr('atlas.pin_house', { house: arms.name }) : ''}`}
                onClick={() => onSelect(on ? undefined : p.place.name)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(on ? undefined : p.place.name); } }}
              >
                {recent.has(p.place.name) && <circle r={r} className="pulse" style={{ strokeWidth: 2 / cam.k }} />}
                <g className="pin-grow">
                  {/* A focus ring for keyboard readers. */}
                  <circle r={r + (rings ? 7 : 4) / cam.k} className="pin-focus" style={{ strokeWidth: 2 / cam.k }} />
                  {heraldry ? (
                    arms ? (
                      <g className="pin-arms" transform={`translate(${-r * 1.1},${-r * 1.32})`}>
                        <Arms arms={arms.arms} size={r * 2.2} />
                      </g>
                    ) : (
                      // No ruling house: a neutral place token rather than a blank shield.
                      <g className="pin-token"><TokenBody r={r} stroke={1.5 / cam.k} /></g>
                    )
                  ) : (
                    <circle r={r} className="pin-dot" style={{ strokeWidth: 2 / cam.k }} />
                  )}
                  {rings && <KindRing kinds={p.kinds} r={r + 2.5 / cam.k} w={3.5 / cam.k} />}
                  {showN && (
                    heraldry
                      ? <text className="pin-n under" style={{ fontSize: 11 / cam.k, strokeWidth: 3 / cam.k }} y={(arms ? r * 1.32 : r) + 11 / cam.k}>{p.n}</text>
                      : <text className="pin-n" style={{ fontSize: 11 / cam.k }} dy="0.35em">{p.n}</text>
                  )}
                  <title>{`${p.place.name}: ${p.n}`}</title>
                </g>
              </g>
            );
          })}
          {/* Names above every pin, so no later pin paints over a label. */}
          <g className="pin-labels" aria-hidden>
            {pins.map((p) => {
              const lab = labelled.get(p.place.name);
              const xy = lab && projection([p.place.lng, p.place.lat]);
              if (!lab || !xy) return null;
              return (
                <text
                  key={p.place.name}
                  className={`pin-label${selected === p.place.name ? ' on' : ''}`}
                  textAnchor={lab.anchor}
                  x={xy[0] + lab.dx / cam.k}
                  y={xy[1] + lab.dy / cam.k}
                  style={{ fontSize: LABEL_PX / cam.k, strokeWidth: 3 / cam.k }}
                >
                  {p.place.name}
                </text>
              );
            })}
          </g>
        </g>
      </svg>
      {(osm || paths) && beyond.size > 0 && !handled && !playing && (
        <div className="atlas-scope" style={{ left: free.l, right: free.r, top: free.t + 12 }}>
          {scope === 'core' ? (
            <button className="btn atlas-scope-btn" onClick={() => showScope('all')}>
              <Expand size={15} aria-hidden />
              {tr('atlas.beyond', { places: tr('atlas.places_n', { count: beyond.size }) })}
            </button>
          ) : (
            <button className="btn atlas-scope-btn" onClick={() => showScope('core')}>
              <Shrink size={15} aria-hidden /> {tr('atlas.back_core')}
            </button>
          )}
        </div>
      )}
      {osm && mapTiles && (
        <div className="atlas-attr" style={{ right: free.r + 10, bottom: free.b + 8 }}>
          <MapAttribution config={mapTiles} />
        </div>
      )}
      {!osm && !paths && <div className="atlas-loading" style={{ left: free.l, right: free.r, bottom: free.b }}>{tr('atlas.unrolling')}</div>}
    </div>
  );
}

/** Around an "All" pin: how its people split into births, deaths and weddings. */
function KindRing({ kinds, r, w }: { kinds: Record<Kind, number>; r: number; w: number }) {
  const total = KINDS.reduce((n, k) => n + kinds[k], 0);
  let a0 = -Math.PI / 2;
  return (
    <g className="kind-ring" style={{ strokeWidth: w }}>
      {KINDS.filter((k) => kinds[k]).map((k) => {
        const a1 = a0 + (kinds[k] / total) * Math.PI * 2;
        const full = kinds[k] === total;
        // Rounded: server and browser maths differ in the last digit, which would break hydration.
        const q = (n: number) => Math.round(n * 100) / 100;
        const d = full
          ? undefined
          : `M${q(r * Math.cos(a0))},${q(r * Math.sin(a0))}A${q(r)},${q(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${q(r * Math.cos(a1))},${q(r * Math.sin(a1))}`;
        a0 = a1;
        return full ? <circle key={k} r={r} className={`k-${k}`} /> : <path key={k} d={d} className={`k-${k}`} />;
      })}
    </g>
  );
}

// ---------- the chronicle feed ----------

/** "Ulric Valcourt is born in Castel Sainte-Ode", in the voice of a chronicle. */
function sentence(e: Event, f: ReturnType<typeof useFamily>, tr: Translator) {
  const [a, b] = e.people.map((id) => f.byId.get(id));
  const name = (p?: GPerson) => <b>{p ? displayName(p, f) : tr('atlas.someone')}</b>;
  const place = <i>{e.place}</i>;
  if (e.kind === 'births') return richText(tr, 'atlas.line.born', { name: name(a), place });
  if (e.kind === 'deaths') {
    const age = a && !isNaN(yearOf(a.born)) ? e.year - yearOf(a.born) : undefined;
    return age !== undefined
      ? richText(tr, 'atlas.line.died_aged', { name: name(a), place }, { count: age })
      : richText(tr, 'atlas.line.died', { name: name(a), place });
  }
  if (e.kind === 'events') return richText(tr, 'atlas.line.event', { name: name(a), place }, { what: e.what ?? '' });
  return richText(tr, 'atlas.line.married', { name: name(a), partner: name(b), place });
}

/** The portrait of who it is about, or their house's arms when the map shows arms. */
function FeedFace({ e, f, tree, heraldry }: { e: Event; f: ReturnType<typeof useFamily>; tree: string; heraldry: boolean }) {
  const p = f.byId.get(e.people[0]);
  const house = p?.house ? f.house.get(p.house) : undefined;
  return (
    <span className="feed-face">
      {heraldry ? (house ? <Arms arms={house.arms} size={26} title={house.name} /> : <PlaceToken size={28} />) : p ? <Portrait person={p} tree={tree} size={32} frame={false} /> : null}
      <span className={`feed-kind k-${e.kind}`}><GameIcon name={ICON[e.kind]} size={11} /></span>
    </span>
  );
}

/** "37 births, 9 deaths and 2 weddings across the realm", for a busy year. */
function summary(events: Event[], f: ReturnType<typeof useFamily>, tr: Translator) {
  const n = (k: Kind) => events.filter((e) => e.kind === k).length;
  const parts = KINDS.filter((k) => n(k)).map((k) => tr(KIND_COUNT[k], { count: n(k) }));
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ${tr('atlas.and')} ${parts.at(-1)}` : parts[0];
  const where = f.graph.tree.theme === 'codex' ? tr('atlas.realm') : tr('atlas.family');
  return <><b>{text}</b> <i>{where}, {tr('atlas.most_in', { place: busiest(events) })}</i></>;
}

function busiest(events: Event[]): string {
  const c = new Map<string, number>();
  for (const e of events) c.set(e.place, (c.get(e.place) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * The chronicle: every event up to the current year, newest first, scrollable. While someone reads
 * further down, new entries arriving at the top do not move what they are reading; "Latest" returns.
 * A right-hand column on wide screens; a bottom sheet that folds to its header on narrow ones.
 */
function Chronicle({ ref, rows, more, onMore, cursor, playing, f, tree, heraldry, onSelect, onClose, folded, onFold }: {
  ref: React.Ref<HTMLElement>;
  rows: FeedRow[]; more: boolean; onMore: () => void; cursor: number; playing: boolean;
  f: ReturnType<typeof useFamily>; tree: string; heraldry: boolean; onSelect: (place: string) => void; onClose: () => void;
  folded: boolean; onFold: () => void;
}) {
  const tr = useT();
  const box = useRef<HTMLOListElement>(null);
  const anchor = useRef<{ key: string; offset: number } | null>(null);
  const [away, setAway] = useState(false);
  const keyOf = (r: FeedRow) => (r.event ? `${r.event.kind}:${r.year}:${r.event.people.join('+')}` : `sum:${r.year}`);

  const remember = () => {
    const el = box.current;
    if (!el) return;
    const isAway = el.scrollTop > 8;
    setAway(isAway);
    if (!isAway) { anchor.current = null; return; }
    const first = [...el.querySelectorAll<HTMLElement>('li[data-key]')].find((li) => li.offsetTop + li.offsetHeight > el.scrollTop);
    anchor.current = first ? { key: first.dataset.key!, offset: first.offsetTop - el.scrollTop } : null;
  };
  // Keep the reader's place: after new rows arrive, scroll so the remembered row sits where it was.
  useLayoutEffect(() => {
    const el = box.current, a = anchor.current;
    if (!el || !a) return;
    const li = el.querySelector<HTMLElement>(`li[data-key="${CSS.escape(a.key)}"]`);
    if (li) el.scrollTop = li.offsetTop - a.offset;
  }, [rows]);

  return (
    <section ref={ref} className={`atlas-feed panel${playing ? ' playing' : ''}`} aria-label={tr('atlas.chronicle')}>
      <header>
        <h2 className="display">{tr('atlas.chronicle')}</h2>
        {away ? (
          <button className="btn feed-latest" onClick={() => { box.current?.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); anchor.current = null; setAway(false); }}>
            <ChevronUp size={14} aria-hidden /> {tr('atlas.latest')}
          </button>
        ) : (
          <span className="feed-cursor">{cursor}</span>
        )}
        <button className="btn icon ghost feed-fold" onClick={onFold} aria-expanded={!folded} aria-label={folded ? tr('atlas.unfold') : tr('atlas.fold')} title={folded ? tr('atlas.unfold_short') : tr('atlas.fold_short')}>
          {folded ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
        </button>
        <button className="btn icon ghost feed-close" onClick={onClose} aria-label={tr('atlas.close_chronicle')} title={tr('atlas.close_chronicle')}><X size={18} aria-hidden /></button>
      </header>
      <ol ref={box} onScroll={remember} aria-live={playing ? 'off' : 'polite'}>
        {rows.map((row) => (
          <li key={keyOf(row)} data-key={keyOf(row)}>
            {row.event ? (
              <button onClick={() => onSelect(row.event!.place)}>
                <span className="feed-year">{row.year}</span>
                <FeedFace e={row.event} f={f} tree={tree} heraldry={heraldry} />
                <span className="feed-text">{sentence(row.event, f, tr)}</span>
              </button>
            ) : (
              <button onClick={() => onSelect(busiest(row.summary!))}>
                <span className="feed-year">{row.year}</span>
                <span className="feed-face feed-sum"><GameIcon name="quill-ink" size={18} /></span>
                <span className="feed-text">{summary(row.summary!, f, tr)}</span>
              </button>
            )}
          </li>
        ))}
        {more && <li className="feed-more-row"><button className="btn feed-more" onClick={onMore}>{tr('atlas.show_earlier')}</button></li>}
      </ol>
    </section>
  );
}
