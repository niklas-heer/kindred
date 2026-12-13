// Exports of a family, for the export route and the Node scripts' shared logic: the GEDCOM text, the Markdown
// archive as a ZIP, and the list of what each format leaves out. Server-only where it reads the family's
// database and its pictures; the writers themselves (gedcom.ts, markdown.ts, zip.ts) are pure.
import { forOtherPrograms } from './portable.ts';
import { db, media } from '../db.server.ts';
import type { ArchiveFile } from './markdown.ts';
import { markdownArchive, noteNames, portraitPath } from './markdown.ts';
import { SOURCE_FILE_KEY } from '../suggestions/types.ts';
import { writeGedcom, type SourceAttachment } from './gedcom.ts';
import { voterKey } from '../votes/voter-key.server.ts';
import { readTree, type ExTree } from './model.ts';
import { storeZip, streamZip } from './zip.ts';
import { researchArchive, researchGedcomLosses } from './research-archive.ts';

export type ExportFormat = 'gedcom' | 'markdown';

const stamp = (now: Date) => now.toISOString().slice(0, 10);

/** The GEDCOM file for a family, as text, with its name and what the format leaves out. */
export async function gedcomExport(tree: string, now: Date = new Date(), portable = false) {
  const t = await readTree(db(tree), { includeGedcomDetails: true });
  const { text, losses } = writeGedcom(t, now);
  return { body: portable ? forOtherPrograms(text) : text, losses: [...losses, ...(await researchGedcomLosses(tree))], filename: `${tree}-${stamp(now)}.ged`, contentType: 'text/plain; charset=utf-8' };
}

/** Only files attached to the exported sources. Never follow filenames or paths supplied by a GEDCOM. */
export async function gedcomBundle(tree: string, now: Date = new Date(), portable = false) {
  const d = db(tree);
  const model = await readTree(d, { includeGedcomDetails: true });
  const sources = new Set(model.sources?.map((s) => s.id));
  const rows = await d.all<{ source: string; key: string; name: string }>(
    'SELECT source, media_key AS key, name FROM source_file ORDER BY source, ord, media_key',
  );
  const links = new Map<string, SourceAttachment[]>();
  const scans: { key: string; path: string }[] = [];
  for (const row of rows) {
    const key = row.key.slice('source/'.length);
    if (!sources.has(row.source) || !row.key.startsWith('source/') || !SOURCE_FILE_KEY.test(key)) {
      throw new Error('invalid_source_attachment');
    }
    const ext = key.slice(key.lastIndexOf('.') + 1);
    const path = `sources/${scans.length + 1}.${ext}`;
    const list = links.get(row.source) ?? [];
    list.push({ path, format: ext === 'jpg' ? 'jpeg' : ext, title: row.name });
    links.set(row.source, list);
    scans.push({ key: row.key, path });
  }
  const { text } = writeGedcom(model, now, links);
  async function* entries(): AsyncGenerator<ArchiveFile> {
    yield { path: `${tree}.ged`, data: portable ? forOtherPrograms(text) : text };
    for (const scan of scans) {
      const file = await media.get(tree, scan.key);
      if (!file) throw new Error('missing_source_attachment');
      const data = file.body instanceof Uint8Array ? file.body : new Uint8Array(await new Response(file.body).arrayBuffer());
      yield { path: scan.path, data };
    }
  }
  return { body: streamZip(entries(), now), filename: `${tree}-gedcom-${stamp(now)}.zip`, contentType: 'application/zip' };
}

/** Each portrait the family has, read from media storage, at the path its Markdown note refers to. */
async function portraitFiles(tree: string, t: ExTree): Promise<ArchiveFile[]> {
  const names = noteNames(t.people);
  const out: ArchiveFile[] = [];
  for (const p of t.people) {
    const path = portraitPath(p, names);
    if (!path || !p.portrait) continue;
    const got = await media.get(tree, p.portrait.key);
    if (!got) continue;
    const bytes = got.body instanceof Uint8Array ? got.body : new Uint8Array(await new Response(got.body).arrayBuffer());
    out.push({ path, data: bytes });
  }
  // A painted portrait a person has accepted goes too, beside the photo under the same name. The notes still refer to the photo.
  const painted = await db(tree).all<{ person: string; key: string }>('SELECT person, key FROM portrait WHERE accepted = 1');
  for (const row of painted) {
    const name = names.get(row.person);
    const got = name ? await media.get(tree, row.key) : undefined;
    if (!got || !name) continue;
    const bytes = got.body instanceof Uint8Array ? got.body : new Uint8Array(await new Response(got.body).arrayBuffer());
    out.push({ path: `attachments/${name}-painted.${row.key.slice(row.key.lastIndexOf(".") + 1)}`, data: bytes });
  }
  return out;
}

/**
 * The Markdown archive as a ZIP: the notes, the README, and each portrait the family has (read from media
 * storage). The whole file is built in memory before it is sent, which suits a family's size.
 */
export async function markdownExport(tree: string, now: Date = new Date()) {
  const t = await readTree(db(tree), { voterKey });
  const attachments = await portraitFiles(tree, t);
  const have = new Set(attachments.map((a) => a.path));
  const { files, losses } = markdownArchive(t, have, now);
  const research = await researchArchive(tree);
  return { body: storeZip([...files, ...attachments, ...research.files], now), losses: [...losses, ...research.losses], filename: `${tree}-markdown-${stamp(now)}.zip`, contentType: 'application/zip' };
}

/** A family as the nightly archive reads it: the model, and its portraits as archive files. */
export interface FamilySnapshot {
  tree: ExTree;
  portraits: ArchiveFile[];
  /** The research projects' notes and documents; absent for a snapshot from before research existed. */
  research?: ArchiveFile[];
}

/** The family's current data, read from its database and media storage. Read-only. */
export async function familySnapshot(tree: string): Promise<FamilySnapshot> {
  const t = await readTree(db(tree), { voterKey });
  return { tree: t, portraits: await portraitFiles(tree, t), research: (await researchArchive(tree)).files };
}

/** What the format leaves out, without building the file: the export page shows it before the download. */
export async function exportLosses(tree: string, format: ExportFormat): Promise<string[]> {
  const t = await readTree(db(tree), format === 'gedcom' ? {} : { voterKey });
  if (format === 'gedcom') return [...writeGedcom(t).losses, ...(await researchGedcomLosses(tree))];
  return [...markdownArchive(t).losses, ...(await researchArchive(tree)).losses];
}
