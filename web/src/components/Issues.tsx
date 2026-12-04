import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { pName, type Account, type Activity, type Product } from '../lib/data';
import { dday, md, today } from '../lib/format';
import { addFollowup } from '../lib/actions';
import { refreshActs } from './ActivityForm';
import { Button } from './ui';

// 열린 이슈 목록 + 팔로업 창 (영업 활동 · 일지 화면이 같이 씀)
export function IssueList({ issues, all, A, P, onFollow }: { issues: Activity[]; all: Activity[]; A: Map<string, Account>; P: Map<string, Product>; onFollow: (t: Activity) => void }) {
  if (!issues.length) return <div className="empty">열린 이슈가 없어요 🎉</div>;
  return <div className="stack-s">{issues.map(t => { const fus = all.filter(x => x.issue_id === t.id);
    return <div key={t.id} className="card static">
      <div className="row"><b className="strong grow">{A.get(t.account_id ?? '')?.name}</b><span className="cap">{md(t.act_date)} 발생{t.product_id ? ' · ' + pName(P.get(t.product_id)) : ''}</span></div>
      <div className="pre">{t.content}</div>
      {fus.map(f => <div key={f.id} className="cap">↳ {md(f.act_date)} {f.content}</div>)}
      <div className="row"><span className={'grow cap ' + (t.next_date && dday(t.next_date) < 0 ? 'danger' : '')}>{t.next_date ? `다음 팔로업 ${md(t.next_date)}` : '다음 팔로업일 없음'}</span>
        <Button onClick={() => onFollow(t)}>팔로업 · 해결</Button></div>
    </div>; })}</div>;
}

export function FollowupForm({ issue, name, onClose }: { issue: Activity; name: string; onClose: () => void }) {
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
