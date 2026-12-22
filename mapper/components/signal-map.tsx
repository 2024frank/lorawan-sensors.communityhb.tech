"use client";
import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map as GLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Fix, Place, Point } from "@/lib/api";
import { clock, day, metresBetween } from "@/lib/utils";
import { heat } from "@/lib/heat";
import { LEVELS, level } from "./signal";

type Props = { points: Point[]; gateways: Place[]; track?: [number, number][] | null; me?: Fix | null; className?: string; follow?: boolean; showHeat?: boolean; label: string };
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });

export default function SignalMap({ points, gateways, track, me, className, follow, showHeat, label }: Props) {
  const box = useRef<HTMLDivElement>(null), map = useRef<GLMap | null>(null), fitted = useRef("");
  const latest = useRef({ points, gateways }); latest.current = { points, gateways };
  const [ready, setReady] = useState(false), [failed, setFailed] = useState(false);

  useEffect(() => {
    let m: GLMap, drawn = false;
    try { m = new maplibregl.Map({ container: box.current!, style: "https://tiles.openfreemap.org/styles/positron", center: [-82.2219, 41.2907], zoom: 14, attributionControl: { compact: true } }); }
    catch { setFailed(true); return; }
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    // If the background map can't load (no connection), use a plain one so the
    // dots, which are the point of this page, still show.
    const plain = setTimeout(() => { if (!drawn) m.setStyle({ version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#eef1ea" } }] }); }, 8000);
    // Ready once the style is in; waiting for every tile would hide the dots.
    m.on("style.load", () => {
      if (drawn) return;
      drawn = true; clearTimeout(plain);
      m.addSource("track", { type: "geojson", data: fc([]) });
      m.addSource("dots", { type: "geojson", data: fc([]) });
      m.addSource("me", { type: "geojson", data: fc([]) });
      m.addSource("heat", { type: "geojson", data: fc([]) });
      m.addLayer({ id: "heat", type: "fill", source: "heat", paint: { "fill-antialias": false, "fill-opacity": 0.5,
        "fill-color": ["interpolate", ["linear"], ["get", "v"], -3, "#5c6660", 1, "#d97706", 5, "#e3b341", 10, "#7ba428", 16, "#17784a"] } });
      m.addLayer({ id: "track", type: "line", source: "track", paint: { "line-color": "#123a29", "line-opacity": 0.35, "line-width": 2, "line-dasharray": [2, 2] } });
      const color: any = ["match", ["get", "level"], ...LEVELS.flatMap(l => [l.id, l.color]), "#000"];
      const r: any = ["interpolate", ["linear"], ["zoom"], 12, 4, 17, 9];
      // "Not heard" is a hollow ring, so it differs by shape as well as colour.
      m.addLayer({ id: "dots", type: "circle", source: "dots", paint: {
        "circle-radius": r, "circle-color": ["case", ["==", ["get", "level"], "missed"], "#ffffff", color],
        "circle-stroke-width": ["case", ["==", ["get", "level"], "missed"], 3, 1.5],
        "circle-stroke-color": ["case", ["==", ["get", "level"], "missed"], color, "#ffffff"] } });
      m.addLayer({ id: "me", type: "circle", source: "me", paint: { "circle-radius": 8, "circle-color": "#2563eb", "circle-stroke-width": 3, "circle-stroke-color": "#ffffff" } });
      m.on("mouseenter", "dots", () => { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", "dots", () => { m.getCanvas().style.cursor = ""; });
      m.on("click", "dots", e => {
        const f = e.features?.[0], p = latest.current.points.find(x => x.id === f?.properties.id && x.time === f?.properties.time);
        if (!p) return;
        const gw = latest.current.gateways.find(g => g.location && (!f!.properties.gw || g.eui === f!.properties.gw));
        const rows: [string, string][] = p.level === "missed"
          ? [["Position", "Estimated"]]
          : [["RSSI", `${p.rssi ?? "?"} dBm`], ["SNR", `${p.snr ?? "?"} dB`], ["To spare", p.marginDb == null ? "?" : `${p.marginDb} dB`], ["Speed", p.spreadingFactor ? `SF${p.spreadingFactor}` : "?"]];
        rows.push(["Time", `${day(p.time)}, ${clock(p.time)}`], ["GPS accuracy", `${Math.round(p.accuracy)} m`]);
        if (gw?.location) rows.push(["From gateway", `${Math.round(metresBetween(p, gw.location))} m`]);
        // Built as text nodes, never as HTML from data.
        const el = document.createElement("div"), h = document.createElement("p");
        h.textContent = level(p.level).label; h.style.cssText = "font-weight:700;font-size:1rem;margin:0 1.5rem .375rem 0"; el.append(h);
        for (const [k, v] of rows) { const d = document.createElement("div"); d.style.cssText = "display:flex;justify-content:space-between;gap:1.25rem;font-size:.875rem"; const a = document.createElement("span"), b = document.createElement("strong"); a.textContent = k; b.textContent = v; d.append(a, b); el.append(d); }
        new maplibregl.Popup({ maxWidth: "280px" }).setLngLat([p.lng, p.lat]).setDOMContent(el).addTo(m);
      });
      setReady(true);
    });
    return () => { clearTimeout(plain); m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource("dots") as GeoJSONSource).setData(fc(points.map(p => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lng, p.lat] }, properties: { id: p.id, time: p.time, level: p.level, gw: (p as Point & { gw?: string }).gw ?? "" } }))));
    (m.getSource("track") as GeoJSONSource).setData(fc(track && track.length > 1 ? [{ type: "Feature", geometry: { type: "LineString", coordinates: track }, properties: {} }] : []));
    (m.getSource("heat") as GeoJSONSource).setData(showHeat ? heat(points) : fc([]));
    if (follow) return;
    const places = [...points.map(p => [p.lng, p.lat] as [number, number]), ...gateways.filter(g => g.location).map(g => [g.location!.lng, g.location!.lat] as [number, number])];
    const key = `${places.length}:${places[0]}:${places.at(-1)}`;
    if (!places.length || key === fitted.current) return;
    fitted.current = key;
    m.fitBounds(places.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(places[0], places[0])), { padding: 56, maxZoom: 17, duration: 0 });
  }, [ready, points, track, gateways, follow, showHeat]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource("me") as GeoJSONSource).setData(fc(me ? [{ type: "Feature", geometry: { type: "Point", coordinates: [me.lng, me.lat] }, properties: {} }] : []));
    if (follow && me) m.easeTo({ center: [me.lng, me.lat], zoom: Math.max(m.getZoom(), 16), duration: 600 });
  }, [ready, me, follow]);

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const pins = gateways.filter(g => g.location).map(g => {
      const el = document.createElement("div");
      el.style.cssText = "background:#123a29;color:#fff;border:2px solid #fff;border-radius:999px;padding:2px 10px;font:600 12px var(--font-sans);box-shadow:0 2px 8px rgb(0 0 0/.25);white-space:nowrap";
      el.textContent = g.name;
      return new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([g.location!.lng, g.location!.lat]).addTo(m);
    });
    return () => pins.forEach(p => p.remove());
  }, [ready, gateways]);

  return <div className={className} role="region" aria-label={label}>{failed ? <p className="p-6 text-muted">This browser can't draw the map. The walk list still works.</p> : <div ref={box} className="size-full" />}</div>;
}
