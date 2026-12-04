import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccounts, useProducts, pName, type Account } from '../lib/data';
import { gcal, toApiId, toAppId, useCalendars, useCalSettings, useCalTags, useGcalStatus, type Cal, type GEvent } from '../lib/gcal';
import { fmtOf, tagDesc, tagTitle, unTitle, type CalTag } from '../lib/caltags';
import { signInWithGoogle } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { md, today } from '../lib/format';
import { Button, SidePanel, Skeleton, Tabs } from '../components/ui';

type Mode = 'month' | 'week' | 'list';
type Item = GEvent & { kind: 'g' | 'local'; stale?: boolean; part?: number; parts?: number };
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dow = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const addMonths = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
function range(mode: Mode, a: string) {
  if (mode === 'week') { const f = addDays(a, -dow(a)); return { from: f, to: addDays(f, 6) }; }
  if (mode === 'list') return { from: a, to: addDays(a, 27) };
  const first = a.slice(0, 8) + '01', f = addDays(first, -dow(first)); return { from: f, to: addDays(f, 41) };
}
const contactTitle = (tags: CalTag[], a: Account) => { const raw = a.name + (a.next_todo ? ' · ' + a.next_todo : ''); return fmtOf(tags, '컨택') ? tagTitle(tags, '컨택', raw, a.name, { 할일: a.next_todo ?? '' }) : '[JC] ' + raw; };

export function Calendar() {
  const st = useGcalStatus(), connected = !!st.data?.connected;
  const cals = useCalendars(connected), cs = useCalSettings(), tagsQ = useCalTags(), accs = useAccounts(), prods = useProducts(), qc = useQueryClient(), nav = useNavigate();
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('jc-cal-mode') as Mode) || 'month');
  const [anchor, setAnchor] = useState(today()), [sel, setSel] = useState(today()), [evKey, setEvKey] = useState(''), [tag, setTag] = useState(''), [form, setForm] = useState<null | { date: string; ev?: Item }>(null);
  const [showIds, setShowIds] = useState<string[] | null>(() => { try { return JSON.parse(localStorage.getItem('jc-cal-show') || 'null'); } catch { return null; } });
  const { from, to } = range(mode, anchor), tags = tagsQ.data ?? [];
  const visible: Cal[] = useMemo(() => { const want = showIds ?? cs.data?.show ?? ['primary']; return (cals.data ?? []).filter(c => want.includes(c.id)); }, [cals.data, cs.data, showIds]);
  const evQ = useQuery({ queryKey: ['gcal', 'events', from, to, visible.map(c => c.id).join(',')], enabled: connected && visible.length > 0, staleTime: 60_000,
    queryFn: () => gcal<{ items: GEvent[]; errs: string[] }>({ action: 'list', from, to, cals: visible }) });
  const A = useMemo(() => new Map((accs.data ?? []).map(a => [a.id, a])), [accs.data]);

  const items: Item[] = useMemo(() => {
    const ev: Item[] = (evQ.data?.items ?? []).map(e => { const contact = e.tag === '컨택' && e.accountIds.length <= 1 && !!e.accountId;
      const a = contact ? A.get(e.accountId) : undefined; return { ...e, kind: 'g' as const, stale: contact && (!a || a.next_date !== e.date) }; });
    const has = new Set(ev.filter(e => e.tag === '컨택').map(e => e.accountId + '|' + e.date));
    (accs.data ?? []).filter(a => a.next_date && a.next_date >= from && a.next_date <= to && !has.has(a.id + '|' + a.next_date)).forEach(a => ev.push({
      id: 'local-' + a.id, kind: 'local', calKey: '', cal: '', color: '', ro: false, title: contactTitle(tags, a), allDay: true, date: a.next_date!, endDate: a.next_date!, time: '', endTime: '',
      location: '', accountId: a.id, accountIds: [a.id], productIds: [], memo: a.next_todo ?? '', tag: '컨택', orderId: '', recur: false, link: '' }));
    return ev;
  }, [evQ.data, accs.data, A, from, to, tags]);
  const tagColor = (t: string) => tags.find(x => x[0] === t)?.[1] ?? '';
  const shown = items.filter(e => !tag || (tag === '_none' ? !e.tag : e.tag === tag));
  const byDay = useMemo(() => { const m = new Map<string, Item[]>();
    shown.forEach(e => { const n = Math.min(62, Math.round((Date.parse(e.endDate) - Date.parse(e.date)) / 864e5) + 1);
      for (let k = 0; k < n; k++) { const d = addDays(e.date, k); if (d < from || d > to) continue; (m.get(d) ?? m.set(d, []).get(d)!).push(n > 1 ? { ...e, part: k + 1, parts: n } : e); } });
    m.forEach(l => l.sort((x, y) => x.allDay === y.allDay ? x.time.localeCompare(y.time) : x.allDay ? -1 : 1)); return m; }, [shown, from, to]);
  const pending = [...new Set(items.filter(e => e.kind === 'local' || e.stale).map(e => e.accountId))];

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['gcal', 'events'] }), qc.invalidateQueries({ queryKey: ['accounts'] })]);
  // 다음 컨택일 → 구글 캘린더 [JC] 종일 일정 (예전 앱 syncContactEvent_와 같음)
  const syncContacts = async (ids: string[]) => {
    const cal = tags.find(t => t[0] === '컨택')?.[2] || cs.data?.contact || 'primary';
    for (const id of ids) { const a = A.get(id); if (!a?.next_date) continue;
      const event = { title: contactTitle(tags, a), description: tagDesc(tags, '컨택', { 거래처: a.name, 할일: a.next_todo ?? '' }), date: a.next_date, accountIds: [a.id], tag: '컨택' };
      const { data: row } = await supabase.from('accounts').select('cal_event_id').eq('id', a.id).maybeSingle();
      let gid = toApiId(row?.cal_event_id);
      try { gid = gid ? (await gcal<{ id: string }>({ action: 'update', id: gid, calId: cal, event })).id : (await gcal<{ id: string }>({ action: 'create', calId: cal, event })).id; }
      catch { gid = (await gcal<{ id: string }>({ action: 'create', calId: cal, event })).id; }   // 옛 일정이 지워졌으면 새로
      await supabase.from('accounts').update({ cal_event_id: toAppId(gid), cal_synced: a.next_date + '|' + (a.next_todo ?? '') }).eq('id', a.id); }
    await refresh();
  };

  if (st.isLoading || cs.isLoading) return <div className="stack"><h1>📅 일정</h1><Skeleton /></div>;
  if (!connected) return <div className="stack"><h1>📅 일정</h1>
    <div className="boxed stack-s"><b>구글 캘린더를 연결해 주세요</b><span className="muted">한 번만 하면 돼요. 구글 로그인 화면에서 '캘린더 보기·편집' 권한을 허용하면 이 앱이 일정을 바로 읽고 써요 (Apps Script 없이).</span>
      {st.error && <span className="danger">{String((st.error as Error).message)}</span>}
      <Button kind="primary" onClick={() => signInWithGoogle('/calendar', true)}>구글 캘린더 연결</Button></div></div>;

  const t0 = today(), ym = anchor.slice(0, 7);
  const ttl = mode === 'month' ? `${anchor.slice(0, 4)}년 ${Number(anchor.slice(5, 7))}월` : `${md(from)} – ${md(to)}`;
  const tagCount = (k: string) => items.filter(e => k === '_none' ? !e.tag : e.tag === k).length;
  const move = (n: number) => { setAnchor(mode === 'month' ? addMonths(anchor.slice(0, 7), n) + '-01' : addDays(anchor, (mode === 'week' ? 7 : 28) * n)); setEvKey(''); };
  const pill = (e: Item) => { const late = e.kind === 'local' && e.date < t0, c = e.color && !e.tag ? e.color : tagColor(e.tag) || e.color || '#9B9A97';
    return <button key={e.id + (e.part ?? '')} className={'ep' + (late ? ' late' : e.kind === 'local' ? ' dash' : '')} style={late || e.kind === 'local' ? undefined : { background: c + '22', boxShadow: `inset 2px 0 0 ${c}` }}
      onClick={ev => { ev.stopPropagation(); setEvKey(e.id); setSel(e.date); }} title={e.title}>{e.allDay ? '' : <span className="muted">{e.time} </span>}{e.title.replace(/^\[JC\]\s*/, '')}</button>; };
  const card = (e: Item) => <button key={e.id + (e.part ?? '')} className="card ev" style={{ borderLeftColor: e.kind === 'local' && e.date < t0 ? 'var(--danger-text)' : tagColor(e.tag) || e.color || 'var(--border-subtle)' }} onClick={() => { setEvKey(e.id); setSel(e.date); }}>
    <span className="cap">{e.allDay ? (e.parts ? `종일 · ${e.part}/${e.parts}일` : '종일') : `${e.time}${e.endTime ? '–' + e.endTime : ''}`}{e.tag ? ' · ' + e.tag : ''}</span>
    <span className="strong">{e.title.replace(/^\[JC\]\s*/, '')}</span>{e.kind === 'local' ? <span className="cap">캘린더 미등록</span> : e.stale ? <span className="cap danger">앱 컨택일과 날짜 다름</span> : null}</button>;
  const selEv = items.find(e => e.id === evKey);

  return <div className="with-panel">
    <div className="stack">
      <div className="row"><div className="grow"><h1>📅 일정</h1><p className="muted">구글 캘린더 · 다음 컨택일을 한 곳에서</p></div><Button kind="primary" icon="plus" onClick={() => setForm({ date: sel })}>새 일정</Button></div>
      <div className="row wrap">
        <Button kind="icon" aria-label="이전" onClick={() => move(-1)}>‹</Button><b className="cal-ttl">{ttl}</b><Button kind="icon" aria-label="다음" onClick={() => move(1)}>›</Button>
        <Button onClick={() => { setAnchor(t0); setSel(t0); }}>오늘</Button><span className="grow" />
        <Tabs value={mode} items={[['month', '월'], ['week', '주'], ['list', '목록']]} onChange={m => { setMode(m); localStorage.setItem('jc-cal-mode', m); if (m === 'list') setAnchor(t0); }} />
      </div>
      <div className="chips">{[['', '전체', items.length] as const, ...tags.map(t => [t[0], t[0], tagCount(t[0])] as const), ['_none', '태그 없음', tagCount('_none')] as const].filter(x => !x[0] || x[2] || x[0] === tag).map(([k, l, n]) =>
        <button key={k} className={'chip' + (tag === k ? ' is-on' : '')} onClick={() => setTag(k)}>{k && k !== '_none' && <i className="dot" style={{ background: tagColor(k) }} />}{l} <span className="faint">{n}</span></button>)}</div>
      <div className="chips">{(cals.data ?? []).map(c => { const on = visible.some(v => v.id === c.id);
        return <button key={c.id} className={'chip' + (on ? ' is-on' : '')} onClick={() => { const next = on ? visible.filter(v => v.id !== c.id).map(v => v.id) : [...visible.map(v => v.id), c.id]; setShowIds(next); localStorage.setItem('jc-cal-show', JSON.stringify(next)); }}>
          <i className="dot" style={{ background: c.color }} />{c.name}</button>; })}</div>
      {pending.length > 0 && <div className="warnbar">📅 캘린더에 아직 반영 안 된 컨택 <b>{pending.length}건</b><span className="grow" /><Button onClick={() => syncContacts(pending)}>모두 등록</Button></div>}
      {(evQ.error || evQ.data?.errs?.length) ? <p className="danger">{evQ.error ? String((evQ.error as Error).message) : evQ.data!.errs.join(' / ')}</p> : null}
      {evQ.isLoading ? <Skeleton /> : mode === 'month' ? <div className="mg">{WD.map((w, i) => <div key={w} className="wh" style={i === 0 ? { color: 'var(--danger-text)' } : undefined}>{w}</div>)}
        {Array.from({ length: 42 }, (_, i) => { const d = addDays(from, i), l = byDay.get(d) ?? [];
          return <div key={d} className={'dc' + (d.startsWith(ym) ? '' : ' out') + (d === t0 ? ' td' : '') + (sel === d && !evKey ? ' is-on' : '')} onClick={() => { setSel(d); setEvKey(''); }}>
            <span className="dn"><b>{Number(d.slice(8))}</b></span>{l.slice(0, 3).map(pill)}{l.length > 3 && <span className="cap">+{l.length - 3}개 더</span>}</div>; })}</div>
        : mode === 'week' ? <div className="wk">{Array.from({ length: 7 }, (_, i) => { const d = addDays(from, i), l = byDay.get(d) ?? [];
          return <div key={d} className="wc"><div className="wh2"><b style={d === t0 ? { color: 'var(--danger-text)' } : undefined}>{Number(d.slice(8))}</b>{WD[i]}<span className="grow" /><Button kind="icon" icon="plus" aria-label="이 날 일정 추가" onClick={() => setForm({ date: d })} /></div>
            {l.length ? l.map(card) : <span className="faint">—</span>}</div>; })}</div>
        : <div className="ag">{[...byDay.keys()].sort().map(d => <div key={d} className={'ad' + (d === t0 ? ' td' : '')}><div className="dd"><b>{Number(d.slice(8))}</b>{Number(d.slice(5, 7))}월 · {WD[dow(d)]}</div><div className="stack-s grow">{byDay.get(d)!.map(card)}</div></div>)}
          {!byDay.size && <div className="empty">4주 안에 일정이 없어요.</div>}</div>}
    </div>
    {selEv ? <SidePanel title={selEv.title.replace(/^\[JC\]\s*/, '')} sub={[selEv.tag || '태그 없음', selEv.cal].filter(Boolean).join(' · ')} onClose={() => setEvKey('')}>
      <dl className="kv"><dt>날짜</dt><dd>{selEv.endDate !== selEv.date ? `${md(selEv.date)} – ${md(selEv.endDate)}` : md(selEv.date)} · {selEv.allDay ? '종일' : `${selEv.time}${selEv.endTime ? ' – ' + selEv.endTime : ''}`}{selEv.recur ? ' · 🔁 반복' : ''}</dd>
        {selEv.location && <><dt>장소</dt><dd>{selEv.location}</dd></>}
        {selEv.accountIds.some(i => A.has(i)) && <><dt>거래처</dt><dd className="row wrap">{selEv.accountIds.filter(i => A.has(i)).map(i => <a key={i} href="#" onClick={e => { e.preventDefault(); nav(`/sales?sel=${i}`); }}>{A.get(i)!.name}</a>)}</dd></>}
        {selEv.productIds.length > 0 && <><dt>품목</dt><dd>{selEv.productIds.map(i => pName((prods.data ?? []).find(p => p.id === i))).join(', ')}</dd></>}</dl>
      {selEv.memo && <div className="pre">{selEv.memo}</div>}
      {selEv.kind === 'local' ? <div className="warnbar">아직 구글 캘린더에 없는 다음 컨택일이에요</div> : selEv.stale ? <div className="warnbar">앱의 다음 컨택일과 날짜가 달라요</div> : null}
      {selEv.ro && <span className="cap">🔒 읽기 전용 캘린더예요</span>}{selEv.recur && <span className="cap">반복 일정은 구글 캘린더에서 바꿔주세요</span>}
      <div className="row wrap">{(selEv.kind === 'local' || selEv.stale) && <Button kind="primary" onClick={() => syncContacts([selEv.accountId])}>{selEv.kind === 'local' ? '캘린더 등록' : '날짜 맞추기'}</Button>}
        {selEv.kind === 'g' && !selEv.ro && !selEv.recur && <><Button kind="primary" onClick={() => setForm({ date: selEv.date, ev: selEv })}>수정</Button>
          <Button onClick={async () => { if (!confirm(`'${selEv.title}' 일정을 구글 캘린더에서 지울까요?`)) return; await gcal({ action: 'delete', id: selEv.id, calId: selEv.calKey }); setEvKey(''); await refresh(); }}>삭제</Button></>}
        {selEv.link && <Button onClick={() => window.open(selEv.link, '_blank', 'noopener')}>구글에서 열기</Button>}</div>
    </SidePanel> : <SidePanel title={`${Number(sel.slice(5, 7))}월 ${Number(sel.slice(8))}일`} sub={WD[dow(sel)] + (sel === t0 ? ' · 오늘' : '')} onClose={() => setSel(t0)}>
      <div className="stack-s">{(byDay.get(sel) ?? []).map(card)}{!(byDay.get(sel) ?? []).length && <span className="faint">일정 없음</span>}</div>
      <Button kind="primary" icon="plus" onClick={() => setForm({ date: sel })}>이 날 일정 추가</Button></SidePanel>}
    {form && <EventForm date={form.date} ev={form.ev} cals={(cals.data ?? []).filter(c => !c.ro)} tags={tags} onClose={() => setForm(null)} onSaved={async () => { setForm(null); await refresh(); }} />}
  </div>;
}

function EventForm({ date, ev, cals, tags, onClose, onSaved }: { date: string; ev?: Item; cals: Cal[]; tags: CalTag[]; onClose: () => void; onSaved: () => void }) {
  const accs = useAccounts(), prods = useProducts();
  const A = new Map((accs.data ?? []).map(a => [a.id, a]));
  const [cal, setCal] = useState(ev?.calKey || localStorage.getItem('jc-cal-pick') || 'primary'), [tag, setTag] = useState(ev?.tag ?? '');
  const accNames = (ids: string[]) => ids.filter(i => A.has(i)).map(i => A.get(i)!.name).join(', ');
  const [title, setTitle] = useState(ev ? unTitle(tags, ev.title, accNames(ev.accountIds), [ev.tag]) : ''), [d, setD] = useState(ev?.date ?? date), [time, setTime] = useState(ev && !ev.allDay ? ev.time : '');
  const [endTime, setEndTime] = useState(ev && !ev.allDay ? ev.endTime : ''), [endDate, setEndDate] = useState(ev && ev.endDate !== ev.date ? ev.endDate : ''), [aids, setAids] = useState<string[]>(ev?.accountIds ?? []);
  const [pids, setPids] = useState<string[]>(ev?.productIds ?? []), [loc, setLoc] = useState(ev?.location ?? ''), [memo, setMemo] = useState(ev?.memo ?? ''), [aq, setAq] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const an = accNames(aids), pn = pids.map(i => (prods.data ?? []).find(p => p.id === i)?.name ?? '').filter(Boolean);
  const finalTitle = tagTitle(tags, tag, title, an, { 메모: memo, 품목: pn });
  const save = async () => {
    if (!title.trim()) { setMsg('제목을 적어주세요'); return; } if (endDate && endDate < d) { setMsg('종료일이 시작일보다 빨라요'); return; }
    setBusy(true); setMsg('');
    const event = { title: finalTitle, description: tagDesc(tags, tag, { 메모: memo, 거래처: an, 품목: pn }), date: d, time, endTime: time ? endTime : '', endDate, location: loc, accountIds: aids, productIds: pids, tag, memo };
    try { if (ev) await gcal({ action: 'update', id: ev.id, calId: cal, fromCal: ev.calKey, event }); else await gcal({ action: 'create', calId: cal, event });
      localStorage.setItem('jc-cal-pick', cal); onSaved(); }
    catch (e) { setMsg('저장 못 했어요: ' + String((e as Error).message)); setBusy(false); }
  };
  const hits = aq.trim() ? (accs.data ?? []).filter(a => a.name.toLowerCase().includes(aq.trim().toLowerCase()) && !aids.includes(a.id)).slice(0, 8) : [];
  return <div className="overlay" onClick={onClose}><div className="dialog" role="dialog" aria-label="일정" onClick={e => e.stopPropagation()}>
    <div className="row"><h2 className="grow">{ev ? '일정 수정' : '새 일정'}</h2><Button kind="icon" icon="x" aria-label="닫기" onClick={onClose} /></div>
    <div className="grid2"><label className="field"><span>캘린더</span><select className="input" value={cal} onChange={e => setCal(e.target.value)}>{cals.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="field"><span>태그</span><select className="input" value={tag} onChange={e => { setTag(e.target.value); const c = tags.find(t => t[0] === e.target.value)?.[2]; if (c && cals.some(x => x.id === c)) setCal(c); }}>
        <option value="">(태그 없음)</option>{tags.map(t => <option key={t[0]}>{t[0]}</option>)}</select></label></div>
    <label className="field"><span>제목</span><input className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="예: 서울제일병원 데모" />{finalTitle !== title && title && <span className="cap">→ 캘린더엔 "{finalTitle}"</span>}</label>
    <div className="grid2"><label className="field"><span>날짜</span><input className="input" type="date" value={d} onChange={e => setD(e.target.value)} /></label>
      <label className="field"><span>종료일 (여러 날)</span><input className="input" type="date" value={endDate} onChange={e => setEndDate(e.target.value)} /></label>
      <label className="field"><span>시작 시간 (비우면 종일)</span><input className="input" type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
      <label className="field"><span>종료 시간</span><input className="input" type="time" value={endTime} disabled={!time} onChange={e => setEndTime(e.target.value)} /></label></div>
    <div className="field"><span>관련 거래처</span><div className="chips">{aids.map(i => <button key={i} className="chip is-on" onClick={() => setAids(aids.filter(x => x !== i))}>{A.get(i)?.name ?? i} ✕</button>)}</div>
      <input className="input" placeholder="🔍 병원·대리점 이름으로 찾아서 추가" value={aq} onChange={e => setAq(e.target.value)} />
      {hits.length > 0 && <div className="chips">{hits.map(a => <button key={a.id} className="chip" onClick={() => { setAids([...aids, a.id]); setAq(''); }}>＋ {a.name}</button>)}</div>}</div>
    <div className="field"><span>관련 품목</span><div className="chips">{(prods.data ?? []).filter(p => p.active && p.type !== '대분류').map(p =>
      <button key={p.id} className={'chip' + (pids.includes(p.id) ? ' is-on' : '')} onClick={() => setPids(pids.includes(p.id) ? pids.filter(x => x !== p.id) : [...pids, p.id])}>{pName(p)}</button>)}</div></div>
    <label className="field"><span>장소</span><input className="input" value={loc} onChange={e => setLoc(e.target.value)} placeholder="예: 서울 강남구" /></label>
    <label className="field"><span>메모</span><textarea className="input" rows={3} value={memo} onChange={e => setMemo(e.target.value)} /></label>
    {msg && <p className="danger">{msg}</p>}
    <div className="row end"><Button kind="ghost" onClick={onClose}>취소</Button><Button kind="primary" disabled={busy} onClick={save}>{busy ? '저장 중…' : '저장'}</Button></div>
  </div></div>;
}
