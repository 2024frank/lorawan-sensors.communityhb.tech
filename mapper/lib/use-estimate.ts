"use client";
import { useEffect, useState } from "react";
import type { Point } from "./api";
import type { Estimate } from "./estimate";

/** null means there is not enough data for an estimate. */
export type EstimateState = Estimate | null | "working" | "failed";

export function useEstimate(points: Point[], on: boolean): EstimateState {
  const [state, set] = useState<EstimateState>("working");
  useEffect(() => {
    if (!on || !points.length) { set(null); return; }
    set("working");
    let worker: Worker;
    try { worker = new Worker(new URL("./estimate.worker.ts", import.meta.url)); }
    catch { set("failed"); return; }
    worker.onmessage = (e: MessageEvent<Estimate | null>) => { set(e.data); worker.terminate(); };
    worker.onerror = () => { set("failed"); worker.terminate(); };
    worker.postMessage(points.map(({ lat, lng, level, marginDb }) => ({ lat, lng, level, marginDb })));
    return () => worker.terminate();
  }, [points, on]);
  return state;
}
