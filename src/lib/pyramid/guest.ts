import { useSyncExternalStore } from "react";

const KEY = "piramide-gast";

export function newGuestToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readRaw(): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((token): token is string => typeof token === "string" && /^[a-f0-9]{64}$/.test(token)).slice(0, 12);
  } catch {
    return [];
  }
}

export function readGuestTokens() {
  return readRaw();
}

export function rememberGuestToken(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return;
  const next = [token, ...readRaw().filter((item) => item !== token)].slice(0, 12);
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event("piramide-guest"));
}

function subscribe(onStoreChange: () => void) {
  window.addEventListener("piramide-guest", onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener("piramide-guest", onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

export function useHasGuest() {
  return useSyncExternalStore(subscribe, () => readRaw().length > 0, () => false);
}
