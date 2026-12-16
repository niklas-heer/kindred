// Run after 'node website/build.mjs'.
// Pass --live to check https://kindred.nheer.io/, or --shots DIR to save screenshots.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function loadChromium() {
  try {
    return require("@playwright/test").chromium;
  } catch {
    return require("playwright").chromium;
  }
}

const chromium = loadChromium();
const origin = "https://kindred.nheer.io";
const root = path.join(__dirname, "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));
const live = process.argv.includes("--live");
const shots = process.argv.includes("--shots")
  ? process.argv[process.argv.indexOf("--shots") + 1]
  : null;
const socialOut = process.argv.includes("--social")
  ? process.argv[process.argv.indexOf("--social") + 1]
  : null;

function resolveExecutablePath() {
  const envPath = process.env.KINDRED_WEBSITE_BROWSER || process.env.KINDRED_E2E_BROWSER;
  if (envPath) return envPath;
  if (fs.existsSync(chromium.executablePath())) return undefined;
  for (const candidate of [
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

async function open(browser, options = {}) {
  const context = await browser.newContext({
    reducedMotion: "reduce",
    ...options,
  });
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") page.errors.push(m.text());
  });
  page.on("request", (r) => {
    const url = new URL(r.url());
    assert.equal(url.origin, origin, `Unexpected third-party request: ${r.url()}`);
    assert.ok(!url.pathname.startsWith("/_events/"), "Browser tests must never send live counts");
  });
  if (!live) {
    const policy = fs
      .readFileSync(path.join(root, "_headers"), "utf8")
      .match(/Content-Security-Policy: (.*)/)[1];
    await page.route(origin + "/**", (route) => {
      const name = new URL(route.request().url()).pathname;
      const file = path.join(root, name === "/" ? "index.html" : name);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        return route.fulfill({
          status: 404,
          body: fs.readFileSync(path.join(root, "404.html")),
          headers: {
            "content-type": types[".html"],
            "content-security-policy": policy,
          },
        });
      }
      return route.fulfill({
        body: fs.readFileSync(file),
        headers: {
          "content-type": types[path.extname(file)] || "application/octet-stream",
          "content-security-policy": policy,
        },
      });
    });
  }
  return page;
}

const shot = async (page, name, options) =>
  shots && page.screenshot({ path: path.join(shots, name + ".png"), ...options });

async function exploreFlow(browser, name, options) {
  const page = await open(browser, options);
  const response = await page.goto(origin + "/");
  assert.equal(response.status(), 200);
  await page.evaluate(() => document.fonts.ready);

  if (live) {
    assert.match(response.headers()["content-security-policy"], /object-src 'none'/);
  }

  // Verify core links exist and point to the approved destinations.
  assert.ok(
    (await page.locator('a[href="https://kindred-demo.niklas-heer.workers.dev/"][data-count="demo"]').count()) >= 3,
    "Expected prominent links to the live demo",
  );
  assert.ok(
    (await page.locator('a[href="https://youtu.be/UoeDqWzIjes"][data-count="video"]').count()) >= 2,
    "Expected links to the 55-second YouTube video",
  );
  assert.ok(
    (await page.locator('a[data-count="docs"]').count()) >= 3,
    "Expected documentation links",
  );
  assert.ok(
    (await page.locator('a[href="https://github.com/niklas-heer/kindred"][data-count="github"]').count()) >= 2,
    "Expected GitHub repository links",
  );
  assert.equal(
    await page.locator('footer a[href="https://nheer.io/?v=1"]').count(),
    1,
    "Expected back link to https://nheer.io/?v=1",
  );

  await shot(page, name + "-1-top");

  // Default state: Lindqvist-Ashworth with Kerstin Sjöberg selected as You.
  assert.equal(await page.innerText("#sample-family-name"), "The Lindqvist-Ashworth Family");
  assert.equal(await page.innerText("#inspector-name"), "Kerstin Sjöberg");
  assert.equal(await page.innerText("#kinship-rel"), "This is you");
  assert.ok((await page.locator("#tree-lines line").count()) > 0, "Expected SVG tree connectors");

  // Select Alice Ashworth and check dynamic kinship and tabs.
  await page.click('[data-person="alice"]');
  assert.equal(await page.innerText("#inspector-name"), "Alice Ashworth");
  assert.equal(await page.innerText("#kinship-rel"), "Your maternal grandmother");
  assert.match(await page.innerText("#kinship-path"), /Kerstin → Signe → Alice/);

  await page.click("#itab-life");
  assert.match(await page.innerText("#inspector-panel"), /1930/);
  assert.match(await page.innerText("#inspector-panel"), /Freiburg/);

  await page.click("#itab-memories");
  assert.match(await page.innerText("#inspector-panel"), /Granny Alice sang the whole way/);

  await page.click("#itab-overview");
  assert.match(await page.innerText("#inspector-panel"), /Cardamom buns/);

  // Switch perspective to Alice and verify kinship recalculates for everyone.
  await page.click("#set-perspective");
  assert.equal(await page.innerText("#perspective-name"), "Alice Ashworth");
  assert.equal(await page.innerText("#kinship-rel"), "This is you");
  assert.equal(
    await page.locator('[data-person="kerstin"] .card-rel').innerText(),
    "Granddaughter",
  );
  assert.equal(
    await page.locator('[data-person="kjell"] .card-rel').innerText(),
    "Husband",
  );

  // Switch lens and sample theme.
  await page.click('[data-lens="focus"]');
  assert.ok((await page.locator(".person-card.is-dim").count()) > 0);
  await page.click('[data-lens="direct"]');
  await page.click('[data-sample-theme="paper"]');
  assert.equal(await page.locator("#sample-frame").getAttribute("data-sample-theme"), "paper");

  await page.locator("#explore").scrollIntoViewIfNeeded();
  await shot(page, name + "-2-paper-sample");

  // Switch back to Codex and switch to the invented Realm of Aurelmarch family.
  await page.click('[data-sample-theme="codex"]');
  await page.click("#tab-realm");
  assert.equal(await page.innerText("#sample-family-name"), "The Realm of Aurelmarch");
  assert.equal(await page.innerText("#inspector-name"), "King Ulric the Pious");
  assert.equal(await page.innerText("#lens-focus-btn"), "House Valcourt");
  await page.click('[data-person="anselm"]');
  assert.equal(await page.innerText("#kinship-rel"), "Your father");

  await page.locator("#explore").scrollIntoViewIfNeeded();
  await shot(page, name + "-3-realm");

  if (shots) {
    for (const image of await page.locator("img").all()) {
      await image.scrollIntoViewIfNeeded();
    }
    await page.waitForTimeout(250);
    await shot(page, name + "-4-full", { fullPage: true });
  }

  assert.deepEqual(page.errors, []);
  await page.context().close();
}

async function keyboard(browser) {
  const page = await open(browser);
  await page.goto(origin + "/#explore");
  await page.focus("#tab-modern");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.evaluate(() => document.activeElement.id), "tab-realm");
  assert.equal(await page.innerText("#sample-family-name"), "The Realm of Aurelmarch");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.innerText("#sample-family-name"), "The Lindqvist-Ashworth Family");

  await page.focus('[data-person="erik"]');
  await page.keyboard.press("Enter");
  assert.equal(await page.innerText("#inspector-name"), "Erik Lindqvist");
  assert.equal(await page.innerText("#kinship-rel"), "Your maternal uncle");

  await page.focus("#itab-overview");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.evaluate(() => document.activeElement.id), "itab-life");
  assert.match(await page.innerText("#inspector-panel"), /Whitby/);

  assert.deepEqual(page.errors, []);
  await page.context().close();
}

async function layout(browser) {
  const page = await open(browser);
  await page.goto(origin + "/");
  await page.evaluate(() => document.fonts.ready);

  for (const width of [320, 390, 640, 768, 960, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(40);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      `Unexpected horizontal overflow at ${width}px`,
    );
    assert.deepEqual(
      await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            "h1,h2,h3,.sample-frame,.inspector,.video-copy,.feature-card,.showcase-card,.deploy-card,.site-footer",
          ),
        ]
          .filter((e) => e.scrollWidth > e.clientWidth + 2)
          .map((e) => e.className || e.textContent.trim().slice(0, 40)),
      ),
      [],
      `Clipped element at ${width}px`,
    );
  }

  assert.equal(
    await page.locator("link[rel=canonical]").getAttribute("href"),
    origin + "/",
  );
  assert.equal(
    await page.locator('a[href*="/releases/tag/"]').getAttribute("href"),
    `https://github.com/niklas-heer/kindred/releases/tag/v${pkg.version}`,
  );
  assert.deepEqual(page.errors, []);
  await page.context().close();
}

async function accessibility(browser) {
  const axe = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
  for (const colorScheme of ["light", "dark"]) {
    const page = await open(browser, { colorScheme });
    await page.goto(origin + "/");
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(axe);

    const check = async (label) => {
      const results = await page.evaluate(() => window.axe.run());
      const hits = results.violations.flatMap((v) =>
        v.nodes.map((n) => `${colorScheme}/${label} ${v.id}: ${n.target} ${n.failureSummary}`),
      );
      assert.deepEqual(hits, []);
    };

    await check("codex-modern");
    await page.click('[data-sample-theme="paper"]');
    await page.click('[data-person="alice"]');
    await check("paper-modern");
    await page.click("#tab-realm");
    await page.click('[data-sample-theme="codex"]');
    await check("codex-realm");

    assert.deepEqual(page.errors, []);
    await page.context().close();
  }
}

async function counters(browser) {
  for (const mode of ["normal", "dnt", "gpc", "automated"]) {
    const page = await open(browser);
    await page.addInitScript((mode) => {
      Object.defineProperties(navigator, {
        webdriver: { value: mode === "automated" },
        doNotTrack: { value: mode === "dnt" ? "1" : null },
        globalPrivacyControl: { value: mode === "gpc" },
      });
      window.events = [];
      window.fetch = async (url, init) => {
        window.events.push([url, init]);
        throw Error("offline");
      };
      document.addEventListener("click", (e) => {
        if (e.target.closest('a[href^="https:"]')) e.preventDefault();
      });
    }, mode);

    await page.goto(origin + "/");
    assert.deepEqual(
      await page.evaluate(() => window.events.map(([u]) => u)),
      mode === "normal" ? ["/_events/view"] : [],
    );

    // Repeated interactions still count 'explore' only once and work while offline.
    await page.click('[data-person="alice"]');
    await page.click("#set-perspective");
    await page.click("#tab-realm");
    await page.click('[data-sample-theme="paper"]');
    assert.equal(await page.innerText("#sample-family-name"), "The Realm of Aurelmarch");

    // Click uncounted links (should emit zero events).
    await page.locator('footer a[href="https://nheer.io/?v=1"]').click();
    await page.locator('footer a[href="https://nheer.com/"]').click();

    // Click all counted links multiple times to verify once-per-action behavior.
    for (const kind of ["demo", "docs", "github", "video"]) {
      for (const link of await page.locator(`a[data-count="${kind}"]`).all()) {
        await link.click();
      }
    }

    const calls = await page.evaluate(() => window.events);
    const expected = ["view", "explore", "demo", "docs", "github", "video"].map(
      (name) => "/_events/" + name,
    );
    assert.deepEqual(
      calls.map(([u]) => u),
      mode === "normal" ? expected : [],
    );
    for (const [, init] of calls) {
      assert.deepEqual(init, {
        method: "POST",
        headers: { "X-Site-Event": "1" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        keepalive: true,
      });
    }
    assert.deepEqual(page.errors, []);
    await page.context().close();
  }
}

(async () => {
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const executablePath = resolveExecutablePath();
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    if (socialOut) {
      const page = await open(browser, {
        viewport: { width: 1200, height: 630 },
        colorScheme: "dark",
      });
      await page.goto(origin + "/");
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(120);
      fs.mkdirSync(path.dirname(socialOut), { recursive: true });
      await page.screenshot({ path: socialOut });
      await page.context().close();
    }
    await exploreFlow(browser, "desktop", { viewport: { width: 1440, height: 900 } });
    await exploreFlow(browser, "dark", { viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
    await exploreFlow(browser, "mobile", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await keyboard(browser);
    await layout(browser);
    await accessibility(browser);
    if (!live) {
      await counters(browser);
      const page = await open(browser);
      const missing = await page.goto(origin + "/missing-check/");
      assert.equal(missing.status(), 404);
      assert.match(await page.innerText("h1"), /not in the archive/i);
      await page.context().close();
    } else {
      const page = await open(browser);
      assert.equal((await page.request.get(origin + "/missing-check/")).status(), 404);
      await page.context().close();
    }
    console.log("Explore, keyboard, layout and accessibility passed", live ? origin : "locally");
    console.log(live ? "Live 404 passed. No counts sent." : "Counter and 404 checks passed.");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
