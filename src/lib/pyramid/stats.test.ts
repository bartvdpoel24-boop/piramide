import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currentStreaks, inStatPeriod, lastResults, monthWinShare, mostDiverseOpponents, mostPlayedPairs, periodChoices, pyramidStats, shiftStatPeriod } from "./stats.ts";
import { amsterdamDate } from "./format.ts";
import type { Match } from "./types.ts";

function match(partial: Partial<Match> & Pick<Match, "winnerName" | "loserName" | "playedAt">): Match {
  return {
    id: partial.id ?? "m",
    winnerId: partial.winnerId ?? "w",
    loserId: partial.loserId ?? "l",
    winnerName: partial.winnerName,
    loserName: partial.loserName,
    winnerScore: partial.winnerScore ?? 1,
    loserScore: partial.loserScore ?? 0,
    winnerRankBefore: 1,
    loserRankBefore: 2,
    swapped: false,
    stipAwarded: false,
    playedAt: partial.playedAt,
    note: "",
    challengeId: null,
    sides: partial.sides,
  };
}

describe("pyramid stats", () => {
  it("counts matches per month and ignores a draw as a win", () => {
    const stats = pyramidStats(
      [{ name: "Tim", stippen: 2 }],
      [
        match({ winnerName: "Tim", loserName: "Bart", playedAt: "2026-10-02T12:00:00.000Z", winnerId: "t", loserId: "b" }),
        match({
          winnerName: "Tim",
          loserName: "Bart",
          winnerScore: 1,
          loserScore: 1,
          playedAt: "2026-10-09T12:00:00.000Z",
          winnerId: "t",
          loserId: "b",
        }),
      ],
      new Date("2026-10-23T12:00:00.000Z"),
    );
    const october = stats.months.find((row) => row.label.startsWith("okt"));
    assert.equal(october?.value, 2);
    assert.equal(stats.wins[0]?.label, "Tim");
    assert.equal(stats.wins[0]?.value, 1);
    assert.equal(stats.winShare.length, 1);
    assert.deepEqual(
      monthWinShare(
        [
          { winnerName: "Tim", loserName: "Bart", winnerScore: 2, loserScore: 0, playedAt: "2026-10-02T12:00:00.000Z" },
          { winnerName: "Bart", loserName: "Tim", winnerScore: 1, loserScore: 1, playedAt: "2026-10-03T12:00:00.000Z" },
          { winnerName: "Louis", loserName: "Tim", winnerScore: 2, loserScore: 1, playedAt: "2026-09-15T12:00:00.000Z" },
        ],
        new Date("2026-10-23T12:00:00.000Z"),
      ).map((row) => row.label),
      ["Tim"],
    );
    assert.equal(stats.stippen[0]?.value, 2);
  });

  it("keeps the newest result on the note", () => {
    const results = lastResults([
      match({ winnerName: "Tim", loserName: "Bart", playedAt: "2026-10-02T12:00:00.000Z", winnerId: "t", loserId: "b" }),
      match({
        id: "later",
        winnerName: "Bart",
        loserName: "Tim",
        playedAt: "2026-10-19T12:00:00.000Z",
        winnerId: "b",
        loserId: "t",
        winnerScore: 2,
        loserScore: 1,
      }),
    ]);
    assert.equal(results.get("b")?.line, "2–1 winst");
    assert.equal(results.get("t")?.line, "1–2 verlies");
  });

  it("counts wins in a row and clears the streak after a loss", () => {
    const matches = [
      match({ id: "1", winnerName: "Tim", loserName: "Bart", playedAt: "2026-10-01T12:00:00.000Z", winnerId: "t", loserId: "b" }),
      match({ id: "2", winnerName: "Tim", loserName: "Bart", playedAt: "2026-10-02T12:00:00.000Z", winnerId: "t", loserId: "b" }),
      match({
        id: "3",
        winnerName: "Tim",
        loserName: "Bart",
        winnerScore: 1,
        loserScore: 1,
        playedAt: "2026-10-03T12:00:00.000Z",
        winnerId: "t",
        loserId: "b",
      }),
      match({ id: "4", winnerName: "Bart", loserName: "Tim", playedAt: "2026-10-04T12:00:00.000Z", winnerId: "b", loserId: "t" }),
    ];
    const now = currentStreaks(matches);
    assert.equal(now.get("t"), 0);
    assert.equal(now.get("b"), 1);
    const stats = pyramidStats([], matches, new Date("2026-10-23T12:00:00.000Z"));
    assert.equal(stats.streaks[0]?.label, "Tim");
    assert.equal(stats.streaks[0]?.value, 2);
  });

  it("zet het duo dat het vaakst tegen elkaar speelt bovenaan", () => {
    const pairs = mostPlayedPairs([
      match({ id: "1", winnerName: "Tim", loserName: "Bart", playedAt: "2026-10-01T12:00:00.000Z", winnerId: "t", loserId: "b" }),
      match({ id: "2", winnerName: "Bart", loserName: "Tim", playedAt: "2026-10-02T12:00:00.000Z", winnerId: "b", loserId: "t" }),
      match({ id: "3", winnerName: "Louis", loserName: "Tim", playedAt: "2026-10-03T12:00:00.000Z", winnerId: "l", loserId: "t" }),
      match({
        id: "4",
        winnerName: "Tim",
        loserName: "Bart",
        playedAt: "2026-10-04T12:00:00.000Z",
        winnerId: "t",
        loserId: "b",
        sides: [
          { id: "t", name: "Tim", score: 2, rankBefore: 1, rankAfter: 1 },
          { id: "b", name: "Bart", score: 1, rankBefore: 2, rankAfter: 2 },
          { id: "l", name: "Louis", score: 0, rankBefore: 3, rankAfter: 3 },
        ],
      }),
    ]);
    assert.equal(pairs[0]?.label, "Bart tegen Tim");
    assert.equal(pairs[0]?.value, 3);
    assert.equal(pairs.find((row) => row.label === "Louis tegen Tim")?.value, 2);
  });

  it("telt unieke tegenstanders, niet het aantal partijen", () => {
    const rows = mostDiverseOpponents([
      match({ id: "1", winnerName: "Tim", loserName: "Bart", playedAt: "2026-10-01T12:00:00.000Z", winnerId: "t", loserId: "b" }),
      match({ id: "2", winnerName: "Bart", loserName: "Tim", playedAt: "2026-10-02T12:00:00.000Z", winnerId: "b", loserId: "t" }),
      match({ id: "3", winnerName: "Tim", loserName: "Louis", playedAt: "2026-10-03T12:00:00.000Z", winnerId: "t", loserId: "l" }),
      match({ id: "4", winnerName: "Bart", loserName: "Louis", playedAt: "2026-10-04T12:00:00.000Z", winnerId: "b", loserId: "l" }),
    ]);
    assert.equal(rows[0]?.label, "Bart");
    assert.equal(rows[0]?.value, 2);
    assert.equal(rows.find((row) => row.label === "Tim")?.value, 2);
    assert.equal(rows.find((row) => row.label === "Louis")?.value, 2);
    assert.equal(rows[0]?.text, "2 tegenstanders");
  });

  it("filtert partijen op deze week, maand en dit jaar", () => {
    const now = new Date("2026-11-30T12:00:00.000Z");
    const matches = [
      match({ id: "week", winnerName: "Tim", loserName: "Bart", playedAt: "2026-11-30T12:00:00.000Z", winnerId: "t", loserId: "b" }),
      match({ id: "month", winnerName: "Tim", loserName: "Louis", playedAt: "2026-11-02T12:00:00.000Z", winnerId: "t", loserId: "l" }),
      match({ id: "year", winnerName: "Bart", loserName: "Louis", playedAt: "2026-01-15T12:00:00.000Z", winnerId: "b", loserId: "l" }),
      match({ id: "old", winnerName: "Tim", loserName: "Bart", playedAt: "2025-12-01T12:00:00.000Z", winnerId: "t", loserId: "b" }),
    ];
    assert.equal(inStatPeriod(matches[0]!.playedAt, "week", now), true);
    assert.equal(inStatPeriod(matches[1]!.playedAt, "week", now), false);
    assert.equal(pyramidStats([], matches, now, "week").played, 1);
    assert.equal(pyramidStats([], matches, now, "month").played, 2);
    assert.equal(pyramidStats([], matches, now, "year").played, 3);
    assert.equal(pyramidStats([], matches, now, "all").played, 4);
    assert.equal(pyramidStats([], matches, now, "week").timelineTitle, "Partijen per dag");
    assert.equal(pyramidStats([], matches, now, "week").months[0]?.label, "ma");
    assert.equal(pyramidStats([], matches, now, "week").months[0]?.value, 1);
  });

  it("toont de huidige naam uit de instellingen, niet de oude", () => {
    const stats = pyramidStats(
      [{ id: "t", name: "Timothy", stippen: 0 }],
      [match({ winnerName: "Tim", loserName: "Bart", playedAt: "2026-11-30T12:00:00.000Z", winnerId: "t", loserId: "b" })],
      new Date("2026-11-30T12:00:00.000Z"),
    );
    assert.equal(stats.wins[0]?.label, "Timothy");
  });

  it("laat vorige en volgende weken kiezen", () => {
    const now = new Date("2026-11-30T12:00:00.000Z");
    const previous = shiftStatPeriod(now, "week", -1);
    assert.equal(amsterdamDate(previous), "2026-11-23");
    const choices = periodChoices(
      [match({ winnerName: "Tim", loserName: "Bart", playedAt: "2026-01-15T12:00:00.000Z", winnerId: "t", loserId: "b" })],
      "month",
      now,
      now,
    );
    assert.equal(choices[0]?.value, "2026-01");
    assert.equal(choices.at(-1)?.value, "2026-11");
  });
});
