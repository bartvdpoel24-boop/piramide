import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { memberMiddleware, optionalMember } from "./member-middleware";
import { newGuestToken } from "./guest";
import { overviewName, resultName } from "./privacy";
import { cleanName, friendlyResult, isOnWall, isPyramidAdmin, normalizeSlots, parkPlayer, reviseMatch, sameOutcome, scoreMatch, settleGroup } from "./rules";
import { challengeMail, cleanEmail } from "./email";
import { challengeWhen, playedAtFromDay, repairPlayedAt } from "./format";
import { monthWinShare } from "./stats";
import { noteForIndex, WALL } from "./roster";
import { asNoteColor } from "./notes";
import { normalizeInviteCode } from "./share";
import {
  CHALLENGE_RANGE,
  NOTE_COLORS,
  type Challenge,
  type HomeChallenge,
  type HomeMatch,
  type HomeSignup,
  type MatchSide,
  type InvitePreview,
  type LadderSnapshot,
  type LadderSummary,
  type Match,
  type NoteColor,
  type Player,
  type Slot,
} from "./types";

type Sql = Awaited<ReturnType<(typeof import("@/lib/db"))["getSql"]>>;

function readSides(value: unknown): MatchSide[] | undefined {
  if (value == null) return undefined;
  let raw = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  return raw.map((side) => {
    const row = side as Partial<MatchSide>;
    return {
      id: String(row.id ?? ""),
      name: String(row.name ?? ""),
      score: Number(row.score),
      rankBefore: Number(row.rankBefore),
      rankAfter: Number(row.rankAfter),
    };
  });
}

async function db() {
  const { getSql } = await import("@/lib/db");
  return getSql();
}

function iso(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function inviteCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

type PlayerRow = {
  id: string;
  user_id: string | null;
  display_name: string;
  rank: number;
  stippen: number;
  note_color: string;
  notify_email: string | null;
  active: boolean;
  anonymous: boolean;
  anonymous_results: boolean;
  anon_no: number | null;
  created_at: unknown;
};

async function loadPlayers(sql: Sql, ladderId: string, parked = false): Promise<Player[]> {
  const rows = await sql<PlayerRow>`
    select id, user_id, display_name, rank, stippen, note_color, notify_email, active, anonymous, anonymous_results, anon_no, created_at
    from ladder_players
    where ladder_id = ${ladderId}
      and (${parked}::boolean or active)
    order by rank
  `;
  const slots = await sql<{ player_id: string; day: number; start_min: number; end_min: number }>`
    select a.player_id, a.day, a.start_min, a.end_min
    from ladder_availability a
    join ladder_players p on p.id = a.player_id
    where p.ladder_id = ${ladderId}
    order by a.day, a.start_min
  `;
  const byPlayer = new Map<string, Slot[]>();
  for (const slot of slots) {
    const list = byPlayer.get(slot.player_id) ?? [];
    list.push({ day: Number(slot.day), startMin: Number(slot.start_min), endMin: Number(slot.end_min) });
    byPlayer.set(slot.player_id, list);
  }
  return rows.map((row) => ({
    id: row.id,
    name: row.display_name,
    rank: Number(row.rank),
    stippen: Number(row.stippen),
    note: asNoteColor(row.note_color),
    userId: row.user_id,
    email: row.notify_email ?? "",
    availability: byPlayer.get(row.id) ?? [],
    active: row.active !== false,
    anonymous: Boolean(row.anonymous),
    anonymousResults: Boolean(row.anonymous_results),
    anonNo: row.anon_no == null ? undefined : Number(row.anon_no),
    joinedAt: iso(row.created_at),
  }));
}

async function requireLadder(sql: Sql, userId: string, ladderId: string) {
  const ladders = await sql<{
    id: string;
    name: string;
    invite_code: string;
    challenge_range: number;
    owner_id: string;
  }>`select id, name, invite_code, challenge_range, owner_id from ladders where id = ${ladderId}`;
  const ladder = ladders[0];
  if (!ladder) throw new Error("Ladder niet gevonden.");
  const mine = await sql<{ id: string }>`
    select id from ladder_players where ladder_id = ${ladderId} and user_id = ${userId}
  `;
  const amOwner = ladder.owner_id === userId;
  if (!mine[0] && !amOwner) throw new Error("Je zit niet op deze ladder.");
  return {
    ladder,
    meId: mine[0]?.id ?? null,
    amOwner,
    range: Number(ladder.challenge_range) || CHALLENGE_RANGE,
  };
}

async function lapseChallenges(sql: Sql, ladderId?: string) {
  if (ladderId) {
    await sql`
      update ladder_challenges
      set status = 'expired'
      where ladder_id = ${ladderId}
        and status in ('open', 'accepted')
        and coalesce(play_on, (created_at at time zone 'Europe/Amsterdam')::date)
            <= ((now() at time zone 'Europe/Amsterdam')::date - 5)
    `;
    return;
  }
  await sql`
    update ladder_challenges
    set status = 'expired'
    where status in ('open', 'accepted')
      and coalesce(play_on, (created_at at time zone 'Europe/Amsterdam')::date)
          <= ((now() at time zone 'Europe/Amsterdam')::date - 5)
  `;
}

function asKind(value: string | null): "challenge" | "invite" | "friendly" {
  if (value === "invite") return "invite";
  if (value === "friendly") return "friendly";
  return "challenge";
}

function asDay(value: unknown) {
  if (value == null || value === "") return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

async function snapshot(sql: Sql, userId: string, ladderId: string): Promise<LadderSnapshot> {
  await lapseChallenges(sql, ladderId);
  const access = await requireLadder(sql, userId, ladderId);
  const players = await loadPlayers(sql, ladderId, true);
  const challenges = await sql<{
    id: string;
    challenger_id: string;
    defender_id: string;
    status: Challenge["status"];
    kind: string | null;
    proposed_day: number | null;
    proposed_start_min: number | null;
    message: string;
    created_at: unknown;
    play_on: unknown;
  }>`
    select id, challenger_id, defender_id, status, kind, proposed_day, proposed_start_min, message, created_at, play_on
    from ladder_challenges
    where ladder_id = ${ladderId}
    order by created_at desc
    limit 80
  `;
  const matches = await sql<{
    id: string;
    winner_id: string | null;
    loser_id: string | null;
    winner_name: string;
    loser_name: string;
    winner_score: number;
    loser_score: number;
    winner_rank_before: number;
    loser_rank_before: number;
    swapped: boolean;
    stip_awarded: boolean;
    played_at: unknown;
    created_at: unknown;
    note: string;
    challenge_id: string | null;
    tournament_id: string | null;
    sides: unknown;
    recorded_by: string;
  }>`
    select id, winner_id, loser_id, winner_name, loser_name, winner_score, loser_score,
           winner_rank_before, loser_rank_before, swapped, stip_awarded, played_at, created_at, note, challenge_id, tournament_id, sides, recorded_by
    from ladder_matches
    where ladder_id = ${ladderId}
    order by played_at desc, created_at desc
  `;
  const tournaments = await sql<{ id: string; name: string; created_at: unknown }>`
    select id, name, created_at from tournaments where ladder_id = ${ladderId} order by created_at desc
  `;
  const members = await sql<{ tournament_id: string; player_id: string }>`
    select tp.tournament_id, tp.player_id
    from tournament_players tp
    join tournaments t on t.id = tp.tournament_id
    where t.ladder_id = ${ladderId}
  `;
  const playersByTournament = new Map<string, string[]>();
  for (const member of members) {
    const list = playersByTournament.get(member.tournament_id) ?? [];
    list.push(member.player_id);
    playersByTournament.set(member.tournament_id, list);
  }
  return {
    id: access.ladder.id,
    name: access.ladder.name,
    inviteCode: access.ladder.invite_code,
    challengeRange: access.range,
    amOwner: access.amOwner,
    meId: access.meId,
    players: players.map((player) => (player.id === access.meId ? player : { ...player, email: "" })),
    challenges: challenges.map((row) => ({
      id: row.id,
      challengerId: row.challenger_id,
      defenderId: row.defender_id,
      status: row.status,
      kind: asKind(row.kind),
      proposedDay: row.proposed_day == null ? null : Number(row.proposed_day),
      proposedStartMin: row.proposed_start_min == null ? null : Number(row.proposed_start_min),
      playOn: asDay(row.play_on),
      message: row.message,
      createdAt: iso(row.created_at),
    })),
    matches: matches.map((row) => ({
      id: row.id,
      winnerId: row.winner_id,
      loserId: row.loser_id,
      winnerName: row.winner_name,
      loserName: row.loser_name,
      winnerScore: Number(row.winner_score),
      loserScore: Number(row.loser_score),
      winnerRankBefore: Number(row.winner_rank_before),
      loserRankBefore: Number(row.loser_rank_before),
      swapped: Boolean(row.swapped),
      stipAwarded: Boolean(row.stip_awarded),
      playedAt: repairPlayedAt(iso(row.played_at), iso(row.created_at)),
      createdAt: iso(row.created_at),
      recordedBy: row.recorded_by,
      note: row.note,
      challengeId: row.challenge_id,
      tournamentId: row.tournament_id,
      sides: readSides(row.sides),
    })),
    tournaments: tournaments.map((row) => ({
      id: row.id,
      name: row.name,
      createdAt: iso(row.created_at),
      playerIds: playersByTournament.get(row.id) ?? [],
    })),
  };
}

async function swapRanks(sql: Sql, ladderId: string, aId: string, aRank: number, bId: string, bRank: number) {
  await sql`
    update ladder_players set rank = -rank
    where ladder_id = ${ladderId} and id in (${aId}, ${bId})
  `;
  await sql`update ladder_players set rank = ${bRank} where id = ${aId} and ladder_id = ${ladderId}`;
  await sql`update ladder_players set rank = ${aRank} where id = ${bId} and ladder_id = ${ladderId}`;
}

export const listMyLadders = createServerFn({ method: "GET" })
  .middleware([memberMiddleware])
  .handler(async ({ context }): Promise<{ ladders: LadderSummary[]; canJoin: boolean }> => {
    const sql = await db();
    const rows = await sql<{
      id: string;
      name: string;
      invite_code: string;
      my_rank: number | null;
      my_name: string | null;
      king_name: string | null;
      king_anonymous: boolean | null;
      king_anon_no: number | null;
      me_active: boolean | null;
      player_count: number;
      open_challenges: number;
    }>`
      select l.id, l.name, l.invite_code,
        me.rank as my_rank,
        me.display_name as my_name,
        me.active as me_active,
        king.display_name as king_name,
        king.anonymous as king_anonymous,
        king.anon_no as king_anon_no,
        (select count(*) from ladder_players p where p.ladder_id = l.id and p.active) as player_count,
        (select count(*) from ladder_challenges c
          where c.ladder_id = l.id and c.status in ('open', 'accepted')) as open_challenges
      from ladders l
      left join ladder_players me on me.ladder_id = l.id and me.user_id = ${context.userId}
      left join ladder_players king on king.ladder_id = l.id and king.rank = 1
      where l.owner_id = ${context.userId} or me.id is not null
      order by l.created_at desc
    `;
    const participating = rows.some((row) => row.my_name != null);
    const others = await sql<{ n: number }>`
      select count(*)::int as n
      from ladders l
      where l.owner_id <> ${context.userId}
        and not exists (
          select 1 from ladder_players p
          where p.ladder_id = l.id and p.user_id = ${context.userId}
        )
    `;
    return {
      ladders: rows.map((row) => ({
        id: row.id,
        name: row.name,
        inviteCode: row.invite_code,
        myRank: row.me_active && row.my_rank != null ? Number(row.my_rank) : null,
        myName: row.my_name,
        kingName: row.king_name
          ? overviewName({ name: row.king_name, anonymous: Boolean(row.king_anonymous), anonNo: row.king_anon_no ?? undefined })
          : null,
        playerCount: Number(row.player_count),
        openChallenges: Number(row.open_challenges),
      })),
      canJoin: !participating || Number(others[0]?.n ?? 0) > 0,
    };
  });

export const homeFeed = createServerFn({ method: "GET" })
  .middleware([memberMiddleware])
  .handler(async ({ context }): Promise<{ challenges: HomeChallenge[]; matches: HomeMatch[]; signups: HomeSignup[]; monthWins: { label: string; value: number; text: string }[] }> => {
    const sql = await db();
    await lapseChallenges(sql);
    const challenges = await sql<{
      id: string;
      ladder_id: string;
      ladder_name: string;
      challenger_name: string;
      defender_name: string;
      challenger_anonymous: boolean;
      challenger_anon_no: number | null;
      defender_anonymous: boolean;
      defender_anon_no: number | null;
      status: HomeChallenge["status"];
      kind: string | null;
      created_at: unknown;
    }>`
      select c.id, c.ladder_id, l.name as ladder_name,
        ch.display_name as challenger_name, df.display_name as defender_name,
        ch.anonymous as challenger_anonymous, ch.anon_no as challenger_anon_no,
        df.anonymous as defender_anonymous, df.anon_no as defender_anon_no,
        c.status, c.kind, c.created_at
      from ladder_challenges c
      join ladders l on l.id = c.ladder_id
      join ladder_players ch on ch.id = c.challenger_id
      join ladder_players df on df.id = c.defender_id
      where c.status in ('open', 'accepted')
        and (
          l.owner_id = ${context.userId}
          or exists (
            select 1 from ladder_players p
            where p.ladder_id = l.id and p.user_id = ${context.userId}
          )
        )
      order by c.created_at desc
      limit 20
    `;
    const matches = await sql<{
      id: string;
      ladder_id: string;
      ladder_name: string;
      winner_name: string;
      loser_name: string;
      winner_anonymous: boolean | null;
      winner_results: boolean | null;
      winner_anon_no: number | null;
      loser_anonymous: boolean | null;
      loser_results: boolean | null;
      loser_anon_no: number | null;
      winner_score: number;
      loser_score: number;
      winner_rank_before: number;
      loser_rank_before: number;
      swapped: boolean;
      stip_awarded: boolean;
      played_at: unknown;
      sides: unknown;
    }>`
      select m.id, m.ladder_id, l.name as ladder_name,
        coalesce(w.display_name, m.winner_name) as winner_name,
        coalesce(lo.display_name, m.loser_name) as loser_name,
        w.anonymous as winner_anonymous, w.anonymous_results as winner_results, w.anon_no as winner_anon_no,
        lo.anonymous as loser_anonymous, lo.anonymous_results as loser_results, lo.anon_no as loser_anon_no,
        m.winner_score, m.loser_score,
        m.winner_rank_before, m.loser_rank_before, m.swapped, m.stip_awarded, m.played_at, m.sides
      from ladder_matches m
      join ladders l on l.id = m.ladder_id
      left join ladder_players w on w.id = m.winner_id
      left join ladder_players lo on lo.id = m.loser_id
      where m.tournament_id is null
        and (
          l.owner_id = ${context.userId}
          or exists (
            select 1 from ladder_players p
            where p.ladder_id = l.id and p.user_id = ${context.userId}
          )
        )
      order by m.played_at desc, m.created_at desc
      limit 4
    `;
    const signups = await sql<{
      id: string;
      ladder_id: string;
      ladder_name: string;
      display_name: string;
      anonymous: boolean;
      anon_no: number | null;
      created_at: unknown;
    }>`
      select p.id, p.ladder_id, l.name as ladder_name,
        p.display_name, p.anonymous, p.anon_no, p.created_at
      from ladder_players p
      join ladders l on l.id = p.ladder_id
      join (
        select ladder_id, min(created_at) as started
        from ladder_players
        group by ladder_id
      ) firsts on firsts.ladder_id = p.ladder_id
      where p.active
        and p.created_at > firsts.started + interval '2 minutes'
        and p.created_at > now() - interval '30 days'
        and (
          l.owner_id = ${context.userId}
          or exists (
            select 1 from ladder_players me
            where me.ladder_id = l.id and me.user_id = ${context.userId}
          )
        )
      order by p.created_at desc
      limit 8
    `;
    const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    const monthMatches = await sql<{
      winner_name: string;
      loser_name: string;
      winner_anonymous: boolean | null;
      winner_results: boolean | null;
      winner_anon_no: number | null;
      loser_anonymous: boolean | null;
      loser_results: boolean | null;
      loser_anon_no: number | null;
      winner_score: number;
      loser_score: number;
      played_at: unknown;
    }>`
      select coalesce(w.display_name, m.winner_name) as winner_name,
        coalesce(lo.display_name, m.loser_name) as loser_name,
        w.anonymous as winner_anonymous, w.anonymous_results as winner_results, w.anon_no as winner_anon_no,
        lo.anonymous as loser_anonymous, lo.anonymous_results as loser_results, lo.anon_no as loser_anon_no,
        m.winner_score, m.loser_score, m.played_at
      from ladder_matches m
      join ladders l on l.id = m.ladder_id
      left join ladder_players w on w.id = m.winner_id
      left join ladder_players lo on lo.id = m.loser_id
      where m.played_at >= ${since}
        and m.tournament_id is null
        and (
          l.owner_id = ${context.userId}
          or exists (
            select 1 from ladder_players p
            where p.ladder_id = l.id and p.user_id = ${context.userId}
          )
        )
    `;
    return {
      challenges: challenges.map((row) => ({
        id: row.id,
        ladderId: row.ladder_id,
        ladderName: row.ladder_name,
        challengerName: overviewName({
          name: row.challenger_name,
          anonymous: Boolean(row.challenger_anonymous),
          anonNo: row.challenger_anon_no ?? undefined,
        }),
        defenderName: overviewName({
          name: row.defender_name,
          anonymous: Boolean(row.defender_anonymous),
          anonNo: row.defender_anon_no ?? undefined,
        }),
        status: row.status,
        kind: asKind(row.kind),
        createdAt: iso(row.created_at),
      })),
      matches: matches.map((row) => ({
        id: row.id,
        ladderId: row.ladder_id,
        ladderName: row.ladder_name,
        winnerName: resultName({
          name: row.winner_name,
          anonymous: Boolean(row.winner_anonymous),
          anonymousResults: Boolean(row.winner_results),
          anonNo: row.winner_anon_no ?? undefined,
        }),
        loserName: resultName({
          name: row.loser_name,
          anonymous: Boolean(row.loser_anonymous),
          anonymousResults: Boolean(row.loser_results),
          anonNo: row.loser_anon_no ?? undefined,
        }),
        winnerScore: Number(row.winner_score),
        loserScore: Number(row.loser_score),
        winnerRankBefore: Number(row.winner_rank_before),
        loserRankBefore: Number(row.loser_rank_before),
        swapped: Boolean(row.swapped),
        stipAwarded: Boolean(row.stip_awarded),
        playedAt: iso(row.played_at),
        sides: readSides(row.sides),
      })),
      signups: signups.map((row) => ({
        id: row.id,
        ladderId: row.ladder_id,
        ladderName: row.ladder_name,
        name: overviewName({
          name: row.display_name,
          anonymous: Boolean(row.anonymous),
          anonNo: row.anon_no ?? undefined,
        }),
        joinedAt: iso(row.created_at),
      })),
      monthWins: monthWinShare(
        monthMatches.map((row) => ({
          winnerName: resultName({
            name: row.winner_name,
            anonymous: Boolean(row.winner_anonymous),
            anonymousResults: Boolean(row.winner_results),
            anonNo: row.winner_anon_no ?? undefined,
          }),
          loserName: resultName({
            name: row.loser_name,
            anonymous: Boolean(row.loser_anonymous),
            anonymousResults: Boolean(row.loser_results),
            anonNo: row.loser_anon_no ?? undefined,
          }),
          winnerScore: Number(row.winner_score),
          loserScore: Number(row.loser_score),
          playedAt: iso(row.played_at),
        })),
      ),
    };
  });

const createInput = (input: {
  name: string;
  importWall: boolean;
  claimName: string;
}) => {
  const name = cleanName(input?.name ?? "");
  if (name.length > 40) throw new Error("Kies een kortere naam voor de piramide.");
  const claimName = cleanName(input?.claimName ?? "");
  return { name, importWall: Boolean(input?.importWall), claimName };
};

export const createLadder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(createInput)
  .handler(async ({ context, data }) => {
    const sql = await db();
    const ladderId = crypto.randomUUID();
    let code = inviteCode();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const existing = await sql<{ id: string }>`select id from ladders where invite_code = ${code}`;
      if (!existing[0]) break;
      code = inviteCode();
    }
    await sql`
      insert into ladders (id, name, invite_code, challenge_range, owner_id)
      values (${ladderId}, ${data.name}, ${code}, ${CHALLENGE_RANGE}, ${context.userId})
    `;
    if (data.importWall) {
      const claim = WALL.find((person) => person.name.toLowerCase() === data.claimName.toLowerCase());
      for (const [index, person] of WALL.entries()) {
        const id = crypto.randomUUID();
        const linked = claim?.id === person.id;
        await sql`
          insert into ladder_players (id, ladder_id, user_id, display_name, rank, stippen, note_color, anon_no)
          values (
            ${id}, ${ladderId}, ${linked ? context.userId : null}, ${person.name},
            ${index + 1}, 0, ${person.note}, ${index + 1}
          )
        `;
      }
      if (!claim) {
        await sql`
          insert into ladder_players (id, ladder_id, user_id, display_name, rank, stippen, note_color, anon_no)
          values (
            ${crypto.randomUUID()}, ${ladderId}, ${context.userId}, ${data.claimName},
            ${WALL.length + 1}, 0, ${noteForIndex(WALL.length)}, ${WALL.length + 1}
          )
        `;
      }
    } else {
      await sql`
        insert into ladder_players (id, ladder_id, user_id, display_name, rank, stippen, note_color, anon_no)
        values (
          ${crypto.randomUUID()}, ${ladderId}, ${context.userId}, ${data.claimName},
          1, 0, 'sky', 1
        )
      `;
    }
    return { id: ladderId };
  });

export const peekInvite = createServerFn({ method: "GET" })
  .validator((input: string | { code?: string; playerId?: string }) => {
    const raw = typeof input === "string" ? input : input?.code;
    const playerId = typeof input === "string" ? "" : String(input?.playerId ?? "").trim();
    if (playerId.length > 80) throw new Error("Briefje niet gevonden.");
    return { code: normalizeInviteCode(raw ?? ""), playerId };
  })
  .handler(async ({ data }): Promise<
    | { found: false }
    | { found: true; name: string; seat: { id: string; name: string; claimed: boolean } | null }
  > => {
    const { assertSameSiteRequest } = await import("@/lib/auth/isolation.server");
    assertSameSiteRequest();
    const sql = await db();
    const ladders = await sql<{ id: string; name: string }>`
      select id, name from ladders where invite_code = ${data.code}
    `;
    const ladder = ladders[0];
    if (!ladder) return { found: false };
    if (!data.playerId) return { found: true, name: ladder.name, seat: null };
    const seats = await sql<{ id: string; display_name: string; user_id: string | null }>`
      select id, display_name, user_id from ladder_players
      where id = ${data.playerId} and ladder_id = ${ladder.id}
    `;
    const seat = seats[0];
    return {
      found: true,
      name: ladder.name,
      seat: seat ? { id: seat.id, name: seat.display_name, claimed: Boolean(seat.user_id) } : null,
    };
  });

export const previewInvite = createServerFn({ method: "POST" })
  .middleware([optionalMember])
  .validator((code: string) => normalizeInviteCode(code))
  .handler(async ({ context, data: code }): Promise<InvitePreview> => {
    const sql = await db();
    const ladders = await sql<{ id: string; name: string }>`
      select id, name from ladders where invite_code = ${code}
    `;
    const ladder = ladders[0];
    if (!ladder) throw new Error("Geen piramide met die code.");
    const players = await sql<{
      id: string;
      display_name: string;
      rank: number;
      user_id: string | null;
      anonymous: boolean;
      anon_no: number | null;
    }>`
      select id, display_name, rank, user_id, anonymous, anon_no
      from ladder_players where ladder_id = ${ladder.id} order by rank
    `;
    return {
      id: ladder.id,
      name: ladder.name,
      playerCount: players.length,
      alreadyIn: Boolean(context.userId && players.some((player) => player.user_id === context.userId)),
      players: players.map((player) => ({
        id: player.id,
        name: overviewName({ name: player.display_name, anonymous: Boolean(player.anonymous), anonNo: player.anon_no ?? undefined }),
        rank: Number(player.rank),
        claimed: Boolean(player.user_id),
      })),
    };
  });

export const joinLadder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { code: string; playerId: string | null; name: string }) => {
    const code = normalizeInviteCode(input?.code ?? "");
    const playerId = input?.playerId ? String(input.playerId) : null;
    const name = playerId ? "" : cleanName(input?.name ?? "");
    return { code, playerId, name };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const ladders = await sql<{ id: string }>`select id from ladders where invite_code = ${data.code}`;
    const ladder = ladders[0];
    if (!ladder) throw new Error("Geen piramide met die code.");
    const existing = await sql<{ id: string }>`
      select id from ladder_players where ladder_id = ${ladder.id} and user_id = ${context.userId}
    `;
    if (existing[0]) return { id: ladder.id };
    if (data.playerId) {
      const updated = await sql<{ id: string }>`
        update ladder_players set user_id = ${context.userId}
        where id = ${data.playerId} and ladder_id = ${ladder.id} and user_id is null
        returning id
      `;
      if (!updated[0]) throw new Error("Die naam is al gekoppeld. Kies een andere.");
      return { id: ladder.id };
    }
    const counts = await sql<{ max_rank: number | null }>`
      select max(rank) as max_rank from ladder_players where ladder_id = ${ladder.id} and active
    `;
    const rank = Number(counts[0]?.max_rank ?? 0) + 1;
    await sql`
      insert into ladder_players (id, ladder_id, user_id, display_name, rank, stippen, note_color, anon_no)
      values (
        ${crypto.randomUUID()}, ${ladder.id}, ${context.userId}, ${data.name},
        ${rank}, 0, ${noteForIndex(rank)},
        (select coalesce(max(anon_no), 0) + 1 from ladder_players where ladder_id = ${ladder.id})
      )
    `;
    return { id: ladder.id };
  });

export const joinAsGuest = createServerFn({ method: "POST" })
  .validator((input: { code: string; playerId: string | null; name: string; token?: string }) => {
    const code = normalizeInviteCode(input?.code ?? "");
    const playerId = input?.playerId ? String(input.playerId) : null;
    const name = playerId ? "" : cleanName(input?.name ?? "");
    const token = String(input?.token ?? "").trim();
    return { code, playerId, name, token: /^[a-f0-9]{64}$/.test(token) ? token : "" };
  })
  .handler(async ({ data }) => {
    const { assertSameSiteRequest } = await import("@/lib/auth/isolation.server");
    assertSameSiteRequest();
    const sql = await db();
    const ladders = await sql<{ id: string }>`select id from ladders where invite_code = ${data.code}`;
    const ladder = ladders[0];
    if (!ladder) throw new Error("Geen piramide met die code.");
    const known = data.token
      ? await sql<{ user_id: string | null }>`
          select user_id from ladder_players where guest_token = ${data.token} and user_id like 'guest:%' limit 1
        `
      : [];
    const userId = known[0]?.user_id || `guest:${crypto.randomUUID()}`;
    const existing = await sql<{ guest_token: string | null }>`
      select guest_token from ladder_players where ladder_id = ${ladder.id} and user_id = ${userId} limit 1
    `;
    if (existing[0]) {
      const token = existing[0].guest_token || newGuestToken();
      if (!existing[0].guest_token) {
        await sql`update ladder_players set guest_token = ${token} where ladder_id = ${ladder.id} and user_id = ${userId}`;
      }
      return { id: ladder.id, token };
    }
    const token = newGuestToken();
    if (data.playerId) {
      const updated = await sql<{ id: string }>`
        update ladder_players
        set user_id = ${userId}, guest_token = ${token}
        where id = ${data.playerId} and ladder_id = ${ladder.id} and user_id is null
        returning id
      `;
      if (!updated[0]) throw new Error("Die naam is al gekoppeld. Kies een andere.");
      return { id: ladder.id, token };
    }
    const counts = await sql<{ max_rank: number | null }>`
      select max(rank) as max_rank from ladder_players where ladder_id = ${ladder.id} and active
    `;
    const rank = Number(counts[0]?.max_rank ?? 0) + 1;
    await sql`
      insert into ladder_players (id, ladder_id, user_id, display_name, rank, stippen, note_color, anon_no, guest_token)
      values (
        ${crypto.randomUUID()}, ${ladder.id}, ${userId}, ${data.name},
        ${rank}, 0, ${noteForIndex(rank)},
        (select coalesce(max(anon_no), 0) + 1 from ladder_players where ladder_id = ${ladder.id}),
        ${token}
      )
    `;
    return { id: ladder.id, token };
  });

export const getLadder = createServerFn({ method: "GET" })
  .middleware([memberMiddleware])
  .validator((id: string) => {
    if (typeof id !== "string" || id.length < 8) throw new Error("Ladder niet gevonden.");
    return id;
  })
  .handler(async ({ context, data: id }) => {
    const sql = await db();
    return snapshot(sql, context.userId, id);
  });

export const setAvailability = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; slots: Slot[] }) => {
    if (!input?.ladderId) throw new Error("Ladder ontbreekt.");
    const slots = Array.isArray(input.slots) ? input.slots : [];
    return { ladderId: String(input.ladderId), slots: normalizeSlots(slots) };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    if (!access.meId) throw new Error("Koppel eerst je naam aan de ladder.");
    await sql`delete from ladder_availability where player_id = ${access.meId}`;
    for (const slot of data.slots) {
      await sql`
        insert into ladder_availability (id, player_id, day, start_min, end_min)
        values (${crypto.randomUUID()}, ${access.meId}, ${slot.day}, ${slot.startMin}, ${slot.endMin})
      `;
    }
    return { ok: true };
  });

export const setNotifyEmail = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; email?: string }) => {
    if (!input?.ladderId) throw new Error("Ladder ontbreekt.");
    return { ladderId: String(input.ladderId), email: cleanEmail(String(input.email ?? "")) };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    if (!access.meId) throw new Error("Koppel eerst je naam aan de ladder.");
    await sql`update ladder_players set notify_email = ${data.email} where id = ${access.meId}`;
    return { ok: true };
  });

export const setNoteColor = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; color?: string }) => {
    if (!input?.ladderId) throw new Error("Ladder ontbreekt.");
    const color = asNoteColor(String(input.color ?? ""));
    if (!NOTE_COLORS.includes(color) || color !== input.color) throw new Error("Die kleur kennen we niet.");
    return { ladderId: String(input.ladderId), color };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    if (!access.meId) throw new Error("Koppel eerst je naam aan de ladder.");
    await sql`update ladder_players set note_color = ${data.color} where id = ${access.meId}`;
    return { ok: true };
  });

export const sendChallengeNotice = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator(
    (input: { to?: string; challenger?: string; ladder?: string; when?: string; message?: string; free?: boolean }) => {
      const to = cleanEmail(String(input?.to ?? ""));
      if (!to) throw new Error("Er is geen e-mailadres.");
      return {
        to,
        challenger: String(input?.challenger ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "Iemand",
        ladder: String(input?.ladder ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "Piramide",
        when: String(input?.when ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
        message: String(input?.message ?? "").trim().slice(0, 140),
        free: Boolean(input?.free),
      };
    },
  )
  .handler(async ({ data }) => {
    const { deliverChallengeMail } = await import("./email.server");
    const mailed = await deliverChallengeMail(challengeMail(data));
    return { mailed, notify: true };
  });

export const createChallenge = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator(
    (input: {
      ladderId: string;
      defenderId: string;
      day: number | null;
      startMin: number | null;
      message: string;
      kind?: string;
      playOn?: string | null;
    }) => {
      if (!input?.ladderId || !input.defenderId) throw new Error("Kies wie je uitdaagt.");
      const day = input.day == null ? null : Number(input.day);
      const startMin = input.startMin == null ? null : Number(input.startMin);
      if ((day == null) !== (startMin == null)) throw new Error("Dag en tijd horen bij elkaar.");
      const kind = input.kind === "invite" ? "invite" : input.kind === "friendly" ? "friendly" : "challenge";
      return {
        ladderId: String(input.ladderId),
        defenderId: String(input.defenderId),
        day,
        startMin,
        message: String(input.message ?? "").slice(0, 140),
        kind,
        playOn: typeof input.playOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.playOn) ? input.playOn : null,
      };
    },
  )
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    if (!access.meId) throw new Error("Koppel eerst je naam aan de ladder.");
    const players = await loadPlayers(sql, data.ladderId);
    const me = players.find((player) => player.id === access.meId);
    const defender = players.find((player) => player.id === data.defenderId);
    if (!me || !defender) throw new Error("Speler niet gevonden.");
    if (me.id === defender.id) throw new Error("Je kunt jezelf niet uitdagen.");
    if (!isOnWall(me) || !isOnWall(defender)) throw new Error("Die speler hangt niet op de piramide.");
    await lapseChallenges(sql, data.ladderId);
    const pending = await sql<{ id: string }>`
      select id from ladder_challenges
      where ladder_id = ${data.ladderId}
        and status in ('open', 'accepted')
        and (
          (challenger_id = ${me.id} and defender_id = ${defender.id})
          or (challenger_id = ${defender.id} and defender_id = ${me.id})
        )
    `;
    if (pending[0]) throw new Error("Er staat al een open uitdaging tussen jullie.");
    await sql`
      insert into ladder_challenges (
        id, ladder_id, challenger_id, defender_id, status, kind, proposed_day, proposed_start_min, play_on, message, created_by
      ) values (
        ${crypto.randomUUID()}, ${data.ladderId}, ${me.id}, ${defender.id}, 'open', ${data.kind},
        ${data.day}, ${data.startMin}, ${data.playOn}, ${data.message}, ${context.userId}
      )
    `;
    let mailed = false;
    if ((data.kind === "challenge" || data.kind === "friendly") && defender.email) {
      const mail = challengeMail({
        to: defender.email,
        challenger: overviewName(me),
        ladder: access.ladder.name,
        when: challengeWhen({
          proposedDay: data.day,
          proposedStartMin: data.startMin,
          playOn: data.playOn,
        }),
        message: data.message,
        free: data.kind === "friendly",
      });
      const { deliverChallengeMail } = await import("./email.server");
      mailed = await deliverChallengeMail(mail);
    }
    return { ok: true, mailed, notify: Boolean(defender.email) };
  });

export const respondChallenge = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; challengeId: string; action: "accept" | "decline" | "cancel" }) => {
    if (!input?.ladderId || !input.challengeId) throw new Error("Uitdaging ontbreekt.");
    if (input.action !== "accept" && input.action !== "decline" && input.action !== "cancel") {
      throw new Error("Onbekende actie.");
    }
    return input;
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    await lapseChallenges(sql, data.ladderId);
    const rows = await sql<{
      id: string;
      challenger_id: string;
      defender_id: string;
      status: string;
    }>`
      select id, challenger_id, defender_id, status
      from ladder_challenges
      where id = ${data.challengeId} and ladder_id = ${data.ladderId}
    `;
    const challenge = rows[0];
    if (!challenge) throw new Error("Uitdaging niet gevonden.");
    if (challenge.status === "expired") throw new Error("Deze uitdaging is vervallen.");
    const players = await loadPlayers(sql, data.ladderId);
    const challenger = players.find((player) => player.id === challenge.challenger_id);
    const defender = players.find((player) => player.id === challenge.defender_id);
    const isChallenger = challenger?.userId === context.userId;
    const isDefender = defender?.userId === context.userId;
    if (data.action === "cancel") {
      if (!isChallenger && !access.amOwner) throw new Error("Alleen de uitdager kan intrekken.");
      if (challenge.status !== "open" && challenge.status !== "accepted") {
        throw new Error("Deze uitdaging is al afgerond.");
      }
    } else {
      if (!isDefender) throw new Error("Je kunt alleen een uitdaging accepteren of afwijzen die voor jou is.");
      if (challenge.status !== "open") throw new Error("Deze uitdaging is al beantwoord.");
    }
    const status = data.action === "accept" ? "accepted" : data.action === "decline" ? "declined" : "cancelled";
    await sql`update ladder_challenges set status = ${status} where id = ${challenge.id}`;
    return { ok: true };
  });

export const recordResult = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator(
    (input: {
      ladderId: string;
      leftId: string;
      rightId: string;
      leftScore: number;
      rightScore: number;
      note: string;
      challengeId?: string | null;
      playedOn?: string | null;
      playedTime?: string | null;
    }) => {
      if (!input?.ladderId || !input.leftId || !input.rightId) throw new Error("Kies beide spelers.");
      return {
        ladderId: String(input.ladderId),
        leftId: String(input.leftId),
        rightId: String(input.rightId),
        leftScore: Number(input.leftScore),
        rightScore: Number(input.rightScore),
        note: String(input.note ?? "").slice(0, 140),
        challengeId: input.challengeId ? String(input.challengeId) : null,
        playedAt: playedAtFromDay(input.playedOn, input.playedTime),
      };
    },
  )
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    const players = await loadPlayers(sql, data.ladderId);
    const left = players.find((player) => player.id === data.leftId);
    const right = players.find((player) => player.id === data.rightId);
    if (!left || !right) throw new Error("Speler niet gevonden.");
    const involved = left.userId === context.userId || right.userId === context.userId;
    if (!involved && !access.amOwner) throw new Error("Alleen de spelers of de beheerder vullen de uitslag in.");
    if (data.challengeId) {
      const rows = await sql<{ challenger_id: string; defender_id: string; status: string; kind: string | null }>`
        select challenger_id, defender_id, status, kind from ladder_challenges
        where id = ${data.challengeId} and ladder_id = ${data.ladderId}
      `;
      const challenge = rows[0];
      if (!challenge) throw new Error("Uitdaging niet gevonden.");
      if (challenge.status !== "open" && challenge.status !== "accepted") {
        throw new Error("Deze uitdaging is al gespeeld.");
      }
      const ids = new Set([challenge.challenger_id, challenge.defender_id]);
      if (!ids.has(left.id) || !ids.has(right.id)) throw new Error("De uitslag hoort niet bij deze uitdaging.");
      if (challenge.kind === "friendly") {
        const settled = friendlyResult(players, left.id, right.id, data.leftScore, data.rightScore);
        await sql`
          insert into ladder_matches (
            id, ladder_id, challenge_id, winner_id, loser_id, winner_name, loser_name,
            winner_score, loser_score, winner_rank_before, loser_rank_before,
            swapped, stip_awarded, played_at, note, recorded_by
          ) values (
            ${crypto.randomUUID()}, ${data.ladderId}, ${data.challengeId},
            ${settled.winnerId}, ${settled.loserId}, ${settled.winnerName}, ${settled.loserName},
            ${settled.winnerScore}, ${settled.loserScore}, ${settled.winnerRankBefore}, ${settled.loserRankBefore},
            ${false}, ${false}, ${data.playedAt}::timestamptz, ${data.note}, ${context.userId}
          )
        `;
        await sql`update ladder_challenges set status = 'played' where id = ${data.challengeId}`;
        return {
          swapped: false,
          stipAwarded: false,
          draw: settled.draw,
          winnerName: settled.winnerName,
        };
      }
    }
    const settled = scoreMatch(players, left.id, right.id, data.leftScore, data.rightScore, access.range);
    if (settled.swapped) {
      await swapRanks(
        sql,
        data.ladderId,
        settled.winnerId,
        settled.winnerRankBefore,
        settled.loserId,
        settled.loserRankBefore,
      );
    }
    if (settled.stipAwarded) {
      await sql`update ladder_players set stippen = stippen + 1 where id = ${settled.winnerId}`;
    }
    await sql`
      insert into ladder_matches (
        id, ladder_id, challenge_id, winner_id, loser_id, winner_name, loser_name,
        winner_score, loser_score, winner_rank_before, loser_rank_before,
        swapped, stip_awarded, played_at, note, recorded_by
      ) values (
        ${crypto.randomUUID()}, ${data.ladderId}, ${data.challengeId},
        ${settled.winnerId}, ${settled.loserId}, ${settled.winnerName}, ${settled.loserName},
        ${settled.winnerScore}, ${settled.loserScore}, ${settled.winnerRankBefore}, ${settled.loserRankBefore},
        ${settled.swapped}, ${settled.stipAwarded}, ${data.playedAt}::timestamptz, ${data.note}, ${context.userId}
      )
    `;
    if (data.challengeId) {
      await sql`update ladder_challenges set status = 'played' where id = ${data.challengeId}`;
    }
    return {
      swapped: settled.swapped,
      stipAwarded: settled.stipAwarded,
      draw: settled.draw,
      winnerName: settled.winnerName,
    };
  });

export const recordGroupResult = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; sides: { id: string; score: number }[]; note: string; playedOn?: string | null; playedTime?: string | null }) => {
    if (!input?.ladderId || !Array.isArray(input.sides) || input.sides.length < 2) {
      throw new Error("Kies minstens twee spelers.");
    }
    return {
      ladderId: String(input.ladderId),
      note: String(input.note ?? "").slice(0, 140),
      sides: input.sides.map((side) => ({ id: String(side.id), score: Number(side.score) })),
      playedAt: playedAtFromDay(input.playedOn, input.playedTime),
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    const players = await loadPlayers(sql, data.ladderId);
    const actor = players.find((player) => player.userId === context.userId);
    const involved = data.sides.some((side) => players.find((player) => player.id === side.id)?.userId === context.userId);
    if (!involved && !access.amOwner && !isPyramidAdmin(actor)) {
      throw new Error("Alleen wie meedeed of de beheerder vult de uitslag in.");
    }
    const settled = settleGroup(players, data.sides);
    await writeRoster(sql, data.ladderId, settled.players);
    const top = settled.places[0];
    const bottom = settled.places[settled.places.length - 1];
    if (!top || !bottom) throw new Error("Kies minstens twee spelers.");
    const sharedTop = settled.places.filter((place) => place.score === top.score).length > 1;
    await sql`
      insert into ladder_matches (
        id, ladder_id, challenge_id, winner_id, loser_id, winner_name, loser_name,
        winner_score, loser_score, winner_rank_before, loser_rank_before,
        swapped, stip_awarded, played_at, note, recorded_by, sides
      ) values (
        ${crypto.randomUUID()}, ${data.ladderId}, ${null},
        ${top.id}, ${bottom.id}, ${top.name}, ${bottom.name},
        ${top.score}, ${sharedTop ? top.score : bottom.score}, ${top.rankBefore}, ${bottom.rankBefore},
        ${settled.swapped}, ${settled.stipAwarded}, ${data.playedAt}::timestamptz, ${data.note}, ${context.userId},
        ${JSON.stringify(settled.places)}::jsonb
      )
    `;
    return {
      swapped: settled.swapped,
      stipAwarded: settled.stipAwarded,
      draw: settled.draw,
      winnerName: top.name,
    };
  });

export const createTournament = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; name: string; playerIds: string[] }) => {
    if (!input?.ladderId) throw new Error("Piramide ontbreekt.");
    const playerIds = [...new Set((input.playerIds ?? []).map((id) => String(id)))];
    if (playerIds.length < 2) throw new Error("Kies minstens twee deelnemers.");
    return { ladderId: String(input.ladderId), name: cleanName(input.name ?? ""), playerIds };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    await requireLadder(sql, context.userId, data.ladderId);
    const players = await loadPlayers(sql, data.ladderId, true);
    const known = new Set(players.map((player) => player.id));
    if (data.playerIds.some((id) => !known.has(id))) throw new Error("Een deelnemer hoort niet bij deze piramide.");
    const id = crypto.randomUUID();
    await sql`
      insert into tournaments (id, ladder_id, name) values (${id}, ${data.ladderId}, ${data.name})
    `;
    for (const playerId of data.playerIds) {
      await sql`insert into tournament_players (tournament_id, player_id) values (${id}, ${playerId})`;
    }
    return { id };
  });

export const setTournamentPlayers = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; tournamentId: string; playerIds: string[] }) => {
    if (!input?.ladderId || !input.tournamentId) throw new Error("Toernooi ontbreekt.");
    const playerIds = [...new Set((input.playerIds ?? []).map((id) => String(id)))];
    if (playerIds.length < 2) throw new Error("Kies minstens twee deelnemers.");
    return { ladderId: String(input.ladderId), tournamentId: String(input.tournamentId), playerIds };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    await requireLadder(sql, context.userId, data.ladderId);
    const found = await sql<{ id: string }>`
      select id from tournaments where id = ${data.tournamentId} and ladder_id = ${data.ladderId}
    `;
    if (!found[0]) throw new Error("Toernooi niet gevonden.");
    const players = await loadPlayers(sql, data.ladderId, true);
    const known = new Set(players.map((player) => player.id));
    if (data.playerIds.some((id) => !known.has(id))) throw new Error("Een deelnemer hoort niet bij deze piramide.");
    await sql`delete from tournament_players where tournament_id = ${data.tournamentId}`;
    for (const playerId of data.playerIds) {
      await sql`insert into tournament_players (tournament_id, player_id) values (${data.tournamentId}, ${playerId})`;
    }
    return { ok: true as const };
  });

export const recordTournamentResult = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: {
    ladderId: string;
    tournamentId: string;
    leftId: string;
    rightId: string;
    leftScore: number;
    rightScore: number;
    playedOn?: string | null;
    playedTime?: string | null;
  }) => {
    if (!input?.ladderId || !input.tournamentId || !input.leftId || !input.rightId) {
      throw new Error("Kies beide spelers.");
    }
    return {
      ladderId: String(input.ladderId),
      tournamentId: String(input.tournamentId),
      leftId: String(input.leftId),
      rightId: String(input.rightId),
      leftScore: Number(input.leftScore),
      rightScore: Number(input.rightScore),
      playedAt: playedAtFromDay(input.playedOn, input.playedTime),
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    await requireLadder(sql, context.userId, data.ladderId);
    const found = await sql<{ id: string }>`
      select id from tournaments where id = ${data.tournamentId} and ladder_id = ${data.ladderId}
    `;
    if (!found[0]) throw new Error("Toernooi niet gevonden.");
    const members = await sql<{ player_id: string }>`
      select player_id from tournament_players where tournament_id = ${data.tournamentId}
    `;
    const allowed = new Set(members.map((row) => row.player_id));
    if (!allowed.has(data.leftId) || !allowed.has(data.rightId)) {
      throw new Error("Alleen deelnemers van dit toernooi.");
    }
    const players = await loadPlayers(sql, data.ladderId, true);
    const settled = friendlyResult(players, data.leftId, data.rightId, data.leftScore, data.rightScore);
    await sql`
      insert into ladder_matches (
        id, ladder_id, challenge_id, tournament_id, winner_id, loser_id, winner_name, loser_name,
        winner_score, loser_score, winner_rank_before, loser_rank_before,
        swapped, stip_awarded, played_at, note, recorded_by
      ) values (
        ${crypto.randomUUID()}, ${data.ladderId}, ${null}, ${data.tournamentId},
        ${settled.winnerId}, ${settled.loserId}, ${settled.winnerName}, ${settled.loserName},
        ${settled.winnerScore}, ${settled.loserScore}, ${settled.winnerRankBefore}, ${settled.loserRankBefore},
        ${false}, ${false}, ${data.playedAt}::timestamptz, ${""}, ${context.userId}
      )
    `;
    return {
      swapped: false,
      stipAwarded: false,
      draw: settled.draw,
      winnerName: settled.winnerName,
    };
  });

export const nudgeLadderPlayer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { ladderId: string; playerId: string; direction: -1 | 1 }) => {
    if (!input?.ladderId || !input.playerId) throw new Error("Speler ontbreekt.");
    if (input.direction !== -1 && input.direction !== 1) throw new Error("Ongeldige richting.");
    return input;
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    if (!access.amOwner) throw new Error("Alleen de beheerder verschuift briefjes.");
    const players = await loadPlayers(sql, data.ladderId);
    const me = players.find((player) => player.id === data.playerId);
    const other = players.find((player) => player.rank === (me?.rank ?? 0) + data.direction);
    if (!me || !other) throw new Error(data.direction < 0 ? "Staat al bovenaan." : "Staat al onderaan.");
    await swapRanks(sql, data.ladderId, me.id, me.rank, other.id, other.rank);
    return { ok: true };
  });

export const removeLadderPlayer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { ladderId: string; playerId: string }) => {
    if (!input?.ladderId || !input.playerId) throw new Error("Speler ontbreekt.");
    return input;
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    await requireLadder(sql, context.userId, data.ladderId);
    const players = await loadPlayers(sql, data.ladderId, true);
    const actor = players.find((player) => player.userId === context.userId);
    if (!isPyramidAdmin(actor)) throw new Error("Alleen Bart van der Poel haalt iemand van de ladder.");
    const wall = players.filter(isOnWall);
    if (wall.length <= 1) throw new Error("De laatste speler blijft op de ladder.");
    const me = wall.find((player) => player.id === data.playerId);
    if (!me) throw new Error("Speler niet gevonden.");
    const next = parkPlayer(players, me.id);
    await writeRoster(sql, data.ladderId, next);
    await sql`
      update ladder_challenges set status = 'cancelled'
      where ladder_id = ${data.ladderId}
        and status in ('open', 'accepted')
        and (challenger_id = ${me.id} or defender_id = ${me.id})
    `;
    return { ok: true };
  });

export const restoreLadderPlayer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { ladderId: string; playerId: string }) => {
    if (!input?.ladderId || !input.playerId) throw new Error("Speler ontbreekt.");
    return input;
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    await requireLadder(sql, context.userId, data.ladderId);
    const players = await loadPlayers(sql, data.ladderId, true);
    const actor = players.find((player) => player.userId === context.userId);
    if (!isPyramidAdmin(actor)) throw new Error("Alleen Bart van der Poel zet een briefje terug.");
    const me = players.find((player) => player.id === data.playerId);
    if (!me || isOnWall(me)) throw new Error("Dit briefje hangt al.");
    const bottom = Math.max(0, ...players.filter(isOnWall).map((player) => player.rank));
    await sql`
      update ladder_players set active = true, rank = ${bottom + 1}
      where id = ${me.id} and ladder_id = ${data.ladderId}
    `;
    return { ok: true };
  });

async function writeRoster(sql: Sql, ladderId: string, players: Player[]) {
  for (const player of players) {
    await sql`update ladder_players set rank = ${-100000 - player.rank} where id = ${player.id} and ladder_id = ${ladderId}`;
  }
  for (const player of players) {
    await sql`
      update ladder_players
      set rank = ${player.rank}, active = ${player.active !== false}, stippen = ${player.stippen}
      where id = ${player.id} and ladder_id = ${ladderId}
    `;
  }
}

export const editResult = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; matchId: string; winnerScore: number; loserScore: number; note?: string; playedOn?: string | null; playedTime?: string | null }) => {
    if (!input?.ladderId || !input.matchId) throw new Error("Uitslag ontbreekt.");
    const winnerScore = Number(input.winnerScore);
    const loserScore = Number(input.loserScore);
    if (!Number.isInteger(winnerScore) || !Number.isInteger(loserScore)) throw new Error("Vul hele punten in.");
    return {
      ladderId: String(input.ladderId),
      matchId: String(input.matchId),
      winnerScore,
      loserScore,
      note: String(input.note ?? "").slice(0, 140),
      playedAt: playedAtFromDay(input.playedOn, input.playedTime),
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    const rows = await sql<{
      id: string;
      winner_id: string | null;
      loser_id: string | null;
      winner_score: number;
      loser_score: number;
      swapped: boolean;
      stip_awarded: boolean;
      recorded_by: string;
    }>`
      select id, winner_id, loser_id, winner_score, loser_score, swapped, stip_awarded, recorded_by
      from ladder_matches
      where id = ${data.matchId} and ladder_id = ${data.ladderId}
    `;
    const match = rows[0];
    if (!match) throw new Error("Uitslag niet gevonden.");
    const players = await loadPlayers(sql, data.ladderId, true);
    const actor = players.find((player) => player.userId === context.userId);
    const played = actor && (actor.id === match.winner_id || actor.id === match.loser_id);
    const madeIt = match.recorded_by === context.userId;
    if (!played && !isPyramidAdmin(actor) && !access.amOwner && !madeIt) {
      throw new Error("Alleen de beheerder, de aanmaker of de spelers kunnen deze score wijzigen.");
    }
    const unchanged = sameOutcome(Number(match.winner_score), Number(match.loser_score), data.winnerScore, data.loserScore);
    if (unchanged) {
      await sql`
        update ladder_matches
        set winner_score = ${data.winnerScore}, loser_score = ${data.loserScore}, note = ${data.note}, played_at = ${data.playedAt}::timestamptz
        where id = ${match.id}
      `;
      const winner = players.find((player) => player.id === match.winner_id);
      return { swapped: false, stipAwarded: false, draw: data.winnerScore === data.loserScore, winnerName: winner?.name ?? "" };
    }
    const settled = reviseMatch(
      players,
      {
        winnerId: match.winner_id,
        loserId: match.loser_id,
        swapped: Boolean(match.swapped),
        stipAwarded: Boolean(match.stip_awarded),
      },
      data.winnerScore,
      data.loserScore,
    );
    await writeRoster(sql, data.ladderId, settled.players);
    await sql`
      update ladder_matches set
        winner_id = ${settled.winnerId},
        loser_id = ${settled.loserId},
        winner_name = ${settled.winnerName},
        loser_name = ${settled.loserName},
        winner_score = ${settled.winnerScore},
        loser_score = ${settled.loserScore},
        winner_rank_before = ${settled.winnerRankBefore},
        loser_rank_before = ${settled.loserRankBefore},
        swapped = ${settled.swapped},
        stip_awarded = ${settled.stipAwarded},
        note = ${data.note},
        played_at = ${data.playedAt}::timestamptz
      where id = ${match.id}
    `;
    return {
      swapped: settled.swapped,
      stipAwarded: settled.stipAwarded,
      draw: settled.draw,
      winnerName: settled.winnerName,
    };
  });

export const deleteResult = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; matchId: string }) => {
    if (!input?.ladderId || !input.matchId) throw new Error("Uitslag ontbreekt.");
    return { ladderId: String(input.ladderId), matchId: String(input.matchId) };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    await requireLadder(sql, context.userId, data.ladderId);
    const players = await loadPlayers(sql, data.ladderId, true);
    const actor = players.find((player) => player.userId === context.userId);
    if (!isPyramidAdmin(actor)) throw new Error("Alleen Bart van der Poel kan een uitslag verwijderen.");
    const rows = await sql<{
      id: string;
      winner_id: string | null;
      loser_id: string | null;
      winner_rank_before: number;
      loser_rank_before: number;
      swapped: boolean;
      stip_awarded: boolean;
      sides: unknown;
    }>`
      select id, winner_id, loser_id, winner_rank_before, loser_rank_before, swapped, stip_awarded, sides
      from ladder_matches
      where id = ${data.matchId} and ladder_id = ${data.ladderId}
    `;
    const match = rows[0];
    if (!match) throw new Error("Uitslag niet gevonden.");
    if (match.stip_awarded && match.winner_id) {
      await sql`update ladder_players set stippen = greatest(stippen - 1, 0) where id = ${match.winner_id}`;
    }
    const sides = readSides(match.sides);
    if (sides && sides.length > 2) {
      const current = await loadPlayers(sql, data.ladderId, true);
      const canRestore = sides.every((side) => current.find((player) => player.id === side.id)?.rank === side.rankAfter);
      if (canRestore) {
        for (const side of sides) {
          await sql`update ladder_players set rank = ${-side.rankBefore} where id = ${side.id} and ladder_id = ${data.ladderId}`;
        }
        for (const side of sides) {
          await sql`update ladder_players set rank = ${side.rankBefore} where id = ${side.id} and ladder_id = ${data.ladderId}`;
        }
      }
    } else if (match.swapped && match.winner_id && match.loser_id) {
      const current = await loadPlayers(sql, data.ladderId, true);
      const winner = current.find((player) => player.id === match.winner_id);
      const loser = current.find((player) => player.id === match.loser_id);
      if (
        winner &&
        loser &&
        winner.rank === Number(match.loser_rank_before) &&
        loser.rank === Number(match.winner_rank_before)
      ) {
        await swapRanks(sql, data.ladderId, winner.id, winner.rank, loser.id, loser.rank);
      }
    }
    await sql`delete from ladder_matches where id = ${match.id} and ladder_id = ${data.ladderId}`;
    return { ok: true };
  });

export const renameMe = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; name: string }) => ({
    ladderId: String(input?.ladderId ?? ""),
    name: cleanName(input?.name ?? ""),
  }))
  .handler(async ({ context, data }) => {
    const sql = await db();
    await requireLadder(sql, context.userId, data.ladderId);
    const mine = await sql<{ id: string }>`
      select id from ladder_players
      where ladder_id = ${data.ladderId} and user_id = ${context.userId}
    `;
    const me = mine[0];
    if (!me) throw new Error("Koppel eerst je naam aan de ladder.");
    const dupes = await sql<{ id: string }>`
      select id from ladder_players
      where ladder_id = ${data.ladderId}
        and id <> ${me.id}
        and lower(display_name) = lower(${data.name})
    `;
    if (dupes[0]) throw new Error("Die naam staat al op de ladder.");
    await sql`
      update ladder_players set display_name = ${data.name}
      where id = ${me.id} and ladder_id = ${data.ladderId}
    `;
    return { ok: true };
  });

export const setPrivacy = createServerFn({ method: "POST" })
  .middleware([memberMiddleware])
  .validator((input: { ladderId: string; anonymous: boolean; anonymousResults: boolean }) => ({
    ladderId: String(input?.ladderId ?? ""),
    anonymous: Boolean(input?.anonymous),
    anonymousResults: Boolean(input?.anonymousResults),
  }))
  .handler(async ({ context, data }) => {
    const sql = await db();
    await requireLadder(sql, context.userId, data.ladderId);
    const mine = await sql<{ id: string }>`
      select id from ladder_players
      where ladder_id = ${data.ladderId} and user_id = ${context.userId}
    `;
    if (!mine[0]) throw new Error("Koppel eerst je naam aan de ladder.");
    await sql`
      update ladder_players
      set anonymous = ${data.anonymous}, anonymous_results = ${data.anonymousResults}
      where id = ${mine[0].id} and ladder_id = ${data.ladderId}
    `;
    return { ok: true as const };
  });

export const addLadderPlayer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { ladderId: string; name: string }) => ({
    ladderId: String(input?.ladderId ?? ""),
    name: cleanName(input?.name ?? ""),
  }))
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    if (!access.amOwner) throw new Error("Alleen de beheerder schrijft nieuwe namen bij.");
    const dupes = await sql<{ id: string }>`
      select id from ladder_players
      where ladder_id = ${data.ladderId} and lower(display_name) = lower(${data.name})
    `;
    if (dupes[0]) throw new Error("Die naam staat al op de ladder.");
    const counts = await sql<{ max_rank: number | null }>`
      select max(rank) as max_rank from ladder_players where ladder_id = ${data.ladderId} and active
    `;
    const rank = Number(counts[0]?.max_rank ?? 0) + 1;
    await sql`
      insert into ladder_players (id, ladder_id, user_id, display_name, rank, stippen, note_color, anon_no)
      values (
        ${crypto.randomUUID()}, ${data.ladderId}, null, ${data.name}, ${rank}, 0, ${noteForIndex(rank)},
        (select coalesce(max(anon_no), 0) + 1 from ladder_players where ladder_id = ${data.ladderId})
      )
    `;
    return { ok: true };
  });

export const databaseStatus = createServerFn({ method: "GET" }).handler(async () => {
  const raw = process.env.DATABASE_URL?.trim() ?? "";
  if (!raw) return { source: "pglite" as const, host: null, database: null, user: null, ssl: null };
  try {
    const url = new URL(raw);
    return {
      source: "neon" as const,
      host: url.hostname || null,
      database: decodeURIComponent(url.pathname.replace(/^\//, "")) || null,
      user: decodeURIComponent(url.username || "") || null,
      ssl: url.searchParams.get("sslmode"),
    };
  } catch {
    return { source: "neon" as const, host: null, database: null, user: null, ssl: null };
  }
});

export const exportLadderBackup = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((ladderId: string) => {
    if (!ladderId) throw new Error("Ladder ontbreekt.");
    return String(ladderId);
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data);
    if (!access.amOwner) throw new Error("Alleen de beheerder maakt een backup.");
    const snap = await snapshot(sql, context.userId, data);
    const players = await loadPlayers(sql, data, true);
    return {
      kind: "piramide-backup" as const,
      version: 1,
      exportedAt: new Date().toISOString(),
      ladder: { id: snap.id, name: snap.name, inviteCode: snap.inviteCode, challengeRange: snap.challengeRange },
      players,
      challenges: snap.challenges,
      matches: snap.matches,
    };
  });

export const restoreLadderBackup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: {
    ladderId?: string;
    backup?: {
      kind?: string;
      ladder?: { id?: string };
      players?: Player[];
      challenges?: Challenge[];
      matches?: Match[];
    };
  }) => {
    if (!input?.ladderId || input.backup?.kind !== "piramide-backup") throw new Error("Dit is geen piramide-backup.");
    if (!Array.isArray(input.backup.players)) throw new Error("De backup heeft geen deelnemers.");
    return { ladderId: String(input.ladderId), backup: input.backup };
  })
  .handler(async ({ context, data }) => {
    const sql = await db();
    const access = await requireLadder(sql, context.userId, data.ladderId);
    if (!access.amOwner) throw new Error("Alleen de beheerder zet een backup terug.");
    if (data.backup.ladder?.id && data.backup.ladder.id !== data.ladderId) {
      throw new Error("Deze backup hoort bij een andere piramide.");
    }
    const current = await loadPlayers(sql, data.ladderId, true);
    const ids = new Set(current.map((player) => player.id));
    const incoming = data.backup.players ?? [];
    if (incoming.length !== current.length || incoming.some((player) => !ids.has(player.id))) {
      throw new Error("Deze backup hoort niet bij deze piramide.");
    }
    const next = current.map((player) => {
      const saved = incoming.find((item) => item.id === player.id)!;
      let email = "";
      try {
        email = saved.email ? cleanEmail(String(saved.email)) : "";
      } catch {
        email = "";
      }
      return {
        ...player,
        name: cleanName(saved.name || player.name),
        rank: Number(saved.rank) || player.rank,
        stippen: Math.max(0, Number(saved.stippen) || 0),
        note: asNoteColor(saved.note),
        active: saved.active !== false,
        email,
        availability: Array.isArray(saved.availability) ? normalizeSlots(saved.availability) : player.availability,
      };
    });
    await writeRoster(sql, data.ladderId, next);
    for (const player of next) {
      await sql`
        update ladder_players
        set display_name = ${player.name}, note_color = ${player.note}, notify_email = ${player.email}
        where id = ${player.id} and ladder_id = ${data.ladderId}
      `;
      await sql`delete from ladder_availability where player_id = ${player.id}`;
      for (const slot of player.availability) {
        await sql`
          insert into ladder_availability (id, player_id, day, start_min, end_min)
          values (${crypto.randomUUID()}, ${player.id}, ${slot.day}, ${slot.startMin}, ${slot.endMin})
        `;
      }
    }
    await sql`delete from ladder_matches where ladder_id = ${data.ladderId}`;
    await sql`delete from ladder_challenges where ladder_id = ${data.ladderId}`;
    for (const challenge of data.backup.challenges ?? []) {
      if (!ids.has(challenge.challengerId) || !ids.has(challenge.defenderId)) continue;
      const status = ["open", "accepted", "declined", "played", "cancelled", "expired"].includes(challenge.status)
        ? challenge.status
        : "cancelled";
      const kind = challenge.kind === "invite" || challenge.kind === "friendly" ? challenge.kind : "challenge";
      await sql`
        insert into ladder_challenges (
          id, ladder_id, challenger_id, defender_id, status, kind, proposed_day, proposed_start_min, play_on, message, created_by, created_at
        ) values (
          ${challenge.id || crypto.randomUUID()}, ${data.ladderId}, ${challenge.challengerId}, ${challenge.defenderId},
          ${status}, ${kind}, ${challenge.proposedDay}, ${challenge.proposedStartMin}, ${challenge.playOn},
          ${String(challenge.message ?? "").slice(0, 140)}, ${context.userId}, ${challenge.createdAt || new Date().toISOString()}
        )
      `;
    }
    for (const match of data.backup.matches ?? []) {
      await sql`
        insert into ladder_matches (
          id, ladder_id, challenge_id, winner_id, loser_id, winner_name, loser_name,
          winner_score, loser_score, winner_rank_before, loser_rank_before,
          swapped, stip_awarded, played_at, created_at, note, recorded_by, sides
        ) values (
          ${match.id || crypto.randomUUID()}, ${data.ladderId}, ${match.challengeId},
          ${match.winnerId}, ${match.loserId}, ${match.winnerName}, ${match.loserName},
          ${Number(match.winnerScore) || 0}, ${Number(match.loserScore) || 0},
          ${Number(match.winnerRankBefore) || 0}, ${Number(match.loserRankBefore) || 0},
          ${Boolean(match.swapped)}, ${Boolean(match.stipAwarded)}, ${match.playedAt},
          ${match.createdAt || match.playedAt},
          ${String(match.note ?? "").slice(0, 140)}, ${context.userId},
          ${match.sides ? JSON.stringify(match.sides) : null}::jsonb
        )
      `;
    }
    return { ok: true };
  });


