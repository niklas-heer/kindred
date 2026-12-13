// Synthetic Gramps Web GEDCOM 5.5.1 fidelity tests through a real scratch family database (never data/):
// import -> DB -> export -> repeat import and fresh re-import, plus privacy, bounds, and deletion guarantees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'kindred-gramps-'));
process.env.KINDRED_DATA_DIR = dir;
process.env.KINDRED_ACCOUNTS_DB = join(dir, 'accounts.db');

const { openSqlite } = await import('../store/node.ts');
const { db } = await import('../db.server.ts');
const { readTree } = await import('./model.ts');
const { readGedcom, writeGedcom } = await import('./gedcom.ts');
const { applyImport, previewImport } = await import('./import.server.ts');
const { gedcomExport } = await import('./export.server.ts');
const { nothingToAdd } = await import('./preview-summary.ts');

test.after(() => rmSync(dir, { recursive: true, force: true }));

function scratchFamily(id: string) {
  const d = openSqlite(join(dir, `${id}.db`), 'tree', { create: true });
  d.exec(`INSERT INTO meta (key, value) VALUES ('id', '${id}'), ('name', 'Gramps ${id}'), ('tagline', ''), ('theme', 'modern'), ('focus', '')`);
  d.close();
}

const GRAMPS_FILE = [
  '0 HEAD',
  '1 SOUR Gramps',
  '2 VERS 5.2.3',
  '2 NAME Gramps Web',
  '1 GEDC',
  '2 VERS 5.5.1',
  '2 FORM LINEAGE-LINKED',
  '1 CHAR UTF-8',
  // Person 1: rich Gramps profile with shared notes, nested nickname, prefixes, standard events & attributes,
  // repeated facts, dated + undated occupations, person-level SOUR, private contacts, restricted notes.
  '0 @I0001@ INDI',
  '1 NAME Dr. Klara /von Falke/',
  '2 NPFX Dr.',
  '2 GIVN Klara',
  '2 SPFX von',
  '2 SURN Falke',
  '2 NICK Klarchen',
  '2 TYPE birth',
  '2 NOTE @N0002@',
  '2 SOUR @S0001@',
  '3 PAGE Name register p. 4',
  '1 NAME Klara /Albers/',
  '2 TYPE married',
  '2 GIVN Klara',
  '2 SURN Albers',
  '1 SEX F',
  '1 BIRT',
  '2 DATE 14 MAY 1892',
  '2 PLAC Regensburg',
  '2 NOTE @N0003@',
  '2 SOUR @S0001@',
  '3 PAGE Birth entry 19',
  '3 QUAY 3',
  '3 DATA',
  '4 DATE 15 MAY 1892',
  '4 TEXT Born in the morning',
  '3 NOTE @N0004@',
  '1 DEAT',
  '2 DATE 3 NOV 1968',
  '2 PLAC Passau',
  '2 CAUS Heart failure',
  '2 AGE 76y',
  '2 NOTE @N0005@',
  '1 OCCU Apothecary',
  '2 DATE 1924',
  '2 PLAC Passau',
  '2 NOTE @N0006@',
  '2 SOUR @S0002@',
  '3 PAGE Trade roll 8',
  '1 OCCU Botanist',
  '2 NOTE Collected alpine herbs',
  '2 SOUR @S0002@',
  '3 PAGE Herbarium index',
  '1 RELI Lutheran',
  '2 DATE 1906',
  '1 NATI Bavarian',
  '1 DSCR Tall with dark eyes',
  '1 FACT Member of the Botanical Society',
  '2 TYPE Membership',
  '2 DATE FROM 1928 TO 1955',
  '1 FACT Gold botanical medal',
  '2 TYPE Distinction',
  '2 DATE 1939',
  '1 WILL',
  '2 DATE 12 JAN 1965',
  '2 PLAC Passau',
  '1 PROB',
  '2 DATE 10 DEC 1968',
  '1 CHRA',
  '2 DATE 1910',
  '1 EVEN',
  '2 TYPE Expedition',
  '1 EVEN Surveyed the Bavarian Forest',
  '2 TYPE Fieldwork',
  '2 DATE 1931',
  '1 RESI',
  '2 DATE 1930',
  '2 PLAC Passau',
  '2 ADDR 42 Private Alley',
  '3 CITY Passau',
  '2 PHON +49 851 000000',
  '2 EMAIL klara.private@example.invalid',
  '1 SSN 999-00-1234',
  '1 IDNO SECRET-ID-77',
  '1 SOUR @S0002@',
  '2 PAGE General dossier p. 1',
  '2 QUAY 2',
  '1 NOTE @N0001@',
  '1 NOTE @N_SECRET@',
  '1 NOTE @N_MISSING@',
  '1 FAMS @F0001@',
  // Person 2: ancestor born > 110 years ago with NO DEAT tag (must stay living and not emit DEAT Y),
  // plus two plain undated OCCUs (first on person.occupation, second as life_event, no duplication).
  '0 @I0002@ INDI',
  '1 NAME Bram /Albers/',
  '2 GIVN Bram',
  '2 SURN Albers',
  '2 NICK Brami',
  '1 SEX M',
  '1 BIRT',
  '2 DATE 1888',
  '2 PLAC Landshut',
  '1 OCCU Clockmaker',
  '1 OCCU Watch repairer',
  '1 FAMS @F0001@',
  // Person 3: child with Gramps _FREL/_MREL mixed parent kinds, linked via FAMC even without CHIL on FAM.
  '0 @I0003@ INDI',
  '1 NAME Nora /Albers/',
  '1 SEX F',
  '1 BIRT',
  '2 DATE 1922',
  '1 FAMC @F0001@',
  '2 _FREL Stepchild',
  '2 _MREL Birth',
  // Person 4 & 5: engaged-only couple (ENGA without MARR -> betrothal) and same-sex couple with two WIFE tags.
  '0 @I0004@ INDI',
  '1 NAME Svenja /Brandt/',
  '1 SEX F',
  '1 BIRT',
  '2 DATE 1985',
  '1 FAMS @F0002@',
  '0 @I0005@ INDI',
  '1 NAME Elke /Dorn/',
  '1 SEX F',
  '1 BIRT',
  '2 DATE 1986',
  '1 FAMS @F0002@',
  // Person 6 & 7: divorced couple with undated DIV and annulment test.
  '0 @I0006@ INDI',
  '1 NAME Marek /Brandt/',
  '1 SEX M',
  '1 BIRT',
  '2 DATE 1955',
  '0 @I0007@ INDI',
  '1 NAME Lina /Dorn/',
  '1 SEX F',
  '1 BIRT',
  '2 DATE 1957',
  // Families
  '0 @F0001@ FAM',
  '1 HUSB @I0002@',
  '1 WIFE @I0001@',
  '1 MARR',
  '2 DATE 5 JUN 1919',
  '2 PLAC Regensburg',
  '2 SOUR @S0001@',
  '3 PAGE Marriage p. 88',
  '1 EVEN',
  '2 TYPE Silver anniversary',
  '2 DATE 5 JUN 1944',
  '1 SOUR @S0002@',
  '2 PAGE Family folder',
  '0 @F0002@ FAM',
  '1 WIFE @I0004@',
  '1 WIFE @I0005@',
  '1 ENGA',
  '2 DATE 10 AUG 2012',
  '2 PLAC Freiburg',
  '2 SOUR @S0002@',
  '3 PAGE Engagement announcement',
  '0 @F0003@ FAM',
  '1 HUSB @I0006@',
  '1 WIFE @I0007@',
  '1 MARR',
  '2 DATE 1980',
  '1 DIV',
  '2 PLAC Munich',
  // Shared notes
  '0 @N0001@ NOTE Klara ran the riverside apothecary for four decades.',
  '1 CONT She kept detailed notebooks on local flora.',
  '0 @N0002@ NOTE Spelled with C in early school records.',
  '0 @N0003@ NOTE Baptised the following Sunday.',
  '0 @N0004@ NOTE Verified from the original parish volume.',
  '0 @N0005@ NOTE Died peacefully at home.',
  '0 @N0006@ NOTE Licensed in Bavaria.',
  '0 @N_SECRET@ NOTE Strictly confidential medical note that must never appear.',
  '1 RESN confidential',
  '0 @N_ORPHAN@ NOTE Orphan note linked to nothing.',
  // Sources
  '0 @S0001@ SOUR',
  '1 TITL Regensburg Parish Register',
  '1 AUTH Parish Office',
  '1 REPO @R0001@',
  '2 CALN REG-1890',
  '1 NOTE @N0004@',
  '0 @S0002@ SOUR',
  '1 TITL Passau Civic Archive',
  '0 @R0001@ REPO',
  '1 NAME Diocesan Archive',
  '0 TRLR',
].join('\r\n') + '\r\n';

test('Gramps Web GEDCOM imports semantically into DB, exports cleanly, and repeat import adds nothing', async () => {
  scratchFamily('gramps1');
  const preview = await previewImport('gramps1', GRAMPS_FILE);
  assert.equal(preview.addCount, 7);
  assert.ok(preview.issues.some((i) => i.code === 'exchange.issue.restricted_note' && i.vars.count === 1));
  assert.ok(preview.issues.some((i) => i.code === 'exchange.issue.note_missing' && i.vars.count === 1));
  assert.ok(preview.issues.some((i) => i.code === 'exchange.issue.unattached_notes' && i.vars.count === 1));
  assert.ok(preview.issues.some((i) => i.code === 'exchange.issue.tag_skipped' && i.vars.tag === 'ADDR'));
  assert.ok(preview.issues.some((i) => i.code === 'exchange.issue.tag_skipped' && i.vars.tag === 'PHON'));
  assert.ok(preview.issues.some((i) => i.code === 'exchange.issue.tag_skipped' && i.vars.tag === 'EMAIL'));
  assert.ok(preview.issues.some((i) => i.code === 'exchange.issue.tag_skipped' && i.vars.tag === 'SSN'));
  assert.ok(preview.issues.some((i) => i.code === 'exchange.issue.tag_skipped' && i.vars.tag === 'IDNO'));

  const applied = await applyImport('gramps1', GRAMPS_FILE, undefined, false);
  assert.equal(applied.people, 7);
  assert.equal(applied.unions, 3);
  assert.equal(applied.parents, 2, 'Nora linked to both parents from FAMC even without CHIL');
  assert.equal(applied.sources, 2);

  const tree = await readTree(db('gramps1'));
  const klara = tree.people.find((p) => p.given === 'Klara')!;
  const bram = tree.people.find((p) => p.given === 'Bram')!;
  const nora = tree.people.find((p) => p.given === 'Nora')!;
  const svenja = tree.people.find((p) => p.given === 'Svenja')!;
  const elke = tree.people.find((p) => p.given === 'Elke')!;

  // Names, prefixes, nested nicknames
  assert.equal(klara.surname, 'von Falke', 'SPFX combined with SURN');
  assert.equal(klara.currentSurname, 'Albers');
  assert.equal(klara.title, 'Dr.', 'NPFX populates empty title');
  assert.equal(klara.nickname, 'Klarchen', 'nested 2 NICK is read');
  assert.equal(bram.nickname, 'Brami');

  // Living safety: Bram born 1888 with no DEAT stays living; Klara with DEAT is not living.
  assert.equal(klara.living, false);
  assert.equal(bram.living, true, 'no inferred death from age alone');

  // Shared notes resolved; sub-notes kept; restricted, missing, and private contacts excluded; CAUS/AGE not folded into bio.
  assert.ok(klara.bio!.includes('Klara ran the riverside apothecary for four decades.\nShe kept detailed notebooks on local flora.'));
  assert.ok(klara.bio!.includes('Name note: Spelled with C in early school records.'));
  assert.ok(klara.bio!.includes('Birth note: Baptised the following Sunday.'));
  assert.ok(klara.bio!.includes('Death note: Died peacefully at home.'));
  assert.ok(!klara.bio!.includes('@N0001@'));
  assert.ok(!klara.bio!.includes('@N_MISSING@'));
  assert.ok(!klara.bio!.includes('Strictly confidential'));
  assert.ok(!klara.bio!.includes('42 Private Alley'));
  assert.ok(!klara.bio!.includes('+49 851 000000'));
  assert.ok(!klara.bio!.includes('klara.private@example.invalid'));
  assert.ok(!klara.bio!.includes('999-00-1234'));
  assert.ok(!klara.bio!.includes('SECRET-ID-77'));
  assert.ok(!klara.bio!.includes('Heart failure'), 'DEAT/CAUS is not folded into bio');
  assert.ok(!klara.bio!.includes('76y'), 'DEAT/AGE is not folded into bio');

  // Non-duplicating OCCU: Klara has 2 OCCU events and occupation === null; Bram has 1 plain + 1 event.
  assert.equal(klara.occupation, null, 'dated/annotated OCCU is not duplicated onto person.occupation');
  assert.equal(bram.occupation, 'Clockmaker');
  const klaraEvents = tree.events!.filter((e) => e.person === klara.id);
  const bramEvents = tree.events!.filter((e) => e.person === bram.id);
  assert.equal(klaraEvents.filter((e) => e.type === 'occupation').length, 2);
  assert.equal(bramEvents.filter((e) => e.type === 'occupation').length, 1);
  assert.equal(bramEvents[0].label, 'Watch repairer');
  assert.ok(klaraEvents.some((e) => e.type === 'occupation' && e.label === 'Apothecary' && e.note === 'Licensed in Bavaria.'));
  assert.ok(klaraEvents.some((e) => e.type === 'occupation' && e.label === 'Botanist' && e.note === 'Collected alpine herbs'));

  // Standard events, FACT, RELI, NATI, DSCR, repeated FACTs, EVEN with value + TYPE; NO FAM/EVEN manufactured on spouses.
  assert.ok(klaraEvents.some((e) => e.type === 'custom' && e.label === 'Religion: Lutheran' && e.date === '1906'));
  assert.ok(klaraEvents.some((e) => e.type === 'custom' && e.label === 'Nationality: Bavarian'));
  assert.ok(klaraEvents.some((e) => e.type === 'custom' && e.label === 'Physical description: Tall with dark eyes'));
  assert.ok(klaraEvents.some((e) => e.type === 'custom' && e.label === 'Membership: Member of the Botanical Society' && e.date === '1928' && e.endDate === '1955'));
  assert.ok(klaraEvents.some((e) => e.type === 'custom' && e.label === 'Distinction: Gold botanical medal' && e.date === '1939'));
  assert.ok(klaraEvents.some((e) => e.type === 'custom' && e.label === 'Will' && e.date === '1965-01-12'));
  assert.ok(klaraEvents.some((e) => e.type === 'custom' && e.label === 'Probate' && e.date === '1968-12-10'));
  assert.ok(klaraEvents.some((e) => e.type === 'christening' && e.label === 'Adult christening' && e.date === '1910'));
  assert.ok(klaraEvents.some((e) => e.type === 'custom' && e.label === 'Fieldwork: Surveyed the Bavarian Forest' && e.date === '1931'));
  assert.ok(!klaraEvents.some((e) => (e.label ?? '').includes('Silver anniversary')), 'FAM/EVEN is not duplicated onto spouses');
  assert.ok(!bramEvents.some((e) => (e.label ?? '').includes('Silver anniversary')));
  const resi = klaraEvents.find((e) => e.type === 'residence')!;
  assert.equal(resi.place, 'Passau');
  assert.equal(resi.note, '', 'private ADDR/PHON/EMAIL on RESI never enter event note');

  // Mixed parent kinds from _FREL/_MREL
  const noraParents = tree.parents.filter((l) => l.child === nora.id);
  assert.equal(noraParents.find((l) => l.parent === bram.id)?.kind, 'step');
  assert.equal(noraParents.find((l) => l.parent === klara.id)?.kind, 'biological');

  // Partnerships: marriage, same-sex betrothal (ENGA), undated divorce (DIV)
  const betrothal = tree.unions.find((u) => u.kind === 'betrothal')!;
  assert.deepEqual([betrothal.a, betrothal.b].sort(), [svenja.id, elke.id].sort());
  assert.equal(betrothal.start, '2012-08-10');
  assert.equal(betrothal.place, 'Freiburg');
  const divorced = tree.unions.find((u) => u.endReason === 'divorce')!;
  assert.equal(divorced.end, null);

  // Sources and citations: shared note on source, CALN fallback, DATA/DATE + citation NOTE, person-level SOUR, FAM SOUR, ENGA SOUR.
  const parish = tree.sources!.find((s) => s.title === 'Regensburg Parish Register')!;
  assert.equal(parish.reference, 'REG-1890');
  assert.equal(parish.note, 'Verified from the original parish volume.');
  const birthCite = tree.citations!.find((c) => c.target.fact === 'birth' && c.target.person === klara.id)!;
  assert.ok(birthCite.transcription.includes('Date: 15 MAY 1892'));
  assert.ok(birthCite.transcription.includes('Born in the morning'));
  assert.ok(birthCite.transcription.includes('Verified from the original parish volume.'));
  const klaraNameCites = tree.citations!.filter((c) => c.target.fact === 'name' && c.target.person === klara.id);
  assert.equal(klaraNameCites.length, 2, 'both NAME/SOUR and INDI/SOUR are retained');
  assert.ok(klaraNameCites.some((c) => c.page === 'General dossier p. 1'));
  assert.ok(tree.citations!.some((c) => c.target.fact === 'partnership' && c.page === 'Family folder'));
  assert.ok(tree.citations!.some((c) => c.target.fact === 'partnership' && c.target.partnership === betrothal.id && c.page === 'Engagement announcement'));

  // Export from DB: exact OCCU count (4 total: 2 on Klara + 2 on Bram), only 1 DEAT (Klara only), nested 2 NICK, undated DIV Y.
  const exported = (await gedcomExport('gramps1')).body;
  assert.equal(exported.match(/\r\n1 OCCU/g)?.length, 4, 'no OCCU duplication on export');
  assert.equal(exported.match(/\r\n1 DEAT/g)?.length, 1, 'no fabricated DEAT Y exported for living ancestors');
  assert.match(exported, /\r\n2 NICK Klarchen\r\n/);
  assert.match(exported, /\r\n1 DIV Y\r\n/);
  assert.match(exported, /1 DIV Y\r\n2 PLAC Munich/);
  assert.equal(exported.match(/^1 ENGA/gm)?.length, 1);
  assert.equal(exported.match(/Engagement announcement/g)?.length, 1);
  assert.doesNotMatch(exported, /Strictly confidential|42 Private Alley|klara\.private|999-00-1234|SECRET-ID-77/);

  // Repeat import of the SAME Gramps file and of Kindred's export both add nothing.
  const repeatOriginal = await previewImport('gramps1', GRAMPS_FILE);
  assert.equal(nothingToAdd(repeatOriginal), true, 're-importing the original Gramps file adds nothing');
  const repeatExport = await previewImport('gramps1', exported);
  assert.equal(nothingToAdd(repeatExport), true, 're-importing Kindred’s own export adds nothing');

  // Fresh DB re-import preserves the exported tree cleanly.
  scratchFamily('gramps2');
  const reimported = await applyImport('gramps2', exported, undefined, false);
  assert.equal(reimported.people, 7);
  assert.equal(reimported.unions, 3);
  assert.equal(reimported.parents, 2);
  const tree2 = await readTree(db('gramps2'));
  assert.equal(tree2.events!.length, tree.events!.length);
  assert.equal(tree2.citations!.length, tree.citations!.length);
});

test('shared-note expansion is bounded, unknown pointers are omitted, and escaped @N1@ stays literal', () => {
  const big = 'A'.repeat(120_000);
  const lines = ['0 HEAD', '1 CHAR UTF-8', `0 @N_BIG@ NOTE ${big}`];
  for (let i = 1; i <= 10; i++) {
    lines.push(`0 @I${i}@ INDI`, `1 NAME Person${i} /Bounds/`, '1 NOTE @N_BIG@');
  }
  lines.push(
    '0 @I99@ INDI', '1 NAME Literal /At/', '1 NOTE @@N_BIG@@', '1 FAMC @F_GONE@',
    '0 TRLR',
  );
  const back = readGedcom(lines.join('\r\n'));
  const expanded = back.people.filter((p) => p.id !== '@I99@' && p.bio === big);
  assert.equal(expanded.length, 4, 'per-note budget caps expansion at 4 × 120 KB <= 500 KB');
  const limitIssue = back.issues.find((i) => i.code === 'exchange.issue.note_limit');
  assert.equal(limitIssue?.vars.count, 6);
  const literal = back.people.find((p) => p.id === '@I99@')!;
  assert.equal(literal.bio, '@N_BIG@', 'escaped @@N_BIG@@ is literal text, not a shared-note pointer');
  assert.ok(back.issues.some((i) => i.code === 'exchange.issue.unknown_family_ref' && i.vars.family === '@F_GONE@'));
});

test('deleting or editing imported facts in the DB does not leak back on export', async () => {
  scratchFamily('gramps-edit');
  await applyImport('gramps-edit', GRAMPS_FILE, undefined, false);
  const d = db('gramps-edit');
  const klara = (await readTree(d)).people.find((p) => p.given === 'Klara')!;
  await d.run("DELETE FROM life_event WHERE person = ? AND label LIKE 'Religion:%'", klara.id);
  await d.run('UPDATE person SET bio = ? WHERE id = ?', 'Short updated bio.', klara.id);
  const out = (await gedcomExport('gramps-edit')).body;
  assert.doesNotMatch(out, /Lutheran/);
  assert.doesNotMatch(out, /riverside apothecary/);
  assert.match(out, /1 NOTE Short updated bio\./);
  // The text writer can link source files when the caller provides the corresponding ZIP entries.
  const model = await readTree(d);
  const withAttach = writeGedcom(model, new Date('2026-12-13T12:00:00Z'), new Map([[model.sources![0].id, [{ path: 'sources/1.pdf', format: 'pdf', title: 'scan.pdf' }]]])).text;
  assert.match(withAttach, /2 FILE sources\/1\.pdf\r\n3 FORM pdf\r\n2 TITL scan\.pdf/);
});
