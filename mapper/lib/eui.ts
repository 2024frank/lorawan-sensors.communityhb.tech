/** Accepts a 16-character DevEUI or a 12-character MAC address, with or without separators. */
export function toEui(text: string): string | null {
  const s = text.replace(/[\s:.-]/g, "").toLowerCase();
  if (/^[0-9a-f]{16}$/.test(s)) return s;
  return /^[0-9a-f]{12}$/.test(s) ? `${s.slice(0, 6)}fffe${s.slice(6)}` : null;
}
