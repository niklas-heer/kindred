// Journey 46: the whole family on one canvas. The view draws everyone the register lists, one card each, also someone
// linked to nobody; it opens by toolbar, key and link, does not move when someone is selected, and fits a phone.
import { checkAxe, expect, openFamily, settled, test } from './fixtures.ts';

// Invented: a couple with a child, her parents, and Quill, whom nobody is linked to. The child has thirty of her own, so
// that the whole tree in view is as far out as in a large family, where cards are shields without a written name.
const KIDS = Array.from({ length: 30 }, (_, i) => `Kin${i + 1}`);
const people = [['Runa', 'F', 1950, 'FAMS @F1@', 'FAMC @F2@'], ['Tove', 'M', 1948, 'FAMS @F1@'], ['Ylva', 'F', 1980, 'FAMC @F1@', 'FAMS @F3@'], ['Birk', 'M', 1920, 'FAMS @F2@'], ['Hedi', 'F', 1922, 'FAMS @F2@'], ['Quill', 'M', 1951], ...KIDS.map((name, i) => [name, 'F', 2000 + (i % 20), 'FAMC @F3@'])];
const sample = [
  '0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
  ...people.flatMap(([name, sex, born, ...links], i) => [`0 @P${i}@ INDI`, `1 NAME ${name} /Wholeford/`, `1 SEX ${sex}`, '1 BIRT', `2 DATE ${born}`, ...links.map((l) => `1 ${l}`)]),
  '0 @F1@ FAM', '1 HUSB @P1@', '1 WIFE @P0@', '1 CHIL @P2@', '0 @F2@ FAM', '1 HUSB @P3@', '1 WIFE @P4@', '1 CHIL @P0@',
  '0 @F3@ FAM', '1 WIFE @P2@', ...KIDS.map((_, i) => `1 CHIL @P${6 + i}@`), '0 TRLR', '',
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
  // The register's own total: its table holds only the rows on the screen.
  const listed = Number(/(\d+) people/.exec(await page.locator('main').innerText())![1]);
  expect(listed).toBeGreaterThan(people.length);

  await page.goto(`/${tree}`);
  await settled(page);
  await page.keyboard.press('4');
  await expect(page).toHaveURL(/view=whole/);
  const view = page.getByRole('button', { name: 'Whole family', exact: true });
  await expect(view).toHaveAttribute('aria-pressed', 'true');
  // As it opens. Zoomed out to fit, a large family's cards are smaller than a finger in every view.
  await checkAxe(page, 'tree (whole family)');
  await page.keyboard.press('f');
  const cards = page.locator('.world [data-person]');
  // Everyone is inside the canvas, not only drawn just past its edge.
  const onScreen = () => cards.evaluateAll((all) => {
    const c = document.querySelector('.canvas')!.getBoundingClientRect();
    return new Set(all.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1;
    }).map((el) => (el as HTMLElement).dataset.person)).size;
  });
  await expect.poll(onScreen).toBe(listed);
  await expect(page.locator('.minimap')).toContainText(`${listed} people`);

  // Selecting someone in view shows them and moves nothing: neither the camera nor the cards.
  const world = page.locator('.world');
  const camera = () => world.evaluate((w) => (w as HTMLElement).style.transform);
  const places = () => page.locator('.world .slot').evaluateAll((all) => all.map((c) => (c as HTMLElement).style.transform).sort());
  const [cam, before] = [await camera(), await places()];
  const quill = page.locator('.world').getByRole('button', { name: /^Quill/ });
  await quill.click();
  await expect(page).toHaveURL(/sel=/);
  await expect(page.locator('.panel, .sheet').filter({ hasText: 'Quill' }).first()).toBeVisible();
  expect(await camera()).toBe(cam);
  expect(await places()).toEqual(before);

  // Centring on someone goes to them, and Back returns to where the reader was.
  await page.goto(`/${tree}?view=whole`);
  await settled(page);
  const start = page.locator('.world .slot.is-focus [data-person]');
  const first = await start.getAttribute('data-person');
  await page.keyboard.press('f');
  await quill.dblclick();
  await expect(page).toHaveURL(/focus=/);
  for (let i = 0; i < 6; i++) await page.keyboard.press('=');
  await page.goBack();
  if ((await start.getAttribute('data-person')) !== first) await page.goBack();
  await expect(start).toHaveAttribute('data-person', first!);
  await expect(start).toBeInViewport({ ratio: 1 });

  // The view is remembered, and on a phone the toolbar stays one row.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${tree}`);
  await settled(page);
  await expect(view).toHaveAttribute('aria-pressed', 'true');
  expect((await page.locator('.tree-toolbar').boundingBox())!.height).toBeLessThan(60);
  await checkAxe(page, 'tree (whole family, phone)');
  // The name of the view is whole on the narrowest phone too.
  await page.setViewportSize({ width: 320, height: 640 });
  const label = view.locator('.tb-label');
  await expect.poll(() => label.evaluate((l) => l.scrollWidth - l.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Family', exact: true }).click();
  await expect(page).toHaveURL(/view=family/);
});
