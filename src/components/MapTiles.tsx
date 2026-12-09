// Raster map tile layer (OpenStreetMap by default, or a custom KINDRED_MAP_TILES server) and
// the shared per-browser preference hook. Renders underneath a map's SVG pins, arcs and labels,
// keeping the already-loaded zoom level as a smooth underlay while a new zoom level loads.
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '~/lib/i18n';
import {
  MAP_BG_PREF, OSM_COPYRIGHT_URL, tileUrl, visibleTiles,
  type MapBackground, type MapTileConfig, type TileItem, type TileViewport,
} from '~/lib/map-tiles';
import { publicInstanceQuery } from '~/lib/operator/operator.functions';
import { setPref, usePref } from '~/lib/prefs';
import './map-tiles.css';

const LOADED_CACHE_MAX = 400;

/**
 * The server's map-tile config and this browser's chosen background (`offline` by default; `osm`
 * only when the server allows map tiles and the reader opted in).
 */
export function useMapTiles() {
  const tiles = useQuery(publicInstanceQuery).data?.mapTiles ?? null;
  const pref = usePref(MAP_BG_PREF);
  const bg: MapBackground = tiles && pref === 'osm' ? 'osm' : 'offline';
  const setBg = useCallback((next: MapBackground) => {
    setPref(MAP_BG_PREF, next === 'osm' ? 'osm' : null);
  }, []);
  return { tiles, bg, osm: bg === 'osm', setBg };
}

function tileStyle(t: TileItem, width: number, height: number, unit: 'px' | 'pct') {
  if (unit === 'pct') {
    return {
      left: `${(t.left / width) * 100}%`,
      top: `${(t.top / height) * 100}%`,
      width: `${(t.width / width) * 100}%`,
      height: `${(t.height / height) * 100}%`,
    };
  }
  return { left: t.left, top: t.top, width: t.width, height: t.height };
}

/**
 * Positioned raster tiles for a Web Mercator viewport. Never renders on the server (so SSR HTML
 * carries no external URLs and hydration matches). Unloaded or failed tiles stay invisible rather
 * than showing broken-image boxes, and the last loaded zoom level stays underneath during zooms.
 */
export function MapTiles({ config, viewport, unit = 'px', className }: {
  config: MapTileConfig;
  viewport: TileViewport;
  /** `px` for fixed-pixel canvases (Atlas, PinMap); `pct` for aspect-locked viewBox maps (PersonPanel). */
  unit?: 'px' | 'pct';
  className?: string;
}) {
  const { width, height, worldSize, originX, originY } = viewport;
  const [mounted, setMounted] = useState(false);
  const loadedRef = useRef(new Set<string>());
  const [prevZ, setPrevZ] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => { setMounted(true); }, []);
  // Switching tile URL templates invalidates the loaded cache.
  useEffect(() => { loadedRef.current.clear(); setPrevZ(null); setTick((n) => n + 1); }, [config.url]);

  const markLoaded = useCallback((key: string) => {
    const s = loadedRef.current;
    if (s.has(key)) return;
    s.add(key);
    if (s.size > LOADED_CACHE_MAX) {
      const oldest = s.values().next().value;
      if (oldest !== undefined) s.delete(oldest);
    }
    setTick((n) => n + 1);
  }, []);

  const current = useMemo(
    () => (mounted ? visibleTiles({ width, height, worldSize, originX, originY, maxZoom: config.maxZoom }) : { z: 0, tiles: [] }),
    [mounted, width, height, worldSize, originX, originY, config.maxZoom],
  );

  const loaded = loadedRef.current;
  const allLoaded = current.tiles.length > 0 && current.tiles.every((t) => loaded.has(t.key));
  useEffect(() => {
    if (allLoaded && prevZ !== current.z) setPrevZ(current.z);
  }, [allLoaded, current.z, prevZ]);

  // While a new zoom level is still fetching, show only already-loaded tiles from the previous zoom
  // underneath (zero extra requests, no white flash).
  const underlay = useMemo(() => {
    void tick;
    if (!mounted || allLoaded || prevZ === null || prevZ === current.z) return [];
    return visibleTiles({ width, height, worldSize, originX, originY, maxZoom: config.maxZoom, zoom: prevZ })
      .tiles.filter((t) => loadedRef.current.has(t.key));
  }, [mounted, allLoaded, prevZ, current.z, width, height, worldSize, originX, originY, config.maxZoom, tick]);

  if (!mounted) return null;

  const renderTile = (t: TileItem, layer: 'under' | 'main') => {
    const ready = loaded.has(t.key);
    const src = tileUrl(config.url, t.z, t.x, t.y);
    return (
      <img
        key={`${layer}:${t.key}`}
        className="map-tile"
        src={src}
        alt=""
        draggable={false}
        decoding="async"
        data-ready={ready ? 'true' : undefined}
        style={tileStyle(t, width, height, unit)}
        ref={layer === 'main' && !ready ? (img) => { if (img?.complete && img.naturalWidth > 0) markLoaded(t.key); } : undefined}
        onLoad={layer === 'main' ? () => markLoaded(t.key) : undefined}
      />
    );
  };

  return (
    <div className={`map-tiles${className ? ` ${className}` : ''}`} aria-hidden="true">
      {underlay.map((t) => renderTile(t, 'under'))}
      {current.tiles.map((t) => renderTile(t, 'main'))}
    </div>
  );
}

/** Required copyright attribution for OpenStreetMap (or the configured tile server's hostname). */
export function MapAttribution({ config }: { config: MapTileConfig }) {
  const t = useT();
  if (config.osm) {
    return (
      <a className="map-attr-link" href={OSM_COPYRIGHT_URL} target="_blank" rel="noopener noreferrer">
        {t('places.osmAttribution')}
      </a>
    );
  }
  return <span>{t('places.customAttribution', { host: config.host })}</span>;
}
