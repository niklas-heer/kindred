# kindred.nheer.io

The public website introduces Kindred and leads into the read-only live demo at `https://kindred-demo.niklas-heer.workers.dev/`. A separate Cloudflare Worker named `kindred-site` serves it as static assets on `kindred.nheer.io`, with `workers.dev` and preview URLs turned off.

This folder stays separate from the Kindred web app, its `data/` directory, the family deployment and the existing demo Worker configuration.

## Build and test

Install the repository's Node dependencies once (`npm install` or `mise run install`), then build and run the local website checks:

```sh
node website/build.mjs
node --test website/worker.test.mjs
node website/test.cjs
```

`build.mjs` writes the static output to `website/dist` (ignored by Git) and inserts the version from `package.json`. It copies Kindred's mark from `public/`, the unmodified SIL OFL typefaces from `node_modules/@fontsource-variable/`, and public invented-family screenshots from `docs/images/`.

`worker.test.mjs` verifies the `/_events/*` Worker gates, rate limit handling and `config.mjs` generation.

`test.cjs` opens the built files in Playwright Chromium with the `Content-Security-Policy` header from `website/public/_headers`. It checks desktop, dark mode, mobile, keyboard navigation and eight viewport widths (`320` to `1920` px). It also runs `axe-core` across light and dark modes and both sample themes, verifies the 404 page, and tests the client-side counter and privacy gates. Pass `--shots DIR` to save screenshots.

## Sample family trees

The interactive sample in `#explore` uses invented people and memories drawn from Kindred's public demo generators (`scripts/lib/modern-data.ts` and `scripts/lib/realm-data.ts`) and public screenshots (`docs/images/`):

- **The Lindqvist-Ashworth Family** (modern 3-generation excerpt)
- **The Realm of Aurelmarch** (medieval 3-generation excerpt of House Valcourt)

No real family names or files from `data/` are ever used. All sample state stays in the browser tab.

## Daily totals

The website counts six fixed actions, each at most once per page load:

| Action | Counted when |
| --- | --- |
| `view` | the page is visible |
| `explore` | a visitor interacts with the sample tree |
| `demo` | a link to the hosted live demo is clicked |
| `docs` | a documentation link is clicked |
| `github` | a GitHub repository, release or licence link is clicked |
| `video` | the YouTube video link is clicked |

Each count sends an empty `POST` to `/_events/<action>` with no body, no free text, no URLs, no cookies and no visitor IDs. The page sends nothing for automated browsers (`navigator.webdriver`), local previews, Do Not Track or Global Privacy Control.

Only `/_events/*` invokes `website/worker.mjs`. The Worker checks the origin, method, headers, privacy signals and empty body again, then applies the `EVENT_LIMIT` rate limit (namespace `16122043`). Valid events pass through the private `COUNTERS` service binding to the `KindredMetrics` entrypoint. Everything on the page keeps working if counting fails.

Kindred itself has no analytics.

## Deployment

1. Deploy the private counter Worker that exports the `KindredMetrics` entrypoint.
2. Build the static site and run the local tests:
   ```sh
   node website/build.mjs
   node --test website/worker.test.mjs
   node website/test.cjs
   ```
3. Confirm the GitHub release tag for the version in `package.json` exists, because the page links to it.
4. Authenticate Wrangler with Cloudflare, set `COUNTER_SERVICE` to the private counter Worker name, generate `website/.wrangler/production.json` (ignored by Git) and deploy:
   ```sh
   COUNTER_SERVICE=<private-counter-worker> node website/config.mjs
   npx wrangler deploy --config website/.wrangler/production.json
   ```
5. Verify the live site (sends no counts):
   ```sh
   node website/test.cjs --live
   ```

To roll back a deployment, open the `kindred-site` Worker in the Cloudflare dashboard under **Deployments** and roll back to the previous version.

## Assets

- Typefaces (Cinzel, EB Garamond and Inter variable) come from `@fontsource-variable/*` under the SIL Open Font License 1.1; their licence files are copied into `website/dist/fonts/`.
- Screenshots come from `docs/images/`, generated from the two invented demo families.
- `website/public/social.png` is a 1200 x 630 preview card of the homepage for social link previews. Refresh it when the hero or sample tree changes.
