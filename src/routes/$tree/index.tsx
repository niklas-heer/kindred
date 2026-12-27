import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { Keyboard } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Canvas, type CanvasHandle, type Detail, type Inset } from '~/components/Canvas';
import { Card, type AddRelation } from '~/components/Card';
import { PersonPanel } from '~/components/PersonPanel';
import { Portrait } from '~/components/Portrait';
import { QuickAdd } from '~/components/QuickAdd';
import { useFamily, useMe, useMeChosen } from '~/lib/family';
import { displayName, houseMembers, kinship, lifespan, parents, children } from '~/lib/graph';
import { foldAllBut, lensMembers, rowMark, rowNeighbour, toggled } from '~/lib/tree-view';
import { selectionAnnouncement } from '~/lib/card-label';
import { layout as computeLayout, rootFor, type LNode, type View } from '~/lib/layout';
import { setPref, usePref } from '~/lib/prefs';
import { openingView, treeSearch } from '~/lib/tree-search';
import { gapsOf, useRequired } from '~/lib/gaps';
import { play } from '~/lib/sfx';
import { kinshipLabel, yourKinship, useT } from '~/lib/i18n';
import { personName, treeTitle } from '~/lib/title';
import { useCan } from '~/lib/session';
import { sessionQuery } from '~/lib/auth/functions';
import { opensOnToday } from '~/lib/today/opening';
import { EmptyTree } from '~/components/tree/EmptyTree';
import { HelpCard } from '~/components/tree/HelpCard';
import { useAddedNotice } from '~/components/tree/useAddedNotice';
import { useBirthdayToast } from '~/components/tree/useBirthdayToast';
import { useBottomSheet, useSheetFocus } from '~/components/tree/useBottomSheet';
import { useCardDisplay } from '~/components/tree/useCardDisplay';
import { useHud, useToolbarFit } from '~/components/tree/useHud';
import { useKinLabels } from '~/components/tree/useKinLabels';
import { useMedia } from '~/components/tree/useMedia';
import { useStaleLinks } from '~/components/tree/useStaleLinks';
import { useTreeHotkeys } from '~/components/tree/useTreeHotkeys';
import { HouseBanner } from '~/components/tree/HouseBanner';
import { LensBanner } from '~/components/tree/LensBanner';
import { PanelSheet } from '~/components/tree/PanelSheet';
import { DisplaySheet, TreeToolbar } from '~/components/tree/TreeToolbar';
import { TreeTrail } from '~/components/tree/TreeTrail';
import { FoldButtons, HouseSelect, ViewSteppers } from '~/components/tree/ViewControls';
import { useWatchers } from '~/components/presence/Faces';
import { setSelectedPerson } from '~/components/presence/editing';
import '~/styles/tree.css';

export const Route = createFileRoute('/$tree/')({
  validateSearch: treeSearch,
  // A member who chose Today as the opening page (the switch at the foot of that page) arrives there instead: only on
  // the way into the family, and only at its plain address, never for a link to a person or a view. In the browser
  // only, where the choice is kept; the layout turns the page the server rendered (src/lib/today/opening.ts).
  beforeLoad: ({ context, params, search }) => {
    if (typeof window === 'undefined' || Object.keys(search).length > 0 || !opensOnToday(params.tree)) return;
    if (context.queryClient.getQueryData(sessionQuery.queryKey)?.guest?.tree === params.tree) return;
    throw redirect({ to: '/$tree/today', params: { tree: params.tree }, replace: true });
  },
  // "Ada Lindqvist · The Lindqvist–Ashworth family · Kindred" when someone is selected or centred.
  head: (ctx) => ({ meta: [{ title: treeTitle(ctx, personName(ctx, ctx.match.search.sel ?? ctx.match.search.focus)) }] }),
  component: TreePage,
});

/** Phones and narrow tablets: the panel becomes a bottom sheet and the toolbar compacts. */
const PHONE = '(max-width: 900px)';

function TreePage() {
  const { tree } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: '/$tree/' });
  const f = useFamily();
  const me = useMe();
  // Who the reader said they are; kinship labels wait for this.
  const who = useMeChosen();
  const codex = f.graph.tree.theme === 'codex';
  // Adding from the tree (the + marks, empty parent slots) and its Undo need these roles; the server checks too.
  const canAdd = useCan('add-person');
  const canRemove = useCan('remove-person');

  // `focus` anchors the layout (the hourglass centre, the dynasty's line); `sel` is who the panel
  // shows. Clicking selects without moving anything; double-click or Enter re-centres.
  const focus = search.focus && f.byId.has(search.focus) ? search.focus : me;
  const sel = search.sel && f.byId.has(search.sel) ? search.sel : focus;

  const t = useT();
  useStaleLinks(search, f, (stale) => navigate({ search: (s) => ({ ...s, ...Object.fromEntries(stale.map((k) => [k, undefined])) }), replace: true }));
  // The opening view follows the reader and the family, never the theme: the view this reader last chose here, else
  // Family, which suits one person as well as a thousand. A link that names a view wins over both.
  const lastView = usePref(`view:${tree}`);
  const view: View = search.view ?? openingView(lastView);
  // A dynasty follows the house of the person it is about; someone without a house gets every descendant.
  const line = search.line ?? (f.byId.get(focus)?.house ? 'house' : 'all');
  const up = search.up ?? 3;
  const down = search.down ?? 2;
  const lens = search.lens ?? 'none';

  const display = useCardDisplay(tree);
  const { nameMode, ageMode } = display;

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [panel, setPanel] = useState(true);
  const [adding, setAdding] = useState<{ anchor: string; relation: AddRelation; sex?: 'm' | 'f' } | null>(null);
  const [help, setHelp] = useState(false);
  const canvas = useRef<CanvasHandle>(null);
  const panTo = useRef<string | null>(null);
  const panQuiet = useRef(false);
  // Whose card takes the keyboard focus once it is drawn (the arrow keys, Enter on a card).
  const focusNext = useRef<string | null>(null);
  // Someone just added: shown where they land, next to the person they were added to, once the tree has drawn them.
  const landing = useRef<{ id: string; beside: string; at: number } | null>(null);
  const [flash, setFlash] = useState<{ id: string; at: number } | null>(null);
  const phone = useMedia(PHONE);
  // Phones keep names and ages out of the toolbar row: they open from the toolbar's display button, in a sheet.
  const [displayOpen, setDisplayOpen] = useState(false);
  // The docked panel's width (matches --panel-w in tree.css).
  const [panelW, setPanelW] = useState(400);
  const [winW, setWinW] = useState(1440);
  useEffect(() => {
    const on = () => { setPanelW(Math.min(400, window.innerWidth - 120)); setWinW(window.innerWidth); };
    on();
    addEventListener('resize', on);
    return () => removeEventListener('resize', on);
  }, []);

  // ---- phone: the panel is a bottom sheet (peek, half, full) over the tree ----
  const page = useRef<HTMLDivElement>(null);
  const { snap, setSnap, sheet, sheetH, justDragged, cycle, drag } = useBottomSheet({ page, phone, panel, setPanel });
  // Crossing into or out of phone layout (also right after hydration) moves the free area: frame again.
  const wasPhone = useRef(phone);
  useEffect(() => {
    if (wasPhone.current === phone) return;
    wasPhone.current = phone;
    requestAnimationFrame(() => canvas.current?.frame(sel, { animate: false }));
  }, [phone]); // eslint-disable-line react-hooks/exhaustive-deps
  // Until the reader moves the camera, a HUD that changes height frames the tree again (useHud).
  const camMoved = useRef(false);
  const selNow = useRef(sel);
  selNow.current = sel;
  const hud = useRef<HTMLDivElement>(null);
  const { hudH, hudW } = useHud(hud, canvas, camMoved, selNow);

  const root = view === 'dynasty' ? (search.root && f.byId.has(search.root) ? search.root : rootFor(f, focus, line)) : undefined;
  // The whole family is the same whoever it is about: moving to someone there does not lay it out again.
  const about = view === 'whole' ? '' : focus;
  const lay = useMemo(
    () => computeLayout(f, { view, focus: about, root, line, up, down, collapsed }),
    [f, view, about, root, line, up, down, collapsed],
  );
  const inLayout = useCallback((id: string) => lay.nodes.some((n) => n.id === id && n.role !== 'dup'), [lay]);

  const go = useCallback(
    (patch: Partial<typeof search>, replace = false) => navigate({ search: (s) => ({ ...s, ...patch }), replace }),
    [navigate],
  );
  /** Make someone the centre of the tree. In a tree that holds them whoever it is about, just go there. */
  const refocus = useCallback(
    (id: string) => {
      setPanel(true);
      panTo.current = id;
      // Centring from a card (Enter on it) draws the tree again: the focus goes to the same person's new card, not to nowhere.
      if (document.activeElement?.closest('.world')) focusNext.current = id;
      if (view === 'dynasty' && inLayout(id)) go({ sel: id, focus: id, root: lay.root });
      else go({ focus: id, sel: undefined, root: undefined });
    },
    [go, view, inLayout, lay.root],
  );
  /** Show someone in the panel. Clicks stay put; keys and panel links bring them into view. */
  const select = useCallback(
    (id: string, how: 'click' | 'jump' | 'key' = 'jump') => {
      setPanel(true);
      if (how !== 'click' && !inLayout(id)) return refocus(id);
      if (how !== 'click') panTo.current = id;
      panQuiet.current = how === 'key';
      if (how !== 'jump') play('tick', { pitch: how === 'key' ? 0.96 + Math.random() * 0.08 : 1 });
      if (how === 'key') walkedTo.current(id);
      go({ sel: id === focus ? undefined : id });
    },
    [go, inLayout, refocus, focus],
  );
  /** Set below, once kinship labels exist: what happens when a key moves the selection to someone. */
  const walkedTo = useRef<(id: string) => void>(() => {});
  // Toasts keep the handler they were made with; this reads the current one (Undo runs seconds later).
  const selectNow = useRef(select);
  selectNow.current = select;

  // The camera follows only when asked to (panTo), or when a new layout centres on someone else.
  const prevFocus = useRef(focus);
  useEffect(() => {
    const changed = prevFocus.current !== focus;
    const target = panTo.current ?? (changed && view !== 'dynasty' && view !== 'whole' ? focus : null);
    const quiet = panQuiet.current;
    prevFocus.current = focus;
    panTo.current = null;
    panQuiet.current = false;
    // A new person reaches the layout a moment after they are selected (the graph is fetched again), so this waits
    // for the layout that holds them, and gives up after a few seconds if none does (a parent beyond the generations shown).
    const land = landing.current;
    if (land && !inLayout(land.id) && Date.now() - land.at > 5000) landing.current = null;
    if (land && inLayout(land.id)) {
      const raf = requestAnimationFrame(() => { landing.current = null; canvas.current?.reveal(land.id, land.beside); });
      return () => cancelAnimationFrame(raf);
    }
    if (!target) return;
    let t1 = 0, t2 = 0;
    const raf = requestAnimationFrame(() => {
      const moved = canvas.current?.centerOn(target) ?? false;
      // A journey only when the camera really travels: a whoosh, then rings and a little tune on arrival.
      if (quiet || !moved) return;
      play('whoosh');
      t1 = window.setTimeout(() => { setFlash({ id: target, at: Date.now() }); play('found'); }, 380);
      t2 = window.setTimeout(() => setFlash(null), 1400);
    });
    return () => { cancelAnimationFrame(raf); clearTimeout(t1); clearTimeout(t2); };
  }, [focus, sel, view, lay]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevView = useRef({ view, asked: search.view });
  useEffect(() => {
    if (prevView.current.view === view) return;
    // The remembered view is read from this browser only after hydration: it takes the place of the first frame, without a flight.
    const remembered = !search.view && !prevView.current.asked;
    prevView.current = { view, asked: search.view };
    camMoved.current = false;
    // A new view opens framed like the first one: as much of it as fits, readable.
    requestAnimationFrame(() => canvas.current?.frame(sel, { animate: !remembered }));
  }, [view, sel, search.view]);
  // A view the reader went to (the toolbar, a key, the palette, a button on a person's page) is where this family opens for them next time.
  useEffect(() => {
    if (!search.view || search.view === lastView) return;
    try { setPref(`view:${tree}`, search.view); } catch { /* Storage can be unavailable in private browsing. */ }
  }, [search.view, lastView, tree]);
  const viewPatch = (v: View): Partial<typeof search> =>
    v === 'dynasty' ? { view: v, root: undefined, focus: sel, sel: undefined } : { view: v, focus: sel, sel: undefined };

  // ---- trail: the last people you looked at ----
  const [trail, setTrail] = useState<string[]>([]);
  useEffect(() => setTrail((t) => [sel, ...t.filter((x) => x !== sel)].slice(0, 9)), [sel]);
  const lastSeen = trail[1] ? f.byId.get(trail[1]) : undefined;

  // ---- lenses ----
  const [required] = useRequired(tree);
  const dimmed = useMemo(
    () => lensMembers(f, lens, { sel, from: who ?? me, to: search.to ?? sel, gapped: (p) => gapsOf(f, p, required).length > 0 }),
    [lens, f, sel, me, who, search.to, required],
  );
  const lensCount = useMemo(() => {
    if (!dimmed) return '';
    const shown = new Set(lay.nodes.map((n) => n.id));
    const lit = [...dimmed].filter((id) => shown.has(id)).length;
    return t('tp.lensCount', { lit, total: shown.size });
  }, [dimmed, lay, t]);

  // ---- kinship labels, computed lazily for the cards on screen ----
  const { kinFor, kinOf } = useKinLabels(f, who);
  // Who else has someone selected right now (live presence): their card gets a soft halo.
  const watchers = useWatchers();
  // And this reader's own selection, for theirs (only the id, and only while they share it: PresenceHost decides).
  // A new, empty family has no focus person: `sel` is then '', which is nobody, not a person to share.
  useEffect(() => { setSelectedPerson(sel || null); }, [sel]);
  useEffect(() => () => setSelectedPerson(null), []);

  const toggle = useCallback((id: string) => (play('page'), setCollapsed((c) => toggled(c, id))), []);

  // Fold everything except the line from the root to the selected person.
  const foldToFocus = () => {
    const n = foldAllBut(f, lay.nodes, sel);
    play('page');
    setCollapsed(n);
    panTo.current = sel;
  };

  const renderCard = useCallback(
    (n: LNode, detail: Detail) => (
      <Card
        node={n}
        detail={detail}
        family={f}
        tree={tree}
        // The shields alone can be the whole dynasty at once: kinship is worked out for the levels that show fewer.
        kin={detail === 'far' ? undefined : kinOf(n.id)}
        kinSpoken={detail === 'far' || !kinFor(n.id) ? undefined : yourKinship(kinFor(n.id)!, t.locale)}
        selected={n.id === sel}
        isMe={n.id === who}
        nameMode={nameMode}
        ageMode={ageMode}
        onSelect={(id) => select(id, 'click')}
        onOpen={refocus}
        onToggle={view === 'dynasty' || (view === 'family' && n.row > 0 && n.role === 'main') ? toggle : undefined}
        onAdd={canAdd ? (anchor, relation, sex) => setAdding({ anchor, relation, sex }) : undefined}
        watchers={watchers.get(n.id)}
      />
    ),
    [f, tree, kinOf, kinFor, t.locale, sel, who, view, select, refocus, toggle, canAdd, nameMode, ageMode, watchers],
  );

  // ---- keyboard: walking the tree is said aloud, and focus goes with the selection ----
  const [said, setSaid] = useState('');
  walkedTo.current = (id: string) => {
    const p = f.byId.get(id);
    if (!p) return;
    // To the reader when they have said who they are ("your aunt"), else to the person the selection came from ("mother of Ada").
    const from = f.byId.get(sel);
    const step = !who && from && from.id !== id ? kinship(f, from.id, id) : undefined;
    const kin = id === who ? t('common.you')
      : who ? (kinFor(id) ? yourKinship(kinFor(id)!, t.locale) : undefined)
      : step && step.label !== 'you' ? t('tp.kinOf', { kin: kinshipLabel(step, t.locale), name: from!.given }) : undefined;
    setSaid(selectionAnnouncement({ name: displayName(p, f), years: lifespan(p, t.locale), kin }));
    // Focus follows only from the page itself or from another card: arrow keys inside the panel's tabs stay there.
    const at = document.activeElement;
    if (!at || at === document.body || at.closest('.world')) focusNext.current = id;
  };
  useEffect(() => {
    const id = focusNext.current;
    if (!id || id !== sel) return;
    // The card may be drawn only once the camera has travelled to it: look for it for as long as that flight takes.
    let frames = 0, raf = 0;
    const look = () => {
      const el = page.current?.querySelector<HTMLElement>(`.world [data-person="${CSS.escape(id)}"]`);
      if (el) { focusNext.current = null; el.focus({ preventScroll: true }); }
      else if (++frames < 45) raf = requestAnimationFrame(look);
      else focusNext.current = null;
    };
    look();
    return () => cancelAnimationFrame(raf);
  }, [sel, lay]);

  // ---- keyboard: walk the tree ----
  const spatial = (dir: 'left' | 'right') => {
    const cur = canvas.current?.nodeOf(sel);
    if (!cur) return;
    const next = rowNeighbour(lay.nodes, cur, dir);
    if (next) select(next.id, 'key');
  };
  const vertical = (dir: 'up' | 'down') => {
    const next = dir === 'up' ? parents(f, sel) : children(f, sel);
    if (next.length) select(next.find(inLayout) ?? next[0], 'key');
  };
  const live = !adding;
  const views: View[] = ['family', 'dynasty', 'ancestors', 'whole'];
  useTreeHotkeys(live, {
    left: () => spatial('left'),
    right: () => spatial('right'),
    up: () => vertical('up'),
    down: () => vertical('down'),
    enter: () => refocus(sel),
    fit: () => { camMoved.current = true; canvas.current?.fit(); },
    centre: () => { camMoved.current = true; canvas.current?.centerOn(sel); },
    home: () => refocus(me),
    view: (n) => go(viewPatch(views[n - 1])),
    lineLens: () => go({ lens: lens === 'line' ? 'none' : 'line' }),
    zoom: (by) => { camMoved.current = true; canvas.current?.zoomBy(by); },
    help: () => setHelp((h) => !h),
    escape: () => {
      if (help) setHelp(false);
      else if (phone && panel && snap !== 'peek') setSnap('peek');
      else if (lens !== 'none') go({ lens: 'none', to: undefined });
      else setPanel(false);
    },
  });

  const rowLabel = (row: number, year: number | undefined, i: number): [string, string?] => {
    const mark = rowMark(view, codex, row, i);
    const era = year === undefined ? undefined : codex ? `${t('life.circa')}${year}` : t('tp.decade', { decade: Math.floor(year / 10) * 10 });
    return [mark, era];
  };


  // An empty family has nobody to focus on yet.
  const focusPerson = f.byId.get(sel);
  const rootPerson = root ? f.byId.get(root) : undefined;
  const rootHouse = rootPerson?.house ? f.house.get(rootPerson.house) : undefined;
  // The house line's banner counts the house as its page does (houseMembers); the tree also draws the people who
  // married in, and the minimap counts those as "people". Every descendant has no such list, so that banner counts who is drawn.
  const shown = useMemo(() => new Set(lay.nodes.filter((n) => n.role !== 'ghost').map((n) => n.id)).size, [lay]);
  const members = line === 'house' && rootHouse ? houseMembers(f, rootHouse.id).length : shown;
  const prevRoot = useRef(lay.root);
  useEffect(() => {
    if (view !== 'dynasty' || prevRoot.current === lay.root) return;
    prevRoot.current = lay.root;
    play('seal');
    requestAnimationFrame(() => canvas.current?.frame(sel));
    // Only a change of root frames the canvas; a change of selection must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lay.root, view]);

  /** A CK3-style notice once someone joins: "A daughter for House Valcourt". */
  const announce = useAddedNotice({ f, tree, canRemove, selectNow });

  // Once a day per tree: whose birthday is today.
  useBirthdayToast({ tree, f, kinFor, select });

  // The house banner introduces the dynasty, then folds into a pill after a moment or once the
  // reader pans, so it never sits over the top generation for long.
  const bannerKey = view === 'dynasty' ? `${lay.root}|${line}` : '';
  const [bannerBig, setBannerBig] = useState(true);
  useEffect(() => {
    if (!bannerKey) return;
    setBannerBig(true);
    const timer = window.setTimeout(() => setBannerBig(false), 2500);
    return () => clearTimeout(timer);
  }, [bannerKey]);
  const onUserMove = useCallback(() => { camMoved.current = true; setBannerBig(false); }, []);

  const house = focusPerson?.house ? f.house.get(focusPerson.house) : undefined;

  const setView = (v: View) => go(viewPatch(v));
  const older = rootPerson ? parents(f, rootPerson.id)[0] : undefined;

  // The toolbar is one row, whatever the language and typeface. It starts with everything named and in the row;
  // while that runs over the room it has, first the view buttons drop their names, then names and ages move
  // behind the Display button. Measured before paint, and again when the room, the words or the fonts change.
  const toolbar = useRef<HTMLDivElement>(null);
  const tight = useToolbarFit(toolbar, phone, [Math.round(hudW), view, line, lay.root, collapsed.size > 0, nameMode, ageMode, t.locale]);
  const roomy = !phone && tight < 2;
  useEffect(() => { if (roomy) setDisplayOpen(false); }, [roomy]);
  // The controls of the current view: in the toolbar row on wide screens, in the Display sheet on a phone.
  const steppers = (full: boolean) => (
    <ViewSteppers view={view} up={up} down={down} full={full} onUp={(v) => go({ up: v }, true)} onDown={(v) => go({ down: v }, true)} />
  );
  const houseSelect = (then?: () => void) => (
    <HouseSelect
      family={f}
      tree={tree}
      line={line}
      root={lay.root}
      then={then}
      onAll={() => go({ line: 'all', root: undefined })}
      onHouse={(r) => { panTo.current = r; go({ line: 'house', root: r, focus: r, sel: undefined }); }}
    />
  );
  const foldButtons = (then?: () => void) => (
    <FoldButtons folded={collapsed.size > 0} onFold={foldToFocus} onUnfold={() => setCollapsed(new Set())} then={then} />
  );

  // What covers the canvas, measured when the camera frames something: the HUD (toolbar, banner, lens
  // chip) on top, the docked panel on the left, the sheet below. The canvas measures its map controls.
  const inset = useCallback((): Inset => {
    const h = hud.current;
    // The canvas adds its own margin (12px, 10px on a phone) below this.
    const top = h ? h.offsetTop + h.offsetHeight : hudH;
    return phone
      ? { left: 44, top, bottom: snap === 'full' ? 0 : sheetH }
      : { left: panel ? panelW + 56 : 56, top };
  }, [phone, snap, sheetH, panel, panelW, hudH]);
  // When the panel opens or the sheet grows, keep the selected card in the part of the tree still showing.
  useEffect(() => {
    if (!panel || (phone && snap === 'full')) return;
    const r = requestAnimationFrame(() => canvas.current?.reveal(sel));
    return () => cancelAnimationFrame(r);
  }, [panel, phone, snap]); // eslint-disable-line react-hooks/exhaustive-deps

  const sheetDialog = phone && panel && snap === 'full';
  useSheetFocus(sheetDialog, sheet, page, sel);

  // An empty family has no tree to draw: the first person is added here (or, without the right to add, nobody is said).
  if (!f.graph.people.length) return <EmptyTree tree={tree} canAdd={canAdd} />;

  return (
    <div
      ref={page}
      className={`tree-page${panel ? ' has-panel' : ''}`}
      data-sheet={phone && panel ? snap : undefined}
      style={{ '--sheet-h': `${phone && panel && snap !== 'full' ? sheetH : 0}px` } as CSSProperties}
    >
      <h1 className="sr-only">{f.graph.tree.name}</h1>
      <Canvas
        ref={canvas}
        family={f}
        layout={lay}
        focus={sel}
        dimmed={dimmed}
        renderCard={renderCard}
        rowLabel={rowLabel}
        flash={flash}
        inset={inset}
        onBackground={() => {}}
        onUserMove={onUserMove}
        // Under about 960px of free canvas (a 1280px laptop with the panel open) the map is drawn a quarter smaller.
        smallMap={winW - (panel && !phone ? panelW + 56 : 56) < 960}
        controls={
          <>
            <button className="btn icon ghost map-keys" onClick={() => setHelp((h) => !h)} title={t('tp.keysTitle')} aria-label={t('tp.keys')} aria-pressed={help}><Keyboard size={16} /></button>
            {/* A phone has no room for the row of recent people over the tree: the last one is a button here, and the browser's Back walks the rest. */}
            {phone && lastSeen && (
              <button className="btn icon ghost trail-back" onClick={() => select(lastSeen.id)} title={displayName(lastSeen, f)} aria-label={t('tp.backTo', { name: displayName(lastSeen, f) })}>
                <Portrait person={lastSeen} tree={tree} size={32} frame={false} />
              </button>
            )}
          </>
        }
        overlay={
          <>
            <div ref={hud} className={`hud${panel ? ' with-panel' : ''}`}>
            <div className="tb-stack">
            <TreeToolbar
              ref={toolbar}
              phone={phone}
              tight={tight}
              roomy={roomy}
              view={view}
              onView={setView}
              controls={view === 'dynasty' ? <>{houseSelect()}{foldButtons()}</> : view === 'whole' ? null : steppers(false)}
              lens={lens}
              onLens={(v) => go({ lens: v, to: undefined })}
              focusGiven={focusPerson?.given ?? ''}
              house={house}
              who={!!who}
              display={display}
              onDisplay={() => setDisplayOpen(true)}
            />

            {view === 'dynasty' && rootPerson && (
              <HouseBanner
                key={lay.root + line}
                family={f}
                tree={tree}
                rootPerson={rootPerson}
                rootHouse={rootHouse}
                line={line}
                members={members}
                big={bannerBig}
                onToggle={() => setBannerBig((b) => !b)}
                older={older}
                onOlder={() => go({ root: older })}
              />
            )}
            </div>

            <DisplaySheet open={displayOpen && !roomy} phone={phone} onClose={() => setDisplayOpen(false)} display={display}>
              {phone && view !== 'dynasty' && steppers(true)}
              {phone && view === 'dynasty' && (
                <>
                  <div className="tb-sheet-field"><span>{t('tp.houseWord')}</span>{houseSelect(() => setDisplayOpen(false))}</div>
                  <div className="tb-sheet-actions">{foldButtons(() => setDisplayOpen(false))}</div>
                </>
              )}
            </DisplaySheet>

            {lens !== 'none' && (
              <LensBanner
                family={f}
                lens={lens}
                target={search.to ?? sel}
                me={me}
                who={who}
                focusPerson={focusPerson}
                house={house}
                count={lensCount}
                onClear={() => go({ lens: 'none', to: undefined })}
              />
            )}

            </div>

            {trail.length > 1 && !phone && (
              <TreeTrail family={f} tree={tree} trail={trail} panel={panel} onSelect={(id) => select(id)} />
            )}

            {help && <HelpCard onClose={() => setHelp(false)} />}
          </>
        }
      />
      <div className="sr-only" role="status" aria-live="polite">{said}</div>
      {panel && (
        <PanelSheet
          ref={sheet}
          snap={snap}
          dialog={sheetDialog}
          name={focusPerson ? displayName(focusPerson, f) : undefined}
          drag={drag}
          onBack={() => setSnap('peek')}
          onCycle={cycle}
          onPeek={() => !justDragged.current && setSnap('half')}
        >
          <PersonPanel
            family={f}
            tree={tree}
            id={sel}
            me={who}
            onSelect={(id) => select(id)}
            onEditOpen={() => { if (phone) setSnap('full'); }}
            onCenter={() => { if (phone) setSnap('peek'); refocus(sel); }}
            onPath={() => { if (phone) setSnap('peek'); go({ lens: 'path', to: sel }); }}
            onDynasty={() => { if (phone) setSnap('peek'); go(viewPatch('dynasty')); }}
            onAncestors={() => { if (phone) setSnap('peek'); go(viewPatch('ancestors')); }}
            onClose={() => setPanel(false)}
          />
        </PanelSheet>
      )}
      {adding && canAdd && (
        <QuickAdd
          family={f}
          tree={tree}
          anchor={adding.anchor}
          relation={adding.relation}
          sex={adding.sex}
          onCancel={() => setAdding(null)}
          // Linking someone who already exists: select and pan to them quietly, without re-centring the tree.
          onLinked={(id) => { setAdding(null); landing.current = { id, beside: adding.anchor, at: Date.now() }; go({ sel: id }); }}
          onDone={(id, person) => { setAdding(null); landing.current = { id, beside: adding.anchor, at: Date.now() }; go({ sel: id }); announce(id, person, adding.anchor, adding.relation); }}
        />
      )}
    </div>
  );
}
