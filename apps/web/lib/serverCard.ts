// A player's card, read by the web server itself (page metadata, first paint
// and share images). null = the API is offline; callers show a fallback.
import { cache } from "react";
import type { ApiCard } from "./api";
import { SERVER_API_URL } from "./env";

export const serverCard = cache(async (wallet: string): Promise<ApiCard | null> => {
  try {
    const r = await fetch(`${SERVER_API_URL}/players/${wallet}/card`, { cache: "no-store", signal: AbortSignal.timeout(3_000) });
    return r.ok ? ((await r.json()) as ApiCard) : null;
  } catch {
    return null;
  }
});
