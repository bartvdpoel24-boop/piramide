export const CHALLENGE_RANGE = 4;

export const NOTE_COLORS = [
  "ice",
  "sky",
  "butter",
  "blush",
  "coral",
  "cream",
  "lilac",
  "mint",
] as const;

export type NoteColor = (typeof NOTE_COLORS)[number];

export type Slot = {
  day: number;
  startMin: number;
  endMin: number;
};

export type Player = {
  id: string;
  name: string;
  rank: number;
  stippen: number;
  note: NoteColor;
  userId: string | null;
  email?: string;
  availability: Slot[];
  active?: boolean;
  anonymous?: boolean;
  anonymousResults?: boolean;
  anonNo?: number;
  joinedAt?: string;
};

export type ChallengeStatus = "open" | "accepted" | "declined" | "played" | "cancelled" | "expired";

export type ChallengeKind = "challenge" | "invite" | "friendly";

export type Challenge = {
  id: string;
  challengerId: string;
  defenderId: string;
  status: ChallengeStatus;
  kind: ChallengeKind;
  proposedDay: number | null;
  proposedStartMin: number | null;
  playOn: string | null;
  message: string;
  createdAt: string;
};

export type MatchSide = {
  id: string;
  name: string;
  score: number;
  rankBefore: number;
  rankAfter: number;
};

export type Match = {
  id: string;
  winnerId: string | null;
  loserId: string | null;
  winnerName: string;
  loserName: string;
  winnerScore: number;
  loserScore: number;
  winnerRankBefore: number;
  loserRankBefore: number;
  swapped: boolean;
  stipAwarded: boolean;
  playedAt: string;
  createdAt?: string;
  recordedBy?: string | null;
  note: string;
  challengeId: string | null;
  tournamentId?: string | null;
  sides?: MatchSide[];
};

export type Tournament = {
  id: string;
  name: string;
  playerIds: string[];
  createdAt: string;
};

export type LadderSnapshot = {
  id: string;
  name: string;
  inviteCode: string;
  challengeRange: number;
  amOwner: boolean;
  meId: string | null;
  players: Player[];
  challenges: Challenge[];
  matches: Match[];
  tournaments: Tournament[];
};

export type LadderSummary = {
  id: string;
  name: string;
  inviteCode: string;
  myRank: number | null;
  myName: string | null;
  kingName: string | null;
  playerCount: number;
  openChallenges: number;
};

export type HomeChallenge = {
  id: string;
  ladderId: string;
  ladderName: string;
  challengerName: string;
  defenderName: string;
  status: ChallengeStatus;
  kind: ChallengeKind;
  createdAt: string;
};

export type HomeSignup = {
  id: string;
  ladderId: string;
  ladderName: string;
  name: string;
  joinedAt: string;
};

export type HomeMatch = {
  id: string;
  ladderId: string;
  ladderName: string;
  winnerName: string;
  loserName: string;
  winnerScore: number;
  loserScore: number;
  winnerRankBefore: number;
  loserRankBefore: number;
  swapped: boolean;
  stipAwarded: boolean;
  playedAt: string;
  sides?: MatchSide[];
};

export type InvitePreview = {
  id: string;
  name: string;
  playerCount: number;
  alreadyIn: boolean;
  players: { id: string; name: string; rank: number; claimed: boolean }[];
};

export type SettleResult = {
  winnerId: string;
  loserId: string;
  winnerName: string;
  loserName: string;
  winnerScore: number;
  loserScore: number;
  winnerRankBefore: number;
  loserRankBefore: number;
  swapped: boolean;
  stipAwarded: boolean;
  draw: boolean;
  players: Player[];
};
