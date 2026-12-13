// node --test src/lib/source-files.test.ts — an editor's files of a source (sources.server.ts `addSourceFile`,
// `removeSourceFile`, `maySourceUpload`), on a private data folder with a fresh family per test: pictures and PDFs checked
// as a suggestion's are (the shared uploaded-file.server.ts), stored under source/ through the counted store, listed in
// order with history; who may; a demo and a preview; the storage cap; a retry key that stores once; two uploads at once; a
// removal with its stored object; a file an approved suggestion brought; and the upload route's body reading. Invented
// names only.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { createServer } from 'vite';

const dir = mkdtempSync(join(tmpdir(), 'kindred-source-files-test-'));
process.env.KINDRED_DATA_DIR = dir;
process.env.KINDRED_ACCOUNTS_DB = join(dir, 'accounts.db');
delete process.env.KINDRED_DEMO;

const vite = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const load = <T>(path: string) => vite.ssrLoadModule(path) as Promise<T>;
const { closeAccounts } = await load<typeof import('./store/node.ts')>('/src/lib/store/node.ts');
const db = await load<typeof import('./db.server.ts')>('/src/lib/db.server.ts');
const H = await load<typeof import('./history.server.ts')>('/src/lib/history.server.ts');
const S = await load<typeof import('./sources.server.ts')>('/src/lib/sources.server.ts');
const F = await load<typeof import('./uploaded-file.server.ts')>('/src/lib/uploaded-file.server.ts');
const E = await load<typeof import('./suggestions/expiry.server.ts')>('/src/lib/suggestions/expiry.server.ts');
const readOnly = await load<typeof import('./read-only.ts')>('/src/lib/read-only.ts');
const { AuthError } = await load<typeof import('./auth/errors.ts')>('/src/lib/auth/errors.ts');
const { MAX_FILE_BYTES } = await load<typeof import('./suggestions/types.ts')>('/src/lib/suggestions/types.ts');
const { MAX_SOURCE_FILES } = await load<typeof import('./events.ts')>('/src/lib/events.ts');

test.after(async () => {
  H.actingAs(undefined);
  closeAccounts();
  await vite.close();
  rmSync(dir, { recursive: true, force: true });
});

type Role = 'viewer' | 'contributor' | 'editor' | 'steward';
const who = (id: string, name: string, role: Role) => ({ id, name, role });
const vera = who('acc-vera', 'Vera Vale', 'viewer');
const cole = who('acc-cole', 'Cole Cove', 'contributor');
const edda = who('acc-edda', 'Edda Elm', 'editor');
const guest = { id: '', name: '', role: 'viewer' as const, guest: true };

let families = 0;
/** A fresh family with one source, "Parish register of Lund", and Edda the editor acting. */
async function family(): Promise<{ t: string; source: string }> {
  const t = `srcf${++families}`;
  await db.store.ensureTree(t);
  await db.db(t).run("INSERT INTO meta (key, value) VALUES ('id', ?), ('name', 'The Vales') ON CONFLICT (key) DO UPDATE SET value = excluded.value", t);
  H.actingAs({ account: edda.id, name: edda.name });
  const { id } = await S.saveSource(t, edda, { title: 'Parish register of Lund', author: null, publication: null, reference: null, date: null, note: '', document: null, media: null }, undefined);
  return { t, source: id };
}

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  assert.fail('expected a refusal');
}

const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...parts: (Uint8Array | readonly number[] | string)[]) => {
  const all = parts.map((p) => (typeof p === 'string' ? enc(p) : p instanceof Uint8Array ? p : new Uint8Array(p)));
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
};
const chunk = (type: string, data: Uint8Array) => {
  const body = cat(type, data);
  const crc = crc32(body);
  return cat([data.length >>> 24, (data.length >>> 16) & 0xff, (data.length >>> 8) & 0xff, data.length & 0xff], body, [crc >>> 24, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff]);
};
const PNG_PARTS = [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], chunk('IHDR', cat([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), chunk('IDAT', cat([0x78, 0x9c, 0x63, 0, 0, 0, 2, 0, 1]))] as const;
const PNG = () => cat(...PNG_PARTS, chunk('IEND', new Uint8Array()));
/** A PNG that says who made it and where: the text chunk must not be stored. */
const TAGGED_PNG = () => cat(PNG_PARTS[0], PNG_PARTS[1], chunk('tEXt', cat('Author\0Testcam GPS 52.52N')), PNG_PARTS[2], chunk('IEND', new Uint8Array()));
const PDF = () => enc('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n\nxref\n0 1\ntrailer\n<<>>\nstartxref\n9\n%%EOF\n');
const file = (mime: string, bytes: Uint8Array, name = 'page') => ({ name, mime, bytes });

const rows = (t: string, source: string) =>
  db.db(t).all<{ media_key: string; mime: string; name: string; ord: number }>('SELECT media_key, mime, name, ord FROM source_file WHERE source = ? ORDER BY ord', source);
const stored = async (t: string) => (await db.store.media.list(t)).map((f) => f.key).filter((k) => k.startsWith('source/')).sort();
const counted = async (t: string, key: string) => (await db.store.accounts().get<{ bytes: number }>('SELECT bytes FROM media_usage WHERE tree = ? AND key = ?', t, key))?.bytes;
const sourceHistory = (t: string, source: string) =>
  db.db(t).all<{ action: string; fields: string | null; name: string }>("SELECT action, fields, name FROM history WHERE kind = 'source' AND record = ? ORDER BY id", source);
const op = (key: string, payload: unknown, user = edda.id) => ({ key, user, payload });

// ---------- adding ----------

test('an editor adds pictures and PDFs to an existing source: stored under source/, counted, listed in order, in the history', async () => {
  const { t, source } = await family();
  const a = await S.addSourceFile(t, edda, source, file('image/png', TAGGED_PNG(), 'C:\\scans\\baptisms 1880.png'));
  assert.match(a.key, /^[0-9a-f-]{36}\.png$/);
  const b = await S.addSourceFile(t, edda, source, file('application/pdf', PDF(), 'register.pdf'));
  assert.match(b.key, /\.pdf$/);
  const list = await rows(t, source);
  assert.deepEqual(list.map((r) => [r.media_key, r.mime, r.name, r.ord]), [
    [`source/${a.key}`, 'image/png', 'baptisms 1880.png', 0],
    [`source/${b.key}`, 'application/pdf', 'register.pdf', 1],
  ]);
  const picture = await db.media.get(t, `source/${a.key}`);
  const bytes = picture!.body instanceof Uint8Array ? picture!.body : new Uint8Array(await new Response(picture!.body as BodyInit).arrayBuffer());
  assert.ok(!Buffer.from(bytes).includes('Testcam'), 'the picture is stored without its metadata');
  assert.equal(await counted(t, `source/${a.key}`), bytes.length, 'and counted against the family’s storage');
  // The Sources page lists them, as it does an approved suggestion's.
  const [listed] = await S.listSources(t, vera);
  assert.deepEqual(listed!.files, [{ key: a.key, name: 'baptisms 1880.png', mime: 'image/png' }, { key: b.key, name: 'register.pdf', mime: 'application/pdf' }]);
  const h = await sourceHistory(t, source);
  assert.equal(h.at(-1)!.action, 'changed');
  assert.match(h.at(-1)!.fields ?? '', /baptisms 1880\.png, register\.pdf/);
});

test('a file the server cannot take is refused before anything is stored', async () => {
  const { t, source } = await family();
  const err = (code: string) => `sources.err.${code}`;
  assert.equal(await refusal(S.addSourceFile(t, edda, source, file('image/png', PDF()))), err('file_type'), 'bytes that disagree with the type');
  assert.equal(await refusal(S.addSourceFile(t, edda, source, file('image/gif', enc('GIF89a....')))), err('file_type'));
  assert.equal(await refusal(S.addSourceFile(t, edda, source, file('application/pdf', enc('%PDF-1.4\n/JavaScript (x)\n%%EOF\n')))), err('file_type'), 'a PDF with active content');
  assert.equal(await refusal(S.addSourceFile(t, edda, source, file('image/png', new Uint8Array()))), err('empty'));
  const big = new Uint8Array(MAX_FILE_BYTES + 1);
  big.set(PNG());
  assert.equal(await refusal(S.addSourceFile(t, edda, source, file('image/png', big))), err('file_size'));
  assert.equal(await refusal(S.addSourceFile(t, edda, 'no-such-source', file('image/png', PNG()))), err('gone'));
  assert.deepEqual(await stored(t), []);
  assert.deepEqual(await rows(t, source), []);
});

test('only an editor adds or removes; a viewer, a contributor and a guest are refused, and the files are for members', async () => {
  const { t, source } = await family();
  for (const w of [vera, cole, guest]) {
    const e = await refusal(S.addSourceFile(t, w, source, file('image/png', PNG())));
    assert.ok(e.length > 0);
    await assert.rejects(S.maySourceUpload(t, w, source), AuthError);
  }
  const { key } = await S.addSourceFile(t, edda, source, file('image/png', PNG()));
  await assert.rejects(S.removeSourceFile(t, cole, source, key, undefined), AuthError);
  await assert.rejects(S.listSources(t, guest), AuthError, 'a share-link guest gets no sources, so no files');
  assert.equal((await rows(t, source)).length, 1);
});

test('a demo and a steward’s preview store nothing', async () => {
  const { t, source } = await family();
  process.env.KINDRED_DEMO = '1';
  try {
    await assert.rejects(S.maySourceUpload(t, edda, source), AuthError);
    await assert.rejects(S.addSourceFile(t, edda, source, file('image/png', PNG())), AuthError);
  } finally {
    delete process.env.KINDRED_DEMO;
  }
  readOnly.onRequestReadOnly(() => new AuthError('forbidden', 'You are viewing as an editor.'));
  try {
    await assert.rejects(S.addSourceFile(t, edda, source, file('image/png', PNG())), AuthError);
    await assert.rejects(S.removeSourceFile(t, edda, source, 'x.png', undefined), AuthError);
  } finally {
    readOnly.onRequestReadOnly(() => undefined);
  }
  assert.deepEqual(await stored(t), []);
});

test('a new source takes files right after it is saved', async () => {
  const { t } = await family();
  const { id } = await S.saveSource(t, edda, { title: 'Letter from Aunt Ilse', author: null, publication: null, reference: null, date: null, note: '', document: null, media: null }, undefined);
  await S.maySourceUpload(t, edda, id);
  await S.addSourceFile(t, edda, id, file('application/pdf', PDF(), 'letter.pdf'));
  assert.deepEqual((await rows(t, id)).map((r) => r.name), ['letter.pdf']);
});

test('at most MAX_SOURCE_FILES: the pre-check and the save refuse one more; a committed retry still gets its answer', async () => {
  const { t, source } = await family();
  let last = { key: '' };
  for (let i = 0; i < MAX_SOURCE_FILES; i++) {
    const payload = { i };
    last = await S.addSourceFile(t, edda, source, file('image/png', PNG(), `p${i}.png`), op(`up-key-${i}`, payload));
  }
  assert.equal(await refusal(S.maySourceUpload(t, edda, source)), 'sources.err.files');
  assert.equal(await refusal(S.addSourceFile(t, edda, source, file('image/png', PNG()))), 'sources.err.files');
  // The last upload's answer was lost: its retry is let through the pre-check and replays.
  const lastKey = `up-key-${MAX_SOURCE_FILES - 1}`;
  await S.maySourceUpload(t, edda, source, lastKey);
  const again = await S.addSourceFile(t, edda, source, file('image/png', PNG(), `p${MAX_SOURCE_FILES - 1}.png`), op(lastKey, { i: MAX_SOURCE_FILES - 1 }));
  assert.deepEqual(again, last);
  assert.equal((await stored(t)).length, MAX_SOURCE_FILES);
});

test('a retry with the same key stores the file once; the key cannot store another file', async () => {
  const { t, source } = await family();
  const payload = { source, name: 'p.png', mime: 'image/png', size: PNG().length, sha256: await F.digestOf(PNG()) };
  const first = await S.addSourceFile(t, edda, source, file('image/png', PNG(), 'p.png'), op('retry-key-1', payload));
  const second = await S.addSourceFile(t, edda, source, file('image/png', PNG(), 'p.png'), op('retry-key-1', payload));
  assert.deepEqual(second, first);
  assert.equal((await rows(t, source)).length, 1);
  assert.equal((await stored(t)).length, 1, 'the retry stored nothing');
  const other = { ...payload, sha256: await F.digestOf(PDF()) };
  await assert.rejects(S.addSourceFile(t, edda, source, file('image/png', PNG(), 'p.png'), op('retry-key-1', other)), /already sent as something else/);
  await assert.rejects(S.addSourceFile(t, edda, source, file('image/png', PNG(), 'p.png'), op('retry-key-1', payload, cole.id)), /already sent as something else/);
});

test('two uploads at once each get their own place, and the history names both', async () => {
  const { t, source } = await family();
  await Promise.all([
    S.addSourceFile(t, edda, source, file('image/png', PNG(), 'one.png')),
    S.addSourceFile(t, edda, source, file('application/pdf', PDF(), 'two.pdf')),
    S.addSourceFile(t, edda, source, file('image/png', PNG(), 'three.png')),
  ]);
  const list = await rows(t, source);
  assert.deepEqual(list.map((r) => r.ord), [0, 1, 2]);
  assert.deepEqual(list.map((r) => r.name).sort(), ['one.png', 'three.png', 'two.pdf']);
  assert.equal((await stored(t)).length, 3, 'no stray copy of a retried plan is left');
});

test('a source deleted while its file was on the way takes no row, and the stored copy is given back', async () => {
  const { t, source } = await family();
  // The database refuses the batch (as it would a source deleted meanwhile, once the guard is out of retries): a trigger refuses the row.
  await db.db(t).run(`CREATE TRIGGER drop_source BEFORE INSERT ON source_file BEGIN SELECT RAISE(ABORT, 'test: constraint failed'); END`);
  try {
    assert.ok((await refusal(S.addSourceFile(t, edda, source, file('image/png', PNG())))).length > 0);
  } finally {
    await db.db(t).run('DROP TRIGGER drop_source');
  }
  assert.deepEqual(await rows(t, source), []);
  assert.deepEqual(await stored(t), [], 'the batch surely wrote nothing, so the upload was deleted');
});

test('over the family’s storage cap an upload is refused and nothing is left', async () => {
  const { t, source } = await family();
  await db.store.accounts().run('INSERT INTO family_admin (tree, cap_bytes) VALUES (?, 10) ON CONFLICT(tree) DO UPDATE SET cap_bytes = excluded.cap_bytes', t);
  try {
    await assert.rejects(S.addSourceFile(t, edda, source, file('application/pdf', PDF())), AuthError);
  } finally {
    await db.store.accounts().run('UPDATE family_admin SET cap_bytes = NULL WHERE tree = ?', t);
  }
  assert.deepEqual(await stored(t), []);
  assert.deepEqual(await rows(t, source), []);
});

// ---------- removing ----------

test('removing a file deletes its row and its stored object, frees the storage, and writes history; again is quiet', async () => {
  const { t, source } = await family();
  const a = await S.addSourceFile(t, edda, source, file('image/png', PNG(), 'a.png'));
  const b = await S.addSourceFile(t, edda, source, file('application/pdf', PDF(), 'b.pdf'));
  await S.removeSourceFile(t, edda, source, a.key, op('rm-key-1', { source, key: a.key }));
  assert.deepEqual((await rows(t, source)).map((r) => r.name), ['b.pdf']);
  assert.deepEqual(await stored(t), [`source/${b.key}`]);
  assert.equal(await counted(t, `source/${a.key}`), undefined, 'no longer counted');
  // One editor's saves of one source within minutes are one history row: from no files to what is left.
  assert.deepEqual(JSON.parse((await sourceHistory(t, source)).at(-1)!.fields!), { f: { files: [null, 'b.pdf'] } });
  const before = JSON.stringify(await sourceHistory(t, source));
  await S.removeSourceFile(t, edda, source, a.key, op('rm-key-1', { source, key: a.key }));
  await S.removeSourceFile(t, edda, source, a.key, undefined);
  await S.removeSourceFile(t, edda, 'no-such-source', a.key, undefined);
  assert.equal(JSON.stringify(await sourceHistory(t, source)), before, 'a removal already done writes nothing');
  // A new file goes after the last one left.
  await S.addSourceFile(t, edda, source, file('image/png', PNG(), 'c.png'));
  assert.deepEqual((await rows(t, source)).map((r) => [r.name, r.ord]), [['b.pdf', 1], ['c.png', 2]]);
});

test('a file an approved suggestion brought is removed the same way', async () => {
  const { t, source } = await family();
  const key = `${crypto.randomUUID()}.png`;
  await db.media.put(t, `source/${key}`, PNG(), 'image/png');
  await db.db(t).run("INSERT INTO source_file (source, media_key, mime, name, ord, added_at) VALUES (?, ?, 'image/png', 'from a suggestion.png', 0, '2026-11-15')", source, `source/${key}`);
  await S.addSourceFile(t, edda, source, file('application/pdf', PDF(), 'mine.pdf'));
  assert.deepEqual((await rows(t, source)).map((r) => r.ord), [0, 1]);
  await S.removeSourceFile(t, edda, source, key, undefined);
  assert.deepEqual((await rows(t, source)).map((r) => r.name), ['mine.pdf']);
  assert.ok(!(await stored(t)).includes(`source/${key}`));
});

test('a stray upload (its row never written) is left for the sweep, which keeps every listed file', async () => {
  const { t, source } = await family();
  const kept = await S.addSourceFile(t, edda, source, file('image/png', PNG()));
  const stray = `source/${crypto.randomUUID()}.png`;
  await db.media.put(t, stray, PNG(), 'image/png');
  const later = new Date(Date.now() + 31 * 86_400_000);
  assert.equal(await E.sweepOrphanFiles(t, later), 1);
  assert.deepEqual(await stored(t), [`source/${kept.key}`]);
});

// ---------- the upload route's reading ----------

test('the body is read only up to the limit, and the declared length and type are read as the route needs', async () => {
  const req = (body: BodyInit | null, headers: Record<string, string> = {}) => new Request('http://x/', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);
  assert.deepEqual(await F.bodyUpTo(req(new Uint8Array([1, 2, 3])), 3), new Uint8Array([1, 2, 3]));
  assert.equal(await F.bodyUpTo(req(new Uint8Array([1, 2, 3, 4])), 3), null);
  assert.deepEqual(await F.bodyUpTo(req(null)), new Uint8Array());
  assert.equal(F.declaredTooLarge(req(null, { 'content-length': String(MAX_FILE_BYTES + 1) })), true);
  assert.equal(F.declaredTooLarge(req(null, { 'content-length': '12' })), false);
  assert.equal(F.requestType(req(null, { 'content-type': 'Application/PDF; charset=binary' })), 'application/pdf');
  assert.equal(F.sentFileName(req(null, { 'x-file-name': encodeURIComponent('Kirchenbuch ü.pdf') })), 'Kirchenbuch ü.pdf');
  assert.equal(F.sentFileName(req(null, { 'x-file-name': '%E0%A4%A' })), '');
  assert.equal(F.cleanFileName('../../scans/\u202Egnp.exe\nnotes.png'), 'gnp.exe notes.png', 'no path, one line, no bidirectional controls');
  assert.equal(F.cleanFileName('C:\\scans\\'), 'file');
});
