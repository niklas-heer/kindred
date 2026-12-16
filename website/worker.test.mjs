import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import worker from "./worker.mjs";

const siteDir = path.dirname(fileURLToPath(import.meta.url));

test("only fixed, empty, same-origin POSTs can reach the private KindredMetrics counters", async () => {
  const origin = "https://kindred.nheer.io";
  const calls = [];
  const env = {
    COUNTERS: {
      record: async (action) => {
        calls.push(action);
        return true;
      },
    },
    EVENT_LIMIT: { limit: async () => ({ success: true }) },
  };

  async function send(action, headers = {}, options = {}, requestOrigin = origin) {
    const request = new Request(requestOrigin + "/_events/" + action, {
      method: "POST",
      headers: {
        Origin: origin,
        "Sec-Fetch-Site": "same-origin",
        "X-Site-Event": "1",
        ...headers,
      },
      ...options,
    });
    return (await worker.fetch(request, env)).status;
  }

  for (const headers of [
    { DNT: "1" },
    { "Sec-GPC": "1" },
    { Origin: "https://example.org" },
    { "Sec-Fetch-Site": "same-site" },
    { "Sec-Fetch-Site": "cross-site" },
    { "User-Agent": "HeadlessChrome/130.0" },
    { "User-Agent": "ExampleCrawler/1.0" },
    { "X-Site-Event": "0" },
  ]) {
    assert.equal(await send("view", headers), 204);
  }

  assert.equal(await send("view", {}, {}, "https://kindred-site.workers.dev"), 204);
  assert.equal(await send("explore", {}, { body: "private text" }), 204);
  assert.equal(await send("demo", { "Content-Length": "12" }, { body: "https://x.io" }), 204);
  assert.equal(await send("view?note=test"), 404);
  assert.equal(await send("other"), 404);
  assert.equal(await send("add-note"), 404);
  assert.equal(await send("view/extra"), 404);

  const getResp = await worker.fetch(new Request(origin + "/_events/view", { method: "GET" }), env);
  assert.equal(getResp.status, 405);
  assert.equal(getResp.headers.get("Allow"), "POST");
  assert.deepEqual(calls, []);

  const actions = ["view", "explore", "demo", "docs", "github", "video"];
  for (const action of actions) {
    assert.equal(await send(action), 204);
  }

  env.EVENT_LIMIT.limit = async () => ({ success: false });
  assert.equal(await send("view"), 204);
  assert.deepEqual(calls, actions);

  env.EVENT_LIMIT.limit = async () => {
    throw Error("unavailable");
  };
  assert.equal(await send("view"), 503);
});

test("wrangler.jsonc and config.mjs enforce kindred-site settings and private COUNTER_SERVICE", () => {
  const base = JSON.parse(readFileSync(path.join(siteDir, "wrangler.jsonc"), "utf8"));
  assert.equal(base.name, "kindred-site");
  assert.equal(base.workers_dev, false);
  assert.equal(base.preview_urls, false);
  assert.deepEqual(base.routes, [{ pattern: "kindred.nheer.io", custom_domain: true }]);
  assert.deepEqual(base.ratelimits, [
    { name: "EVENT_LIMIT", namespace_id: "16122043", simple: { limit: 120, period: 60 } },
  ]);
  assert.deepEqual(base.assets, {
    directory: "./dist",
    run_worker_first: ["/_events/*"],
    not_found_handling: "404-page",
  });
  assert.equal(base.services, undefined);

  const prodFile = path.join(siteDir, ".wrangler", "production.json");
  const hadProd = existsSync(prodFile);
  const prevProd = hadProd ? readFileSync(prodFile, "utf8") : null;

  try {
    assert.throws(() => {
      execFileSync(process.execPath, [path.join(siteDir, "config.mjs")], {
        env: { ...process.env, COUNTER_SERVICE: "" },
        stdio: "pipe",
      });
    });
    assert.throws(() => {
      execFileSync(process.execPath, [path.join(siteDir, "config.mjs")], {
        env: { ...process.env, COUNTER_SERVICE: "Invalid_Name!" },
        stdio: "pipe",
      });
    });

    execFileSync(process.execPath, [path.join(siteDir, "config.mjs")], {
      env: { ...process.env, COUNTER_SERVICE: "sample-counter-worker" },
      stdio: "pipe",
    });
    const generated = JSON.parse(readFileSync(prodFile, "utf8"));
    assert.equal(generated.main, "../worker.mjs");
    assert.equal(generated.assets.directory, "../dist");
    assert.deepEqual(generated.services, [
      { binding: "COUNTERS", service: "sample-counter-worker", entrypoint: "KindredMetrics" },
    ]);
  } finally {
    if (hadProd && prevProd !== null) {
      // Restore prior production file if one existed locally.
      writeFileSync(prodFile, prevProd, { mode: 0o600 });
    } else if (existsSync(prodFile)) {
      rmSync(prodFile);
    }
  }
});
