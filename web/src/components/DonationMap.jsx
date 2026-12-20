import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * OpenStreetMap donation map (Leaflet).
 *
 * - aggregate mode: one bubble per metro area, sized by pledged item count
 * - detail mode: one pin per public donation offer
 * - picked mode: a highlighted pickup pin; clicking the map calls onPick
 *
 * Tiles are loaded directly from the OpenStreetMap tile servers and require
 * no API key. Attribution is rendered by Leaflet's attribution control.
 */

export const MAP_BOUNDS = {
  minLat: 6.5,
  maxLat: 36.5,
  minLng: 68,
  maxLng: 98,
};

const INDIA_CENTER = [22.8, 79];
const INDIA_ZOOM = 4;

export const AREA_CENTROIDS = {
  'Delhi NCR': { lat: 28.6139, lng: 77.209 },
  Gurugram: { lat: 28.4595, lng: 77.0266 },
  Noida: { lat: 28.5355, lng: 77.391 },
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Kolkata: { lat: 22.5726, lng: 88.3639 },
  Ahmedabad: { lat: 23.0225, lng: 72.5714 },
  Jaipur: { lat: 26.9124, lng: 75.7873 },
  Lucknow: { lat: 26.8467, lng: 80.9462 },
  Chandigarh: { lat: 30.7333, lng: 76.7794 },
  Indore: { lat: 22.7196, lng: 75.8577 },
  Kochi: { lat: 9.9312, lng: 76.2673 },
  Guwahati: { lat: 26.1445, lng: 91.7362 },
};

export function nearestArea(lat, lng) {
  let best = 'Delhi NCR';
  let bestDistance = Infinity;
  for (const [area, centroid] of Object.entries(AREA_CENTROIDS)) {
    const dx = centroid.lng - lng;
    const dy = centroid.lat - lat;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = area;
    }
  }
  return best;
}

const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const STATUS_COLORS = {
  PENDING: '#c2410c',
  COLLECTED: '#0f5f59',
  RECEIVED: '#1b7a4b',
};

function statusColor(status) {
  return STATUS_COLORS[String(status || '').toUpperCase()] || STATUS_COLORS.PENDING;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function validPoint(point) {
  return point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng));
}

function aggregateRadius(units) {
  return Math.min(28, 8 + Math.sqrt(Math.max(1, Number(units) || 1)) * 2);
}

function popupHtml(point) {
  const title = escapeHtml(point.label || 'Donation');
  const sublabel = escapeHtml(point.sublabel || '');
  return `<div class="map-popup"><strong>${title}</strong>${sublabel ? `<span>${sublabel}</span>` : ''}</div>`;
}

function pickupIcon() {
  return L.divIcon({
    className: 'pickup-pin-wrap',
    html: '<span class="pickup-pin" aria-hidden="true"></span>',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

export default function DonationMap({
  points = [],
  mode = 'aggregate',
  picked = null,
  onPick = null,
  height = 320,
  caption,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const overlayRef = useRef(null);
  const initialFitRef = useRef(false);
  const lastPickedRef = useRef(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  const pickedLat = picked && Number.isFinite(Number(picked.lat)) ? Number(picked.lat) : null;
  const pickedLng = picked && Number.isFinite(Number(picked.lng)) ? Number(picked.lng) : null;

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const map = L.map(containerRef.current, {
      center: INDIA_CENTER,
      zoom: INDIA_ZOOM,
      minZoom: 3,
      maxZoom: 17,
      scrollWheelZoom: false,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer(OSM_TILES, {
      maxZoom: 19,
      attribution: OSM_ATTRIBUTION,
    }).addTo(map);

    map.on('click', (event) => {
      const handler = onPickRef.current;
      if (!handler) return;
      const lat = Number(event.latlng.lat.toFixed(6));
      const lng = Number(event.latlng.lng.toFixed(6));
      handler({ lat, lng, area: nearestArea(lat, lng) });
    });

    map.on('focus', () => map.scrollWheelZoom.enable());
    map.on('blur', () => map.scrollWheelZoom.disable());

    mapRef.current = map;
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      initialFitRef.current = false;
    };
  }, []);

  // Toggle crosshair cursor when the map can place a pickup pin.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.classList.toggle('map-leaflet--pickable', Boolean(onPick));
  }, [onPick]);

  // Render data overlays.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (overlayRef.current) {
      overlayRef.current.remove();
      overlayRef.current = null;
    }

    const layer = L.layerGroup().addTo(map);
    overlayRef.current = layer;
    const bounds = L.latLngBounds([]);

    for (const point of points || []) {
      if (!validPoint(point)) continue;
      const position = [Number(point.lat), Number(point.lng)];
      const color = statusColor(point.status);
      const units = point.quantity ?? point.itemCount ?? 1;
      const isAggregate = mode === 'aggregate';

      const marker = L.circleMarker(position, {
        radius: isAggregate ? aggregateRadius(units) : 7,
        color: isAggregate ? color : '#ffffff',
        weight: isAggregate ? 2 : 2.5,
        opacity: isAggregate ? 0.95 : 1,
        fillColor: color,
        fillOpacity: isAggregate ? 0.26 : 0.95,
        className: 'donation-marker',
      });

      marker.bindPopup(popupHtml(point), {
        closeButton: true,
        offset: [0, -2],
        className: 'map-popup-shell',
      });
      if (point.label) {
        marker.bindTooltip(escapeHtml(point.label), {
          direction: 'top',
          offset: [0, -6],
          className: 'map-tooltip',
        });
      }
      marker.addTo(layer);
      bounds.extend(position);
    }

    const hasPicked = pickedLat !== null && pickedLng !== null;
    if (hasPicked) {
      const pin = L.marker([pickedLat, pickedLng], {
        icon: pickupIcon(),
        interactive: false,
        keyboard: false,
        zIndexOffset: 1000,
      });
      pin.addTo(layer);
      bounds.extend([pickedLat, pickedLng]);
    }

    // Fit the view once when real data first arrives.
    if (!initialFitRef.current && bounds.isValid()) {
      initialFitRef.current = true;
      const onlyOnePoint = !points || points.filter(validPoint).length <= 1;
      if (onlyOnePoint && hasPicked) {
        map.setView([pickedLat, pickedLng], 11);
      } else {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 6 });
      }
    }

    // Pan to a newly chosen pickup point if it is outside the current view.
    const pickedChanged =
      hasPicked &&
      (lastPickedRef.current?.lat !== pickedLat || lastPickedRef.current?.lng !== pickedLng);
    if (hasPicked) lastPickedRef.current = { lat: pickedLat, lng: pickedLng };
    if (pickedChanged && !map.getBounds().pad(-0.08).contains([pickedLat, pickedLng])) {
      map.panTo([pickedLat, pickedLng], { animate: true });
    }
  }, [points, mode, pickedLat, pickedLng]);

  return (
    <div className="map">
      <div className="map-canvas" style={{ height }}>
        <div
          ref={containerRef}
          className="map-leaflet"
          role="application"
          aria-label={
            onPick
              ? 'OpenStreetMap map of India. Click to place the pickup pin.'
              : mode === 'detail'
                ? 'OpenStreetMap map of India showing donation pickup locations.'
                : 'OpenStreetMap map of India showing donation pledges by metro area.'
          }
        />
      </div>
      <div className="map-legend">
        {mode === 'detail' ? (
          <>
            <span>
              <i className="map-key map-key--accent" /> Pending
            </span>
            <span>
              <i className="map-key map-key--sky" /> Collected
            </span>
            <span>
              <i className="map-key map-key--ok" /> Received
            </span>
          </>
        ) : (
          <span>
            <i className="map-key map-key--accent" /> Pledged items by metro area
          </span>
        )}
        <span className="map-legend-note">
          {caption || 'OpenStreetMap · live pledges'} · © OpenStreetMap
        </span>
      </div>
    </div>
  );
}
