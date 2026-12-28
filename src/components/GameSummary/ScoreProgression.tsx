import { useMemo, useState } from 'react';

import { progression } from './progression';

import type { GameData } from '../../types/game';

const colors = ['var(--rcs-lead)', 'var(--rcs-gold)'];

export const ScoreProgression = ({ game }: { game: GameData }) => {
  const result = useMemo(() => progression(game), [game]);
  const [selected, setSelected] = useState<number>();
  if (typeof result === 'string')
    return <p className="gs-progression text-sm">{result}</p>;

  const { points, changes, best } = result;
  const index = Math.min(selected ?? points.length, points.length);
  const current = points[index - 1];
  const scores = current?.scores ?? [0, 0];
  const series = [[0, 0], ...points.map((point) => point.scores)];
  const low = Math.min(...series.flat());
  const high = Math.max(...series.flat());
  const x = (i: number) => (100 * i) / points.length;
  const y = (score: number) =>
    high === low ? 50 : (100 * (high - score)) / (high - low);
  const ticks = [high, low].filter((value, i) => !i || high !== low);
  if (y(0) > 15 && y(0) < 85 && high !== low) ticks.push(0);
  // Each entry occupies one interval. Place inning labels at the first interval.
  const inningStarts = points.flatMap(({ inning }, i) =>
    points[i - 1]?.inning === inning ? [] : [{ inning, i }],
  );
  const stride = Math.ceil(inningStarts.length / 5);
  const name = (seat: number) => game.players[seat].name;
  const events = points.map(({ changed, leader, run, shooter }) =>
    [
      changed && leader !== undefined && name(leader) + ' takes lead',
      run > 0 && run === best[shooter] && name(shooter) + ' best run ' + run,
    ]
      .filter(Boolean)
      .join(' · '),
  );

  return (
    <section className="gs-progression space-y-2 text-sm" aria-label="Score progression">
      <div className="flex flex-wrap justify-between gap-1">
        <h2 className="font-bold">Score progression</h2>
        <span>
          {changes} lead {changes === 1 ? 'change' : 'changes'}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 font-bold" aria-live="polite">
        {scores.map((score, i) => (
          <span key={i} style={{ color: colors[i] }}>
            <span aria-hidden="true">{i ? '◆' : '●'}</span> {name(i)} {score}
          </span>
        ))}
      </div>
      <div className="pl-9 pr-2 pt-2" aria-hidden="true">
        <div className="relative h-28">
          {ticks.map((value) => (
            <div
              key={value}
              className="absolute w-full border-t border-[var(--rcs-line-2)]"
              style={{ top: y(value) + '%' }}
            >
              <span className="absolute right-full mr-2 -translate-y-1/2 text-xs">
                {value}
              </span>
            </div>
          ))}
          {inningStarts
            .filter((_, i) => i % stride === 0)
            .map(({ inning, i }) => (
              <div
                key={inning}
                className="absolute h-full border-l border-[var(--rcs-line-2)]"
                style={{ left: x(i) + '%' }}
              >
                <span className="absolute top-full mt-1 text-xs">{inning}</span>
              </div>
            ))}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute h-full w-full"
          >
            {colors.map((color, seat) => (
              <polyline
                key={seat}
                fill="none"
                stroke={color}
                strokeWidth="2.5"
                strokeDasharray={seat ? '6 4' : undefined}
                vectorEffect="non-scaling-stroke"
                points={series.map((pair, i) => x(i) + ',' + y(pair[seat])).join(' ')}
              />
            ))}
          </svg>
          <div
            className="absolute h-full border-l border-current opacity-50"
            style={{ left: x(index) + '%' }}
          />
          {scores.map((score, i) => (
            <span
              key={i}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{
                top: y(score) + '%',
                left: x(index) + '%',
                color: colors[i],
                fontSize: i ? 12 : 20,
              }}
            >
              {i ? '◆' : '●'}
            </span>
          ))}
        </div>
        <div className="mt-6 flex justify-between text-xs">
          <span>Start</span>
          <span>Inning</span>
          <span>Final</span>
        </div>
      </div>
      <select
        aria-label="Inspect scoring entry"
        className="w-full rounded-lg border p-2 min-h-11"
        style={{ background: 'var(--rcs-surface)' }}
        value={index}
        onChange={(e) => setSelected(Number(e.target.value))}
      >
        <option value={0}>Start · 0–0</option>
        {points.map((point, i) => (
          <option key={i} value={i + 1}>
            {i === points.length - 1 ? 'Final · ' : ''}Inning {point.inning} · #{i + 1}{' '}
            {name(point.shooter)} {point.type === 'score' ? 'rack' : point.type}
          </option>
        ))}
      </select>
      {current && (
        <p>
          {current.leader === undefined ? 'Tied' : name(current.leader) + ' leads'}
          {current.run > 0 && ' · Run of ' + current.run}
        </p>
      )}
      {events.some(Boolean) && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {events.map(
            (event, i) =>
              event && (
                <button
                  type="button"
                  key={i}
                  className="shrink-0 max-w-full min-h-11 rounded-lg border px-2 py-2 text-xs font-semibold"
                  aria-pressed={index === i + 1}
                  onClick={() => setSelected(i + 1)}
                >
                  Inning {points[i].inning} · {event}
                </button>
              ),
          )}
        </div>
      )}
    </section>
  );
};
