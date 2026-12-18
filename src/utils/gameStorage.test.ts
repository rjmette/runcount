import { createMockGameData } from '../testing/factories';

import { activeKey, gameKey, importCandidates, copyDeviceGames } from './gameStorage';
import { safeGet, writeValidated } from './storage';

beforeEach(() => localStorage.clear());
it('keeps active games, history and legacy data separate until explicit import', () => {
  const a = { id: 'a' },
    b = { id: 'b' };
  const game = createMockGameData();
  writeValidated('runcount_active_game', game);
  writeValidated('runcount_game_other', { ...game, id: 'other', owner_id: a.id });
  expect(importCandidates(b)).toHaveLength(0);
  expect(importCandidates(null)).toHaveLength(1);
  copyDeviceGames(null, []);
  expect(safeGet(activeKey(a))).toBeNull();
  expect(copyDeviceGames(a, [])).toMatchObject([{ copy: { ...game, owner_id: a.id } }]);
  expect(copyDeviceGames(a, [])).toHaveLength(0);
  expect(safeGet(gameKey(b, game.id))).toBeNull();
  expect(safeGet(activeKey(b))).toBeNull();
  expect(safeGet(activeKey(a))).toBeTruthy();
  expect(safeGet(activeKey(null))).toBeTruthy();
});
