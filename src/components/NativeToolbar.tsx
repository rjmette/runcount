import { createContext, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { StatusBar, Style } from '@capacitor/status-bar';

import type { AppUser } from '../types/auth';

interface NativeToolbarProps {
  user: AppUser | null;
  scoring: boolean;
  darkMode: boolean;
  onAuthClick: () => void;
  themeButton: ReactNode;
  children: ReactNode;
}

export const NativeToolbar = ({
  user,
  scoring,
  darkMode,
  onAuthClick,
  themeButton,
  children,
}: NativeToolbarProps) => {
  useEffect(() => {
    void StatusBar.setStyle({ style: darkMode ? Style.Dark : Style.Light }).catch(
      (error) => console.warn('Unable to update status bar style', error),
    );
  }, [darkMode]);

  return (
    <div className="rcs-scope rc-native-tools">
      {children}
      {!scoring && !user && (
        <>
          <button type="button" className="rc-native-signin" onClick={onAuthClick}>
            Sign in
          </button>
          {themeButton}
        </>
      )}
    </div>
  );
};

export const NativeOptionsContext = createContext<{
  user: AppUser | null;
  onAuthClick: () => void;
  onProfileClick: () => void;
  themeButton: ReactNode;
  status: ReactNode;
} | null>(null);

export const GameOptions = ({
  onShowHelp,
  children,
}: {
  onShowHelp: () => void;
  children: ReactNode;
}) => {
  const options = useContext(NativeOptionsContext);
  const dialog = useRef<HTMLDialogElement>(null);
  if (!options) return children;
  const { user, onProfileClick, onAuthClick, themeButton, status } = options;
  const open = (action: () => void) => {
    dialog.current?.close();
    action();
  };
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="rc-pill"
        onClick={() => dialog.current?.showModal()}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
        More
      </button>
      <dialog
        ref={dialog}
        aria-label="Game options"
        className="rc-native-options rcs-scope"
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="flex flex-col p-3">
          <div className="rc-native-tools">{status}</div>
          <button type="button" onClick={() => open(user ? onProfileClick : onAuthClick)}>
            {user ? 'My Profile' : 'Sign in'}
          </button>
          {themeButton}
          <button type="button" onClick={() => open(onShowHelp)}>
            Help
          </button>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </>
  );
};
