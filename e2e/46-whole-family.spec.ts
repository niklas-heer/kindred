// Journey 46: the whole family on one canvas. The view draws everyone the register lists, one card each, also someone
// linked to nobody; it opens by toolbar, key and link, does not move when someone is selected, and fits a phone.
import { checkAxe, expect, openFamily, settled, test } from './fixtures.ts';

// Invented: a couple with a child, her parents, and Quill, whom nobody is linked to.
const people = [['Runa', 'F', 1950, 'FAMS @F1@', 'FAMC @F2@'], ['Tove', 'M', 1948, 'FAMS @F1@'], ['Ylva', 'F', 1980, 'FAMC @F1@'], ['Birk', 'M', 1920, 'FAMS @F2@'], ['Hedi', 'F', 1922, 'FAMS @F2@'], ['Quill', 'M', 1951]];
const sample = [
  '0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
  ...people.flatMap(([name, sex, born, ...links], i) => [`0 @P${i}@ INDI`, `1 NAME ${name} /Wholeford/`, `1 SEX ${sex}`, '1 BIRT', `2 DATE ${born}`, ...links.map((l) => `1 ${l}`)]),
  '0 @F1@ FAM', '1 HUSB @P1@', '1 WIFE @P0@', '1 CHIL @P2@', '0 @F2@ FAM', '1 HUSB @P3@', '1 WIFE @P4@', '1 CHIL @P0@', '0 TRLR', '',
].join('\n');

test('the whole family shows everyone in the register, on a desktop and on a phone', async ({ page }) => {
  const tree = await openFamily(page);
  await page.goto(`/${tree}/settings/import`);
  await settled(page);
  await page.getByLabel('Choose a .ged file').setInputFiles({ name: 'whole.ged', mimeType: 'text/plain', buffer: Buffer.from(sample) });
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('switch', { name: /Add to this family/ }).click();
  await page.getByRole('button', { name: 'Add to the family', exact: true }).click();
  await expect(page.locator('.exchange-done')).toContainText(`New people: ${people.length}`);

  await page.goto(`/${tree}/people`);
  await settled(page);
  const listed = await page.locator('.reg-name a').count();
  expect(listed).toBeGreaterThan(people.length);

  await page.goto(`/${tree}`);
  await settled(page);
  await page.keyboard.press('4');
  await expect(page).toHaveURL(/view=whole/);
  const view = page.getByRole('button', { name: 'Whole family', exact: true });
  await expect(view).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('f');
  const cards = page.locator('.world [data-person]');
  await expect.poll(async () => new Set(await cards.evaluateAll((all) => all.map((c) => (c as HTMLElement).dataset.person))).size).toBe(listed);
  await expect(page.locator('.minimap')).toContainText(`${listed} people`);
  await checkAxe(page, 'tree (whole family)');

  // Selecting someone shows them and leaves everyone where they are.
  const places = () => page.locator('.world .slot').evaluateAll((all) => all.map((c) => (c as HTMLElement).style.transform).sort());
  const before = await places();
  await cards.last().click();
  await expect(page).toHaveURL(/sel=/);
  expect(await places()).toEqual(before);

  // The view is remembered, and on a phone the toolbar stays one row.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${tree}`);
  await settled(page);
  await expect(view).toHaveAttribute('aria-pressed', 'true');
  expect((await page.locator('.tree-toolbar').boundingBox())!.height).toBeLessThan(60);
  await page.getByRole('button', { name: 'Family', exact: true }).click();
  await expect(page).toHaveURL(/view=family/);
  await checkAxe(page, 'tree (whole family, phone)');
});
