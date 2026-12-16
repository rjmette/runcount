import { describe, expect, test } from 'vitest';

import { createMockPlayer } from '../../../testing/factories';
import { type GameData } from '../../../types/game';

import {
  buildGameHistoryCsv,
  buildGameHistoryExport,
  countValidGames,
  defaultHistoryFilters,
  filterAndSortGames,
  formatRangeLabel,
} from './historyEnhancements';

const createGame = (overrides: Partial<GameData> = {}): GameData => ({
  id: 'game-1',
  date: '2026-04-01T12:00:00.000Z',
  players: [
    createMockPlayer({ id: 1, name: 'Alice', score: 75, targetScore: 75 }),
    createMockPlayer({ id: 2, name: 'Bob', score: 60, targetScore: 75 }),
  ],
  winner_id: 1,
  completed: true,
  actions: [],
  ...overrides,
});

describe('historyEnhancements', () => {
  test('filters by date, opponent, and completion status', () => {
    const games = [
      createGame({ id: 'older', date: '2026-03-15T12:00:00.000Z' }),
      createGame({
        id: 'matching',
        date: '2026-04-10T12:00:00.000Z',
        players: [
          createMockPlayer({ id: 1, name: 'Alice', score: 75 }),
          createMockPlayer({ id: 2, name: 'Charlie', score: 62 }),
        ],
      }),
      createGame({
        id: 'unfinished',
        date: '2026-04-12T12:00:00.000Z',
        completed: false,
      }),
    ];

    const filteredGames = filterAndSortGames(
      games,
      {
        ...defaultHistoryFilters,
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        opponent: 'char',
        gameType: 'completed',
      },
      'date-desc',
    );

    expect(filteredGames.map((game) => game.id)).toEqual(['matching']);
  });

  test('separates stopped games from live games and wins including player zero', () => {
    const players = [
      createMockPlayer({ id: 0, name: 'Alice' }),
      createMockPlayer({ id: 1, name: 'Bob' }),
    ];
    const games = [
      createGame({ players, id: 'zero', winner_id: 0 }),
      createGame({ players, id: 'legacy', winner_id: '0' }),
      createGame({ players, id: 'stopped', winner_id: null }),
      createGame({ players, id: 'live', completed: false, winner_id: null }),
    ];
    const ids = (gameType: 'completed' | 'undecided') =>
      filterAndSortGames(
        games,
        { ...defaultHistoryFilters, gameType, opponent: 'bob' },
        'date-desc',
      ).map((game) => game.id);
    expect(ids('undecided')).toEqual(['stopped']);
    expect(ids('completed')).toEqual(['zero', 'legacy']);
  });
  test('sorts by total score descending', () => {
    const games = [
      createGame({ id: 'low' }),
      createGame({
        id: 'high',
        players: [
          createMockPlayer({ id: 1, name: 'Alice', score: 100 }),
          createMockPlayer({ id: 2, name: 'Bob', score: 90 }),
        ],
      }),
    ];

    const sortedGames = filterAndSortGames(
      games,
      defaultHistoryFilters,
      'total-score-desc',
    );

    expect(sortedGames.map((game) => game.id)).toEqual(['high', 'low']);
  });

  test('builds CSV and JSON-friendly export data', () => {
    const games = [createGame()];

    expect(buildGameHistoryExport(games)).toEqual([
      expect.objectContaining({
        id: 'game-1',
        status: 'completed',
        winner: 'Alice',
        playerCount: 2,
        totalScore: 135,
      }),
    ]);
    expect(buildGameHistoryCsv(games)).toContain(
      '"Game ID","Date","Status","Winner","Players","Total Score","Scores"',
    );
    expect(buildGameHistoryCsv(games)).toContain('"Alice (75/75); Bob (60/75)"');
  });

  test('countValidGames ignores empty or malformed entries', () => {
    expect(countValidGames(null)).toBe(0);
    expect(countValidGames(undefined)).toBe(0);
    expect(
      countValidGames([
        createGame({ id: 'ok' }),
        { id: '', players: [] } as unknown as GameData,
        null as unknown as GameData,
      ]),
    ).toBe(1);
  });

  test('formatRangeLabel covers all-time, from, until, and range', () => {
    expect(formatRangeLabel('', '')).toBe('All time');
    expect(formatRangeLabel('2026-04-01', '')).toMatch(/^From /);
    expect(formatRangeLabel('', '2026-04-30')).toMatch(/^Until /);
    expect(formatRangeLabel('2026-04-01', '2026-04-30')).toContain('–');
  });
});
