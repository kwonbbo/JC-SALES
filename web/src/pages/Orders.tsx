// 📦 발주(출고) · 🚚 입고 — 목록 · 등록 · 상태 바꾸기(완료 = 재고 자동 반영) · 출고 완료 → 매출 등록
import { useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAccounts, useLinks, useProducts, type Product } from '../lib/data';
import { dday, md, num, today, won } from '../lib/format';
import { useOrders, useInbounds, useLotsAll, saveOrder, deleteOrder, saveInbound, deleteInbound, addSalesFromOrder, ordItems, ORDER_ST, ORDER_DONE, IN_ST, IN_DONE, type Order, type Inbound, type OItem } from '../lib/orders';
import { useProdFull } from '../lib/master';
import { Badge, Button, DataTable, Skeleton, Tabs, type Col } from '../components/ui';

const err = (e: unknown) => String((e as Error)?.message ?? e);
const pn = (p?: Product) => p ? (p.short || p.name) : '?';
const F = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) => <label className={'field' + (wide ? ' m-wide' : '')}><span>{label}</span>{children}</label>;
function Dialog({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  return <div className="overlay" onClick={onClose}><div className="dialog m-dialog" role="dialog" onClick={e => e.stopPropagation()}>
    <div className="row"><h2 className="grow">{title}</h2><Button kind="icon" icon="x" aria-label="닫기" onClick={onClose} /></div>{children}</div></div>;
}
const Due = ({ d, done }: { d: string | null; done: boolean }) => { if (!d) return <span className="faint">—</span>; const n = dday(d);
  return done ? <span className="muted">{md(d)}</span> : <Badge tone={n < 0 ? 'red' : n <= 3 ? 'yellow' : 'gray'}>{md(d)} {n < 0 ? `· ${-n}일 지남` : n === 0 ? '· 오늘' : `· D-${n}`}</Badge>; };
type View = 'open' | 'done' | 'all';

export function Orders() {
  const [tab, setTab] = useState<'out' | 'in'>(() => new URLSearchParams(window.location.search).get('tab') === 'in' ? 'in' : 'out');
  return <div className="stack m-page">
    <div className="row wrap"><h1>발주 · 입고</h1><span className="grow" /><Tabs value={tab} onChange={setTab} items={[['out', '발주 (출고)'], ['in', '입고']]} /></div>
    {tab === 'out' ? <OrderList /> : <InboundList />}
  </div>;
}

// ================= 발주 =================
function OrderList() {
  const os = useOrders(), accs = useAccounts(), prods = useProducts();
  const [view, setView] = useState<View>('open'), [q, setQ] = useState(''), [sel, setSel] = useState<string | null>(null);
  const A = useMemo(() => new Map((accs.data ?? []).map(a => [a.id, a])), [accs.data]), P = useMemo(() => new Map((prods.data ?? []).map(p => [p.id, p])), [prods.data]);
  if (os.isLoading || accs.isLoading || prods.isLoading) return <Skeleton lines={8} />;
  if (os.error) return <p className="danger">{err(os.error)}</p>;
  const s = q.trim();
  const list = os.data!.filter(o => (view === 'all' || (view === 'done') === (o.status === ORDER_DONE)) && (!s || (A.get(o.account_id ?? '')?.name ?? '').includes(s) || (o.memo ?? '').includes(s)))
    .sort((a, b) => view === 'open' ? String(a.due || '9999').localeCompare(String(b.due || '9999')) : String(b.o_date).localeCompare(String(a.o_date)));
  const cnt = (st: string) => os.data!.filter(o => o.status === st).length;
  const cols: Col<Order>[] = [
    { key: 'd', label: '접수', width: 70, render: o => <span className="muted">{md(o.o_date)}</span> },
    { key: 'a', label: '거래처', render: o => <b>{A.get(o.account_id ?? '')?.name ?? '?'}</b> },
    { key: 'i', label: '품목', render: o => ordItems(o).map(i => `${pn(P.get(i.productId))}${i.qty ? ' × ' + i.qty : ''}${i.lot ? ` (${i.lot})` : ''}`).join(', ') },
    { key: 'u', label: '납기', render: o => <Due d={o.due} done={o.status === ORDER_DONE} /> },
    { key: 's', label: '상태', width: 90, render: o => <Badge tone={o.status === ORDER_DONE ? 'green' : o.status === '출고대기' ? 'blue' : 'yellow'}>{o.status}</Badge> },
  ];
  return <>
    <div className="row wrap filters">
      <div className="chips">{([['open', `진행 중 ${cnt('접수') + cnt('출고대기')}`], ['done', `출고 완료 ${cnt(ORDER_DONE)}`], ['all', '전체']] as [View, string][]).map(([k, l]) => <button key={k} className={'chip' + (view === k ? ' is-on' : '')} onClick={() => setView(k)}>{l}</button>)}</div>
      <input className="input grow" placeholder="거래처 · 메모 검색" value={q} onChange={e => setQ(e.target.value)} />
      <Button kind="primary" icon="plus" onClick={() => setSel('new')}>발주 등록</Button>
    </div>
    <DataTable rows={list.slice(0, 300)} cols={cols} rowKey={o => o.id} selected={sel} onRow={o => setSel(o.id)} empty={view === 'open' ? '진행 중인 발주가 없어요.' : undefined} />
    {sel && <OrderForm key={sel} o={os.data!.find(o => o.id === sel)} onClose={() => setSel(null)} onSaved={setSel} />}
  </>;
}

function OrderForm({ o, onClose, onSaved }: { o?: Order; onClose: () => void; onSaved: (id: string) => void }) {
  const qc = useQueryClient(), accs = useAccounts(), prods = useProducts(), lots = useLotsAll(), links = useLinks();
  const [acc, setAcc] = useState(o?.account_id ?? ''), [aq, setAq] = useState(''), [date, setDate] = useState(o?.o_date ?? today()), [due, setDue] = useState(o?.due ?? ''), [memo, setMemo] = useState(o?.memo ?? '');
  const [items, setItems] = useState<OItem[]>(() => o ? ordItems(o).map(i => ({ ...i })) : [{ productId: '', qty: '' }]);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [sale, setSale] = useState(false);
  const plist = (prods.data ?? []).filter(p => p.type !== '대분류' && p.active !== false);
  const accList = (accs.data ?? []).filter(a => a.kind !== '간납'), aName = accList.find(a => a.id === acc)?.name ?? '';
  const hits = aq.trim() ? accList.filter(a => a.name.includes(aq.trim())).slice(0, 8) : [];
  const refresh = () => Promise.all(['orders', 'logi', 'lots-all', 'ledger-at', 'sales'].map(k => qc.invalidateQueries({ queryKey: [k] })));
  const run = async (status?: string) => { setBusy(true); setMsg('');
    try { const r = await saveOrder({ id: o?.id, account_id: acc, o_date: date, due, memo, items, ...(status ? { status } : {}) }, o);
      await refresh(); setMsg('✅ 저장했어요' + (status === ORDER_DONE ? ' · 재고에서 뺐어요' : o?.status === ORDER_DONE && status ? ' · 재고를 되돌렸어요' : '') + (r.cal ? ` (캘린더는 못 넣음: ${r.cal})` : ''));
      if (!o) onSaved(r.id); else if (status === ORDER_DONE) setSale(true); } catch (e) { setMsg('❌ ' + err(e)); } setBusy(false); };
  const del = async () => { if (!o || !confirm('이 발주를 지울까요?')) return; setBusy(true); try { await deleteOrder(o); await refresh(); onClose(); } catch (e) { setMsg('❌ ' + err(e)); setBusy(false); } };
  const done = o?.status === ORDER_DONE, next = !o ? '' : o.status === '접수' ? '출고대기' : o.status === '출고대기' ? ORDER_DONE : '';
  const setI = (i: number, k: keyof OItem, v: string) => setItems(x => x.map((y, j) => j === i ? { ...y, [k]: v, ...(k === 'productId' ? { lot: '' } : {}) } : y));
  return <Dialog title={o ? `발주 · ${aName}` : '새 발주'} onClose={onClose}>
    {o && <div className="chips">{ORDER_ST.map(st => <button key={st} className={'chip' + (o.status === st ? ' is-on' : '')} disabled={busy || o.status === st}
      onClick={() => (st !== ORDER_DONE && !done) || confirm(st === ORDER_DONE ? '출고 완료로 바꾸면 재고에서 빠져요. 바꿀까요?' : '출고 완료를 되돌리면 뺐던 재고가 Lot까지 그대로 돌아와요. 되돌릴까요?') ? run(st) : null}>{st}</button>)}</div>}
    <div className="m-form">
      <F label="거래처 *" wide>{acc ? <div className="row"><b className="grow">{aName}</b>{!done && <Button kind="ghost" onClick={() => setAcc('')}>바꾸기</Button>}</div>
        : <><input className="input" placeholder="거래처 이름으로 찾기" value={aq} onChange={e => setAq(e.target.value)} autoFocus />
          {hits.length > 0 && <div className="chips">{hits.map(a => <button key={a.id} className="chip" onClick={() => { setAcc(a.id); setAq(''); }}>{a.name}</button>)}</div>}</>}</F>
      <F label="접수일"><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></F>
      <F label="납기 (캘린더에 '납품' 일정으로)"><input className="input" type="date" value={due} onChange={e => setDue(e.target.value)} /></F>
      <F label="품목 · 수량 · Lot (비우면 유효기간 빠른 것부터)" wide><div className="stack m-gap">{items.map((it, i) => {
        const ls = (lots.data ?? []).filter(l => l.product_id === it.productId && Number(l.qty) > 0).sort((a, b) => String(a.expiry || '9999').localeCompare(String(b.expiry || '9999')));
        return <div key={i} className="o-item">
          <select className="input" value={it.productId} disabled={done} onChange={e => setI(i, 'productId', e.target.value)}><option value="">품목</option>{plist.map(p => <option key={p.id} value={p.id}>{pn(p)}{p.spec ? ` [${p.spec}]` : ''}</option>)}</select>
          <input className="input" inputMode="numeric" placeholder="수량" value={it.qty} disabled={done} onChange={e => setI(i, 'qty', e.target.value)} />
          <select className="input" value={it.lot ?? ''} disabled={done || !it.productId} onChange={e => setI(i, 'lot', e.target.value)}><option value="">Lot 자동</option>{ls.map(l => <option key={l.id} value={l.lot_no}>{l.lot_no} · {num(Number(l.qty))}개{l.expiry ? ' · ~' + l.expiry.slice(2, 10) : ''}</option>)}</select>
          {!done && <button className="iconbtn" aria-label="빼기" onClick={() => setItems(x => x.length > 1 ? x.filter((_, j) => j !== i) : [{ productId: '', qty: '' }])}>×</button>}
        </div>; })}
        {!done && <Button kind="ghost" icon="plus" onClick={() => setItems(x => [...x, { productId: '', qty: '' }])}>품목 추가</Button>}</div></F>
      <F label="메모" wide><textarea className="input" rows={2} value={memo} onChange={e => setMemo(e.target.value)} /></F>
    </div>
    {sale && o && <SaleFromOrder o={o} links={(links.data ?? []).filter(l => l.account_id === o.account_id)} onDone={m => { setSale(false); setMsg(m); }} />}
    <div className="row wrap m-foot">{msg && <span className={msg.startsWith('✅') ? 'cap' : 'danger'}>{msg}</span>}<span className="grow" />
      {o && !done && <Button kind="ghost" disabled={busy} onClick={del}>지우기</Button>}
      {done && !sale && <Button onClick={() => setSale(true)}>매출 등록</Button>}
      {next && <Button disabled={busy} onClick={() => next !== ORDER_DONE || confirm('출고 완료로 바꾸면 재고에서 빠져요. 바꿀까요?') ? run(next) : null}>→ {next}</Button>}
      <Button kind="primary" disabled={busy || !acc || !items.some(i => i.productId)} onClick={() => run()}>{busy ? '저장 중…' : '저장'}</Button></div>
  </Dialog>;
}

function SaleFromOrder({ o, links, onDone }: { o: Order; links: { product_id: string | null; price: number | null }[]; onDone: (m: string) => void }) {
  const qc = useQueryClient(), prods = useProducts(), P = new Map((prods.data ?? []).map(p => [p.id, p]));
  const [date, setDate] = useState(o.done_at?.slice(0, 10) || today()), [busy, setBusy] = useState(false);
  const [rows, setRows] = useState(() => ordItems(o).map(i => ({ productId: i.productId, qty: String(i.qty || ''), price: String(links.find(l => l.product_id === i.productId)?.price ?? '') })));
  const tot = rows.reduce((a, r) => a + (Number(r.qty) || 0) * (Number(r.price) || 0), 0);
  const go = async () => { setBusy(true); try { const n = await addSalesFromOrder(o, date, rows.map(r => ({ productId: r.productId, qty: Number(r.qty) || 0, price: Number(String(r.price).replace(/,/g, '')) || 0 })));
    await qc.invalidateQueries({ queryKey: ['sales'] }); onDone(`✅ 매출 ${n}줄 등록했어요 (${won(tot)})`); } catch (e) { onDone('❌ ' + err(e)); } setBusy(false); };
  return <div className="m-sub stack"><h3>💰 매출 등록 <span className="cap">ERP에서 같은 매출을 가져오면 두 번 잡혀요 — ERP를 안 쓰는 건만</span></h3>
    <div className="row"><span className="cap">매출일</span><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
    {rows.map((r, i) => <div key={i} className="o-item s"><span>{pn(P.get(r.productId))}</span>
      <input className="input" inputMode="numeric" value={r.qty} onChange={e => setRows(x => x.map((y, j) => j === i ? { ...y, qty: e.target.value } : y))} />
      <input className="input" inputMode="numeric" placeholder="단가" value={r.price} onChange={e => setRows(x => x.map((y, j) => j === i ? { ...y, price: e.target.value } : y))} /></div>)}
    <div className="row"><span className="cap grow">합계 {won(tot)}</span><Button kind="ghost" onClick={() => onDone('')}>안 함</Button><Button kind="primary" disabled={busy} onClick={go}>매출 넣기</Button></div></div>;
}

// ================= 입고 =================
function InboundList() {
  const ib = useInbounds(), prods = useProducts();
  const [view, setView] = useState<View>('open'), [sel, setSel] = useState<string | null>(null);
  const P = useMemo(() => new Map((prods.data ?? []).map(p => [p.id, p])), [prods.data]);
  if (ib.isLoading || prods.isLoading) return <Skeleton lines={8} />;
  if (ib.error) return <p className="danger">{err(ib.error)}</p>;
  const list = ib.data!.filter(o => view === 'all' || (view === 'done') === (o.status === IN_DONE))
    .sort((a, b) => view === 'open' ? String(a.eta || '9999').localeCompare(String(b.eta || '9999')) : String(b.eta).localeCompare(String(a.eta)));
  const cnt = (d: boolean) => ib.data!.filter(o => (o.status === IN_DONE) === d).length;
  const cols: Col<Inbound>[] = [
    { key: 'e', label: '입고 예정', render: o => <Due d={o.eta} done={o.status === IN_DONE} /> },
    { key: 'v', label: '공급처', render: o => <b>{o.vendor || '—'}</b> },
    { key: 'i', label: '품목', render: o => (o.items ?? []).map(i => `${pn(P.get(i.productId))} × ${i.qty}${i.lot ? ` (${i.lot})` : ''}`).join(', ') },
    { key: 'a', label: '금액', num: true, render: o => o.amount ? won(Number(o.amount)) : '' },
    { key: 's', label: '상태', width: 90, render: o => <Badge tone={o.status === IN_DONE ? 'green' : 'blue'}>{o.status}</Badge> },
  ];
  return <>
    <div className="row wrap filters">
      <div className="chips">{([['open', `입고 대기 ${cnt(false)}`], ['done', `입고 완료 ${cnt(true)}`], ['all', '전체']] as [View, string][]).map(([k, l]) => <button key={k} className={'chip' + (view === k ? ' is-on' : '')} onClick={() => setView(k)}>{l}</button>)}</div>
      <span className="grow" /><Button onClick={() => setSel('now')}>바로 입고</Button><Button kind="primary" icon="plus" onClick={() => setSel('new')}>입고 예정 등록</Button>
    </div>
    <DataTable rows={list.slice(0, 300)} cols={cols} rowKey={o => o.id} selected={sel} onRow={o => setSel(o.id)} empty={view === 'open' ? '기다리는 입고가 없어요.' : undefined} />
    {sel && <InboundForm key={sel} now={sel === 'now'} o={ib.data!.find(o => o.id === sel)} vendors={[...new Set(ib.data!.map(o => o.vendor).filter(Boolean) as string[])]} onClose={() => setSel(null)} onSaved={setSel} />}
  </>;
}

type IRow = { productId: string; qty: string; price: string; lot: string; expiry: string };
function InboundForm({ o, now, vendors, onClose, onSaved }: { o?: Inbound; now?: boolean; vendors: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  const qc = useQueryClient(), prods = useProducts();
  const [eta, setEta] = useState(o?.eta ?? (now ? today() : '')), [vendor, setVendor] = useState(o?.vendor ?? ''), [memo, setMemo] = useState(o?.memo ?? '');
  const [items, setItems] = useState<IRow[]>(() => (o?.items ?? []).map(i => ({ productId: i.productId, qty: String(i.qty || ''), price: String(i.price ?? ''), lot: i.lot ?? '', expiry: i.expiry ?? '' })).concat(o ? [] : [{ productId: '', qty: '', price: '', lot: '', expiry: '' }]));
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const plist = (prods.data ?? []).filter(p => p.type !== '대분류' && p.active !== false), done = o?.status === IN_DONE;
  const pf = useProdFull(), cost = (pid: string) => Number(pf.data?.find(p => p.id === pid)?.cost) || 0;
  const refresh = () => Promise.all(['inbounds', 'logi', 'lots-all', 'ledger-at'].map(k => qc.invalidateQueries({ queryKey: [k] })));
  const run = async (status?: string) => { setBusy(true); setMsg('');
    try { const r = await saveInbound({ id: o?.id, eta, vendor, memo, items, ...(status ? { status } : {}) }, o, cost);
      await refresh(); setMsg('✅ 저장했어요' + (status === IN_DONE ? ' · 재고에 더했어요' : done && status ? ' · 재고를 되돌렸어요' : '') + (r.cal ? ` (캘린더는 못 넣음: ${r.cal})` : '')); if (!o && status === IN_DONE) onClose(); else if (!o) onSaved(r.id); } catch (e) { setMsg('❌ ' + err(e)); } setBusy(false); };
  const del = async () => { if (!o || !confirm('이 입고 예정을 지울까요?')) return; setBusy(true); try { await deleteInbound(o); await refresh(); onClose(); } catch (e) { setMsg('❌ ' + err(e)); setBusy(false); } };
  const setI = (i: number, k: keyof IRow, v: string) => setItems(x => x.map((y, j) => j === i ? { ...y, [k]: v } : y));
  const tot = items.reduce((a, i) => a + (Number(i.qty) || 0) * (Number(i.price) || 0), 0);
  return <Dialog title={o ? `입고 · ${o.vendor || md(o.eta)}` : now ? '바로 입고 (지금 들어온 물건)' : '새 입고 예정'} onClose={onClose}>
    {o && <div className="chips">{IN_ST.map(st => <button key={st} className={'chip' + (o.status === st ? ' is-on' : '')} disabled={busy || o.status === st}
      onClick={() => confirm(st === IN_DONE ? '입고 완료로 바꾸면 재고에 더해져요 (Lot·유효기간 포함). 바꿀까요?' : '입고 완료를 되돌리면 더했던 재고가 빠져요. 되돌릴까요?') ? run(st) : null}>{st}</button>)}</div>}
    <div className="m-form">
      <F label={now ? '입고일 *' : '입고 예정일 *'}><input className="input" type="date" value={eta} onChange={e => setEta(e.target.value)} /></F>
      <F label="공급처"><input className="input" list="ib-vendors" value={vendor} onChange={e => setVendor(e.target.value)} /><datalist id="ib-vendors">{vendors.map(v => <option key={v} value={v} />)}</datalist></F>
      <F label="품목 · 수량 · 단가 · Lot · 유효기간" wide><div className="stack m-gap">{items.map((it, i) => <div key={i} className="o-item i">
        <select className="input" value={it.productId} disabled={done} onChange={e => setI(i, 'productId', e.target.value)}><option value="">품목</option>{plist.map(p => <option key={p.id} value={p.id}>{pn(p)}{p.spec ? ` [${p.spec}]` : ''}</option>)}</select>
        <input className="input" inputMode="numeric" placeholder="수량" value={it.qty} disabled={done} onChange={e => setI(i, 'qty', e.target.value)} />
        <input className="input" inputMode="numeric" placeholder="단가 (비우면 매입가)" value={it.price} disabled={done} onChange={e => setI(i, 'price', e.target.value)} />
        <input className="input" placeholder="Lot" value={it.lot} disabled={done} onChange={e => setI(i, 'lot', e.target.value)} />
        <input className="input" type="date" title="유효기간" value={it.expiry} disabled={done} onChange={e => setI(i, 'expiry', e.target.value)} />
        {!done && <button className="iconbtn" aria-label="빼기" onClick={() => setItems(x => x.filter((_, j) => j !== i))}>×</button>}</div>)}
        {!done && <Button kind="ghost" icon="plus" onClick={() => setItems(x => [...x, { productId: '', qty: '', price: '', lot: '', expiry: '' }])}>품목 추가</Button>}
        {tot > 0 && <span className="cap">합계 {won(tot)}</span>}</div></F>
      <F label="메모" wide><textarea className="input" rows={2} value={memo} onChange={e => setMemo(e.target.value)} /></F>
    </div>
    <div className="row wrap m-foot">{msg && <span className={msg.startsWith('✅') ? 'cap' : 'danger'}>{msg}</span>}<span className="grow" />
      {o && !done && <Button kind="ghost" disabled={busy} onClick={del}>지우기</Button>}
      {o && !done && <Button disabled={busy} onClick={() => confirm('입고 완료로 바꾸면 재고에 더해져요. 바꿀까요?') ? run(IN_DONE) : null}>→ 입고 완료</Button>}
      {!o && !now && <Button disabled={busy || !eta || !items.some(i => i.productId)} onClick={() => run(IN_DONE)}>바로 입고 완료</Button>}
      {now && !o ? <Button kind="primary" disabled={busy || !eta || !items.some(i => i.productId)} onClick={() => run(IN_DONE)}>{busy ? '저장 중…' : '입고 완료 (재고에 더하기)'}</Button>
        : <Button kind="primary" disabled={busy || !eta || !items.some(i => i.productId)} onClick={() => run()}>{busy ? '저장 중…' : '저장'}</Button>}</div>
  </Dialog>;
}
