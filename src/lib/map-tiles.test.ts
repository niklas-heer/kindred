import assert from 'node:assert/strict';
import test from 'node:test';
import { geoMercator } from 'd3-geo';
import {
  DEFAULT_OSM_TILE_URL, DEFAULT_TILE_MAX_ZOOM, maxTileScale, parseMapTilesConfig, tileUrl, tileZoom, visibleTiles,
} from './map-tiles.ts';

test('parseMapTilesConfig defaults to OpenStreetMap, honours off, and validates custom templates', () => {
  for (const v of [undefined, '', '  ', 'on', 'ON', 'osm', 'true', '1', 'yes']) {
    const c = parseMapTilesConfig(v);
    assert.deepEqual(c, { url: DEFAULT_OSM_TILE_URL, osm: true, host: 'tile.openstreetmap.org', maxZoom: DEFAULT_TILE_MAX_ZOOM }, String(v));
  }
  for (const v of ['off', 'OFF', 'false', '0', 'no']) {
    assert.equal(parseMapTilesConfig(v), null, v);
  }
  const custom = parseMapTilesConfig('https://tiles.example.org/osm/{z}/{x}/{y}.png');
  assert.deepEqual(custom, { url: 'https://tiles.example.org/osm/{z}/{x}/{y}.png', osm: false, host: 'tiles.example.org', maxZoom: DEFAULT_TILE_MAX_ZOOM });

  const osmSub = parseMapTilesConfig('https://a.tile.openstreetmap.org/{z}/{x}/{y}.png');
  assert.equal(osmSub?.osm, true);

  // Reject unsafe or malformed templates.
  for (const bad of [
    'http://tile.openstreetmap.org/{z}/{x}/{y}.png',
    'javascript:alert(1)//{z}/{x}/{y}',
    'https://user:pass@tiles.example.org/{z}/{x}/{y}.png',
    'https://tiles.example.org/{z}/{x}.png',
    'https://tiles.example.org/{z}/{x}/{y}.png foo',
    'not a url {z}/{x}/{y}',
  ]) {
    assert.equal(parseMapTilesConfig(bad), null, bad);
  }
});

test('tileUrl replaces {z}, {x}, {y} placeholders', () => {
  assert.equal(tileUrl(DEFAULT_OSM_TILE_URL, 12, 2200, 1392), 'https://tile.openstreetmap.org/12/2200/1392.png');
});

test('tileZoom and maxTileScale match Web Mercator 256px tile scale', () => {
  assert.equal(tileZoom(256), 0);
  assert.equal(tileZoom(512), 1);
  assert.equal(tileZoom(1024), 2);
  assert.equal(tileZoom(256 * 2 ** 25, 19), 19);
  assert.equal(tileZoom(0), 0);
  assert.equal(tileZoom(1000 * maxTileScale(1000, 19), 19), 19);
});

test('visibleTiles aligns exactly with d3 geoMercator coordinates and snaps seams', () => {
  // Prague: 50.0755° N, 14.4378° E.
  const FRAME = 1000;
  const proj = geoMercator().scale(FRAME / (2 * Math.PI)).translate([FRAME / 2, FRAME / 2]);
  const [px, py] = proj([14.4378, 50.0755])!;
  // Zoom 10 -> worldSize = 256 * 1024 = 262,144 px; centre Prague in an 800x600 viewport.
  const k = (256 * 1024) / FRAME;
  const originX = 400 - px * k;
  const originY = 300 - py * k;
  const { z, tiles } = visibleTiles({ width: 800, height: 600, worldSize: FRAME * k, originX, originY });
  assert.equal(z, 10);
  assert.ok(tiles.length > 0 && tiles.length <= 20, `expected compact tile grid, got ${tiles.length}`);

  // Standard OSM slippy-tile coordinates for Prague at z=10:
  const expectedX = Math.floor(((14.4378 + 180) / 360) * 1024);
  const latRad = (50.0755 * Math.PI) / 180;
  const expectedY = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * 1024);
  const hit = tiles.find((t) => t.x === expectedX && t.y === expectedY);
  assert.ok(hit, `expected tile ${expectedX}/${expectedY} to be visible`);
  // Prague is at viewport centre (400, 300), which must fall inside that exact tile.
  assert.ok(400 >= hit.left && 400 <= hit.left + hit.width, `x=400 inside [${hit.left}, ${hit.left + hit.width}]`);
  assert.ok(300 >= hit.top && 300 <= hit.top + hit.height, `y=300 inside [${hit.top}, ${hit.top + hit.height}]`);

  // Neighbouring tiles meet with zero gap.
  const right = tiles.find((t) => t.x === expectedX + 1 && t.y === expectedY);
  assert.ok(right);
  assert.equal(hit.left + hit.width, right.left);
});

test('visibleTiles clamps to valid [0, 2^z) range and handles empty viewport', () => {
  assert.deepEqual(visibleTiles({ width: 0, height: 400, worldSize: 512, originX: 0, originY: 0 }).tiles, []);
  const { z, tiles } = visibleTiles({ width: 1200, height: 800, worldSize: 256, originX: 472, originY: 272 });
  assert.equal(z, 0);
  assert.equal(tiles.length, 1);
  assert.equal(tiles[0]!.key, '0/0/0');
});
