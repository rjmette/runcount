import React, { useState, useRef } from 'react';

import { deleteSnapshot, pendingWrite } from '../../backend/gameWrites';
import { useError } from '../../context/ErrorContext';
import { useGamePersist } from '../../context/GamePersistContext';
import { persistGameHelper } from '../../hooks/useGameSave';
import { type GameScoringProps } from '../../types/game';
import { gameKey, activeKey } from '../../utils/gameStorage';
import { isValidGameData } from '../../utils/gameValidation';
import { readValidated } from '../../utils/storage';
import PlayerScoreCard from '../PlayerScoreCard';

import { GameScoringActions } from './components/GameScoringActions';
import { GameScoringModals } from './components/GameScoringModals';
import { GameScoringToolbar } from './components/GameScoringToolbar';
import { GameStatusBar } from './components/GameStatusBar';
import { ScoreReview } from './components/ScoreReview';
import { useBreakFoulModal } from './hooks/useBreakFoulModal';
import { useFoulFlow } from './hooks/useFoulFlow';
import { useGameActions } from './hooks/useGameActions';
import { useGameScoringHistory } from './hooks/useGameHistory';
import { useParentStateSync } from './hooks/useParentStateSync';
import { useScoringPersist, type ScoringPersistGame } from './hooks/useScoringPersist';
import { useScoringSession } from './hooks/useScoringSession';
import { hasPendingBreak, openingPlayers, ownsOpeningBreak } from './utils/openingBreak';
import { replayActions } from './utils/replayActions';

const GameScoring: React.FC<GameScoringProps> = ({
  players,
  playerTargetScores,
  gameId,
  setGameId,
  finishGame,
  backend,
  user,
  breakingPlayerId = 0,
  shotClockSeconds,
  matchStartTime: parentMatchStartTime,
  matchEndTime: parentMatchEndTime,
  setMatchStartTime: parentSetMatchStartTime,
  setMatchEndTime: parentSetMatchEndTime,
  turnStartTime: parentTurnStartTime,
  setTurnStartTime: parentSetTurnStartTime,
  ballsOnTable: parentBallsOnTable,
  setBallsOnTable: parentSetBallsOnTable,
}) => {
  const { saveGameState, getGameState, clearGameState } = useGamePersist();

  const [showEndGameModal, setShowEndGameModal] = useState(false);
  const [showBOTModal, setShowBOTModal] = useState(false);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showInningsModal, setShowInningsModal] = useState(false);
  const [showBreakDialog, setShowBreakDialog] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  const { addError } = useError();

  const persistGameRef = useRef<ScoringPersistGame>(async () => {
    /* wired below once session timers are available */
  });

  const {
    saveHead,
    currentBreakingPlayerId,
    setCurrentBreakingPlayerId,
    activePlayerIndex,
    setActivePlayerIndex,
    playerData,
    setPlayerData,
    actions,
    setActions,
    currentInning,
    setCurrentInning,
    currentRun,
    setCurrentRun,
    ballsOnTable,
    setBallsOnTable,
    gameWinner,
    setGameWinner,
    isUndoEnabled,
    setIsUndoEnabled,
    playerNeedsReBreak,
    setPlayerNeedsReBreak,
    matchStartTime,
    matchEndTime,
    setMatchEndTime,
    turnStartTime,
    setTurnStartTime,
  } = useScoringSession({
    players,
    playerTargetScores,
    gameId,
    setGameId,
    breakingPlayerId,
    getGameState,
    persistGame: (...args) => {
      void persistGameRef.current(...args);
    },
  });

  const scoringUser = user ?? null;

  const { persistGame } = useScoringPersist({
    backend,
    user: scoringUser,
    saveHead,
    currentBreakingPlayerId,
    matchStartTime,
    matchEndTime,
    turnStartTime,
    saveGameState,
    clearGameState,
  });

  persistGameRef.current = persistGame;

  const { handleAddScore, handleAddFoul, handleAddSafety, handleAddMiss } =
    useGameActions({
      playerData,
      activePlayerIndex,
      currentRun,
      ballsOnTable,
      actions,
      gameId: gameId || '',
      currentInning,
      persistGame: (
        nextGameId,
        nextPlayers,
        nextActions,
        completed,
        winner_id,
        turnStart,
      ) =>
        void persistGame(
          nextGameId,
          nextPlayers,
          nextActions,
          completed,
          winner_id,
          turnStart,
          undefined,
          'Could not save your recent action to the cloud. It will retry automatically.',
        ),
      setPlayerData,
      setActions,
      setBallsOnTable,
      setCurrentRun,
      setActivePlayerIndex,
      setCurrentInning,
      setGameWinner,
      setShowEndGameModal,
      setPlayerNeedsReBreak,
      setShowAlertModal,
      setAlertMessage,
      setIsUndoEnabled,
      playerNeedsReBreak,
      setMatchEndTime,
      setTurnStartTime,
    });

  const { setShowHistoryModal, handleUndoLastAction } = useGameScoringHistory({
    players,
    playerTargetScores,
    breakingPlayerId: currentBreakingPlayerId,
    actions,
    gameId: gameId || '',
    persistGame: (gameId, players, actions, completed, winner_id, turn) =>
      void persistGame(
        gameId,
        players,
        actions,
        completed,
        winner_id,
        turn,
        undefined,
        'Failed to update game history in the cloud. Your local history is intact.',
      ),
    setGameWinner,
    setMatchEndTime,
    setPlayerData,
    setActions,
    setActivePlayerIndex,
    setCurrentInning,
    setBallsOnTable,
    setCurrentRun,
    setPlayerNeedsReBreak,
    setIsUndoEnabled,
  });

  const { showBreakFoulModal, setShowBreakFoulModal } = useBreakFoulModal(actions);

  const resolveBreakFoul = (breakDecision: 'accept' | 'repeat') => {
    const nextActions = actions.map((action, index) =>
      index === actions.length - 1 ? { ...action, breakDecision } : action,
    );
    const next = replayActions({
      players,
      playerTargetScores,
      breakingPlayerId: currentBreakingPlayerId,
      actions: nextActions,
    });
    const turn = new Date();
    setActions(nextActions);
    setActivePlayerIndex(next.activePlayerIndex);
    setPlayerData(next.playerData);
    setCurrentInning(next.currentInning);
    setBallsOnTable(next.ballsOnTable);
    setPlayerNeedsReBreak(next.playerNeedsReBreak);
    setTurnStartTime(turn);
    setShowBreakFoulModal(false);
    if (breakDecision === 'repeat') {
      setAlertMessage(
        next.playerData[next.activePlayerIndex].name +
          ' must break again. The same foul penalties apply.',
      );
      setShowAlertModal(true);
    }
    if (gameId) void persistGame(gameId, next.playerData, nextActions, false, null, turn);
  };

  useParentStateSync({
    matchStartTime,
    matchEndTime,
    turnStartTime,
    ballsOnTable,
    parentMatchStartTime,
    parentMatchEndTime,
    parentTurnStartTime,
    parentBallsOnTable,
    parentSetMatchStartTime,
    parentSetMatchEndTime,
    parentSetTurnStartTime,
    parentSetBallsOnTable,
  });

  const {
    foulFlowState,
    handleActionClick,
    handleBreakFoulPenaltySelect,
    handleCancelBreakFoulPenalty,
    handleConsecutivePenaltySelect,
    handleCancelConsecutivePenalty,
    handleBOTSubmit,
  } = useFoulFlow({
    actions,
    currentInning,
    playerNeedsReBreak,
    playerData,
    activePlayerIndex,
    ballsOnTable,
    handleAddScore,
    handleAddFoul,
    handleAddSafety,
    handleAddMiss,
    setShowBOTModal,
  });

  const showSummary = () => {
    // A stale finish is stored under its own ID. Leave the scoring ID alone
    // until navigation so all edits in this tab stay on the same draft.
    const saved = saveHead.current;
    if (saved?.conflictOf && saved.conflictOf === gameId) setGameId(saved.id);
    finishGame('summary');
  };

  const handleDiscard = async () => {
    // A retry may move an imported game to a new ID. Recheck the live head
    // after that write settles, even if the upload failed.
    if (gameId && scoringUser)
      await pendingWrite(scoringUser, gameId)?.catch(() => undefined);
    const head = saveHead.current;
    if (
      !head ||
      head.owner_id !== scoringUser?.id ||
      (head.conflictOf ?? head.id) !== gameId
    )
      return false;

    // A stale tab may be scoring a device-only draft of a different cloud game.
    const id = head.id;
    const key = gameKey(scoringUser, id);
    const stored = readValidated(key, isValidGameData, null);
    if (
      stored &&
      (stored.id !== id ||
        stored.owner_id !== head.owner_id ||
        stored.revision !== head.revision ||
        new Date(stored.date).getTime() !== new Date(head.date).getTime())
    )
      return false;
    if (scoringUser && !head.conflictOf) await deleteSnapshot(backend, scoringUser, id);
    else localStorage.removeItem(key);
    if (localStorage.getItem(key) !== null) throw new Error('History still present');

    // A different game may have taken the active slot during the upload.
    const active = getGameState();
    if (active?.id === id && active.owner_id === scoringUser?.id) {
      clearGameState();
      if (localStorage.getItem(activeKey(scoringUser)) !== null)
        throw new Error('Active game still present');
    }
    finishGame('setup');
    return true;
  };

  const handleEndGame = (winnerId: number | null) => {
    // The target-reaching action already persisted the final score.
    if (gameWinner) {
      showSummary();
      return;
    }
    if (gameId) {
      const endTime = new Date();

      setMatchEndTime(endTime);

      void persistGameHelper({
        backend,
        user: scoringUser,
        saveHead,
        saveGameState,
        clearGameState,
        matchStartTime: matchStartTime ? matchStartTime.toISOString() : undefined,
        matchEndTime: endTime.toISOString(),
        turnStartTime: turnStartTime ? turnStartTime.toISOString() : undefined,
        gameId,
        players: playerData,
        actions,
        breakingPlayerId: currentBreakingPlayerId,
        completed: true,
        winner_id: winnerId,
      });
    } else {
      clearGameState();
    }

    showSummary();
  };

  const canChangeBreaker =
    !!gameId &&
    !matchEndTime &&
    !gameWinner &&
    actions.length === 0 &&
    !showBOTModal &&
    !showEndGameModal &&
    !foulFlowState.showBreakPenaltyModal &&
    hasPendingBreak(saveHead.current, gameId, currentBreakingPlayerId);

  const handleChangeBreaker = (breaker: number) => {
    const head = saveHead.current;
    if (
      !canChangeBreaker ||
      !gameId ||
      !head ||
      breaker === currentBreakingPlayerId ||
      !playerData[breaker]
    )
      return;
    // The local head advances synchronously, before React renders or uploads finish.
    if (
      !hasPendingBreak(head, gameId, currentBreakingPlayerId) ||
      !ownsOpeningBreak(head, getGameState(), scoringUser)
    ) {
      addError(
        'This match changed or could not be saved. Reload before changing the breaker.',
      );
      return;
    }
    const next = replayActions({
      players,
      playerTargetScores,
      breakingPlayerId: breaker,
      actions: [],
    });
    const turn = new Date();
    setCurrentBreakingPlayerId(breaker);
    setActivePlayerIndex(next.activePlayerIndex, turn);
    setPlayerData(next.playerData);
    void persistGameHelper({
      backend,
      user: scoringUser,
      saveHead,
      saveGameState,
      clearGameState,
      gameId,
      players: openingPlayers(next.playerData, breaker),
      actions: [],
      breakingPlayerId: breaker,
      completed: false,
      winner_id: null,
      matchStartTime: matchStartTime?.toISOString(),
      turnStartTime: turn.toISOString(),
    });
  };

  const rackNumber =
    actions.filter((a) => a.type === 'score' && a.value === 0).length + 1;

  return (
    <div className="mx-auto w-full max-w-[1180px] rc-scope">
      <div className="rc-players">
        {playerData.map((player, index) => (
          <PlayerScoreCard
            key={player.id}
            player={player}
            isActive={index === activePlayerIndex}
            onAddScore={() => handleActionClick('newrack')}
            onAddFoul={() => handleActionClick('foul')}
            onAddSafety={() => handleActionClick('safety')}
            onAddMiss={() => handleActionClick('miss')}
            onShowHistory={() => setShowHistoryModal(true)}
            targetScore={player.targetScore}
            needsReBreak={playerNeedsReBreak === player.id}
            isInitialBreak={canChangeBreaker}
            onBreakClick={() => setShowBreakDialog(true)}
          />
        ))}
      </div>

      <GameStatusBar
        ballsOnTable={ballsOnTable}
        currentInning={currentInning}
        rackNumber={rackNumber}
        turnStartTime={turnStartTime}
        isRunning={!matchEndTime}
        shotClockSeconds={shotClockSeconds}
      />

      <GameScoringActions onActionClick={handleActionClick} />

      <GameScoringToolbar
        isUndoEnabled={isUndoEnabled}
        matchStartTime={matchStartTime}
        matchEndTime={matchEndTime}
        onShowInnings={() => setShowInningsModal(true)}
        onUndo={handleUndoLastAction}
        onEndGame={() => setShowEndGameModal(true)}
        onShowHelp={() => setShowHelpModal(true)}
      />

      <GameScoringModals
        review={
          gameId &&
          !gameWinner &&
          !matchEndTime && (
            <ScoreReview
              key={gameId}
              players={playerData}
              actions={actions}
              breaker={currentBreakingPlayerId}
              onApply={(corrected, next) => {
                setActions(corrected);
                setPlayerData(next.playerData);
                // Counts never change the turn. Keep the existing turn clock.
                if (next.activePlayerIndex !== activePlayerIndex)
                  setActivePlayerIndex(next.activePlayerIndex);
                setCurrentInning(next.currentInning);
                setBallsOnTable(next.ballsOnTable);
                setCurrentRun(next.currentRun);
                setPlayerNeedsReBreak(next.playerNeedsReBreak);
                setIsUndoEnabled(true);
                setShowInningsModal(false);
                setGameWinner(next.gameWinner);
                if (next.gameWinner) {
                  setMatchEndTime(new Date());
                  setShowEndGameModal(true);
                }
                void persistGame(
                  gameId,
                  next.playerData,
                  corrected,
                  !!next.gameWinner,
                  next.gameWinner?.id ?? null,
                );
              }}
            />
          )
        }
        playerData={playerData}
        activePlayerIndex={activePlayerIndex}
        actions={actions}
        currentInning={currentInning}
        gameWinner={gameWinner}
        ballsOnTable={ballsOnTable}
        players={players}
        currentBreakingPlayerId={currentBreakingPlayerId}
        alertMessage={alertMessage}
        foulFlowState={foulFlowState}
        showBreakFoulModal={showBreakFoulModal}
        showEndGameModal={showEndGameModal}
        showBOTModal={showBOTModal}
        showAlertModal={showAlertModal}
        showHelpModal={showHelpModal}
        showBreakDialog={showBreakDialog && canChangeBreaker}
        showInningsModal={showInningsModal}
        onCloseBreakFoulModal={() => setShowBreakFoulModal(false)}
        onAcceptTable={() => resolveBreakFoul('accept')}
        onRequireReBreak={() => resolveBreakFoul('repeat')}
        onCancelBreakFoulPenalty={handleCancelBreakFoulPenalty}
        onSelectBreakFoulPenalty={handleBreakFoulPenaltySelect}
        onSelectConsecutivePenalty={handleConsecutivePenaltySelect}
        onCancelConsecutivePenalty={handleCancelConsecutivePenalty}
        onCloseEndGameModal={() => setShowEndGameModal(false)}
        onEndGame={handleEndGame}
        onDiscard={handleDiscard}
        onCloseBOTModal={() => setShowBOTModal(false)}
        onBOTSubmit={handleBOTSubmit}
        onCloseAlertModal={() => setShowAlertModal(false)}
        onCloseHelpModal={() => setShowHelpModal(false)}
        onCloseBreakDialog={() => setShowBreakDialog(false)}
        onChangeBreaker={handleChangeBreaker}
        onCloseInningsModal={() => setShowInningsModal(false)}
      />
    </div>
  );
};

export default GameScoring;
