import React, { memo, useMemo, useRef, useEffect, useState } from 'react';

import { type Player, type GameAction } from '../../../types/game';
import { calculateGameDuration } from '../utils/calculations';

interface EndGameModalProps {
  onDiscard: () => Promise<boolean>;
  gameWinner: Player | null;
  playerData: Player[];
  currentInning: number;
  actions: GameAction[];
  onClose: () => void;
  onEndGame: (winnerId: number | null) => void;
}

export const EndGameModal: React.FC<EndGameModalProps> = memo(
  ({ onDiscard, gameWinner, playerData, currentInning, actions, onClose, onEndGame }) => {
    // Memoize expensive calculations
    const { gameDuration, isGameCompleted, highestRun } = useMemo(() => {
      const duration = calculateGameDuration(actions);
      const completed = !!gameWinner;
      const maxRun = Math.max(...playerData.map((p) => p.highRun));
      return { gameDuration: duration, isGameCompleted: completed, highestRun: maxRun };
    }, [actions, gameWinner, playerData]);

    const dialog = useRef<HTMLDialogElement>(null);
    const cancel = useRef<HTMLButtonElement>(null);
    const discard = useRef<HTMLButtonElement>(null);
    const [step, setStep] = useState<
      'choices' | 'confirm' | 'busy' | 'error' | 'changed'
    >('choices');
    const busy = step === 'busy';
    const confirming = step !== 'choices';

    useEffect(() => {
      const node = dialog.current!;
      node.showModal();
      return () => node.close();
    }, []);

    const back = () => {
      if (busy) return;
      if (!confirming) return onClose();
      setStep('choices');
      requestAnimationFrame(() => discard.current?.focus());
    };

    useEffect(() => {
      if (confirming) cancel.current?.focus();
    }, [confirming]);

    return (
      <dialog
        ref={dialog}
        aria-label={confirming ? 'Discard game?' : 'End game'}
        onCancel={(event) => {
          event.preventDefault();
          back();
        }}
        className="m-auto w-[94vw] max-w-sm sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-2xl bg-white dark:bg-gray-800 dark:text-white shadow-2xl backdrop:bg-black/60 [overflow-wrap:anywhere]"
      >
        {confirming && (
          <div className="p-5">
            <h2 className="text-xl font-bold">Discard game?</h2>
            <p className="my-3">
              Discarding removes this game and its autosaved copy from history and stats.
              You can’t undo this.
            </p>
            {step === 'changed' && (
              <p role="alert" className="mb-3 text-red-700 dark:text-red-300">
                This game changed. Reload to review the latest version before discarding.
              </p>
            )}
            {step === 'error' && (
              <p role="alert" className="mb-3 text-red-700 dark:text-red-300">
                Couldn’t confirm removal. Check your connection and device storage, then
                try again.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                ref={cancel}
                disabled={busy}
                onClick={back}
                className="min-h-12 rounded-lg border"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                className="min-h-12 rounded-lg bg-red-700 text-white font-semibold disabled:opacity-60"
                onClick={async () => {
                  setStep('busy');
                  try {
                    if (!(await onDiscard())) setStep('changed');
                  } catch {
                    setStep('error');
                  }
                }}
              >
                {busy ? 'Discarding…' : 'Discard Game'}
              </button>
            </div>
          </div>
        )}
        <div hidden={confirming}>
          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-3 right-3 z-10 w-7 h-7 flex items-center justify-center rounded-full bg-black bg-opacity-20 hover:bg-opacity-30 text-white transition-colors"
            aria-label="Close"
          >
            <svg
              className="w-3.5 h-3.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>

          {/* Header with celebration */}
          <div
            className={`shrink-0 p-3 sm:p-4 text-center ${isGameCompleted ? 'bg-gradient-to-r from-yellow-400 via-yellow-500 to-yellow-600' : 'bg-gray-100 dark:bg-gray-700'} rounded-t-2xl`}
          >
            {isGameCompleted && gameWinner ? (
              <div className="text-white">
                <div className="text-3xl sm:text-4xl mb-0.5 sm:mb-1">🏆</div>
                <h2 className="text-lg sm:text-2xl font-bold">Congratulations!</h2>
                <p className="text-base sm:text-lg font-semibold">
                  {gameWinner.name} Wins!
                </p>
                <div className="flex items-center justify-center mt-0.5 sm:mt-1 space-x-2">
                  <span className="text-lg sm:text-2xl font-bold">
                    {gameWinner.score}
                  </span>
                  <span className="text-sm sm:text-base">points</span>
                </div>
              </div>
            ) : (
              <div className="text-gray-800 dark:text-white">
                <div className="text-3xl sm:text-4xl mb-1 sm:mb-2">⏹️</div>
                <h2 className="text-xl sm:text-2xl font-bold mb-1 sm:mb-2">End Game?</h2>
                <p className="text-sm sm:text-base text-gray-600 dark:text-gray-300">
                  Choose a winner if the result was agreed. Otherwise, leave it undecided.
                </p>
              </div>
            )}
          </div>

          {/* Scrollable body: stats + player results */}
          <div>
            {/* Game Overview */}
            <div className="p-3 sm:p-4 bg-gray-50 dark:bg-gray-700">
              <div className="grid grid-cols-3 gap-2 sm:gap-4 text-center">
                <div>
                  <div className="text-lg sm:text-2xl font-bold text-blue-600 dark:text-blue-400">
                    {gameDuration}
                  </div>
                  <div className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">
                    Duration
                  </div>
                </div>
                <div>
                  <div className="text-lg sm:text-2xl font-bold text-green-600 dark:text-green-400">
                    {currentInning}
                  </div>
                  <div className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">
                    Innings
                  </div>
                </div>
                <div>
                  <div className="text-lg sm:text-2xl font-bold text-purple-600 dark:text-purple-400">
                    {highestRun}
                  </div>
                  <div className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">
                    High Run
                  </div>
                </div>
              </div>
            </div>

            {/* Player Results Summary */}
            <div className="p-3 sm:p-4 pt-0">
              <div className="space-y-2">
                {playerData.map((player) => {
                  const isWinner = gameWinner?.id === player.id;
                  return (
                    <div
                      key={player.id}
                      className={`p-2.5 sm:p-3 rounded-lg border-2 ${isWinner ? 'border-yellow-400 bg-yellow-50 dark:bg-yellow-900/20' : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800'}`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          {isWinner && <span className="text-lg sm:text-xl">👑</span>}
                          <h3 className="text-base sm:text-lg font-semibold dark:text-white">
                            {player.name}
                          </h3>
                        </div>
                        <div className="text-xl sm:text-2xl font-bold text-blue-600 dark:text-blue-400">
                          {player.score}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <form
            className="shrink-0 p-3 sm:p-4 bg-gray-50 dark:bg-gray-700 rounded-b-2xl"
            onSubmit={(event) => {
              event.preventDefault();
              const choice = new FormData(event.currentTarget).get('winner');
              const selected = playerData.find((player) => String(player.id) === choice);
              onEndGame(gameWinner?.id ?? selected?.id ?? null);
            }}
          >
            {!gameWinner && (
              <fieldset className="mb-3 text-sm dark:text-white">
                <legend className="mb-1 font-semibold">
                  Declare a winner (optional)
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {[{ id: null, name: 'No winner' }, ...playerData].map(
                    ({ id, name }) => (
                      <label
                        key={id ?? 'none'}
                        className="flex min-h-12 min-w-0 items-center gap-1.5 rounded-lg border border-gray-300 px-2 py-2 cursor-pointer has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-100 has-[:checked]:text-indigo-950"
                      >
                        <input
                          type="radio"
                          name="winner"
                          value={id ?? ''}
                          defaultChecked={id === null}
                          className="shrink-0 accent-indigo-600"
                        />
                        <span className="min-w-0 break-words">{name}</span>
                      </label>
                    ),
                  )}
                </div>
              </fieldset>
            )}
            <button
              type="submit"
              className="w-full py-2.5 sm:py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium transition-colors text-sm sm:text-base"
            >
              {isGameCompleted ? 'Continue' : 'Save to History'}
            </button>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 rounded-lg border font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                ref={discard}
                onClick={() => setStep('confirm')}
                className="min-h-11 rounded-lg font-medium text-red-700 dark:text-red-300 hover:underline"
              >
                Discard Game
              </button>
            </div>
          </form>
        </div>
      </dialog>
    );
  },
);
