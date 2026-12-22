"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, Footprints } from "lucide-react";
import { Shell } from "@/components/shell";
import { Badge, ButtonLink, Card, EmptyState } from "@/components/ui/primitives";
import { api, type Survey } from "@/lib/api";
import { day } from "@/lib/utils";
function Walks() {
  const [walks, setWalks] = useState<Survey[] | null>(null), [boards, setBoards] = useState<Record<string, string>>({}), [error, setError] = useState("");
  useEffect(() => { api.walks().then(setWalks).catch(e => setError(e.message)); api.boards().then(b => setBoards(Object.fromEntries(b.map(x => [x.eui, x.name])))).catch(() => {}); }, []);
  return <div className="mx-auto max-w-3xl p-5 pb-10"><h1 className="mb-5 text-[1.75rem]">Walks</h1>
    {error ? <p role="alert" className="text-danger">{error}</p> : !walks ? <p className="text-muted">Loading walks…</p> : !walks.length ? <Card><EmptyState icon={<Footprints />} title="No walks yet" body="Record a walk to see how well your gateway hears a board." action={<ButtonLink href="/record">Record a walk</ButtonLink>} /></Card>
      : <Card><ul>{walks.map(w => <li key={w.id} className="border-b border-line last:border-0"><Link href={`/walks/${w.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-field"><span className="min-w-0 flex-1"><span className="block truncate font-semibold text-pine">{w.name}</span><span className="block text-[0.9375rem] text-muted">{day(w.startedAt)}, {boards[w.devEui] ?? w.devEui}{w.creatorName ? `, ${w.creatorName}` : ""}</span></span>{!w.stoppedAt && <Badge tone="warning">Not stopped</Badge>}<ChevronRight size={18} className="text-muted" aria-hidden="true" /></Link></li>)}</ul></Card>}
  </div>;
}
export default function Page() { return <Shell><Walks /></Shell>; }
