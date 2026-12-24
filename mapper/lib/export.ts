import { LAYERS, LEVELS, TRUST, type Layer } from "@/components/signal";
import type { MapWalk } from "./api";
import type { Estimate, Trust } from "./estimate";

export function save(data: Blob, name: string) {
  const u = URL.createObjectURL(data), a = document.createElement("a");
  a.href = u; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

export function estimateCsv(e: Estimate) {
  const rows = e.cells.map(c => [c.lat.toFixed(6), c.lng.toFixed(6), c.signal.toFixed(2), c.unsure.toFixed(2), c.chance.toFixed(3)].join(","));
  return new Blob([["lat,lng,signal_to_spare_db,uncertainty_db,chance_heard", ...rows].join("\n") + "\n"], { type: "text/csv" });
}

/** Every message on the combined map, with the walk it came from. */
export function messagesCsv(walks: MapWalk[]) {
  // People name walks, so quote the name and stop spreadsheets running it as a formula.
  const text = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
  const rows = walks.flatMap(w => w.points.map(p => [text(w.name), w.devEui, w.gatewayId, p.time, p.lat.toFixed(6), p.lng.toFixed(6), Math.round(p.accuracy), p.level, p.estimated, p.rssi ?? "", p.snr ?? "", p.spreadingFactor ?? "", p.marginDb ?? ""].join(",")));
  return new Blob([["walk,sensor,gateway,time,latitude,longitude,accuracy_m,signal,estimated,rssi_dbm,snr_db,spreading_factor,signal_to_spare_db", ...rows].join("\n") + "\n"], { type: "text/csv" });
}

/** The map as a picture that explains itself: title, key and how far to trust it. */
export async function drawPicture({ map, title, line, layer, trust }: { map: HTMLCanvasElement; title: string; line: string; layer: Layer; trust: Trust | null }): Promise<Blob> {
  const W = 1600, pad = 48, inner = W - pad * 2, mapH = Math.round(inner * map.height / map.width);
  const font = getComputedStyle(document.body).fontFamily, c = document.createElement("canvas"), g = c.getContext("2d")!;
  const key = layer !== "off" && trust ? LAYERS[layer] : null;
  const wrap = (text: string, size: number) => {
    g.font = `${size}px ${font}`;
    const out: string[] = [];
    for (const w of text.split(" ")) { const last = out.at(-1); if (last !== undefined && g.measureText(`${last} ${w}`).width <= inner) out[out.length - 1] = `${last} ${w}`; else out.push(w); }
    return out;
  };
  const notes = [...(key ? [...wrap(`${key.note} Everything between the dots is an estimate.`, 22), ...wrap(TRUST[trust!], 22)] : []), ...wrap("Background map: OpenFreeMap, OpenMapTiles, data from OpenStreetMap", 22)];
  const top = 150, foot = 74 + (key ? 60 : 0) + notes.length * 32;
  c.width = W; c.height = top + mapH + foot + 24;
  const text = (s: string, x: number, y: number, size: number, color: string, weight = 400) => { g.font = `${weight} ${size}px ${font}`; g.fillStyle = color; g.fillText(s, x, y); };
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
  text(title, pad, 76, 44, "#123a29", 600); text(line, pad, 118, 25, "#4d5a52");
  g.drawImage(map, pad, top, inner, mapH); g.strokeStyle = "#e2e6dd"; g.strokeRect(pad, top, inner, mapH);
  let x = pad, y = top + mapH + 46;
  for (const l of LEVELS) {
    g.beginPath(); g.arc(x + 10, y - 8, 8, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = l.color; g.fillStyle = l.id === "missed" ? "#ffffff" : l.color; g.fill(); g.stroke();
    text(l.label, x + 28, y, 24, "#152019", 600); x += 28 + g.measureText(l.label).width + 36;
  }
  if (key) {
    y += 50; text(key.name, pad, y, 24, "#152019", 600);
    let bx = pad + g.measureText(key.name).width + 24; text(key.ends[0], bx, y, 22, "#4d5a52"); bx += g.measureText(key.ends[0]).width + 14;
    const lo = key.stops[0][0], span = key.stops.at(-1)![0] - lo, bar = g.createLinearGradient(bx, 0, bx + 420, 0);
    for (const [v, col] of key.stops) bar.addColorStop((v - lo) / span, col);
    g.fillStyle = bar; g.fillRect(bx, y - 17, 420, 18); text(key.ends[1], bx + 434, y, 22, "#4d5a52");
  }
  y += 12;
  for (const n of notes) { y += 32; text(n, pad, y, 22, "#4d5a52"); }
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("The picture couldn't be made.")), "image/png"));
}
