// Gramps-style shared notes and a nested nickname, through the actual import form and download.
import { readFile } from 'node:fs/promises';
import { expect, openFamily, settled, test } from './fixtures.ts';

const sample = `0 HEAD
1 SOUR Gramps
1 GEDC
2 VERS 5.5.1
1 CHAR UTF-8
0 @I11@ INDI
1 NAME Zora /Testford/
2 NICK Zori
1 BIRT
2 DATE 12 JAN 1810
1 RESI
2 DATE 1842
2 PLAC Samplebridge
2 NOTE @N9@
1 NOTE @N8@
0 @N8@ NOTE Recorded in the village census.
0 @N9@ NOTE Moved to the old mill.
1 CONT The ledger lists the east wing.
0 TRLR
`;

test('preview, import and download keep a nickname, residence and shared notes', async ({ page }) => {
  const tree = await openFamily(page);
  await page.goto(`/${tree}/settings/import`);
  await settled(page);
  await page.getByLabel('Choose a .ged file').setInputFiles({ name: 'example.ged', mimeType: 'text/plain', buffer: Buffer.from(sample) });
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByText('New people: 1', { exact: true })).toBeVisible();
  await page.getByRole('switch', { name: /Add to this family/ }).click();
  await page.getByRole('button', { name: 'Add to the family', exact: true }).click();
  await expect(page.locator('.exchange-done')).toContainText('New people: 1');
  await page.getByRole('switch', { name: /GEDCOM for other programs/ }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download GEDCOM 5.5.1', exact: true }).click();
  const ged = await readFile(await (await pending).path(), 'utf8');
  for (const fact of ['NICK Zori', 'RESI', 'DATE 1842', 'PLAC Samplebridge', 'Recorded in the village census.', 'Moved to the old mill.', 'CONT The ledger lists the east wing.']) {
    expect(ged).toContain(fact);
  }
  expect(ged).not.toContain('_KINDRED_');
  expect(ged).not.toMatch(/NOTE @+N[89]@+/);
  const zipped = page.waitForEvent('download');
  await page.getByRole('link', { name: 'GEDCOM with source attachments (ZIP)' }).click();
  const archive = await readFile(await (await zipped).path());
  expect(archive.readUInt32LE(0)).toBe(0x04034b50);
  expect(archive.includes(Buffer.from('_KINDRED_'))).toBe(false);
  expect(archive.includes(Buffer.from('Moved to the old mill.'))).toBe(true);
});

test('a small window scrolls down to the import button', async ({ page }) => {
  const tree = await openFamily(page);
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto(`/${tree}/settings/import`);
  await settled(page);
  await page.getByLabel('Choose a .ged file').setInputFiles({ name: 'example.ged', mimeType: 'text/plain', buffer: Buffer.from(sample) });
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const add = page.getByRole('button', { name: 'Add to the family', exact: true });
  await expect(add).toBeVisible();
  // Playwright's own click scrolls a clipped box that a reader cannot, so this turns the wheel as a reader would.
  await page.getByRole('heading', { level: 1 }).evaluate((h) => h.scrollIntoView());
  await expect(add).not.toBeInViewport();
  await page.mouse.move(195, 300);
  await page.mouse.wheel(0, 5000);
  await expect(add).toBeInViewport();
});
