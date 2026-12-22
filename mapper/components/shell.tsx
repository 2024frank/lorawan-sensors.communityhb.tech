"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { LogOut, Map, Footprints, List } from "lucide-react";
import { api, getToken, signOut, type User } from "@/lib/api";
import { flush, waiting } from "@/lib/queue";
import { cn } from "@/lib/utils";

const Me = createContext<User | null>(null);
export const useMe = () => useContext(Me);
const NAV = [{ href: "/", label: "Map", icon: Map }, { href: "/record", label: "Record", icon: Footprints }, { href: "/walks", label: "Walks", icon: List }];

export function Shell({ children, full }: { children: React.ReactNode; full?: boolean }) {
  const path = usePathname(), router = useRouter();
  const [me, setMe] = useState<User | null>(null), [error, setError] = useState("");
  useEffect(() => {
    if (!getToken()) { router.replace(`/login?next=${encodeURIComponent(path)}`); return; }
    api.me().then(u => { setMe(u); flush().catch(() => {}); }).catch(e => setError(e.message));
  }, [path, router]);
  const leave = async () => {
    const left = await waiting().catch(() => 0);
    if (left && !confirm(`${left} positions have not been sent yet. If you sign out, they are sent the next time you sign in on this phone. Sign out?`)) return;
    signOut();
  };
  return <Me.Provider value={me}>
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-line bg-paper px-4 py-2.5 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5"><img src="/icon-lorawan.svg" alt="" className="size-8" /><span className="font-brand text-[1.0625rem] font-bold text-pine">Signal Mapper</span></Link>
        <nav aria-label="Main" className="hidden gap-1 sm:flex">{NAV.map(n => <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined} className={cn("flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold text-pine hover:bg-field", path === n.href && "bg-field")}><n.icon size={18} aria-hidden="true" />{n.label}</Link>)}</nav>
        <button onClick={leave} className="grid size-11 place-items-center rounded-full text-pine hover:bg-field" aria-label="Sign out"><LogOut size={18} /></button>
      </header>
      <main className={cn("min-h-0 flex-1", !full && "overflow-y-auto")}>
        {error ? <p role="alert" className="m-5 rounded-[0.75rem] bg-danger-soft p-4 text-danger">{error} <button className="link" onClick={() => location.reload()}>Try again</button></p> : me ? children : <p className="p-6 text-muted">Loading…</p>}
      </main>
      <nav aria-label="Main" className="grid grid-cols-3 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] sm:hidden">{NAV.map(n => <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined} className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.8125rem] font-semibold text-muted", path === n.href && "text-pine")}><n.icon size={20} aria-hidden="true" />{n.label}</Link>)}</nav>
    </div>
  </Me.Provider>;
}
