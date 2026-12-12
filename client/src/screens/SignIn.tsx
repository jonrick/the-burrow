import { useState } from 'react';
import { api } from '../api.ts';
import { Masthead } from '../ui.tsx';

const LAST_USERNAME = 'burrow:last-username';

export function SignIn({ onDone, houseName }: { onDone: () => void; houseName?: string }) {
  const [username, setUsername] = useState(() => localStorage.getItem(LAST_USERNAME) ?? '');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function attempt() {
    if (busy) return;
    const normalizedUsername = username.trim().toLowerCase();
    setBusy(true);
    setNote('');
    try {
      await api.signIn(normalizedUsername, password);
      localStorage.setItem(LAST_USERNAME, normalizedUsername);
      onDone();
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'that did not work');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <div className="weave" />
      <div className="inner touch">
        <Masthead houseName={houseName} sub="sign in" />
        <div className="signin">
          <form
            aria-busy={busy}
            onSubmit={(event) => {
              event.preventDefault();
              void attempt();
            }}
          >
            <label className="label" htmlFor="signin-username">Username</label>
            <input
              className="field"
              id="signin-username"
              name="username"
              type="text"
              autoFocus
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="first.last"
              required
              value={username}
              onChange={(event) => setUsername(event.currentTarget.value)}
            />
            <label className="label" htmlFor="signin-password">Password</label>
            <input
              className="field"
              id="signin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="password"
              required
              value={password}
              onChange={(event) => setPassword(event.currentTarget.value)}
            />
            <button className="cta" type="submit" disabled={busy}>
              {busy ? 'Coming in…' : 'Come in'}
            </button>
          </form>
          <p className="notice" aria-live="polite">{note}</p>
        </div>
      </div>
    </div>
  );
}
