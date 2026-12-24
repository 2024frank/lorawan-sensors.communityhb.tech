"use client";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Image as ImageIcon, Pencil, Square, Trash2 } from "lucide-react";
import { Shell } from "@/components/shell";
import { EstimateKey, LayerPicker, Legend, type Layer } from "@/components/signal";
import { BackLink, Button } from "@/components/ui/primitives";
import { api, type SurveyDetail } from "@/lib/api";
import { drawPicture, estimateCsv, save } from "@/lib/export";
import { useEstimate } from "@/lib/use-estimate";
import { ago, day } from "@/lib/utils";
const SignalMap = dynamic(() => import("@/components/signal-map"), { ssr: false });
function Walk() {
  const { id } = useParams<{ id: string }>(), router = useRouter();
  const [d, setD] = useState<SurveyDetail | null>(null), [error, setError] = useState(""), [layer, setLayer] = useState<Layer>("signal"), [saving, setSaving] = useState(false);
  const picture = useRef<(() => Promise<HTMLCanvasElement>) | null>(null), points = useMemo(() => d?.points ?? [], [d]), estimate = useEstimate(points, !!d?.finished);
  const get = useCallback(() => api.walk(id).then(x => { setD(x); setError(""); }).catch(e => setError(e.message)), [id]);
  useEffect(() => { get(); }, [get]);
  const act = (fn: () => Promise<unknown>) => fn().catch(e => setError(e.message));
  if (!d) return <div className="p-5"><BackLink href="/walks">Walks</BackLink><p role={error ? "alert" : undefined} className={error ? "text-danger" : "text-muted"}>{error || "Loading walk…"}</p></div>;
  const s = d.survey, sent = d.heard + d.missed;
  const file = s.name.replace(/[^\w-]+/g, "-"), map = typeof estimate === "string" ? null : estimate;
  const when = `${day(s.startedAt)}${s.stoppedAt ? `, ${ago(Date.parse(s.stoppedAt) - Date.parse(s.startedAt))}` : ""}`;
  const csv = async () => save(await api.csv(id), `${file}.csv`);
  const png = async () => { if (picture.current) save(await drawPicture({ map: await picture.current(), title: s.name, line: `${when}. The gateway heard ${d.heard} of about ${sent} messages.`, layer, trust: map?.trust ?? null }), `${file}-map.png`); };
  return <div className="mx-auto max-w-4xl p-5 pb-10">
    <BackLink href="/walks">Walks</BackLink>
    <h1 className="text-[1.75rem]">{s.name}</h1>
    <p className="mt-1 text-muted">{when}{s.creatorName ? `, recorded by ${s.creatorName}` : ""}</p>
    {error && <p role="alert" className="mt-3 rounded-[0.75rem] bg-danger-soft p-3.5 text-danger">{error}</p>}
    <SignalMap label={`Map of ${s.name}`} points={d.points} gateways={d.gateway ? [d.gateway] : []} track={d.track} picture={picture} estimate={map} layer={d.finished ? layer : "off"} className="mt-4 h-[55vh] overflow-hidden rounded-[1.25rem] border border-line" />
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4"><Legend points={d.points} />{d.finished && <LayerPicker value={layer} set={setLayer} />}</div>
    {d.finished ? <EstimateKey layer={layer} estimate={estimate} /> : <p className="text-[0.8125rem] text-muted">The estimated map appears when the walk is stopped.</p>}
    <p className="mt-3 text-ink">{d.heard ? <>The gateway heard <strong>{d.heard} of about {sent}</strong> messages ({Math.round(d.heard / sent * 100)}%).</> : "The gateway heard nothing on this walk. The board may have been off or not joined, so nothing is drawn."}{d.noLocation > 0 && ` ${d.noLocation} had no usable location and are not on the map.`}</p>
    <div className="mt-6 flex flex-wrap gap-3">
      {!s.stoppedAt && s.canManage && <Button size="sm" onClick={() => act(async () => { await api.stop(id); await get(); })}><Square size={16} aria-hidden="true" />Stop walk</Button>}
      <Button size="sm" variant="secondary" onClick={() => act(csv)}><Download size={16} aria-hidden="true" />Messages (CSV)</Button>
      <Button size="sm" variant="secondary" disabled={saving || estimate === "working"} onClick={() => { setSaving(true); act(png).finally(() => setSaving(false)); }}><ImageIcon size={16} aria-hidden="true" />{saving ? "Saving map…" : "Map (PNG)"}</Button>
      {map && <Button size="sm" variant="secondary" onClick={() => save(estimateCsv(map), `${file}-estimate.csv`)}><Download size={16} aria-hidden="true" />Estimate (CSV)</Button>}
      {s.canManage && <><Button size="sm" variant="secondary" onClick={() => { const n = prompt("New name", s.name)?.trim(); if (n) act(async () => { await api.rename(id, n); await get(); }); }}><Pencil size={16} aria-hidden="true" />Rename</Button>
        <Button size="sm" variant="danger" onClick={() => { if (confirm(`Delete "${s.name}" and its location history? This can't be undone.`)) act(async () => { await api.remove(id); router.replace("/walks"); }); }}><Trash2 size={16} aria-hidden="true" />Delete</Button></>}
    </div>
  </div>;
}
export default function Page() { return <Shell><Walk /></Shell>; }
