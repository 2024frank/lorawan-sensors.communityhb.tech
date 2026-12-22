"use client";
import { useEffect, useState } from "react";
import { api, getToken } from "@/lib/api";
import { Button, Input, Label } from "@/components/ui/primitives";
const CONSOLE = process.env.NEXT_PUBLIC_CONSOLE_URL || "https://lorawan-sensors.communityhb.tech";
// Only ever go to a page inside this app.
const nextPath = () => { const n = new URLSearchParams(location.search).get("next") ?? "/"; return /^\/(?![/\\])/.test(n) && !n.startsWith("/login") ? n : "/"; };
export default function Login() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [expired, setExpired] = useState(false), [change, setChange] = useState(false);
  useEffect(() => { if (getToken()) location.replace(nextPath()); setExpired(new URLSearchParams(location.search).has("expired")); }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError("");
    const f = new FormData(e.currentTarget);
    try { const u = await api.login(String(f.get("email")), String(f.get("password"))); if (u.mustChangePassword) { setChange(true); setBusy(false); } else location.replace(nextPath()); }
    catch (x) { setError((x as Error).message); setBusy(false); }
  }
  return <main className="mx-auto flex min-h-dvh w-full max-w-[26rem] flex-col justify-center px-5 py-10">
    <img src="/icon-lorawan.svg" alt="" className="mb-5 size-12" />
    <h1 className="text-[2rem] leading-tight">Signal Mapper</h1>
    <p className="mt-2 text-[1.0625rem] text-muted">Sign in with your LoRaWAN account.</p>
    {expired && !error && <p className="mt-5 rounded-[0.75rem] bg-warning-soft p-3.5 text-warning">You were signed out because your session ended. Sign in to carry on.</p>}
    {change && <p role="alert" className="mt-5 rounded-[0.75rem] bg-warning-soft p-3.5 text-warning">You still have a temporary password. <a className="link" href={CONSOLE}>Choose a new one in the LoRaWAN console</a>, then sign in here.</p>}
    <form onSubmit={submit} className="mt-7 space-y-5">
      <div><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="email" required /></div>
      <div><Label htmlFor="password">Password</Label><Input id="password" name="password" type="password" autoComplete="current-password" required /></div>
      {error && <p role="alert" className="rounded-[0.75rem] bg-danger-soft p-3.5 text-danger">{error}</p>}
      <Button className="w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
    </form>
  </main>;
}
