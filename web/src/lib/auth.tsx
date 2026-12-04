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
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { check(s); });
    return () => sub.subscription.unsubscribe();
  }, []);
  return <AuthCtx.Provider value={st}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
export const signInWithGoogle = () => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
export const signOut = () => supabase.auth.signOut();
