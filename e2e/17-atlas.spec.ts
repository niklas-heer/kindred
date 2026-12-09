// Journey 17: the Atlas opens on where most of the family lived and offers the places beyond that view. "Show all" widens the
// map and offers the way back, with reduced motion too (a button drawn over the map once handed its click to the map's drag).
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { checkAxe, expect, openFamily, settled, STEWARD, test } from './fixtures.ts';

/** Births in four towns close together and one far away, written straight into the scratch family's database. */
function addBirthplaces(tree: string) {
  const d = new DatabaseSync(join(process.env.KINDRED_E2E_DATA!, `${tree}.db`));
  d.exec('PRAGMA busy_timeout = 5000');
  const place = d.prepare('INSERT OR IGNORE INTO place (name, lat, lng, country) VALUES (?, ?, ?, ?)');
  const towns: [string, number, number, number][] = [['Uppsala', 59.86, 17.64, 4], ['Stockholm', 59.33, 18.07, 4], ['Västerås', 59.61, 16.55, 3], ['Örebro', 59.27, 15.21, 3], ['Melbourne', -37.81, 144.96, 1]];
  const person = d.prepare('INSERT OR IGNORE INTO person (id, given, surname, born, born_place, living, sex) VALUES (?, ?, ?, ?, ?, 0, ?)');
  for (const [name, lat, lng, n] of towns) {
    place.run(name, lat, lng, name === 'Melbourne' ? 'AU' : 'SE');
    for (let i = 0; i < n; i++) person.run(`e2e-atlas-${name}-${i}`, `Atlas${i}`, 'Mapperton', `19${10 + i}-01-02`, name, i % 2 ? 'm' : 'f');
  }
  d.close();
}

test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('atlas: "Show all" widens the map to every place, and the way back returns', async ({ page }) => {
  const tree = await openFamily(page);
  addBirthplaces(tree);
  await page.goto(`/${tree}/atlas`);
  await settled(page);
  const transform = () => page.locator('.atlas-canvas svg g[transform]').first().getAttribute('transform');
  const before = await transform();
  await page.getByRole('button', { name: /1 place beyond this view · Show all/ }).click();
  await expect(page.getByRole('button', { name: 'Back to where most of the family lived' })).toBeVisible();
  expect(await transform()).not.toBe(before);
  await page.getByRole('button', { name: 'Back to where most of the family lived' }).click();
  await expect(page.getByRole('button', { name: /beyond this view · Show all/ })).toBeVisible();
  expect(await transform()).toBe(before);
});

// Valid 1x1 transparent PNG so the journey never contacts tile.openstreetmap.org.
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

test('maps: optional OpenStreetMap background works on Atlas, account menu and place picker', async ({ page }) => {
  const tree = await openFamily(page);
  addBirthplaces(tree);
  const tileRequests: string[] = [];
  await page.route('https://tile.openstreetmap.org/**', (route) => {
    tileRequests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG });
  });

  // Starts on the offline vector map with zero external tile requests.
  await page.goto(`/${tree}/atlas`);
  await settled(page);
  expect(tileRequests).toEqual([]);
  await expect(page.locator('.atlas-canvas .map-tiles')).toHaveCount(0);

  // Switching to OpenStreetMap loads tiles, shows OSM attribution, and persists in the account menu.
  const osmBtn = page.getByRole('button', { name: 'Streets' });
  await expect(osmBtn).toHaveAttribute('aria-pressed', 'false');
  await osmBtn.click();
  await expect(osmBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.atlas-canvas .map-tile[data-ready="true"]').first()).toBeVisible();
  await expect(page.locator('.atlas-attr a')).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  expect(tileRequests.length).toBeGreaterThan(0);
  await checkAxe(page, 'atlas with OpenStreetMap');

  // Account menu reflects the setting.
  await page.locator('[data-tour="account-menu"]').click();
  const menuItem = page.getByRole('menuitemcheckbox', { name: /OpenStreetMap background/ });
  await expect(menuItem).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  // Place picker (PinMap) also opens on OpenStreetMap and can switch back to Offline.
  await page.goto(`/${tree}`);
  await settled(page);
  await page.getByRole('button', { name: new RegExp(`^${STEWARD.given} ${STEWARD.surname}`) }).first().click();
  await page.getByRole('tab', { name: 'Edit' }).click();
  await page.getByRole('button', { name: /Place it on the map|Move the pin/i }).first().click();
  const mapStyle = page.getByRole('group', { name: 'Map background' });
  await expect(mapStyle.getByRole('button', { name: 'OpenStreetMap' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.pm-map .map-tile[data-ready="true"]').first()).toBeVisible();
  await expect(page.locator('.pm-attr a')).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  await checkAxe(page, 'pin map with OpenStreetMap');

  // Switching back to Offline removes tiles and persists.
  await mapStyle.getByRole('button', { name: 'Offline' }).click();
  await expect(mapStyle.getByRole('button', { name: 'Offline' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.pm-map .map-tiles')).toHaveCount(0);
});
