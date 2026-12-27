import { useState } from 'react';

import { ballChoices, previewCorrection, reviewEntries } from '../utils/scoreReview';

import type { GameAction, Player } from '../../../types/game';
import type { ScoringState } from '../utils/scoringRules';

interface Props {
  actions: GameAction[];
  players: Player[];
  breaker?: number;
  onApply?: (actions: GameAction[], state: ScoringState) => void;
}
const button =
  'rounded-lg border border-slate-400 px-3 py-2 font-semibold disabled:opacity-40';
const select =
  'block w-full rounded-lg bg-white text-slate-900 border border-slate-400 p-2';

export const ScoreReview = (props: Props) => {
  const [open, setOpen] = useState(false);
  if (!props.actions.length) return null;
  return (
    <div className="my-3">
      {open ? (
        <ReviewPanel {...props} close={() => setOpen(false)} />
      ) : (
        <button className={button} type="button" onClick={() => setOpen(true)}>
          {props.onApply ? 'Correct a score' : 'Replay game'}
        </button>
      )}
    </div>
  );
};

const ReviewPanel = ({
  actions,
  players,
  breaker,
  onApply,
  close,
}: Props & { close: () => void }) => {
  const [index, setIndex] = useState(onApply ? actions.length - 1 : 0);
  const [choice, setChoice] = useState<number>();
  const entries = reviewEntries(players, actions, breaker);
  const entry = entries[index];
  const inningStarts = new Map<number, number>();
  entries.forEach(({ inning }, i) => {
    if (!inningStarts.has(inning)) inningStarts.set(inning, i);
  });

  const go = (i: number) => {
    setIndex(i);
    setChoice(undefined);
  };
  const options = ballChoices(entry);
  const editable = options.includes(entry.left ?? -1);
  const preview =
    onApply && choice !== undefined && choice !== entry.left
      ? previewCorrection(entries, index, choice)
      : undefined;
  const state =
    preview?.state ?? (onApply ? entries[entries.length - 1].after : entry.after);
  const shooter = state.playerData[state.activePlayerIndex];
  return (
    <section
      className="space-y-3 rounded-xl border border-slate-400 p-3 text-sm"
      aria-label={onApply ? 'Score correction' : 'Game replay'}
    >
      <div className="flex items-center justify-between gap-2">
        <strong>{onApply ? 'Correct a score' : 'Replay · Read only'}</strong>
        <button type="button" className={button} onClick={close}>
          {onApply ? 'Cancel' : 'Close replay'}
        </button>
      </div>
      {!onApply && inningStarts.size > 1 && (
        <label className="block">
          Jump to inning
          <select
            className={select}
            value={entry.inning}
            onChange={(e) => go(inningStarts.get(Number(e.target.value)) ?? 0)}
          >
            {Array.from(inningStarts.keys(), (n) => (
              <option key={n} value={n}>
                Inning {n}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        Entry {index + 1} of {actions.length}
        <select
          className={select}
          value={index}
          onChange={(e) => go(Number(e.target.value))}
        >
          {entries.map(({ inning, action, left }, i) => (
            <option key={i} value={i}>
              {i + 1}. Inning {inning} ·{' '}
              {players.find((p) => p.id === action.playerId)?.name ?? 'Unknown'} ·{' '}
              {action.type === 'score' ? 'Rack' : action.type}{' '}
              {left !== undefined && left >= 0 ? '· ' + left + ' left' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="flex justify-between gap-2">
        <button
          className={button}
          type="button"
          disabled={!index}
          onClick={() => go(index - 1)}
        >
          Previous entry
        </button>
        <button
          className={button}
          type="button"
          disabled={index === actions.length - 1}
          onClick={() => go(index + 1)}
        >
          Next entry
        </button>
      </div>
      {onApply &&
        (editable ? (
          <label className="block">
            Balls left after this shot
            <select
              className={select}
              value={choice ?? entry.left}
              onChange={(e) => setChoice(Number(e.target.value))}
            >
              {options.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>This older entry has no editable ball count.</p>
        ))}
      {preview?.error ? (
        <p role="alert">{preview.error} No changes saved.</p>
      ) : (
        <div aria-live="polite" className="space-y-2">
          <strong>
            {onApply
              ? preview
                ? 'Preview after all entries'
                : 'Current match'
              : 'After entry ' + (index + 1)}
          </strong>
          {state.playerData.map((p, i) => (
            <div
              key={p.id}
              className="flex flex-wrap items-baseline justify-between gap-1 border-b border-slate-400/50 pb-1"
            >
              <b className="text-lg break-all">
                {p.name} {preview && players[i].score + ' → '}
                {p.score}
              </b>
              <span>
                High run {p.highRun} · Consecutive fouls {p.consecutiveFouls}
              </span>
            </div>
          ))}
          <p>
            {state.gameWinner
              ? state.gameWinner.name + ' wins'
              : shooter?.name +
                (state.playerNeedsReBreak !== null ? ' to re-break' : ' at table')}{' '}
            · {state.ballsOnTable} balls · Run {state.currentRun}
          </p>
        </div>
      )}
      {onApply && (
        <button
          type="button"
          disabled={!preview?.state}
          className="rounded-lg bg-blue-700 px-4 py-3 font-bold text-white disabled:opacity-40"
          onClick={() => preview?.state && onApply(preview.actions, preview.state)}
        >
          {preview?.state?.gameWinner ? 'Apply and end game' : 'Apply correction'}
        </button>
      )}
    </section>
  );
};
