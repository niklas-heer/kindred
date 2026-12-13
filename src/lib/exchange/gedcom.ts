// GEDCOM 5.5.1, read and written. Kindred writes LINEAGE-LINKED with UTF-8, one INDI per person and one
// FAM per partnership (plus one per set of parents without one). Kindred's own facts that GEDCOM lacks ride
// along in _KINDRED_* tags, so a file made here comes back as the same family; other programs skip them.
//
//   INDI  _KINDRED_ID (the person's id), _KINDRED_LIVING, NAME (GIVN, SURN; a second NAME with TYPE married
//         for the current name), SEX, TITL, NICK, OCCU, BIRT/DEAT (DATE, PLAC), NOTE (the biography), OBJE
//         (a portrait, by its media key), FAMC (PEDI, _KINDRED_KIND, _KINDRED_CONFIDENCE), FAMS
//   FAM   _KINDRED_ID, _KINDRED_KIND (marriage, partnership, betrothal, other, or parents for a family with
//         no partnership), HUSB, WIFE, CHIL, MARR (DATE, PLAC), DIV (DATE), _KINDRED_BEGAN, _KINDRED_END
//   SOUR  a source record: _KINDRED_ID, TITL, AUTH, PUBL, REFN (call number or URL), NOTE, and _KINDRED_DATE,
//         _KINDRED_DOC, _KINDRED_MEDIA (its date, research document and gallery picture, as Kindred holds them)
//
// Life events are written with their standard tags (BAPM, CHR, CONF, BARM, EDUC, GRAD, OCCU, RESI, EMIG, IMMI, NATU,
// RETI, BURI, CREM, CENS), and as EVEN with a TYPE for the rest (military service, an engagement of one person, an
// award, and a custom event, whose TYPE is its label). The line's value is the event's details; DATE is "FROM … TO …"
// for one with an end; _KINDRED_ID, _KINDRED_TYPE and NOTE ride along. An OCCU that is an event carries _KINDRED_EVENT,
// so it is not read as the person's occupation.
//
// A citation is a SOUR pointer under its fact (BIRT, DEAT, the birth NAME, an event, MARR or _KINDRED_BEGAN, or FAMC
// for a parent link, where _KINDRED_PARENT says which parent), with PAGE, QUAY (3 original, 2 derivative, 1 unsure),
// DATA/TEXT for the transcription, and _KINDRED_ID.
//
// Nothing here touches storage: `writeGedcom` takes an ExTree, `readGedcom` returns what the file says.
import { allGiven } from '../further-given.ts';
import { yearIn } from '../parent-rules.ts';
import { validDate } from '../dates.ts';
import { fromGedcomDate, toGedcomDate } from './dates.ts';
import { charsetOf } from './encoding.ts';
import type { Confidence, ExCitation, ExEvent, ExParent, ExPerson, ExSource, ExTree, ExUnion, Issue, IssueCode, ParentKind, Sex, UnionKind } from './model.ts';
import { EVENT_TYPES, type EventType, type Quality } from '../events.ts';

/** The date facts a file can hold, and the words that name them in the report. */
type DateEvent = 'birth' | 'death' | 'marriage' | 'start' | 'divorce' | 'end' | 'event';
const DATE_EVENT: Record<DateEvent, { word: string; code: IssueCode }> = {
  birth: { word: 'birth date', code: 'exchange.issue.date_birth' },
  death: { word: 'death date', code: 'exchange.issue.date_death' },
  marriage: { word: 'marriage date', code: 'exchange.issue.date_marriage' },
  start: { word: 'start date', code: 'exchange.issue.date_start' },
  divorce: { word: 'divorce date', code: 'exchange.issue.date_divorce' },
  end: { word: 'end date', code: 'exchange.issue.date_end' },
  event: { word: 'date', code: 'exchange.issue.date_event' },
};

const CHUNK = 120; // characters per line, before escaping: keeps every line under GEDCOM's 255
/** Nobody without a death record is taken as living who would be older than this. */
const MAX_AGE = 110;
/** The youngest a parent or a partner is assumed to be, to date a person from their children and partnerships. */
const MIN_PARENT_AGE = 12;
const UNION_KINDS: UnionKind[] = ['marriage', 'partnership', 'betrothal', 'other'];
const PARENT_KINDS: ParentKind[] = ['biological', 'adoptive', 'foster', 'step'];
const CONFIDENCES: Confidence[] = ['certain', 'probable', 'disputed'];
const ID = /^[A-Za-z0-9_.-]{1,80}$/;

/** Tags a Kindred file reads or writes, or that carry nothing of interest. Anything else is reported as skipped. */
const KNOWN = new Set([
  'HEAD', 'INDI', 'FAM', 'TRLR', 'SUBM', 'CHAR', 'GEDC', 'VERS', 'FORM', 'DATE', 'TIME', 'NAME', 'GIVN', 'SURN', 'TYPE',
  'SEX', 'BIRT', 'DEAT', 'PLAC', 'TITL', 'NICK', 'OCCU', 'NOTE', 'OBJE', 'FILE', 'FAMC', 'FAMS', 'PEDI', 'HUSB', 'WIFE',
  'CHIL', 'MARR', 'DIV', 'CONC', 'CONT', 'CHAN', 'REFN', 'RIN',
  '_KINDRED_ID', '_KINDRED_KIND', '_KINDRED_CONFIDENCE', '_KINDRED_LIVING', '_KINDRED_BEGAN', '_KINDRED_END',
  '_KINDRED_TREE', '_KINDRED_NAME',
  'SOUR', 'PAGE', 'QUAY', 'DATA', 'TEXT', 'AUTH', 'PUBL', 'ABBR', 'EVEN', 'BAPM', 'CHR', 'CONF', 'BARM', 'BASM', 'EDUC', 'GRAD', 'RESI',
  'EMIG', 'IMMI', 'NATU', 'RETI', 'BURI', 'CREM', 'CENS', '_MILT',
  '_KINDRED_EVENT', '_KINDRED_TYPE', '_KINDRED_PARENT', '_KINDRED_DOC', '_KINDRED_MEDIA', '_KINDRED_DATE',
]);

/** Each event type's GEDCOM tag. EVEN carries a TYPE: the English name below, or a custom event's label. */
const EVENT_TAG: Record<EventType, string> = {
  baptism: 'BAPM', christening: 'CHR', confirmation: 'CONF', 'bar-bat-mitzvah': 'BARM', education: 'EDUC', graduation: 'GRAD',
  military: 'EVEN', occupation: 'OCCU', residence: 'RESI', emigration: 'EMIG', immigration: 'IMMI', naturalisation: 'NATU',
  engagement: 'EVEN', retirement: 'RETI', burial: 'BURI', cremation: 'CREM', census: 'CENS', award: 'EVEN', custom: 'EVEN',
};
const EVEN_TYPE: Partial<Record<EventType, string>> = { military: 'Military service', engagement: 'Engagement', award: 'Award' };
/** Tags read as events, beyond those Kindred writes: a bat mitzvah and the common military extension. */
const TAG_EVENT: Record<string, EventType> = {
  ...Object.fromEntries(Object.entries(EVENT_TAG).filter(([, tag]) => tag !== 'EVEN').map(([type, tag]) => [tag, type as EventType])),
  BASM: 'bar-bat-mitzvah', _MILT: 'military',
};
const QUAY: Record<Quality, string> = { original: '3', derivative: '2', unsure: '1' };
const qualityOf = (v: string | undefined): Quality | null => (v === '3' ? 'original' : v === '2' ? 'derivative' : v === '1' || v === '0' ? 'unsure' : null);

const pedi = { biological: 'birth', adoptive: 'adopted', foster: 'foster' } as const;

// ---------- writing ----------

const esc = (s: string) => s.replace(/@/g, '@@');
const unesc = (s: string) => s.replace(/@@/g, '@');

/**
 * Splits a line into pieces of at most CHUNK characters (code points, so no surrogate pair is cut). GEDCOM 5.5.1 asks
 * for CONC to be split at a non-space, because many readers trim the spaces around a value: a cut is moved back until
 * neither side of it is whitespace. Only a run of whitespace longer than a whole piece is cut inside it.
 */
function chunks(s: string): string[] {
  const cps = Array.from(s);
  if (cps.length <= CHUNK) return [s];
  const out: string[] = [];
  const space = (c: string | undefined) => c !== undefined && /\s/.test(c);
  let i = 0;
  while (cps.length - i > CHUNK) {
    let end = i + CHUNK;
    while (end > i + 1 && (space(cps[end - 1]) || space(cps[end]))) end--;
    if (end === i + 1 && (space(cps[end - 1]) || space(cps[end]))) end = i + CHUNK;
    out.push(cps.slice(i, end).join(''));
    i = end;
  }
  out.push(cps.slice(i).join(''));
  return out;
}

/** Writes lines with CONT for each newline and CONC for each piece too long for one line. */
function emitText(out: string[], level: number, tag: string, value: string) {
  value.split(/\r\n|\r|\n/).forEach((ln, i) => {
    const lvl = i === 0 ? level : level + 1;
    const t = i === 0 ? tag : 'CONT';
    chunks(ln).forEach((c, j) => {
      if (j === 0) out.push(c === '' ? `${lvl} ${t}` : `${lvl} ${t} ${esc(c)}`);
      else out.push(`${lvl + 1} CONC ${esc(c)}`);
    });
  });
}

/** The Kindred date as a GEDCOM DATE sub-line pair, only when there is a date. */
const dateLine = (out: string[], level: number, date: string | null) => {
  if (date) out.push(`${level} DATE ${toGedcomDate(date)}`);
};

export interface SourceAttachment { path: string; format: string; title: string }

/**
 * A tree as GEDCOM 5.5.1 text (CRLF). `losses` lists what the format cannot carry, for the export's report.
 * People are written in id order and families in the order partnerships are; the output is deterministic.
 */
export function writeGedcom(tree: ExTree, now: Date = new Date(), attachments?: ReadonlyMap<string, SourceAttachment[]>): { text: string; losses: string[] } {
  const out: string[] = [];
  const losses: string[] = [];
  const byId = new Map(tree.people.map((p) => [p.id, p]));
  const people = [...tree.people].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const xrefOf = new Map(people.map((p, i) => [p.id, `@I${i + 1}@`]));
  const named = (id: string) => byId.get(id)?.given ?? id;

  // Sources and their citations, grouped by the fact each one is about.
  const sources = [...(tree.sources ?? [])].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const sourXref = new Map(sources.map((s, i) => [s.id, `@S${i + 1}@`]));
  const citesOf = new Map<string, ExCitation[]>();
  const citeKey = (c: ExCitation) => {
    const t = c.target;
    return t.fact === 'event' ? `event:${t.event}` : t.fact === 'partnership' ? `partnership:${t.partnership}` : t.fact === 'parent' ? `parent:${t.child}` : `${t.fact}:${t.person}`;
  };
  for (const c of tree.citations ?? []) if (sourXref.has(c.source)) citesOf.set(citeKey(c), [...(citesOf.get(citeKey(c)) ?? []), c]);
  let unwritten = 0;
  const writeCites = (level: number, key: string, only?: (c: ExCitation) => boolean) => {
    for (const c of citesOf.get(key) ?? []) {
      if (only && !only(c)) continue;
      out.push(`${level} SOUR ${sourXref.get(c.source)}`);
      if (c.page) emitText(out, level + 1, 'PAGE', c.page);
      if (c.quality) out.push(`${level + 1} QUAY ${QUAY[c.quality]}`);
      if (c.transcription) {
        out.push(`${level + 1} DATA`);
        emitText(out, level + 2, 'TEXT', c.transcription);
      }
      if (c.target.fact === 'parent') out.push(`${level + 1} _KINDRED_PARENT ${xrefOf.get(c.target.parent)}`);
      out.push(`${level + 1} _KINDRED_ID ${esc(c.id)}`);
    }
  };
  const eventsOf = new Map<string, ExEvent[]>();
  for (const e of tree.events ?? []) if (byId.has(e.person)) eventsOf.set(e.person, [...(eventsOf.get(e.person) ?? []), e]);

  // Families: one per partnership, then one per set of parents without a partnership.
  type Fam = { xref: string; union: ExUnion | null; spouses: string[]; children: string[]; links: Map<string, ExParent> };
  const fams: Fam[] = [];
  const unions = tree.unions
    .filter((u) => u.a !== u.b && byId.has(u.a) && byId.has(u.b))
    .sort((x, y) => (x.start ?? '').localeCompare(y.start ?? '') || x.id.localeCompare(y.id));
  const pairKey = (ids: string[]) => [...ids].sort().join('|');
  const unionFam = new Map<string, Fam>();
  for (const u of unions) {
    const f: Fam = { xref: '', union: u, spouses: [u.a, u.b], children: [], links: new Map() };
    fams.push(f);
    if (!unionFam.has(pairKey([u.a, u.b]))) unionFam.set(pairKey([u.a, u.b]), f);
  }
  // A child's parents are grouped by kind and confidence, and each group is one family for that child. So a birth
  // parent and a step parent are two families (GEDCOM's FAMC is per child and per family), and each keeps its kind.
  const linksOf = new Map<string, ExParent[]>();
  for (const l of tree.parents) {
    if (!byId.has(l.child) || !byId.has(l.parent) || l.child === l.parent) continue;
    linksOf.set(l.child, [...(linksOf.get(l.child) ?? []), l]);
  }
  const parentFam = new Map<string, Fam>();
  for (const child of [...linksOf.keys()].sort()) {
    const groups = new Map<string, ExParent[]>();
    for (const l of linksOf.get(child)!) {
      const k = `${l.kind}|${l.confidence}`;
      groups.set(k, [...(groups.get(k) ?? []), l]);
    }
    for (const group of groups.values()) {
      let ps = [...new Set(group.map((l) => l.parent))].sort();
      if (ps.length > 2) {
        losses.push(`${named(child)} has ${ps.length} parents of one kind; a GEDCOM family holds two, so only the first two are written`);
        ps = ps.slice(0, 2);
      }
      const key = pairKey(ps);
      let f = (ps.length === 2 ? unionFam.get(key) : undefined) ?? parentFam.get(key);
      if (!f) {
        f = { xref: '', union: null, spouses: ps, children: [], links: new Map() };
        fams.push(f);
        parentFam.set(key, f);
      }
      if (!f.children.includes(child)) {
        f.children.push(child);
        f.links.set(child, group[0]);
      }
    }
  }
  fams.forEach((f, i) => (f.xref = `@F${i + 1}@`));

  const famcOf = new Map<string, Fam[]>();
  for (const f of fams) for (const c of f.children) famcOf.set(c, [...(famcOf.get(c) ?? []), f]);
  const famsOf = new Map<string, Fam[]>();
  for (const f of fams) for (const s of f.spouses) famsOf.set(s, [...(famsOf.get(s) ?? []), f]);

  // ----- header -----
  out.push('0 HEAD', '1 SOUR Kindred', '2 VERS 2', '2 NAME Kindred', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8');
  out.push(`1 DATE ${toGedcomDate(now.toISOString().slice(0, 10))}`, '1 SUBM @SUBM@');
  out.push(`1 _KINDRED_TREE ${tree.id}`);
  emitText(out, 1, '_KINDRED_NAME', tree.name);
  out.push('0 @SUBM@ SUBM', '1 NAME Kindred');

  // ----- people -----
  for (const p of people) {
    out.push(`0 ${xrefOf.get(p.id)} INDI`);
    out.push(`1 _KINDRED_ID ${esc(p.id)}`);
    if (p.living) out.push('1 _KINDRED_LIVING Y');
    writeNames(out, p, () => writeCites(2, `name:${p.id}`));
    if (p.sex) out.push(`1 SEX ${p.sex.toUpperCase()}`);
    if (p.title) emitText(out, 1, 'TITL', p.title);
    if (p.nickname) emitText(out, 1, 'NICK', p.nickname);
    if (p.occupation) emitText(out, 1, 'OCCU', p.occupation);
    if (p.born || p.bornPlace || citesOf.has(`birth:${p.id}`)) {
      out.push('1 BIRT');
      dateLine(out, 2, p.born);
      if (p.bornPlace) emitText(out, 2, 'PLAC', p.bornPlace);
      writeCites(2, `birth:${p.id}`);
    }
    if (!p.living || p.died || p.diedPlace) {
      if (p.died || p.diedPlace) {
        out.push('1 DEAT');
        dateLine(out, 2, p.died);
        if (p.diedPlace) emitText(out, 2, 'PLAC', p.diedPlace);
      } else out.push('1 DEAT Y');
      writeCites(2, `death:${p.id}`);
    } else unwritten += citesOf.get(`death:${p.id}`)?.length ?? 0;
    for (const e of eventsOf.get(p.id) ?? []) {
      const tag = EVENT_TAG[e.type];
      const value = e.type === 'custom' ? '' : (e.label ?? '');
      out.push(value ? `1 ${tag} ${esc(value.replace(/\s*[\r\n]+\s*/g, ' '))}` : `1 ${tag}`);
      if (tag === 'EVEN') emitText(out, 2, 'TYPE', e.type === 'custom' ? (e.label ?? 'Event') : EVEN_TYPE[e.type]!);
      if (tag === 'EVEN' && e.type !== 'custom') out.push(`2 _KINDRED_TYPE ${e.type}`);
      if (tag === 'OCCU') out.push('2 _KINDRED_EVENT Y');
      out.push(`2 _KINDRED_ID ${esc(e.id)}`);
      if (e.date && e.endDate) out.push(`2 DATE FROM ${toGedcomDate(e.date)} TO ${toGedcomDate(e.endDate)}`);
      else if (e.endDate) out.push(`2 DATE TO ${toGedcomDate(e.endDate)}`);
      else dateLine(out, 2, e.date);
      if (e.place) emitText(out, 2, 'PLAC', e.place);
      if (e.note) emitText(out, 2, 'NOTE', e.note);
      writeCites(2, `event:${e.id}`);
    }
    if (p.bio) emitText(out, 1, 'NOTE', p.bio);
    if (p.portrait) out.push('1 OBJE', `2 FORM ${extOf(p.portrait.mime)}`, `2 FILE ${esc(p.portrait.key)}`, '2 TITL portrait');
    for (const f of famcOf.get(p.id) ?? []) {
      const l = f.links.get(p.id);
      out.push(`1 FAMC ${f.xref}`);
      if (l && l.kind in pedi) out.push(`2 PEDI ${pedi[l.kind as keyof typeof pedi]}`);
      if (l) out.push(`2 _KINDRED_KIND ${l.kind}`);
      if (l && l.confidence !== 'certain') out.push(`2 _KINDRED_CONFIDENCE ${l.confidence}`);
      // Only the links this family holds for this child: a parent of another kind has a family of their own.
      const held = new Set(f.spouses.filter((s) => tree.parents.some((x) => x.child === p.id && x.parent === s && `${x.kind}|${x.confidence}` === (l ? `${l.kind}|${l.confidence}` : ''))));
      writeCites(2, `parent:${p.id}`, (c) => c.target.fact === 'parent' && held.has(c.target.parent));
    }
    for (const f of famsOf.get(p.id) ?? []) out.push(`1 FAMS ${f.xref}`);
  }

  // ----- families -----
  for (const f of fams) {
    const sp = f.spouses.map((id) => byId.get(id)!);
    const husband = sp.find((p) => p.sex === 'm') ?? sp[0];
    const wife = sp.find((p) => p !== husband);
    out.push(`0 ${f.xref} FAM`);
    if (f.union) out.push(`1 _KINDRED_ID ${esc(f.union.id)}`, `1 _KINDRED_KIND ${f.union.kind}`);
    else out.push('1 _KINDRED_KIND parents');
    out.push(`1 HUSB ${xrefOf.get(husband.id)}`);
    if (wife) out.push(`1 WIFE ${xrefOf.get(wife.id)}`);
    const u = f.union;
    if (u) {
      if (u.kind === 'marriage') {
        out.push('1 MARR');
        dateLine(out, 2, u.start);
        if (u.place) emitText(out, 2, 'PLAC', u.place);
        writeCites(2, `partnership:${u.id}`);
      } else if (u.start || u.place || citesOf.has(`partnership:${u.id}`)) {
        out.push('1 _KINDRED_BEGAN');
        dateLine(out, 2, u.start);
        if (u.place) emitText(out, 2, 'PLAC', u.place);
        writeCites(2, `partnership:${u.id}`);
      }
      if (u.end) {
        if (u.endReason === 'divorce') {
          out.push('1 DIV', `2 DATE ${toGedcomDate(u.end)}`);
        } else {
          emitText(out, 1, '_KINDRED_END', u.endReason ?? '');
          out.push(`2 DATE ${toGedcomDate(u.end)}`);
        }
      }
    }
    for (const c of f.children) out.push(`1 CHIL ${xrefOf.get(c)}`);
  }

  // ----- sources -----
  for (const src of sources) {
    out.push(`0 ${sourXref.get(src.id)} SOUR`, `1 _KINDRED_ID ${esc(src.id)}`);
    emitText(out, 1, 'TITL', src.title);
    if (src.author) emitText(out, 1, 'AUTH', src.author);
    if (src.publication) emitText(out, 1, 'PUBL', src.publication);
    if (src.reference) emitText(out, 1, 'REFN', src.reference);
    if (src.date) out.push(`1 _KINDRED_DATE ${src.date}`);
    if (src.note) emitText(out, 1, 'NOTE', src.note);
    if (src.document) out.push(`1 _KINDRED_DOC ${esc(src.document)}`);
    for (const file of attachments?.get(src.id) ?? []) {
      out.push('1 OBJE', `2 FILE ${file.path}`, `3 FORM ${file.format}`);
      emitText(out, 2, 'TITL', file.title);
    }
    if (src.media) out.push(`1 _KINDRED_MEDIA ${esc(src.media)}`);
  }
  out.push('0 TRLR');
  const text = out.join('\r\n') + '\r\n';

  // ----- what the format leaves out -----
  // English sentences that the export report translates: each has a key in i18n/areas/exchange.ts.
  const lost = (n: number, one: string, other: string) => {
    if (n) losses.push(`${n} ${n === 1 ? one : other}`);
  };
  lost(tree.extras.stories, 'story, memory or saying is not exported', 'stories, memories and sayings are not exported');
  lost(tree.extras.fields, 'contact detail or other field is not exported (they hold private data)', 'contact details and other fields are not exported (they hold private data)');
  lost(tree.extras.proposals ?? 0, 'coat-of-arms proposal is not exported', 'coat-of-arms proposals are not exported');
  lost(tree.extras.suggestions ?? 0, 'suggestion (waiting or decided) and its files are not exported', 'suggestions (waiting or decided) and their files are not exported');
  if (!attachments) lost(tree.extras.sourceFiles ?? 0, 'file of a source is not exported', 'files of sources are not exported');
  lost(tree.extras.houses, 'house and its arms are not exported', 'houses and their arms are not exported');
  lost(tree.extras.places, 'place coordinate is not exported; place names are', 'place coordinates are not exported; place names are');
  lost(people.filter((p) => p.epithet).length, 'epithet is not exported', 'epithets are not exported');
  lost(unwritten, 'citation of the death of someone marked living is not exported', 'citations of the deaths of people marked living are not exported');
  lost(people.filter((p) => p.portrait).length, 'portrait is referenced by its media key only; the picture is not included', 'portraits are referenced by their media key only; the pictures are not included');
  return { text, losses };
}

function writeNames(out: string[], p: ExPerson, birthNameCites: () => void = () => {}) {
  // A name is one line. In NAME a "/" would end the surname, so it is written as "∕" (U+2215) there and read back as
  // "/"; GIVN and SURN have no such marker and carry the name as it is.
  const line = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ');
  const inName = (s: string) => line(s).replace(/\//g, '∕');
  const given = line(p.given);
  const surname = line(p.surname ?? '');
  // Further given names read as one name in the NAME line; GIVN lists them separated by commas (GEDCOM 5.5.1), which is
  // how the reader tells them from a single given name that holds several words, which stays whole.
  const further = p.furtherGiven.map(line);
  out.push(`1 NAME ${esc([given, ...further].map(inName).join(' '))} /${esc(inName(surname))}/`);
  out.push(`2 GIVN ${esc([given, ...further].join(further.length ? ', ' : ' '))}`);
  if (surname) out.push(`2 SURN ${esc(surname)}`);
  birthNameCites();
  const cg = line(p.currentGiven ?? p.given);
  const cs = line(p.currentSurname ?? p.surname ?? '');
  if (cg !== given || cs !== surname) {
    out.push(`1 NAME ${esc(inName(cg))} /${esc(inName(cs))}/`, `2 GIVN ${esc(cg)}`);
    if (cs) out.push(`2 SURN ${esc(cs)}`);
    out.push('2 TYPE married');
  }
}

const extOf = (mime: string) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' })[mime] ?? 'bin';

// ---------- reading ----------

interface GNode {
  level: number;
  tag: string;
  value: string;
  xref: string | null;
  children: GNode[];
}

/** A person as the file gives them. `id` is the file's own key; `preferredId` is the _KINDRED_ID, if it had one. */
export interface IncomingPerson extends ExPerson {
  preferredId: string | null;
}

export interface IncomingUnion extends ExUnion {
  preferredId: string | null;
  /** The file's own key for this family (its FAM xref), which citations of it name. */
  key?: string;
}

/** A life event as the file gives it. `key` is unique in the file; `person` is the person's file key. */
export interface IncomingEvent extends Omit<ExEvent, 'id'> {
  key: string;
  preferredId: string | null;
}

/** A source as the file gives it: a SOUR record (`key` is its xref), or a SOUR line with only text (`key` is that text). */
export interface IncomingSource extends Omit<ExSource, 'id'> {
  key: string;
  preferredId: string | null;
  /** The file gave no title (no TITL or ABBR): `title` was made from the source's text, or is the words for "untitled". */
  untitled?: boolean;
}

/** A title from the start of a source's text: its first line, cut at a word near 80 characters. */
function titleFromText(text: string): string {
  const line = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).find(Boolean) ?? '';
  if (line.length <= 80) return line;
  const cut = line.slice(0, 80);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : 80).trimEnd()}…`;
}

/** The fact a citation in the file is about, by the file's keys (a partnership by its FAM xref). */
export type IncomingFact =
  | { fact: 'birth' | 'death' | 'name'; person: string }
  | { fact: 'event'; event: string }
  | { fact: 'partnership'; union: string }
  | { fact: 'parent'; child: string; parent: string };

export interface IncomingCitation {
  source: string;
  target: IncomingFact;
  page: string | null;
  quality: Quality | null;
  transcription: string;
  preferredId: string | null;
}

/** What a file says about a family: its people, parent links and partnerships, keyed by the file's own keys. */
export interface Incoming {
  tree: { id: string | null; name: string | null };
  people: IncomingPerson[];
  parents: ExParent[];
  unions: IncomingUnion[];
  /** Life events, sources and citations (absent from what an older reader made: treated as none). */
  events?: IncomingEvent[];
  sources?: IncomingSource[];
  citations?: IncomingCitation[];
  /** Portraits the file refers to. Their pictures are not in the text, so they are only counted. */
  pictures: number;
  issues: Issue[];
}

const LINE = /^(\d+)(?:\s+(@[^@\s]+@))?\s+([A-Za-z_][A-Za-z0-9_]*)(?: (.*))?$/;

/**
 * Reads a GEDCOM file. Throws only when it holds no people or families at all; everything else is reported. `now` is
 * the day the file is read, to tell who cannot be living any more. `untitled` is the title, in the reader's language, of a
 * source the file gives neither a title nor any text.
 */
export function readGedcom(text: string, now: Date = new Date(), untitled = 'Untitled source'): Incoming {
  const issues: Issue[] = [];
  const roots: GNode[] = [];
  const stack: GNode[] = [];
  text
    .replace(/^﻿/, '')
    .split(/\r\n|\r|\n/)
    .forEach((raw, i) => {
      if (raw.trim() === '') return;
      // Only the indentation before the level goes: the spaces at the end of a value are part of it (a CONC or CONT
      // line can end with the space before the next word, or with a Markdown hard break).
      const m = LINE.exec(raw.replace(/^\s+/, ''));
      if (!m) {
        issues.push({ level: 'skipped', code: 'exchange.issue.line_skipped', vars: { line: i + 1 }, message: `Line ${i + 1} is not GEDCOM and was skipped` });
        return;
      }
      const level = Number(m[1]);
      const tag = m[3];
      const value = m[4] ?? '';
      if (tag === 'CONC' || tag === 'CONT') {
        const owner = stack[level - 1];
        if (!owner) return;
        owner.value += tag === 'CONT' ? `\n${unesc(value)}` : unesc(value);
        // Lines nested under this one (a CONC under a CONT) still belong to the same owner.
        stack[level] = owner;
        stack.length = level + 1;
        return;
      }
      const isPointer = /^@[^@\s]+@$/.test(value);
      const node: GNode = { level, tag, value: isPointer ? value : unesc(value), xref: m[2] ?? null, children: [] };
      if (level === 0) roots.push(node);
      else {
        const parent = stack[level - 1];
        if (!parent) {
          issues.push({ level: 'skipped', code: 'exchange.issue.line_orphan', vars: { line: i + 1 }, message: `Line ${i + 1} sits under nothing and was skipped` });
          return;
        }
        parent.children.push(node);
      }
      stack[level] = node;
      stack.length = level + 1;
    });

  // Every value but a NOTE is one short fact (a name, a date, a place, a pointer), so the spaces around it are not part
  // of it. A NOTE is a biography and keeps every character.
  const tidy = (n: GNode) => {
    if (n.tag !== 'NOTE') n.value = n.value.trim();
    n.children.forEach(tidy);
  };
  roots.forEach(tidy);

  // Tags Kindred does not read, counted once each.
  const skipped = new Map<string, number>();
  const walk = (n: GNode) => {
    for (const c of n.children) {
      if (!KNOWN.has(c.tag)) skipped.set(c.tag, (skipped.get(c.tag) ?? 0) + 1);
      else walk(c);
    }
  };
  for (const r of roots) {
    if (r.tag === 'HEAD') continue; // the header names the program that wrote the file; that is not data
    if (!KNOWN.has(r.tag)) skipped.set(r.tag, (skipped.get(r.tag) ?? 0) + 1);
    else walk(r);
  }
  for (const [tag, n] of skipped) {
    issues.push({ level: 'skipped', code: 'exchange.issue.tag_skipped', vars: { tag, count: n }, message: `Skipped ${n}× ${tag}: Kindred does not import it` });
  }

  const head = roots.find((r) => r.tag === 'HEAD');
  const charset = head?.children.find((c) => c.tag === 'CHAR')?.value.toUpperCase();
  // The import page decodes the file by its CHAR line before it gets here (encoding.ts); only a character set that
  // decoding does not know was read as UTF-8.
  if (charset && !charsetOf(charset)) {
    issues.push({ level: 'warning', code: 'exchange.issue.charset', vars: { charset }, message: `The file says it uses ${charset}; it was read as UTF-8` });
  }
  const unreadable = text.match(/\uFFFD/g)?.length ?? 0;
  if (unreadable) {
    issues.push({
      level: 'warning',
      code: 'exchange.issue.unreadable',
      vars: { count: unreadable },
      message: `${unreadable} character${unreadable === 1 ? '' : 's'} could not be read and ${unreadable === 1 ? 'is' : 'are'} shown as �`,
    });
  }

  const first = (n: GNode | undefined, tag: string) => n?.children.find((c) => c.tag === tag);
  const all = (n: GNode | undefined, tag: string) => n?.children.filter((c) => c.tag === tag) ?? [];
  const id = (s: string | undefined) => (s && ID.test(s) ? s : null);
  /** A date from the file. A date Kindred cannot hold exactly is kept as near as it can be, and the reader is told why. */
  const parseDate = (text: string | undefined, event: DateEvent, subject: string): string | null => {
    if (!text) return null;
    const p = fromGedcomDate(text);
    if (p.note) {
      const { word, code } = DATE_EVENT[event];
      issues.push({ level: 'warning', code, vars: { subject, note: p.note, noteKey: p.noteKey!, ...p.noteVars }, message: `${word} of ${subject}: ${p.note}` });
    }
    return p.date;
  };

  // ----- people -----
  const indis = roots.filter((r) => r.tag === 'INDI' && r.xref);
  const known = new Set(indis.map((r) => r.xref!));
  const famcKind = new Map<string, Map<string, { kind: ParentKind; confidence: Confidence }>>();
  // People the file says nothing about being alive or dead: no death record and no Kindred living mark.
  const unstated = new Set<string>();
  const events: IncomingEvent[] = [];
  const citations: IncomingCitation[] = [];
  const inlineSources = new Map<string, IncomingSource>();
  /** FAMC citations, resolved to parents once the families are read. */
  const famcCites: { child: string; fam: string; cites: { parent: string | null; cite: Omit<IncomingCitation, 'target'> }[] }[] = [];
  /** The citations under one fact's line. A SOUR with only text is a source of its own, one per distinct text. */
  const citesUnder = (n: GNode | undefined): { parent: string | null; cite: Omit<IncomingCitation, 'target'> }[] =>
    (n?.children ?? []).filter((c) => c.tag === 'SOUR' && c.value).map((c) => {
      let source = c.value;
      if (!/^@[^@\s]+@$/.test(source)) {
        const title = source.trim();
        source = `text:${title}`;
        if (!inlineSources.has(source)) inlineSources.set(source, { key: source, preferredId: null, title, author: null, publication: null, reference: null, date: null, note: '', document: null, media: null });
      }
      const data = first(c, 'DATA');
      const text = first(data, 'TEXT')?.value ?? first(c, 'TEXT')?.value ?? '';
      return {
        parent: first(c, '_KINDRED_PARENT')?.value ?? null,
        cite: { source, page: first(c, 'PAGE')?.value || null, quality: qualityOf(first(c, 'QUAY')?.value), transcription: text.trim(), preferredId: id(first(c, '_KINDRED_ID')?.value) },
      };
    });
  const people: IncomingPerson[] = indis.map((r) => {
    const key = r.xref!;
    const names = all(r, 'NAME');
    const married = (n: GNode) => n.children.some((c) => c.tag === 'TYPE' && /married/i.test(c.value));
    const birthName = names.find((n) => !married(n)) ?? names[0];
    const currentName = names.find((n) => married(n) && n !== birthName);
    const parseName = (n: GNode | undefined) => {
      if (!n) return { given: '', further: [] as string[], surname: null as string | null };
      const m = /^(.*?)\s*\/([^/]*)\/\s*(.*)$/.exec(n.value);
      // Kindred writes a "/" inside a name as "∕" in NAME, where "/" marks the surname (GIVN and SURN carry it as it is).
      const slash = (s: string) => s.replace(/∕/g, '/');
      let given = slash(m ? m[1] : n.value).trim();
      let surname = slash(m ? m[2] : '').trim();
      const givn = first(n, 'GIVN')?.value.trim();
      const surn = first(n, 'SURN')?.value.trim();
      if (givn) given = givn;
      if (surn) surname = surn;
      // A comma-separated GIVN is a list of given names: the first is the given name, the others are further ones.
      const names = givn?.includes(',') ? givn.split(',').map((x) => x.trim()).filter(Boolean) : [given];
      return { given: names[0] ?? given, further: names.slice(1), surname: surname || null };
    };
    let { given, further, surname } = parseName(birthName);
    if (!given) {
      given = 'Unnamed';
      issues.push({ level: 'warning', code: 'exchange.issue.no_given_name', vars: { id: key }, message: `${key} has no given name; it is called “Unnamed”` });
    }
    const cur = currentName ? parseName(currentName) : null;
    const sexTag = first(r, 'SEX')?.value.toUpperCase();
    const sex: Sex | null = sexTag === 'M' ? 'm' : sexTag === 'F' ? 'f' : sexTag === 'X' ? 'x' : null;
    const birth = first(r, 'BIRT');
    const death = first(r, 'DEAT');
    const dead = !!death && death.value.toUpperCase() !== 'N';
    const livingTag = first(r, '_KINDRED_LIVING')?.value.toUpperCase();
    if (!livingTag && !death) unstated.add(key);
    // One NOTE is the biography exactly as written; several are joined as paragraphs.
    const notes = all(r, 'NOTE').map((n) => n.value);
    const bio = notes.length === 1 ? notes[0] : notes.map((n) => n.trim()).filter(Boolean).join('\n\n');
    for (const c of citesUnder(birthName)) citations.push({ ...c.cite, target: { fact: 'name', person: key } });
    for (const c of citesUnder(birth)) citations.push({ ...c.cite, target: { fact: 'birth', person: key } });
    for (const c of citesUnder(death)) citations.push({ ...c.cite, target: { fact: 'death', person: key } });
    // Life events, in the file's order.
    let ord = 0;
    for (const n of r.children) {
      const known = TAG_EVENT[n.tag];
      if (!known && n.tag !== 'EVEN') continue;
      // The person's own occupation is an OCCU without a date or place; one with either, or marked as an event, is an event too.
      if (n.tag === 'OCCU' && !first(n, '_KINDRED_EVENT') && !first(n, 'DATE') && !first(n, 'PLAC')) continue;
      const typeTag = first(n, 'TYPE')?.value.trim() ?? '';
      const marked = first(n, '_KINDRED_TYPE')?.value.toLowerCase() as EventType | undefined;
      let type: EventType = known ?? 'custom';
      if (n.tag === 'EVEN') {
        const byName = (Object.entries(EVEN_TYPE) as [EventType, string][]).find(([, word]) => word.toLowerCase() === typeTag.toLowerCase())?.[0];
        type = marked && EVENT_TYPES.includes(marked) ? marked : byName ?? 'custom';
      }
      const value = n.value && n.value.toUpperCase() !== 'Y' ? n.value : '';
      const label = type === 'custom' ? (typeTag || value || 'Event') : (value || (known && typeTag ? typeTag : '') || null);
      const subject = `${given} (${label ?? type})`;
      const raw = first(n, 'DATE')?.value;
      const span = raw ? /^\s*(?:FROM\s+(.+?))?\s*(?:TO\s+(.+))?\s*$/i.exec(raw) : null;
      const ranged = !!span && /^\s*(FROM|TO)\b/i.test(raw ?? '');
      const evKey = `${key}#${ord}`;
      events.push({
        key: evKey,
        preferredId: id(first(n, '_KINDRED_ID')?.value),
        person: key,
        type,
        label: label || null,
        date: ranged ? parseDate(span![1], 'event', subject) : parseDate(raw, 'event', subject),
        endDate: ranged ? parseDate(span![2], 'event', subject) : null,
        place: first(n, 'PLAC')?.value || null,
        note: all(n, 'NOTE').map((x) => x.value).join('\n\n').trim(),
        ord: ord++,
      });
      for (const c of citesUnder(n)) citations.push({ ...c.cite, target: { fact: 'event', event: evKey } });
    }
    for (const f of all(r, 'FAMC')) {
      const fc = citesUnder(f);
      if (fc.length) famcCites.push({ child: key, fam: f.value, cites: fc });
      const kindTag = first(f, '_KINDRED_KIND')?.value.toLowerCase() as ParentKind | undefined;
      const pediTag = first(f, 'PEDI')?.value.toLowerCase();
      const conf = first(f, '_KINDRED_CONFIDENCE')?.value.toLowerCase() as Confidence | undefined;
      const kind: ParentKind = kindTag && PARENT_KINDS.includes(kindTag) ? kindTag : pediTag === 'adopted' ? 'adoptive' : pediTag === 'foster' ? 'foster' : 'biological';
      if (!famcKind.has(key)) famcKind.set(key, new Map());
      famcKind.get(key)!.set(f.value, { kind, confidence: conf && CONFIDENCES.includes(conf) ? conf : 'certain' });
    }
    return {
      id: key,
      preferredId: id(first(r, '_KINDRED_ID')?.value),
      given,
      furtherGiven: further,
      surname,
      // A null current name means "the same as the birth name", as in the database.
      currentGiven: cur && allGiven(cur.given, cur.further) !== allGiven(given, further) ? allGiven(cur.given, cur.further) : null,
      currentSurname: cur && cur.surname !== surname ? cur.surname : null,
      sex,
      born: parseDate(first(birth, 'DATE')?.value, 'birth', given),
      bornPlace: first(birth, 'PLAC')?.value ?? null,
      died: parseDate(first(death, 'DATE')?.value, 'death', given),
      diedPlace: first(death, 'PLAC')?.value ?? null,
      living: livingTag ? livingTag === 'Y' : !dead,
      title: first(r, 'TITL')?.value || null,
      epithet: null,
      occupation: all(r, 'OCCU').find((o) => !first(o, '_KINDRED_EVENT'))?.value || null,
      nickname: first(r, 'NICK')?.value || null,
      bio: bio.trim() ? bio : null,
      portrait: null,
    };
  });
  const pictures = indis.reduce((n, r) => n + all(r, 'OBJE').length, 0);

  // ----- families: parent links and partnerships -----
  const parents: ExParent[] = [];
  const unions: IncomingUnion[] = [];
  const seenLink = new Set<string>();
  const famSpouses = new Map<string, string[]>();
  for (const f of roots.filter((r) => r.tag === 'FAM' && r.xref)) {
    const xref = f.xref!;
    const spouses = [first(f, 'HUSB')?.value, first(f, 'WIFE')?.value].filter((s): s is string => !!s && known.has(s));
    const children = all(f, 'CHIL').map((c) => c.value).filter((c) => known.has(c));
    for (const bad of [first(f, 'HUSB')?.value, first(f, 'WIFE')?.value, ...all(f, 'CHIL').map((c) => c.value)]) {
      if (bad && !known.has(bad)) {
        issues.push({ level: 'warning', code: 'exchange.issue.unknown_ref', vars: { family: xref, person: bad }, message: `${xref} refers to ${bad}, who is not in the file` });
      }
    }
    for (const c of children) {
      const k = famcKind.get(c)?.get(xref) ?? { kind: 'biological' as ParentKind, confidence: 'certain' as Confidence };
      for (const s of spouses) {
        if (s === c || seenLink.has(`${c}|${s}`)) continue;
        seenLink.add(`${c}|${s}`);
        parents.push({ child: c, parent: s, kind: k.kind, confidence: k.confidence });
      }
    }

    famSpouses.set(xref, spouses);
    const marr = first(f, 'MARR');
    const div = first(f, 'DIV');
    const ended = first(f, '_KINDRED_END');
    const began = first(f, '_KINDRED_BEGAN');
    const famKind = first(f, '_KINDRED_KIND')?.value.toLowerCase();
    let kind: UnionKind | null = null;
    if (famKind === 'parents') kind = null;
    else if (famKind && UNION_KINDS.includes(famKind as UnionKind)) kind = famKind as UnionKind;
    else if (marr || div) kind = 'marriage';
    if (!kind) continue;
    if (spouses.length !== 2) {
      issues.push({
        level: 'warning',
        code: 'exchange.issue.union_spouses',
        vars: { family: xref },
        message: `${xref}: a marriage or partnership needs two spouses; it was not imported as one`,
      });
      continue;
    }
    for (const c of [...citesUnder(marr), ...citesUnder(began)]) citations.push({ ...c.cite, target: { fact: 'partnership', union: xref } });
    const u: IncomingUnion = {
      key: xref,
      id: first(f, '_KINDRED_ID')?.value ?? xref,
      preferredId: id(first(f, '_KINDRED_ID')?.value),
      a: spouses[0],
      b: spouses[1],
      kind,
      start: null,
      end: null,
      endReason: null,
      place: null,
    };
    if (kind === 'marriage' && marr) {
      u.start = parseDate(first(marr, 'DATE')?.value, 'marriage', xref);
      u.place = first(marr, 'PLAC')?.value ?? null;
    } else if (began) {
      u.start = parseDate(first(began, 'DATE')?.value, 'start', xref);
      u.place = first(began, 'PLAC')?.value ?? null;
    }
    if (div) {
      u.end = parseDate(first(div, 'DATE')?.value, 'divorce', xref);
      u.endReason = 'divorce';
    } else if (ended) {
      u.end = parseDate(first(ended, 'DATE')?.value, 'end', xref);
      u.endReason = ended.value || null;
    }
    unions.push(u);
  }

  // Other programs often write no death record for an old ancestor. Someone who would be over MAX_AGE now, by their
  // own dates or by their children's, grandchildren's or partnerships' (a parent or partner is at least MIN_PARENT_AGE),
  // is taken as having died on a date not known, which is how Kindred holds that: not living, and no death date.
  const childrenOf = new Map<string, string[]>();
  for (const l of parents) childrenOf.set(l.parent, [...(childrenOf.get(l.parent) ?? []), l.child]);
  const ownYears = new Map<string, number[]>();
  const noteYear = (key: string, y: number) => {
    if (!isNaN(y)) ownYears.set(key, [...(ownYears.get(key) ?? []), y]);
  };
  for (const p of people) [p.born, p.died].forEach((d) => noteYear(p.id, yearIn(d)));
  for (const u of unions) for (const d of [u.start, u.end]) for (const k of [u.a, u.b]) noteYear(k, yearIn(d) - MIN_PARENT_AGE);
  /** The latest year a person can have been born in, by what the file says; NaN when nothing says. */
  const bornBy = new Map<string, number>();
  const latestBirth = (key: string, path: Set<string>): number => {
    if (bornBy.has(key)) return bornBy.get(key)!;
    if (path.has(key)) return NaN; // a loop in the file: the reader reports it elsewhere
    path.add(key);
    const years = [...(ownYears.get(key) ?? [])];
    for (const c of childrenOf.get(key) ?? []) years.push(latestBirth(c, path) - MIN_PARENT_AGE);
    path.delete(key);
    const known = years.filter((y) => !isNaN(y));
    const y = known.length ? Math.min(...known) : NaN;
    bornBy.set(key, y);
    return y;
  };
  let presumedDead = 0;
  for (const p of people) {
    if (!unstated.has(p.id)) continue;
    if (latestBirth(p.id, new Set()) < now.getUTCFullYear() - MAX_AGE) {
      p.living = false;
      presumedDead++;
    }
  }
  if (presumedDead) {
    issues.push({
      level: 'warning',
      code: 'exchange.issue.presumed_dead',
      vars: { count: presumedDead, years: MAX_AGE },
      message: `${presumedDead} ${presumedDead === 1 ? 'person has' : 'people have'} no death record but would be over ${MAX_AGE} now, so ${presumedDead === 1 ? 'is' : 'are'} imported as died, date unknown`,
    });
  }

  // A parent link's citation names its parent (_KINDRED_PARENT); one from another program is about both parents of that family.
  for (const { child, fam, cites } of famcCites) {
    for (const { parent, cite } of cites) {
      for (const s of parent ? [parent] : famSpouses.get(fam) ?? []) {
        if (s !== child && parents.some((l) => l.child === child && l.parent === s)) citations.push({ ...cite, target: { fact: 'parent', child, parent: s } });
      }
    }
  }
  const sources: IncomingSource[] = [
    ...roots.filter((r) => r.tag === 'SOUR' && r.xref).map((r): IncomingSource => {
      const date = first(r, '_KINDRED_DATE')?.value;
      // The source's own text ("text from source") is kept in its note, after any NOTE.
      const text = (first(r, 'TEXT')?.value ?? first(first(r, 'DATA'), 'TEXT')?.value ?? '').trim();
      // Without a title of its own, the start of its text, else the words for "untitled"; never the file's xref.
      const given = (first(r, 'TITL')?.value || first(r, 'ABBR')?.value || '').trim();
      return {
        key: r.xref!,
        preferredId: id(first(r, '_KINDRED_ID')?.value),
        title: given || titleFromText(text) || untitled,
        ...(!given && { untitled: true }),
        author: first(r, 'AUTH')?.value || null,
        publication: first(r, 'PUBL')?.value || null,
        reference: first(r, 'REFN')?.value || null,
        date: date && validDate(date.replace(/^~/, '')) ? date : null,
        note: [...all(r, 'NOTE').map((x) => x.value), text].join('\n\n').trim(),
        document: id(first(r, '_KINDRED_DOC')?.value),
        media: first(r, '_KINDRED_MEDIA')?.value || null,
      };
    }),
    ...inlineSources.values(),
  ];
  const sourceKeys = new Set(sources.map((x) => x.key));
  const missing = citations.filter((c) => !sourceKeys.has(c.source)).length;
  if (missing) issues.push({ level: 'skipped', code: 'exchange.issue.source_missing', vars: { count: missing }, message: `${missing}× a source the file does not hold was cited; those citations were left out` });

  const head0 = head ? { id: first(head, '_KINDRED_TREE')?.value ?? null, name: first(head, '_KINDRED_NAME')?.value ?? null } : { id: null, name: null };
  // A file with a header is GEDCOM even when it holds no people (an empty family is still a valid export).
  if (!head && !people.length && !roots.some((r) => r.tag === 'FAM')) throw new Error('No people or families found: this is not a GEDCOM family file.');
  return { tree: head0, people, parents, unions, pictures, issues, events, sources, citations: citations.filter((c) => sourceKeys.has(c.source)) };
}
