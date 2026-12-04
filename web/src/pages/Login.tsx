import { signInWithGoogle, signOut } from '../lib/auth';

export function Login({ denied, email }: { denied?: boolean; email?: string }) {
  return <div className="login">
    <div className="login-card">
      <div className="ws big"><i>JC</i><span>JC 영업관리</span></div>
      {denied ? <>
        <p className="muted"><b>{email}</b> 계정은 아직 허용되지 않았어요.<br />Supabase의 app_users 표에 이메일을 넣으면 들어올 수 있어요.</p>
        <button className="btn btn-secondary" onClick={() => signOut()}>다른 계정으로</button>
      </> : <>
        <p className="muted">회사 구글 계정으로 로그인해 주세요.</p>
        <button className="btn btn-primary wide" onClick={() => signInWithGoogle()}>구글 계정으로 로그인</button>
      </>}
    </div>
  </div>;
}
