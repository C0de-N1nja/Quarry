'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { resolveCityCoords, geocodeCity } from '@/constants/presets';
import L from 'leaflet';

interface CityBoundaryData {
  lat: number;
  lng: number;
  radiusKm: number;
  sweepSouth?: number;
  sweepNorth?: number;
  sweepWest?: number;
  sweepEast?: number;
  geojson?: any | null;
}

function getScopedCircleRadiusMeters(limit: number, cityRadiusKm: number): number {
  const capKm = Math.max(2, Math.min(25, cityRadiusKm || 12));
  let targetKm = capKm;
  if (limit <= 25) targetKm = Math.min(capKm, 3);
  else if (limit <= 60) targetKm = Math.min(capKm, 5);
  else if (limit <= 150) targetKm = Math.min(capKm, 8);
  else if (limit <= 300) targetKm = Math.min(capKm, 12);
  return Math.round(targetKm * 1000);
}

function hasValidCoords(b?: any): boolean {
  if (!b) return false;
  const lat = Number(b.latitude ?? b.lat);
  const lng = Number(b.longitude ?? b.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
}

/**
 * Computes median-anchored inlier coordinates so a single distant outlier
 * (e.g. a US listing in a UK search) does not zoom the map out across oceans.
 */
function getClusterCoords(businesses: any[]): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (const b of businesses) {
    if (hasValidCoords(b)) {
      pts.push([Number(b.latitude ?? b.lat), Number(b.longitude ?? b.lng)]);
    }
  }
  if (pts.length <= 2) return pts;

  const lats = pts.map(p => p[0]).sort((a, b) => a - b);
  const lngs = pts.map(p => p[1]).sort((a, b) => a - b);
  const medLat = lats[Math.floor(lats.length / 2)];
  const medLng = lngs[Math.floor(lngs.length / 2)];

  // Keep points within ~1.5 deg (~150km) of the cluster median
  const inliers = pts.filter(([la, ln]) => Math.abs(la - medLat) <= 1.5 && Math.abs(ln - medLng) <= 1.5);
  return inliers.length > 0 ? inliers : pts;
}

export default function MapView() {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const boundaryLayerRef = useRef<L.Layer | null>(null);
  const lastLiveCountRef = useRef<number>(0);
  const [cityBoundary, setCityBoundary] = useState<CityBoundaryData | null>(null);

  const { searchResult, selectedId, selectBusiness, theme, regionInput, isScanning, wholeCityMode, scanLimit } = useQuarry();

  // Fetch exact real city GeoJSON boundary polygon & radius whenever location changes
  useEffect(() => {
    const loc = (regionInput || '').trim();
    if (loc.length < 2) {
      setCityBoundary(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/search/maps/boundary?location=${encodeURIComponent(loc)}`)
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (!cancelled) {
            setCityBoundary(d?.success && d?.boundary ? d.boundary : null);
          }
        })
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [regionInput]);

  // Initialize Map Once
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const initialCenter: [number, number] =
      searchResult?.center || resolveCityCoords(regionInput) || [40.7128, -74.006];

    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: 12,
      zoomControl: false,
      attributionControl: false
    });

    const tileUrl = theme === 'dark'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';

    tileLayerRef.current = L.tileLayer(tileUrl, {
      maxZoom: 16
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    markersLayerRef.current = markersLayer;
    mapInstanceRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(mapContainerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
    };
  }, []);

  // Switch Esri Light Gray <-> Dark Gray tiles cleanly when theme toggles (free, zero API key)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const tileUrl = theme === 'dark'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
    if (tileLayerRef.current) {
      tileLayerRef.current.setUrl(tileUrl);
    }
  }, [theme]);

  // Keep map centered on typed/selected Location before or during an empty scan
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (searchResult && searchResult.businesses.length > 0) return;

    lastLiveCountRef.current = 0;

    if (markersLayerRef.current) {
      markersLayerRef.current.clearLayers();
    }
    if (boundaryLayerRef.current) {
      boundaryLayerRef.current.remove();
      boundaryLayerRef.current = null;
    }

    // Draw the city boundary or scoped radius preview even before clicking Search
    if (cityBoundary) {
      const style = {
        color: '#10b981',
        fillColor: '#10b981',
        fillOpacity: 0.04,
        weight: 1.5,
        dashArray: '4, 6'
      };
      if ((wholeCityMode || scanLimit >= 500) && cityBoundary.geojson) {
        try {
          const poly = L.geoJSON(cityBoundary.geojson, { style }).addTo(map);
          boundaryLayerRef.current = poly;
          const b = poly.getBounds();
          if (b.isValid()) {
            map.fitBounds(b, { padding: [24, 24], maxZoom: 13, animate: true });
            return;
          }
        } catch {}
      }
      const rMeters = wholeCityMode
        ? Math.round((cityBoundary.radiusKm || 12) * 1000)
        : getScopedCircleRadiusMeters(scanLimit, cityBoundary.radiusKm);
      const circle = L.circle([cityBoundary.lat, cityBoundary.lng], { radius: rMeters, ...style }).addTo(map);
      boundaryLayerRef.current = circle;
      map.fitBounds(circle.getBounds(), { padding: [24, 24], maxZoom: 13, animate: true });
      return;
    }

    const instant = resolveCityCoords(regionInput);
    if (instant) {
      map.setView(instant, 12, { animate: true });
      return;
    }

    const clean = regionInput.trim();
    if (clean.length < 3) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      geocodeCity(clean).then(coords => {
        if (!cancelled && coords && mapInstanceRef.current) {
          mapInstanceRef.current.setView(coords, 12, { animate: true });
        }
      });
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [regionInput, searchResult, cityBoundary, wholeCityMode, scanLimit]);

  // Sync Markers, Live Scan Auto-Framing, and Radius Circle
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer || !searchResult) return;

    markersLayer.clearLayers();

    const businesses = searchResult.businesses || [];
    const selectedBiz = !isScanning ? businesses.find(b => b.id === selectedId) : null;
    const hasMixedRun = businesses.some(b => b.isNewInRun === true) && businesses.some(b => b.isNewInRun === false);
    const firstNewBiz = businesses.find(b => b.isNewInRun === true) || null;
    const latestBiz = isScanning && businesses.length > 0
      ? (firstNewBiz || businesses[businesses.length - 1])
      : null;
    const clusterCoords = getClusterCoords(businesses);

    let center: [number, number] =
      searchResult.center || resolveCityCoords(regionInput) || [40.7128, -74.006];

    if (selectedBiz && hasValidCoords(selectedBiz)) {
      center = [Number(selectedBiz.latitude ?? selectedBiz.lat), Number(selectedBiz.longitude ?? selectedBiz.lng)];
      map.setView(center, 14, { animate: true });
    } else if (clusterCoords.length >= 2) {
      const bounds = L.latLngBounds(clusterCoords);
      const bCenter = bounds.getCenter();
      center = [bCenter.lat, bCenter.lng];
      // Fit live bounds as new pins arrive during a scan or on initial result load
      if (isScanning || lastLiveCountRef.current !== businesses.length) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13, animate: true });
      }
    } else if (clusterCoords.length === 1) {
      center = clusterCoords[0];
      map.setView(center, 13, { animate: true });
    } else {
      map.setView(center, 12, { animate: true });
    }

    lastLiveCountRef.current = businesses.length;

    // Draw real city boundary polygon (Whole City mode) or lead-limit-scoped circle (never hardcoded 15km)
    if (boundaryLayerRef.current) {
      boundaryLayerRef.current.remove();
      boundaryLayerRef.current = null;
    }
    const boundaryStyle = {
      color: '#10b981',
      fillColor: '#10b981',
      fillOpacity: 0.04,
      weight: 1.5,
      dashArray: '4, 6'
    };
    if ((wholeCityMode || scanLimit >= 500) && cityBoundary?.geojson) {
      try {
        boundaryLayerRef.current = L.geoJSON(cityBoundary.geojson, { style: boundaryStyle }).addTo(map);
      } catch {}
    }
    if (!boundaryLayerRef.current) {
      const circleCenter: [number, number] = cityBoundary
        ? [cityBoundary.lat, cityBoundary.lng]
        : center;
      const radiusMeters = wholeCityMode
        ? Math.round((cityBoundary?.radiusKm || searchResult.radiusKm || 12) * 1000)
        : getScopedCircleRadiusMeters(scanLimit, cityBoundary?.radiusKm || searchResult.radiusKm || 12);
      boundaryLayerRef.current = L.circle(circleCenter, {
        radius: radiusMeters,
        ...boundaryStyle
      }).addTo(map);
    }

    // Render Circle Markers: Selected/Newest (#10b981), No Website (#ef4444), Top Rated (#f59e0b), Others (#64748b)
    businesses.forEach((b, idx) => {
      const lat = hasValidCoords(b) ? Number(b.latitude ?? b.lat) : center[0] + (Math.sin(idx) * 0.03);
      const lng = hasValidCoords(b) ? Number(b.longitude ?? b.lng) : center[1] + (Math.cos(idx) * 0.03);

      const isSelected = !isScanning && b.id === selectedId;
      const isNewest = Boolean(latestBiz && b.id === latestBiz.id);
      const isBaselineDuringMixed = isScanning && hasMixedRun && b.isNewInRun === false;
      const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
      const isTopRanked = (b.rating || 0) >= 4.7 && (b.reviews_count || 0) > 30;

      let color = '#64748b';
      let radius = 6;
      let fillOpacity = 0.85;

      if (isSelected || isNewest) {
        color = '#10b981';
        radius = 10;
        fillOpacity = 1;
      } else if (isBaselineDuringMixed) {
        color = hasNoWeb ? '#ef4444' : '#64748b';
        radius = 5;
        fillOpacity = 0.38;
      } else if (hasNoWeb) {
        color = '#ef4444';
        radius = 8;
        fillOpacity = 0.95;
      } else if (isTopRanked) {
        color = '#f59e0b';
        radius = 7.5;
        fillOpacity = 0.9;
      }

      if (isNewest) {
        // Soft live beacon halo around the latest discovered business
        const halo = L.circleMarker([lat, lng], {
          radius: 18,
          color: '#10b981',
          weight: 1.5,
          fillColor: '#10b981',
          fillOpacity: 0.18,
          interactive: false
        });
        markersLayer.addLayer(halo);
      }

      const marker = L.circleMarker([lat, lng], {
        radius,
        color: (isSelected || isNewest) ? '#ffffff' : color,
        weight: (isSelected || isNewest) ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity
      });

      marker.bindTooltip(`<strong>${b.business_name}</strong><br/>${b.rating}★ (${b.reviews_count} reviews)${hasNoWeb ? ' · No website' : ''}`, {
        className: 'quarry-map-tooltip',
        direction: 'top',
        offset: [0, -6]
      });

      marker.on('click', () => {
        selectBusiness(b.id);
      });

      markersLayer.addLayer(marker);
    });
  }, [searchResult, selectedId, selectBusiness, isScanning, regionInput, cityBoundary, wholeCityMode, scanLimit]);

  const liveBusinesses = searchResult?.businesses || [];
  const newPinCount = liveBusinesses.filter(b => b.isNewInRun === true).length;
  const savedPinCount = liveBusinesses.filter(b => b.isNewInRun === false).length;
  const latestItem = isScanning && liveBusinesses.length > 0
    ? (liveBusinesses.find(b => b.isNewInRun === true) || liveBusinesses[liveBusinesses.length - 1])
    : null;
  const latestName = latestItem?.business_name || null;

  return (
    <div className="relative isolate z-0 w-full h-[290px] rounded-2xl overflow-hidden border border-[#171717] shadow-xl bg-[#0c0c0c]">
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Top-left live pin counter pill while scanning */}
      {isScanning && liveBusinesses.length > 0 && (
        <div className="absolute top-3 left-3 z-[400] bg-[#050505]/85 border border-emerald-500/40 backdrop-blur-md px-3 py-1.5 rounded-full flex items-center gap-2 text-[11px] font-mono shadow-xl max-w-[85%]">
          <span className="w-2 h-2 rounded-full bg-[#10b981] animate-pulse shrink-0" />
          <span className="text-emerald-400 font-semibold shrink-0">
            {savedPinCount > 0
              ? `${savedPinCount} saved + ${newPinCount} new`
              : `${liveBusinesses.length} live pins`}
          </span>
          {latestName && (
            <span className="text-[#cfcfcf] truncate">· {latestName}</span>
          )}
        </div>
      )}

      {/* Bottom-left floating legend pill */}
      <div className="absolute bottom-3 left-3 z-[400] bg-[#050505]/85 border border-[#1c1c1c] backdrop-blur-md px-3 py-1.5 rounded-full flex items-center gap-3 text-[11px] font-mono shadow-2xl">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#10b981] inline-block shadow-sm shadow-emerald-500/50" />
          <span className="text-[#cfcfcf]">{isScanning ? 'Latest' : 'Selected'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#ef4444] inline-block" />
          <span className="text-[#cfcfcf]">No site</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#f59e0b] inline-block" />
          <span className="text-[#8a8a8a]">Top rated</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-[#64748b] inline-block" />
          <span className="text-[#7e7e7e]">Others</span>
        </div>
      </div>
    </div>
  );
}
