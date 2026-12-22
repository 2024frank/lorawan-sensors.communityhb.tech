import type { Level, Point } from "@/lib/api";
import { MIN_POINTS, REACH_M, type Trust } from "@/lib/estimate";
import type { EstimateState } from "@/lib/use-estimate";
import { cn } from "@/lib/utils";
export const LEVELS: { id: Level; label: string; color: string; hint: string }[] = [
  { id: "strong", label: "Strong", color: "#17784a", hint: "More than 10 dB to spare" },
  { id: "good", label: "Good", color: "#7ba428", hint: "5 to 10 dB to spare" },
  { id: "weak", label: "Weak", color: "#d97706", hint: "Less than 5 dB to spare, so some messages will be lost" },
  { id: "missed", label: "Not heard", color: "#5c6660", hint: "Sent, but the gateway did not hear it. Position and time are estimated" },
];
export const level = (id: Level) => LEVELS.find(l => l.id === id)!;
export function Dot({ id, className }: { id: Level; className?: string }) {
  const c = level(id).color;
  return <span aria-hidden="true" className={cn("inline-block size-3.5 shrink-0 rounded-full border-[3px]", className)} style={{ borderColor: c, background: id === "missed" ? "transparent" : c }} />;
}
export function Legend({ points, className }: { points: Point[]; className?: string }) {
  return <ul className={cn("flex flex-wrap gap-x-4 gap-y-1.5 text-[0.875rem]", className)}>
    {LEVELS.map(l => <li key={l.id} title={l.hint} className="flex items-center gap-1.5"><Dot id={l.id} /><span className="font-semibold">{l.label}</span><span data-numbers className="text-muted">{points.filter(p => p.level === l.id).length}</span></li>)}
  </ul>;
}
export type Layer = "signal" | "chance" | "unsure" | "off";
type Stop = [number, string];
/** Colours for each estimate. Zero on "signal" is the edge of what the gateway can read, so it is the neutral middle. */
export const LAYERS: Record<Exclude<Layer, "off">, { name: string; stops: Stop[]; ends: [string, string]; note: string }> = {
  signal: { name: "Signal", stops: [[-6, "#a32021"], [-3, "#ec6a66"], [0, "#efefef"], [3, "#9dc8f7"], [6, "#257de0"], [12, "#0e3d7e"]], ends: ["-6 dB", "12 dB or more"], note: "Estimated signal to spare. In red areas the gateway usually can't read the message." },
  chance: { name: "Chance heard", stops: [[0, "#eef5fd"], [25, "#b6d5f8"], [50, "#519ced"], [75, "#1b64be"], [100, "#0e3d7e"]], ends: ["0%", "100%"], note: "Estimated share of messages the gateway hears." },
  unsure: { name: "How unsure", stops: [[1, "#fdeee5"], [2, "#f9b48f"], [3, "#f47230"], [5, "#a8420f"]], ends: ["1 dB", "5 dB"], note: "How far off the signal estimate could easily be. Darker is less certain." },
};
export const TRUST: Record<Trust, string> = {
  low: "This is a rough first look, no better than a flat average yet. Walk the same loop again to improve it.",
  some: "This beats a flat average, but only somewhat. More walks will sharpen it.",
  good: "This predicts messages it was not shown clearly better than a flat average.",
};
export function LayerPicker({ value, set }: { value: Layer; set: (v: Layer) => void }) {
  return <fieldset className="flex flex-wrap gap-1 py-1.5 sm:gap-1.5"><legend className="sr-only">What the map shows</legend>
    {(["signal", "chance", "unsure", "off"] as Layer[]).map(l => <label key={l} className="inline-flex min-h-10 cursor-pointer items-center rounded-full border border-line px-2.5 text-[0.8125rem] sm:px-3.5 sm:text-[0.9375rem] font-semibold text-pine hover:bg-field has-checked:border-transparent has-checked:bg-lime has-checked:text-on-lime has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-leaf">
      <input type="radio" name="layer" className="sr-only" checked={value === l} onChange={() => set(l)} />{l === "off" ? "Dots only" : LAYERS[l].name}</label>)}
  </fieldset>;
}
export function EstimateKey({ layer, estimate }: { layer: Layer; estimate: EstimateState }) {
  if (layer === "off") return null;
  if (estimate === "working") return <p role="status" className="text-[0.875rem] text-muted">Working out the estimate…</p>;
  if (estimate === "failed") return <p role="alert" className="text-[0.875rem] text-danger">The estimate couldn't be worked out here. The dots are still right.</p>;
  if (!estimate) return <p className="text-[0.875rem] text-muted">There are too few messages here to estimate the signal between the dots. It needs at least {MIN_POINTS}, with one heard.</p>;
  const { stops, ends, note } = LAYERS[layer], lo = stops[0][0], span = stops.at(-1)![0] - lo;
  return <div className="text-[0.8125rem] text-muted">
    <div className="flex max-w-md items-center gap-2.5" data-numbers><span className="whitespace-nowrap">{ends[0]}</span><span aria-hidden="true" className="h-2.5 flex-1 rounded-full border border-line" style={{ background: `linear-gradient(to right, ${stops.map(([v, c]) => `${c} ${(v - lo) / span * 100}%`).join(", ")})` }} /><span className="whitespace-nowrap">{ends[1]}</span></div>
    <p className="mt-1">{note} It reaches {REACH_M} m from the dots.</p>
    <p className="mt-1 text-ink">{TRUST[estimate.trust]}</p>
  </div>;
}
