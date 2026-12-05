import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

type AuthState = { loading: boolean; session: Session | null; allowed: boolean; email: string };
const AuthCtx = createContext<AuthState>({ loading: true, session: null, allowed: false, email: '' });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [st, setSt] = useState<AuthState>({ loading: true, session: null, allowed: false, email: '' });
  useEffect(() => {
    const check = async (session: Session | null) => {
      if (!session) { setSt({ loading: false, session: null, allowed: false, email: '' }); return; }
      const email = session.user.email ?? '';
      // app_users는 '내 줄'만 읽을 수 있어요 → 한 줄이라도 오면 허용된 사람
      const { data } = await supabase.from('app_users').select('email').limit(1);
      setSt({ loading: false, session, allowed: !!data && data.length > 0, email });
    };
    supabase.auth.getSession().then(({ data }) => check(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      // 구글 캘린더 권한까지 받은 로그인이면 갱신용 열쇠를 서버(Edge Function)에 맡김 — 이 열쇠는 로그인 직후 한 번만 와요
      if (ev === 'SIGNED_IN' && s?.provider_refresh_token) supabase.functions.invoke('gcal', { body: { action: 'connect', refresh_token: s.provider_refresh_token, scope: CAL_SCOPE } }).catch(() => {});
      check(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);
  return <AuthCtx.Provider value={st}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
const CAL_SCOPE = 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/gmail.send';   // 캘린더 + 드라이브(문서 PDF) + 메일 보내기(아침 브리핑·재고 알림)
// 로그인할 때 캘린더 권한도 같이 (offline + consent = 갱신용 열쇠를 받음)
// connect=true: 캘린더 연결 버튼 — 동의 화면을 다시 띄워 갱신용 열쇠를 새로 받음. 평소 로그인은 동의 화면 없이
export const signInWithGoogle = (back = '/', connect = false) => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + back, scopes: CAL_SCOPE,
  queryParams: connect ? { access_type: 'offline', prompt: 'consent' } : { access_type: 'offline' } } });
export const signOut = () => supabase.auth.signOut();
