import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'kindred-gedcom-details-'));
process.env.KINDRED_DATA_DIR = dir;
process.env.KINDRED_ACCOUNTS_DB = join(dir, 'accounts.db');
const { openSqlite } = await import('../store/node.ts');
const { db } = await import('../db.server.ts');
const { applyImport } = await import('./import.server.ts');
const { gedcomExport } = await import('./export.server.ts');
test.after(() => rmSync(dir, { recursive: true, force: true }));

function family(id: string) {
  const d = openSqlite(join(dir, id + '.db'), 'tree', { create: true });
  d.exec(`INSERT INTO meta (key, value) VALUES ('id', '${id}'), ('name', 'Example'), ('tagline', ''), ('theme', 'modern'), ('focus', '')`);
  d.close();
}

const example = `0 HEAD
1 SOUR Gramps
1 GEDC
2 VERS 5.5.1
1 CHAR UTF-8
0 @I9@ INDI
1 NAME Zora /Testford/
2 NICK Zori
1 NAME Zina /Testford/
2 TYPE aka
1 SEX F
1 BIRT
2 TYPE Year uncertain
1 EDUC
2 DATE 1901
2 AGNC Example Academy
2 PLAC Testford
3 MAP
4 LATI N50.1
4 LONG E12.4
1 OCCU Weaver
2 DATE 1910
2 AGNC Mill
2 OBJE @O3@
1 DEAT
2 DATE 1962
2 CAUS Fever
2 AGE 78y
1 BAPM
2 AGE 2m
1 OBJE @O3@
1 NOTE @N2@
1 FAMS @F8@
0 @I8@ INDI
1 NAME Vero /Example/
1 SEX M
1 FAMS @F8@
0 @I7@ INDI
1 NAME Test /Child/
1 FAMC @F8@
0 @F8@ FAM
1 HUSB @I8@
1 WIFE @I9@
1 CHIL @I7@
1 ENGA
2 DATE 1908
1 MARR
2 TYPE Civil
2 HUSB
3 AGE 24y
2 WIFE
3 AGE 25y
1 EVEN
2 TYPE Moved together
2 DATE 1909
2 PLAC Testford
3 MAP
4 LATI N50.1
4 LONG E12.4
2 SOUR @S8@
0 @N2@ NOTE First line.
1 CONT Second line.
0 @S8@ SOUR
1 TITL Book
1 REPO @R7@
2 CALN V-23
1 OBJE @O3@
0 @R7@ REPO
1 NAME Example archive
1 ADDR Main square
2 CITY Testford
1 WWW https://example.org
0 @O3@ OBJE
1 FILE records/page.png
2 FORM png
2 TITL Page nine
1 SOUR @S8@
2 PAGE 9
0 TRLR
`;

function verify(text: string) {
  for (const match of ['1 BIRT\n2 TYPE Year uncertain','2 AGNC Example Academy','2 AGNC Mill','2 CAUS Fever',
    '2 AGE 78y','2 AGE 2m','2 TYPE Civil','2 HUSB\n3 AGE 24y','2 WIFE\n3 AGE 25y','1 ENGA','1 EVEN\n2 TYPE Moved together',
    '1 NAME Zina /Testford/', '1 FILE records/page.png\n2 FORM png\n2 TITL Page nine','1 ADDR Main square\n2 CITY Testford',
    '1 WWW https://example.org','2 CALN V-23', '1 CONT Second line.']) {
    assert.ok(text.includes(match), match);
  }
  for (const [pattern, count] of [[/^1 OCCU/gm, 1], [/^1 DEAT/gm, 1], [/^3 MAP/gm, 2], [/^[12] OBJE @/gm, 3], [/^1 CHIL/gm, 1], [/^1 EVEN/gm, 1]] as const) {
    assert.equal(text.match(pattern)?.length, count, String(pattern));
  }
  for (const tag of ['NOTE', 'OBJE', 'REPO', 'SOUR']) {
    const ref = text.match(new RegExp('^0 (@[^ ]+@) ' + tag + '(?: |$)', 'm'))?.[1];
    assert.ok(ref && text.includes('1 ' + tag + ' ' + ref + '\n'), tag);
  }
  assert.match(text, /1 SOUR @S\d+@\n2 PAGE 9/);
  assert.doesNotMatch(text, /@@N2@@/);
}

test('standard GEDCOM details stay with people, events, families and sources across two migrations', async () => {
  family('one');
  family('two');
  await applyImport('one', example, undefined, false);
  const out = (await gedcomExport('one')).body.replaceAll('\r', '');
  verify(out);
  await applyImport('two', out, undefined, false);
  verify((await gedcomExport('two')).body.replaceAll('\r', ''));
});

test('removed events, changed places and deleted people do not reappear', async () => {
  family('edit');
  await applyImport('edit', example, undefined, false);
  const d = db('edit');
  await d.run("DELETE FROM life_event WHERE type = 'occupation'");
  await d.run("UPDATE life_event SET place = 'New place' WHERE type = 'education'");
  await d.run("UPDATE person SET bio = 'Changed' WHERE given = 'Zora'");
  const edited = (await gedcomExport('edit')).body;
  assert.doesNotMatch(edited, /AGNC Mill|First line\./);
  assert.equal(edited.match(/3 MAP/g)?.length, 1);
  assert.match(edited, /NOTE Changed/);
  await d.run("DELETE FROM person WHERE given = 'Zora'");
  assert.equal((await d.get<{ n: number }>("SELECT count(*) AS n FROM gedcom_detail WHERE payload LIKE '%First line.%'"))?.n, 0);
  assert.match((await gedcomExport('edit')).body, /records\/page.png/, 'the source still links the shared scan');
  assert.doesNotMatch((await gedcomExport('edit')).body, /Zora|Zina|Example Academy|Moved together|First line\./);
});

test('two files using the same pointers keep their own media and sources, including after a source is removed', async () => {
  family('many');
  const tiny = (n: number) => `0 HEAD
0 @I1@ INDI
1 NAME Sample${n} /Example/
1 OBJE @O1@
0 @O1@ OBJE
1 FILE records/${n}.png
1 SOUR @S1@
2 PAGE Page${n}
0 @S1@ SOUR
1 TITL Book${n}
0 TRLR`;
  await applyImport('many', tiny(1), undefined, false);
  await applyImport('many', tiny(2), undefined, true);
  await applyImport('many', tiny(2), undefined, true);
  const out = (await gedcomExport('many')).body;
  assert.equal(out.match(/^0 @\S+@ OBJE/gm)?.length, 2);
  assert.match(out, /1 FILE records\/1.png\r\n1 SOUR @S1@\r\n2 PAGE Page1/);
  assert.match(out, /1 FILE records\/2.png\r\n1 SOUR @S2@\r\n2 PAGE Page2/);
  await db('many').run("DELETE FROM source WHERE title = 'Book1'");
  const updated = (await gedcomExport('many')).body;
  assert.doesNotMatch(updated, /Page1|Book1/);
  assert.match(updated, /1 FILE records\/2.png\r\n1 SOUR @S1@\r\n2 PAGE Page2/);
});

test('restricted or unreachable records and dangling pointers stay out of an export', async () => {
  family('hidden');
  await applyImport('hidden', `0 HEAD
0 @I1@ INDI
1 NAME Example /Person/
1 OBJE @P1@
1 OBJE @P2@
1 OBJE @P4@
0 @P1@ OBJE
1 RESN privacy
1 FILE private.jpg
0 @P2@ OBJE
1 FILE linked.jpg
1 SOUR @Missing@
0 @P3@ OBJE
1 FILE unlinked.jpg
0 TRLR`, undefined, false);
  const text = (await gedcomExport('hidden')).body;
  assert.match(text, /1 FILE linked.jpg/);
  assert.doesNotMatch(text, /private.jpg|unlinked.jpg|@Missing@|@P4@/);
});

test('two family records with the same parents keep their own children and events', async () => {
  family('groups');
  await applyImport('groups', `0 HEAD
0 @A@ INDI
1 NAME First /Example/
0 @B@ INDI
1 NAME Second /Example/
0 @C@ INDI
1 NAME Third /Example/
0 @D@ INDI
1 NAME Fourth /Example/
0 @F1@ FAM
1 HUSB @A@
1 WIFE @B@
1 CHIL @C@
1 EVEN
2 TYPE First household
0 @F2@ FAM
1 HUSB @A@
1 WIFE @B@
1 CHIL @D@
1 EVEN
2 TYPE Second household
0 TRLR`, undefined, false);
  const out = (await gedcomExport('groups')).body;
  assert.equal(out.match(/^0 @\S+@ FAM/gm)?.length, 2);
  assert.equal(out.match(/^1 CHIL/gm)?.length, 2);
  assert.equal(out.match(/^1 FAMC/gm)?.length, 2);
  for (const [name, event] of [['Third', 'First'], ['Fourth', 'Second']]) {
    const blocks = out.split(/^0 /m);
    const child = blocks.find((b) => b.includes('1 NAME ' + name))!.split(' ')[0];
    const fam = blocks.find((b) => b.includes('2 TYPE ' + event + ' household'))!;
    assert.ok(fam.includes('1 CHIL ' + child));
  }
});

test('mixed name, birth and shared notes stay on their facts without growing on re-import', async () => {
  family('notes1');
  family('notes2');
  let text = `0 HEAD
0 @I1@ INDI
1 NAME Alternate /Example/
2 TYPE aka
1 NAME First /Example/
2 TYPE birth
2 NOTE Spelling uncertain
1 NOTE @N1@
1 BIRT
2 NOTE @N2@
1 EVEN Descriptive text
2 TYPE Festival
1 EDUC Course
2 TYPE Vocational
1 FACT Example
2 TYPE Test
0 @N1@ NOTE Main biography
0 @N2@ NOTE An annotation
1 CONT with two lines
0 TRLR`;
  for (const id of ['notes1', 'notes2']) {
    await applyImport(id, text, undefined, false);
    text = (await gedcomExport(id)).body.replaceAll('\r', '');
    assert.equal(text.match(/^1 NAME .*Example/gm)?.length, 2);
    assert.equal(text.match(/Spelling uncertain/g)?.length, 1);
    assert.equal(text.match(/An annotation/g)?.length, 1);
    assert.equal(text.match(/Main biography/g)?.length, 1);
    assert.equal(text.match(/^0 @\S+@ NOTE/gm)?.length, 2);
    assert.match(text, /1 EVEN Descriptive text\n(?:2 [^\n]+\n)*2 TYPE Festival/);
    assert.match(text, /1 EDUC Course\n(?:2 [^\n]+\n)*2 TYPE Vocational/);
    assert.match(text, /1 FACT Example\n(?:2 [^\n]+\n)*2 TYPE Test/);
    assert.doesNotMatch(text, /Birth note:|Name note:/);
  }
  await db('notes2').run("UPDATE person SET bio = 'Changed'");
  assert.doesNotMatch((await gedcomExport('notes2')).body, /Spelling uncertain|An annotation|Main biography/);
});
