// Some GEDCOM details have no column in Kindred. Keep just those structures, attached to
// the ids chosen by planImport. A fresh export supplies the editable facts and current ids.
// Never open a FILE, URL or pointer from an import.
import type { ImportPlan } from './plan.ts';
import type { ExTree } from './model.ts';

export interface DetailRow {
  batch: string;
  ref: string;
  person: string | null;
  source: string | null;
  partner: string | null;
  payload: string;
}

interface Node { line?: number; tag: string; value: string; children: Node[]; ref?: string }
interface Extra {
  tag: string;
  additions: Node[];
  facts: { tag: string; event?: string; original?: { label: string | null; type: string }; value: string; keepEmpty: boolean; additions: Node[] }[];
  spouses?: string[];
  husband?: string;
  wife?: string;
  children?: string[];
}

const node = (tag: string, value = '', children: Node[] = []): Node => ({ tag, value, children });
const all = (n: Node, tag: string) => n.children.filter((c) => c.tag === tag);
const first = (n: Node, tag: string) => n.children.find((c) => c.tag === tag);
const idOf = (n: Node) => first(n, '_KINDRED_ID')?.value;
const pointer = /^@[^@\s]+@$/;
const restricted = (n: Node) => n.children.some((c) => c.tag === 'RESN' || (c.tag === '_PRIV' && c.value !== 'N'));

// Preserve line continuations and escaped at signs exactly. The regular reader does the
// decoding and validation for the editable facts. Only keep well-formed subtrees here.
function records(text: string): Node[] {
  const roots: Node[] = [];
  const stack: Node[] = [];
  for (const [index, line] of text.split(/\r\n?|\n/).entries()) {
    const m = /^\s*(\d+)\s+(?:(@[^@\s]+@)\s+)?([A-Za-z_][A-Za-z_0-9]*)(?: (.*))?$/.exec(line);
    if (!m) continue;
    const level = Number(m[1]);
    if (level > 32 || level > stack.length) continue;
    const n = node(m[3], m[4]);
    n.line = index;
    if (level === 0) {
      if (m[2]) n.ref = m[2];
      roots.push(n);
    } else stack[level - 1].children.push(n);
    stack.length = level;
    stack.push(n);
  }
  return roots;
}

const allowed = new Set(('OBJE FILE FORM TITL TYPE MEDI NOTE CONT CONC SOUR PAGE DATA DATE TEXT QUAY REPO NAME ADDR ADR1 ADR2 ADR3 CITY STAE POST CTRY WWW CALN ' +
  'PLAC MAP LATI LONG EVEN ENGA MARR MARB MARC MARL MARS DIV DIVF ANUL CENS RESI AGE AGNC CAUS HUSB WIFE GIVN SURN SPFX NPFX NSFX NICK').split(' '));
const events = new Set('BAPM CHR CONF BARM BASM EDUC GRAD OCCU RESI EMIG IMMI NATU RETI BURI CREM CENS EVEN _MILT ADOP BLES CHRA FCOM ORDN PROB WILL FACT RELI NATI DSCR CAST PROP NCHI NMR TITL'.split(' '));
const familyFacts = new Set('EVEN ENGA MARB MARC MARL MARS DIVF ANUL CENS RESI'.split(' '));
const support = new Set(['NOTE', 'OBJE', 'REPO']);

export function collectDetails(text: string, plan: ImportPlan): DetailRow[] {
  if (!plan.add.length && !plan.sources.length && !plan.unions.length && !plan.events.length) return [];
  const batch = crypto.randomUUID();
  const rows: DetailRow[] = [];
  const roots = records(text);
  const indexed = new Map(roots.filter((r) => r.ref && !restricted(r)).map((r) => [r.ref!, r]));
  const people = new Set(plan.add.map((p) => p.id));
  const sources = new Set(plan.sources.map((s) => s.id));
  const unions = new Map(plan.unions.map((u) => [u.id, u]));
  const addedEvents = new Map(plan.events.map((e) => [e.id, e]));
  const parents = new Set(plan.parents.map((p) => JSON.stringify([p.child, p.parent])));
  const wanted = new Set<string>();
  // Source links are already resolved to database ids. Shared records stay local to
  // this import until export assigns them fresh pointers across all batches.
  function copy(n: Node, repo = false): Node[] {
    if (!allowed.has(n.tag) || restricted(n) || (n.tag === 'ADDR' && !repo)) return [];
    let value = n.value;
    if (pointer.test(value) && !n.ref) {
      if (n.tag === 'SOUR') {
        const id = plan.refs.sources.get(value);
        if (!id) return [];
        value = id;
      } else if (support.has(n.tag) && indexed.get(value)?.tag === n.tag) wanted.add(value);
      else return [];
    }
    return [node(n.tag, value, n.children.flatMap((c) => copy(c, repo || n.tag === 'REPO')))];
  }
  for (const r of roots) {
    if (!r.ref || indexed.get(r.ref) !== r || restricted(r) || !['INDI', 'FAM', 'SOUR'].includes(r.tag)) continue;
    const ref = r.ref;
    const extra: Extra = { tag: r.tag, additions: [], facts: [] };
    const row: DetailRow = { batch, ref, person: null, partner: null, source: null, payload: '' };
    let fresh = true;
    if (r.tag === 'INDI') {
      row.person = plan.refs.people.get(ref) ?? null;
      if (!row.person) continue;
      fresh = people.has(row.person);
    } else if (r.tag === 'SOUR') {
      row.source = plan.refs.sources.get(ref) ?? null;
      if (!row.source || !sources.has(row.source)) continue;
    } else {
      row.partner = plan.refs.unions.get(ref) ?? null;
      const ids = (tags: string[]) => r.children.filter((c) => tags.includes(c.tag)).flatMap((c) => plan.refs.people.get(c.value) ?? []);
      const spouses = ids(['HUSB', 'WIFE']);
      const children = ids(['CHIL']).filter((child) => spouses.every((p) => parents.has(JSON.stringify([child, p]))));
      extra.spouses = spouses;
      extra.husband = ids(['HUSB'])[0];
      extra.wife = ids(['WIFE'])[0];
      extra.children = children;
      if (row.partner ? !unions.has(row.partner) : ![...spouses, ...children].some((id) => people.has(id))) continue;
      row.person = spouses[0] ?? children[0] ?? null;
      if (!row.person) continue;
    }
    const keepNotes = all(r, 'NOTE').some((n) => pointer.test(n.value));
    const names = all(r, 'NAME');
    const typeOf = (n: Node) => first(n, 'TYPE')?.value.trim() ?? '';
    const married = (n: Node) => /married/i.test(typeOf(n));
    const birthName = names.find((n) => /^(birth|maiden)$/i.test(typeOf(n)))
      ?? names.find((n) => !married(n) && !/^(aka|nickname|also known as)$/i.test(typeOf(n)))
      ?? names.find((n) => !married(n)) ?? names[0];
    const currentName = names.find((n) => n !== birthName && married(n));
    for (const c of r.children) {
      const isEvent = r.tag === 'INDI' && events.has(c.tag);
      const event = plan.refs.events.get(c.line!);
      if (restricted(c) || (!fresh && !event)) continue;
      if (event && !addedEvents.has(event)) continue;
      const betrothal = c.tag === 'ENGA' && row.partner && unions.get(row.partner)?.kind === 'betrothal';
      if (r.tag === 'FAM' && !row.partner && ['MARR', 'DIV', 'SOUR'].includes(c.tag)) {
        extra.additions.push(...copy(c));
        continue;
      }
      if (c.tag === 'OBJE' || (r.tag === 'SOUR' && c.tag === 'REPO') ||
          (c.tag === 'NOTE' && (r.tag === 'FAM' || keepNotes)) ||
          (r.tag === 'FAM' && !betrothal && familyFacts.has(c.tag))) {
        extra.additions.push(...copy(c));
        continue;
      }
      if (r.tag === 'INDI' && c.tag === 'NAME') {
        if (c !== birthName && c !== currentName) {
          // The reader already assigns name citations to the person's main name.
          extra.additions.push(...copy({ ...c, children: c.children.filter((a) => a.tag !== 'SOUR') }));
        } else if (c === birthName && first(c, 'NOTE')) {
          extra.facts.push({ tag: 'NAME', value: '', keepEmpty: false, additions: all(c, 'NOTE').flatMap((a) => copy(a)) });
        }
        continue;
      }
      if (!betrothal && !isEvent && !['BIRT', 'DEAT', 'MARR', 'DIV'].includes(c.tag)) continue;
      const additions: Node[] = [];
      const keepEventNotes = !isEvent || all(c, 'NOTE').some((n) => pointer.test(n.value));
      for (const a of c.children) {
        if (a.tag === 'PLAC' && c.tag === 'DIV') additions.push(...copy(a));
        else if (a.tag === 'PLAC' && first(a, 'MAP')) {
          additions.push(node('PLAC', a.value, all(a, 'MAP').flatMap((m) => copy(m))));
        } else if (['AGNC', 'CAUS', 'AGE', 'TYPE', 'OBJE'].includes(a.tag) ||
          (a.tag === 'NOTE' && keepEventNotes) ||
          (c.tag === 'MARR' && ['HUSB', 'WIFE'].includes(a.tag))) additions.push(...copy(a));
      }
      const keepEmpty = !!betrothal || (c.tag === 'BIRT' && !first(c, 'DATE') && !first(c, 'PLAC'));
      const sourceEvent = event && addedEvents.get(event);
      const original = sourceEvent && (first(c, 'TYPE') || c.tag === 'EVEN' || sourceEvent.type === 'custom' || ['CHRA', 'BASM'].includes(c.tag))
        ? { label: sourceEvent.label, type: sourceEvent.type } : undefined;
      if (additions.length || keepEmpty || original || (c.value && ['BIRT', 'DEAT', 'MARR'].includes(c.tag))) {
        const value = original || ['BIRT', 'MARR', 'DEAT'].includes(c.tag) ? c.value : '';
        extra.facts.push({ tag: c.tag, event, original, value, keepEmpty, additions });
      }
    }
    if (!extra.additions.length && !extra.facts.length && (r.tag !== 'FAM' || row.partner)) continue;
    row.payload = JSON.stringify(extra);
    rows.push(row);
  }
  for (const ref of wanted) {
    const r = indexed.get(ref)!;
    const [record] = copy(r);
    if (record) rows.push({ batch, ref, person: null, source: null, partner: null, payload: JSON.stringify(record) });
  }
  return rows;
}

const detailsKey = (batch: string, ref: string) => batch + ':' + ref;
const familyKey = (ids: string[]) => JSON.stringify([...ids].sort());

/** Merge only into surviving records. Pointers are assigned on demand, so unreferenced
 * records, removed owners and citations to deleted sources cannot return on export. */
export function restoreDetails(text: string, tree: ExTree, emitText: (out: string[], level: number, tag: string, value: string) => void): string {
  const roots = records(text);
  const people = new Map<string, Node>();
  const sources = new Map<string, Node>();
  const unions = new Map<string, Node>();
  const families = new Map<string, Node>();
  for (const root of roots) {
    const id = idOf(root);
    if (id && root.tag === 'INDI') people.set(id, root);
    if (id && root.tag === 'SOUR') sources.set(id, root);
    if (root.tag === 'FAM') {
      if (id) unions.set(id, root);
      const spouses = root.children.filter((c) => c.tag === 'HUSB' || c.tag === 'WIFE').map((c) => c.value);
      families.set(familyKey(spouses), root);
    }
  }
  const available = new Map<string, Node>();
  const used = new Map<string, Node>();
  const extraRoots: Node[] = [];
  const rows = tree.gedcomDetails ?? [];
  for (const row of rows) {
    if (!row.person && !row.partner && !row.source) available.set(detailsKey(row.batch, row.ref), JSON.parse(row.payload));
  }
  function rebind(n: Node, batch: string): Node[] {
    let value = n.value;
    if (n.tag === 'SOUR') {
      const ref = sources.get(value)?.ref;
      if (!ref) return [];
      value = ref;
    } else if (support.has(n.tag) && pointer.test(value)) {
      const key = detailsKey(batch, value);
      const item = available.get(key);
      if (!item || item.tag !== n.tag) return [];
      if (!used.has(key)) {
        item.ref = `@X${used.size + 1}@`;
        used.set(key, item);
      }
      value = item.ref!;
    }
    return [node(n.tag, value, n.children.flatMap((c) => rebind(c, batch)))];
  }
  const content = (n: Node): string => n.value + n.children.filter((c) => c.tag === 'CONT' || c.tag === 'CONC')
    .map((c) => (c.tag === 'CONT' ? '\n' : '') + content(c)).join('');
  const noteText = new Map<Node, string>();
  function noteContent(n: Node, batch: string) {
    const record = pointer.test(n.value) ? available.get(detailsKey(batch, n.value)) : n;
    if (!record) return undefined;
    if (!noteText.has(record)) noteText.set(record, content(record));
    return noteText.get(record);
  }
  function append(target: Node, additions: Node[], batch: string) {
    const notes = additions.filter((a) => a.tag === 'NOTE');
    if (notes.length && (target.tag === 'SOUR' || target.tag === 'INDI' || events.has(target.tag))) {
      // Compare in place. Repeated links to one large note must never expand into a huge string.
      const here = first(target, 'NOTE');
      const current = here ? content(here) : '';
      let offset = 0;
      const matches = notes.every((n, i) => {
        if (i && !current.startsWith('\n\n', offset)) return false;
        if (i) offset += 2;
        const text = noteContent(n, batch);
        if (!text || !current.startsWith(text, offset)) return false;
        offset += text.length;
        return true;
      });
      if (here && matches && offset === current.length) target.children = target.children.filter((c) => c !== here);
      else additions = additions.filter((a) => a.tag !== 'NOTE');
    }
    for (const a of additions) {
      if (a.tag === 'PLAC') {
        const place = first(target, 'PLAC');
        if (!place && target.tag === 'DIV') target.children.push(...rebind(a, batch));
        else if (place && place.value === a.value && !first(place, 'MAP')) place.children.push(...a.children);
      } else if (a.tag !== 'TYPE' || !first(target, 'TYPE')) target.children.push(...rebind(a, batch));
    }
  }
  const currentEvents = new Map(tree.events?.map((e) => [e.id, e]));
  const seen = new Map<Node, Set<string>>();
  for (const row of rows) {
    if (!row.person && !row.partner && !row.source) continue;
    const extra: Extra = JSON.parse(row.payload);
    let target: Node | undefined;
    if (extra.tag === 'FAM') {
      const spouses = extra.spouses!.map((id) => people.get(id));
      const children = extra.children!.map((id) => people.get(id));
      if (spouses.some((p) => !p) || children.some((p) => !p)) continue;
      const key = familyKey(spouses.map((s) => s!.ref!));
      target = row.partner ? unions.get(row.partner) : families.get(key);
      if (row.partner && !target) continue;
      if (row.partner && target && familyKey(target.children.filter((c) => c.tag === 'HUSB' || c.tag === 'WIFE').map((c) => c.value)) !== key) continue;
      // Preserve a separate family even if the same parents occur more than once.
      // Never recreate a parent link the steward removed or the importer refused.
      const claimed = target && seen.get(target);
      if (!target || claimed) {
        if (spouses.length && children.some((child) => !target || !all(target, 'CHIL').some((c) => c.value === child!.ref))) continue;
        const family = node('FAM');
        family.ref = `@K${extraRoots.length + 1}@`;
        spouses.forEach((s) => {
          family.children.push(node(extra.wife && s === people.get(extra.wife) ? 'WIFE' : 'HUSB', s!.ref));
          s!.children.push(node('FAMS', family.ref));
        });
        for (const child of children) {
          family.children.push(node('CHIL', child!.ref));
          const link = target && all(child!, 'FAMC').find((c) => c.value === target!.ref);
          if (target && link && !claimed?.has(child!.ref!)) {
            target.children = target.children.filter((c) => c.tag !== 'CHIL' || c.value !== child!.ref);
            link.value = family.ref;
          } else child!.children.push(node('FAMC', family.ref));
        }
        extraRoots.push(family);
        target = family;
      }
      // A writer may have chosen the opposite order for spouses of the same or unknown sex.
      // Keep the original roles, so HUSB/AGE and WIFE/AGE still refer to the right people.
      for (const role of target.children) {
        if (role.tag !== 'HUSB' && role.tag !== 'WIFE') continue;
        if (extra.wife && role.value === people.get(extra.wife)?.ref) role.tag = 'WIFE';
        else if (extra.husband && role.value === people.get(extra.husband)?.ref) role.tag = 'HUSB';
      }
      seen.set(target, new Set(children.map((child) => child!.ref!)));
    } else if (row.source) target = sources.get(row.source);
    else if (row.person) target = people.get(row.person);
    if (!target) continue;
    if (extra.tag === 'INDI') {
      // The reader shows these notes in the biography. Put each back under its fact
      // only while the text is still there. Never restore text a member has erased.
      const biography = first(target, 'NOTE');
      let remaining = biography ? content(biography) : '';
      const restoreNote = (note: Node, heading: string) => {
        const text = noteContent(note, row.batch)?.trim();
        if (!text) return false;
        const paragraph = heading + (text.includes('\n') ? ':\n' : ': ') + text;
        if (!('\n\n' + remaining + '\n\n').includes('\n\n' + paragraph + '\n\n')) return false;
        remaining = ('\n\n' + remaining + '\n\n').replace('\n\n' + paragraph + '\n\n', '\n\n').slice(2, -2);
        return true;
      };
      for (const fact of extra.facts) {
        const heading = ({ NAME: 'Name note', BIRT: 'Birth note', DEAT: 'Death note' } as Record<string, string>)[fact.tag];
        if (heading && (fact.keepEmpty || first(target, fact.tag))) fact.additions = fact.additions.filter((a) => a.tag !== 'NOTE' || restoreNote(a, heading));
      }
      for (const name of extra.additions.filter((n) => n.tag === 'NAME')) {
        name.children = name.children.filter((a) => a.tag !== 'NOTE' || restoreNote(a, 'Name note'));
      }
      if (biography && remaining !== content(biography)) {
        const lines: string[] = [];
        emitText(lines, 0, 'NOTE', remaining.replaceAll('@@', '@'));
        const [updated] = records(lines.join('\n'));
        biography.value = updated.value;
        biography.children = updated.children;
        if (!remaining) target.children = target.children.filter((c) => c !== biography);
      }
    }
    append(target, extra.additions, row.batch);
    const eventsById = new Map(target.children.filter((n) => idOf(n)).map((n) => [idOf(n), n]));
    for (const detail of extra.facts) {
      let fact = detail.event ? eventsById.get(detail.event) : first(target, detail.tag);
      if (detail.tag === 'ENGA') {
        if (first(target, '_KINDRED_KIND')?.value !== 'betrothal') continue;
        fact = first(target, '_KINDRED_BEGAN');
        if (fact) fact.tag = 'ENGA';
      }
      if (!fact && detail.keepEmpty) {
        fact = node(detail.tag);
        target.children.push(fact);
      }
      if (!fact) continue;
      const current = detail.event && currentEvents.get(detail.event);
      if (detail.original && current) {
        if (current.type !== detail.original.type) continue;
        if (current.label === detail.original.label && !pointer.test(detail.value)) {
          fact.tag = detail.tag;
          fact.value = detail.value;
          fact.children = fact.children.filter((c) => c.tag !== 'TYPE');
        } else detail.additions = detail.additions.filter((a) => a.tag !== 'TYPE');
      }
      if (!detail.original && !fact.value && detail.value && !pointer.test(detail.value) && ['BIRT', 'MARR', 'DEAT', 'EVEN'].includes(detail.tag)) {
        fact.value = detail.value;
      }
      append(fact, detail.additions, row.batch);
    }
  }
  // Iterating the queue also handles shared records pointing to one another without recursion.
  for (const [key, record] of used) {
    const batch = key.slice(0, key.indexOf(':'));
    record.children = record.children.flatMap((c) => rebind(c, batch));
    extraRoots.push(record);
  }
  const out: string[] = [];
  const emit = (n: Node, level: number) => {
    out.push(`${level} ${n.ref ? n.ref + ' ' : ''}${n.tag}${n.value ? ' ' + n.value : ''}`);
    for (const c of n.children) emit(c, level + 1);
  };
  for (const r of roots) {
    if (r.tag === 'TRLR') for (const extra of extraRoots) emit(extra, 0);
    emit(r, 0);
  }
  return out.join('\r\n') + '\r\n';
}
