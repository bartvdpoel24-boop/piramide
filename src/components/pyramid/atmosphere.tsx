import { useLayoutEffect, useState } from "react";
import {
  feltColors,
  sceneFromClock,
  sceneFromSymbol,
  sceneLabel,
  type Scene,
} from "@/lib/pyramid/atmosphere";
import { readSky } from "@/lib/pyramid/weather";

const HOME = { lat: 51.48, lon: 5.66 };
const CACHE_KEY = "piramide-weer";
const CACHE_MS = 20 * 60 * 1000;

export function Atmosphere() {
  const [label, setLabel] = useState("Seizoen en weer");

  useLayoutEffect(() => {
    let cancelled = false;
    const apply = (next: Scene) => {
      if (cancelled) return;
      setLabel(sceneLabel(next));
      paint(next);
    };

    apply(readCache() ?? sceneFromClock(new Date()));
    void loadScene().then((next) => {
      if (!next) return;
      writeCache(next);
      apply(next);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return <p className="sr-only">Achtergrond: {label}</p>;
}

function paint(scene: Scene) {
  const colors = feltColors(scene);
  const root = document.documentElement;
  root.dataset.season = scene.season;
  root.dataset.sky = scene.sky;
  root.dataset.light = scene.light;
  root.style.setProperty("--color-felt", colors.felt);
  root.style.setProperty("--color-felt-deep", colors.deep);
  root.style.setProperty("--color-baize", colors.baize);
  root.style.setProperty("--color-line", colors.line);
  root.style.setProperty("--color-glow", colors.glow);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colors.felt);
}

async function loadScene(): Promise<Scene | null> {
  const now = new Date();
  try {
    const place = await locate();
    const { symbol } = await readSky({ data: place });
    return sceneFromSymbol(symbol, now);
  } catch {
    return null;
  }
}

async function locate(): Promise<{ lat: number; lon: number }> {
  if (typeof navigator !== "undefined" && navigator.geolocation && navigator.permissions) {
    try {
      const perm = await navigator.permissions.query({ name: "geolocation" });
      if (perm.state === "granted") {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { maximumAge: CACHE_MS, timeout: 4000 });
        });
        return { lat: pos.coords.latitude, lon: pos.coords.longitude };
      }
    } catch {
      /* val terug op de netwerklocatie */
    }
  }
  try {
    const response = await fetch("https://get.geojs.io/v1/ip/geo.json");
    if (response.ok) {
      const data = (await response.json()) as { latitude?: string; longitude?: string };
      const lat = Number(data.latitude);
      const lon = Number(data.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
    }
  } catch {
    /* thuisbasis */
  }
  return HOME;
}

function readCache(): Scene | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { at?: number; scene?: Scene };
    if (!saved.scene || !saved.at || Date.now() - saved.at > CACHE_MS) return null;
    return saved.scene;
  } catch {
    return null;
  }
}

function writeCache(scene: Scene) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), scene }));
  } catch {
    /* opslag dicht */
  }
}
