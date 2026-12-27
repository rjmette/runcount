import React, { useEffect, useRef, useState } from 'react';

interface BreakDialogProps {
  onClose: () => void;
  onChangeBreaker: (playerId: number) => void;
  players: string[];
  currentBreakingPlayerId: number;
}

const BreakDialog: React.FC<BreakDialogProps> = ({
  onClose,
  onChangeBreaker,
  players,
  currentBreakingPlayerId,
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(currentBreakingPlayerId);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="opening-break-title"
      className="m-auto w-[92vw] max-w-sm rounded-2xl bg-white p-4 text-gray-900 shadow-xl backdrop:bg-black/60 dark:bg-gray-800 dark:text-white"
    >
      <h2 id="opening-break-title" className="text-center text-xl font-bold">
        Who breaks?
      </h2>
      <div className="my-4 grid grid-cols-2 gap-3">
        {players.map((name, index) => (
          <button
            key={index}
            type="button"
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
            className="min-h-12 rounded-lg border-2 p-2 font-semibold [overflow-wrap:anywhere] aria-pressed:border-indigo-600 aria-pressed:bg-indigo-600 aria-pressed:text-white"
          >
            {selected === index && <span aria-hidden="true">✓ </span>}
            {name}
          </button>
        ))}
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onClose}
          className="min-h-12 flex-1 rounded-lg border"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={selected === currentBreakingPlayerId}
          onClick={() => {
            onChangeBreaker(selected);
            onClose();
          }}
          className="min-h-12 flex-1 rounded-lg bg-indigo-600 font-semibold text-white disabled:opacity-50"
        >
          Confirm
        </button>
      </div>
    </dialog>
  );
};

export default BreakDialog;
