// Administrator sign-in. The server decides everything: this file only keeps
// the session token and asks what it currently allows.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const TOKEN_KEY = 'procare-admin-token';
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const client = url && key
  ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const ERRORS = {
  admin_forbidden: 'Немає прав на цю дію. Увійдіть знову.',
  admin_bad_phone: 'Введіть номер у форматі +380XXXXXXXXX.',
  admin_super_locked: 'Доступ супер адміна змінити не можна.',
  admin_not_found: 'Такого адміністратора немає.',
};

async function call(name, args) {
  if (!client) throw new Error('Supabase не налаштовано.');
  const { data, error } = await client.rpc(name, args);
  if (error) {
    const code = Object.keys(ERRORS).find((item) => error.message?.includes(item));
    throw new Error(code ? ERRORS[code] : 'Сервер не відповів. Спробуйте ще раз.');
  }
  return data;
}

export function getAdminToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setAdminToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Private mode: the sign-in lasts until the page is closed at most.
  }
}

export const adminHasAccess = (phone, area) => call('admin_has_access', { p_phone: phone, p_area: area });
export const listAdmins = () => call('admin_list', { p_token: getAdminToken() });
export const setAdminRights = (phone, canShop, canPeople) => call('admin_set_access', {
  p_token: getAdminToken(), p_phone: phone, p_can_shop: canShop, p_can_people: canPeople,
});
export const createAdminPassword = (phone) => call('admin_new_password', { p_token: getAdminToken(), p_phone: phone });
export const removeAdmin = (phone) => call('admin_remove', { p_token: getAdminToken(), p_phone: phone });
export const saveCompanyStructure = (doc) => call('save_company_structure', { p_token: getAdminToken(), p_doc: doc });

/** { ready, checkedAt, session: { phone, isSuper, canShop, canPeople } | null, login, logout }. */
export function useAdminSession() {
  const [state, setState] = useState({ ready: false, session: null, checkedAt: 0 });

  const refresh = useCallback(async () => {
    const token = getAdminToken();
    if (!token) {
      setState({ ready: true, session: null, checkedAt: Date.now() });
      return;
    }
    try {
      const session = await call('admin_session', { p_token: token });
      if (getAdminToken() !== token) return;
      if (!session) setAdminToken('');
      setState({ ready: true, session: session || null, checkedAt: Date.now() });
    } catch {
      // Without an answer from the server no admin rights are assumed.
      if (getAdminToken() !== token) return;
      setState({ ready: true, session: null, checkedAt: Date.now() });
    }
  }, []);

  useEffect(() => {
    refresh();
    // Rights switched off elsewhere take effect when the person comes back.
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    const onStorage = (event) => { if (event.key === TOKEN_KEY || event.key === null) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh]);

  const login = useCallback(async (password) => {
    const result = await call('admin_login', { p_password: password });
    if (!result) return null;
    const { token, ...session } = result;
    setAdminToken(token);
    setState({ ready: true, session, checkedAt: Date.now() });
    return session;
  }, []);

  const logout = useCallback(async () => {
    const token = getAdminToken();
    setAdminToken('');
    setState({ ready: true, session: null, checkedAt: Date.now() });
    if (token) await call('admin_logout', { p_token: token }).catch(() => {});
  }, []);

  return { ...state, login, logout, refresh };
}
