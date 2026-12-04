import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAccounts, useLinks, useProducts, pName } from '../lib/data';
import { useStages } from '../lib/stages';
import { today } from '../lib/format';
import { addActivity, addIssue } from '../lib/actions';
import { Button } from './ui';

const TYPES = ['방문', '전화', '이메일', '데모', '설명회', '기타'];
export const refreshActs = (qc: ReturnType<typeof useQueryClient>) => Promise.all(['activities', 'links', 'accounts'].map(k => qc.invalidateQueries({ queryKey: [k] })));

// 활동 기록: 간단 모드 기본 + '더 보기'로 품목·이슈·단계·다음 할 일 (디자인 결정). 거래처를 안 넘기면 고르는 칸이 생김
export function ActivityForm({ aid, onClose }: { aid?: string; onClose: () => void }) {
  const qc = useQueryClient(), accs = useAccounts(), links = useLinks(), prods = useProducts(), stq = useStages();
  const [acc, setAcc] = useState(aid ?? ''), [type, setType] = useState('전화'), [date, setDate] = useState(today()), [text, setText] = useState(''), [more, setMore] = useState(false);
  const [pid, setPid] = useState(''), [issue, setIssue] = useState(false), [st, setSt] = useState(''), [next, setNext] = useState(''), [todo, setTodo] = useState('');
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const items = useMemo(() => (links.data ?? []).filter(l => l.account_id === acc).map(l => (prods.data ?? []).find(p => p.id === l.product_id)).filter(Boolean), [acc, links.data, prods.data]);
  const name = accs.data?.find(a => a.id === acc)?.name;
  const save = async () => {
    if (!acc) { setMsg('거래처를 골라주세요'); return; }
    setBusy(true); setMsg('');
    try {
      if (issue) await addIssue({ accountId: acc, productId: pid, content: text, date, nextDate: next, nextTodo: todo });
      else await addActivity({ accountId: acc, productId: pid, type, content: text, date, stage: st, nextDate: next, nextTodo: todo });
      await refreshActs(qc); onClose();
    } catch (e) { setMsg('저장 못 했어요: ' + String((e as Error).message ?? e)); setBusy(false); }
  };
  return <div className="overlay" onClick={onClose}><div className="dialog" role="dialog" aria-label="활동 기록" onClick={e => e.stopPropagation()}>
    <div className="row"><h2 className="grow">활동 기록{name && aid ? <span className="muted"> · {name}</span> : null}</h2><Button kind="icon" icon="x" aria-label="닫기" onClick={onClose} /></div>
    <div className={aid ? '' : 'grid2'}>
      {!aid && <label className="field"><span>거래처</span><select className="input" value={acc} onChange={e => { setAcc(e.target.value); setPid(''); }}><option value="">고르세요</option>
        {(accs.data ?? []).filter(a => a.kind !== '간납').slice().sort((x, y) => x.name.localeCompare(y.name, 'ko')).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      <label className="field"><span>날짜</span><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
    </div>
    <div className="chips">{TYPES.map(t => <button key={t} className={'chip' + (type === t && !issue ? ' is-on' : '')} onClick={() => { setType(t); setIssue(false); }}>{t}</button>)}</div>
    <label className="field"><span>내용</span><textarea className="input" rows={4} value={text} onChange={e => setText(e.target.value)} placeholder="무슨 일이 있었나요?" /></label>
    <button className="btn btn-ghost start" onClick={() => setMore(m => !m)}>{more ? '▴ 간단히' : '▾ 더 보기 · 품목 · 이슈 · 단계 · 다음 할 일'}</button>
    {more && <div className="boxed stack-s">
      <label className="field"><span>품목</span><select className="input" value={pid} onChange={e => setPid(e.target.value)}><option value="">(선택 안 함)</option>
        {(items.length ? items : (prods.data ?? []).filter(p => p.active && p.type !== '대분류')).map(p => <option key={p!.id} value={p!.id}>{pName(p!)}</option>)}</select></label>
      <label className="row"><input type="checkbox" checked={issue} onChange={e => setIssue(e.target.checked)} /> 이슈로 남기기 <span className="cap">해결될 때까지 '열린 이슈'로 떠요</span></label>
      <div className="grid2"><label className="field"><span>단계 바꾸기</span><select className="input" value={st} disabled={issue} onChange={e => setSt(e.target.value)}><option value="">그대로</option>{(stq.data ?? []).map(s => <option key={s.name}>{s.name}</option>)}</select></label>
        <label className="field"><span>{issue ? '다음 팔로업일' : '다음 컨택일'}</span><input className="input" type="date" value={next} onChange={e => setNext(e.target.value)} /></label></div>
      <label className="field"><span>다음 할 일</span><input className="input" value={todo} onChange={e => setTodo(e.target.value)} placeholder={issue ? '이슈 팔로업' : '예: 데모 결과 회신'} /></label>
    </div>}
    {msg && <p className="danger">{msg}</p>}
    <div className="row end"><Button kind="ghost" onClick={onClose}>취소</Button><Button kind="primary" disabled={busy} onClick={save}>{busy ? '저장 중…' : '저장'}</Button></div>
  </div></div>;
}
