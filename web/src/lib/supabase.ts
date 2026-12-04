import { createClient } from '@supabase/supabase-js';

// 공개 열쇠(publishable): 화면에 들어가도 되는 열쇠. 데이터는 RLS가 지켜요 —
// 로그인했고 app_users 표에 있는 사람만 읽고 써요. 비밀 열쇠(sb_secret_)는 절대 여기 넣지 않아요.
const url = import.meta.env.VITE_SUPABASE_URL ?? 'https://xijthlmvanxgxlslypca.supabase.co';
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_D8_FFl3chCJcOWTg8h4ckw_xk91-RWP';

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
