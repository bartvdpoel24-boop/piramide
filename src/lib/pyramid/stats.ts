import { amsterdamDate, fmtWhen, todayDayIndex } from "./format.ts";
import { resultName } from "./privacy.ts";
import type { Match } from "./types.ts";

export type LastResult = { date: string; line: string; id: string };

export type StatRow = { label: string; value: number; text: string };

export type PyramidStats = {
  months: StatRow[];
  wins: StatRow[];
  winShare: StatRow[];
  rates: StatRow[];
  stippen: StatRow[];
  streaks: StatRow[];
  rivals: StatRow[];
  variety: StatRow[];
  played: number;
  rateNote: string;
  timelineTitle: string;
};

export type StatPeriod = "all" | "week" | "month" | "year";

function shiftIso(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function inStatPeriod(playedAt: string, period: StatPeriod, now = new Date()) {
  if (period === "all") return true;
  const day = amsterdamDate(playedAt);
  const today = amsterdamDate(now);
  if (!day || !today) return false;
  if (period === "year") return day.slice(0, 4) === today.slice(0, 4);
  if (period === "month") return day.slice(0, 7) === today.slice(0, 7);
  const monday = shiftIso(today, -todayDayIndex(now));
  const sunday = shiftIso(monday, 6);
  return day >= monday && day <= sunday;
}

export function periodCursor(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1, 12));
}

export function periodValue(cursor: Date, period: Exclude<StatPeriod, "all">) {
  const day = amsterdamDate(cursor);
  if (period === "year") return day.slice(0, 4);
  if (period === "month") return day.slice(0, 7);
  return shiftIso(day, -todayDayIndex(cursor));
}

export function cursorFromPeriod(period: Exclude<StatPeriod, "all">, value: string) {
  if (period === "year") return periodCursor(`${value}-01-01`);
  if (period === "month") return periodCursor(`${value}-01`);
  return periodCursor(value);
}

export function shiftStatPeriod(cursor: Date, period: Exclude<StatPeriod, "all">, delta: -1 | 1) {
  const day = amsterdamDate(cursor);
  if (period === "week") return periodCursor(shiftIso(day, delta * 7));
  if (period === "year") return periodCursor(`${Number(day.slice(0, 4)) + delta}-01-01`);
  const [year, month] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + delta, 1, 12));
}

export function periodChoices(matches: Match[], period: Exclude<StatPeriod, "all">, cursor: Date, today = new Date()) {
  const days = matches.map((match) => amsterdamDate(match.playedAt)).filter(Boolean);
  const end = amsterdamDate(today);
  let start = days.reduce((earliest, day) => (day < earliest ? day : earliest), end);
  if (start > end) start = end;
  const options: { value: string; label: string }[] = [];
  if (period === "year") {
    for (let year = Number(start.slice(0, 4)); year <= Number(end.slice(0, 4)); year += 1) {
      options.push({ value: String(year), label: String(year) });
    }
  } else if (period === "month") {
    let key = start.slice(0, 7);
    const last = end.slice(0, 7);
    while (key <= last && options.length < 240) {
      options.push({ value: key, label: longMonth(key) });
      const [year, month] = key.split("-").map(Number);
      key = new Date(Date.UTC(year, month, 1, 12)).toISOString().slice(0, 7);
    }
  } else {
    let monday = shiftIso(start, -todayDayIndex(periodCursor(start)));
    const last = shiftIso(end, -todayDayIndex(periodCursor(end)));
    while (monday <= last && options.length < 600) {
      options.push({ value: monday, label: weekSpan(monday) });
      monday = shiftIso(monday, 7);
    }
  }
  const selected = periodValue(cursor, period);
  if (!options.some((option) => option.value === selected)) {
    const label = period === "year" ? selected : period === "month" ? longMonth(selected) : weekSpan(selected);
    options.push({ value: selected, label });
    options.sort((a, b) => a.value.localeCompare(b.value));
  }
  return options;
}

function longMonth(key: string) {
  return new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${key}-01T12:00:00Z`),
  );
}

function weekSpan(monday: string) {
  const sunday = shiftIso(monday, 6);
  const fmt = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "UTC" });
  const start = fmt.format(new Date(`${monday}T12:00:00Z`));
  const end = fmt.format(new Date(`${sunday}T12:00:00Z`));
  return `${start} – ${end} ${sunday.slice(0, 4)}`;
}

export function withCurrentNames(
  matches: Match[],
  players: { id?: string; name: string; anonymous?: boolean; anonymousResults?: boolean; anonNo?: number }[],
) {
  const book = new Map<string, string>();
  for (const player of players) {
    if (!player.id) continue;
    const name = resultName(player).trim();
    if (name) book.set(player.id, name);
  }
  if (book.size === 0) return matches;
  return matches.map((match) => applyNames(match, book));
}

function applyNames(match: Match, book: Map<string, string>): Match {
  const name = (id: string | null | undefined, fallback: string) => (id && book.get(id)) || fallback;
  return {
    ...match,
    winnerName: name(match.winnerId, match.winnerName),
    loserName: name(match.loserId, match.loserName),
    sides: match.sides?.map((side) => ({ ...side, name: name(side.id, side.name) })),
  };
}

function monthKey(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
  }).format(date);
  return parts.slice(0, 7);
}

function monthLabel(key: string) {
  const [year, month] = key.split("-");
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  return new Intl.DateTimeFormat("nl-NL", { month: "short", timeZone: "UTC" }).format(date);
}

function recentMonths(now = new Date(), count = 6) {
  const current = monthKey(now.toISOString());
  const [year, month] = current.split("-").map(Number);
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - i, 1));
    keys.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}

export function currentMonthLabel(now = new Date()) {
  const key = monthKey(now.toISOString());
  const [year, month] = key.split("-");
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  return new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

export function monthWinShare(
  matches: { winnerName: string; loserName: string; winnerScore: number; loserScore: number; playedAt: string }[],
  now = new Date(),
): StatRow[] {
  const current = monthKey(now.toISOString());
  const record = new Map<string, number>();
  for (const match of matches) {
    if (monthKey(match.playedAt) !== current) continue;
    if (match.winnerScore === match.loserScore) continue;
    const name = match.winnerName.trim();
    if (!name) continue;
    record.set(name, (record.get(name) ?? 0) + 1);
  }
  return [...record]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "nl"))
    .map(([label, value]) => ({ label, value, text: String(value) }));
}

export type HeadLine = { id: string; playedAt: string; left: number; right: number; note: string };

export function headToHead(matches: Match[], leftId: string, rightId: string) {
  const lines: HeadLine[] = [];
  let leftTotal = 0;
  let rightTotal = 0;
  const ordered = [...matches].sort(
    (a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime() || b.id.localeCompare(a.id),
  );
  for (const match of ordered) {
    const pair = pairScores(match, leftId, rightId);
    if (!pair) continue;
    lines.push({ id: match.id, playedAt: match.playedAt, left: pair.left, right: pair.right, note: match.note });
    leftTotal += pair.left;
    rightTotal += pair.right;
  }
  return { lines, leftTotal, rightTotal };
}

export function mostPlayedPairs(matches: Match[], limit = 10): StatRow[] {
  const pairs = new Map<string, { left: string; right: string; count: number }>();
  for (const match of matches) {
    const people = pairPeople(match);
    for (let i = 0; i < people.length; i += 1) {
      for (let j = i + 1; j < people.length; j += 1) {
        const a = people[i];
        const b = people[j];
        if (!a || !b || a.id === b.id) continue;
        const [left, right] = a.id < b.id ? [a, b] : [b, a];
        const key = `${left.id}\u0000${right.id}`;
        const row = pairs.get(key) ?? { left: left.name, right: right.name, count: 0 };
        row.left = left.name || row.left;
        row.right = right.name || row.right;
        row.count += 1;
        pairs.set(key, row);
      }
    }
  }
  return [...pairs.values()]
    .filter((row) => row.count > 0 && row.left && row.right)
    .sort((a, b) => b.count - a.count || a.left.localeCompare(b.left, "nl") || a.right.localeCompare(b.right, "nl"))
    .slice(0, limit)
    .map((row) => ({
      label: `${row.left} tegen ${row.right}`,
      value: row.count,
      text: row.count === 1 ? "1 partij" : `${row.count} partijen`,
    }));
}

export function mostDiverseOpponents(matches: Match[], limit = 8): StatRow[] {
  const faced = new Map<string, { name: string; opponents: Set<string> }>();
  for (const match of matches) {
    const people = pairPeople(match);
    for (const person of people) {
      const row = faced.get(person.id) ?? { name: person.name, opponents: new Set<string>() };
      row.name = person.name || row.name;
      for (const other of people) {
        if (other.id !== person.id) row.opponents.add(other.id);
      }
      faced.set(person.id, row);
    }
  }
  return [...faced.values()]
    .filter((row) => row.opponents.size > 0 && row.name)
    .sort((a, b) => b.opponents.size - a.opponents.size || a.name.localeCompare(b.name, "nl"))
    .slice(0, limit)
    .map((row) => ({
      label: row.name,
      value: row.opponents.size,
      text: row.opponents.size === 1 ? "1 tegenstander" : `${row.opponents.size} tegenstanders`,
    }));
}

function pairPeople(match: Match): { id: string; name: string }[] {
  if (match.sides && match.sides.length >= 2) {
    return match.sides.filter((side) => side.id).map((side) => ({ id: side.id, name: side.name }));
  }
  const people = [
    match.winnerId ? { id: match.winnerId, name: match.winnerName } : null,
    match.loserId ? { id: match.loserId, name: match.loserName } : null,
  ];
  return people.filter((person): person is { id: string; name: string } => Boolean(person));
}

function pairScores(match: Match, leftId: string, rightId: string) {
  if (match.sides && match.sides.length >= 2) {
    const left = match.sides.find((side) => side.id === leftId);
    const right = match.sides.find((side) => side.id === rightId);
    if (!left || !right) return null;
    return { left: left.score, right: right.score };
  }
  const ids = [match.winnerId, match.loserId];
  if (!ids.includes(leftId) || !ids.includes(rightId)) return null;
  return {
    left: match.winnerId === leftId ? match.winnerScore : match.loserScore,
    right: match.winnerId === rightId ? match.winnerScore : match.loserScore,
  };
}

export function playerResults(matches: Match[], playerId: string) {
  const ordered = [...matches].sort(
    (a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime() || b.id.localeCompare(a.id),
  );
  const lines: {
    id: string;
    playedAt: string;
    score: string;
    against: string;
    result: "win" | "loss" | "draw";
    mine: number;
    theirs: number;
  }[] = [];
  for (const match of ordered) {
    if (match.sides && match.sides.length > 2) {
      const mine = match.sides.find((side) => side.id === playerId);
      if (!mine) continue;
      const others = match.sides.filter((side) => side.id !== playerId);
      const best = Math.max(...match.sides.map((side) => side.score));
      const leaders = match.sides.filter((side) => side.score === best).length;
      const result = mine.score < best ? "loss" : leaders === 1 ? "win" : "draw";
      const theirs = Math.max(0, ...others.map((side) => side.score));
      lines.push({
        id: match.id,
        playedAt: match.playedAt,
        score: `${mine.score}–${theirs}`,
        against: others.map((side) => side.name).join(", "),
        result,
        mine: mine.score,
        theirs,
      });
      continue;
    }
    const mine = match.winnerId === playerId || match.loserId === playerId;
    if (!mine) continue;
    const opponent = match.winnerId === playerId ? match.loserName : match.winnerName;
    const mineScore = match.winnerId === playerId ? match.winnerScore : match.loserScore;
    const theirs = match.winnerId === playerId ? match.loserScore : match.winnerScore;
    const result = mineScore === theirs ? "draw" : mineScore > theirs ? "win" : "loss";
    lines.push({
      id: match.id,
      playedAt: match.playedAt,
      score: `${mineScore}–${theirs}`,
      against: opponent,
      result,
      mine: mineScore,
      theirs,
    });
  }
  return lines;
}

export function currentStreaks(matches: Match[]) {
  return walkStreaks(matches).current;
}

function matchOutcomes(match: Match): { id: string; name: string; outcome: "win" | "loss" | "draw" }[] {
  if (match.sides && match.sides.length > 2) {
    const best = Math.max(...match.sides.map((side) => side.score));
    const leaders = match.sides.filter((side) => side.score === best).length;
    const draw = leaders === match.sides.length;
    return match.sides
      .filter((side) => side.id)
      .map((side) => ({
        id: side.id,
        name: side.name,
        outcome: draw || (side.score === best && leaders > 1) ? "draw" : side.score === best ? "win" : "loss",
      }));
  }
  const draw = match.winnerScore === match.loserScore;
  return [
    { id: match.winnerId ?? "", name: match.winnerName, outcome: draw ? "draw" as const : "win" as const },
    { id: match.loserId ?? "", name: match.loserName, outcome: draw ? "draw" as const : "loss" as const },
  ].filter((side) => side.id);
}

function walkStreaks(matches: Match[]) {
  const ordered = matches
    .filter((match) => !Number.isNaN(new Date(match.playedAt).getTime()))
    .sort((a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime() || a.id.localeCompare(b.id));
  const current = new Map<string, number>();
  const best = new Map<string, { name: string; value: number }>();
  for (const match of ordered) {
    for (const side of matchOutcomes(match)) {
      const now = current.get(side.id) ?? 0;
      const next = side.outcome === "win" ? now + 1 : side.outcome === "loss" ? 0 : now;
      current.set(side.id, next);
      const prev = best.get(side.id);
      if (!prev || next > prev.value) best.set(side.id, { name: side.name, value: next });
      else best.set(side.id, { name: side.name, value: prev.value });
    }
  }
  return { current, best };
}

export function lastResults(matches: Match[]): Map<string, LastResult> {
  const found = new Map<string, { at: number; date: string; line: string; id: string }>();
  for (const match of matches) {
    const at = new Date(match.playedAt).getTime();
    if (Number.isNaN(at)) continue;
    const draw = match.sides && match.sides.length > 2
      ? match.sides.every((side) => side.score === match.sides![0]?.score)
      : match.winnerScore === match.loserScore;
    const sides = match.sides && match.sides.length > 2
      ? match.sides.map((side) => {
          const best = Math.max(...match.sides!.map((item) => item.score));
          const leaders = match.sides!.filter((item) => item.score === best).length;
          const won = !draw && side.score === best && leaders === 1;
          const line = won ? `${side.score} winst` : draw ? `${side.score} gelijk` : `${side.score} punten`;
          return { id: side.id, line };
        })
      : [
          { id: match.winnerId, line: draw ? `${match.winnerScore}–${match.loserScore} gelijk` : `${match.winnerScore}–${match.loserScore} winst` },
          { id: match.loserId, line: draw ? `${match.winnerScore}–${match.loserScore} gelijk` : `${match.loserScore}–${match.winnerScore} verlies` },
        ];
    for (const side of sides) {
      if (!side.id) continue;
      const prev = found.get(side.id);
      if (prev && prev.at >= at) continue;
      found.set(side.id, { at, date: fmtWhen(match.playedAt), line: side.line, id: match.id });
    }
  }
  return new Map([...found].map(([id, row]) => [id, { date: row.date, line: row.line, id: row.id }]));
}

export function pyramidStats(
  players: { id?: string; name: string; stippen: number; anonymous?: boolean; anonymousResults?: boolean; anonNo?: number }[],
  matches: Match[],
  now = new Date(),
  period: StatPeriod = "all",
): PyramidStats {
  const scoped = withCurrentNames(
    matches.filter((match) => inStatPeriod(match.playedAt, period, now)),
    players,
  );
  const byMonth = new Map<string, number>();
  const byDay = new Map<string, number>();
  const record = new Map<string, { wins: number; played: number }>();
  const touch = (name: string) => {
    const key = name.trim();
    if (!key) return null;
    const row = record.get(key) ?? { wins: 0, played: 0 };
    record.set(key, row);
    return row;
  };

  for (const match of scoped) {
    const key = monthKey(match.playedAt);
    if (key) byMonth.set(key, (byMonth.get(key) ?? 0) + 1);
    const day = amsterdamDate(match.playedAt);
    if (day) byDay.set(day, (byDay.get(day) ?? 0) + 1);
    if (match.sides && match.sides.length > 2) {
      const best = Math.max(...match.sides.map((side) => side.score));
      const leaders = match.sides.filter((side) => side.score === best).length;
      for (const side of match.sides) {
        const row = touch(side.name);
        if (!row) continue;
        row.played += 1;
        if (leaders === 1 && side.score === best) row.wins += 1;
      }
      continue;
    }
    const draw = match.winnerScore === match.loserScore;
    const winner = touch(match.winnerName);
    const loser = touch(match.loserName);
    if (winner) {
      winner.played += 1;
      if (!draw) winner.wins += 1;
    }
    if (loser) loser.played += 1;
  }

  const timeline = statTimeline(byMonth, byDay, period, now);

  const winShare = [...record]
    .filter(([, row]) => row.wins > 0)
    .sort((a, b) => b[1].wins - a[1].wins || a[0].localeCompare(b[0], "nl"))
    .map(([label, row]) => ({ label, value: row.wins, text: String(row.wins) }));

  const wins = winShare.slice(0, 8);

  const seasoned = [...record].filter(([, row]) => row.played >= 3);
  const pool = seasoned.length > 0 ? seasoned : [...record].filter(([, row]) => row.played > 0);
  const rates = pool
    .sort((a, b) => b[1].wins / b[1].played - a[1].wins / a[1].played || b[1].wins - a[1].wins || a[0].localeCompare(b[0], "nl"))
    .slice(0, 8)
    .map(([label, row]) => ({
      label,
      value: Math.round((row.wins / row.played) * 100),
      text: `${row.wins} van ${row.played}`,
    }));

  const stippen =
    period === "all"
      ? players
          .filter((player) => player.stippen > 0)
          .sort((a, b) => b.stippen - a.stippen || a.name.localeCompare(b.name, "nl"))
          .slice(0, 8)
          .map((player) => ({ label: player.name, value: player.stippen, text: String(player.stippen) }))
      : stippenInPeriod(scoped);

  const streaks = [...walkStreaks(scoped).best.values()]
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "nl"))
    .slice(0, 3)
    .map((row) => ({ label: row.name, value: row.value, text: `${row.value} op rij` }));

  const rivals = mostPlayedPairs(scoped);
  const variety = mostDiverseOpponents(scoped);

  return {
    months: timeline.rows,
    wins,
    winShare,
    rates,
    stippen,
    streaks,
    rivals,
    variety,
    played: scoped.length,
    rateNote: seasoned.length > 0 ? "Alleen wie minstens 3 partijen speelde." : "Nog te weinig partijen voor een eerlijke vergelijking.",
    timelineTitle: timeline.title,
  };
}

function stippenInPeriod(matches: Match[]): StatRow[] {
  const record = new Map<string, number>();
  for (const match of matches) {
    if (!match.stipAwarded) continue;
    const name = match.winnerName.trim();
    if (!name) continue;
    record.set(name, (record.get(name) ?? 0) + 1);
  }
  return [...record]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "nl"))
    .slice(0, 8)
    .map(([label, value]) => ({ label, value, text: String(value) }));
}

function statTimeline(
  byMonth: Map<string, number>,
  byDay: Map<string, number>,
  period: StatPeriod,
  now: Date,
): { title: string; rows: StatRow[] } {
  if (period === "week") {
    const monday = shiftIso(amsterdamDate(now), -todayDayIndex(now));
    const labels = ["ma", "di", "wo", "do", "vr", "za", "zo"];
    return {
      title: "Partijen per dag",
      rows: labels.map((label, index) => {
        const value = byDay.get(shiftIso(monday, index)) ?? 0;
        return { label, value, text: String(value) };
      }),
    };
  }
  if (period === "month") {
    const prefix = amsterdamDate(now).slice(0, 7);
    const [year, month] = prefix.split("-").map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const rows: StatRow[] = [];
    for (let day = 1; day <= days; day += 1) {
      const key = `${prefix}-${String(day).padStart(2, "0")}`;
      const value = byDay.get(key) ?? 0;
      if (value > 0) rows.push({ label: String(day), value, text: String(value) });
    }
    return { title: "Partijen per dag", rows };
  }
  if (period === "year") {
    const year = amsterdamDate(now).slice(0, 4);
    return {
      title: "Partijen per maand",
      rows: Array.from({ length: 12 }, (_, index) => {
        const key = `${year}-${String(index + 1).padStart(2, "0")}`;
        const value = byMonth.get(key) ?? 0;
        return { label: monthLabel(key), value, text: String(value) };
      }),
    };
  }
  return {
    title: "Partijen per maand",
    rows: recentMonths(now).map((key) => {
      const value = byMonth.get(key) ?? 0;
      return { label: monthLabel(key), value, text: String(value) };
    }),
  };
}
