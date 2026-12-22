export type Season = "winter" | "spring" | "summer" | "autumn";
export type Sky = "clear" | "cloud" | "rain" | "snow" | "storm" | "fog";
export type Light = "day" | "night";

export type Scene = {
  season: Season;
  sky: Sky;
  light: Light;
};

export type FeltColors = {
  felt: string;
  deep: string;
  baize: string;
  line: string;
  glow: string;
};

const BASE: Record<Season, Record<Light, FeltColors>> = {
  winter: {
    day: { felt: "#102833", deep: "#0b1c24", baize: "#1d4e66", line: "#2c5c72", glow: "#7eb8d4" },
    night: { felt: "#0b1820", deep: "#070f16", baize: "#16384a", line: "#234556", glow: "#1d4e66" },
  },
  spring: {
    day: { felt: "#123226", deep: "#0c241b", baize: "#2f6a45", line: "#3e7356", glow: "#8fcaa0" },
    night: { felt: "#0e261d", deep: "#091911", baize: "#1e4d36", line: "#2c5a42", glow: "#2f6a45" },
  },
  summer: {
    day: { felt: "#14392a", deep: "#0e2a1e", baize: "#3c7a4a", line: "#4d805c", glow: "#e0a84a" },
    night: { felt: "#0c2820", deep: "#081a14", baize: "#1b5340", line: "#2a6450", glow: "#245e48" },
  },
  autumn: {
    day: { felt: "#241910", deep: "#160f0b", baize: "#6b4428", line: "#7a5340", glow: "#c47a3a" },
    night: { felt: "#1a120c", deep: "#100b08", baize: "#4a2e1c", line: "#5c3d28", glow: "#6b4428" },
  },
};

const WEATHER: Record<Sky, { toward: string; amount: number }> = {
  clear: { toward: "#000000", amount: 0 },
  cloud: { toward: "#1c2428", amount: 0.22 },
  rain: { toward: "#0c1824", amount: 0.3 },
  snow: { toward: "#d5e2ee", amount: 0.14 },
  storm: { toward: "#07080c", amount: 0.42 },
  fog: { toward: "#9aa097", amount: 0.18 },
};

export function seasonOf(date: Date): Season {
  const month = date.getMonth();
  if (month <= 1 || month === 11) return "winter";
  if (month <= 4) return "spring";
  if (month <= 7) return "summer";
  return "autumn";
}

export function lightFromHour(date: Date): Light {
  const hour = date.getHours();
  return hour >= 7 && hour < 19 ? "day" : "night";
}

export function skyFromSymbol(symbol: string): Sky {
  const code = symbol.toLowerCase();
  if (code.includes("thunder")) return "storm";
  if (code.includes("snow") || code.includes("sleet")) return "snow";
  if (code.includes("fog")) return "fog";
  if (code.includes("rain") || code.includes("drizzle")) return "rain";
  if (code.startsWith("clear") || code.startsWith("fair")) return "clear";
  return "cloud";
}

export function lightFromSymbol(symbol: string, date: Date): Light {
  if (symbol.endsWith("_night") || symbol.endsWith("_polartwilight")) return "night";
  if (symbol.endsWith("_day")) return "day";
  return lightFromHour(date);
}

export function sceneFromClock(date: Date): Scene {
  return { season: seasonOf(date), sky: "clear", light: lightFromHour(date) };
}

export function sceneFromSymbol(symbol: string, date: Date): Scene {
  return {
    season: seasonOf(date),
    sky: skyFromSymbol(symbol),
    light: lightFromSymbol(symbol, date),
  };
}

export function feltColors(scene: Scene): FeltColors {
  const base = BASE[scene.season][scene.light];
  const weather = WEATHER[scene.sky];
  if (weather.amount === 0) return base;
  return {
    felt: mix(base.felt, weather.toward, weather.amount),
    deep: mix(base.deep, weather.toward, weather.amount),
    baize: mix(base.baize, weather.toward, weather.amount * 0.7),
    line: mix(base.line, weather.toward, weather.amount * 0.55),
    glow: scene.sky === "storm" || scene.sky === "fog" ? mix(base.glow, weather.toward, 0.45) : base.glow,
  };
}

export function sceneLabel(scene: Scene): string {
  const season = { winter: "Winter", spring: "Lente", summer: "Zomer", autumn: "Herfst" }[scene.season];
  const sky = { clear: "helder", cloud: "bewolkt", rain: "regen", snow: "sneeuw", storm: "onweer", fog: "mist" }[scene.sky];
  const light = scene.light === "day" ? "overdag" : "'s nachts";
  return `${season}, ${sky}, ${light}`;
}

function mix(from: string, to: string, amount: number): string {
  const a = rgb(from);
  const b = rgb(to);
  const channel = (index: number) => Math.round(a[index] + (b[index] - a[index]) * amount);
  return `#${[channel(0), channel(1), channel(2)].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

function rgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
