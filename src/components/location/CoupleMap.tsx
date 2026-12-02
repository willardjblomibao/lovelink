import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useTheme } from "@/context/ThemeContext";
import { initials } from "@/lib/utils";
import type { PartnerLocation } from "@/types";

export interface MapPerson {
  key: "me" | "partner";
  name: string;
  avatar?: string | null;
  location: PartnerLocation | null;
  live: boolean;
}

// Free basemaps by CARTO on OpenStreetMap data, with a dark version.
const TILES = {
  light:
    "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
  dark: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
};
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

function escapeHtml(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}

function avatarIcon(p: MapPerson) {
  const face = p.avatar
    ? `<img src="${escapeHtml(p.avatar)}" alt="" />`
    : `<span>${escapeHtml(initials(p.name) || "?")}</span>`;
  return L.divIcon({
    className: "ll-pin-wrap",
    html: `<div class="ll-pin ${p.key === "partner" ? "ll-pin--partner" : ""}">
      ${p.live ? '<span class="ll-pin-pulse"></span>' : ""}
      <div class="ll-pin-face">${face}</div>
      <div class="ll-pin-tip"></div>
    </div>`,
    iconSize: [48, 58],
    iconAnchor: [24, 56],
  });
}

/**
 * One map with both of you on it: avatar pins, a soft circle showing how
 * precise each fix is, and a dashed line between you.
 */
export function CoupleMap({
  people,
  focus,
}: {
  people: MapPerson[];
  focus: "both" | "me" | "partner";
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const framed = useRef(false);
  const { theme } = useTheme();

  // Create the map once.
  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, {
      zoomControl: false,
      attributionControl: true,
      center: [14.6, 121.0],
      zoom: 5,
    });
    map.current.attributionControl.setPrefix(false);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // Light / dark tiles.
  useEffect(() => {
    if (!map.current) return;
    tiles.current?.remove();
    tiles.current = L.tileLayer(TILES[theme], {
      attribution: ATTRIBUTION,
      subdomains: "abcd",
      maxZoom: 19,
      detectRetina: true,
    }).addTo(map.current);
  }, [theme]);

  // Pins, accuracy circles, the line between you, and framing.
  const signature = people
    .map(
      (p) =>
        `${p.key}:${p.location?.latitude},${p.location?.longitude},${p.location?.accuracy_meters},${p.live},${p.avatar}`,
    )
    .join("|");
  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const points: L.LatLng[] = [];
    for (const p of people) {
      if (!p.location) continue;
      const ll = L.latLng(p.location.latitude, p.location.longitude);
      points.push(ll);
      const acc = p.location.accuracy_meters;
      if (acc && acc > 15 && acc < 3000) {
        L.circle(ll, {
          radius: acc,
          color: p.key === "partner" ? "#E8748F" : "#8B7CF6",
          weight: 1,
          opacity: 0.5,
          fillOpacity: 0.1,
          interactive: false,
        }).addTo(g);
      }
      L.marker(ll, {
        icon: avatarIcon(p),
        keyboard: false,
        title: p.name,
        zIndexOffset: p.key === "partner" ? 100 : 0,
      }).addTo(g);
    }
    if (points.length === 2) {
      L.polyline(points, {
        color: "#E8748F",
        weight: 2.5,
        opacity: 0.8,
        dashArray: "2 8",
        lineCap: "round",
        interactive: false,
      }).addTo(g);
    }

    const target =
      focus === "both"
        ? points
        : people
            .filter((p) => p.key === focus && p.location)
            .map((p) => L.latLng(p.location!.latitude, p.location!.longitude));
    // First framing jumps straight there; later changes glide.
    const animate = framed.current;
    if (target.length >= 2) {
      const b = L.latLngBounds(target);
      if (animate)
        m.flyToBounds(b, { paddingTopLeft: [48, 96], paddingBottomRight: [48, 72], maxZoom: 16, duration: 0.8 });
      else m.fitBounds(b, { paddingTopLeft: [48, 96], paddingBottomRight: [48, 72], maxZoom: 16 });
    } else if (target.length === 1) {
      if (animate) m.flyTo(target[0], 16, { duration: 0.8 });
      else m.setView(target[0], 16);
    }
    if (target.length) framed.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, focus]);

  return (
    <div
      ref={el}
      className="h-full w-full"
      aria-label="Map of where you both are"
      role="img"
    />
  );
}
