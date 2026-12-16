import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import App from './App';

const { open, listen } = vi.hoisted(() => ({
  open: vi.fn<(options: { url: string }) => Promise<void>>(),
  listen:
    vi.fn<
      (
        _event: string,
        handler: (event: { url: string }) => Promise<void>,
      ) => Promise<{ remove: () => Promise<void> }>
    >(),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: listen } }));
vi.mock('@capacitor/browser', () => ({ Browser: { open, close: async () => {} } }));

beforeEach(() => {
  localStorage.clear();
  listen.mockReset().mockResolvedValue({ remove: async () => {} });
  open.mockReset().mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

async function startGoogleLogin() {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Google' }));
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
  const state = new URL(open.mock.calls[0][0].url).searchParams.get('state');
  const callback = listen.mock.calls[0][1];
  await act(() => callback({ url: `runcount://auth/callback?code=test&state=${state}` }));
}

it('replaces Sign in with the profile button after a native Google return', async () => {
  const claims = btoa(JSON.stringify({ sub: 'player', email: 'player@example.com' }));
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json({
        id_token: `test.${claims}.test`,
        access_token: 'access',
        expires_in: 3600,
      }),
    ),
  );
  await startGoogleLogin();
  expect(await screen.findByRole('button', { name: 'Open profile menu' })).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
});

it('shows an error when the native token exchange fails', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 400 })));
  await startGoogleLogin();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not finish Google sign-in',
  );
  expect(screen.getByRole('button', { name: 'Google' })).toBeEnabled();
});
