// 🏥 거래처 · 📦 품목 — 목록 · 새로 등록 · 고치기 · 지우기 (지금 앱의 거래처/품목 관리와 같은 규칙)
import { useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAccFull, useProdFull, useLinkIds, saveAccount, deleteAccount, countAccountData, saveGannap, deleteGannap, saveProduct, reorderProducts, productUse, deleteProduct, ACCOUNT_KINDS, PRODUCT_TYPES, type AccFull, type ProdFull } from '../lib/master';
import { Badge, Button, DataTable, Skeleton, Tabs, type Col } from '../components/ui';

const err = (e: unknown) => String((e as Error)?.message ?? e);
const pLabel = (p: ProdFull) => p.spec ? `${p.name} [${p.spec}]` : p.name;
// 고치기 창 (활동 기록 창과 같은 모양)
function Dialog({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  return <div className="overlay" onClick={onClose}><div className="dialog m-dialog" role="dialog" aria-label={String(title)} onClick={e => e.stopPropagation()}>
    <div className="row"><div className="grow">{sub && <div className="cap">{sub}</div>}<h2>{title}</h2></div><Button kind="icon" icon="x" aria-label="닫기" onClick={onClose} /></div>{children}</div></div>;
}
const F = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) => <label className={'field' + (wide ? ' m-wide' : '')}><span>{label}</span>{children}</label>;

export function Master() {
  const [tab, setTab] = useState<'acc' | 'prod'>(() => new URLSearchParams(window.location.search).get('tab') === 'prod' ? 'prod' : 'acc');
  return <div className="stack m-page">
    <div className="row wrap"><h1>거래처 · 품목</h1><span className="grow" /><Tabs value={tab} onChange={setTab} items={[['acc', '거래처'], ['prod', '품목']]} /></div>
    {tab === 'acc' ? <Accounts /> : <Products />}
  </div>;
}

// ================= 거래처 =================
function Accounts() {
  const accs = useAccFull(), prods = useProdFull(), links = useLinkIds(), nav = useNavigate();
  const [q, setQ] = useState(''), [kind, setKind] = useState(''), [sel, setSel] = useState<string | null>(null);
  const loading = accs.isLoading || prods.isLoading || links.isLoading;
  const rows = useMemo(() => {
    if (!accs.data) return [];
    const A = new Map(accs.data.map(a => [a.id, a])), n = new Map<string, number>(); (links.data ?? []).forEach(l => n.set(l.account_id, (n.get(l.account_id) ?? 0) + 1));
    const s = q.trim().toLowerCase();
    return accs.data.filter(a => a.kind !== '간납' && (!kind || a.kind === kind) && (!s || [a.name, a.region, a.contact, a.erp_name].some(v => String(v ?? '').toLowerCase().includes(s))))
      .map(a => ({ a, dealer: a.dealer_id ? A.get(a.dealer_id)?.name ?? '' : '', n: n.get(a.id) ?? 0, hosp: a.kind === '대리점' ? accs.data!.filter(x => x.dealer_id === a.id).length : 0 }))
      .sort((x, y) => x.a.name.localeCompare(y.a.name, 'ko'));
  }, [accs.data, links.data, q, kind]);
  if (loading) return <Skeleton lines={8} />;
  if (accs.error) return <p className="danger">{err(accs.error)}</p>;
  const cols: Col<typeof rows[number]>[] = [
    { key: 'n', label: '거래처', render: r => <><b>{r.a.name}</b>{r.a.erp_name && r.a.erp_name !== r.a.name && <div className="cap">ERP: {r.a.erp_name.split('|')[0]}</div>}</> },
    { key: 'k', label: '구분', width: 80, render: r => <Badge tone={r.a.kind === '대리점' ? 'purple' : 'gray'}>{r.a.kind}</Badge> },
    { key: 'r', label: '지역', render: r => <span className="muted">{r.a.region}</span> },
    { key: 'd', label: '대리점 · 담당', render: r => <span className="muted">{r.a.kind === '대리점' ? (r.hosp ? `담당 병원 ${r.hosp}곳` : '') : r.dealer}</span> },
    { key: 'c', label: '담당자', render: r => <span className="muted">{[r.a.contact, r.a.phone].filter(Boolean).join(' · ')}</span> },
    { key: 'p', label: '품목', num: true, width: 60, render: r => r.n || '' },
    { key: 'e', label: '', width: 56, render: r => <span onClick={e => e.stopPropagation()}><Button kind="ghost" onClick={() => setSel(r.a.id)}>고치기</Button></span> },
  ];
  return <>
    <div className="row wrap filters">
      <input className="input grow" placeholder="이름 · 지역 · 담당자 · ERP 이름 검색" value={q} onChange={e => setQ(e.target.value)} />
      <div className="chips">{[['', '전체'], ...ACCOUNT_KINDS.map(k => [k, k])].map(([k, l]) => <button key={k} className={'chip' + (kind === k ? ' is-on' : '')} onClick={() => setKind(k)}>{l}</button>)}</div>
      <Button kind="primary" icon="plus" onClick={() => setSel('new')}>거래처 등록</Button>
    </div>
    <p className="cap">{rows.length}곳</p>
    <DataTable rows={rows} cols={cols} rowKey={r => r.a.id} selected={sel} onRow={r => nav(`/account?id=${r.a.id}`)} />
    {sel && <AccForm key={sel} id={sel === 'new' ? '' : sel} accs={accs.data!} prods={prods.data ?? []} links={links.data ?? []} onClose={() => setSel(null)} onSaved={id => setSel(id)} />}
  </>;
}

export function AccForm({ id, accs, prods, links, onClose, onSaved }: { id: string; accs: AccFull[]; prods: ProdFull[]; links: { account_id: string; product_id: string; stage: string | null }[]; onClose: () => void; onSaved: (id: string) => void }) {
  const qc = useQueryClient(), a0 = accs.find(x => x.id === id);
  const [f, setF] = useState<Partial<AccFull>>(() => a0 ?? { kind: '직납' });
  const [pids, setPids] = useState<string[]>(() => links.filter(l => l.account_id === id).map(l => l.product_id));
  const [hids, setHids] = useState<string[]>(() => accs.filter(x => x.dealer_id === id).map(x => x.id));
  const [hq, setHq] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const set = (k: keyof AccFull) => (e: { target: { value: string } }) => setF(o => ({ ...o, [k]: e.target.value }));
  const dealers = accs.filter(x => x.kind === '대리점' && x.id !== id).sort((x, y) => x.name.localeCompare(y.name, 'ko'));
  const gannap = accs.filter(x => x.kind === '간납' && x.parent_id === id);
  const refresh = () => Promise.all(['acc-full', 'link-ids', 'accounts', 'links'].map(k => qc.invalidateQueries({ queryKey: [k] })));
  const save = async () => { setBusy(true); setMsg('');
    try { const nid = await saveAccount({ ...f, id: id || undefined, name: f.name ?? '', kind: f.kind ?? '직납', productIds: pids, hospitalIds: f.kind === '대리점' ? hids : undefined }, accs);
      await refresh(); setMsg('✅ 저장했어요'); if (!id) onSaved(nid); } catch (e) { setMsg('❌ ' + err(e)); } setBusy(false); };
  const del = async () => { if (!a0) return; setBusy(true);
    try { const c = await countAccountData(id);
      const what = [c.links && `영업 품목 ${c.links}`, c.acts && `활동 ${c.acts}`, c.sales && `매출 ${c.sales}`, c.quotes && `견적 ${c.quotes}`, c.files && `파일 기록 ${c.files}`].filter(Boolean).join(' · ');
      if (!confirm(`'${a0.name}'을(를) 지울까요?` + (what ? `\n같이 지워져요: ${what}\n(드라이브 파일 자체는 남아요)` : ''))) { setBusy(false); return; }
      await deleteAccount(a0); await refresh(); onClose(); } catch (e) { setMsg('❌ ' + err(e)); setBusy(false); } };
  const hosp = accs.filter(x => x.kind !== '대리점' && x.kind !== '간납');
  const hs = hq.trim() ? hosp.filter(x => x.name.includes(hq.trim()) && !hids.includes(x.id)).slice(0, 8) : [];
  return <Dialog title={id ? a0?.name ?? '' : '새 거래처'} sub={id ? '거래처 고치기' : '거래처 등록'} onClose={onClose}>
    <div className="m-form">
      <F label="구분"><div className="chips">{ACCOUNT_KINDS.map(k => <button key={k} type="button" className={'chip' + (f.kind === k ? ' is-on' : '')} onClick={() => setF(o => ({ ...o, kind: k }))}>{k}</button>)}</div></F>
      <F label="거래처명 *" wide><input className="input" value={f.name ?? ''} onChange={set('name')} autoFocus={!id} /></F>
      <F label="지역"><input className="input" value={f.region ?? ''} onChange={set('region')} placeholder="서울 강남구" /></F>
      <F label="주소"><input className="input" value={f.addr ?? ''} onChange={set('addr')} /></F>
      <F label="담당자"><input className="input" value={f.contact ?? ''} onChange={set('contact')} /></F>
      <F label="직함"><input className="input" value={f.title ?? ''} onChange={set('title')} /></F>
      <F label="전화"><input className="input" inputMode="tel" value={f.phone ?? ''} onChange={set('phone')} /></F>
      <F label="이메일"><input className="input" inputMode="email" value={f.email ?? ''} onChange={set('email')} /></F>
      {f.kind !== '대리점' && <F label="담당 대리점" wide><select className="input" value={f.dealer_id ?? ''} onChange={set('dealer_id')}><option value="">직접 (대리점 없음)</option>{dealers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></F>}
      <F label="ERP 이름 (이카운트 거래처명 · 여러 개면 | 로)" wide><input className="input" value={f.erp_name ?? ''} onChange={set('erp_name')} placeholder={f.name ?? ''} /></F>
      <F label="메모" wide><textarea className="input" rows={3} value={f.memo ?? ''} onChange={set('memo')} /></F>
      {f.kind === '대리점' && <F label={`담당 병원 (${hids.length})`} wide><div className="stack m-gap">
        <div className="chips">{hids.map(h => <button key={h} type="button" className="chip is-on" onClick={() => setHids(x => x.filter(y => y !== h))}>{accs.find(a => a.id === h)?.name} ×</button>)}</div>
        <input className="input" placeholder="병원 이름으로 찾아 붙이기" value={hq} onChange={e => setHq(e.target.value)} />
        {hs.length > 0 && <div className="chips">{hs.map(h => <button key={h.id} type="button" className="chip" onClick={() => { setHids(x => [...x, h.id]); setHq(''); }}>＋ {h.name}{h.dealer_id ? ' (다른 대리점)' : ''}</button>)}</div>}
      </div></F>}
      <F label={`영업 품목 (${pids.length})`} wide><div className="chips">{prods.filter(p => p.active || pids.includes(p.id)).map(p => <button key={p.id} type="button" className={'chip' + (pids.includes(p.id) ? ' is-on' : '')}
        onClick={() => setPids(x => x.includes(p.id) ? x.filter(y => y !== p.id) : [...x, p.id])}>{p.type === '대분류' ? '📁 ' : ''}{p.short || pLabel(p)}</button>)}</div>
        <span className="cap">새로 붙인 품목은 첫 영업 단계로 들어가요. 빼면 그 품목의 단계 기록이 지워져요.</span></F>
    </div>
    <div className="row wrap m-foot">{msg && <span className={msg.startsWith('✅') ? 'cap' : 'danger'}>{msg}</span>}<span className="grow" />
      {id && <Button kind="ghost" disabled={busy} onClick={del}>지우기</Button>}<Button kind="primary" disabled={busy || !String(f.name ?? '').trim()} onClick={save}>{busy ? '저장 중…' : '저장'}</Button></div>
    {id && f.kind !== '대리점' && <Gannap hospitalId={id} list={gannap} />}
  </Dialog>;
}

function Gannap({ hospitalId, list }: { hospitalId: string; list: AccFull[] }) {
  const qc = useQueryClient(), [name, setName] = useState(''), [erp, setErp] = useState(''), [msg, setMsg] = useState('');
  const run = async (fn: () => Promise<unknown>) => { setMsg(''); try { await fn(); await qc.invalidateQueries({ queryKey: ['acc-full'] }); } catch (e) { setMsg('❌ ' + err(e)); } };
  return <div className="m-sub stack">
    <h3>간납업체 <span className="cap">이 병원 대신 사는 업체 — ERP 매출이 이 병원 매출로 들어가요</span></h3>
    {list.map(g => <div key={g.id} className="row"><span className="grow">{g.name}{g.erp_name && g.erp_name !== g.name ? <span className="cap"> · ERP {g.erp_name}</span> : null}</span>
      <button className="iconbtn" aria-label="지우기" onClick={() => confirm(`간납업체 '${g.name}'을(를) 지울까요?`) && run(() => deleteGannap(g.id))}>×</button></div>)}
    <div className="row wrap"><input className="input grow" placeholder="간납업체 이름" value={name} onChange={e => setName(e.target.value)} /><input className="input grow" placeholder="ERP 이름 (다르면)" value={erp} onChange={e => setErp(e.target.value)} />
      <Button disabled={!name.trim()} onClick={() => run(async () => { await saveGannap(hospitalId, { name, erp_name: erp }); setName(''); setErp(''); })}>추가</Button></div>
    {msg && <span className="danger">{msg}</span>}
  </div>;
}

// ================= 품목 =================
function Products() {
  const prods = useProdFull(), qc = useQueryClient();
  const [sel, setSel] = useState<string | null>(null), [off, setOff] = useState(false), [busy, setBusy] = useState(false);
  if (prods.isLoading) return <Skeleton lines={8} />;
  if (prods.error) return <p className="danger">{err(prods.error)}</p>;
  const list = prods.data!, groups = list.filter(p => p.type === '대분류');
  // 보기 순서: 대분류 → 그 소속 품목 → (대분류 없는 품목)
  const ordered: ProdFull[] = [];
  groups.forEach(g => { ordered.push(g); ordered.push(...list.filter(p => p.type !== '대분류' && p.grp === g.name)); });
  ordered.push(...list.filter(p => p.type !== '대분류' && !groups.some(g => g.name === p.grp)));
  const shown = ordered.filter(p => off || p.active);
  const move = async (p: ProdFull, d: number) => {   // 같은 대분류 안에서 (대분류끼리는 대분류끼리) 한 칸 이동
    const peers = p.type === '대분류' ? groups : list.filter(x => x.type !== '대분류' && (x.grp ?? '') === (p.grp ?? '')), i = peers.indexOf(p), j = i + d;
    if (j < 0 || j >= peers.length) return; setBusy(true);
    const ids = list.map(x => x.id), a = ids.indexOf(p.id), b = ids.indexOf(peers[j].id); [ids[a], ids[b]] = [ids[b], ids[a]];
    try { await reorderProducts(ids); await qc.invalidateQueries({ queryKey: ['prod-full'] }); await qc.invalidateQueries({ queryKey: ['products'] }); } finally { setBusy(false); } };
  const cols: Col<ProdFull>[] = [
    { key: 'o', label: '', width: 56, render: p => <span className="set-ord" onClick={e => e.stopPropagation()}><button className="iconbtn" aria-label="위로" disabled={busy} onClick={() => move(p, -1)}>↑</button><button className="iconbtn" aria-label="아래로" disabled={busy} onClick={() => move(p, 1)}>↓</button></span> },
    { key: 'n', label: '품목', render: p => p.type === '대분류' ? <b>📁 {p.name}</b> : <span className={p.grp ? 'm-indent' : ''}><b>{p.name}</b>{p.spec && <span className="muted"> [{p.spec}]</span>}{!p.active && <> <Badge tone="gray">안 씀</Badge></>}</span> },
    { key: 't', label: '종류', width: 80, render: p => p.type === '대분류' ? '' : <Badge tone={p.type === '장비' ? 'blue' : p.type === '소모품' ? 'green' : 'gray'}>{p.type}</Badge> },
    { key: 's', label: '줄임말', render: p => <span className="muted">{p.short}</span> },
    { key: 'u', label: '단위', width: 60, render: p => <span className="muted">{p.unit}</span> },
    { key: 'c', label: '매입가', num: true, render: p => p.cur === 'USD' ? `$${p.cost_fx ?? 0}` : p.cost ? Number(p.cost).toLocaleString() : '' },
    { key: 'f', label: '안전재고', num: true, width: 70, render: p => p.safety ?? '' },
  ];
  return <>
    <div className="row wrap filters"><label className="row cap"><input type="checkbox" checked={off} onChange={e => setOff(e.target.checked)} /> 안 쓰는 품목도</label><span className="grow" />
      <Button onClick={() => setSel('new:대분류')}>대분류 추가</Button><Button kind="primary" icon="plus" onClick={() => setSel('new')}>품목 등록</Button></div>
    <DataTable rows={shown} cols={cols} rowKey={p => p.id} selected={sel} onRow={p => setSel(p.id)} />
    {sel && <ProdForm key={sel} id={sel.startsWith('new') ? '' : sel} group={sel === 'new:대분류'} list={list} onClose={() => setSel(null)} onSaved={id => setSel(id)} />}
  </>;
}

function ProdForm({ id, group, list, onClose, onSaved }: { id: string; group: boolean; list: ProdFull[]; onClose: () => void; onSaved: (id: string) => void }) {
  const qc = useQueryClient(), p0 = list.find(x => x.id === id);
  const [f, setF] = useState<Partial<ProdFull>>(() => p0 ?? { type: group ? '대분류' : '소모품', active: true, unit: 'EA' });
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const set = (k: keyof ProdFull) => (e: { target: { value: string } }) => setF(o => ({ ...o, [k]: e.target.value }));
  const isG = f.type === '대분류', groups = list.filter(x => x.type === '대분류' && x.id !== id);
  const refresh = () => Promise.all(['prod-full', 'products', 'logi'].map(k => qc.invalidateQueries({ queryKey: [k] })));
  const save = async () => { setBusy(true); setMsg('');
    try { const nid = await saveProduct({ ...f, id: id || undefined, name: f.name ?? '' }, list); await refresh(); setMsg('✅ 저장했어요'); if (!id) onSaved(nid); } catch (e) { setMsg('❌ ' + err(e)); } setBusy(false); };
  const del = async () => { if (!p0) return; setBusy(true);
    try { const n = await productUse(id);
      if (n) { setMsg(`이 품목은 영업·매출·재고 기록 ${n}건에 쓰이고 있어 못 지워요. '안 씀'으로 바꿔 주세요.`); setBusy(false); return; }
      if (isG && list.some(x => x.grp === p0.name)) { setMsg('소속 품목이 있는 대분류는 못 지워요. 먼저 소속을 옮겨 주세요.'); setBusy(false); return; }
      if (!confirm(`'${p0.name}'을(를) 지울까요?`)) { setBusy(false); return; }
      await deleteProduct(id); await refresh(); onClose(); } catch (e) { setMsg('❌ ' + err(e)); setBusy(false); } };
  return <Dialog title={id ? pLabel(p0!) : isG ? '새 대분류' : '새 품목'} sub={isG ? '대분류 — 여러 품목을 묶어 영업 단계를 관리' : '품목'} onClose={onClose}>
    <div className="m-form">
      {!group && <F label="종류" wide><div className="chips">{PRODUCT_TYPES.filter(t => t !== '대분류' || !id || p0?.type === '대분류').map(t => <button key={t} type="button" className={'chip' + (f.type === t ? ' is-on' : '')} onClick={() => setF(o => ({ ...o, type: t }))}>{t}</button>)}</div></F>}
      <F label={isG ? '대분류 이름 *' : '품목명 *'} wide><input className="input" value={f.name ?? ''} onChange={set('name')} autoFocus={!id} /></F>
      {!isG && <>
        <F label="규격 (모델 번호)"><input className="input" value={f.spec ?? ''} onChange={set('spec')} placeholder="07-601" /></F>
        <F label="대분류"><select className="input" value={f.grp ?? ''} onChange={set('grp')}><option value="">없음</option>{groups.map(g => <option key={g.id} value={g.name}>{g.name}</option>)}</select></F>
        <F label="줄임말 (화면·캘린더에 짧게)"><input className="input" value={f.short ?? ''} onChange={set('short')} /></F>
        <F label="단위"><input className="input" value={f.unit ?? ''} onChange={set('unit')} placeholder="EA" /></F>
        <F label="매입 통화"><div className="chips">{[['', '원화'], ['USD', '달러']].map(([v, l]) => <button key={v} type="button" className={'chip' + ((f.cur ?? '') === v ? ' is-on' : '')} onClick={() => setF(o => ({ ...o, cur: v || null }))}>{l}</button>)}</div></F>
        {f.cur === 'USD' ? <F label="매입가 ($)"><input className="input" inputMode="decimal" value={f.cost_fx ?? ''} onChange={set('cost_fx')} /></F>
          : <F label="매입가 (원)"><input className="input" inputMode="numeric" value={f.cost ?? ''} onChange={set('cost')} /></F>}
        <F label="안전 재고 (이보다 적으면 알림)"><input className="input" inputMode="numeric" value={f.safety ?? ''} onChange={set('safety')} /></F>
        <F label="GTIN (바코드)"><input className="input" inputMode="numeric" value={f.gtin ?? ''} onChange={set('gtin')} /></F>
        <F label="마진 구분"><select className="input" value={f.margin ?? ''} onChange={set('margin')}><option value="">보통</option><option>무상입고</option><option>무상제공</option></select></F>
        <F label="문서에 쓰는 이름 (견적서 등)"><input className="input" value={f.doc_name ?? ''} onChange={set('doc_name')} placeholder={pLabel({ ...f, name: f.name ?? '' } as ProdFull)} /></F>
        <F label="ERP 이름 (비우면 '품목명 [규격]')" wide><input className="input" value={f.erp_name ?? ''} onChange={set('erp_name')} /></F>
      </>}
      {isG && <F label="다른 경로 판매" wide><div className="chips">{[['', '없음'], ['있음', '있음']].map(([v, l]) => <button key={v} type="button" className={'chip' + ((f.other_ch ?? '') === v ? ' is-on' : '')} onClick={() => setF(o => ({ ...o, other_ch: v || null }))}>{l}</button>)}</div></F>}
      <F label="메모" wide><textarea className="input" rows={2} value={f.note ?? ''} onChange={set('note')} /></F>
      <label className="row cap m-wide"><input type="checkbox" checked={f.active !== false} onChange={e => setF(o => ({ ...o, active: e.target.checked }))} /> 쓰는 품목 (끄면 선택 목록에서 숨겨요)</label>
    </div>
    <div className="row wrap m-foot">{msg && <span className={msg.startsWith('✅') ? 'cap' : 'danger'}>{msg}</span>}<span className="grow" />
      {id && <Button kind="ghost" disabled={busy} onClick={del}>지우기</Button>}<Button kind="primary" disabled={busy || !String(f.name ?? '').trim()} onClick={save}>{busy ? '저장 중…' : '저장'}</Button></div>
  </Dialog>;
}
