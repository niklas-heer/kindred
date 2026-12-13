import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'kindred-gedcom-bundle-'));
process.env.KINDRED_DATA_DIR = dir;
process.env.KINDRED_ACCOUNTS_DB = join(dir, 'accounts.db');
const { openSqlite } = await import('../store/node.ts');
const { db, media } = await import('../db.server.ts');
const { gedcomBundle, gedcomExport } = await import('./export.server.ts');

test.after(() => rmSync(dir, { recursive: true, force: true }));

test('GEDCOM ZIP references attached files by safe relative paths and fails if a scan disappears', async () => {
  const tree = 'bundle';
  const sql = openSqlite(join(dir, 'bundle.db'), 'tree', { create: true });
  sql.exec("INSERT INTO meta (key, value) VALUES ('id', 'bundle'), ('name', 'Bundle'), ('tagline', ''), ('theme', 'modern'), ('focus', '')");
  sql.close();
  const d = db(tree);
  await d.run("INSERT INTO source (id, title, created_at, updated_at) VALUES ('src1', 'Register', '2026', '2026')");
  const key = 'source/11111111-1111-1111-1111-111111111111.pdf';
  await d.run("INSERT INTO source_file (source, media_key, mime, name, ord, added_at) VALUES ('src1', ?, 'application/pdf', '../scan.pdf', 0, '2026')", key);
  const missing = await gedcomBundle(tree);
  await assert.rejects(new Response(missing.body).arrayBuffer(), /attachment/);
  const bytes = new TextEncoder().encode('%PDF-sample');
  await media.put(tree, key, bytes, 'application/pdf');
  const plain = await gedcomExport(tree);
  assert.doesNotMatch(plain.body, /1 OBJE/);
  assert.ok(plain.losses.some((s) => s.includes('file of a source')));
  const file = await gedcomBundle(tree);
  const raw = await new Response(file.body).arrayBuffer();
  const zip = new DataView(raw);
  const entries = new Map<string, Uint8Array>();
  let pos = 0;
  while (zip.getUint32(pos, true) === 0x04034b50) {
    const n = zip.getUint16(pos + 26, true);
    const size = zip.getUint32(pos + 18, true);
    const path = new TextDecoder().decode(new Uint8Array(raw, pos + 30, n));
    pos += 30 + n;
    entries.set(path, new Uint8Array(raw, pos, size));
    pos += size;
  }
  assert.deepEqual([...entries.keys()], ['bundle.ged', 'sources/1.pdf']);
  assert.deepEqual(entries.get('sources/1.pdf'), bytes);
  assert.match(new TextDecoder().decode(entries.get('bundle.ged')), /1 TITL Register\r\n1 OBJE\r\n2 FILE sources\/1.pdf\r\n3 FORM pdf\r\n2 TITL ..\/scan.pdf/);
});
