"use client";
import { useEffect, useRef, useState } from "react";
import type { Fix } from "./api";
import { add, flush, waiting } from "./queue";

const MIN_GAP_MS = 2_000;       // enough to follow someone walking
const NUDGE_MS = 8_000;         // some phones go quiet while you stand still

export type Recorder = { fix: Fix | null; problem: "denied" | "unavailable" | null; pending: number; online: boolean; awake: boolean };

/** Follows the phone while a walk is running. Nothing is read when `walk` is null. */
export function useRecorder(walk: string | null, clockOffset: number): Recorder {
  const [state, set] = useState<Recorder>({ fix: null, problem: null, pending: 0, online: true, awake: false });
  const last = useRef(0);
  useEffect(() => {
    if (!walk) return;
    let live = true, lock: WakeLockSentinel | null = null;
    const patch = (p: Partial<Recorder>) => { if (live) set(s => ({ ...s, ...p })); };
    const onFix = (p: GeolocationPosition) => {
      if (!live) return;
      const now = Date.now();
      // Trust the phone's own fix time unless it is clearly wrong.
      const taken = Math.abs(now - p.timestamp) < 60_000 ? p.timestamp : now;
      const fix = { t: Math.round(taken + clockOffset), lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
      patch({ fix, problem: null });
      if (fix.t - last.current < MIN_GAP_MS) return;
      last.current = fix.t;
      add(walk, fix).catch(() => patch({ online: false }));
    };
    const onError = (e: GeolocationPositionError) => { if (e.code !== e.TIMEOUT) patch({ problem: e.code === e.PERMISSION_DENIED ? "denied" : "unavailable" }); };
    const opts = { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 };
    const watch = navigator.geolocation.watchPosition(onFix, onError, opts);
    const nudge = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() + clockOffset - last.current > NUDGE_MS) navigator.geolocation.getCurrentPosition(onFix, onError, opts);
    }, NUDGE_MS);
    const push = async () => {
      try { await flush(); patch({ online: true }); } catch { patch({ online: false }); }
      patch({ pending: await waiting().catch(() => 0) });
    };
    const upload = setInterval(push, 5_000);
    const keepOn = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (!live) { lock.release(); return; }
        patch({ awake: true }); lock.addEventListener("release", () => patch({ awake: false }));
      } catch { patch({ awake: false }); }
    };
    keepOn(); document.addEventListener("visibilitychange", keepOn);
    return () => { live = false; navigator.geolocation.clearWatch(watch); clearInterval(nudge); clearInterval(upload); document.removeEventListener("visibilitychange", keepOn); lock?.release().catch(() => {}); };
  }, [walk, clockOffset]);
  return state;
}
