import React from 'react';
import ReactDOM from 'react-dom/client';
import { AdminPasswordForm } from '../components/AdminPasswordForm';
import { useAdminSession } from '../lib/adminAccess';

// /company/admin/: one sign-in page for People and the shop's administration.
function AdminLogin() {
  const { ready, session, login, logout } = useAdminSession();
  const noRights = session && !session.canShop && !session.canPeople;

  return (
    <main className="adm-page">
      <section className="adm-card">
        <h1>Вхід адміністратора</h1>
        {!ready ? <p>Перевірка…</p> : null}
        {ready && !session ? (
          <>
            <p>Введіть пароль, який вам надіслали.</p>
            <AdminPasswordForm
              onLogin={login}
              onSuccess={(next) => {
                if (next.canPeople && !next.canShop) window.location.href = '../';
              }}
            />
          </>
        ) : null}
        {ready && session ? (
          <>
            <p>
              {session.phone}
              {noRights ? ': доступ вимкнено. Зверніться до адміністратора.' : ''}
            </p>
            <div className="adm-actions">
              {session.canPeople ? <a className="adm-btn is-primary" href="../">Редагувати People</a> : null}
              {session.canShop ? <a className="adm-btn is-primary" href="../../">Адмінка магазину</a> : null}
              <button type="button" className="adm-btn" onClick={logout}>Вийти</button>
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AdminLogin />
  </React.StrictMode>
);
