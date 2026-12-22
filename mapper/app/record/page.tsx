"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert, Square } from "lucide-react";
import { Shell, useMe } from "@/components/shell";
import { Dot, Legend, level } from "@/components/signal";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { api, ApiError, type SurveyDetail } from "@/lib/api";
import { toEui } from "@/lib/eui";
import { flush } from "@/lib/queue";
import { useRecorder } from "@/lib/use-recorder";
import { ago } from "@/lib/utils";
const SignalMap = dynamic(() => import("@/components/signal-map"), { ssr: false });
const KEY = "signal_mapper_walk";
const CONSOLE = process.env.NEXT_PUBLIC_CONSOLE_URL || "https://lorawan-sensors.communityhb.tech";
type Active = { id: string; offset: number };

function Setup({ onStart }: { onStart: (a: Active) => void }) {
  const [boards, setBoards] = useState<{ eui: string; name: string }[] | null>(null), [gateways, setGateways] = useState<{ eui: string; name: string }[]>([]);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [board, setBoard] = useState(""), [typed, setTyped] = useState("");
  const eui = toEui(typed), known = boards?.find(b => b.eui.toLowerCase() === eui);
  useEffect(() => { Promise.all([api.boards(), api.gateways()]).then(([b, g]) => { setBoards(b); setGateways(g); }).catch(e => setError(e.message)); }, []);
  async function start(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError("");
    const f = new FormData(e.currentTarget), devEui = board === "id" ? known?.eui : board;
    if (!devEui) return setError("Enter the ID of a sensor that is already in your LoRaWAN account.");
    if (!("geolocation" in navigator)) return setError("This browser can't share your location. Try Safari or Chrome on a phone.");
    setBusy("Finding your location…");
    // Ask before the walk exists, so saying no leaves nothing behind.
    const got = await new Promise<GeolocationPositionError | null>(ok => navigator.geolocation.getCurrentPosition(() => ok(null), ok, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 }));
    if (got) { setBusy(""); return setError(got.code === got.PERMISSION_DENIED ? "Location is blocked. Allow it for this site in your browser settings, then press Start again." : "Your phone can't find its location yet. Go near a window or outside, then try again."); }
    setBusy("Starting…");
    try {
      const sent = Date.now();
      const r = await api.start({ name: String(f.get("name")), devEui, gatewayId: String(f.get("gateway")), intervalSeconds: Number(f.get("interval")) });
      onStart({ id: r.survey.id, offset: Math.round(r.serverTime - (sent + Date.now()) / 2) });
    } catch (x) { setError((x as Error).message); setBusy(""); }
  }
  return <form onSubmit={start} className="mx-auto max-w-lg space-y-5 p-5 pb-10">
    <div><h1 className="text-[1.75rem]">Record a walk</h1><p className="mt-1.5 text-muted">Carry the sensor and this phone. Every message the sensor sends becomes a dot on the map.</p></div>
    <div><Label htmlFor="name">Name of the walk</Label><Input id="name" name="name" required maxLength={80} placeholder="e.g. North Quad" /></div>
    <div><Label htmlFor="board">Sensor you are carrying</Label><Select id="board" name="board" required disabled={!boards} value={board} onChange={e => setBoard(e.target.value)}><option value="">{boards ? "Choose a sensor" : "Loading…"}</option>{boards?.map(b => <option key={b.eui} value={b.eui}>{b.name}</option>)}<option value="id">Find it by its ID…</option></Select>
      {board === "id" && <div className="mt-3"><Label htmlFor="eui">Sensor ID or MAC address</Label><Input id="eui" value={typed} onChange={e => setTyped(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="font-mono" placeholder="7C:0C:5F:8E:AC:38" aria-describedby="eui-help" />
        <p id="eui-help" role="status" className="mt-1.5 text-[0.875rem] text-muted">{!typed ? "Printed on the sensor, or shown in the LoRaWAN console." : known ? <strong className="text-success">Found: {known.name}</strong> : !eui ? "An ID has 16 characters, a MAC address has 12." : <>This sensor isn't in your account, so the gateway can't recognise it yet. <a className="link" href={`${CONSOLE}/sensors/new`} target="_blank" rel="noreferrer">Add it in the LoRaWAN console</a>, then come back and reload.</>}</p></div>}</div>
    <div><Label htmlFor="gateway">Gateway</Label><Select key={gateways.length} id="gateway" name="gateway" required defaultValue={gateways.length === 1 ? gateways[0].eui : ""}><option value="">Choose a gateway</option>{gateways.map(g => <option key={g.eui} value={g.eui}>{g.name}</option>)}</Select></div>
    <div><Label htmlFor="interval">How often the sensor sends</Label><Select id="interval" name="interval" defaultValue="30" aria-describedby="interval-help"><option value="30">Every 30 seconds (survey sketch)</option><option value="60">Every minute</option><option value="300">Every 5 minutes</option><option value="600">Every 10 minutes</option></Select><p id="interval-help" className="mt-1.5 text-[0.875rem] text-muted">This must match the sensor. It is how we know when a message was missed.</p></div>
    <div className="rounded-[1rem] bg-field p-4 text-[0.9375rem]"><p className="font-semibold text-pine">Before you start</p><ul className="mt-1.5 list-disc space-y-1 pl-5 text-muted"><li>Clip the antenna on, and power the board from a battery.</li><li>Keep this page open and the screen on. Your phone stops sharing its location if you lock it or switch apps.</li><li>Your location is saved only between Start and Stop.</li></ul></div>
    {error && <p role="alert" className="rounded-[0.75rem] bg-danger-soft p-3.5 text-danger">{error}</p>}
    <Button className="w-full" disabled={Boolean(busy) || !boards}>{busy || "Start"}</Button>
  </form>;
}

function Live({ active, onEnd }: { active: Active; onEnd: () => void }) {
  const router = useRouter();
  const rec = useRecorder(active.id, active.offset);
  const [data, setData] = useState<SurveyDetail | null>(null), [now, setNow] = useState(Date.now()), [error, setError] = useState(""), [stopping, setStopping] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    let on = true;
    const get = () => api.walk(active.id).then(d => { if (on) { setData(d); setError(""); if (d.survey.stoppedAt) onEnd(); } }).catch(e => { if (!on) return; if (e instanceof ApiError && e.status === 404) onEnd(); else setError(e.message); });
    get(); const t = setInterval(get, 5000); return () => { on = false; clearInterval(t); };
  }, [active.id, onEnd]);
  async function stop() {
    if (!confirm("Stop this walk?")) return;
    setStopping(true);
    try { await flush().catch(() => {}); await api.stop(active.id); await flush().catch(() => {}); onEnd(); router.push(`/walks/${active.id}`); }
    catch (e) { setError(`${(e as Error).message} The walk is still running.`); setStopping(false); }
  }
  const server = now + active.offset, last = data?.lastHeard, since = last ? server - Date.parse(last.time) : null;
  const gap = (data?.survey.intervalSeconds ?? 30) * 1000;
  const quiet = since != null && since > gap * 2 + 10_000;
  const running = data ? server - Date.parse(data.survey.startedAt) : 0;
  const stale = rec.fix ? server - rec.fix.t : null;
  const warn = rec.problem === "denied" ? "Location is blocked, so new dots can't be placed. Allow it in your browser settings."
    : rec.problem || (stale != null && stale > 15_000) ? "Your phone has stopped sharing its location. Keep this page open, or step outside."
    : rec.fix && rec.fix.accuracy > 50 ? `Your location is only accurate to ${Math.round(rec.fix.accuracy)} m. Dots need 50 m or better, so step outside.`
    : data && !data.heard && running > gap * 3 ? "The gateway has not heard this board at all. Check that it is on, has joined, and has its antenna. We can't tell a dead battery from no signal."
    : !rec.online ? "No connection. Your positions are saved on this phone and will be sent when it comes back." : "";
  return <div className="flex h-full flex-col">
    <SignalMap label="Map of this walk" follow points={data?.points ?? []} gateways={data?.gateway ? [data.gateway] : []} me={rec.fix} className="min-h-0 flex-1" />
    <section aria-label="Live signal" className="border-t border-line bg-paper px-5 pt-4 pb-4">
      {warn && <p role="status" className="mb-3 flex gap-2 rounded-[0.75rem] bg-warning-soft p-3 text-[0.9375rem] text-warning"><TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />{warn}</p>}
      <div className="flex items-end justify-between gap-4">
        <div aria-live="polite">
          <p className="flex items-center gap-2 text-[2rem] leading-none font-semibold text-pine">{last && <Dot id={quiet ? "missed" : last.level} className="size-5" />}{!last ? "Waiting…" : quiet ? "Not heard" : level(last.level).label}</p>
          <p data-numbers className="mt-2 text-muted">{last ? `${last.rssi ?? "?"} dBm, SNR ${last.snr ?? "?"} dB` : "Listening for the first message"}</p>
        </div>
        <Button variant="danger" onClick={stop} disabled={stopping}><Square size={16} fill="currentColor" aria-hidden="true" />{stopping ? "Stopping…" : "Stop"}</Button>
      </div>
      <dl data-numbers className="mt-4 grid grid-cols-3 gap-2 text-[0.875rem] [&_dd]:text-[1.0625rem] [&_dd]:font-semibold [&_dt]:text-muted">
        <div><dt>Last heard</dt><dd>{since == null ? "Not yet" : `${ago(since)} ago`}</dd></div>
        <div><dt>GPS accuracy</dt><dd>{rec.fix ? `${Math.round(rec.fix.accuracy)} m` : "Finding…"}</dd></div>
        <div><dt>Heard / missed</dt><dd>{data ? `${data.heard} / ${data.missed}` : "0 / 0"}</dd></div>
      </dl>
      <p className="mt-2 text-[0.8125rem] text-muted">{!rec.awake && "Your screen may lock by itself, so tap it now and then. "}{rec.pending > 3 && `${rec.pending} positions waiting to send. `}{data && data.noLocation > 0 && `${data.noLocation} messages had no location. `}{error}</p>
    </section>
  </div>;
}

function Record() {
  const me = useMe();
  const [active, setActive] = useState<Active | null | undefined>(undefined);
  // A reload, or coming back to the page, carries on with the same walk.
  useEffect(() => { try { setActive(JSON.parse(localStorage.getItem(KEY) ?? "null")); } catch { setActive(null); } }, []);
  const [end] = useState(() => () => { localStorage.removeItem(KEY); setActive(null); });
  if (me?.role === "viewer") return <p className="mx-auto max-w-lg p-6 text-muted">Your account can look at the map but can't record walks. Ask an administrator to make you a manager.</p>;
  if (active === undefined) return null;
  return active ? <Live active={active} onEnd={end} /> : <div className="h-full overflow-y-auto"><Setup onStart={a => { localStorage.setItem(KEY, JSON.stringify(a)); setActive(a); }} /></div>;
}
export default function Page() { return <Shell full><Record /></Shell>; }
