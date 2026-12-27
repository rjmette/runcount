import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import prod from '../../config/prod.json';
import { handler } from './handler.mjs';

const ddbMock = mockClient(DynamoDBDocumentClient);

function eventFor(
  routeKey,
  { body, claims, id, method = routeKey.split(' ')[0], rawBody } = {},
) {
  return {
    routeKey,
    rawPath: routeKey.replace(`${method} `, '').replace('{id}', id ?? ''),
    pathParameters: id ? { id } : {},
    requestContext: {
      http: { method },
      authorizer: {
        jwt: {
          claims: claims ?? {
            sub: 'user-1',
            email: 'player@example.com',
            name: 'Player One',
          },
        },
      },
    },
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
  };
}

function parseBody(response) {
  return response.body ? JSON.parse(response.body) : null;
}

describe('AWS API handler', () => {
  beforeEach(() => {
    process.env.GAMES_TABLE = 'games-test';
    process.env.ALLOWED_ORIGINS = JSON.stringify(prod.webOrigins);
    ddbMock.reset();
  });

  it.each(['https://localhost', 'capacitor://localhost', 'https://runcount.rbios.net'])(
    'allows preflight and authenticated responses for %s',
    async (origin) => {
      const headers = { origin };
      const pre = await handler({
        headers,
        requestContext: { http: { method: 'OPTIONS' } },
      });
      expect(pre.statusCode).toBe(204);
      expect(pre.headers['Access-Control-Allow-Origin']).toBe(origin);
      expect(pre.headers['Access-Control-Allow-Methods']).toContain('PUT');
      expect(pre.headers['Access-Control-Allow-Headers']).toContain('Authorization');
      const denied = await handler({
        ...eventFor('GET /games', { claims: {} }),
        headers,
      });
      expect(denied.statusCode).toBe(401);
      expect(denied.headers['Access-Control-Allow-Origin']).toBe(origin);
      expect(ddbMock.calls()).toHaveLength(0);
      ddbMock.on(QueryCommand).resolves({ Items: [] });
      const result = await handler({ ...eventFor('GET /games'), headers });
      expect(result.statusCode).toBe(200);
      expect(result.headers['Access-Control-Allow-Origin']).toBe(origin);
    },
  );

  it.each(['https://localhost.example.org', 'null', 'http://localhost', undefined])(
    'omits CORS permissions for %s',
    async (origin) => {
      const result = await handler({
        headers: { origin },
        requestContext: { http: { method: 'OPTIONS' } },
      });
      expect(result.headers['Access-Control-Allow-Origin']).toBeUndefined();
      expect(ddbMock.calls()).toHaveLength(0);
    },
  );

  it('round trips the selected breaker through creation, detail, list and a change', async () => {
    const { replayActions } =
      await import('../../../src/components/GameScoring/utils/replayActions');
    const body = {
      id: 'break-test',
      players: [
        { id: 0, name: 'A' },
        { id: 1, name: 'B' },
      ],
      actions: [],
      breakingPlayerId: 1,
    };
    ddbMock.on(PutCommand).resolves({});
    for (const breakingPlayerId of [1, 0]) {
      const players = body.players.map((player, i) =>
        i === breakingPlayerId ? { ...player, pendingOpeningBreak: true } : player,
      );
      const saved = await handler(
        eventFor(breakingPlayerId ? 'POST /games' : 'PUT /games/{id}', {
          id: body.id,
          body: { ...body, players, breakingPlayerId },
        }),
      );
      expect(parseBody(saved).game.breakingPlayerId).toBe(breakingPlayerId);
      const row = ddbMock.commandCalls(PutCommand).at(-1).args[0].input.Item;
      expect(row.breakingPlayerId).toBe(breakingPlayerId);
      ddbMock.on(GetCommand).resolves({ Item: row });
      ddbMock.on(QueryCommand).resolves({ Items: [row] });
      const detail = parseBody(
        await handler(eventFor('GET /games/{id}', { id: body.id })),
      ).game;
      const list = parseBody(await handler(eventFor('GET /games'))).games;
      expect(detail.players).toEqual(players);
      expect(list[0].players).toEqual(players);
      expect(list[0].breakingPlayerId).toBe(breakingPlayerId);
      expect(
        replayActions({
          ...detail,
          players: detail.players.map((p) => p.name),
          playerTargetScores: {},
        }).activePlayerIndex,
      ).toBe(breakingPlayerId);
    }
  });
  it.each([-1, 2, 0.5, '1', null])(
    'rejects invalid breaker %j',
    async (breakingPlayerId) => {
      const response = await handler(
        eventFor('POST /games', {
          body: { id: 'invalid', players: [{}, {}], breakingPlayerId },
        }),
      );
      expect(response.statusCode).toBe(400);
      expect(ddbMock.calls()).toHaveLength(0);
    },
  );

  it('requires the prior revision and rejects stale or deleted writes', async () => {
    const body = { revision: 'new', previousRevision: 'old' };
    ddbMock
      .on(PutCommand)
      .rejects(
        Object.assign(new Error('conflict'), { name: 'ConditionalCheckFailedException' }),
      );
    const save = () => handler(eventFor('PUT /games/{id}', { id: 'match', body }));
    for (const [revision, deleted, status] of [
      ['other', false, 409],
      ['new', true, 409],
      ['new', false, 200],
    ]) {
      ddbMock.on(GetCommand).resolves({ Item: { revision, deleted, gameId: 'match' } });
      expect((await save()).statusCode).toBe(status);
    }
    expect(ddbMock.commandCalls(PutCommand)[0].args[0].input).toMatchObject({
      ConditionExpression: expect.stringContaining('#rev = :previous'),
      ExpressionAttributeValues: { ':previous': 'old', ':false': false },
    });
  });
  it('blocks a delayed initial save after a delete', async () => {
    ddbMock.on(GetCommand).resolves({});
    ddbMock.on(PutCommand).resolves({});
    await handler(eventFor('DELETE /games/{id}', { id: 'first' }));
    await handler(eventFor('PUT /games/{id}', { id: 'first', body: { revision: 'v1' } }));
    const [remove, create] = ddbMock.commandCalls(PutCommand);
    expect(remove.args[0].input.Item.deleted).toBe(true);
    expect(create.args[0].input.ConditionExpression).toContain(
      'attribute_not_exists(gameId)',
    );
  });

  it('stores games under the authenticated Cognito user, ignoring body ownership', async () => {
    ddbMock.on(PutCommand).resolves({});

    const response = await handler(
      eventFor('PUT /games/{id}', {
        id: 'path-game-id',
        body: {
          id: 'body-game-id',
          owner_id: 'other-user',
          date: '2026-06-15T00:00:00.000Z',
          players: [{ id: 0, name: 'Alice' }],
          actions: [],
          completed: true,
          winner_id: 0,
        },
      }),
    );

    expect(response.statusCode).toBe(200);
    expect(parseBody(response).game).toMatchObject({
      id: 'path-game-id',
      owner_id: 'user-1',
      winner_id: 0,
    });

    const [putCall] = ddbMock.commandCalls(PutCommand);
    expect(putCall.args[0].input.Item).toMatchObject({
      userId: 'user-1',
      gameId: 'path-game-id',
      players: [{ id: 0, name: 'Alice' }],
    });
  });

  it('reads games by authenticated user partition and path game id', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        userId: 'user-1',
        gameId: 'game-1',
        date: '2026-06-15T00:00:00.000Z',
        players: [],
        actions: [],
        completed: false,
      },
    });

    const response = await handler(eventFor('GET /games/{id}', { id: 'game-1' }));

    expect(response.statusCode).toBe(200);
    expect(parseBody(response).game).toMatchObject({
      id: 'game-1',
      owner_id: 'user-1',
      deleted: false,
    });

    const [getCall] = ddbMock.commandCalls(GetCommand);
    expect(getCall.args[0].input.Key).toEqual({
      userId: 'user-1',
      gameId: 'game-1',
    });
  });

  it('returns 401 when the authorizer claims do not include a sub', async () => {
    const response = await handler(
      eventFor('GET /games', {
        claims: { email: 'player@example.com' },
      }),
    );

    expect(response.statusCode).toBe(401);
    expect(parseBody(response)).toEqual({ error: 'missing user sub' });
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it('paginates game history queries until all active games are returned', async () => {
    const cursor = { userId: 'user-1', gameId: 'cursor-game', dateEpoch: 2 };
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({
        Items: [
          {
            userId: 'user-1',
            gameId: 'game-new',
            date: '2026-06-15T00:00:00.000Z',
            dateEpoch: 2,
            players: [{ id: 0, name: 'Alice' }],
            actions: [],
            completed: true,
          },
        ],
        LastEvaluatedKey: cursor,
      })
      .resolvesOnce({
        Items: [
          {
            userId: 'user-1',
            gameId: 'game-old',
            date: '2026-06-14T00:00:00.000Z',
            dateEpoch: 1,
            players: [{ id: 0, name: 'Alice' }],
            actions: [],
            completed: false,
          },
        ],
      });

    const response = await handler(eventFor('GET /games'));

    expect(response.statusCode).toBe(200);
    expect(parseBody(response).games.map((game) => game.id)).toEqual([
      'game-new',
      'game-old',
    ]);

    const queryCalls = ddbMock.commandCalls(QueryCommand);
    expect(queryCalls).toHaveLength(2);
    expect(queryCalls[1].args[0].input.ExclusiveStartKey).toEqual(cursor);
  });

  it('computes user stats without fetching full game rows', async () => {
    const cursor = { userId: 'user-1', gameId: 'deleted-game', dateEpoch: 3 };
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Count: 3 })
      .resolvesOnce({ Items: [], LastEvaluatedKey: cursor })
      .resolvesOnce({
        Items: [
          {
            userId: 'user-1',
            gameId: 'latest-game',
            date: '2026-06-14T00:00:00.000Z',
            dateEpoch: 2,
          },
        ],
      });

    const response = await handler(eventFor('GET /users/me'));

    expect(response.statusCode).toBe(200);
    expect(parseBody(response).stats).toEqual({
      totalGames: 3,
      lastGameDate: '2026-06-14T00:00:00.000Z',
    });

    const queryCalls = ddbMock.commandCalls(QueryCommand);
    expect(queryCalls[0].args[0].input.Select).toBe('COUNT');
    expect(queryCalls[1].args[0].input).toMatchObject({
      Limit: 1,
      ScanIndexForward: false,
    });
    expect(queryCalls[2].args[0].input.ExclusiveStartKey).toEqual(cursor);
  });

  it('soft deletes games with a TTL purge timestamp', async () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    vi.useFakeTimers();
    vi.setSystemTime(now);
    ddbMock.on(GetCommand).resolves({
      Item: {
        userId: 'user-1',
        gameId: 'game-1',
        date: '2026-06-15T00:00:00.000Z',
        players: [],
        actions: [],
        completed: false,
      },
    });
    ddbMock.on(PutCommand).resolves({});

    try {
      const response = await handler(eventFor('DELETE /games/{id}', { id: 'game-1' }));

      expect(response.statusCode).toBe(204);
      const [putCall] = ddbMock.commandCalls(PutCommand);
      expect(putCall.args[0].input.Item).toMatchObject({
        userId: 'user-1',
        gameId: 'game-1',
        deleted: true,
        ttl: Math.floor(now.getTime() / 1000) + 90 * 24 * 60 * 60,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns 400 for malformed JSON game writes', async () => {
    const response = await handler(
      eventFor('PUT /games/{id}', { id: 'game-1', rawBody: '{' }),
    );

    expect(response.statusCode).toBe(400);
    expect(parseBody(response)).toEqual({ error: 'request body must be valid JSON' });
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it('returns 400 when game writes are missing a body', async () => {
    const response = await handler(eventFor('POST /games'));

    expect(response.statusCode).toBe(400);
    expect(parseBody(response)).toEqual({ error: 'request body must be a game object' });
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it('returns 413 when the request body exceeds the size limit', async () => {
    const oversized = `{"filler":"${'x'.repeat(512 * 1024)}"}`;
    const response = await handler(
      eventFor('PUT /games/{id}', { id: 'game-1', rawBody: oversized }),
    );

    expect(response.statusCode).toBe(413);
    expect(parseBody(response)).toEqual({ error: 'request body is too large' });
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it('rejects game writes with too many players', async () => {
    const response = await handler(
      eventFor('PUT /games/{id}', {
        id: 'game-1',
        body: {
          players: Array.from({ length: 17 }, (_, i) => ({ id: i, name: `P${i}` })),
          actions: [],
        },
      }),
    );

    expect(response.statusCode).toBe(400);
    expect(parseBody(response)).toEqual({
      error: 'players exceeds the maximum of 16',
    });
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it('rejects game writes with too many actions', async () => {
    const response = await handler(
      eventFor('PUT /games/{id}', {
        id: 'game-1',
        body: {
          players: [{ id: 0, name: 'Alice' }],
          // Small per-element values so the count limit trips before the
          // overall body-size limit.
          actions: Array.from({ length: 50_001 }, () => 0),
        },
      }),
    );

    expect(response.statusCode).toBe(400);
    expect(parseBody(response)).toEqual({
      error: 'actions exceeds the maximum of 50000',
    });
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it('rejects game writes where players is not an array', async () => {
    const response = await handler(
      eventFor('PUT /games/{id}', {
        id: 'game-1',
        body: { players: 'nope', actions: [] },
      }),
    );

    expect(response.statusCode).toBe(400);
    expect(parseBody(response)).toEqual({ error: 'players must be an array' });
    expect(ddbMock.calls()).toHaveLength(0);
  });
});
