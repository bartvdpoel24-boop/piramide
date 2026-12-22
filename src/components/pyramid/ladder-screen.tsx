import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, ChevronDown, ChevronUp, Copy, Crown, Minus, Plus, Share2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  amsterdamDate,
  amsterdamTime,
  challengeWhen,
  fmtDay,
  fmtSlot,
  fmtPlainDate,
  fmtWhen,
  isChallengeExpired,
  matchSummary,
  recentSignups,
} from "@/lib/pyramid/format";
import { canChallengeUp, isOnWall, isPyramidAdmin, overlapSlots, pyramidRows, reviseMatch, sameOutcome, scoreMatch, settleGroup } from "@/lib/pyramid/rules";
import { NOTE_BG } from "@/lib/pyramid/notes";
import { eloDeltas, eloRatings, ELO_START, fmtEloDelta } from "@/lib/pyramid/elo";
import { currentStreaks, currentMonthLabel, headToHead, lastResults, monthWinShare, playerResults, withCurrentNames, type LastResult } from "@/lib/pyramid/stats";
import { joinMessage, joinUrl, seatMessage, whatsAppHref } from "@/lib/pyramid/share";
import type { Challenge, Match, Player, Slot, Tournament } from "@/lib/pyramid/types";
import { cn } from "@/lib/cn";
import { RackMark } from "./mark";
import { WinPie } from "./stats-panel";
import { Shell } from "./shell";
import { overviewName } from "@/lib/pyramid/privacy";
import { openStatistics } from "./menu";
import { TournamentMode } from "./tournament-mode";

type Tab = "home" | "piramide" | "uitslagen" | "uitdagingen" | "deelnemers";

type ResultDraft = {
  leftId: string;
  rightId: string;
  challengeId: string | null;
  lockPair: boolean;
  matchId?: string;
  leftScore?: number;
  rightScore?: number;
  note?: string;
  swapped?: boolean;
  stipAwarded?: boolean;
  playedOn?: string;
  playedTime?: string;
};

export type LadderActions = {
  onChallenge: (input: {
    defenderId: string;
    day: number | null;
    startMin: number | null;
    message: string;
    kind: "challenge" | "invite" | "friendly";
    playOn: string | null;
  }) => Promise<{ mailed?: boolean; notify?: boolean } | void>;
  onRespond: (id: string, action: "accept" | "decline" | "cancel") => Promise<void>;
  onResult: (input: {
    leftId: string;
    rightId: string;
    leftScore: number;
    rightScore: number;
    note: string;
    challengeId: string | null;
    playedOn: string;
    playedTime: string;
  }) => Promise<{ swapped: boolean; stipAwarded: boolean; draw: boolean; winnerName: string }>;
  onGroupResult?: (input: { sides: { id: string; score: number }[]; note: string; playedOn: string; playedTime: string }) => Promise<{
    swapped: boolean;
    stipAwarded: boolean;
    draw: boolean;
    winnerName: string;
  }>;
  onAvailability: (slots: Slot[]) => Promise<void>;
  onNudge?: (playerId: string, direction: -1 | 1) => Promise<void>;
  onRemove?: (playerId: string) => Promise<void>;
  onRestore?: (playerId: string) => Promise<void>;
  onEditResult?: (input: {
    matchId: string;
    winnerScore: number;
    loserScore: number;
    note: string;
    playedOn: string;
    playedTime: string;
  }) => Promise<{ swapped: boolean; stipAwarded: boolean; draw: boolean; winnerName: string }>;
  onDeleteResult?: (matchId: string) => Promise<void>;
  onAdd?: (name: string) => Promise<void>;
  onPersona?: (playerId: string) => void;
  onReset?: () => void;
  tournaments?: Tournament[];
  onCreateTournament?: (input: { name: string; playerIds: string[] }) => Promise<string>;
  onSetTournamentPlayers?: (id: string, playerIds: string[]) => Promise<void>;
  onTournamentResult?: (input: {
    tournamentId: string;
    leftId: string;
    rightId: string;
    leftScore: number;
    rightScore: number;
    playedOn: string;
    playedTime: string;
  }) => Promise<void>;
};

type Props = LadderActions & {
  mode: "demo" | "live";
  name: string;
  challengeRange: number;
  inviteCode?: string;
  amOwner: boolean;
  meId: string | null;
  players: Player[];
  challenges: Challenge[];
  matches: Match[];
};

function errorText(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "Er ging iets mis. Probeer het nog eens.";
}

function resultToast(result: { swapped: boolean; stipAwarded: boolean; draw: boolean; winnerName: string }) {
  if (result.draw) return "Gelijkspel. De briefjes blijven hangen.";
  if (result.stipAwarded) return `${result.winnerName} houdt de troon. +1 stip.`;
  if (result.swapped) return `${result.winnerName} schuift omhoog. Briefjes gewisseld.`;
  return `${result.winnerName} wint. De piramide blijft staan.`;
}

function HomeTab({
  matches,
  challenges,
  players,
  onOpen,
}: {
  matches: Match[];
  challenges: Challenge[];
  players: Player[];
  onOpen: (tab: "uitdagingen" | "uitslagen") => void;
}) {
  const name = (id: string) => players.find((player) => player.id === id)?.name ?? "Onbekend";
  const recent = [...matches]
    .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime())
    .slice(0, 6);
  const newcomers = recentSignups(players);
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2">
        <h2 className="font-display text-2xl italic">Winsten in {currentMonthLabel()}</h2>
        <WinPie rows={monthWinShare(withCurrentNames(matches, players))} empty="Deze maand nog geen winst." />
        <button
          type="button"
          className="self-start text-sm text-ivory underline decoration-brass underline-offset-2"
          onClick={() => openStatistics()}
        >
          Naar de statistieken
        </button>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-display text-2xl italic">Nieuw aangemeld</h2>
        {newcomers.length === 0 ? (
          <p className="panel p-4 text-sm text-ivory-dim">Nog geen nieuwe aanmeldingen.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {newcomers.map((player) => (
              <li key={player.id} className="panel p-4">
                <span className="font-display block text-xl italic">{player.name}</span>
                <span className="text-sm text-ivory-dim">{player.joinedAt ? fmtDay(player.joinedAt) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <button type="button" className="self-start font-display text-2xl italic" onClick={() => onOpen("uitdagingen")}>
          Uitdagingen
        </button>
        {challenges.length === 0 ? (
          <p className="panel p-4 text-sm text-ivory-dim">Geen open uitdagingen.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {challenges.map((item) => (
              <li key={item.id}>
                <button type="button" className="panel block w-full p-4 text-left" onClick={() => onOpen("uitdagingen")}>
                  <span className="font-display block text-xl italic">
                    {item.kind === "friendly"
                      ? `${name(item.challengerId)} nodigt ${name(item.defenderId)} uit om vrij te spelen`
                      : item.kind === "invite"
                        ? `${name(item.challengerId)} nodigt ${name(item.defenderId)} uit`
                        : `${name(item.challengerId)} daagt ${name(item.defenderId)} uit`}
                  </span>
                  <span className="text-sm text-ivory-dim">
                    {item.status === "accepted" ? "afgesproken" : "open"} · {challengeWhen(item)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <button type="button" className="self-start font-display text-2xl italic" onClick={() => onOpen("uitslagen")}>
          Laatste uitslagen
        </button>
        {recent.length === 0 ? (
          <p className="panel p-4 text-sm text-ivory-dim">Nog geen uitslagen.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {recent.map((item) => (
              <li key={item.id}>
                <button type="button" className="panel block w-full p-4 text-left" onClick={() => onOpen("uitslagen")}>
                  <span className="font-display block text-xl italic">{matchSummary(withCurrentNames([item], players)[0] ?? item)}</span>
                  <span className="text-sm text-ivory-dim">{fmtWhen(item.playedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function LadderScreen(props: Props) {
  const source = props.players;
  const players = useMemo(() => source.map((player) => ({ ...player, name: overviewName(player) })), [source]);
  const { meId, challengeRange, challenges } = props;
  const realMe = source.find((player) => player.id === meId) ?? null;
  const matches = useMemo(() => props.matches.filter((match) => !match.tournamentId), [props.matches]);
  const tournaments = props.tournaments ?? [];
  const wall = useMemo(() => players.filter((player) => isOnWall(player)), [players]);
  const bench = useMemo(() => players.filter((player) => !isOnWall(player)), [players]);
  const me = players.find((player) => player.id === meId) ?? null;
  const king = wall.find((player) => player.rank === 1) ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(isOnWall(me ?? { active: false }) ? me?.id ?? king?.id ?? null : king?.id ?? null);
  const [tab, setTab] = useState<Tab>("home");
  const [tourneyOn, setTourneyOn] = useState(false);
  const [tourneyId, setTourneyId] = useState<string | null>(null);
  const [tourneyTab, setTourneyTab] = useState<"lijst" | "deelnemers" | "uitslagen">("lijst");
  const [approach, setApproach] = useState<{ id: string; kind: "challenge" | "invite" | "friendly" } | null>(null);
  const [listMode, setListMode] = useState(false);
  const [resultDraft, setResultDraft] = useState<ResultDraft | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Player | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Match | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const [onlyJoined, setOnlyJoined] = useState(true);
  const [order, setOrder] = useState<"piramide" | "elo">("piramide");
  const joined = useMemo(() => wall.filter((player) => player.userId), [wall]);
  const visible = onlyJoined ? joined : wall;
  const elo = useMemo(() => eloRatings(players.map((player) => player.id), matches), [players, matches]);
  const eloChange = useMemo(() => eloDeltas(matches), [matches]);
  const eloRank = useMemo(() => {
    const ordered = [...visible].sort(
      (a, b) => (elo.get(b.id) ?? ELO_START) - (elo.get(a.id) ?? ELO_START) || a.rank - b.rank,
    );
    return new Map(ordered.map((player, index) => [player.id, index + 1]));
  }, [visible, elo]);
  const listed = useMemo(
    () =>
      order === "elo"
        ? [...visible].sort((a, b) => (eloRank.get(a.id) ?? 0) - (eloRank.get(b.id) ?? 0))
        : visible,
    [order, visible, eloRank],
  );
  const rows = useMemo(() => pyramidRows(visible), [visible]);
  const latest = useMemo(() => lastResults(matches), [matches]);
  const streaks = useMemo(() => currentStreaks(matches), [matches]);
  const selected = wall.find((player) => player.id === selectedId) ?? null;
  const challengesNow = useMemo(
    () => challenges.map((challenge) => (isChallengeExpired(challenge) ? { ...challenge, status: "expired" as const } : challenge)),
    [challenges],
  );
  const active = challengesNow.filter((item) => item.status === "open" || item.status === "accepted");
  const todayKey = amsterdamDate();
  const freshResults = matches.filter((match) => amsterdamDate(match.playedAt) === todayKey);
  const tourneyFresh = props.matches.filter(
    (match) => match.tournamentId && match.tournamentId === tourneyId && amsterdamDate(match.playedAt) === todayKey,
  ).length;

  async function run(action: () => Promise<unknown> | unknown, success?: string) {
    try {
      await action();
      if (success) toast.success(success);
    } catch (error) {
      toast.error(errorText(error));
    }
  }

  function openResult(leftId: string, rightId: string, challengeId: string | null, lockPair: boolean) {
    setResultDraft({ leftId, rightId, challengeId, lockPair });
  }

  return (
    <Shell place={props.mode === "demo" ? `Demo · ${props.name}` : props.name}>
      <header className="mb-5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/" className="inline-flex items-center gap-2 text-ivory-dim">
            <RackMark className="h-7 w-8" />
            <span className="text-xs font-semibold tracking-widest uppercase">Piramide</span>
          </Link>
          <h1 className="font-display mt-1 truncate text-4xl italic">{props.name}</h1>
          <button
            type="button"
            className={cn("btn mt-2 h-9 min-h-0 px-3 text-sm", tourneyOn ? "btn-brass" : "btn-ghost")}
            onClick={() => setTourneyOn((on) => !on)}
          >
            {tourneyOn ? "Terug naar de piramide" : "Toernooi"}
          </button>
          {props.mode === "demo" ? (
            <p className="text-sm text-ivory-dim">Demo van de muur. Blijft op dit apparaat.</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          {props.inviteCode ? (
            <>
              <button
                type="button"
                className="btn btn-ghost h-9 min-h-0 px-3 text-sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(props.inviteCode ?? "").then(
                    () => toast.success("Uitnodigingscode gekopieerd."),
                    () => toast(props.inviteCode ?? ""),
                  );
                }}
              >
                <Copy className="size-4" />
                {props.inviteCode}
              </button>
              <ShareLadder name={props.name} code={props.inviteCode} />
            </>
          ) : null}
        </div>
      </header>

      {props.mode === "demo" && props.onPersona ? (
        <label className="panel mb-4 flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-ivory-dim">Speel de demo als</span>
          <select
            className="field sm:max-w-xs"
            value={meId ?? ""}
            onChange={(event) => props.onPersona?.(event.target.value)}
          >
            {players.map((player) => (
              <option key={player.id} value={player.id}>
                {player.rank}. {player.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-felt px-2 pt-2 pb-[max(0.4rem,env(safe-area-inset-bottom))]"
        role="tablist"
        aria-label="Onderdelen"
      >
        <div className={cn("mx-auto grid max-w-5xl gap-1", tourneyOn ? "grid-cols-3" : "grid-cols-5")}>
          {(tourneyOn
            ? ([
                ["lijst", "Toernooien", ""],
                ["deelnemers", "Deelnemers", ""],
                ["uitslagen", "Uitslagen", tourneyFresh ? `${tourneyFresh} nieuw` : ""],
              ] as const)
            : ([
                ["home", "Home", ""],
                ["piramide", "Piramide", ""],
                ["uitslagen", "Uitslagen", freshResults.length > 0 ? `${freshResults.length} nieuw` : ""],
                ["uitdagingen", "Uitdagingen", active.length > 0 ? `${active.length} open` : ""],
                ["deelnemers", "Deelnemers", ""],
              ] as const)
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tourneyOn ? tourneyTab === id : tab === id}
              onClick={() => {
                if (tourneyOn) setTourneyTab(id as "lijst" | "deelnemers" | "uitslagen");
                else setTab(id as Tab);
              }}
              className={cn("btn tab-tile flex-col", (tourneyOn ? tourneyTab === id : tab === id) ? "btn-brass" : "btn-ghost")}
            >
              <span className="tab-label">{label}</span>
              <span className="tab-count">{count}</span>
            </button>
          ))}
        </div>
      </nav>

      {tourneyOn && props.onCreateTournament && props.onSetTournamentPlayers && props.onTournamentResult ? (
        <TournamentMode
          players={players}
          tournaments={tournaments}
          matches={props.matches}
          meId={meId}
          tab={tourneyTab}
          tournamentId={tourneyId}
          onOpen={setTourneyId}
          onTab={setTourneyTab}
          onCreate={async (input) => {
            try {
              const id = await props.onCreateTournament!(input);
              toast.success("Toernooi gestart.");
              return id;
            } catch (error) {
              toast.error(errorText(error));
              throw error;
            }
          }}
          onSetPlayers={async (id, playerIds) => {
            try {
              await props.onSetTournamentPlayers!(id, playerIds);
            } catch (error) {
              toast.error(errorText(error));
            }
          }}
          onResult={async (input) => {
            try {
              await props.onTournamentResult!(input);
              toast.success("Uitslag telt alleen voor dit toernooi.");
            } catch (error) {
              toast.error(errorText(error));
            }
          }}
        />
      ) : null}

      {!tourneyOn && tab === "home" ? (
        <div className="flex flex-col gap-4">
          {props.onGroupResult ? (
            <button type="button" className="btn btn-brass w-full" onClick={() => setGroupOpen(true)}>
              Nieuwe uitslag
            </button>
          ) : null}
          <HomeTab matches={matches} challenges={active} players={players} onOpen={setTab} />
        </div>
      ) : null}

      {!tourneyOn && tab === "piramide" ? (
        <>
          <div className="mb-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              aria-pressed={order === "piramide"}
              className={cn("btn h-10 min-h-0 shrink-0 text-sm", order === "piramide" ? "btn-brass" : "btn-ghost")}
              onClick={() => setOrder("piramide")}
            >
              Piramide
            </button>
            <button
              type="button"
              aria-pressed={order === "elo"}
              className={cn("btn h-10 min-h-0 shrink-0 text-sm", order === "elo" ? "btn-brass" : "btn-ghost")}
              onClick={() => setOrder("elo")}
            >
              Elo
            </button>
            <button
              type="button"
              aria-pressed={onlyJoined}
              className={cn("btn h-10 min-h-0 shrink-0 text-sm", onlyJoined ? "btn-brass" : "btn-ghost")}
              onClick={() => {
                const next = !onlyJoined;
                setOnlyJoined(next);
                if (next && selected && !selected.userId) {
                  setSelectedId(joined[0]?.id ?? null);
                }
              }}
            >
              Alleen aangemeld
            </button>
          </div>

          {listMode && selected ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-end gap-2 border-b border-line pb-3">
                <button type="button" className="btn btn-ghost h-10 min-h-0 text-sm" onClick={() => setListMode(false)}>
                  {order === "elo" ? "Toon Elo-lijst" : "Toon piramide"}
                </button>
              </div>
              <div className="grid grid-cols-[minmax(7.5rem,0.9fr)_minmax(0,1.2fr)] items-start gap-3">
                <ul className="flex max-h-[70vh] flex-col gap-1 overflow-y-auto py-1 pr-1">
                  {listed.map((player) => (
                    <li key={player.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(player.id)}
                        className={cn(
                          "flex min-h-11 w-full items-center gap-2 rounded-md border px-2 py-2 text-left text-sm",
                          player.id === selected.id ? "border-brass bg-felt-deep" : "border-line bg-felt-deep/40",
                        )}
                      >
                        <span className="w-7 shrink-0 text-right tabular-nums text-brass">
                          {order === "elo" ? eloRank.get(player.id) : player.rank}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-display italic">{player.name}</span>
                        <span className="shrink-0 tabular-nums text-ivory-dim" title="Elo">
                          {elo.get(player.id) ?? ELO_START}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <PlayerPanel
                  player={selected}
                  me={me}
                  range={challengeRange}
                  amOwner={props.amOwner}
                  players={wall}
                  onChallenge={() => setApproach({ id: selected.id, kind: "challenge" })}
                  onInvite={() => setApproach({ id: selected.id, kind: "invite" })}
                  onFriendly={() => setApproach({ id: selected.id, kind: "friendly" })}
                  onResult={(leftId, rightId, lockPair) => openResult(leftId, rightId, null, lockPair)}
                  onNudge={
                    props.onNudge
                      ? (direction) => void run(() => props.onNudge?.(selected.id, direction))
                      : undefined
                  }
                  onRemove={props.onRemove && isPyramidAdmin(realMe) ? () => setPendingRemove(selected) : undefined}
                />
              </div>
              <PlayerScores player={selected} players={players} matches={matches} eloChange={eloChange} />
              {me && me.id !== selected.id ? <Versus player={selected} me={me} matches={matches} /> : null}
            </div>
          ) : (
            <>
          {order === "elo" ? (
            <ol className="flex flex-col gap-2">
              {listed.length === 0 ? (
                <li className="panel px-4 py-6 text-sm text-ivory-dim">Nog niemand heeft de code gebruikt.</li>
              ) : (
                listed.map((player) => (
                  <li key={player.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(player.id);
                        setListMode(true);
                      }}
                      className="panel flex w-full items-center gap-3 px-4 py-3 text-left"
                    >
                      <span className="w-8 shrink-0 text-right font-display text-2xl italic tabular-nums text-brass">
                        {eloRank.get(player.id)}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-display text-xl italic">{player.name}</span>
                      <span className="shrink-0 tabular-nums text-ivory" title="Elo">
                        {elo.get(player.id) ?? ELO_START}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ol>
          ) : (
            <>
          <PyramidBoard
            rows={rows}
            empty={visible.length === 0}
            selectedId={selectedId}
            meId={meId}
            latest={latest}
            streaks={streaks}
            elo={elo}
            eloChange={eloChange}
            onSelect={(id) => {
              setSelectedId(id);
              setListMode(true);
            }}
          />
          <p className="panel mb-4 p-4 text-sm text-ivory-dim">Tik een briefje om uit te dagen of een uitslag in te vullen.</p>
            </>
          )}
        </>
      )}
        </>
      ) : null}

      {!tourneyOn && tab === "uitdagingen" ? (
        <ChallengeList
          challenges={challengesNow}
          players={players}
          meId={meId}
          amOwner={props.amOwner}
          onRespond={(id, action) =>
            void run(
              () => props.onRespond(id, action),
              action === "accept" ? "Afgesproken." : action === "decline" ? "Afgewezen." : "Ingetrokken.",
            )
          }
          onResult={(challenge) => openResult(challenge.challengerId, challenge.defenderId, challenge.id, true)}
        />
      ) : null}

      {!tourneyOn && tab === "uitslagen" ? (
        <div className="flex flex-col gap-3">
          {props.onGroupResult ? (
            <button type="button" className="btn btn-brass w-full" onClick={() => setGroupOpen(true)}>
              Nieuwe uitslag
            </button>
          ) : null}
          <MatchList
            matches={withCurrentNames(matches, players)}
            eloChange={eloChange}
            onDelete={props.onDeleteResult && isPyramidAdmin(realMe) ? (match) => setPendingDelete(match) : undefined}
            onEdit={
              props.onEditResult
                ? (match) => {
                    if (!match.winnerId || !match.loserId || (match.sides?.length ?? 0) > 2) return;
                    setResultDraft({
                      leftId: match.winnerId,
                      rightId: match.loserId,
                      challengeId: null,
                      lockPair: true,
                      matchId: match.id,
                      leftScore: match.winnerScore,
                      rightScore: match.loserScore,
                      note: match.note,
                      swapped: match.swapped,
                      stipAwarded: match.stipAwarded,
                      playedOn: amsterdamDate(match.playedAt),
                      playedTime: amsterdamTime(match.playedAt),
                    });
                  }
                : undefined
            }
            canEdit={(match) =>
              (match.sides?.length ?? 0) <= 2 &&
              (match.winnerId === meId ||
                match.loserId === meId ||
                isPyramidAdmin(realMe) ||
                props.amOwner ||
                Boolean(me?.userId && match.recordedBy && match.recordedBy === me.userId))
            }
          />
        </div>
      ) : null}

      {!tourneyOn && tab === "deelnemers" ? (
        <PlayersTab
          players={wall}
          bench={bench}
          inviteCode={props.inviteCode}
          ladderName={props.name}
          elo={elo}
          onSelect={(id) => {
            setSelectedId(id);
            setListMode(true);
            setTab("piramide");
          }}
          amOwner={props.amOwner}
          onRestore={
            props.onRestore && isPyramidAdmin(realMe)
              ? (id) => void run(() => props.onRestore?.(id), "Briefje hangt weer onderaan.")
              : undefined
          }
          onAdd={props.onAdd ? (name) => void run(() => props.onAdd?.(name), "Naam onderaan gezet.") : undefined}
          onReset={props.onReset ? () => void run(props.onReset!, "Demo teruggezet naar de muur.") : undefined}
          mode={props.mode}
        />
      ) : null}

      <ChallengeDialog
        defender={players.find((player) => player.id === approach?.id) ?? null}
        me={me}
        kind={approach?.kind ?? "challenge"}
        onClose={() => setApproach(null)}
        onSubmit={(input) =>
          void run(async () => {
            const result = await props.onChallenge(input);
            setApproach(null);
            setTab("uitdagingen");
            const mailed = Boolean(result && result.mailed);
            const notify = Boolean(result && result.notify);
            toast.success(
              input.kind === "friendly"
                ? "Uitnodiging voor vrij spelen verstuurd."
                : input.kind === "invite"
                  ? "Uitnodiging verstuurd."
                  : mailed
                    ? "Uitdaging verstuurd. De mail is onderweg."
                    : notify
                      ? "Uitdaging verstuurd. De mail kon niet worden bezorgd."
                      : "Uitdaging verstuurd.",
            );
          })
        }
      />

      <GroupResultDialog
        open={groupOpen}
        players={wall}
        mustPlay={props.amOwner || isPyramidAdmin(realMe) ? null : meId}
        onClose={() => setGroupOpen(false)}
        onSubmit={(input) => {
          if (!props.onGroupResult) return;
          setGroupOpen(false);
          void run(async () => {
            const outcome = await props.onGroupResult!(input);
            toast.success(
              outcome.draw
                ? "Gelijkspel. De briefjes blijven hangen."
                : outcome.stipAwarded
                  ? `${outcome.winnerName} verdedigt de troon. +1 stip.`
                  : outcome.swapped
                    ? "De plekken van de partij zijn aangepast. Briefjes ertussen blijven hangen."
                    : "De piramide blijft staan.",
            );
          });
        }}
      />

      <ResultDialog
        draft={resultDraft}
        players={players}
        range={challengeRange}
        onClose={() => setResultDraft(null)}
        onChange={setResultDraft}
        onSubmit={(input) =>
          void run(async () => {
            const outcome =
              input.matchId && props.onEditResult
                ? await props.onEditResult({
                    matchId: input.matchId,
                    winnerScore: input.leftScore,
                    loserScore: input.rightScore,
                    note: input.note,
                    playedOn: input.playedOn,
                    playedTime: input.playedTime,
                  })
                : await props.onResult(input);
            setResultDraft(null);
            setTab("uitslagen");
            toast.success(input.matchId ? "Score bijgewerkt." : resultToast(outcome));
          })
        }
      />

      <div className="h-28" aria-hidden />

      <Dialog.Root open={Boolean(pendingRemove)} onOpenChange={(open) => !open && setPendingRemove(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-felt-deep/80" />
          <Dialog.Content className="sheet">
            <Dialog.Title className="font-display text-3xl italic">Briefje weghalen</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-ink/70">
              {pendingRemove?.name} gaat van de piramide. Het account en de naam blijven bewaard, zodat je het briefje
              later terug kunt zetten.
            </Dialog.Description>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="btn btn-ink flex-1"
                onClick={() => {
                  const player = pendingRemove;
                  setPendingRemove(null);
                  if (!player) return;
                  void run(() => props.onRemove?.(player.id), "Briefje staat naast de piramide.");
                }}
              >
                Weghalen
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setPendingRemove(null)}>
                Annuleren
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={Boolean(pendingDelete)} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-felt-deep/80" />
          <Dialog.Content className="sheet">
            <Dialog.Title className="font-display text-3xl italic">Uitslag verwijderen</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-ink/70">
              Deze uitslag verdwijnt. Als de partij de plekken nog niet daarna heeft verschoven, gaan die terug. De Elo
              wordt opnieuw berekend.
            </Dialog.Description>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="btn btn-ink flex-1"
                onClick={() => {
                  const match = pendingDelete;
                  setPendingDelete(null);
                  if (!match) return;
                  void run(() => props.onDeleteResult?.(match.id), "Uitslag verwijderd.");
                }}
              >
                Verwijderen
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setPendingDelete(null)}>
                Annuleren
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </Shell>
  );
}

function clampScale(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function PyramidBoard({
  rows,
  empty,
  selectedId,
  meId,
  latest,
  streaks,
  elo,
  eloChange,
  onSelect,
}: {
  rows: Player[][];
  empty: boolean;
  selectedId: string | null;
  meId: string | null;
  latest: Map<string, LastResult>;
  streaks: Map<string, number>;
  elo: Map<string, number>;
  eloChange: Map<string, Map<string, number>>;
  onSelect: (id: string) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(1);
  const fitRef = useRef(1);
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  const [scale, setScale] = useState(1);
  const fit =
    natural.w > 0 && frame.w > 0 ? Math.min(1, frame.w / natural.w, frame.h > 0 ? frame.h / natural.h : 1) : 1;
  const zoomed = fit < 0.98;

  useLayoutEffect(() => {
    const board = boardRef.current;
    const frameEl = frameRef.current;
    if (!board || !frameEl) return;
    const measure = () => {
      setNatural({ w: Math.max(board.scrollWidth, board.offsetWidth), h: Math.max(board.scrollHeight, board.offsetHeight) });
      const top = frameEl.getBoundingClientRect().top;
      setFrame({
        w: frameEl.clientWidth,
        h: Math.max(240, window.innerHeight - top - 12),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    observer.observe(frameEl);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [rows, empty]);

  useEffect(() => {
    setScale((current) => (current < fit ? fit : current));
  }, [fit]);

  useEffect(() => {
    scaleRef.current = scale;
    fitRef.current = fit;
  }, [fit, scale]);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const points = new Map<number, { x: number; y: number }>();
    let startDist = 0;
    let startScale = 1;
    const gap = () => {
      const [a, b] = [...points.values()];
      if (!a || !b) return 0;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const down = (event: PointerEvent) => {
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (points.size === 2) {
        startDist = gap();
        startScale = scaleRef.current;
      }
    };
    const move = (event: PointerEvent) => {
      if (!points.has(event.pointerId)) return;
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (points.size < 2 || startDist <= 0) return;
      event.preventDefault();
      setScale(clampScale(startScale * (gap() / startDist), fitRef.current, 1));
    };
    const up = (event: PointerEvent) => {
      points.delete(event.pointerId);
      if (points.size < 2) startDist = 0;
    };
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const delta = event.deltaY > 0 ? -0.06 : 0.06;
      setScale((current) => clampScale(current + delta, fitRef.current, 1));
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move, { passive: false });
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, []);

  const shown = clampScale(scale, fit, 1);

  return (
    <div className="mb-5">
      {zoomed ? (
        <div className="mb-3 flex items-center gap-2">
          <button
            type="button"
            className="btn btn-ghost size-10 min-h-0 shrink-0 px-0"
            aria-label="Uitzoomen"
            disabled={shown <= fit + 0.01}
            onClick={() => setScale((current) => clampScale(current - 0.08, fit, 1))}
          >
            <Minus className="size-4" />
          </button>
          <input
            type="range"
            className="h-2 min-w-0 flex-1 accent-brass"
            min={fit}
            max={1}
            step={0.01}
            value={shown}
            aria-label="Zoom de piramide"
            onChange={(event) => setScale(clampScale(Number(event.target.value), fit, 1))}
          />
          <button
            type="button"
            className="btn btn-ghost size-10 min-h-0 shrink-0 px-0"
            aria-label="Inzoomen"
            disabled={shown >= 0.99}
            onClick={() => setScale((current) => clampScale(current + 0.08, fit, 1))}
          >
            <Plus className="size-4" />
          </button>
          <button
            type="button"
            className={cn("btn h-10 min-h-0 shrink-0 px-3 text-sm", shown <= fit + 0.02 ? "btn-brass" : "btn-ghost")}
            onClick={() => setScale(fit)}
          >
            Hele piramide
          </button>
        </div>
      ) : null}
      <div ref={frameRef} className="w-full overflow-x-auto pb-2" style={{ touchAction: "pan-x pan-y" }}>
        {empty ? <p className="panel px-4 py-6 text-sm text-ivory-dim">Nog niemand heeft de code gebruikt.</p> : null}
        <div
          className="relative mx-auto"
          style={{
            width: natural.w ? natural.w * shown : undefined,
            height: natural.h ? natural.h * shown : undefined,
          }}
        >
          <div
            ref={boardRef}
            className="absolute top-0 left-0 flex w-max flex-col items-center gap-3 px-2 py-2"
            style={{ transform: `scale(${shown})`, transformOrigin: "top left" }}
          >
            {rows.map((row, rowIndex) => (
              <div key={rowIndex} className="flex justify-center gap-2">
                {row.map((player) => {
                  const tilt = [-1.3, 1.1, -0.5, 1.4, -1, 0.7][(player.rank + rowIndex) % 6] ?? 0;
                  const activeNote = player.id === selectedId;
                  return (
                    <button
                      key={player.id}
                      type="button"
                      onClick={() => onSelect(player.id)}
                      aria-pressed={activeNote}
                      className={cn(
                        "note relative flex min-h-28 w-28 shrink-0 flex-col items-center justify-center px-2 py-2 text-center text-ink",
                        activeNote && "z-10 ring-2 ring-brass ring-offset-2 ring-offset-felt",
                      )}
                      style={{ background: NOTE_BG[player.note], transform: `rotate(${activeNote ? 0 : tilt}deg)` }}
                    >
                      <span className="text-xs tabular-nums opacity-70" title="Plek en Elo">
                        #{player.rank} · {elo.get(player.id) ?? ELO_START}
                      </span>
                      <span className="font-display line-clamp-3 text-base leading-tight italic">{player.name}</span>
                      {(streaks.get(player.id) ?? 0) > 0 ? (
                        <span className="mt-1 text-xs font-semibold text-brass-deep">{streaks.get(player.id)} op rij</span>
                      ) : null}
                      {player.rank === 1 ? <Crown className="mt-1 size-4 text-brass-deep" /> : null}
                      {player.stippen > 0 ? (
                        <span className="mt-1 flex items-center gap-1" title={`${player.stippen} stippen`}>
                          {Array.from({ length: Math.min(player.stippen, 4) }, (_, index) => (
                            <span key={index} className="size-1.5 rounded-full bg-brass-deep" />
                          ))}
                          {player.stippen > 4 ? <span className="text-xs tabular-nums">{player.stippen}</span> : null}
                        </span>
                      ) : null}
                      {latest.get(player.id) ? (
                        <span className="mt-1 text-[10px] leading-tight font-semibold text-ink/80">
                          {latest.get(player.id)?.date}
                          <br />
                          {latest.get(player.id)?.line}{" "}
                          {fmtEloDelta(eloChange.get(latest.get(player.id)?.id ?? "")?.get(player.id) ?? 0)}
                        </span>
                      ) : null}
                      {player.id === meId ? (
                        <span className="mt-1 rounded-full bg-brass px-1.5 text-xs font-semibold tracking-wide text-ink uppercase">
                          Jij
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ShareSheet({
  label,
  title,
  description,
  text,
  url,
  compact = false,
}: {
  label: string;
  title: string;
  description: string;
  text: string;
  url: string;
  compact?: boolean;
}) {
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  return (
    <Dialog.Root>
      <Dialog.Trigger className={cn("btn", compact ? "btn-ghost h-9 min-h-0 px-3 text-sm" : "btn-brass h-9 min-h-0 px-3 text-sm")}>
        <Share2 className="size-4" />
        {label}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-felt-deep/80" />
        <Dialog.Content className="sheet">
          <Dialog.Title className="font-display text-3xl italic">{title}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-ink/70">{description}</Dialog.Description>
          <div className="mt-4 flex flex-col gap-2">
            <a className="btn btn-brass" href={whatsAppHref(text)}>
              WhatsApp
            </a>
            {canShare ? (
              <button
                type="button"
                className="btn btn-ivory"
                onClick={() => {
                  void navigator.share({ title, text, url }).catch(() => undefined);
                }}
              >
                Andere app
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                void navigator.clipboard?.writeText(url).then(
                  () => toast.success("Link gekopieerd."),
                  () => toast(url),
                );
              }}
            >
              Kopieer link
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ShareLadder({ name, code }: { name: string; code: string }) {
  const url = joinUrl(code);
  return (
    <ShareSheet
      label="Delen"
      title={`Deel ${name}`}
      description="De ontvanger opent de link, logt in en doet mee."
      text={joinMessage(name, url)}
      url={url}
    />
  );
}

function PlayerScores({
  player,
  players,
  matches,
  eloChange,
}: {
  player: Player;
  players: Player[];
  matches: Match[];
  eloChange: Map<string, Map<string, number>>;
}) {
  const lines = playerResults(withCurrentNames(matches, players), player.id);
  const wins = lines.filter((line) => line.result === "win").length;
  const losses = lines.filter((line) => line.result === "loss").length;
  const scored = lines.reduce((sum, line) => sum + line.mine, 0);
  const conceded = lines.reduce((sum, line) => sum + line.theirs, 0);
  return (
    <section className="panel p-4">
      <h2 className="font-display text-2xl italic">Scores van {player.name}</h2>
      {lines.length === 0 ? (
        <p className="mt-2 text-sm text-ivory-dim">Nog geen uitslagen.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2 border-y border-line py-3 text-center">
            <div>
              <p className="font-display text-2xl italic">{wins}</p>
              <p className="text-xs tracking-wide text-ivory-dim uppercase">Winst</p>
            </div>
            <div>
              <p className="font-display text-2xl italic">{losses}</p>
              <p className="text-xs tracking-wide text-ivory-dim uppercase">Verlies</p>
            </div>
            <div>
              <p className="font-display text-2xl italic tabular-nums">{scored}–{conceded}</p>
              <p className="text-xs tracking-wide text-ivory-dim uppercase">Score</p>
            </div>
          </div>
          <ul className="mt-3 flex flex-col gap-1.5">
            {lines.map((line) => {
              const swing = eloChange.get(line.id)?.get(player.id) ?? 0;
              return (
              <li key={line.id} className="flex items-center gap-2 text-sm">
                {line.result === "win" ? (
                  <Check className="size-4 shrink-0 text-brass" aria-label="Winst" />
                ) : line.result === "loss" ? (
                  <X className="size-4 shrink-0 text-ivory-dim" aria-label="Verlies" />
                ) : (
                  <Minus className="size-4 shrink-0 text-ivory-dim" aria-label="Gelijkspel" />
                )}
                <span className="shrink-0 text-ivory-dim">{fmtWhen(line.playedAt)}</span>
                <span className="shrink-0 font-display text-lg leading-none italic tabular-nums">{line.score}</span>
                <span
                  className={cn("shrink-0 tabular-nums", swing > 0 ? "text-brass" : "text-ivory-dim")}
                  title="Elo"
                >
                  {fmtEloDelta(swing)}
                </span>
                <span className="min-w-0 truncate">{line.against}</span>
              </li>
              );
            })}
          </ul>
          {wins + losses > 0 ? (
            <div className="mt-5 border-t border-line pt-4">
              <WinPie
                rows={[
                  { label: "Winst", value: wins, text: String(wins) },
                  { label: "Verlies", value: losses, text: String(losses) },
                ].filter((row) => row.value > 0)}
              />
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

function Versus({ player, me, matches }: { player: Player; me: Player; matches: Match[] }) {
  const compared = headToHead(matches, player.id, me.id);
  let theirs = 0;
  let mine = 0;
  for (const line of compared.lines) {
    if (line.left > line.right) theirs += 1;
    else if (line.right > line.left) mine += 1;
  }
  return (
    <section className="panel p-4">
      <h2 className="font-display text-2xl italic">Head to head</h2>
      <p className="mt-1 text-sm text-ivory-dim">
        {player.name} tegen {me.name}
      </p>
      <p className="mt-3 font-display text-3xl italic tabular-nums">
        {compared.leftTotal}–{compared.rightTotal}
      </p>
      {compared.lines.length === 0 ? (
        <p className="mt-2 text-sm text-ivory-dim">Jullie hebben nog niet tegen elkaar gespeeld.</p>
      ) : theirs + mine > 0 ? (
        <div className="mt-4">
          <WinPie
            rows={[
              { label: player.name, value: theirs, text: String(theirs) },
              { label: me.name, value: mine, text: String(mine) },
            ].filter((row) => row.value > 0)}
          />
        </div>
      ) : (
        <p className="mt-2 text-sm text-ivory-dim">Alleen gelijkspel.</p>
      )}
    </section>
  );
}

function PlayerPanel({
  player,
  me,
  range,
  amOwner,
  players,
  onChallenge,
  onResult,
  onNudge,
  onRemove,
}: {
  player: Player;
  me: Player | null;
  range: number;
  amOwner: boolean;
  players: Player[];
  onChallenge: () => void;
  onInvite: () => void;
  onFriendly: () => void;
  onResult: (leftId: string, rightId: string, lockPair: boolean) => void;
  onNudge?: (direction: -1 | 1) => void;
  onRemove?: () => void;
}) {
  const upward = me ? canChallengeUp(me.rank, player.rank, range) : false;
  const places = me ? Math.abs(me.rank - player.rank) : 0;
  const others = players.filter((other) => other.id !== player.id && isOnWall(other));
  let hint = "Kies een actie, of tik een ander briefje.";
  if (me && player.id === me.id) hint = "Dit ben jij. Iedereen kan je uitdagen.";
  else if (me && upward) hint = `${player.name} staat ${places} ${places === 1 ? "plaats" : "plaatsen"} boven je. Winst schuift de piramide.`;
  else if (me) hint = `${player.name} staat ${places} ${places === 1 ? "plaats" : "plaatsen"} van je af. De Elo wijzigt, de piramide alleen als de regels dat toelaten.`;

  return (
    <section className="panel p-3">
      <div className="flex flex-col gap-3">
        <div>
          <p className="text-xs tracking-widest text-brass uppercase">Plek {player.rank}</p>
          <h2 className="font-display text-2xl italic leading-tight">{player.name}</h2>
          <p className="text-sm text-ivory-dim">{hint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {me && player.id !== me.id ? (
            <button type="button" className="btn btn-brass h-10 min-h-0 text-sm" onClick={onChallenge}>
              Uitdagen
            </button>
          ) : null}
          {me && player.id !== me.id ? (
            <button type="button" className="btn btn-ivory h-10 min-h-0 text-sm" onClick={() => onResult(me.id, player.id, true)}>
              Uitslag
            </button>
          ) : null}
          {amOwner && others.length > 0 ? (
            <button
              type="button"
              className="btn btn-ghost h-10 min-h-0 text-sm"
              onClick={() => {
                const left = player.id === me?.id ? others[0] : player;
                const right = others.find((other) => other.id !== left?.id);
                if (!left || !right) return;
                onResult(left.id, right.id, false);
              }}
            >
              Uitslag invoeren
            </button>
          ) : null}
        </div>
      </div>
      {player.availability.length > 0 ? (
        <p className="mt-3 text-sm text-ivory-dim">
          Vrij: {player.availability.map((slot) => fmtSlot(slot)).join(" · ")}
        </p>
      ) : (
        <p className="mt-3 text-sm text-ivory-dim">Nog geen tijden doorgegeven.</p>
      )}
      {amOwner && onNudge ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-ghost h-10 min-h-0 text-sm" onClick={() => onNudge(-1)}>
            <ChevronUp className="size-4" /> Omhoog
          </button>
          <button type="button" className="btn btn-ghost h-10 min-h-0 text-sm" onClick={() => onNudge(1)}>
            <ChevronDown className="size-4" /> Omlaag
          </button>
        </div>
      ) : null}
      {onRemove ? (
        <div className="mt-3">
          <button type="button" className="btn btn-ghost h-10 min-h-0 text-sm" onClick={onRemove}>
            <Trash2 className="size-4" /> Van de ladder
          </button>
        </div>
      ) : null}
    </section>
  );
}

function ChallengeList({
  challenges,
  players,
  meId,
  amOwner,
  onRespond,
  onResult,
  empty = "Nog geen uitdagingen. Tik iemand boven je aan om uit te dagen, of iemand onder je om uit te nodigen.",
}: {
  challenges: Challenge[];
  players: Player[];
  meId: string | null;
  amOwner: boolean;
  onRespond: (id: string, action: "accept" | "decline" | "cancel") => void;
  onResult: (challenge: Challenge) => void;
  empty?: string;
}) {
  const name = (id: string) => players.find((player) => player.id === id)?.name ?? "Onbekend";
  const [showPlayed, setShowPlayed] = useState(false);
  const played = challenges.filter((challenge) => challenge.status === "played" || challenge.status === "expired");
  const shown = showPlayed ? challenges : challenges.filter((challenge) => challenge.status !== "played" && challenge.status !== "expired");
  if (challenges.length === 0) {
    return <p className="panel p-4 text-sm text-ivory-dim">{empty}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {played.length > 0 ? (
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" checked={showPlayed} onChange={(event) => setShowPlayed(event.target.checked)} />
          Toon gespeelde uitdagingen
        </label>
      ) : null}
      {shown.length === 0 ? (
        <p className="panel p-4 text-sm text-ivory-dim">Geen open uitdagingen.</p>
      ) : (
    <ul className="flex flex-col gap-2">
      {shown.map((challenge) => {
        const mine = challenge.challengerId === meId;
        const againstMe = challenge.defenderId === meId;
        const open = challenge.status === "open" || challenge.status === "accepted";
        return (
          <li key={challenge.id} className="panel p-4">
            <p className="font-display text-xl italic">
              {challenge.kind === "friendly"
                ? `${name(challenge.challengerId)} nodigt ${name(challenge.defenderId)} uit om vrij te spelen`
                : challenge.kind === "invite"
                  ? `${name(challenge.challengerId)} nodigt ${name(challenge.defenderId)} uit`
                  : `${name(challenge.challengerId)} daagt ${name(challenge.defenderId)} uit`}
            </p>
            <p className="text-sm text-ivory-dim">
              {challengeWhen(challenge)} · {labelStatus(challenge.status)}
              {challenge.message ? ` · ${challenge.message}` : ""}
            </p>
            {open ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {challenge.status === "open" && againstMe ? (
                  <>
                    <button type="button" className="btn btn-brass h-10 min-h-0 text-sm" onClick={() => onRespond(challenge.id, "accept")}>
                      Accepteren
                    </button>
                    <button type="button" className="btn btn-ghost h-10 min-h-0 text-sm" onClick={() => onRespond(challenge.id, "decline")}>
                      Afwijzen
                    </button>
                  </>
                ) : challenge.status === "open" ? (
                  <p className="basis-full text-sm text-ivory-dim">Alleen {name(challenge.defenderId)} kan accepteren.</p>
                ) : null}
                {(mine || amOwner) && (
                  <button type="button" className="btn btn-ghost h-10 min-h-0 text-sm" onClick={() => onRespond(challenge.id, "cancel")}>
                    Intrekken
                  </button>
                )}
                {(mine || againstMe || amOwner) && (
                  <button type="button" className="btn btn-ivory h-10 min-h-0 text-sm" onClick={() => onResult(challenge)}>
                    Uitslag
                  </button>
                )}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
      )}
    </div>
  );
}

function labelStatus(status: Challenge["status"]) {
  if (status === "open") return "open";
  if (status === "accepted") return "afgesproken";
  if (status === "declined") return "afgewezen";
  if (status === "played") return "gespeeld";
  if (status === "expired") return "vervallen";
  return "ingetrokken";
}

function matchEloLine(match: Match, eloChange: Map<string, Map<string, number>>) {
  const applied = eloChange.get(match.id);
  if (!applied) return "";
  const people =
    match.sides && match.sides.length >= 2
      ? match.sides
      : [
          { id: match.winnerId ?? "", name: match.winnerName },
          { id: match.loserId ?? "", name: match.loserName },
        ];
  return people
    .filter((person) => person.id)
    .map((person) => `${person.name} ${fmtEloDelta(applied.get(person.id) ?? 0)}`)
    .join(" · ");
}

function MatchList({
  matches,
  eloChange,
  onEdit,
  onDelete,
  canEdit,
  empty = "Nog geen partijen. De eerste uitslag komt hier te staan.",
}: {
  matches: Match[];
  eloChange: Map<string, Map<string, number>>;
  onEdit?: (match: Match) => void;
  onDelete?: (match: Match) => void;
  canEdit?: (match: Match) => boolean;
  empty?: string;
}) {
  const shown = [...matches].sort((a, b) => {
    const aAt = new Date(a.playedAt).getTime();
    const bAt = new Date(b.playedAt).getTime();
    return bAt - aAt || new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime() || b.id.localeCompare(a.id);
  });
  if (matches.length === 0) {
    return <p className="panel p-4 text-sm text-ivory-dim">{empty}</p>;
  }
  return (
    <ul className="flex flex-col gap-2">
      {shown.map((match) => (
        <li key={match.id} className="panel flex flex-col gap-2 p-4">
          <p className="font-display text-xl italic">{matchSummary(match)}</p>
          <p className="text-sm tabular-nums text-ivory-dim">{matchEloLine(match, eloChange)}</p>
          <p className="text-sm text-ivory-dim">
            {fmtWhen(match.playedAt)}
            {match.note ? ` · ${match.note}` : ""}
          </p>
          {onEdit && canEdit?.(match) ? (
            <button type="button" className="btn btn-ghost h-10 min-h-0 self-start text-sm" onClick={() => onEdit(match)}>
              Wijzig score
            </button>
          ) : null}
          {onDelete ? (
            <button type="button" className="btn btn-ghost h-10 min-h-0 self-start text-sm" onClick={() => onDelete(match)}>
              <Trash2 className="size-4" /> Verwijderen
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function PlayersTab({
  players,
  bench,
  inviteCode,
  ladderName,
  elo,
  onSelect,
  amOwner,
  onAdd,
  onReset,
  onRestore,
  mode,
}: {
  players: Player[];
  bench: Player[];
  inviteCode?: string;
  ladderName: string;
  elo: Map<string, number>;
  onSelect: (id: string) => void;
  amOwner: boolean;
  onAdd?: (name: string) => void;
  onReset?: () => void;
  onRestore?: (id: string) => void;
  mode: "demo" | "live";
}) {
  const [name, setName] = useState("");
  const [onlyJoined, setOnlyJoined] = useState(true);
  const [sort, setSort] = useState<"piramide" | "elo">("piramide");
  const shown = (onlyJoined ? players.filter((player) => player.userId) : players)
    .slice()
    .sort((a, b) =>
      sort === "elo"
        ? (elo.get(b.id) ?? ELO_START) - (elo.get(a.id) ?? ELO_START) || a.rank - b.rank
        : a.rank - b.rank,
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          aria-pressed={sort === "piramide"}
          className={cn("btn h-10 min-h-0 text-sm", sort === "piramide" ? "btn-brass" : "btn-ghost")}
          onClick={() => setSort("piramide")}
        >
          Piramide
        </button>
        <button
          type="button"
          aria-pressed={sort === "elo"}
          className={cn("btn h-10 min-h-0 text-sm", sort === "elo" ? "btn-brass" : "btn-ghost")}
          onClick={() => setSort("elo")}
        >
          Elo
        </button>
        <button
          type="button"
          aria-pressed={onlyJoined}
          className={cn("btn h-10 min-h-0 text-sm", onlyJoined ? "btn-brass" : "btn-ghost")}
          onClick={() => setOnlyJoined((value) => !value)}
        >
          Alleen aangemeld
        </button>
      </div>
      {shown.length === 0 ? (
        <p className="panel px-4 py-6 text-sm text-ivory-dim">Nog niemand heeft de code gebruikt.</p>
      ) : (
        <ol className="panel divide-y divide-line">
          {shown.map((player, index) => {
            const seatUrl = inviteCode ? joinUrl(inviteCode, player.id) : "";
            return (
              <li key={player.id} className="flex items-center gap-2 pr-2">
                <button
                  type="button"
                  onClick={() => onSelect(player.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left"
                >
                  <span className="w-8 shrink-0 tabular-nums text-brass">{sort === "elo" ? index + 1 : player.rank}</span>
                  <span className="font-display flex-1 truncate text-lg italic">{player.name}</span>
                  <span className="text-right text-sm text-ivory-dim">
                    <span className="tabular-nums text-ivory" title="Elo">
                      {elo.get(player.id) ?? ELO_START}
                    </span>
                    {player.userId ? " · aangemeld" : ""}
                    {player.stippen > 0 ? ` · ${player.stippen} stip` : ""}
                  </span>
                </button>
                {!player.userId && seatUrl ? (
                  <ShareSheet
                    compact
                    label="Link"
                    title={`Briefje van ${player.name}`}
                    description="Wie de link opent, wordt aan dit briefje gekoppeld."
                    text={seatMessage(ladderName, player.name, seatUrl)}
                    url={seatUrl}
                  />
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
      {bench.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-2xl italic">Naast de piramide</h2>
          <p className="text-sm text-ivory-dim">Het account en de naam blijven bewaard.</p>
          <ul className="panel divide-y divide-line">
            {bench.map((player) => (
              <li key={player.id} className="flex items-center gap-2 px-4 py-3">
                <span className="font-display flex-1 text-lg italic">{player.name}</span>
                <span className="tabular-nums text-sm text-ivory" title="Elo">
                  {elo.get(player.id) ?? ELO_START}
                </span>
                <span className="text-sm text-ivory-dim">{player.userId ? "aangemeld" : "naam"}</span>
                {onRestore ? (
                  <button type="button" className="btn btn-brass h-10 min-h-0 text-sm" onClick={() => onRestore(player.id)}>
                    Terugzetten
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {amOwner && onAdd ? (
        <form
          className="panel flex flex-col gap-2 p-4 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            onAdd(name);
            setName("");
          }}
        >
          <input
            className="field"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nieuwe naam onderaan"
            aria-label="Nieuwe naam"
          />
          <button type="submit" className="btn btn-brass">
            <Plus className="size-4" /> Inschrijven
          </button>
        </form>
      ) : null}
      {mode === "demo" && onReset ? (
        <button type="button" className="btn btn-ghost self-start" onClick={onReset}>
          Zet de muur terug
        </button>
      ) : null}
    </div>
  );
}

function ChallengeDialog({
  defender,
  me,
  kind,
  onClose,
  onSubmit,
}: {
  defender: Player | null;
  me: Player | null;
  kind: "challenge" | "invite" | "friendly";
  onClose: () => void;
  onSubmit: (input: {
    defenderId: string;
    day: number | null;
    startMin: number | null;
    message: string;
    kind: "challenge" | "invite" | "friendly";
    playOn: string | null;
  }) => void;
}) {
  const overlaps = me && defender ? overlapSlots(me.availability, defender.availability) : [];
  const [choice, setChoice] = useState("none");
  const [message, setMessage] = useState("");
  const [playOn, setPlayOn] = useState(() => amsterdamDate());

  useEffect(() => {
    setChoice(overlaps.length > 0 ? "0" : "none");
    setMessage("");
    setPlayOn(amsterdamDate());
  }, [defender?.id, overlaps.length]);

  return (
    <Dialog.Root open={Boolean(defender)} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-felt-deep/80" />
        <Dialog.Content className="sheet">
          <Dialog.Title className="font-display text-3xl italic">
            {kind === "friendly"
              ? `Vrij spelen met ${defender?.name}`
              : kind === "invite"
                ? `Nodig ${defender?.name} uit`
                : `Daag ${defender?.name} uit`}
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-ink/70">
            {kind === "friendly"
              ? "Te ver voor een uitdaging. De uitslag telt mee, de piramide blijft staan."
              : "Spreek een moment af, of laat het open. Na de partij vul je de uitslag in."}
          </Dialog.Description>
          <form
            className="mt-4 flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!defender || !/^\d{4}-\d{2}-\d{2}$/.test(playOn)) return;
              if (choice === "none") {
                onSubmit({ defenderId: defender.id, day: null, startMin: null, message, kind, playOn });
                return;
              }
              const slot = overlaps[Number(choice)];
              if (!slot) return;
              onSubmit({ defenderId: defender.id, day: slot.day, startMin: slot.startMin, message, kind, playOn });
            }}
          >
            {overlaps.length > 0 ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">Jullie overlappen</legend>
                {overlaps.map((slot, index) => (
                  <label key={`${slot.day}-${slot.startMin}`} className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="slot"
                      checked={choice === String(index)}
                      onChange={() => setChoice(String(index))}
                    />
                    {fmtSlot(slot)}
                  </label>
                ))}
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="slot" checked={choice === "none"} onChange={() => setChoice("none")} />
                  Tijd nog open
                </label>
              </fieldset>
            ) : (
              <p className="text-sm text-ink/70">
                {kind === "friendly"
                  ? "Geen verplichte tijd. Spreek het zelf af."
                  : kind === "invite"
                    ? "Geen overlappende tijden. Nodig toch uit en spreek het zelf af."
                    : "Geen overlappende tijden. Daag toch uit en spreek het zelf af."}
              </p>
            )}
            <label className="flex flex-col gap-1 text-sm">
              Datum
              <input className="field-ink" type="date" required value={playOn} onChange={(event) => setPlayOn(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Bericht
              <input
                className="field-ink"
                value={message}
                maxLength={140}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Bijvoorbeeld: na de lunch, één partij"
              />
            </label>
            <div className="flex gap-2">
              <button type="submit" className="btn btn-ink flex-1">
                Verstuur
              </button>
              <Dialog.Close type="button" className="btn btn-quiet">
                Terug
              </Dialog.Close>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ResultDialog({
  draft,
  players,
  range,
  onClose,
  onChange,
  onSubmit,
}: {
  draft: ResultDraft | null;
  players: Player[];
  range: number;
  onClose: () => void;
  onChange: (draft: ResultDraft) => void;
  onSubmit: (input: {
    leftId: string;
    rightId: string;
    leftScore: number;
    rightScore: number;
    note: string;
    challengeId: string | null;
    matchId?: string;
    playedOn: string;
    playedTime: string;
  }) => void;
}) {
  const [leftScore, setLeftScore] = useState(draft?.leftScore ?? 0);
  const [rightScore, setRightScore] = useState(draft?.rightScore ?? 0);
  const [note, setNote] = useState(draft?.note ?? "");
  const [playedOn, setPlayedOn] = useState(draft?.playedOn || amsterdamDate());
  const [playedTime, setPlayedTime] = useState(draft?.playedTime || amsterdamTime());
  const left = players.find((player) => player.id === draft?.leftId) ?? null;
  const right = players.find((player) => player.id === draft?.rightId) ?? null;
  const wall = players.filter(isOnWall);
  const opponents =
    left && !draft?.lockPair ? wall.filter((player) => player.id !== left.id) : [];
  const editing = Boolean(draft?.matchId);

  useEffect(() => {
    if (!draft) return;
    setLeftScore(draft.leftScore ?? 0);
    setRightScore(draft.rightScore ?? 0);
    setNote(draft.note ?? "");
    setPlayedOn(draft.playedOn || amsterdamDate());
    setPlayedTime(draft.playedTime || amsterdamTime());
  }, [draft]);

  const preview = useMemo(() => {
    if (!left || !right || !draft) return null;
    try {
      if (
        draft.matchId &&
        sameOutcome(draft.leftScore ?? 0, draft.rightScore ?? 0, leftScore, rightScore)
      ) {
        const draw = leftScore === rightScore;
        const leftWins = leftScore >= rightScore;
        return {
          winnerId: leftWins ? left.id : right.id,
          loserId: leftWins ? right.id : left.id,
          winnerName: leftWins ? left.name : right.name,
          loserName: leftWins ? right.name : left.name,
          winnerScore: leftWins ? leftScore : rightScore,
          loserScore: leftWins ? rightScore : leftScore,
          winnerRankBefore: left.rank,
          loserRankBefore: right.rank,
          swapped: false,
          stipAwarded: false,
          draw,
          players,
        };
      }
      if (draft.matchId) {
        return reviseMatch(
          players,
          {
            winnerId: draft.leftId,
            loserId: draft.rightId,
            swapped: Boolean(draft.swapped),
            stipAwarded: Boolean(draft.stipAwarded),
          },
          leftScore,
          rightScore,
        );
      }
      return scoreMatch(wall, left.id, right.id, leftScore, rightScore, range);
    } catch {
      return null;
    }
  }, [draft, left, right, leftScore, rightScore, players, wall, range]);

  const undecided = !editing && leftScore === 0 && rightScore === 0;

  return (
    <Dialog.Root
      open={Boolean(draft)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-felt-deep/80" />
        <Dialog.Content className="sheet">
          <Dialog.Title className="font-display text-3xl italic">{editing ? "Score wijzigen" : "Uitslag"}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-ink/70">
            Tik op wie gewonnen heeft. Een partij is meestal 1–0. De score kun je daarna nog aanpassen.
          </Dialog.Description>
          {left && draft && !draft.lockPair ? (
            <div className="mt-4">
              <p className="mb-2 text-sm">Tegen wie speelde {left.name}?</p>
              <div className="grid grid-cols-2 gap-2">
                {opponents.map((player) => (
                  <button
                    key={player.id}
                    type="button"
                    className={cn(
                      "rounded-xl border px-3 py-3 text-left",
                      draft.rightId === player.id ? "border-ink bg-ink text-ivory" : "border-ink/20",
                    )}
                    onClick={() => onChange({ ...draft, rightId: player.id })}
                  >
                    <span className="block text-xs opacity-70">Plek {player.rank}</span>
                    <span className="font-display text-xl italic leading-tight">{player.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {left && right ? (
            <div className="mt-4">
              <ScoreChooser
                people={[
                  { id: left.id, name: left.name },
                  { id: right.id, name: right.name },
                ]}
                scores={{ [left.id]: leftScore, [right.id]: rightScore }}
                onScores={(next) => {
                  setLeftScore(next[left.id] ?? 0);
                  setRightScore(next[right.id] ?? 0);
                }}
              />
            </div>
          ) : null}
          <p className="mt-3 text-sm text-ink/80">
            {undecided
              ? "Tik op de winnaar, of kies gelijkspel."
              : preview
                ? preview.draw
                  ? "Gelijkspel. De briefjes blijven hangen."
                  : preview.stipAwarded
                    ? `${preview.winnerName} verdedigt de troon. +1 stip.`
                    : preview.swapped
                      ? `${preview.winnerName} en ${preview.loserName} wisselen van plaats.`
                      : `${preview.winnerName} wint. De piramide blijft staan. De Elo wijzigt wel.`
                : "Deze uitslag kan niet worden opgeslagen."}
          </p>
          <WhenFields playedOn={playedOn} playedTime={playedTime} onDate={setPlayedOn} onTime={setPlayedTime} />
          <label className="mt-3 flex flex-col gap-1 text-sm">
            Notitie
            <input
              className="field-ink"
              value={note}
              maxLength={140}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optioneel"
            />
          </label>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              className="btn btn-ink flex-1"
              disabled={!preview || !draft || undecided}
              onClick={() =>
                draft &&
                onSubmit({
                  leftId: draft.leftId,
                  rightId: draft.rightId,
                  leftScore,
                  rightScore,
                  note,
                  playedOn,
                  playedTime,
                  challengeId: draft.challengeId,
                  matchId: draft.matchId,
                })
              }
            >
              {editing ? "Score bijwerken" : "Uitslag opslaan"}
            </button>
            <Dialog.Close type="button" className="btn btn-quiet">
              Terug
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function GroupResultDialog({
  open,
  players,
  mustPlay,
  onClose,
  onSubmit,
}: {
  open: boolean;
  players: Player[];
  mustPlay: string | null;
  onClose: () => void;
  onSubmit: (input: { sides: { id: string; score: number }[]; note: string; playedOn: string; playedTime: string }) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [chosen, setChosen] = useState(false);
  const [step, setStep] = useState<"who" | "score">("who");
  const [multi, setMulti] = useState(false);
  const [note, setNote] = useState("");
  const [playedOn, setPlayedOn] = useState(amsterdamDate());
  const [playedTime, setPlayedTime] = useState(amsterdamTime());
  const wall = players
    .filter((player) => isOnWall(player) && player.userId)
    .sort((a, b) => (a.id === mustPlay ? -1 : b.id === mustPlay ? 1 : a.rank - b.rank));

  useEffect(() => {
    if (!open) return;
    setPicked(mustPlay ? [mustPlay] : []);
    setScores({});
    setChosen(false);
    setStep("who");
    setMulti(!mustPlay);
    setNote("");
    setPlayedOn(amsterdamDate());
    setPlayedTime(amsterdamTime());
  }, [open, mustPlay]);
  const sides = picked.map((id) => ({ id, score: scores[id] ?? 0 }));
  const missingSelf = Boolean(mustPlay && !picked.includes(mustPlay));
  const preview = useMemo(() => {
    if (sides.length < 2) return null;
    try {
      return settleGroup(players, sides);
    } catch {
      return null;
    }
  }, [players, picked, scores]);

  function toggle(id: string) {
    if (id === mustPlay) return;
    setChosen(false);
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
    setScores((current) => ({ ...current, [id]: current[id] ?? 0 }));
  }

  function playDuo(opponentId: string) {
    if (!mustPlay) return;
    setPicked([mustPlay, opponentId]);
    setScores({ [mustPlay]: 0, [opponentId]: 0 });
    setChosen(false);
    setStep("score");
  }

  const moved = preview?.places.filter((place) => place.rankBefore !== place.rankAfter) ?? [];
  const hint = step === "who"
    ? multi
      ? "Kies iedereen die meedeed. Minstens twee."
      : "Kies je tegenstander."
    : !chosen
      ? "Tik op wie gewonnen heeft, of kies gelijkspel."
      : !preview
        ? "Kies minstens twee spelers."
        : missingSelf
          ? "Je moet zelf meedoen, of beheerder zijn."
          : preview.draw
            ? "Gelijkspel. De briefjes blijven hangen."
            : moved.length === 0
              ? "De winnaar blijft op zijn plek. De Elo wijzigt wel."
              : `${moved.map((place) => `${place.name} naar plek ${place.rankAfter}`).join(", ")}.`;
  const playing = wall.filter((player) => picked.includes(player.id));
  const others = wall.filter((player) => player.id !== mustPlay);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-felt-deep/80" />
        <Dialog.Content className="sheet">
          <Dialog.Title className="font-display text-3xl italic">Nieuwe uitslag</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-ink/70">{hint}</Dialog.Description>
          {step === "who" ? (
            <div className="mt-4 flex flex-col gap-3">
              {wall.length === 0 ? <p className="text-sm text-ink/70">Nog geen actieve deelnemers.</p> : null}
              {!multi && mustPlay ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {others.map((player) => (
                      <button
                        key={player.id}
                        type="button"
                        className="rounded-xl border border-ink/20 px-3 py-3 text-left"
                        onClick={() => playDuo(player.id)}
                      >
                        <span className="block text-xs text-ink/50">Plek {player.rank}</span>
                        <span className="font-display text-xl italic leading-tight">{player.name}</span>
                      </button>
                    ))}
                  </div>
                  <button type="button" className="btn btn-quiet" onClick={() => setMulti(true)}>
                    Meer dan twee spelers
                  </button>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {wall.map((player) => {
                      const on = picked.includes(player.id);
                      const locked = player.id === mustPlay;
                      return (
                        <button
                          key={player.id}
                          type="button"
                          aria-pressed={on}
                          className={cn(
                            "rounded-xl border px-3 py-3 text-left",
                            on ? "border-ink bg-ink text-ivory" : "border-ink/20",
                          )}
                          onClick={() => toggle(player.id)}
                        >
                          <span className="block text-xs opacity-70">
                            {locked ? "Jij" : `Plek ${player.rank}`}
                          </span>
                          <span className="font-display text-xl italic leading-tight">{player.name}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    {mustPlay ? (
                      <button type="button" className="btn btn-quiet" onClick={() => setMulti(false)}>
                        Eén tegenstander
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ink flex-1"
                      disabled={picked.length < 2}
                      onClick={() => {
                        setScores(Object.fromEntries(picked.map((id) => [id, 0])));
                        setChosen(false);
                        setStep("score");
                      }}
                    >
                      Verder
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="mt-4 flex flex-col gap-3">
              <ScoreChooser
                people={playing.map((player) => ({ id: player.id, name: player.name }))}
                scores={scores}
                onScores={(next) => {
                  setScores(next);
                  setChosen(true);
                }}
              />
              <WhenFields playedOn={playedOn} playedTime={playedTime} onDate={setPlayedOn} onTime={setPlayedTime} />
              <label className="flex flex-col gap-1 text-sm">
                Notitie
                <input
                  className="field-ink"
                  value={note}
                  maxLength={140}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Optioneel"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-ink flex-1"
                  disabled={!preview || !chosen || missingSelf}
                  onClick={() => onSubmit({ sides, note, playedOn, playedTime })}
                >
                  Uitslag opslaan
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => setStep("who")}>
                  Terug
                </button>
              </div>
            </div>
          )}
          {step === "who" ? (
            <Dialog.Close type="button" className="btn btn-quiet mt-4">
              Sluiten
            </Dialog.Close>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ScoreChooser({
  people,
  scores,
  onScores,
}: {
  people: { id: string; name: string }[];
  scores: Record<string, number>;
  onScores: (next: Record<string, number>) => void;
}) {
  const ids = people.map((person) => person.id);
  const top = Math.max(0, ...ids.map((id) => scores[id] ?? 0));
  const leaders = ids.filter((id) => (scores[id] ?? 0) === top);
  const draw = leaders.length !== 1 || top === 0;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">Wie heeft gewonnen?</p>
      <div className={cn("grid gap-2", people.length > 2 ? "grid-cols-1" : "grid-cols-2")}>
        {people.map((person) => {
          const value = scores[person.id] ?? 0;
          const won = !draw && leaders[0] === person.id;
          return (
            <div
              key={person.id}
              className={cn("rounded-xl border p-3", won ? "border-ink bg-ink text-ivory" : "border-ink/20")}
            >
              <button type="button" className="w-full text-left" onClick={() => onScores(awardWin(ids, person.id))}>
                <span className="block text-xs tracking-wide uppercase opacity-70">
                  {won ? "Gewonnen" : draw && top > 0 ? "Gelijk" : "Tik om te winnen"}
                </span>
                <span className="font-display block text-2xl italic leading-tight">{person.name}</span>
              </button>
              <div className="mt-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  className={cn(
                    "flex size-11 items-center justify-center rounded-lg border",
                    won ? "border-ivory/40" : "border-ink/20",
                  )}
                  aria-label={`${person.name} minder`}
                  onClick={() => onScores({ ...scores, [person.id]: Math.max(0, value - 1) })}
                >
                  <Minus className="size-4" />
                </button>
                <span className="font-display text-3xl tabular-nums">{value}</span>
                <button
                  type="button"
                  className={cn(
                    "flex size-11 items-center justify-center rounded-lg border",
                    won ? "border-ivory/40" : "border-ink/20",
                  )}
                  aria-label={`${person.name} meer`}
                  onClick={() => onScores({ ...scores, [person.id]: Math.min(15, value + 1) })}
                >
                  <Plus className="size-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className={cn("btn", draw && top > 0 ? "btn-ink" : "btn-quiet")}
        onClick={() => onScores(awardDraw(ids))}
      >
        Gelijkspel
      </button>
    </div>
  );
}

function WhenFields({
  playedOn,
  playedTime,
  onDate,
  onTime,
}: {
  playedOn: string;
  playedTime: string;
  onDate: (value: string) => void;
  onTime: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const today = amsterdamDate();
  const label = playedOn === today ? `Vandaag · ${playedTime}` : `${fmtPlainDate(playedOn)} · ${playedTime}`;
  return (
    <div>
      <button type="button" className="text-sm text-ink/70 underline decoration-ink/30 underline-offset-2" onClick={() => setOpen((value) => !value)}>
        {label}
      </button>
      {open ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-sm">
            Datum
            <input type="date" className="field-ink" value={playedOn} max={today} onChange={(event) => onDate(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Tijd
            <input type="time" className="field-ink" value={playedTime} onChange={(event) => onTime(event.target.value)} />
          </label>
        </div>
      ) : null}
    </div>
  );
}

function awardWin(ids: string[], winnerId: string) {
  return Object.fromEntries(ids.map((id) => [id, id === winnerId ? 1 : 0]));
}

function awardDraw(ids: string[]) {
  return Object.fromEntries(ids.map((id) => [id, 1]));
}
