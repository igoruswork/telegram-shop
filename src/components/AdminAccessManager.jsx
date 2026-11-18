import React, { useCallback, useEffect, useState } from 'react';
import { createAdminPassword, listAdmins, removeAdmin, setAdminRights } from '../lib/adminAccess';
import { copyToClipboard } from '../lib/clipboard';
import { isPhoneComplete, normalizePhoneInput } from '../lib/phone';
import './AdminAccess.css';

const loginLink = () => new URL('company/admin/', document.baseURI).href;

export function AdminAccessManager() {
  const [admins, setAdmins] = useState(null);
  const [phone, setPhone] = useState('');
  const [canShop, setCanShop] = useState(false);
  const [canPeople, setCanPeople] = useState(true);
  const [issued, setIssued] = useState(null); // { phone, password }
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(''); // 'password:+380…' | 'remove:+380…'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => setAdmins(await listAdmins()), []);

  useEffect(() => {
    reload().catch((failure) => setError(failure.message));
  }, [reload]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    setConfirm('');
    try {
      await action();
      await reload();
      return true;
    } catch (failure) {
      setError(failure.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const issuePassword = async (target) => {
    const password = await createAdminPassword(target);
    setIssued({ phone: target, password });
    setCopied(false);
  };

  const add = async (event) => {
    event.preventDefault();
    const target = normalizePhoneInput(phone);
    if (!isPhoneComplete(target)) {
      setError('Введіть номер у форматі +380XXXXXXXXX.');
      return;
    }
    if (admins?.some((admin) => admin.phone === target)) {
      setError('Цей номер вже є у списку.');
      return;
    }
    const done = await run(async () => {
      await setAdminRights(target, canShop, canPeople);
      await issuePassword(target);
    });
    if (done) setPhone('');
  };

  const copy = async () => {
    await copyToClipboard(`Вхід адміністратора: ${loginLink()}\nПароль: ${issued.password}`);
    setCopied(true);
  };

  return (
    <div className="admin-settings-card admin-section-card">
      <div className="admin-create-head">
        <div>
          <div className="admin-create-title">Адміністратори</div>
          <div className="admin-settings-subtitle">Доступ до магазину та People вмикається окремо.</div>
        </div>
      </div>

      <form className="adm-add" onSubmit={add}>
        <input
          className="admin-input"
          type="tel"
          inputMode="numeric"
          value={phone}
          placeholder="0660594093"
          aria-label="Телефон адміністратора"
          onChange={(event) => { setPhone(event.target.value); setError(''); }}
          maxLength={13}
        />
        <div className="adm-checks">
          <label className="adm-check">
            <input type="checkbox" checked={canShop} onChange={(event) => setCanShop(event.target.checked)} /> Shop
          </label>
          <label className="adm-check">
            <input type="checkbox" checked={canPeople} onChange={(event) => setCanPeople(event.target.checked)} /> People
          </label>
        </div>
        <button type="submit" className="admin-save-btn" disabled={busy}>Додати та створити пароль</button>
      </form>

      {error ? <div className="admin-phone-error" role="alert">{error}</div> : null}

      {issued ? (
        <div className="adm-issued">
          <div>Пароль для {issued.phone}. Він показується лише зараз:</div>
          <div className="adm-password">{issued.password}</div>
          <div className="adm-row">
            <button type="button" className="adm-btn is-primary" onClick={copy}>
              {copied ? '✓ Скопійовано' : 'Скопіювати посилання й пароль'}
            </button>
            <button type="button" className="adm-btn" onClick={() => setIssued(null)}>Закрити</button>
          </div>
        </div>
      ) : null}

      <div className="adm-list">
        {admins === null && !error ? <div className="adm-note">Завантаження…</div> : null}
        {(admins || []).map((admin) => (
          <div className="adm-item" key={admin.phone}>
            <div className="adm-item-head">
              <span className="adm-phone">{admin.phone}</span>
              <span className="adm-note">
                {admin.isSuper ? 'супер адмін' : admin.hasPassword ? 'пароль створено' : 'без пароля'}
              </span>
            </div>
            {admin.isSuper ? null : (
              <>
                <div className="adm-checks">
                  <label className="adm-check">
                    <input
                      type="checkbox"
                      checked={admin.canShop}
                      disabled={busy}
                      onChange={(event) => run(() => setAdminRights(admin.phone, event.target.checked, admin.canPeople))}
                    /> Shop
                  </label>
                  <label className="adm-check">
                    <input
                      type="checkbox"
                      checked={admin.canPeople}
                      disabled={busy}
                      onChange={(event) => run(() => setAdminRights(admin.phone, admin.canShop, event.target.checked))}
                    /> People
                  </label>
                </div>
                <div className="adm-row">
                  {confirm === `password:${admin.phone}` ? (
                    <button type="button" className="adm-btn is-danger" disabled={busy} onClick={() => run(() => issuePassword(admin.phone))}>
                      Старий пароль перестане діяти. Створити?
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="adm-btn"
                      disabled={busy}
                      onClick={() => (admin.hasPassword ? setConfirm(`password:${admin.phone}`) : run(() => issuePassword(admin.phone)))}
                    >
                      {admin.hasPassword ? 'Новий пароль' : 'Створити пароль'}
                    </button>
                  )}
                  {confirm === `remove:${admin.phone}` ? (
                    <button type="button" className="adm-btn is-danger" disabled={busy} onClick={() => run(() => removeAdmin(admin.phone))}>
                      Точно видалити?
                    </button>
                  ) : (
                    <button type="button" className="adm-btn is-danger" disabled={busy} onClick={() => setConfirm(`remove:${admin.phone}`)}>
                      Видалити
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
