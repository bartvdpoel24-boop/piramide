import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { feltColors, lightFromHour, sceneFromSymbol, seasonOf, skyFromSymbol } from "./atmosphere.ts";

describe("seizoen en weer", () => {
  it("deelt het jaar in vier seizoenen", () => {
    assert.equal(seasonOf(new Date(2026, 10, 25)), "autumn");
    assert.equal(seasonOf(new Date(2026, 0, 2)), "winter");
    assert.equal(seasonOf(new Date(2026, 11, 21)), "winter");
    assert.equal(seasonOf(new Date(2026, 3, 4)), "spring");
    assert.equal(seasonOf(new Date(2026, 6, 1)), "summer");
  });

  it("leest het symbool van het weerbericht", () => {
    assert.equal(skyFromSymbol("partlycloudy_day"), "cloud");
    assert.equal(skyFromSymbol("clearsky_night"), "clear");
    assert.equal(skyFromSymbol("heavyrainandthunder"), "storm");
    assert.equal(skyFromSymbol("lightsnowshowers_day"), "snow");
    assert.equal(skyFromSymbol("fog"), "fog");
    assert.equal(skyFromSymbol("lightrain"), "rain");
  });

  it("houdt dag en nacht uit het symbool of het uur", () => {
    const afternoon = new Date(2026, 10, 25, 12, 21);
    const evening = new Date(2026, 10, 25, 21, 0);
    assert.equal(lightFromHour(afternoon), "day");
    assert.equal(lightFromHour(evening), "night");
    assert.equal(sceneFromSymbol("partlycloudy_day", evening).light, "day");
    assert.equal(sceneFromSymbol("cloudy", evening).light, "night");
  });

  it("maakt regen donkerder dan helder herfstlicht", () => {
    const clear = feltColors({ season: "autumn", sky: "clear", light: "day" });
    const rain = feltColors({ season: "autumn", sky: "rain", light: "day" });
    assert.equal(clear.felt, "#241910");
    assert.notEqual(rain.felt, clear.felt);
    assert.ok(parseInt(rain.felt.slice(1, 3), 16) < parseInt(clear.felt.slice(1, 3), 16));
  });
});
