import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAccounts, useActivities, useProducts, pName, type Activity } from '../lib/data';
import { dday, md, today } from '../lib/format';
import { addFollowup } from '../lib/actions';
import { ActivityForm, refreshActs } from '../components/ActivityForm';
import { Badge, Button, DataTable, Kpi, SidePanel, Skeleton, Tabs, Tag, type Col } from '../components/ui';
import type { BadgeTone } from '../lib/stages';

type Tab = 'all' | 'issue' | 'next';
const PERIODS: [string, string][] = [['7', '7일'], ['30', '30일'], ['90', '90일'], ['all', '전체']];
const TYPE_TONE: Record<string, BadgeTone> = { 방문: 'blue', 전화: 'gray', 이메일: 'gray', 데모: 'purple', 설명회: 'purple', 학회: 'yellow', 이슈: 'red', 팔로업: 'yellow' };
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

export function Activities() {
  const accs = useAccounts(), acts = useActivities(), prods = useProducts(), nav = useNavigate();
  const [tab, setTab] = useState<Tab>('all'), [q, setQ] = useState(''), [per, setPer] = useState('30'), [type, setType] = useState('');
  const [sel, setSel] = useState<string | null>(null), [form, setForm] = useState(false), [fu, setFu] = useState<Activity | null>(null);
  const A = useMemo(() => new Map((accs.data ?? []).map(a => [a.id, a])), [accs.data]);
  const P = useMemo(() => new Map((prods.data ?? []).map(p => [p.id, p])), [prods.data]);
  if (accs.error || acts.error) return <div className="stack"><h1>📝 영업 활동</h1><p className="danger">데이터를 못 불러왔어요: {String(((accs.error || acts.error) as Error).message)}</p></div>;
  if (accs.isLoading || acts.isLoading || prods.isLoading) return <div className="stack"><h1>📝 영업 활동</h1><Skeleton /></div>;

  const t0 = today(), all = (acts.data ?? []).filter(t => t.type !== '로그');
  const week = all.filter(t => t.act_date >= addDays(t0, -6)).length, month = all.filter(t => t.act_date.slice(0, 7) === t0.slice(0, 7)).length;
  const issues = all.filter(t => t.type === '이슈' && !t.resolved_at);
  const nexts = (accs.data ?? []).filter(a => a.next_date && a.kind !== '간납').sort((x, y) => x.next_date!.localeCompare(y.next_date!));
  const late = nexts.filter(a => a.next_date! < t0).length;
  const s = q.trim().toLowerCase(), from = per === 'all' ? '' : addDays(t0, -Number(per) + 1);
  const list = all.filter(t => (!from || t.act_date >= from) && (!type || t.type === type) && (!s || [A.get(t.account_id ?? '')?.name, t.content, t.type].join(' ').toLowerCase().includes(s)));
  const types = [...new Set(all.map(t => t.type ?? '기타'))];

  const cols: Col<Activity>[] = [
    { key: 'd', label: '날짜', width: 96, render: t => <span className="muted">{md(t.act_date)}</span> },
    { key: 'a', label: '거래처', render: t => <><b className="strong">{A.get(t.account_id ?? '')?.name ?? '?'}</b>{A.get(t.account_id ?? '')?.kind && <Tag>{A.get(t.account_id ?? '')!.kind}</Tag>}</> },
    { key: 't', label: '유형', render: t => <Badge tone={t.type === '이슈' && t.resolved_at ? 'gray' : TYPE_TONE[t.type ?? ''] ?? 'gray'}>{t.type}{t.type === '이슈' && t.resolved_at ? ' · 해결' : ''}</Badge> },
    { key: 'p', label: '품목', render: t => <span className="muted">{t.product_id ? pName(P.get(t.product_id)) : '—'}</span> },
    { key: 'c', label: '내용', render: t => <span className="clip">{t.content}</span> },
    { key: 'n', label: '다음', render: t => t.next_date ? <span className={dday(t.next_date) < 0 && !t.resolved_at ? 'danger' : 'muted'}>{md(t.next_date)}</span> : <span className="faint">—</span> },
  ];
  const selAct = all.find(t => t.id === sel);
  return <div className="with-panel">
    <div className="stack">
      <div className="row"><div className="grow"><h1>📝 영업 활동</h1><p className="muted">방문·전화·데모 기록과 열린 이슈, 다음 할 일 — {md(t0)} 기준</p></div>
        <Button kind="primary" icon="plus" onClick={() => setForm(true)}>새 기록</Button></div>
      <div className="kpis">
        <Kpi label="이번 주 활동" value={week} sub="최근 7일" active={tab === 'all' && per === '7'} onClick={() => { setTab('all'); setPer('7'); }} />
        <Kpi label="이번 달 활동" value={month} sub={`${Number(t0.slice(5, 7))}월`} active={tab === 'all' && per === '30'} onClick={() => { setTab('all'); setPer('30'); }} />
        <Kpi label="열린 이슈" value={<span className={issues.length ? 'danger' : ''}>{issues.length}</span>} sub="해결 전 이슈" active={tab === 'issue'} onClick={() => setTab('issue')} />
        <Kpi label="다음 컨택 지연" value={<span className={late ? 'danger' : ''}>{late}</span>} sub={`예정 ${nexts.length - late}곳`} active={tab === 'next'} onClick={() => setTab('next')} />
      </div>
      <Tabs value={tab} items={[['all', '활동 기록'], ['issue', `열린 이슈 ${issues.length}`], ['next', '다음 할 일']]} onChange={v => { setTab(v); setSel(null); }} />
      {tab === 'all' && <>
        <div className="filters">
          <input className="input grow" placeholder="거래처 · 내용 검색" value={q} onChange={e => setQ(e.target.value)} />
          <select className="input" value={type} onChange={e => setType(e.target.value)}><option value="">유형 전체</option>{types.map(x => <option key={x}>{x}</option>)}</select>
          <div className="chips">{PERIODS.map(([k, l]) => <button key={k} className={'chip' + (per === k ? ' is-on' : '')} onClick={() => setPer(k)}>{l}</button>)}</div>
        </div>
        <DataTable rows={list.slice(0, 300)} cols={cols} rowKey={t => t.id} selected={sel} onRow={t => setSel(sel === t.id ? null : t.id)} empty="이 기간에 활동이 없어요." />
        <div className="cap">{list.length}건{list.length > 300 ? ' · 처음 300건만' : ''}</div>
      </>}
      {tab === 'issue' && (issues.length ? <div className="stack-s">{issues.map(t => { const fus = all.filter(x => x.issue_id === t.id);
        return <div key={t.id} className="card static">
          <div className="row"><b className="strong grow">{A.get(t.account_id ?? '')?.name}</b><span className="cap">{md(t.act_date)} 발생{t.product_id ? ' · ' + pName(P.get(t.product_id)) : ''}</span></div>
          <div className="pre">{t.content}</div>
          {fus.map(f => <div key={f.id} className="cap">↳ {md(f.act_date)} {f.content}</div>)}
          <div className="row"><span className={'grow cap ' + (t.next_date && dday(t.next_date) < 0 ? 'danger' : '')}>{t.next_date ? `다음 팔로업 ${md(t.next_date)}` : '다음 팔로업일 없음'}</span>
            <Button onClick={() => setFu(t)}>팔로업 · 해결</Button></div>
        </div>; })}</div> : <div className="empty">열린 이슈가 없어요 🎉</div>)}
      {tab === 'next' && <DataTable rows={nexts.slice(0, 300)} rowKey={a => a.id} onRow={a => nav(`/sales?sel=${a.id}`)} cols={[
        { key: 'd', label: '날짜', width: 120, render: a => <span className={dday(a.next_date!) < 0 ? 'danger' : dday(a.next_date!) === 0 ? 'strong' : 'muted'}>{md(a.next_date)}{dday(a.next_date!) < 0 ? ` · ${-dday(a.next_date!)}일 지연` : dday(a.next_date!) === 0 ? ' · 오늘' : ''}</span> },
        { key: 'a', label: '거래처', render: a => <><b className="strong">{a.name}</b><Tag>{a.kind}</Tag></> },
        { key: 't', label: '할 일', render: a => <span className="clip">{a.next_todo ?? ''}</span> },
        { key: 'r', label: '지역', render: a => <span className="muted">{a.region ?? ''}</span> },
      ]} empty="잡힌 다음 컨택이 없어요." />}
    </div>
    {selAct && <SidePanel title={A.get(selAct.account_id ?? '')?.name ?? '?'} sub={`${md(selAct.act_date)} · ${selAct.type}`} onClose={() => setSel(null)}>
      <div className="pre">{selAct.content}</div>
      <dl className="kv"><dt>품목</dt><dd>{selAct.product_id ? pName(P.get(selAct.product_id)) : '—'}</dd><dt>다음</dt><dd>{selAct.next_date ? `${md(selAct.next_date)} ${selAct.next_todo ?? ''}` : '—'}</dd></dl>
      <Button onClick={() => nav(`/sales?sel=${selAct.account_id}`)}>이 거래처 영업 현황</Button>
      {selAct.type === '이슈' && !selAct.resolved_at && <Button kind="primary" onClick={() => setFu(selAct)}>팔로업 · 해결</Button>}
    </SidePanel>}
    {form && <ActivityForm onClose={() => setForm(false)} />}
    {fu && <FollowupForm issue={fu} name={A.get(fu.account_id ?? '')?.name ?? ''} onClose={() => setFu(null)} />}
  </div>;
}

function FollowupForm({ issue, name, onClose }: { issue: Activity; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(''), [date, setDate] = useState(today()), [resolve, setResolve] = useState(false), [next, setNext] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const save = async () => { setBusy(true); setMsg('');
    try { await addFollowup({ issueId: issue.id, content: text, date, resolve, nextDate: next }); await refreshActs(qc); onClose(); }
    catch (e) { setMsg('저장 못 했어요: ' + String((e as Error).message ?? e)); setBusy(false); } };
  return <div className="overlay" onClick={onClose}><div className="dialog" role="dialog" aria-label="이슈 팔로업" onClick={e => e.stopPropagation()}>
    <div className="row"><h2 className="grow">이슈 팔로업 <span className="muted">· {name}</span></h2><Button kind="icon" icon="x" aria-label="닫기" onClick={onClose} /></div>
    <div className="boxed pre cap">{issue.content}</div>
    <label className="field"><span>날짜</span><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
    <label className="field"><span>팔로업 내용</span><textarea className="input" rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="무엇을 했나요?" /></label>
    <label className="row"><input type="checkbox" checked={resolve} onChange={e => setResolve(e.target.checked)} /> 이걸로 해결됨</label>
    {!resolve && <label className="field"><span>다음 팔로업일</span><input className="input" type="date" value={next} onChange={e => setNext(e.target.value)} /></label>}
    {msg && <p className="danger">{msg}</p>}
    <div className="row end"><Button kind="ghost" onClick={onClose}>취소</Button><Button kind="primary" disabled={busy} onClick={save}>{busy ? '저장 중…' : resolve ? '해결로 저장' : '저장'}</Button></div>
  </div></div>;
}
