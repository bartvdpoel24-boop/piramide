import { createServerFn } from "@tanstack/react-start";

export const readSky = createServerFn({ method: "GET" })
  .validator((input: { lat?: number; lon?: number }) => {
    const lat = Number(input?.lat);
    const lon = Number(input?.lon);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw new Error("Geen plek voor het weer.");
    }
    return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
  })
  .handler(async ({ data }): Promise<{ symbol: string }> => {
    const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${data.lat}&lon=${data.lon}`;
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Piramide github.com/bartvdpoel24-boop/piramide",
        Accept: "application/json",
      },
    });
    if (!response.ok) throw new Error("Weer niet bereikbaar.");
    const body = (await response.json()) as {
      properties?: {
        timeseries?: Array<{
          data?: {
            next_1_hours?: { summary?: { symbol_code?: string } };
            next_6_hours?: { summary?: { symbol_code?: string } };
          };
        }>;
      };
    };
    const entry = body.properties?.timeseries?.[0]?.data;
    const symbol = entry?.next_1_hours?.summary?.symbol_code ?? entry?.next_6_hours?.summary?.symbol_code ?? "";
    if (!symbol) throw new Error("Weer niet bereikbaar.");
    return { symbol };
  });
