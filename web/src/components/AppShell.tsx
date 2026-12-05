import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Icon } from './Icon';
import { signOut, useAuth } from '../lib/auth';

// 메뉴: PC = 왼쪽 사이드바 · 폴드 펼침(680~1023px) = 아이콘만 · 폰(<680px) = 아래 탭 4개 + 더보기
export const NAV = [
  { sec: '영업', items: [['/sales', 'sales', '영업 현황'], ['/activities', 'act', '영업 활동'], ['/items', 'box', '품목별 보기'], ['/journal', 'note', '일지 · 이슈'], ['/calendar', 'cal', '일정']] },
  { sec: '문서', items: [['/docs', 'doc', '견적서 · 선납서 · 명세서']] },
  { sec: '관리', items: [['/master', 'list', '거래처 · 품목'], ['/orders', 'truck', '발주 · 입고'], ['/logistics', 'box', '물류'], ['/revenue', 'won', '매출'], ['/margin', 'won', '매입 · 마진'], ['/erp', 'up', 'ERP 가져오기']] },
] as const;
const TABS = [['/sales', 'sales', '영업'], ['/calendar', 'cal', '일정'], ['/journal', 'note', '일지'], ['/docs', 'doc', '문서']] as const;
const TITLE: Record<string, string> = Object.fromEntries(NAV.flatMap(g => g.items.map(([p, , l]) => [p, l])));

// 미리보기 주소(react-web-…)에서만 띠를 보여줌
const PREVIEW = typeof window !== 'undefined' && /^react-web-|^localhost|^127\./.test(window.location.hostname);

export function AppShell() {
  const { email } = useAuth();
  const loc = useLocation();
  const [dark, setDark] = useState(() => localStorage.getItem('jc-theme') === 'dark');
  const [more, setMore] = useState(false);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('jc-theme', dark ? 'dark' : 'light'); }, [dark]);
  useEffect(() => setMore(false), [loc.pathname]);
  const here = '/' + (loc.pathname.split('?')[0].split('/')[1] || 'sales');
  return <div className="shell">
    <nav className="side" aria-label="메뉴">
      <div className="ws"><i>JC</i><span className="tx">JC 영업관리</span></div>
      {NAV.map(g => <div key={g.sec}><div className="sec tx">{g.sec}</div>
        {g.items.map(([p, ic, l]) => <NavLink key={p} to={p} className={({ isActive }) => 'nv' + (isActive ? ' is-on' : '')} title={l}><Icon name={ic} /><span className="tx">{l}</span></NavLink>)}</div>)}
      <div className="side-foot">
        <NavLink to="/settings" className={({ isActive }) => 'nv' + (isActive ? ' is-on' : '')} title="설정"><Icon name="gear" /><span className="tx">설정</span></NavLink>
        <button className="nv" onClick={() => signOut()} title={`로그아웃 (${email})`}><Icon name="out" /><span className="tx">로그아웃</span></button>
      </div>
    </nav>
    <div className="main">
      <header className="top">
        <span className="crumb">{TITLE[here] ?? ({ '/account': '거래처 상세', '/search': '검색', '/settings': '설정' } as Record<string, string>)[here] ?? ''}</span>
        <span className="grow" />
        <NavLink to="/search" className="btn btn-icon" aria-label="검색" title="검색 (거래처 · 품목 · 활동 · 일지)"><Icon name="search" /></NavLink>
        <button className="btn btn-icon" aria-label="다크모드" title="다크모드" onClick={() => setDark(d => !d)}><Icon name="moon" /></button>
      </header>
      <main className="page">{PREVIEW && <div className="preview-band" role="status">🧪 미리보기 — 정식 앱이 아니에요 (데이터는 진짜라 저장하면 그대로 반영돼요)</div>}<Outlet /></main>
    </div>
    <nav className="tabbar" aria-label="아래 메뉴">
      {TABS.map(([p, ic, l]) => <NavLink key={p} to={p} className={({ isActive }) => 'tb' + (isActive ? ' is-on' : '')}><Icon name={ic} size={20} /><span>{l}</span></NavLink>)}
      <button className={'tb' + (more ? ' is-on' : '')} onClick={() => setMore(m => !m)}><Icon name="more" size={20} /><span>더보기</span></button>
    </nav>
    {more && <div className="sheet-bg" onClick={() => setMore(false)}><div className="sheet" onClick={e => e.stopPropagation()}>
      {[['/activities', 'act', '영업 활동'], ['/logistics', 'box', '물류'], ['/revenue', 'won', '매출'], ['/settings', 'gear', '설정']].map(([p, ic, l]) =>
        <NavLink key={p} to={p} className="nv"><Icon name={ic} /><span>{l}</span></NavLink>)}
      <button className="nv" onClick={() => signOut()}><Icon name="out" /><span>로그아웃</span></button>
    </div></div>}
  </div>;
}
