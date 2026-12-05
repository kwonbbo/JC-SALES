// 🏥 거래처 상세 — 개요(숫자 · 이슈 · 취급 품목 · 매출) · 활동(다음 컨택 · 기록 · 변경 로그) · 파일
import { useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAccounts, useActivities, useProducts, pName, type Activity, type Product } from '../lib/data';
import { useAccFull, useProdFull, useLinkIds } from '../lib/master';
import { AccForm } from './Master';
import { useStages, stageTone } from '../lib/stages';
import { useSitu, type Situ } from '../lib/settings';
import { useAccLinks, useAccSales, useAccFiles, useAccLots, useAccPrices, saveLink, setNext, snooze, syncContact, updateActivity, deleteActivity, uploadAccFile, addFileLink, deleteFile, type LinkFull } from '../lib/account';
import { md, today, won, dday, num } from '../lib/format';
import { ActivityForm, refreshActs } from '../components/ActivityForm';
import { IssueList, FollowupForm } from '../components/Issues';
import { Badge, Button, Kpi, Skeleton, Tabs } from '../components/ui';

const err = (e: unknown) => String((e as Error)?.message ?? e);
const TYPES = ['전화', '방문', '메일', '문자', '미팅', '데모', '기타'];
function Dialog({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  return <div className="overlay" onClick={onClose}><div className="dialog m-dialog" role="dialog" onClick={e => e.stopPropagation()}>
    <div className="row"><h2 className="grow">{title}</h2><Button kind="icon" icon="x" aria-label="닫기" onClick={onClose} /></div>{children}</div></div>;
}
const F = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) => <label className={'field' + (wide ? ' m-wide' : '')}><span>{label}</span>{children}</label>;
const LOG_RE = /^\[(단계 변경|상황 변경|영업 제외|영업 복귀|학회 컨택|간납 등록)\]/, isLog = (x: Activity) => x.type === '로그' || LOG_RE.test(x.content ?? '');   // 자동 기록
const situOf = (cfg: Situ[], l: { stage: string | null; situ: string | null }) => cfg.find(x => x.name === l.situ && x.stage === l.stage) ?? cfg.find(x => x.stage === l.stage);
const situText = (cfg: Situ[], l: { stage: string | null; situ: string | null }) => { const x = situOf(cfg, l); return x ? `${x.ic ? x.ic + ' ' : ''}${x.name}` : l.stage ?? '-'; };

export function Account() {
  const loc = useLocation() as { pathname: string; search?: string }, nav = useNavigate();
  const id = new URLSearchParams(loc.search || loc.pathname.split('?')[1] || '').get('id') ?? '';
  const accs = useAccFull(), accL = useAccounts(), prods = useProducts(), acts = useActivities();
  const [tab, setTab] = useState<'ov' | 'hosp' | 'act' | 'lot' | 'price' | 'file'>('ov'), [form, setForm] = useState(false), [edit, setEdit] = useState(false), pf = useProdFull(), li = useLinkIds();
  const a = accs.data?.find(x => x.id === id), al = accL.data?.find(x => x.id === id);
  const P = useMemo(() => new Map((prods.data ?? []).map(p => [p.id, p])), [prods.data]);
  if (accs.isLoading || accL.isLoading) return <Skeleton lines={8} />;
  if (!a || !al) return <div className="stack"><p>거래처를 찾을 수 없어요.</p><Button onClick={() => nav('/master')}>거래처 목록</Button></div>;
  const dealer = a.dealer_id ? accs.data!.find(x => x.id === a.dealer_id) : undefined;
  const myActs = (acts.data ?? []).filter(x => x.account_id === id);
  return <div className="stack ad-page">
    <div className="ad-head">
      <button className="cap linkish" onClick={() => history.length > 1 ? history.back() : nav('/master')}>← 뒤로</button>
      <div className="row wrap"><h1 className="grow">{a.name}</h1><Badge tone={a.kind === '대리점' ? 'purple' : 'gray'}>{a.kind}</Badge>
        <Button onClick={() => setEdit(true)}>고치기</Button><Button kind="primary" icon="plus" onClick={() => setForm(true)}>활동 기록</Button></div>
      <div className="cap ad-meta">{[a.region, dealer && `🏪 ${dealer.name}`, a.contact && `👤 ${a.contact}${a.title ? ' ' + a.title : ''}`].filter(Boolean).join(' · ')}
        {a.phone && <> · <a href={`tel:${a.phone}`}>📞 {a.phone}</a></>}{a.email && <> · <a href={`mailto:${a.email}`}>✉️ {a.email}</a></>}</div>
      {a.memo && <p className="cap ad-memo">{a.memo}</p>}
    </div>
    <Tabs value={tab} onChange={setTab} items={[['ov', '개요'], ...(a.kind === '대리점' ? [['hosp', `병원 현황 ${accs.data!.filter(x => x.dealer_id === id).length}`] as ['hosp', string]] : []),
      ['act', `활동 ${myActs.filter(x => !isLog(x)).length}`], ['lot', '🏷️ Lot'], ['price', '📈 단가'], ['file', '파일']]} />
    {tab === 'ov' ? <Overview id={id} kind={a.kind} acts={myActs} allActs={acts.data ?? []} P={P} name={a.name} />
      : tab === 'hosp' ? <Hosp id={id} acts={acts.data ?? []} P={P} />
      : tab === 'act' ? <Acts acc={al} acts={myActs} P={P} prods={prods.data ?? []} />
      : tab === 'lot' ? <Lots id={id} P={P} /> : tab === 'price' ? <Prices id={id} P={P} /> : <Files id={id} />}
    {form && <ActivityForm aid={id} onClose={() => setForm(false)} />}
    {edit && <AccForm id={id} accs={accs.data!} prods={pf.data ?? []} links={li.data ?? []} onClose={() => setEdit(false)} onSaved={() => null} />}
  </div>;
}

// ---------- 개요 ----------
function Overview({ id, kind, acts, allActs, P, name }: { id: string; kind: string; acts: Activity[]; allActs: Activity[]; P: Map<string, Product>; name: string }) {
  const links = useAccLinks(id), sales = useAccSales(id), stq = useStages(), situ = useSitu(), accL = useAccounts();
  const [edit, setEdit] = useState<LinkFull | null>(null), [follow, setFollow] = useState<Activity | null>(null), [allSales, setAllSales] = useState(false);
  const y = today().slice(0, 4), sl = sales.data ?? [], sum = (xs: typeof sl) => xs.reduce((n, x) => n + (Number(x.amount) || 0), 0);
  const real = acts.filter(x => !isLog(x)), last = real.map(x => x.act_date).sort().pop();
  const issues = acts.filter(x => x.type === '이슈' && !x.resolved_at);
  const A = useMemo(() => new Map((accL.data ?? []).map(a => [a.id, a])), [accL.data]);
  const stages = stq.data ?? [];
  return <>
    <div className="kpis ad-kpis">
      <Kpi label={`${y}년 매출`} value={`${won(sum(sl.filter(s => s.s_date.startsWith(y))))}원`} /><Kpi label="누적 매출" value={`${won(sum(sl))}원`} />
      <Kpi label="진행 중 이슈" value={`${issues.length}건`} /><Kpi label="마지막 활동" value={last ? md(last) : '-'} />
    </div>
    {issues.length > 0 && <section className="card static stack-s"><h3>🚨 {kind === '대리점' ? '대리점 이슈' : '이슈'} {issues.length}</h3>
      <IssueList issues={issues} all={allActs} A={A} P={P} onFollow={setFollow} /></section>}
    <section className="card static stack-s"><h3>📦 취급 품목 <span className="cap">{links.data?.length ?? 0} · 품목 추가·빼기는 거래처 고치기에서</span></h3>
      {links.isLoading ? <Skeleton lines={2} /> : !links.data?.length ? <p className="cap">연결된 품목이 없어요</p> : links.data.map(l => {
        const p = P.get(l.product_id), exp = l.expiry ? dday(l.expiry) : null;
        return <div key={l.id} className="ad-link">
          <div className="row wrap"><b className="grow">{p ? (p.spec ? `${p.name} [${p.spec}]` : p.name) : '?'}</b>
            <Badge tone={stageTone(stages, l.stage ?? '')}>{situText(situ.data ?? [], l)}</Badge>
            <span className="muted">{l.price ? num(Number(l.price)) + '원' : '단가 미정'}</span><Button kind="ghost" onClick={() => setEdit(l)}>수정</Button></div>
          {(() => { const sub = [l.installed_at && `🛠️ 설치 ${md(l.installed_at)}`, l.units && `${l.units}대`, exp !== null && (exp < 0 ? `📑 계약 만료됨 (${md(l.expiry)})` : `📑 계약 만료 D-${exp}`),
            l.comp_use === '사용중' && `⚔️ 경쟁사 ${[l.comp_maker, l.comp_model].filter(Boolean).join(' ')}`, l.comp_use === '없음' && '경쟁사 없음', l.note].filter(Boolean).join(' · '); return sub ? <div className="cap">{sub}</div> : null; })()}
        </div>; })}
    </section>
    <section className="card static stack-s"><h3>💰 매출 <span className="cap">총 {won(sum(sl))}원 · {sl.length}건{sl[0] ? ' · 최근 ' + md(sl[0].s_date) : ''}</span></h3>
      {sales.isLoading ? <Skeleton lines={2} /> : !sl.length ? <p className="cap">매출 내역이 없어요</p> : <>
        <table className="tbl"><thead><tr><th>일자</th><th>품목</th><th className="num">수량</th><th className="num">금액</th><th>메모</th></tr></thead>
          <tbody>{(allSales ? sl : sl.slice(0, 15)).map(s => <tr key={s.id}><td>{md(s.s_date)}</td><td>{pName(P.get(s.product_id ?? ''))}</td><td className="num">{num(Number(s.qty))}</td><td className="num">{won(Number(s.amount))}</td>
            <td className="cap">{s.hospital_id === id && s.account_id !== id ? `🏪 ${A.get(s.account_id ?? '')?.name ?? '대리점'} 경유` : s.memo}</td></tr>)}</tbody></table>
        {sl.length > 15 && <Button kind="ghost" onClick={() => setAllSales(!allSales)}>{allSales ? '접기' : `전체 ${sl.length}건 보기`}</Button>}</>}
    </section>
    {edit && <LinkForm l={edit} p={P.get(edit.product_id)} situ={situ.data ?? []} stages={stages.map(s => s.name)} onClose={() => setEdit(null)} />}
    {follow && <FollowupForm issue={follow} name={name} onClose={() => setFollow(null)} />}
  </>;
}

function LinkForm({ l, p, situ, stages, onClose }: { l: LinkFull; p?: Product; situ: Situ[]; stages: string[]; onClose: () => void }) {
  const qc = useQueryClient(), [f, setF] = useState<LinkFull & { _why?: string; _eff?: string }>({ ...l, _eff: today() }), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setF(o => ({ ...o, [k]: e.target.value }));
  const opts = situ.filter(x => x.stage === f.stage), priceChanged = (Number(String(f.price ?? '').replace(/[^\d.]/g, '')) || 0) !== (Number(l.price) || 0);
  const save = async () => { setBusy(true); setMsg('');
    try { await saveLink(l, f, { product: p?.name ?? '품목', oldLab: situText(situ, l), newLab: situText(situ, f) });
      await Promise.all(['acc-links', 'links', 'activities', 'acc-prices'].map(k => qc.invalidateQueries({ queryKey: [k] }))); onClose(); } catch (e) { setMsg('❌ ' + err(e)); setBusy(false); } };
  return <Dialog title={`품목 · ${p ? pName(p) : '?'}`} onClose={onClose}>
    <div className="m-form">
      <F label="단계"><select className="input" value={f.stage ?? ''} onChange={e => setF(o => ({ ...o, stage: e.target.value, situ: null }))}>{stages.map(s => <option key={s}>{s}</option>)}</select></F>
      <F label="상황">{opts.length ? <select className="input" value={f.situ ?? ''} onChange={set('situ')}><option value="">—</option>{opts.map(x => <option key={x.name} value={x.name}>{x.ic} {x.name}</option>)}</select> : <span className="cap">이 단계는 상황 없음</span>}</F>
      <F label="단가 (원)"><input className="input" inputMode="numeric" value={f.price ?? ''} onChange={set('price')} /></F>
      <F label="제안 단가"><input className="input" inputMode="numeric" value={f.offer_price ?? ''} onChange={set('offer_price')} /></F>
      {priceChanged && <><F label="단가 바꾼 이유 (이력에 남아요)"><input className="input" value={f._why ?? ''} onChange={set('_why')} placeholder="직접 수정" /></F>
        <F label="적용일"><input className="input" type="date" value={f._eff ?? ''} onChange={set('_eff')} /></F></>}
      <F label="설치일"><input className="input" type="date" value={f.installed_at ?? ''} onChange={set('installed_at')} /></F>
      <F label="계약 만료일"><input className="input" type="date" value={f.expiry ?? ''} onChange={set('expiry')} /></F>
      {p?.type === '장비' && <F label="대수"><input className="input" inputMode="numeric" value={f.units ?? ''} onChange={set('units')} /></F>}
      <F label="경쟁사" wide><div className="row wrap"><select className="input" value={f.comp_use ?? ''} onChange={set('comp_use')}><option value="">모름</option><option>사용중</option><option>없음</option></select>
        {f.comp_use === '사용중' && <><input className="input grow" placeholder="제조사" value={f.comp_maker ?? ''} onChange={set('comp_maker')} /><input className="input grow" placeholder="모델" value={f.comp_model ?? ''} onChange={set('comp_model')} /></>}</div></F>
      <F label="메모" wide><textarea className="input" rows={2} value={f.note ?? ''} onChange={set('note')} /></F>
    </div>
    <div className="row wrap m-foot">{msg && <span className="danger">{msg}</span>}<span className="grow" /><Button kind="primary" disabled={busy} onClick={save}>{busy ? '저장 중…' : '저장'}</Button></div>
  </Dialog>;
}

// ---------- 활동 ----------
function Acts({ acc, acts, P, prods }: { acc: { id: string; name: string; next_date: string | null; next_todo: string | null } & Parameters<typeof snooze>[0]; acts: Activity[]; P: Map<string, Product>; prods: Product[] }) {
  const qc = useQueryClient(), [nx, setNx] = useState<{ d: string; t: string } | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [ed, setEd] = useState<Activity | null>(null), [logs, setLogs] = useState(false);
  const t0 = today(), late = acc.next_date && acc.next_date < t0;
  const list = acts.filter(x => !isLog(x)).sort((x, z) => (z.act_date + (z.created_at ?? '')).localeCompare(x.act_date + (x.created_at ?? '')));
  const logL = acts.filter(x => isLog(x)).sort((x, z) => (z.act_date + (z.created_at ?? '')).localeCompare(x.act_date + (x.created_at ?? '')));
  const run = async (fn: () => Promise<string | void>) => { setBusy(true); setMsg(''); try { const r = await fn(); await refreshActs(qc); setMsg(r ? `저장했어요 · 캘린더는 못 맞춤: ${r}` : ''); setNx(null); } catch (e) { setMsg('❌ ' + err(e)); } setBusy(false); };
  return <>
    <section className={'card static ad-next' + (late ? ' late' : acc.next_date ? '' : ' none')}>
      <div className="row wrap"><span className="ad-next-ic">📅</span><div className="grow"><div className="cap">다음 컨택</div>
        <b>{acc.next_date ? `${md(acc.next_date)}${late ? ' · 지연' : acc.next_date === t0 ? ' · 오늘' : ''}` : '아직 안 정했어요'}</b>{acc.next_todo && <span className="muted"> {acc.next_todo}</span>}</div>
        <Button kind="primary" disabled={busy} onClick={() => setNx({ d: acc.next_date ?? '', t: acc.next_todo ?? '' })}>{acc.next_date ? '바꾸기' : '정하기'}</Button>
        {acc.next_date && <Button disabled={busy} onClick={() => run(() => syncContact(acc.id))}>🔄 캘린더</Button>}</div>
      {acc.next_date && <div className="row wrap"><span className="cap">미루기</span>{([[1, '+1일'], [3, '+3일'], [7, '+1주']] as [number, string][]).map(([n, l]) => <Button key={n} kind="ghost" disabled={busy} onClick={() => run(() => snooze(acc, n))}>{l}</Button>)}
        <Button kind="ghost" disabled={busy} onClick={() => confirm('다음 컨택을 지울까요? (캘린더 일정도 지워요)') && run(() => setNext(acc, '', ''))}>지우기</Button></div>}
      {nx && <div className="row wrap"><input className="input" type="date" value={nx.d} onChange={e => setNx({ ...nx, d: e.target.value })} /><input className="input grow" placeholder="할 일" value={nx.t} onChange={e => setNx({ ...nx, t: e.target.value })} />
        <Button kind="primary" disabled={busy || !nx.d} onClick={() => run(() => setNext(acc, nx.d, nx.t))}>저장 (캘린더도)</Button><Button kind="ghost" onClick={() => setNx(null)}>취소</Button></div>}
      {msg && <p className={msg.startsWith('❌') ? 'danger' : 'cap'}>{msg}</p>}
    </section>
    <section className="card static stack-s"><h3>📝 활동 기록 <span className="cap">{list.length}건</span></h3>
      {!list.length ? <p className="cap">아직 활동 기록이 없어요. 위 '활동 기록' 버튼으로 남겨 보세요.</p> : list.map(x => <div key={x.id} className="ad-act">
        <div className="row wrap"><Badge tone={x.type === '이슈' ? 'red' : 'gray'}>{x.type}</Badge><b>{md(x.act_date)}</b>{x.product_id && <span className="cap">{pName(P.get(x.product_id))}</span>}<span className="grow" />
          <Button kind="ghost" onClick={() => setEd(x)}>✏️ 수정</Button><Button kind="ghost" onClick={() => confirm('이 기록을 지울까요?' + (x.type === '이슈' ? ' (팔로업 기록도 같이)' : '')) && run(() => deleteActivity(x.id))}>지우기</Button></div>
        <div className="ad-memo">{x.content}</div>{x.next_date && <div className="cap">→ 다음 컨택 {md(x.next_date)} {x.next_todo}</div>}</div>)}
    </section>
    {logL.length > 0 && <section className="card static stack-s"><button className="row linkish" onClick={() => setLogs(!logs)}><h3>🧾 변경 로그 <span className="cap">{logL.length}건 · 단계·상황 변경 자동 기록 {logs ? '▲' : '▼'}</span></h3></button>
      {logs && logL.map(x => <div key={x.id} className="row"><span className="cap" style={{ minWidth: 44 }}>{md(x.act_date)}</span><span>{x.content}</span></div>)}</section>}
    {ed && <ActEdit x={ed} prods={prods} onClose={() => setEd(null)} />}
  </>;
}
function ActEdit({ x, prods, onClose }: { x: Activity; prods: Product[]; onClose: () => void }) {
  const qc = useQueryClient(), [f, setF] = useState({ act_date: x.act_date, type: x.type ?? '기타', content: x.content ?? '', product_id: x.product_id ?? '' }), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  return <Dialog title="활동 고치기" onClose={onClose}>
    <div className="m-form">
      <F label="날짜"><input className="input" type="date" value={f.act_date} onChange={e => setF({ ...f, act_date: e.target.value })} /></F>
      <F label="종류"><select className="input" value={f.type} onChange={e => setF({ ...f, type: e.target.value })}>{[...new Set([...TYPES, f.type])].map(t => <option key={t}>{t}</option>)}</select></F>
      <F label="품목" wide><select className="input" value={f.product_id} onChange={e => setF({ ...f, product_id: e.target.value })}><option value="">없음</option>{prods.filter(p => p.active || p.id === f.product_id).map(p => <option key={p.id} value={p.id}>{pName(p)}</option>)}</select></F>
      <F label="내용" wide><textarea className="input" rows={5} value={f.content} onChange={e => setF({ ...f, content: e.target.value })} /></F>
    </div>
    <div className="row wrap m-foot">{msg && <span className="danger">{msg}</span>}<span className="grow" />
      <Button kind="primary" disabled={busy || !f.content.trim()} onClick={async () => { setBusy(true); try { await updateActivity(x.id, f); await refreshActs(qc); onClose(); } catch (e) { setMsg('❌ ' + err(e)); setBusy(false); } }}>저장</Button></div>
  </Dialog>;
}

// ---------- 파일 ----------
function Files({ id }: { id: string }) {
  const qc = useQueryClient(), files = useAccFiles(id), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [lk, setLk] = useState<{ n: string; u: string } | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setMsg(''); try { await fn(); await qc.invalidateQueries({ queryKey: ['acc-files', id] }); setLk(null); } catch (e) { setMsg('❌ ' + err(e)); } setBusy(false); };
  const ic = (k: string | null, m: string | null) => k === '링크' ? '🔗' : /image/.test(m ?? '') || k === '사진' ? '🖼️' : /pdf/i.test(m ?? '') || /PDF|견적|선납|명세/.test(k ?? '') ? '📄' : '📎';
  return <section className="card static stack-s">
    <div className="row wrap"><label className="btn btn-primary">📎 파일 올리기<input type="file" hidden disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) run(() => uploadAccFile(id, f)); e.target.value = ''; }} /></label>
      <Button disabled={busy} onClick={() => setLk({ n: '', u: '' })}>🔗 링크 추가</Button><span className="grow" /><span className="cap">파일당 20MB까지</span></div>
    {lk && <div className="row wrap"><input className="input grow" placeholder="이름" value={lk.n} onChange={e => setLk({ ...lk, n: e.target.value })} /><input className="input grow" placeholder="https://…" value={lk.u} onChange={e => setLk({ ...lk, u: e.target.value })} />
      <Button kind="primary" disabled={busy || !lk.u} onClick={() => run(() => addFileLink(id, lk.n, lk.u))}>추가</Button></div>}
    {busy && <p className="cap">⏳ 처리 중…</p>}{msg && <p className="danger">{msg}</p>}
    {files.isLoading ? <Skeleton lines={3} /> : !files.data?.length ? <p className="cap">견적서 PDF, 계약서, 명함 사진 같은 파일을 모아둘 수 있어요. 문서 화면에서 만든 PDF도 여기 쌓여요.</p>
      : files.data.map(f => <div key={f.id} className="row ad-file"><span>{ic(f.kind, f.mime)}</span><a className="grow ellip" href={f.url} target="_blank" rel="noreferrer">{f.name}</a>
        <span className="cap">{f.kind}{f.size ? ` · ${Math.max(1, Math.round(f.size / 1024))}KB` : ''} · {md(f.created_at)}</span>
        <button className="iconbtn" aria-label="지우기" onClick={() => confirm(`'${f.name}'을(를) 목록에서 지울까요?` + (f.extra?.storage ? '' : '\n(드라이브에 있는 파일 자체는 남아요)')) && run(() => deleteFile(f))}>×</button></div>)}
  </section>;
}

// ---------- 🏪 대리점: 담당 병원 현황 ----------
function Hosp({ id, acts, P }: { id: string; acts: Activity[]; P: Map<string, Product> }) {
  const accL = useAccounts(), links = useLinkIds(), stq = useStages(), nav = useNavigate(), [f, setF] = useState<'all' | 'iss' | 'late'>('all'), t0 = today();
  const stages = stq.data ?? [];
  const hs = (accL.data ?? []).filter(x => x.dealer_id === id);
  if (accL.isLoading || links.isLoading) return <Skeleton lines={4} />;
  if (!hs.length) return <p className="cap">담당 병원이 없어요. 위 '고치기'에서 담당 병원을 붙여 주세요.</p>;
  const info = hs.map(h => { const iss = acts.filter(x => x.account_id === h.id && x.type === '이슈' && !x.resolved_at), last = acts.filter(x => x.account_id === h.id && !isLog(x)).sort((x, z) => (z.act_date + (z.created_at ?? '')).localeCompare(x.act_date + (x.created_at ?? '')))[0];
    return { h, iss, last, late: iss.some(x => x.next_date && x.next_date < t0), pl: (links.data ?? []).filter(l => l.account_id === h.id) }; });
  const rows = info.filter(r => f === 'all' || (f === 'iss' && r.iss.length) || (f === 'late' && r.late)).sort((x, z) => Number(z.late) - Number(x.late) || z.iss.length - x.iss.length || x.h.name.localeCompare(z.h.name, 'ko'));
  return <>
    <div className="row wrap cap"><b>🏥 {hs.length}곳</b> · 🚨 병원 이슈 <b>{info.reduce((n, r) => n + r.iss.length, 0)}</b>건 · ⏰ 팔로업 지난 병원 <b>{info.filter(r => r.late).length}</b>곳</div>
    <div className="chips">{([['all', '전체'], ['iss', '이슈 있는 곳'], ['late', '팔로업 지남']] as [typeof f, string][]).map(([k, l]) => <button key={k} className={'chip' + (f === k ? ' is-on' : '')} onClick={() => setF(k)}>{l}</button>)}</div>
    {rows.map(({ h, iss, last, pl }) => <section key={h.id} className="card static stack-s">
      <div className="row wrap"><button className="linkish" onClick={() => nav(`/account?id=${h.id}`)}><b>{h.name}</b></button><span className="cap">{h.region}</span></div>
      <div className="chips">{pl.length ? pl.map(l => <Badge key={l.id} tone={stageTone(stages, l.stage ?? '')}>{pName(P.get(l.product_id))} {l.stage}</Badge>) : <span className="cap">연결 품목 없음</span>}</div>
      <div className="cap">📅 다음 컨택 {h.next_date ? <b className={h.next_date < t0 ? 'danger' : ''}>{md(h.next_date)}</b> : '미정'} {h.next_todo} · 🕘 최근 활동 {last ? `${md(last.act_date)} ${last.type} — ${String(last.content ?? '').slice(0, 40)}` : '없음'}</div>
      {iss.map(x => <div key={x.id} className="cap">🚨 {String(x.content ?? '').slice(0, 80)}{x.next_date ? ` · 팔로업 ${md(x.next_date)}` : ''}</div>)}
    </section>)}
  </>;
}

// ---------- 🏷️ 이 거래처로 나간 Lot ----------
function Lots({ id, P }: { id: string; P: Map<string, Product> }) {
  const q = useAccLots(id);
  if (q.isLoading) return <Skeleton lines={4} />;
  if (q.error) return <p className="danger">{err(q.error)}</p>;
  const rs = q.data ?? [];
  if (!rs.length) return <p className="cap">아직 이 거래처로 나간 Lot 기록이 없어요. (ERP 재고 파일을 가져오면 매출 줄에 Lot이 붙어요)</p>;
  return <section className="card static stack-s">
    <div className="cap">Lot {rs.length}개 · 품목 {new Set(rs.map(r => r.productId)).size}개 · 총 {num(rs.reduce((a, r) => a + r.q, 0))}개</div>
    <table className="tbl"><thead><tr><th>Lot</th><th>품목</th><th className="num">수량</th><th>최근 납품</th><th>유효기간</th></tr></thead>
      <tbody>{rs.map(r => <tr key={r.lotId}><td><b>{r.lotNo}</b>{r.via && <span className="cap"> 🏪 대리점 경유</span>}</td><td>{pName(P.get(r.productId))}</td><td className="num">{num(r.q)}{r.n > 1 && <span className="cap"> ({r.n}회)</span>}</td>
        <td>{md(r.last)}</td><td className={r.expiry && r.expiry < today() ? 'danger' : ''}>{r.expiry ? r.expiry.slice(2) : '-'}</td></tr>)}</tbody></table>
    <p className="cap">리콜·회수 때 이 거래처에 어떤 Lot이 몇 개 나갔는지 바로 확인할 수 있어요 · 물류 › Lot 추적에서 Lot 번호로도 찾을 수 있어요</p>
  </section>;
}

// ---------- 📈 단가 이력 + 계약 단가와 다른 매출 ----------
function Prices({ id, P }: { id: string; P: Map<string, Product> }) {
  const ph = useAccPrices(id), links = useAccLinks(id), sales = useAccSales(id);
  if (ph.isLoading || links.isLoading || sales.isLoading) return <Skeleton lines={4} />;
  const lp = new Map((links.data ?? []).map(l => [l.product_id, Number(l.price) || 0])), since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const odd = (sales.data ?? []).filter(s => s.account_id === id && s.s_date >= since && Number(s.qty) > 0 && lp.get(s.product_id ?? '') && Math.abs(Number(s.price) - lp.get(s.product_id ?? '')!) >= 1);
  return <>
    {odd.length > 0 && <section className="card static stack-s"><h3>⚠️ 계약 단가와 다른 매출 <span className="cap">최근 1년 {odd.length}건 · 품목 수정에서 단가를 맞추거나 할인·조정이면 그대로 두세요</span></h3>
      <table className="tbl"><thead><tr><th>일자</th><th>품목</th><th className="num">매출 단가</th><th className="num">계약 단가</th><th className="num">차이</th></tr></thead>
        <tbody>{odd.slice(0, 50).map(s => { const c = lp.get(s.product_id ?? '')!, d = Number(s.price) - c; return <tr key={s.id}><td>{md(s.s_date)}</td><td>{pName(P.get(s.product_id ?? ''))}</td><td className="num">{num(Number(s.price))}</td><td className="num">{num(c)}</td>
          <td className={'num ' + (d < 0 ? 'danger' : '')}>{d > 0 ? '+' : ''}{num(d)}</td></tr>; })}</tbody></table></section>}
    <section className="card static stack-s"><h3>📈 단가 이력 <span className="cap">{ph.data?.length ?? 0}건 · 품목 수정에서 단가를 바꾸면 쌓여요</span></h3>
      {!ph.data?.length ? <p className="cap">아직 단가를 바꾼 기록이 없어요.</p> : <table className="tbl"><thead><tr><th>적용일</th><th>품목</th><th className="num">이전</th><th className="num">새 단가</th><th>사유</th></tr></thead>
        <tbody>{ph.data.map(x => <tr key={x.id}><td>{md(x.effective)}</td><td>{pName(P.get(x.product_id))}</td><td className="num">{x.old_price ? num(Number(x.old_price)) : '미정'}</td><td className="num"><b>{num(Number(x.new_price) || 0)}</b></td><td className="cap">{x.reason}</td></tr>)}</tbody></table>}
    </section>
  </>;
}
