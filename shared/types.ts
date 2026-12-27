export type Bucket = '0-5' | '6-10' | '11+';
export const BUCKETS: Bucket[] = ['0-5', '6-10', '11+'];

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'run out';

export interface Team { name: string; short: string; players: string[] }

/** One delivery. `over` and `ballInOver` are 1-based; `score` is the total after this ball. */
export interface Ball {
  type: 'ball';
  seq: number;
  matchId: string;
  round: number;
  innings: number;
  over: number;
  ballInOver: number;
  legal: boolean;
  battingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  batRuns: number;
  extras: number;
  extraType: ExtraType | null;
  runs: number;
  wicket: { kind: WicketKind; playerOut: string; fielder: string | null } | null;
  shot: string;
  zone: string;
  score: { runs: number; wickets: number; legalBalls: number; overs: string; runRate: number; target: number | null };
  commentary: string | null;
  commentaryHi?: string | null;
  ts: number;
}

export interface OverSlot { round: number; innings: number; over: number }

export interface InningsState {
  runs: number; wickets: number; legal: number;
  striker: string; nonStriker: string; nextBat: number;
  bowler: string | null; lastBowler: string | null;
  bowlerOvers: Record<string, number>;
  /** Deliveries bowled in the current over, extras included. 0 means the over has not started. */
  delivered: number;
  overRuns: number;
  /** Real matches only: who has batted, and who is out. */
  batted?: string[];
  dismissed?: string[];
}

export interface MatchState {
  round: number;
  innings: number;
  status: 'live' | 'innings_break' | 'finished';
  battingFirst: 0 | 1;
  oversLimit: number;
  loop: boolean;
  inn: InningsState;
  firstInnings: { runs: number; wickets: number; legal: number } | null;
  target: number | null;
  result: string | null;
  /** A real match: balls come from a scorer or a data feed, not from the simulator. */
  feed?: boolean;
  /** Goes up by one each time an earlier ball is corrected. */
  revision?: number;
}

export interface MatchView {
  id: string; title: string; venue: string;
  status: 'upcoming' | 'live' | 'innings_break' | 'completed';
  teams: Team[]; oversLimit: number;
  /** false before the start, after the end, and while an admin has paused play. */
  running: boolean;
  round: number; innings: number; lastSeq: number; roundStartSeq: number;
  battingTeam: string; bowlingTeam: string;
  score: { runs: number; wickets: number; overs: string; runRate: number };
  striker: string; nonStriker: string; bowler: string | null;
  firstInnings: { runs: number; wickets: number; overs: string } | null;
  target: number | null; result: string | null;
  /** The only over that accepts predictions right now. */
  nextOver: OverSlot | null;
  /** Set for real matches. quietMs: how long ago the scorer or data feed was last heard from. */
  feed: { quietMs: number } | null;
  revision: number;
}

export interface MatchResult {
  matchId: string; round: number; title: string; venue: string;
  innings: { team: string; runs: number; wickets: number; overs: string }[];
  result: string;
  player: { name: string; team: string; runs: number; balls: number; wickets: number; conceded: number } | null;
}
export interface LeaderRow { rank: number; userId: number; name: string; points: number; predictions: number; correct: number }
export interface ChatMessage { id: number; userId: number; name: string; text: string; ts: number }
export interface InningsSummary { round: number; innings: number; summary: string; highlights: string[]; source: 'ai' | 'template' }
export interface FanDashboard {
  matches: { matchId: string; title: string; points: number; settled: number; correct: number; place: number; fans: number }[];
  recent: { id: number; matchId: string; title: string; innings: number; over: number; bucket: Bucket; actualRuns: number | null; points: number | null }[];
}
export interface AdminOverview {
  fans: number; admins: number; predictions: number; messages: number; errors: number;
  /** Fans connected to this server, by match id. */
  watching: Record<string, number>;
  newest: { id: number; name: string; role: User['role'] }[];
}
export interface User { id: number; email: string; name: string; role: 'fan' | 'admin' }
