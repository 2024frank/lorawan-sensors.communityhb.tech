"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { Shell } from "@/components/shell";
import { EstimateKey, LayerPicker, Legend, type Layer } from "@/components/signal";
import { ButtonLink, Select } from "@/components/ui/primitives";
import { api, type MapWalk, type Place } from "@/lib/api";
import { drawPicture, estimateCsv, messagesCsv, save } from "@/lib/export";
import { useEstimate } from "@/lib/use-estimate";
const SignalMap = dynamic(() => import("@/components/signal-map"), { ssr: false });

function Home() {
  const [data, setData] = useState<{ items: MapWalk[]; gateways: Place[] } | null>(null), [error, setError] = useState("");
  const [boards, setBoards] = useState<{ eui: string; name: string }[]>([]);
  const [gateway, setGateway] = useState(""), [device, setDevice] = useState(""), [days, setDays] = useState(""), [layer, setLayer] = useState<Layer>("signal");
  useEffect(() => { api.boards().then(setBoards).catch(() => {}); }, []);
  useEffect(() => {
    let on = true; setError("");
    api.map({ gateway, device, from: days ? new Date(Date.now() - Number(days) * 864e5).toISOString() : "" }).then(d => on && setData(d)).catch(e => on && setError(e.message));
    return () => { on = false; };
  }, [gateway, device, days]);
  const points = useMemo(() => data?.items.flatMap(w => w.points.map(p => ({ ...p, gw: w.gatewayId }))) ?? [], [data]);
  const shown = useMemo(() => (data?.gateways ?? []).filter(g => !gateway || g.eui === gateway), [data, gateway]);
  // Two gateways hear the same spot differently, so one estimate can't cover both.
  const mixed = useMemo(() => new Set(points.map(p => p.gw)).size > 1, [points]);
  const estimate = useEstimate(points, !mixed), walks = data?.items.filter(w => w.points.length).length ?? 0;
  const picture = useRef<(() => Promise<HTMLCanvasElement>) | null>(null), map = typeof estimate === "string" ? null : estimate;
  const [saving, setSaving] = useState(false), [problem, setProblem] = useState("");
  const png = async () => {
    if (!picture.current) return;
    setProblem("");
    const gw = new Set(points.map(p => p.gw)), names = data!.gateways.filter(g => gw.has(g.eui)).map(g => g.name).join(", ");
    const heard = points.filter(p => p.level !== "missed").length;
    const line = [names, boards.find(b => b.eui === device)?.name, days && `Last ${days === "1" ? "day" : `${days} days`}`, `${walks} ${walks === 1 ? "walk" : "walks"}, ${heard} of ${points.length} mapped messages heard`].filter(Boolean).join(". ");
    save(await drawPicture({ map: await picture.current(), title: "Signal strength", line: `${line}.`, layer: mixed ? "off" : layer, trust: map?.trust ?? null }), "signal-map.png");
  };
  const filtered = gateway || device || days;
  return <div className="relative flex h-full flex-col">
    <div className="grid grid-cols-3 gap-2 border-b border-line bg-paper p-2.5 sm:flex sm:px-6">
      <Select aria-label="Gateway" value={gateway} onChange={e => setGateway(e.target.value)} className="h-11 px-3 pr-8 text-[0.9375rem] sm:w-52"><option value="">Gateways</option>{data?.gateways.map(g => <option key={g.eui} value={g.eui}>{g.name}</option>)}</Select>
      <Select aria-label="Sensor" value={device} onChange={e => setDevice(e.target.value)} className="h-11 px-3 pr-8 text-[0.9375rem] sm:w-60"><option value="">Sensors</option>{boards.map(b => <option key={b.eui} value={b.eui}>{b.name}</option>)}</Select>
      <Select aria-label="Date" value={days} onChange={e => setDays(e.target.value)} className="h-11 px-3 pr-8 text-[0.9375rem] sm:w-40"><option value="">Any date</option><option value="1">Last day</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></Select>
    </div>
    <SignalMap label="Map of signal strength" points={points} gateways={shown} picture={picture} estimate={map} layer={layer} className="min-h-[45%] flex-1" />
    <div className="min-h-0 overflow-y-auto border-t border-line bg-paper px-4 py-3 sm:px-6">
      {error ? <p role="alert" className="text-danger">{error}</p> : !data ? <p className="text-muted">Loading walks…</p> : points.length ? <><div className="flex flex-wrap items-center justify-between gap-x-4"><Legend points={points} /><LayerPicker value={layer} set={setLayer} /></div>
        {mixed ? layer !== "off" && <p className="text-[0.875rem] text-muted">Choose one gateway above to see the estimate between the dots.</p> : <EstimateKey layer={layer} estimate={estimate} />}
        <div className="mt-1 flex flex-wrap items-center gap-x-4 text-[0.875rem]"><span className="text-muted">Export</span>
          <button className="link min-h-9 disabled:opacity-50" disabled={saving || estimate === "working"} onClick={() => { setSaving(true); png().catch(e => setProblem(e.message)).finally(() => setSaving(false)); }}>{saving ? "Saving map…" : "Map (PNG)"}</button>
          <button className="link min-h-9" onClick={() => save(messagesCsv(data.items), "signal-messages.csv")}>Messages (CSV)</button>
          {map && <button className="link min-h-9" onClick={() => save(estimateCsv(map), "signal-estimate.csv")}>Estimate (CSV)</button>}
        </div>
        {problem && <p role="alert" className="text-[0.875rem] text-danger">{problem}</p>}
        <p className="mt-1 text-[0.8125rem] text-muted">From {walks} {walks === 1 ? "walk" : "walks"}. Shows how well the gateway hears a sensor. It does not show whether replies reach the sensor.</p></>
        : <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-muted">{filtered ? "No walks match these filters." : "No walks yet. Record one to see the signal here."}</p>{!filtered && <ButtonLink href="/record" size="sm">Record a walk</ButtonLink>}</div>}
    </div>
  </div>;
}
export default function Page() { return <Shell full><Home /></Shell>; }
