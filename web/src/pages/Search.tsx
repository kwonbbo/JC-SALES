// 🔎 전체 검색 (거래처 · 품목 · 활동 · 일지) + 📦 품목별 보기 (이 품목은 어느 병원이 어느 단계인지)
import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useActivities, useProducts, pName } from '../lib/data';
import { useAccFull, useProdFull, useLinkIds } from '../lib/master';
import { useJournal } from '../lib/journal';
import { useStages, stageTone } from '../lib/stages';
import { md } from '../lib/format';
import { Badge, Skeleton } from '../components/ui';

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/\s+/g, '');
function Hit({ text, q }: { text: string; q: string }) {   // 찾은 글자 굵게 (띄어쓰기 무시 검색이라 원문에서 그대로 찾을 수 있을 때만)
  const i = text.toLowerCase().indexOf(q.toLowerCase().trim()); if (!q.trim() || i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.trim().length)}</mark>{text.slice(i + q.trim().length)}</>;
}
const around = (s: string, q: string, n = 60) => { const i = s.toLowerCase().indexOf(q.toLowerCase().trim()); if (i < 0) return s.slice(0, n * 2); const a = Math.max(0, i - n); return (a ? '…' : '') + s.slice(a, i + n) + (i + n < s.length ? '…' : ''); };

export function Search() {
  const loc = useLocation() as { pathname: string; search?: string }, nav = useNavigate();
  const [q, setQ] = useState(() => new URLSearchParams(loc.search || loc.pathname.split('?')[1] || '').get('q') ?? '');
  const accs = useAccFull(), prods = useProdFull(), acts = useActivities(), jr = useJournal();
  const k = norm(q);
  const r = useMemo(() => {
    if (k.length < 1) return null;
    const A = new Map((accs.data ?? []).map(a => [a.id, a]));
    const has = (...v: unknown[]) => v.some(x => norm(x).includes(k));
    return {
      acc: (accs.data ?? []).filter(a => has(a.name, a.erp_name, a.region, a.contact, a.phone, a.email, a.memo)).sort((x, z) => Number(!norm(x.name).startsWith(k)) - Number(!norm(z.name).startsWith(k)) || x.name.localeCompare(z.name, 'ko')).slice(0, 30),
      prod: (prods.data ?? []).filter(p => has(p.name, p.spec, p.short, p.erp_name, p.gtin)).slice(0, 15),
      act: (acts.data ?? []).filter(t => has(t.content, t.next_todo)).slice(0, 30).map(t => ({ t, a: A.get(t.account_id ?? '') })),
      jr: (jr.data ?? []).filter(j => has(j.title, j.content, j.tags)).slice(0, 20),
    };
  }, [k, accs.data, prods.data, acts.data, jr.data]);
  const loading = accs.isLoading || prods.isLoading || acts.isLoading;
  const total = r ? r.acc.length + r.prod.length + r.act.length + r.jr.length : 0;
  return <div className="stack sr-page">
    <input className="input sr-q" autoFocus placeholder="🔎 거래처 · 담당자 · 전화 · 품목 · 규격 · 활동 내용 · 일지" value={q} onChange={e => setQ(e.target.value)} />
    {loading ? <Skeleton lines={6} /> : !r ? <p className="cap">한 글자 이상 넣어 주세요. 띄어쓰기는 무시해요 (예: '삼성서울' = '삼성 서울').</p> : !total ? <p className="cap">'{q}'(으)로 찾은 게 없어요.</p> : <>
      {r.acc.length > 0 && <section className="card static stack-s"><h3>🏥 거래처 {r.acc.length}</h3>{r.acc.map(a => <button key={a.id} className="sr-row" onClick={() => nav(a.kind === '간납' && a.parent_id ? `/account?id=${a.parent_id}` : `/account?id=${a.id}`)}>
        <b><Hit text={a.name} q={q} /></b><Badge tone={a.kind === '대리점' ? 'purple' : 'gray'}>{a.kind}</Badge><span className="cap grow">{[a.region, a.contact, a.phone].filter(Boolean).join(' · ')}{a.erp_name && norm(a.erp_name).includes(k) && !norm(a.name).includes(k) ? ` · ERP ${a.erp_name}` : ''}</span></button>)}</section>}
      {r.prod.length > 0 && <section className="card static stack-s"><h3>📦 품목 {r.prod.length}</h3>{r.prod.map(p => <button key={p.id} className="sr-row" onClick={() => nav(`/items?p=${p.id}`)}>
        <b><Hit text={p.name} q={q} /></b>{p.spec && <span className="muted">[{p.spec}]</span>}<span className="cap grow">{[p.type, p.short].filter(Boolean).join(' · ')}</span><span className="cap">품목별 보기 →</span></button>)}</section>}
      {r.act.length > 0 && <section className="card static stack-s"><h3>📝 활동 {r.act.length}</h3>{r.act.map(({ t, a }) => <button key={t.id} className="sr-row col" onClick={() => a && nav(`/account?id=${a.id}`)}>
        <span className="row"><b>{a?.name ?? '?'}</b><span className="cap">{md(t.act_date)} · {t.type}</span></span><span className="cap"><Hit text={around(String(t.content ?? ''), q)} q={q} /></span></button>)}</section>}
      {r.jr.length > 0 && <section className="card static stack-s"><h3>📓 일지 {r.jr.length}</h3>{r.jr.map(j => <button key={j.id} className="sr-row col" onClick={() => nav('/journal')}>
        <span className="row"><b><Hit text={j.title || '(제목 없음)'} q={q} /></b><span className="cap">{md(j.j_date)}</span></span><span className="cap"><Hit text={around(String(j.content ?? ''), q)} q={q} /></span></button>)}</section>}
    </>}
  </div>;
}

export function Items() {
  const loc = useLocation() as { pathname: string; search?: string }, nav = useNavigate();
  const prods = useProducts(), pf = useProdFull(), links = useLinkIds(), accs = useAccFull(), stq = useStages();
  const [pid, setPid] = useState(() => new URLSearchParams(loc.search || loc.pathname.split('?')[1] || '').get('p') ?? '');
  if (prods.isLoading || pf.isLoading || links.isLoading || accs.isLoading) return <Skeleton lines={8} />;
  const all = pf.data!, list = all.filter(p => p.active);
  const cur = all.find(p => p.id === pid) ?? list.find(p => p.type === '대분류') ?? list[0];
  const ids = new Set(cur ? (cur.type === '대분류' ? [cur.id, ...all.filter(p => p.grp === cur.name).map(p => p.id)] : [cur.id]) : []);
  const A = new Map((accs.data ?? []).map(a => [a.id, a])), P = new Map((prods.data ?? []).map(p => [p.id, p])), stages = stq.data ?? [];
  const ls = (links.data ?? []).filter(l => ids.has(l.product_id) && A.get(l.account_id));
  const byStage = stages.map(s => ({ s, rows: ls.filter(l => l.stage === s.name).sort((x, z) => A.get(x.account_id)!.name.localeCompare(A.get(z.account_id)!.name, 'ko')) })).filter(g => g.rows.length);
  return <div className="stack sr-page">
    <div className="row wrap"><h1 className="grow">품목별 보기</h1>
      <select className="input" value={cur?.id ?? ''} onChange={e => { setPid(e.target.value); nav(`/items?p=${e.target.value}`); }}>
        {list.map(p => <option key={p.id} value={p.id}>{p.type === '대분류' ? `📁 ${p.name} (묶음 전체)` : `　${p.spec ? `${p.name} [${p.spec}]` : p.name}`}</option>)}</select></div>
    <div className="chips">{byStage.map(g => <Badge key={g.s.name} tone={stageTone(stages, g.s.name)}>{g.s.name} {new Set(g.rows.map(r => r.account_id)).size}</Badge>)}<span className="cap">· 거래처 {new Set(ls.map(l => l.account_id)).size}곳</span></div>
    {!byStage.length ? <p className="cap">이 품목을 연결한 거래처가 없어요.</p> : byStage.map(g => <section key={g.s.name} className="card static stack-s">
      <h3><Badge tone={stageTone(stages, g.s.name)}>{g.s.name}</Badge> <span className="cap">{new Set(g.rows.map(r => r.account_id)).size}곳</span></h3>
      <div className="it-grid">{[...new Map(g.rows.map(l => [l.account_id, l])).values()].map(l => { const a = A.get(l.account_id)!, sub = g.rows.filter(r => r.account_id === l.account_id && r.product_id !== cur?.id).map(r => pName(P.get(r.product_id)));
        return <button key={l.account_id} className="sr-row col" onClick={() => nav(`/account?id=${a.id}`)}><b>{a.name}</b><span className="cap">{[a.region, a.kind !== '직납' && a.kind, cur?.type === '대분류' && sub.join(', ')].filter(Boolean).join(' · ')}</span></button>; })}</div>
    </section>)}
  </div>;
}
