import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { SalesAgentLocation, SalesVisitOrder } from '../types';

interface LiveSalesMapProps {
  salesTeam: SalesAgentLocation[];
  salesVisits: SalesVisitOrder[];
  focusPoint: { lat: number; lng: number; label: string };
  onSelectAgent?: (agent: SalesAgentLocation) => void;
}

const GODOWN_COORDS: [number, number] = [23.1182, 70.0391];

function escHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hasValidCoords(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return Number.isFinite(nLat) && Number.isFinite(nLng)
    && !(nLat === 0 && nLng === 0)
    && Math.abs(nLat) <= 90 && Math.abs(nLng) <= 180;
}

/** Minutes since the agent's last ping (null if unparseable). >15m = treat as offline/stale. */
export function agentStalenessMinutes(lastUpdatedAt?: string): number | null {
  if (!lastUpdatedAt) return null;
  let iso = String(lastUpdatedAt).trim().replace(' ', 'T');
  // Timestamps formatted via .toISOString().slice(0, 16/19) omit 'Z'; parse naive ISO strings as UTC
  // so IST (+05:30) and other non-UTC browsers do not misread fresh pings as 330m stale.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(iso)) {
    iso += iso.length === 16 ? ':00Z' : 'Z';
  }
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.round((Date.now() - t) / 60000));
}

function createBadgeIcon(label: string, colorHex: string, subText: string): L.DivIcon {
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(colorHex) ? colorHex : '#059669';
  return L.divIcon({
    className: 'mae-map-pin',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
      <div style="background:${safeColor};color:#fff;font-family:system-ui,sans-serif;font-size:10px;font-weight:800;padding:3px 7px;border-radius:999px;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.35);white-space:nowrap;">
        ${escHtml(label)}
      </div>
      <div style="font-size:9px;font-weight:700;background:rgba(15,23,42,0.85);color:#fef3c7;padding:1px 5px;border-radius:4px;margin-top:2px;white-space:nowrap;">
        ${escHtml(subText)}
      </div>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
}

export const LiveSalesMap: React.FC<LiveSalesMapProps> = ({
  salesTeam,
  salesVisits,
  focusPoint,
  onSelectAgent
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  // Latest callback in a ref: parents pass a fresh inline arrow each render,
  // which previously rebuilt every marker (killing open popups on each ping).
  const onSelectAgentRef = useRef(onSelectAgent);
  onSelectAgentRef.current = onSelectAgent;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [focusPoint.lat || GODOWN_COORDS[0], focusPoint.lng || GODOWN_COORDS[1]],
      zoom: 12,
      zoomControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    // Ensure tiles re-measure when tabs, flex containers, or viewports resize
    const invalidate = () => {
      try { map.invalidateSize({ animate: false }); } catch {}
    };
    const tId = window.setTimeout(invalidate, 150);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(invalidate);
      ro.observe(containerRef.current);
    }
    window.addEventListener('resize', invalidate);

    return () => {
      window.clearTimeout(tId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', invalidate);
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Re-render all markers cleanly whenever salesman pings or visits update
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // 1. Agency HQ Godown marker
    const hqMarker = L.marker(GODOWN_COORDS, {
      icon: createBadgeIcon('HQ GODOWN', '#061A48', 'Anjar Go Gas')
    }).bindPopup(
      `<div style="font-size:12px;">
        <strong>Maa Ashapura Enterprise (HQ Godown)</strong><br/>
        Shop 33, Karmdhara, Bhuj-Bhachau Highway, Anjar
      </div>`
    );
    hqMarker.addTo(group);

    // 2. Sales Team live markers (spiral-offset overlapping pins so every
    // salesman remains distinct and clickable even if parked at the same site)
    const coordCount = new Map<string, number>();
    salesTeam.forEach((agent) => {
      // Agents synced from cloud may carry missing/non-finite/zero coords —
      // Leaflet throws "Invalid LatLng" for those. Skip the marker.
      if (!hasValidCoords(agent.latitude, agent.longitude)) return;
      const baseLat = Number(agent.latitude);
      const baseLng = Number(agent.longitude);
      const bucket = `${baseLat.toFixed(4)},${baseLng.toFixed(4)}`;
      const dupIdx = coordCount.get(bucket) || 0;
      coordCount.set(bucket, dupIdx + 1);
      const angle = dupIdx * (Math.PI / 3);
      const radius = dupIdx === 0 ? 0 : 0.00018;
      const plotLat = baseLat + radius * Math.cos(angle);
      const plotLng = baseLng + radius * Math.sin(angle);
      const staleMins = agentStalenessMinutes(agent.lastUpdatedAt);
      const isStale = staleMins === null || staleMins > 15;
      const color = isStale
        ? '#94A3B8'
        : agent.status === 'Live Tracking'
          ? '#059669'
          : agent.status === 'On Field Visit'
            ? '#2563EB'
            : agent.status === 'Idle'
              ? '#D97706'
              : '#64748B';
      const badgeSub = staleMins === null
        ? 'No live GPS yet'
        : isStale
          ? `OFFLINE · seen ${staleMins}m ago`
          : agent.status;

      const marker = L.marker([plotLat, plotLng], {
        icon: createBadgeIcon((agent.name || 'Staff').split(' ')[0], color, badgeSub)
      });

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.4;">
          <strong>${escHtml(agent.name)}</strong> (${escHtml(agent.role)})<br/>
          📞 ${escHtml(agent.phone)} • 🚚 ${escHtml(agent.vehicleNo || 'Field Bike')}<br/>
          📍 ${escHtml(agent.areaName)}<br/>
          🕒 Updated: ${escHtml(agent.lastUpdatedAt)}${isStale ? ` <strong>(offline — last seen ${staleMins}m ago)</strong>` : ''}<br/>
          <a href="https://maps.google.com/?q=${Number(agent.latitude)},${Number(agent.longitude)}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8;font-weight:700;">Open Google Maps Pin ↗</a>
        </div>`
      );

      marker.on('click', () => {
        onSelectAgentRef.current?.(agent);
      });

      marker.addTo(group);
    });

    // 3. Field Visits / Hotel Order pins
    salesVisits.forEach((v) => {
      if (!hasValidCoords(v.latitude, v.longitude)) return;
      const pin = L.circleMarker([Number(v.latitude), Number(v.longitude)], {
        radius: 6,
        color: '#991B1B',
        fillColor: '#EA580C',
        fillOpacity: 0.9,
        weight: 2
      });
      pin.bindPopup(
        `<div style="font-size:12px;line-height:1.4;">
          <strong>🏨 ${escHtml(v.hotelName)}</strong><br/>
          📦 ${escHtml(v.orderDetails)}<br/>
          📞 ${escHtml(v.mobileNumber)}<br/>
          🏠 ${escHtml(v.address)}<br/>
          👤 By: ${escHtml(v.salesmanName)}
        </div>`
      );
      pin.addTo(group);
    });
  }, [salesTeam, salesVisits]);

  // Smoothly pan ONLY when the focused target changes (avoid stealing user pan/zoom or Fit All Pins on every ping)
  const lastFocusKeyRef = useRef<string>('');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusPoint || !hasValidCoords(focusPoint.lat, focusPoint.lng)) return;
    const focusName = (focusPoint.label || '').split('—')[0].split('(')[0].trim();
    const key = `${focusName}|${Number(focusPoint.lat).toFixed(4)},${Number(focusPoint.lng).toFixed(4)}`;
    if (lastFocusKeyRef.current === key) return;
    lastFocusKeyRef.current = key;
    map.flyTo([Number(focusPoint.lat), Number(focusPoint.lng)], Math.max(map.getZoom(), 13), { duration: 0.7 });
  }, [focusPoint.lat, focusPoint.lng, focusPoint.label]);

  const handleFitAllPins = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: L.LatLngExpression[] = [GODOWN_COORDS];
    salesTeam.forEach(a => { if (hasValidCoords(a.latitude, a.longitude)) pts.push([a.latitude, a.longitude]); });
    salesVisits.forEach(v => {
      if (hasValidCoords(v.latitude, v.longitude)) pts.push([Number(v.latitude), Number(v.longitude)]);
    });
    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36] });
    }
  };

  return (
    <div className="relative w-full h-full min-h-[350px]">
      <div ref={containerRef} className="w-full h-full min-h-[350px] z-10" />
      <button
        type="button"
        onClick={handleFitAllPins}
        className="absolute top-3 right-3 z-20 px-3 py-1.5 rounded-xl bg-white/95 hover:bg-white text-slate-900 border border-slate-300 text-[11px] font-extrabold shadow-md cursor-pointer"
        title="Zoom map to show all salesmen & hotel visits"
      >
        Fit All Pins ({salesTeam.length} Staff + {salesVisits.filter(v => hasValidCoords(v.latitude, v.longitude)).length} Hotels)
      </button>
    </div>
  );
};
