// Build the static site in website/dist from website/ and Kindred's public assets.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.dirname(siteDir);
const outDir = path.join(siteDir, "dist");

const pkg = JSON.parse(readFileSync(path.join(repoDir, "package.json"), "utf8"));
const version = pkg.version;

if (existsSync(outDir)) {
  rmSync(outDir, { recursive: true, force: true });
}
cpSync(path.join(siteDir, "public"), outDir, { recursive: true });

const html = readFileSync(path.join(siteDir, "index.html"), "utf8").replaceAll(
  "{{version}}",
  version,
);
writeFileSync(path.join(outDir, "index.html"), html);

// Copy Kindred's app mark.
for (const name of ["favicon.svg", "icon-192.png", "apple-touch-icon.png"]) {
  copyFileSync(path.join(repoDir, "public", name), path.join(outDir, name));
}

// Copy the app's SIL OFL typefaces unmodified from Fontsource.
const fontsDir = path.join(outDir, "fonts");
mkdirSync(fontsDir, { recursive: true });
const fonts = [
  ["@fontsource-variable/cinzel/files/cinzel-latin-wght-normal.woff2", "cinzel-latin.woff2"],
  ["@fontsource-variable/cinzel/files/cinzel-latin-ext-wght-normal.woff2", "cinzel-latin-ext.woff2"],
  ["@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-normal.woff2", "eb-garamond-latin.woff2"],
  ["@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-italic.woff2", "eb-garamond-latin-italic.woff2"],
  ["@fontsource-variable/eb-garamond/files/eb-garamond-latin-ext-wght-normal.woff2", "eb-garamond-latin-ext.woff2"],
  ["@fontsource-variable/eb-garamond/files/eb-garamond-latin-ext-wght-italic.woff2", "eb-garamond-latin-ext-italic.woff2"],
  ["@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", "inter-latin.woff2"],
  ["@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2", "inter-latin-ext.woff2"],
  ["@fontsource-variable/cinzel/LICENSE", "LICENSE-CINZEL.txt"],
  ["@fontsource-variable/eb-garamond/LICENSE", "LICENSE-EB-GARAMOND.txt"],
  ["@fontsource-variable/inter/LICENSE", "LICENSE-INTER.txt"],
];
for (const [src, dest] of fonts) {
  const fullSrc = path.join(repoDir, "node_modules", src);
  if (!existsSync(fullSrc)) {
    throw Error(`Missing font asset ${src}. Run 'npm install' in the repository root first.`);
  }
  copyFileSync(fullSrc, path.join(fontsDir, dest));
}

// Copy public screenshots of the two invented families from docs/images/.
const imagesDir = path.join(outDir, "images");
mkdirSync(imagesDir, { recursive: true });
const images = [
  "video.webp",
  "tree.webp",
  "today.webp",
  "campaign.webp",
  "person.webp",
  "atlas.webp",
  "editor.webp",
  "book.webp",
];
for (const name of images) {
  copyFileSync(path.join(repoDir, "docs", "images", name), path.join(imagesDir, name));
}

console.log(`Built website for Kindred ${version} in ${outDir}`);
