export type Level = "strong" | "good" | "weak" | "missed";
export type Point = { id: string; time: string; lat: number; lng: number; accuracy: number; level: Level; estimated: boolean; rssi: number | null; snr: number | null; spreadingFactor: number | null; marginDb: number | null };
export type Survey = { id: string; name: string; devEui: string; gatewayId: string; intervalSeconds: number; startedAt: string; stoppedAt: string | null; mine: boolean; canManage: boolean; creatorName?: string | null };
export type SurveyDetail = { survey: Survey; points: Point[]; finished: boolean; heard: number; missed: number; noLocation: number; lastHeard: { time: string; rssi: number | null; snr: number | null; level: Level } | null; gateway: Place | null; track: [number, number][] | null; serverTime: number };
export type Place = { eui: string; name: string; location: { lat: number; lng: number } | null };
export type MapWalk = { id: string; name: string; devEui: string; gatewayId: string; startedAt: string; points: Point[] };
export type Fix = { t: number; lat: number; lng: number; accuracy: number };
export type User = { name: string; email: string; role: "admin" | "manager" | "viewer"; mustChangePassword: boolean };

const BASE = process.env.NEXT_PUBLIC_API_BASE || "/api";
const TOKEN = "signal_mapper_token";
export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
export const getToken = () => typeof window === "undefined" ? null : localStorage.getItem(TOKEN);
export function signOut() { localStorage.removeItem(TOKEN); location.replace("/login"); }

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers), token = getToken();
  if (init.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let res: Response;
  try { res = await fetch(`${BASE}${path}`, { ...init, headers, cache: "no-store" }); }
  catch { throw new ApiError("Can't reach the server. Check your connection.", 0); }
  if (res.ok) return res;
  // An expired sign-in must never look like an empty map.
  if (res.status === 401 && path !== "/auth/login") {
    localStorage.removeItem(TOKEN);
    location.replace(`/login?expired=1&next=${encodeURIComponent(location.pathname)}`);
  }
  const body = await res.json().catch(() => ({})) as { error?: string };
  throw new ApiError(body.error || "Something went wrong. Try again.", res.status);
}
const json = async <T>(path: string, method = "GET", body?: unknown) =>
  (await send(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })).json() as Promise<T>;

export const api = {
  async login(email: string, password: string) {
    const r = await json<{ token: string; user: User }>("/auth/login", "POST", { email, password });
    if (!r.user.mustChangePassword) localStorage.setItem(TOKEN, r.token);
    return r.user;
  },
  me: () => json<User>("/auth/me"),
  boards: async () => (await json<{ items: { eui: string; name: string }[] }>("/devices")).items,
  gateways: async () => (await json<{ items: { eui: string; name: string }[] }>("/gateways")).items,
  map: (q: Record<string, string>) => json<{ items: MapWalk[]; gateways: Place[] }>(`/surveys/map?${new URLSearchParams(Object.entries(q).filter(([, v]) => v))}`),
  walks: async () => (await json<{ items: Survey[] }>("/surveys")).items,
  walk: (id: string) => json<SurveyDetail>(`/surveys/${id}`),
  start: (b: { name: string; devEui: string; gatewayId: string; intervalSeconds: number }) => json<{ survey: Survey; serverTime: number }>("/surveys", "POST", b),
  track: (id: string, points: Fix[]) => json<{ saved: number; rejected: number }>(`/surveys/${id}/track`, "POST", { points }),
  stop: (id: string) => json(`/surveys/${id}/stop`, "POST", {}),
  rename: (id: string, name: string) => json(`/surveys/${id}`, "PATCH", { name }),
  remove: (id: string) => json(`/surveys/${id}`, "DELETE"),
  csv: async (id: string) => (await send(`/surveys/${id}/csv`)).blob(),
};
