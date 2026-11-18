import React, { useState } from 'react';
import './AdminAccess.css';

export function AdminPasswordForm({ onLogin, onSuccess }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (!password.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const session = await onLogin(password);
      if (session) onSuccess?.(session);
      else setError('Невірний пароль.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="adm-form" onSubmit={submit}>
      <label className="adm-field">
        <span>Пароль адміністратора</span>
        <input
          type="password"
          value={password}
          onChange={(event) => { setPassword(event.target.value); setError(''); }}
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck="false"
          autoFocus
          aria-invalid={Boolean(error)}
        />
      </label>
      {error ? <div className="adm-error" role="alert">{error}</div> : null}
      <button type="submit" className="adm-btn is-primary" disabled={busy || !password.trim()}>
        {busy ? 'Перевірка…' : 'Увійти'}
      </button>
    </form>
  );
}
