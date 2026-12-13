// Journey 44: a source's own files (docs/suggestions.md, "A source's files"; src/lib/sources.server.ts). The steward, an
// editor, adds a new source on the Sources page with a scan and a PDF; the card lists both and each opens for members only.
// A GIF is refused in the browser, a PDF with active content by the server. The first upload of another new source is cut
// off: the dialog stays open with the source saved and the file not, and saving again sends only the file, with no second
// source. Editing a source removes one file (its address is gone afterwards) and adds another. Invented names only.
import { checkAxe, expect, openFamily, settled, test } from './fixtures.ts';
import type { Page } from '@playwright/test';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n\nxref\n0 1\ntrailer\n<<>>\nstartxref\n9\n%%EOF\n');
const ACTIVE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>\nendobj\n%%EOF\n');
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary');

async function openSources(page: Page, tree: string) {
  await page.goto(`/${tree}/research/sources`);
  await settled(page);
}

/** The new-source dialog, with its title filled in. */
async function newSource(page: Page, title: string) {
  await page.getByRole('button', { name: 'New source' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New source' });
  await dialog.getByRole('textbox', { name: 'Title' }).fill(title);
  return dialog;
}

const card = (page: Page, title: string) => page.locator('.source-card', { has: page.getByRole('heading', { name: title, exact: true }) });

test('source files: an editor adds, retries and removes pictures and PDFs of a source', async ({ page, browser, issues, baseURL }) => {
  test.setTimeout(180_000);
  const tree = await openFamily(page);
  await openSources(page, tree);

  // ---------- a new source with a scan and a PDF ----------
  const letter = 'Letter from Aunt Ilse, 1922';
  let dialog = await newSource(page, letter);
  const picker = dialog.locator('input[type=file]');
  await picker.setInputFiles([
    { name: 'letter-front.png', mimeType: 'image/png', buffer: PNG },
    { name: 'transcript.pdf', mimeType: 'application/pdf', buffer: PDF },
  ]);
  // A GIF is not taken: the dialog says so before anything is sent.
  await picker.setInputFiles({ name: 'stamp.gif', mimeType: 'image/gif', buffer: GIF });
  await expect(dialog.getByRole('alert').filter({ hasText: 'stamp.gif is not a picture or a PDF.' })).toBeVisible();
  const files = dialog.getByRole('list', { name: 'Files' });
  await expect(files.getByRole('listitem')).toHaveCount(2);
  await checkAxe(page, 'source dialog with files');
  await dialog.getByRole('button', { name: 'Save the source' }).click();
  await expect(dialog).toBeHidden();
  const shown = card(page, letter).getByRole('list', { name: 'Files of this source' });
  await expect(shown.getByRole('link')).toHaveText(['letter-front.png', 'transcript.pdf']);

  // Each opens for a member, as the type its bytes are; to someone signed out it is not there.
  const href = (await shown.getByRole('link', { name: 'letter-front.png' }).getAttribute('href'))!;
  expect(href).toMatch(new RegExp(`^/api/source-file/${tree}/[0-9a-f-]{36}\\.png$`));
  const served = await page.request.get(href);
  expect(served.status()).toBe(200);
  expect(served.headers()['content-type']).toContain('image/png');
  const stranger = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  expect((await stranger.request.get(href)).ok()).toBe(false);
  expect((await stranger.request.post(`/api/source-upload/${tree}/whatever`, { headers: { 'Content-Type': 'image/png' }, data: PNG })).ok()).toBe(false);
  await stranger.close();

  // ---------- a PDF with active content is refused by the server ----------
  // The refusal (415) and, below, the cut-off upload are failed requests the browser logs; both are meant.
  issues.allow(/Failed to load resource: (the server responded with a status of 415|net::ERR_CONNECTION_RESET).*\/api\/source-upload\//);
  await card(page, letter).getByRole('button', { name: `Change ${letter}` }).click();
  dialog = page.getByRole('dialog', { name: 'Change the source' });
  await dialog.locator('input[type=file]').setInputFiles({ name: 'macro.pdf', mimeType: 'application/pdf', buffer: ACTIVE_PDF });
  await dialog.getByRole('button', { name: 'Save the source' }).click();
  await expect(dialog.getByRole('alert').filter({ hasText: /macro\.pdf was not saved: Only pictures .* without active content/ })).toBeVisible();
  await expect(dialog.getByText('The source is saved, but not every file change went through.')).toBeVisible();
  // Left out, the rest is done: nothing more to save.
  await dialog.getByRole('button', { name: 'Leave out macro.pdf' }).click();
  await dialog.getByRole('button', { name: 'Save the source' }).click();
  await expect(dialog).toBeHidden();
  await expect(shown.getByRole('link')).toHaveText(['letter-front.png', 'transcript.pdf']);

  // ---------- a lost upload: saving again sends only what did not go ----------
  const register = 'Baptisms of St Brigid, 1890–1900';
  dialog = await newSource(page, register);
  await dialog.locator('input[type=file]').setInputFiles({ name: 'page-12.png', mimeType: 'image/png', buffer: PNG });
  let cut = true;
  await page.route('**/api/source-upload/**', (route) => (cut ? (cut = false, route.abort('connectionreset')) : route.continue()));
  await dialog.getByRole('button', { name: 'Save the source' }).click();
  await expect(dialog.getByRole('alert').filter({ hasText: 'page-12.png was not saved' })).toBeVisible();
  await expect(dialog).toBeVisible();
  // The source itself is there already.
  await expect(card(page, register)).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Save the source' }).click();
  await expect(dialog).toBeHidden();
  await page.unroute('**/api/source-upload/**');
  await expect(card(page, register)).toHaveCount(1);
  await expect(card(page, register).getByRole('link', { name: 'page-12.png' })).toBeVisible();

  // ---------- removing one file and adding another ----------
  await card(page, letter).getByRole('button', { name: `Change ${letter}` }).click();
  dialog = page.getByRole('dialog', { name: 'Change the source' });
  await dialog.getByRole('button', { name: 'Remove letter-front.png' }).click();
  await expect(dialog.getByText('Removed when you save')).toBeVisible();
  // Changed one's mind, then again: the file is kept until the save, and the button says what it will do.
  await dialog.getByRole('button', { name: 'Keep letter-front.png' }).click();
  await dialog.getByRole('button', { name: 'Remove letter-front.png' }).click();
  await dialog.locator('input[type=file]').setInputFiles({ name: 'letter-back.png', mimeType: 'image/png', buffer: PNG });
  await dialog.getByRole('button', { name: 'Save the source' }).click();
  await expect(dialog).toBeHidden();
  await expect(shown.getByRole('link')).toHaveText(['transcript.pdf', 'letter-back.png']);
  expect((await page.request.get(href)).status()).toBe(404);

  // A fresh load shows the same order from the server.
  await page.reload();
  await settled(page);
  await expect(card(page, letter).getByRole('link')).toHaveText(['transcript.pdf', 'letter-back.png']);
});
