import type { AppUser } from './auth';
import type { GameBackend } from '../backend/types';

export interface Player {
  pendingOpeningBreak?: boolean;
  id: number;
  name: string;
  score: number;
  innings: number;
  highRun: number;
  fouls: number;
  consecutiveFouls: number;
  safeties: number;
  missedShots: number;
  targetScore: number;
}

export interface GameAction {
  type: 'score' | 'foul' | 'safety' | 'miss';
  playerId: number;
  value: number;
  // In-memory actions use Date; persisted/localStorage records use ISO strings.
  timestamp: Date | string;
  ballsOnTable?: number;
  manualRegular?: boolean; // Explicitly start a new foul sequence
  reBreak?: boolean; // Flag for when a player must re-break after three consecutive fouls
  breakDecision?: 'accept' | 'repeat';
  isBreakFoul?: boolean; // Flag for fouls that occur during the opening break
}

export interface GameSettings {
  players: string[];
  playerTargetScores: Record<string, number>;
  breakingPlayerId?: number; // ID of the player who is breaking
  shotClockSeconds?: number | null;
}

export interface GameData {
  revision?: string;
  previousRevision?: string;
  // Local lineage lets retries skip unsent intermediate turns after a restart.
  ancestors?: string[];
  conflictOf?: string;
  id: string;
  date: Date | string;
  players: Player[];
  // Prefer numeric player ids; string ids appear in some persisted save-path records.
  winner_id: number | string | null;
  completed: boolean;
  actions: GameAction[];
  breakingPlayerId?: number; // Index of the player who is breaking
  owner_id?: string; // UUID string from auth.users.id
  deleted?: boolean; // Flag for soft deletion
  startTime?: Date | string; // When the match timer started
  endTime?: Date | string; // When the match ended
  turnStartTime?: Date | string; // When the current turn started
}

export interface GameSetupProps {
  startGame: (
    players: string[],
    playerTargetScores: Record<string, number>,
    breakingPlayerId: number,
    shotClockSeconds: number | null,
  ) => void;
  lastPlayers?: string[];
  lastPlayerTargetScores?: Record<string, number>;
  lastBreakingPlayerId?: number;
  lastShotClockSeconds?: number | null;
}

export interface GameScoringProps {
  players: string[];
  playerTargetScores: Record<string, number>;
  gameId: string | null;
  setGameId: (id: string) => void;
  finishGame: (destination: 'summary' | 'setup') => void;
  backend: GameBackend;
  user?: AppUser | null;
  breakingPlayerId?: number;
  shotClockSeconds: number | null;
  matchStartTime: Date | null;
  matchEndTime: Date | null;
  setMatchStartTime: (time: Date | null) => void;
  setMatchEndTime: (time: Date | null) => void;
  ballsOnTable: number;
  setBallsOnTable: (count: number) => void;
  turnStartTime: Date | null;
  setTurnStartTime: (time: Date | null) => void;
}

export interface GameStatisticsProps {
  gameId: string | null;
  backend: GameBackend;
  startNewGame: () => void;
  viewHistory: () => void;
  user?: AppUser | null;
}

export interface GameHistoryProps {
  backend: GameBackend;
  startNewGame: () => void;
  user?: AppUser | null;
  viewTrends?: () => void;
}

export interface ScoreButtonProps {
  label: string | React.ReactNode;
  value: number;
  onClick: (value: number) => void;
  className?: string;
}

export interface PlayerScoreProps {
  player: Player;
  isActive: boolean;
  onAddScore: (score: number, ballsOnTable?: number) => void;
  onAddFoul: (ballsOnTable?: number) => void;
  onAddSafety: (ballsOnTable?: number) => void;
  onAddMiss: (ballsOnTable?: number) => void;
}
