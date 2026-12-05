import { useMemo, useState } from 'react';
import { useAccounts, useActivities, useLinks, useProducts, pName, type Account, type Activity, type Product } from '../lib/data';
import { stageRank, stageTone, useStages, type Stage } from '../lib/stages';
import { dday, md, today } from '../lib/format';
import { ActivityForm } from '../components/ActivityForm';
import { Badge, Button, DataTable, Kpi, SidePanel, Skeleton, Tabs, Tag, type Col } from '../components/ui';
import { useNavigate } from 'react-router-dom';

type Row = { a: Account; items: { p?: Product; st: string; pid: string }[]; sts: string[]; last?: Activity; iss: number };
type StageFilter = 'open' | 'won' | 'off' | 'all';

export function SalesBoard() {
  const accs = useAccounts(), prods = useProducts(), links = useLinks(), acts = useActivities(), stq = useStages(), nav = useNavigate();
  const [view, setView] = useState<'table' | 'board'>('table');
  const [stage, setStage] = useState<StageFilter>('open');
  const [q, setQ] = useState(''), [prod, setProd] = useState(''), [sel, setSel] = useState<string | null>(() => new URLSearchParams(window.location.search).get('sel')), [form, setForm] = useState<string | null>(null);
  const stages = stq.data ?? [];
  const loading = accs.isLoading || prods.isLoading || links.isLoading || acts.isLoading || stq.isLoading;
  const err = accs.error || prods.error || links.error || acts.error;

  const rows = useMemo<Row[]>(() => {
    if (loading || err) return [];
    const A = new Map(accs.data!.map(a => [a.id, a])), P = new Map(prods.data!.map(p => [p.id, p]));
    const last = new Map<string, Activity>(), iss = new Map<string, number>();
    acts.data!.forEach(t => { if (!t.account_id) return; if (!last.has(t.account_id) && t.type !== '로그') last.set(t.account_id, t); if (t.type === '이슈' && !t.resolved_at) iss.set(t.account_id, (iss.get(t.account_id) ?? 0) + 1); });
    const by = new Map<string, Row['items']>();
    links.data!.forEach(l => { const a = l.account_id && A.get(l.account_id); if (!a || a.kind === '간납') return;
      (by.get(a.id) ?? by.set(a.id, []).get(a.id)!).push({ p: P.get(l.product_id ?? ''), st: l.stage ?? '', pid: l.product_id ?? '' }); });
    return [...by.entries()].map(([id, items]) => { items.sort((x, y) => stageRank(stages, y.st) - stageRank(stages, x.st));
      return { a: A.get(id)!, items, sts: [...new Set(items.map(i => i.st))], last: last.get(id), iss: iss.get(id) ?? 0 }; });
  }, [loading, err, accs.data, prods.data, links.data, acts.data, stages]);

  const kindOf = (st: string) => stages.find(s => s.name === st)?.kind;
  const okStage = (st: string) => stage === 'all' || (stage === 'open' && kindOf(st) === 'open') || (stage === 'won' && kindOf(st) === 'won') || (stage === 'off' && (kindOf(st) === 'hold' || kindOf(st) === 'lost'));
  const list = useMemo(() => { const s = q.trim().toLowerCase();
    return rows.filter(r => r.sts.some(okStage) && (!prod || r.items.some(i => i.pid === prod || i.p?.group_id === prod))
      && (!s || [r.a.name, r.a.region, r.items.map(i => i.p?.name).join(' '), r.sts.join(' '), r.last?.content].join(' ').toLowerCase().includes(s)))
      .sort((x, y) => (y.last?.act_date ?? '').localeCompare(x.last?.act_date ?? '') || x.a.name.localeCompare(y.a.name, 'ko')); }, [rows, q, prod, stage, stages]);

  if (err) return <div className="stack"><h1>🎯 영업 현황</h1><p className="danger">데이터를 못 불러왔어요: {String((err as Error).message)}</p></div>;
  if (loading) return <div className="stack"><h1>🎯 영업 현황</h1><Skeleton /></div>;

  const cnt = (f: (st: string) => boolean) => rows.filter(r => r.sts.some(f)).length;
  const open = stages.filter(s => s.kind === 'open');
  const cols: Col<Row>[] = [
    { key: 'a', label: '거래처', render: r => <><b className="strong">{r.a.name}</b><Tag>{r.a.kind}</Tag>{r.iss > 0 && <> <Badge tone="red">이슈 {r.iss}</Badge></>}</> },
    { key: 'p', label: '품목', render: r => <span className="muted clip">{r.items.map(i => pName(i.p)).join(', ')}</span> },
    { key: 's', label: '단계', render: r => <span className="badges">{r.sts.map(s => <Badge key={s} tone={stageTone(stages, s)}>{s || '-'}</Badge>)}</span> },
    { key: 'l', label: '최근 활동', render: r => <LastAct t={r.last} /> },
    { key: 'n', label: '다음 할 일', render: r => <NextTxt a={r.a} /> },
  ];
  const selRow = rows.find(r => r.a.id === sel);
  return <div className="with-panel">
    <div className="stack">
      <div><h1>🎯 영업 현황</h1><p className="muted">거래처별 영업 단계와 다음 할 일 — {md(today())} 기준</p></div>
      <div className="kpis">
        <Kpi label="진행 중" value={cnt(s => kindOf(s) === 'open')} sub={open.map(s => `${s.short ?? s.name} ${cnt(x => x === s.name)}`).join(' · ')} active={stage === 'open'} onClick={() => setStage('open')} />
        <Kpi label="계약 성공" value={cnt(s => kindOf(s) === 'won')} sub={stages.filter(s => s.kind === 'won').map(s => s.name).join(' · ')} active={stage === 'won'} onClick={() => setStage('won')} />
        <Kpi label="보류 · 드랍" value={`${cnt(s => kindOf(s) === 'hold')} · ${cnt(s => kindOf(s) === 'lost')}`} sub="다시 볼 만한 곳" active={stage === 'off'} onClick={() => setStage('off')} />
        <Kpi label="전체" value={rows.length} sub="품목이 연결된 거래처" active={stage === 'all'} onClick={() => setStage('all')} />
      </div>
      <Tabs value={view} items={[['table', '표'], ['board', '보드']]} onChange={setView} />
      <div className="filters">
        <input className="input grow" placeholder="병원 · 대리점 · 품목 · 활동 검색" value={q} onChange={e => setQ(e.target.value)} />
        <select className="input" value={prod} onChange={e => setProd(e.target.value)}><option value="">품목 전체</option>
          {(prods.data ?? []).filter(p => p.active).map(p => <option key={p.id} value={p.id}>{pName(p)}</option>)}</select>
      </div>
      {view === 'table'
        ? <><DataTable rows={list.slice(0, 300)} cols={cols} rowKey={r => r.a.id} selected={sel} onRow={r => setSel(sel === r.a.id ? null : r.a.id)} />
            <div className="cap">{list.length}곳{list.length > 300 ? ' · 처음 300곳만' : ''}</div></>
        : <Board list={list} stages={stages} stage={stage} onPick={setSel} />}
    </div>
    {selRow && <SidePanel title={selRow.a.name} sub={[selRow.a.kind, selRow.a.region].filter(Boolean).join(' · ')} onClose={() => setSel(null)}>
      <div className="stack-s">{selRow.items.map(i => <div key={i.pid} className="row"><span className="muted grow">{pName(i.p)}</span><Badge tone={stageTone(stages, i.st)}>{i.st || '-'}</Badge></div>)}</div>
      <dl className="kv"><dt>다음 컨택</dt><dd><NextTxt a={selRow.a} /></dd></dl>
      <div className="stack-s"><span className="cap">최근 활동</span>
        {(acts.data ?? []).filter(t => t.account_id === selRow.a.id).slice(0, 10).map(t => <div key={t.id} className="tl"><span className="d">{md(t.act_date)}<br />{t.type}</span><span className="c">{t.content}</span></div>)}</div>
      <div className="row wrap"><Button onClick={() => nav(`/account?id=${selRow.a.id}`)}>거래처 상세 →</Button><Button kind="primary" icon="plus" onClick={() => setForm(selRow.a.id)}>활동 기록</Button></div>
    </SidePanel>}
    {form && <ActivityForm aid={form} onClose={() => setForm(null)} />}
  </div>;
}

function LastAct({ t }: { t?: Activity }) {
  if (!t) return <span className="faint">—</span>;
  return <span className={'clip ' + (t.type === '이슈' && !t.resolved_at ? 'danger' : 'muted')}>{md(t.act_date)} · {(t.content ?? '').replace(/^\[[^\]]*\]\s*/, '').slice(0, 60)}</span>;
}
function NextTxt({ a }: { a: Account }) {
  if (!a.next_date) return <span className="faint">—</span>;
  const d = dday(a.next_date);
  return <span className={'clip ' + (d < 0 ? 'danger' : d === 0 ? '' : 'muted')}>{md(a.next_date)}{d < 0 ? ` · ${-d}일 지연` : d === 0 ? ' · 오늘' : ''}{a.next_todo ? ' · ' + a.next_todo.slice(0, 30) : ''}</span>;
}
function Board({ list, stages, stage, onPick }: { list: Row[]; stages: Stage[]; stage: StageFilter; onPick: (id: string) => void }) {
  const cols = stages.filter(s => stage === 'off' ? s.kind === 'hold' || s.kind === 'lost' : s.kind === 'open' || s.kind === 'won');
  return <div className="board">{cols.map(s => { const rs = list.filter(r => r.sts.includes(s.name));
    return <section key={s.name} className="bcol"><div className="row"><Badge tone={stageTone(stages, s.name)}>{s.name}</Badge><span className="cap">{rs.length}</span></div>
      {rs.slice(0, 40).map(r => <button key={r.a.id} className="card" onClick={() => onPick(r.a.id)}>
        <span><b className="strong">{r.a.name}</b><Tag>{r.a.kind}</Tag></span>
        <span className="cap">{r.items.filter(i => i.st === s.name).map(i => pName(i.p)).join(', ')}{r.a.region ? ' · ' + r.a.region : ''}</span>
        <LastAct t={r.last} /></button>)}
      {rs.length > 40 && <span className="cap">외 {rs.length - 40}곳 · 검색으로 좁혀 주세요</span>}</section>; })}</div>;
}
