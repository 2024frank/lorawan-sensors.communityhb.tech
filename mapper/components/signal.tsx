import type { Level, Point } from "@/lib/api";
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
export function HeatToggle({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[0.9375rem] font-semibold text-pine"><input type="checkbox" checked={on} onChange={e => set(e.target.checked)} className="size-5 accent-[var(--leaf)]" />Heat map</label>;
}
