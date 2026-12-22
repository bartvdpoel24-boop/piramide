import { useMemo, useState } from "react";
import { amsterdamDate, amsterdamTime, fmtWhen } from "@/lib/pyramid/format";
import { withCurrentNames } from "@/lib/pyramid/stats";
import type { Match, Player, Tournament } from "@/lib/pyramid/types";
import { cn } from "@/lib/cn";

type Tab = "lijst" | "deelnemers" | "uitslagen";

export function TournamentMode({
  players,
  tournaments,
  matches,
  meId,
  tab,
  tournamentId,
  onOpen,
  onTab,
  onCreate,
  onSetPlayers,
  onResult,
}: {
  players: Player[];
  tournaments: Tournament[];
  matches: Match[];
  meId: string | null;
  tab: Tab;
  tournamentId: string | null;
  onOpen: (id: string | null) => void;
  onTab: (tab: Tab) => void;
  onCreate: (input: { name: string; playerIds: string[] }) => Promise<string>;
  onSetPlayers: (id: string, playerIds: string[]) => Promise<void>;
  onResult: (input: {
    tournamentId: string;
    leftId: string;
    rightId: string;
    leftScore: number;
    rightScore: number;
    playedOn: string;
    playedTime: string;
  }) => Promise<void>;
}) {
  const tournament = tournaments.find((item) => item.id === tournamentId) ?? null;
  const field = players.filter((player) => player.active !== false);
  const members = tournament ? field.filter((player) => tournament.playerIds.includes(player.id)) : [];
  const games = withCurrentNames(
    matches
      .filter((match) => match.tournamentId === tournament?.id)
      .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime() || String(b.createdAt).localeCompare(String(a.createdAt))),
    players,
  );

  if (tab === "lijst" || !tournament) {
    return (
      <TournamentList
        players={field}
        tournaments={tournaments}
        meId={meId}
        onCreate={async (input) => {
          const id = await onCreate(input);
          onOpen(id);
          onTab("deelnemers");
        }}
        onOpen={(id) => {
          onOpen(id);
          onTab("deelnemers");
        }}
      />
    );
  }

  if (tab === "deelnemers") {
    return (
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-3xl italic">{tournament.name}</h2>
        <p className="text-sm text-ivory-dim">Alleen deze spelers doen mee. De piramide schuift niet.</p>
        <ul className="flex flex-col gap-2">
          {field.map((player) => {
            const inIt = tournament.playerIds.includes(player.id);
            return (
              <li key={player.id}>
                <button
                  type="button"
                  className={cn("panel flex w-full items-center justify-between p-4 text-left", inIt ? "border-brass" : "")}
                  onClick={() => {
                    const next = inIt
                      ? tournament.playerIds.filter((id) => id !== player.id)
                      : [...tournament.playerIds, player.id];
                    if (next.length < 2) return;
                    void onSetPlayers(tournament.id, next);
                  }}
                >
                  <span className="font-display text-xl italic">{player.name}</span>
                  <span className="text-sm text-ivory-dim">{inIt ? "doet mee" : "eraf"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-3xl italic">{tournament.name}</h2>
      <Standings players={members} matches={games} />
      <ResultForm
        players={members}
        meId={meId}
        onSave={(input) => onResult({ tournamentId: tournament.id, ...input })}
      />
      {games.length === 0 ? (
        <p className="panel p-4 text-sm text-ivory-dim">Nog geen uitslagen in dit toernooi.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {games.map((match) => (
            <li key={match.id} className="panel p-4">
              <p className="font-display text-xl italic">
                {match.winnerName} {match.winnerScore}–{match.loserScore} {match.loserName}
              </p>
              <p className="text-sm text-ivory-dim">{match.winnerScore === match.loserScore ? "Gelijkspel · " : ""}{fmtWhen(match.playedAt)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TournamentList({
  players,
  tournaments,
  meId,
  onCreate,
  onOpen,
}: {
  players: Player[];
  tournaments: Tournament[];
  meId: string | null;
  onCreate: (input: { name: string; playerIds: string[] }) => Promise<void>;
  onOpen: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>(() => players.map((player) => player.id));
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-3xl italic">Nieuw toernooi</h2>
        <p className="text-sm text-ivory-dim">Deelnemers en uitslagen blijven bij dit toernooi. De piramide verandert niet.</p>
        <input className="field" value={name} placeholder="Naam" onChange={(event) => setName(event.target.value)} />
        <ul className="flex flex-col gap-2">
          {players.map((player) => {
            const on = picked.includes(player.id);
            return (
              <li key={player.id}>
                <button
                  type="button"
                  className={cn("panel flex w-full items-center justify-between p-3 text-left", on ? "border-brass" : "")}
                  onClick={() => setPicked((ids) => (on ? ids.filter((id) => id !== player.id) : [...ids, player.id]))}
                >
                  <span>{player.name}{player.id === meId ? " · jij" : ""}</span>
                  <span className="text-sm text-ivory-dim">{on ? "mee" : "niet"}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          className="btn btn-brass"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onCreate({ name, playerIds: picked }).finally(() => setBusy(false));
          }}
        >
          Start toernooi
        </button>
      </section>
      {tournaments.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-2xl italic">Bezig en gespeeld</h2>
          <ul className="flex flex-col gap-2">
            {tournaments.map((tournament) => (
              <li key={tournament.id}>
                <button type="button" className="panel w-full p-4 text-left" onClick={() => onOpen(tournament.id)}>
                  <span className="font-display block text-xl italic">{tournament.name}</span>
                  <span className="text-sm text-ivory-dim">{tournament.playerIds.length} deelnemers</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Standings({ players, matches }: { players: Player[]; matches: Match[] }) {
  const rows = useMemo(() => {
    const table = new Map(players.map((player) => [player.id, { name: player.name, wins: 0, losses: 0, draws: 0 }]));
    for (const match of matches) {
      const draw = match.winnerScore === match.loserScore;
      const winner = match.winnerId ? table.get(match.winnerId) : undefined;
      const loser = match.loserId ? table.get(match.loserId) : undefined;
      if (draw) {
        if (winner) winner.draws += 1;
        if (loser) loser.draws += 1;
      } else {
        if (winner) winner.wins += 1;
        if (loser) loser.losses += 1;
      }
    }
    return [...table.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name, "nl"));
  }, [players, matches]);

  if (rows.length === 0) return null;
  return (
    <ol className="panel flex flex-col divide-y divide-line">
      {rows.map((row, index) => (
        <li key={row.name} className="flex items-center justify-between gap-3 px-4 py-3">
          <span>
            <span className="text-ivory-dim">{index + 1}. </span>
            <span className="font-display text-xl italic">{row.name}</span>
          </span>
          <span className="text-sm text-ivory-dim">{row.wins} winst · {row.draws} gelijk · {row.losses} verlies</span>
        </li>
      ))}
    </ol>
  );
}

function ResultForm({
  players,
  meId,
  onSave,
}: {
  players: Player[];
  meId: string | null;
  onSave: (input: { leftId: string; rightId: string; leftScore: number; rightScore: number; playedOn: string; playedTime: string }) => Promise<void>;
}) {
  const [leftId, setLeftId] = useState(players.some((player) => player.id === meId) ? meId : players[0]?.id ?? "");
  const [rightId, setRightId] = useState("");
  const [scores, setScores] = useState<{ left: number; right: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const left = players.find((player) => player.id === leftId) ?? null;
  const right = players.find((player) => player.id === rightId) ?? null;
  const opponents = players.filter((player) => player.id !== leftId);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ivory-dim">Kies twee deelnemers en tik daarna op de winnaar.</p>
      <div className="grid grid-cols-2 gap-2">
        {players.map((player) => (
          <button
            key={player.id}
            type="button"
            className={cn("rounded-xl border px-3 py-3 text-left", leftId === player.id ? "border-brass bg-brass text-ink" : "border-line")}
            onClick={() => {
              setLeftId(player.id);
              if (rightId === player.id) setRightId("");
              setScores(null);
            }}
          >
            {player.name}
          </button>
        ))}
      </div>
      {left ? (
        <div className="grid grid-cols-2 gap-2">
          {opponents.map((player) => (
            <button
              key={player.id}
              type="button"
              className={cn("rounded-xl border px-3 py-3 text-left", rightId === player.id ? "border-ivory" : "border-line")}
              onClick={() => {
                setRightId(player.id);
                setScores(null);
              }}
            >
              tegen {player.name}
            </button>
          ))}
        </div>
      ) : null}
      {left && right ? (
        <div className="grid grid-cols-3 gap-2">
          <button type="button" className="btn btn-brass" onClick={() => setScores({ left: 1, right: 0 })}>
            {left.name} wint
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setScores({ left: 1, right: 1 })}>
            Gelijk
          </button>
          <button type="button" className="btn btn-brass" onClick={() => setScores({ left: 0, right: 1 })}>
            {right.name} wint
          </button>
        </div>
      ) : null}
      <button
        type="button"
        className="btn btn-ivory"
        disabled={!left || !right || !scores || busy}
        onClick={() => {
          if (!left || !right || !scores) return;
          setBusy(true);
          void onSave({
            leftId: left.id,
            rightId: right.id,
            leftScore: scores.left,
            rightScore: scores.right,
            playedOn: amsterdamDate(),
            playedTime: amsterdamTime(),
          }).finally(() => {
            setBusy(false);
            setScores(null);
            setRightId("");
          });
        }}
      >
        {scores ? `Opslaan ${scores.left}–${scores.right}` : "Kies eerst de winnaar"}
      </button>
    </div>
  );
}
