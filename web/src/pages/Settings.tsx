import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { signInWithGoogle, signOut, useAuth } from '../lib/auth';
import { useStages, type Stage, type StageKind } from '../lib/stages';
import { useProducts } from '../lib/data';
import { useCalendars, useCalSettings, useCalTags, useGcalStatus } from '../lib/gcal';
import { useLedgerAt } from '../lib/ledger';
import { putSetting, saveIdeaCfg, saveSitu, saveStages, useSitu, type Situ, type StageEdit } from '../lib/settings';
import type { CalTag } from '../lib/caltags';
import { Badge, Button, Skeleton } from '../components/ui';

const KINDS: [StageKind, string][] = [['open', '진행 중'], ['won', '계약 성공'], ['hold', '보류'], ['lost', '실패']];
const err = (e: unknown) => String((e as Error)?.message ?? e);
const at = (s?: string | null) => s ? new Date(s).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul' }) : '';
const move = <T,>(a: T[], i: number, d: number) => { const j = i + d; if (j < 0 || j >= a.length) return a; const b = a.slice(); [b[i], b[j]] = [b[j], b[i]]; return b; };

// 카드 하나: 제목 · 설명 · 내용 · (바뀐 게 있으면) 저장 줄
function Section({ id, title, sub, children, dirty, busy, msg, onSave, onReset }: { id: string; title: string; sub?: ReactNode; children: ReactNode; dirty?: boolean; busy?: boolean; msg?: string; onSave?: () => void; onReset?: () => void }) {
  return <section id={id} className="card static set-sec">
    <div><h2>{title}</h2>{sub && <p className="cap">{sub}</p>}</div>
    {children}
    {onSave && <div className="row wrap set-foot">{msg && <span className={msg.startsWith('✅') ? 'cap' : 'danger'}>{msg}</span>}<span className="grow" />
      {dirty && <Button kind="ghost" onClick={onReset}>되돌리기</Button>}<Button kind="primary" disabled={!dirty || busy} onClick={onSave}>{busy ? '저장 중…' : '저장'}</Button></div>}
  </section>;
}
const Ord = ({ i, n, set }: { i: number; n: number; set: (d: number) => void }) => <span className="set-ord">
  <button className="iconbtn" aria-label="위로" disabled={i === 0} onClick={() => set(-1)}>↑</button><button className="iconbtn" aria-label="아래로" disabled={i === n - 1} onClick={() => set(1)}>↓</button></span>;
const Del = ({ onClick }: { onClick: () => void }) => <button className="iconbtn" aria-label="지우기" onClick={onClick}>×</button>;
// 저장 공통: 바쁨·메시지·다시 불러오기
function useSaver(keys: string[][]) {
  const qc = useQueryClient(), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const run = async (fn: () => Promise<unknown>, done = '✅ 저장했어요 · 지금 앱에도 2분 안에 반영돼요') => { setBusy(true); setMsg('');
    try { await fn(); await Promise.all(keys.map(k => qc.invalidateQueries({ queryKey: k }))); setMsg(done); } catch (e) { setMsg('저장 못 했어요: ' + err(e)); } setBusy(false); };
  return { busy, msg, run, setMsg };
}

export function Settings() {
  const auth = useAuth(), gs = useGcalStatus(), led = useLedgerAt();
  return <div className="stack set-page">
    <div><h1>⚙️ 설정</h1><p className="muted">여기서 바꾼 단계·일지 상태·캘린더 설정은 지금 앱(Apps Script)과 같이 써요.</p></div>
    <nav className="chips scroll set-nav">{[['acc', '🔗 연결'], ['stage', '🏷️ 영업 단계'], ['situ', '🧭 상황'], ['idea', '📓 일지'], ['cal', '📅 캘린더'], ['cron', '⏰ 메일 · 백업'], ['info', 'ℹ️ 정보']].map(([k, l]) =>
      <a key={k} className="chip" href={`#${k}`} onClick={e => { e.preventDefault(); document.getElementById(k)?.scrollIntoView({ behavior: 'smooth' }); }}>{l}</a>)}</nav>
    <Section id="acc" title="🔗 연결" sub="로그인과 구글 캘린더·드라이브 연결">
      <dl className="kv"><dt>로그인</dt><dd>{auth.email}</dd>
        <dt>구글</dt><dd>{gs.isLoading ? '확인 중…' : gs.data?.connected ? <><Badge tone="green">연결됨</Badge> <span className="cap">캘린더 · 드라이브(문서 PDF 저장) · 메일 보내기</span></> : <Badge tone="red">연결 안 됨</Badge>}</dd></dl>
      <div className="row wrap"><Button onClick={() => signInWithGoogle('/settings', true)}>구글 다시 연결</Button><Button kind="ghost" onClick={() => signOut()}>로그아웃</Button></div>
      <p className="cap">캘린더나 PDF 저장에서 "다시 연결해 주세요"가 뜨면 여기서 한 번 눌러 주세요. 구글 화면에서 캘린더·드라이브·메일 보내기를 모두 체크해야 해요.</p>
    </Section>
    <StageSec /><SituSec /><IdeaSec /><CalSec on={!!gs.data?.connected} /><CronSec />
    <Section id="info" title="ℹ️ 정보">
      <dl className="kv"><dt>거래 원장</dt><dd>{led.data ? `${at(led.data)} ERP 파일과 맞춤` : '—'} </dd>
        <dt>자동 작업</dt><dd>지금 앱: 매일 밤 11시 30분 자동 배포·코드 백업 · 아침 브리핑·금요일 백업은 위 '메일 · 백업'에서 어느 앱이 맡을지 정해요</dd>
        <dt>새 앱 배포</dt><dd>"배포하거라" 때만 정식 주소에 올라가요</dd></dl>
    </Section>
  </div>;
}

function StageSec() {
  const st = useStages(), [v, setV] = useState<StageEdit[] | null>(null), s = useSaver([['settings', 'STAGE_CFG'], ['links']]);
  const base = (st.data ?? []).map(x => ({ ...x, orig: x.name }));
  useEffect(() => { if (st.data && !v) setV(base); }, [st.data]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return <Section id="stage" title="🏷️ 영업 단계"><Skeleton /></Section>;
  const dirty = JSON.stringify(v.map(({ orig: _o, ...x }) => x)) !== JSON.stringify(st.data);
  const set = (i: number, o: Partial<StageEdit>) => setV(v.map((x, j) => j === i ? { ...x, ...o } : x));
  return <Section id="stage" title="🏷️ 영업 단계" sub="거래처 품목의 진행 단계. 이름을 바꾸면 그 단계의 거래처도 새 이름으로 옮겨요. 지운 단계의 거래처는 첫 '진행 중' 단계로 가요."
    dirty={dirty} busy={s.busy} msg={s.msg} onReset={() => { setV(base); s.setMsg(''); }}
    onSave={() => s.run(async () => { await saveStages(v, st.data ?? []); setV(v.map(x => ({ ...x, name: x.name.trim(), short: (x.short ?? '').trim() || undefined, orig: x.name.trim() }))); })}>
    <div className="set-list">{v.map((x, i) => <div key={i} className="set-row">
      <Ord i={i} n={v.length} set={d => setV(move(v, i, d))} />
      <input className="input grow" value={x.name} onChange={e => set(i, { name: e.target.value })} placeholder="단계 이름" aria-label="단계 이름" />
      <input className="input set-short" value={x.short ?? ''} onChange={e => set(i, { short: e.target.value })} placeholder="짧은 이름" aria-label="짧은 이름" maxLength={6} />
      <select className="input set-kind" value={x.kind} onChange={e => set(i, { kind: e.target.value as StageKind })} aria-label="종류">{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {x.orig && x.orig !== x.name.trim() && <span className="cap">← {x.orig}</span>}
      <Del onClick={() => setV(v.filter((_, j) => j !== i))} /></div>)}</div>
    <span><Button kind="ghost" icon="plus" onClick={() => setV([...v, { name: '', kind: 'open', orig: '' }])}>단계 추가</Button></span>
  </Section>;
}

function SituSec() {
  const st = useStages(), si = useSitu(), [v, setV] = useState<Situ[] | null>(null), s = useSaver([['settings', 'SITU_CFG']]);
  useEffect(() => { if (si.data && !v) setV(si.data.map(x => ({ ...x }))); }, [si.data]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!v || !st.data) return <Section id="situ" title="🧭 상황"><Skeleton /></Section>;
  const names = st.data.map(x => x.name), dirty = JSON.stringify(v) !== JSON.stringify(si.data);
  const set = (i: number, o: Partial<Situ>) => setV(v.map((x, j) => j === i ? { ...x, ...o } : x));
  return <Section id="situ" title="🧭 상황" sub="단계 안에서 지금 어떤 상황인지 고르는 목록 (영업 현황 화면). 다음 할 일·며칠 뒤를 적어 두면 고를 때 자동으로 채워져요."
    dirty={dirty} busy={s.busy} msg={s.msg} onReset={() => { setV(si.data!.map(x => ({ ...x }))); s.setMsg(''); }} onSave={() => s.run(() => saveSitu(v, names))}>
    <div className="set-list">{v.map((x, i) => <div key={i} className="set-row wrap">
      <Ord i={i} n={v.length} set={d => setV(move(v, i, d))} />
      <input className="input set-ic" value={x.ic} onChange={e => set(i, { ic: e.target.value })} aria-label="아이콘" maxLength={4} />
      <input className="input grow" value={x.name} onChange={e => set(i, { name: e.target.value })} placeholder="상황 이름" aria-label="상황 이름" />
      <select className="input set-kind" value={x.stage} onChange={e => set(i, { stage: e.target.value })} aria-label="단계">{!names.includes(x.stage) && <option value={x.stage}>⚠️ {x.stage || '단계 고르기'}</option>}{names.map(n => <option key={n}>{n}</option>)}</select>
      <input className="input set-todo" value={x.todo ?? ''} onChange={e => set(i, { todo: e.target.value })} placeholder="다음 할 일 (선택)" aria-label="다음 할 일" />
      <label className="set-days"><input className="input" type="number" min={0} max={365} value={x.days ?? 0} onChange={e => set(i, { days: Number(e.target.value) })} aria-label="며칠 뒤" /><span className="cap">일 뒤</span></label>
      <Del onClick={() => setV(v.filter((_, j) => j !== i))} /></div>)}</div>
    <span><Button kind="ghost" icon="plus" onClick={() => setV([...v, { ic: '•', name: '', stage: names[0] }])}>상황 추가</Button></span>
  </Section>;
}

type IdeaRaw = { statuses?: [string, string][]; groups?: string[] | null };
type SRow = { name: string; ic: string; orig: string };
function IdeaSec() {
  const prods = useProducts(), s = useSaver([['settings', 'IDEA_CFG'], ['journal']]);
  const q = useQuery({ queryKey: ['settings', 'IDEA_CFG'], queryFn: async () => { const { data } = await supabase.from('settings').select('value').eq('key', 'IDEA_CFG').maybeSingle(); return (data?.value ?? {}) as IdeaRaw; } });
  const [st, setSt] = useState<SRow[] | null>(null), [gs, setGs] = useState<SRow[] | null>(null), [auto, setAuto] = useState(true);
  const big = (prods.data ?? []).filter(p => p.type === '대분류').map(p => p.name);
  const init = () => { const r = q.data ?? {}; setSt((r.statuses?.length ? r.statuses : [['💡아이디어', '•']]).map(([n, ic]) => ({ name: n, ic: ic === '•' ? '' : ic, orig: n })));
    setAuto(!Array.isArray(r.groups)); setGs((Array.isArray(r.groups) ? r.groups : big).map(g => ({ name: g, ic: '', orig: Array.isArray(r.groups) ? g : '' }))); };
  useEffect(() => { if (q.data && prods.data && !st) init(); }, [q.data, prods.data]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!st || !gs) return <Section id="idea" title="📓 일지"><Skeleton /></Section>;
  const out = () => ({ statuses: st.map(x => [x.name, x.ic || '•'] as [string, string]), groups: auto ? null : gs.map(x => x.name) });
  const r = q.data ?? {}, dirty = JSON.stringify(out()) !== JSON.stringify({ statuses: r.statuses ?? [], groups: Array.isArray(r.groups) ? r.groups : null });
  const ren = (a: SRow[]) => Object.fromEntries(a.filter(x => x.orig && x.orig !== x.name.trim() && x.name.trim()).map(x => [x.orig, x.name.trim()]));
  return <Section id="idea" title="📓 일지" sub="일지의 상태와 품목군 목록. 이름을 바꾸면 이미 적은 일지도 새 이름으로 바뀌어요."
    dirty={dirty} busy={s.busy} msg={s.msg} onReset={() => { init(); s.setMsg(''); }}
    onSave={() => s.run(async () => { await saveIdeaCfg(out(), { status: ren(st), group: auto ? {} : ren(gs) }); setSt(st.map(x => ({ ...x, name: x.name.trim(), orig: x.name.trim() }))); setGs(gs.map(x => ({ ...x, name: x.name.trim(), orig: auto ? '' : x.name.trim() }))); })}>
    <div className="cap strong">상태</div>
    <div className="set-list">{st.map((x, i) => <div key={i} className="set-row">
      <Ord i={i} n={st.length} set={d => setSt(move(st, i, d))} />
      <input className="input set-ic" value={x.ic} onChange={e => setSt(st.map((y, j) => j === i ? { ...y, ic: e.target.value } : y))} placeholder="🙂" aria-label="아이콘 (이름에 이모지가 있으면 비워 두세요)" maxLength={4} />
      <input className="input grow" value={x.name} onChange={e => setSt(st.map((y, j) => j === i ? { ...y, name: e.target.value } : y))} placeholder="상태 이름" aria-label="상태 이름" />
      {x.orig && x.orig !== x.name.trim() && <span className="cap">← {x.orig}</span>}
      <Del onClick={() => setSt(st.filter((_, j) => j !== i))} /></div>)}</div>
    <span><Button kind="ghost" icon="plus" onClick={() => setSt([...st, { name: '', ic: '', orig: '' }])}>상태 추가</Button></span>
    <div className="cap strong">품목군</div>
    <label className="row"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> 품목의 대분류를 그대로 쓰기 <span className="cap">({big.join(', ') || '대분류 없음'})</span></label>
    {!auto && <><div className="set-list">{gs.map((x, i) => <div key={i} className="set-row">
      <Ord i={i} n={gs.length} set={d => setGs(move(gs, i, d))} />
      <input className="input grow" value={x.name} onChange={e => setGs(gs.map((y, j) => j === i ? { ...y, name: e.target.value } : y))} placeholder="품목군 이름" aria-label="품목군 이름" />
      {x.orig && x.orig !== x.name.trim() && <span className="cap">← {x.orig}</span>}
      <Del onClick={() => setGs(gs.filter((_, j) => j !== i))} /></div>)}</div>
      <span><Button kind="ghost" icon="plus" onClick={() => setGs([...gs, { name: '', ic: '', orig: '' }])}>품목군 추가</Button></span></>}
  </Section>;
}

function CalSec({ on }: { on: boolean }) {
  const cals = useCalendars(on), cs = useCalSettings(), tags = useCalTags(), s = useSaver([['settings', 'CAL_SHOW'], ['settings', 'CAL_TAGS']]);
  const [show, setShow] = useState<string[] | null>(null), [contact, setContact] = useState(''), [tg, setTg] = useState<CalTag[] | null>(null);
  const init = () => { setShow([...cs.data!.show]); setContact(cs.data!.contact); setTg(tags.data!.map(t => [...t] as CalTag)); };
  useEffect(() => { if (cs.data && tags.data && !show) init(); }, [cs.data, tags.data]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!show || !tg) return <Section id="cal" title="📅 캘린더"><Skeleton /></Section>;
  const list = cals.data ?? [], writable = list.filter(c => !c.ro), name = (id?: string) => list.find(c => c.id === id)?.name ?? (id === 'primary' ? '내 캘린더' : id || '기본');
  const dirty = JSON.stringify([show, contact, tg]) !== JSON.stringify([cs.data!.show, cs.data!.contact, tags.data]);
  const setT = (i: number, k: number, val: string) => setTg(tg.map((t, j) => { if (j !== i) return t; const n = [...t] as CalTag; n[k] = val; return n; }));
  return <Section id="cal" title="📅 캘린더" sub="일정 화면에 보일 구글 캘린더, 다음 컨택일을 넣을 캘린더, 일정 태그(색·캘린더·제목 양식)."
    dirty={dirty} busy={s.busy} msg={s.msg} onReset={() => { init(); s.setMsg(''); }}
    onSave={() => s.run(async () => { await putSetting('CAL_SHOW', show.length ? show : ['primary']); await putSetting('CAL_CONTACT', contact || 'primary'); await putSetting('CAL_TAGS', tg.filter(t => t[0].trim())); })}>
    {!on ? <p className="cap">구글이 연결되면 캘린더 목록이 보여요. 위 🔗 연결에서 다시 연결해 주세요.</p> : cals.isLoading ? <Skeleton /> : <>
      <div className="cap strong">보일 캘린더</div>
      <div className="chips">{list.map(c => <button key={c.id} className={'chip' + (show.includes(c.id) ? ' is-on' : '')} onClick={() => setShow(show.includes(c.id) ? show.filter(x => x !== c.id) : [...show, c.id])}>
        <i className="set-dot" style={{ background: c.color }} />{c.name}{c.ro ? ' 🔒' : ''}</button>)}</div>
      <label className="field"><span>다음 컨택일 캘린더</span><select className="input" value={contact} onChange={e => setContact(e.target.value)}>{writable.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></>}
    <div className="cap strong">일정 태그 <span className="faint">· 제목·메모 양식: {'{거래처} {품목} {할일} {메모} {상태}'}</span></div>
    <div className="set-list">{tg.map((t, i) => <div key={i} className="set-row wrap">
      <Ord i={i} n={tg.length} set={d => setTg(move(tg, i, d))} />
      <input type="color" className="set-color" value={t[1] || '#64748b'} onChange={e => setT(i, 1, e.target.value)} aria-label="색" />
      <input className="input set-short" value={t[0]} onChange={e => setT(i, 0, e.target.value)} placeholder="태그" aria-label="태그 이름" />
      <select className="input set-kind" value={t[2] ?? ''} onChange={e => setT(i, 2, e.target.value)} aria-label="캘린더"><option value="">기본 캘린더</option>
        {(writable.length ? writable : [{ id: t[2] ?? '', name: name(t[2]) }]).filter(c => c.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <input className="input grow" value={t[3] ?? ''} onChange={e => setT(i, 3, e.target.value)} placeholder="제목 양식 예: [영업] {거래처}" aria-label="제목 양식" />
      <Del onClick={() => setTg(tg.filter((_, j) => j !== i))} />
      <textarea className="input set-desc" rows={3} value={t[4] ?? ''} onChange={e => setT(i, 4, e.target.value)} placeholder="메모 양식 (줄마다)" aria-label="메모 양식" /></div>)}</div>
    <span><Button kind="ghost" icon="plus" onClick={() => setTg([...tg, ['', '#64748b']])}>태그 추가</Button></span>
  </Section>;
}
export type { Stage };

// ⏰ 아침 브리핑 · 재고 알림 · 주간 백업 — 새 앱(Supabase)이 맡을지 정하고, 지금 시험해 보기
type CronLast = { at?: string; error?: string; sent?: boolean; why?: string; to?: string; count?: number; name?: string; url?: string; rows?: number; kb?: number; erp?: boolean; by?: string };
function CronSec() {
  const qc = useQueryClient(), [busy, setBusy] = useState(''), [msg, setMsg] = useState(''), [to, setTo] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['settings', 'CRON'], queryFn: async () => { const { data } = await supabase.from('settings').select('key,value').in('key', ['CRON_CFG', 'CRON_LAST', 'BRIEF_TO']);
    const m = Object.fromEntries((data ?? []).map(r => [r.key, r.value])); return { cfg: (m.CRON_CFG ?? {}) as { briefing?: boolean; backup?: boolean }, last: (m.CRON_LAST ?? {}) as Record<string, CronLast>, to: typeof m.BRIEF_TO === 'string' ? m.BRIEF_TO : '' }; } });
  if (!q.data) return <Section id="cron" title="⏰ 메일 · 백업"><Skeleton /></Section>;
  const { cfg, last } = q.data, toV = to ?? q.data.to;
  const refresh = () => qc.invalidateQueries({ queryKey: ['settings', 'CRON'] });
  const setCfg = async (k: 'briefing' | 'backup', v: boolean) => { setBusy(k); setMsg(''); try { await putSetting('CRON_CFG', { ...cfg, [k]: v }); await refresh(); setMsg(v ? '✅ 새 앱이 맡아요 · 지금 앱은 다음 번부터 안 보내요' : '✅ 지금 앱이 다시 맡아요'); } catch (e) { setMsg('저장 못 했어요: ' + err(e)); } setBusy(''); };
  const run = async (job: 'briefing' | 'backup', extra: object = {}) => { setBusy(job); setMsg('');
    try { const { data, error } = await supabase.functions.invoke('cron', { body: { job, test: true, ...extra } });
      if (error) { let j: { error?: string } = {}; try { j = await (error as { context?: Response }).context!.json(); } catch { /* */ } throw new Error(j.error || error.message); }
      if (data?.error) throw new Error(data.error);
      setMsg(job === 'backup' ? `✅ 백업했어요 · ${data.name} (${data.rows?.toLocaleString()}줄 · ${data.kb}KB)` : `✅ 브리핑을 보냈어요 → ${data.to}`); await refresh(); } catch (e) { setMsg('❌ ' + err(e)); } setBusy(''); };
  const L = ({ x }: { x?: CronLast }) => !x?.at ? <span className="cap">아직 없음</span> : x.error ? <span className="danger">{x.at} · {x.error}</span>
    : <span className="cap">{x.at} · {x.name ? <a href={x.url} target="_blank" rel="noreferrer">{x.name}</a> : x.sent ? `보냄 → ${x.to}` : x.why ?? '건너뜀'}{x.by === 'app' ? ' (직접)' : ''}</span>;
  return <Section id="cron" title="⏰ 메일 · 백업" sub="아침 브리핑(평일 8시) · 재고 부족 알림 · 매월 1일 ERP 업로드 알림 · 금요일 오후 6시 DB 백업. 켜면 새 앱이 맡고 지금 앱은 그 일을 멈춰요.">
    {msg && <p className={msg.startsWith('✅') ? 'cap' : 'danger'}>{msg}</p>}
    <div className="set-list">
      <div className="set-row wrap"><b className="grow">☀️ 아침 브리핑 · 재고 알림</b><label className="row cap"><input type="checkbox" checked={!!cfg.briefing} disabled={!!busy} onChange={e => setCfg('briefing', e.target.checked)} /> 새 앱이 보내기</label>
        <Button disabled={!!busy} onClick={() => run('briefing')}>{busy === 'briefing' ? '보내는 중…' : '지금 한 통 보내 보기'}</Button></div>
      <div className="set-row wrap"><span className="cap grow">마지막: <L x={last.briefing} /></span></div>
      <div className="set-row wrap"><span className="cap">받는 주소</span><input className="input grow" inputMode="email" placeholder="비우면 구글 연결 계정으로" value={toV} onChange={e => setTo(e.target.value)} />
        {to !== null && to !== q.data.to && <Button kind="primary" disabled={!!busy} onClick={async () => { setBusy('to'); try { await putSetting('BRIEF_TO', to.trim()); await refresh(); setTo(null); setMsg('✅ 받는 주소를 바꿨어요'); } catch (e) { setMsg('저장 못 했어요: ' + err(e)); } setBusy(''); }}>저장</Button>}</div>
      <div className="set-row wrap"><b className="grow">💾 금요일 오후 6시 DB 백업 <span className="cap">드라이브 'JC 영업관리/백업'에 JSON(gzip)</span></b><label className="row cap"><input type="checkbox" checked={!!cfg.backup} disabled={!!busy} onChange={e => setCfg('backup', e.target.checked)} /> 새 앱이 백업하기</label>
        <Button disabled={!!busy} onClick={() => run('backup')}>{busy === 'backup' ? '백업 중…' : '지금 백업'}</Button></div>
      <div className="set-row wrap"><span className="cap grow">마지막: <L x={last.backup} /></span></div>
    </div>
    <p className="cap">메일은 연결된 구글 계정의 Gmail로 나가요. "메일 보내기 권한이 없어요"가 뜨면 위 🔗 연결에서 구글을 다시 연결해 주세요.</p>
  </Section>;
}
