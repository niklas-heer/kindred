import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const service = process.env.COUNTER_SERVICE;
if (!service || !/^[a-z0-9-]+$/.test(service)) {
  throw Error("Set COUNTER_SERVICE to the private counter Worker name");
}

const config = JSON.parse(
  readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"),
);
config.services = [
  { binding: "COUNTERS", service, entrypoint: "KindredMetrics" },
];
const directory = new URL("./.wrangler/", import.meta.url);
mkdirSync(directory, { recursive: true });
config.main = path.posix.join("..", config.main);
config.assets.directory = path.posix.join("..", config.assets.directory);
writeFileSync(new URL("production.json", directory), JSON.stringify(config), {
  mode: 0o600,
});
