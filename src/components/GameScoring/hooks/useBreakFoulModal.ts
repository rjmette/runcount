import { useState, useEffect } from 'react';

import type { GameAction } from '../../../types/game';

export const useBreakFoulModal = (actions: GameAction[]) => {
  const [showBreakFoulModal, setShowBreakFoulModal] = useState(false);
  const last = actions[actions.length - 1];
  useEffect(() => {
    setShowBreakFoulModal(
      Boolean(
        last?.isBreakFoul && last.type === 'foul' && !last.reBreak && !last.breakDecision,
      ),
    );
  }, [last]);
  return { showBreakFoulModal, setShowBreakFoulModal };
};
