import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { GROK_PROVIDERS, signIn } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { homeFeed, joinAsGuest, joinLadder, listMyLadders, previewInvite } from "@/lib/pyramid/api";
import { readGuestTokens, rememberGuestToken, useHasGuest } from "@/lib/pyramid/guest";
import { fmtDay, fmtWhen, matchSummary } from "@/lib/pyramid/format";
import { currentMonthLabel, type StatRow } from "@/lib/pyramid/stats";
import { setBoot } from "@/lib/pyramid/boot";
import type { HomeChallenge, HomeMatch, HomeSignup, InvitePreview, LadderSummary } from "@/lib/pyramid/types";
import { WinPie } from "./stats-panel";
import { RackMark } from "./mark";
import { Shell } from "./shell";
import { openStatistics } from "./menu";

function errorText(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "Er ging iets mis.";
}

export function Lobby() {
  return <LobbyBody />;
}

function LobbyBody() {
  const { user, isPending } = useCurrentUserState();
  const guest = useHasGuest();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setChecked(true);
  }, []);

  useEffect(() => {
    if (isPending || !checked || user || guest) return;
    setBoot({ progress: 100, ready: true });
  }, [checked, guest, isPending, user]);
  return (
    <Shell>
      <header className="mb-8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <RackMark className="h-10 w-12" />
          <div>
            <p className="text-xs font-semibold tracking-widest text-brass uppercase">Pool ladder</p>
            <p className="font-display text-2xl italic leading-none">Piramide</p>
          </div>
        </div>
        {isPending || !checked ? <div className="h-8 w-24 animate-pulse rounded-full bg-baize" /> : null}
      </header>

      {isPending || !checked ? <div className="panel h-40 animate-pulse" /> : user || guest ? <SignedIn guest={!user} /> : <SignedOut />}
    </Shell>
  );
}

function ActivityBoard({
  challenges,
  matches,
  signups,
  monthWins,
  loading = false,
}: {
  challenges: { id: string; ladderId: string | null; title: string; detail: string }[];
  matches: { id: string; ladderId: string | null; title: string; detail: string }[];
  signups: { id: string; ladderId: string | null; title: string; detail: string }[];
  monthWins: StatRow[];
  loading?: boolean;
}) {
  if (loading) return <div className="panel h-24 animate-pulse" />;
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2">
        <h2 className="font-display text-2xl italic">Winsten in {currentMonthLabel()}</h2>
        <WinPie rows={monthWins} empty="Deze maand nog geen winst." />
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
        {signups.length === 0 ? (
          <p className="panel p-4 text-sm text-ivory-dim">Nog geen nieuwe aanmeldingen.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {signups.map((item) => (
              <li key={item.id}>
                {item.ladderId ? (
                  <Link to="/ladder/$id" params={{ id: item.ladderId }} className="panel block p-4">
                    <span className="font-display block text-xl italic">{item.title}</span>
                    <span className="text-sm text-ivory-dim">{item.detail}</span>
                  </Link>
                ) : (
                  <div className="panel p-4">
                    <span className="font-display block text-xl italic">{item.title}</span>
                    <span className="text-sm text-ivory-dim">{item.detail}</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-display text-2xl italic">Uitdagingen</h2>
        {challenges.length === 0 ? (
          <p className="panel p-4 text-sm text-ivory-dim">Geen open uitdagingen.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {challenges.map((item) => (
              <li key={item.id}>
                {item.ladderId ? (
                  <Link to="/ladder/$id" params={{ id: item.ladderId }} className="panel block p-4">
                    <span className="font-display block text-xl italic">{item.title}</span>
                    <span className="text-sm text-ivory-dim">{item.detail}</span>
                  </Link>
                ) : (
                  <Link to="/demo" className="panel block p-4">
                    <span className="font-display block text-xl italic">{item.title}</span>
                    <span className="text-sm text-ivory-dim">{item.detail}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-display text-2xl italic">Recente uitslagen</h2>
        {matches.length === 0 ? (
          <p className="panel p-4 text-sm text-ivory-dim">Nog geen uitslagen.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {matches.map((item) => (
              <li key={item.id}>
                {item.ladderId ? (
                  <Link to="/ladder/$id" params={{ id: item.ladderId }} className="panel block p-4">
                    <span className="font-display block text-xl italic">{item.title}</span>
                    <span className="text-sm text-ivory-dim">{item.detail}</span>
                  </Link>
                ) : (
                  <Link to="/demo" className="panel block p-4">
                    <span className="font-display block text-xl italic">{item.title}</span>
                    <span className="text-sm text-ivory-dim">{item.detail}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SignedOut() {
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-3xl italic">Meedoen zonder account</h2>
        <p className="text-sm text-ivory-dim">
          Vul de code in en kies je briefje. Je speelt meteen mee op dit apparaat. Een Google-account is niet nodig.
        </p>
        <JoinForm asGuest onJoined={(id) => void navigate({ to: "/ladder/$id", params: { id } })} />
      </section>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link to="/demo" className="panel flex flex-col gap-3 p-5">
          <span className="text-xs font-semibold tracking-widest text-brass uppercase">Oefenen</span>
          <span className="font-display text-3xl italic">Speel de demo</span>
          <span className="text-sm text-ivory-dim">De namen van de muur, op dit apparaat.</span>
          <span className="btn btn-ghost mt-2 self-start">Naar de demo</span>
        </Link>
        <div className="panel flex flex-col gap-3 p-5">
          <span className="text-xs font-semibold tracking-widest text-brass uppercase">Een piramide maken</span>
          <span className="font-display text-3xl italic">Met Google</span>
          <span className="text-sm text-ivory-dim">
            Alleen om een piramide te starten of hem ook op een andere telefoon te openen.
          </span>
          <SignInButtons />
        </div>
      </div>
    </div>
  );
}

export function SignInButtons({ callback = "/" }: { callback?: string }) {
  const google = GROK_PROVIDERS.find((provider) => provider.idp === "google");
  const rest = GROK_PROVIDERS.filter((provider) => provider.idp !== "google");
  return (
    <div className="flex flex-col gap-2">
      {google ? (
        <button
          type="button"
          className="btn btn-ivory"
          onClick={() => void signIn(google.providerId, { callbackURL: callback })}
        >
          Ga verder met Google
        </button>
      ) : null}
      {rest.map((provider) => (
        <button
          key={provider.providerId}
          type="button"
          className="btn btn-ghost"
          onClick={() => void signIn(provider.providerId, { callbackURL: callback })}
        >
          Ga verder met {provider.label}
        </button>
      ))}
    </div>
  );
}

function SignedIn({ guest = false }: { guest?: boolean }) {
  const navigate = useNavigate();
  const [ladders, setLadders] = useState<LadderSummary[] | null>(null);
  const [canJoin, setCanJoin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"join" | null>(null);

  const [feed, setFeed] = useState<{ challenges: HomeChallenge[]; matches: HomeMatch[]; signups: HomeSignup[]; monthWins: StatRow[] } | null>(null);

  useEffect(() => {
    let active = true;
    listMyLadders()
      .then((result) => {
        if (!active) return;
        setLadders(result.ladders);
        setCanJoin(result.canJoin);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorText(reason));
      });
    homeFeed()
      .then((result) => {
        if (active) setFeed(result);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorText(reason));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (ladders?.length !== 1) return;
    void navigate({ to: "/ladder/$id", params: { id: ladders[0]!.id }, replace: true });
  }, [ladders, navigate]);

  useEffect(() => {
    if (ladders?.length === 1) return;
    if ((ladders !== null || error) && (feed !== null || error)) {
      setBoot({ progress: 100, ready: true });
      return;
    }
    if (ladders !== null || feed !== null) setBoot({ progress: 84 });
  }, [ladders, feed, error]);

  if (ladders?.length === 1) return <div className="panel h-40 animate-pulse" />;

  return (
    <div className="flex flex-col gap-4">
      <ActivityBoard
        loading={feed == null && !error}
        monthWins={feed?.monthWins ?? []}
        signups={(feed?.signups ?? []).map((item) => ({
          id: item.id,
          ladderId: item.ladderId,
          title: item.name,
          detail: `${item.ladderName} · ${fmtDay(item.joinedAt)}`,
        }))}
        challenges={(feed?.challenges ?? []).map((item) => ({
          id: item.id,
          ladderId: item.ladderId,
          title:
            item.kind === "friendly"
              ? `${item.challengerName} nodigt ${item.defenderName} uit om vrij te spelen`
              : item.kind === "invite"
                ? `${item.challengerName} nodigt ${item.defenderName} uit`
                : `${item.challengerName} daagt ${item.defenderName} uit`,
          detail: `${item.ladderName} · ${item.status === "accepted" ? "afgesproken" : "open"}`,
        }))}
        matches={(feed?.matches ?? []).map((item) => ({
          id: item.id,
          ladderId: item.ladderId,
          title: matchSummary({
            id: item.id,
            winnerId: null,
            loserId: null,
            winnerName: item.winnerName,
            loserName: item.loserName,
            winnerScore: item.winnerScore,
            loserScore: item.loserScore,
            winnerRankBefore: item.winnerRankBefore,
            loserRankBefore: item.loserRankBefore,
            swapped: item.swapped,
            stipAwarded: item.stipAwarded,
            playedAt: item.playedAt,
            note: "",
            challengeId: null,
            sides: item.sides,
          }),
          detail: `${item.ladderName} · ${fmtWhen(item.playedAt)}`,
        }))}
      />
      {guest ? (
        <div className="panel flex flex-col gap-3 p-4">
          <p className="text-sm text-ivory-dim">
            Je speelt op dit apparaat, zonder account. Log in met Google als je deze piramide ook op een andere telefoon wilt.
          </p>
          <SignInButtons />
        </div>
      ) : null}
      {canJoin ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setMode(mode === "join" ? null : "join")}>
            Deelnemen met code
          </button>
        </div>
      ) : null}
      {mode === "join" && canJoin ? (
        <JoinForm onJoined={(id) => void navigate({ to: "/ladder/$id", params: { id } })} />
      ) : null}
      {error ? <p className="text-sm text-brass">{error}</p> : null}
      {ladders == null && !error ? <div className="panel h-24 animate-pulse" /> : null}
      {ladders && ladders.length === 0 ? (
        <p className="panel p-4 text-sm text-ivory-dim">
          Je staat nog op geen enkele ladder. Maak er een, of gebruik de code van een collega.
        </p>
      ) : null}
      <ul className="grid gap-3">
        {ladders?.map((ladder) => (
          <li key={ladder.id}>
            <Link to="/ladder/$id" params={{ id: ladder.id }} className="panel flex items-center justify-between gap-3 p-4">
              <span>
                <span className="font-display block text-2xl italic">{ladder.name}</span>
                <span className="text-sm text-ivory-dim">
                  {ladder.kingName ? `Troon: ${ladder.kingName}` : "Nog geen koning"}
                  {ladder.myRank ? ` · jij op ${ladder.myRank}` : ""}
                  {` · ${ladder.playerCount} spelers`}
                </span>
              </span>
              {ladder.openChallenges > 0 ? (
                <span className="rounded-full bg-brass px-2 py-1 text-xs font-semibold text-ink">
                  {ladder.openChallenges} open
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function JoinForm({
  onJoined,
  initialCode = "",
  locked = false,
  asGuest = false,
}: {
  onJoined: (id: string) => void;
  initialCode?: string;
  locked?: boolean;
  asGuest?: boolean;
}) {
  const [code, setCode] = useState(initialCode);
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [playerId, setPlayerId] = useState<string | "new">("new");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!initialCode) return;
    let active = true;
    setBusy(true);
    previewInvite({ data: initialCode })
      .then((result) => {
        if (!active) return;
        setPreview(result);
        if (result.alreadyIn) {
          onJoined(result.id);
          return;
        }
        const open = result.players.find((player) => !player.claimed);
        setPlayerId(open?.id ?? "new");
        setBusy(false);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(errorText(reason));
        setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [initialCode, onJoined]);

  return (
    <form
      className="panel flex flex-col gap-3 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setBusy(true);
        if (!preview) {
          previewInvite({ data: code })
            .then((result) => {
              setPreview(result);
              if (result.alreadyIn) {
                onJoined(result.id);
                return;
              }
              const open = result.players.find((player) => !player.claimed);
              setPlayerId(open?.id ?? "new");
              setBusy(false);
            })
            .catch((reason: unknown) => {
              setError(errorText(reason));
              setBusy(false);
            });
          return;
        }
        const join = asGuest
          ? joinAsGuest({
              data: {
                code,
                playerId: playerId === "new" ? null : playerId,
                name: playerId === "new" ? name : "",
                token: readGuestTokens()[0] ?? "",
              },
            }).then((result) => {
              rememberGuestToken(result.token);
              return result;
            })
          : joinLadder({
              data: {
                code,
                playerId: playerId === "new" ? null : playerId,
                name: playerId === "new" ? name : "",
              },
            });
        join
          .then((result) => onJoined(result.id))
          .catch((reason: unknown) => {
            setError(errorText(reason));
            setBusy(false);
          });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        Uitnodigingscode
        <input
          className="field uppercase"
          value={code}
          onChange={(event) => {
            if (locked) return;
            setCode(event.target.value);
            setPreview(null);
          }}
          autoCapitalize="characters"
          readOnly={locked}
          required
        />
      </label>
      {preview && !preview.alreadyIn ? (
        <>
          <p className="text-sm text-ivory-dim">
            {preview.name} · {preview.playerCount} spelers. Koppel je naam of schrijf je onderaan in.
          </p>
          <label className="flex flex-col gap-1 text-sm">
            Jouw briefje
            <select className="field" value={playerId} onChange={(event) => setPlayerId(event.target.value)}>
              {preview.players
                .filter((player) => !player.claimed)
                .map((player) => (
                  <option key={player.id} value={player.id}>
                    {player.rank}. {player.name}
                  </option>
                ))}
              <option value="new">Nieuwe naam, onderaan</option>
            </select>
          </label>
          {playerId === "new" ? (
            <input
              className="field"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Je naam"
              required
              aria-label="Je naam"
            />
          ) : null}
        </>
      ) : null}
      {error ? <p className="text-sm text-brass">{error}</p> : null}
      <button type="submit" className="btn btn-brass self-start" disabled={busy}>
        {busy ? "Bezig…" : preview ? "Inschrijven" : "Code bekijken"}
      </button>
    </form>
  );
}
