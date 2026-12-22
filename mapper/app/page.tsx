"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { Shell } from "@/components/shell";
import { HeatToggle, Legend } from "@/components/signal";
import { ButtonLink, Select } from "@/components/ui/primitives";
import { api, type MapWalk, type Place } from "@/lib/api";
const SignalMap = dynamic(() => import("@/components/signal-map"), { ssr: false });

function Home() {
  const [data, setData] = useState<{ items: MapWalk[]; gateways: Place[] } | null>(null), [error, setError] = useState("");
  const [boards, setBoards] = useState<{ eui: string; name: string }[]>([]);
  const [gateway, setGateway] = useState(""), [device, setDevice] = useState(""), [days, setDays] = useState(""), [showHeat, setHeat] = useState(true);
  useEffect(() => { api.boards().then(setBoards).catch(() => {}); }, []);
  useEffect(() => {
    let on = true; setError("");
    api.map({ gateway, device, from: days ? new Date(Date.now() - Number(days) * 864e5).toISOString() : "" }).then(d => on && setData(d)).catch(e => on && setError(e.message));
    return () => { on = false; };
  }, [gateway, device, days]);
  const points = useMemo(() => data?.items.flatMap(w => w.points.map(p => ({ ...p, gw: w.gatewayId }))) ?? [], [data]);
  const shown = useMemo(() => (data?.gateways ?? []).filter(g => !gateway || g.eui === gateway), [data, gateway]);
  const filtered = gateway || device || days;
  return <div className="relative flex h-full flex-col">
    <div className="grid grid-cols-3 gap-2 border-b border-line bg-paper p-2.5 sm:flex sm:px-6">
      <Select aria-label="Gateway" value={gateway} onChange={e => setGateway(e.target.value)} className="h-11 px-3 pr-8 text-[0.9375rem] sm:w-52"><option value="">Gateways</option>{data?.gateways.map(g => <option key={g.eui} value={g.eui}>{g.name}</option>)}</Select>
      <Select aria-label="Sensor" value={device} onChange={e => setDevice(e.target.value)} className="h-11 px-3 pr-8 text-[0.9375rem] sm:w-60"><option value="">Sensors</option>{boards.map(b => <option key={b.eui} value={b.eui}>{b.name}</option>)}</Select>
      <Select aria-label="Date" value={days} onChange={e => setDays(e.target.value)} className="h-11 px-3 pr-8 text-[0.9375rem] sm:w-40"><option value="">Any date</option><option value="1">Last day</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></Select>
    </div>
    <SignalMap label="Map of signal strength" points={points} gateways={shown} showHeat={showHeat} className="min-h-0 flex-1" />
    <div className="border-t border-line bg-paper px-4 py-3 sm:px-6">
      {error ? <p role="alert" className="text-danger">{error}</p> : !data ? <p className="text-muted">Loading walks…</p> : points.length ? <><div className="flex flex-wrap items-center justify-between gap-x-4"><Legend points={points} /><HeatToggle on={showHeat} set={setHeat} /></div><p className="text-[0.8125rem] text-muted">Dots are measured. The heat map estimates the 45 m around them. Shows how well the gateway hears a sensor. It does not show whether replies reach the sensor.</p></>
        : <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-muted">{filtered ? "No walks match these filters." : "No walks yet. Record one to see the signal here."}</p>{!filtered && <ButtonLink href="/record" size="sm">Record a walk</ButtonLink>}</div>}
    </div>
  </div>;
}
export default function Page() { return <Shell full><Home /></Shell>; }
