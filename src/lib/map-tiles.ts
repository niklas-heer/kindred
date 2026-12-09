// OpenStreetMap / slippy-map tile configuration and Web Mercator tile geometry.
// Pure module (no React, no DOM, no server imports) so both server config, GDPR reporting,
// the browser's maps and unit tests share the exact same rules.
//
// KINDRED_MAP_TILES:
//   empty / on / osm       use OpenStreetMap's standard tiles (https://tile.openstreetmap.org/{z}/{x}/{y}.png)
//   off / false / 0 / no   disable external map tiles across the server (offline vector map only)
//   https://.../{z}/{x}/{y}...  use a custom HTTPS raster tile template (e.g. a self-hosted tile server)
//
// Readers always start on the offline vector map and opt in per browser; nothing contacts a tile
// server until they switch to OpenStreetMap.

export const DEFAULT_OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
export const DEFAULT_TILE_MAX_ZOOM = 19;
export const TILE_PX = 256;
/** localStorage key (via ~/lib/prefs) storing the reader's map background choice. */
export const MAP_BG_PREF = 'map-bg';

export type MapBackground = 'offline' | 'osm';

export interface MapTileConfig {
  /** URL template with {z}, {x}, {y} placeholders. */
  url: string;
  /** True when pointing at OpenStreetMap's own tile servers (tile.openstreetmap.org). */
  osm: boolean;
  /** Hostname of the tile server, for attribution and GDPR subprocessors. */
  host: string;
  /** Highest zoom level served by this tile server. */
  maxZoom: number;
}

const OFF = new Set(['0', 'false', 'no', 'off']);
const ON = new Set(['', '1', 'true', 'yes', 'on', 'osm']);
const MAX_URL_LEN = 500;

const isOsmHost = (host: string) => host === 'tile.openstreetmap.org' || host.endsWith('.tile.openstreetmap.org');

/**
 * Parses `KINDRED_MAP_TILES` into a safe browser-facing config, or `null` when disabled or invalid.
 * Rejects non-HTTPS templates, embedded credentials, whitespace or missing `{z}`/`{x}`/`{y}`.
 */
export function parseMapTilesConfig(raw?: string): MapTileConfig | null {
  const v = raw?.trim() ?? '';
  const lower = v.toLowerCase();
  if (OFF.has(lower)) return null;
  if (ON.has(lower)) return { url: DEFAULT_OSM_TILE_URL, osm: true, host: 'tile.openstreetmap.org', maxZoom: DEFAULT_TILE_MAX_ZOOM };
  if (v.length > MAX_URL_LEN || /[\s"'<>]/.test(v)) return null;
  if (!v.includes('{z}') || !v.includes('{x}') || !v.includes('{y}')) return null;
  try {
    const sample = new URL(v.replaceAll('{z}', '0').replaceAll('{x}', '0').replaceAll('{y}', '0'));
    if (sample.protocol !== 'https:' || sample.username || sample.password || !sample.hostname) return null;
    const host = sample.hostname.toLowerCase();
    return { url: v, osm: isOsmHost(host), host, maxZoom: DEFAULT_TILE_MAX_ZOOM };
  } catch {
    return null;
  }
}

/** Fills a tile URL template for tile `(z, x, y)`. */
export function tileUrl(template: string, z: number, x: number, y: number): string {
  return template.replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y));
}

/**
 * Picks the integer slippy-map zoom level whose 256 px tiles best match `worldSize` screen pixels
 * for the whole Web Mercator globe. Clamped to `[0, maxZoom]`.
 */
export function tileZoom(worldSize: number, maxZoom = DEFAULT_TILE_MAX_ZOOM): number {
  if (!Number.isFinite(worldSize) || worldSize <= 0) return 0;
  return Math.max(0, Math.min(maxZoom, Math.round(Math.log2(worldSize / TILE_PX))));
}

/** Maximum camera `k` for a `frame`-unit Web Mercator globe to reach `maxZoom` at native tile scale. */
export function maxTileScale(frame: number, maxZoom = DEFAULT_TILE_MAX_ZOOM): number {
  return (TILE_PX * Math.pow(2, maxZoom)) / frame;
}

export interface TileItem {
  key: string;
  z: number;
  x: number;
  y: number;
  /** Integer-snapped viewport coordinates (eliminates hairline seams between adjacent tiles). */
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TileViewport {
  width: number;
  height: number;
  /** Full Web Mercator globe width (= height) in viewport pixels (`FRAME * cam.k` or `2 * Math.PI * proj.scale()`). */
  worldSize: number;
  /** Viewport X coordinate of longitude -180° (`cam.x` or `tx - worldSize / 2`). */
  originX: number;
  /** Viewport Y coordinate of latitude +85.05112878° (`cam.y` or `ty - worldSize / 2`). */
  originY: number;
  maxZoom?: number;
  /** Override zoom level (used to render a previous-zoom underlay while new tiles load). */
  zoom?: number;
}

/**
 * Computes every Web Mercator tile intersecting the viewport, snapped to integer pixel edges so
 * neighbouring tiles never leave sub-pixel seams. Coordinates stay inside the single `[0, 2^z)`
 * world that d3-geo projects pins onto.
 */
export function visibleTiles(v: TileViewport): { z: number; tiles: TileItem[] } {
  const maxZoom = v.maxZoom ?? DEFAULT_TILE_MAX_ZOOM;
  const z = v.zoom !== undefined ? Math.max(0, Math.min(maxZoom, Math.floor(v.zoom))) : tileZoom(v.worldSize, maxZoom);
  if (v.width <= 0 || v.height <= 0 || !Number.isFinite(v.worldSize) || v.worldSize <= 0) return { z, tiles: [] };
  const n = Math.pow(2, z);
  const tilePx = v.worldSize / n;
  const x0 = Math.max(0, Math.floor(-v.originX / tilePx));
  const x1 = Math.min(n - 1, Math.floor((v.width - v.originX) / tilePx));
  const y0 = Math.max(0, Math.floor(-v.originY / tilePx));
  const y1 = Math.min(n - 1, Math.floor((v.height - v.originY) / tilePx));
  const tiles: TileItem[] = [];
  for (let y = y0; y <= y1; y++) {
    const top = Math.round(v.originY + y * tilePx);
    const height = Math.max(1, Math.round(v.originY + (y + 1) * tilePx) - top);
    for (let x = x0; x <= x1; x++) {
      const left = Math.round(v.originX + x * tilePx);
      const width = Math.max(1, Math.round(v.originX + (x + 1) * tilePx) - left);
      tiles.push({ key: `${z}/${x}/${y}`, z, x, y, left, top, width, height });
    }
  }
  return { z, tiles };
}
