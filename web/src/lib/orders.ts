// 📦 발주(출고) · 🚚 입고 — 지금 앱 서버의 saveOrder · saveInbound · stockMove_ · stockRevert_ · orderCal_ · inboundCal_ · addSalesFromOrder와 같은 규칙
// 출고 완료 → 재고 빼기(Lot 안 정하면 유효기간 빠른 것부터) · 입고 완료 → 재고 더하기 · 완료를 되돌리면 그 건으로 움직인 수량을 Lot까지 반대로
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { newId } from './data';
import { today } from './format';
import { gcal, toApiId } from './gcal';
import { CAL_TAGS_DEFAULT, tagDesc, tagTitle, type CalTag } from './caltags';
import { rebuildLedger } from './erp/store';

const ok = <T extends { error: any }>(r: T) => { if (r.error) throw r.error; return r; };
const now = () => new Date().toISOString();
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const qn = (v: any) => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0;
async function all(table: string, cols: string, ord: string) { const out: any[] = []; for (let i = 0; ; i += 1000) { const { data, error } = await supabase.from(table).select(cols).order(ord, { ascending: false }).range(i, i + 999); if (error) throw error; out.push(...(data ?? [])); if (!data || data.length < 1000) return out; } }

export const ORDER_ST = ['접수', '출고대기', '출고완료'] as const, ORDER_DONE = '출고완료';
export const IN_ST = ['입고대기', '입고완료'] as const, IN_DONE = '입고완료';
export type OItem = { productId: string; qty: number | ''; lot?: string };
export type IItem = { productId: string; qty: number; price: number; lot?: string; expiry?: string };
export type Order = { id: string; o_date: string; account_id: string | null; product_id: string | null; qty: number | null; due: string | null; status: string; remind: string | null; memo: string | null; done_at: string | null; items: OItem[] | null; cal_ev: string | null; created_at: string };
export type Inbound = { id: string; i_date: string; eta: string | null; vendor: string | null; items: IItem[] | null; amount: number | null; status: string; remind: string | null; memo: string | null; done_at: string | null; cal_ev: string | null; order_id: string | null; created_at: string };
export const ordItems = (o: Pick<Order, 'items' | 'product_id' | 'qty'>): OItem[] => Array.isArray(o.items) && o.items.length ? o.items : o.product_id ? [{ productId: o.product_id, qty: Number(o.qty) || '' }] : [];
export const useOrders = () => useQuery({ queryKey: ['orders'], queryFn: () => all('orders', 'id,o_date,account_id,product_id,qty,due,status,remind,memo,done_at,items,cal_ev,created_at', 'o_date') as Promise<Order[]> });
export const useInbounds = () => useQuery({ queryKey: ['inbounds'], queryFn: () => all('inbounds', 'id,i_date,eta,vendor,items,amount,status,remind,memo,done_at,cal_ev,order_id,created_at', 'eta') as Promise<Inbound[]> });
export const useLotsAll = () => useQuery({ queryKey: ['lots-all'], queryFn: async () => (ok(await supabase.from('lots').select('id,product_id,lot_no,expiry,qty')).data ?? []) as { id: string; product_id: string; lot_no: string; expiry: string | null; qty: number }[] });

// ---- 📦 재고 움직이기 (stockMove_) ----
type Mv = { productId: string; qty: number; lot?: string; expiry?: string };
async function stockMove(items: Mv[], sign: 1 | -1, reason: string, ref: string) {
  const pids = [...new Set(items.map(i => i.productId))]; if (!pids.length) return;
  const { data: ps } = await supabase.from('products').select('id,stock_legacy').in('id', pids);
  const { data: ls } = await supabase.from('lots').select('id,product_id,lot_no,expiry,qty').in('product_id', pids);
  const stock: Record<string, number> = {}; (ps ?? []).forEach((p: any) => { stock[p.id] = Number(p.stock_legacy) || 0; });
  const lots = (ls ?? []).map((l: any) => ({ ...l, qty: Number(l.qty) || 0 })) as { id: string; product_id: string; lot_no: string; expiry: string | null; qty: number; isNew?: boolean; dirty?: boolean }[];
  const logs: any[] = [], t = today(), at = now(); let k = 0;
  const log = (pid: string, d: number, lot: string) => { stock[pid] += d; logs.push({ id: newId('SL'), l_date: t, product_id: pid, delta: d, after_qty: stock[pid], reason, ref, lot: lot || null, created_at: at, pos: Date.now() + k++ }); };
  const lotAdd = (pid: string, lot: string, d: number, expiry?: string) => { let L = lots.find(x => x.product_id === pid && x.lot_no === lot);
    if (!L) { L = { id: newId('LT'), product_id: pid, lot_no: lot, expiry: expiry || null, qty: 0, isNew: true }; lots.push(L); }
    L.qty += d; L.dirty = true; if (expiry && !L.expiry) L.expiry = expiry; };
  items.forEach(i => { const q = Number(i.qty) || 0; if (!(i.productId in stock) || !q) return;
    if (i.lot) { lotAdd(i.productId, i.lot, sign * q, i.expiry); log(i.productId, sign * q, i.lot); }
    else if (sign < 0) { let left = q;   // Lot을 안 정한 출고: 유효기간 빠른 Lot부터 (선입선출) · 모자라면 Lot 미지정
      lots.filter(x => x.product_id === i.productId && x.qty > 0).sort((a, b) => String(a.expiry || '9999').localeCompare(String(b.expiry || '9999'))).forEach(L => {
        if (left <= 0) return; const take = Math.min(left, L.qty); lotAdd(i.productId, L.lot_no, -take); log(i.productId, -take, L.lot_no); left -= take; });
      if (left > 0) log(i.productId, -left, ''); }
    else log(i.productId, q, ''); });
  const ins = lots.filter(l => l.isNew).map(({ isNew: _a, dirty: _b, ...l }) => ({ ...l, created_at: at, updated_at: at, pos: Date.now() }));
  if (ins.length) ok(await supabase.from('lots').insert(ins));
  for (const l of lots.filter(l => l.dirty && !l.isNew)) ok(await supabase.from('lots').update({ qty: l.qty, expiry: l.expiry, updated_at: at }).eq('id', l.id));
  if (logs.length) ok(await supabase.from('stock_log').insert(logs));
  for (const pid of pids) ok(await supabase.from('products').update({ stock_legacy: stock[pid], stock_at: t, updated_at: at }).eq('id', pid));
}
async function stockRevert(ref: string, reason: string) {   // 그 건(ref)으로 움직인 수량을 Lot까지 반대로
  const { data } = await supabase.from('stock_log').select('product_id,lot,delta').eq('ref', ref);
  const net: Record<string, number> = {}; (data ?? []).forEach((l: any) => { const k = l.product_id + '\u0001' + (l.lot || ''); net[k] = (net[k] || 0) + (Number(l.delta) || 0); });
  for (const k of Object.keys(net)) { if (!net[k]) continue; const [pid, lot] = k.split('\u0001'); await stockMove([{ productId: pid, lot, qty: Math.abs(net[k]) }], net[k] > 0 ? -1 : 1, reason, ref); }
}

// ---- 🗓️ 캘린더 (orderCal_ · inboundCal_) — 구글 캘린더가 연결 안 돼 있으면 건너뜀 ----
async function calTags(): Promise<CalTag[]> { const { data } = await supabase.from('settings').select('value').eq('key', 'CAL_TAGS').maybeSingle(); return Array.isArray(data?.value) && data!.value.length ? data!.value as CalTag[] : CAL_TAGS_DEFAULT; }
async function names() { const [a, p] = await Promise.all([supabase.from('accounts').select('id,name,region'), supabase.from('products').select('id,name,short')]);
  return { A: new Map((a.data ?? []).map((x: any) => [x.id, x])), P: new Map((p.data ?? []).map((x: any) => [x.id, x])) }; }
async function putCal(table: 'orders' | 'inbounds', id: string, cur: string | null, date: string | null, ev: { title: string; description: string; location?: string; tag: string; accountIds?: string[]; orderId: string }) {
  try {
    const tags = await calTags(), cal = tags.find(x => x[0] === ev.tag)?.[2] || 'primary';
    if (!date) { if (cur) { await gcal({ action: 'delete', calId: cal, id: toApiId(cur) }).catch(() => null); ok(await supabase.from(table).update({ cal_ev: null }).eq('id', id)); } return ''; }
    const body = { ...ev, date, endDate: date, allDay: true, memo: '', productIds: [] };
    if (cur) { try { await gcal({ action: 'update', calId: cal, id: toApiId(cur), event: body }); return ''; } catch { /* 지워졌으면 새로 */ } }
    const r = await gcal<{ id: string }>({ action: 'create', calId: cal, event: body }); ok(await supabase.from(table).update({ cal_ev: r.id }).eq('id', id)); return '';
  } catch (e) { return String((e as Error)?.message ?? e); }
}
async function orderCal(id: string) {
  const { data: o } = await supabase.from('orders').select('*').eq('id', id).maybeSingle(); if (!o) return '';
  const { A, P } = await names(), tags = await calTags(), acc: any = A.get(o.account_id) ?? {};
  const its = ordItems(o).map(i => { const p: any = P.get(i.productId); return (p ? p.short || p.name : '?') + (i.qty ? ' × ' + i.qty : ''); });
  const vars = { 품목: its, 메모: o.memo || '', 상태: o.status || '' };
  const raw = (o.status === ORDER_DONE ? '✅ ' : '📦 ') + (acc.name || '발주') + ' 납품' + (its.length ? ' · ' + its.slice(0, 3).join(', ') + (its.length > 3 ? ' 외 ' + (its.length - 3) : '') : '');
  return putCal('orders', id, o.cal_ev, o.due, { title: tagTitle(tags, '납품', raw, acc.name || '', vars), description: tagDesc(tags, '납품', { 거래처: acc.name || '', ...vars }), location: acc.region || '', tag: '납품', accountIds: o.account_id ? [o.account_id] : [], orderId: id });
}
async function inboundCal(id: string) {
  const { data: o } = await supabase.from('inbounds').select('*').eq('id', id).maybeSingle(); if (!o) return '';
  const { P } = await names(), tags = await calTags(), its = (Array.isArray(o.items) ? o.items : []) as IItem[];
  const nm = its.map(i => { const p: any = P.get(i.productId); return (p ? p.short || p.name : '?') + (i.qty ? ' × ' + i.qty : ''); });
  const vars = { 품목: nm, 메모: o.memo || '', 상태: o.status || '', 거래처: o.vendor || '' };
  const raw = (o.status === IN_DONE ? '✅ ' : '🚚 ') + '입고' + (o.vendor ? ' · ' + o.vendor : '') + (nm.length ? ' · ' + nm.slice(0, 3).join(', ') + (nm.length > 3 ? ' 외 ' + (nm.length - 3) : '') : '');
  return putCal('inbounds', id, o.cal_ev, o.eta, { title: tagTitle(tags, '입고', raw, o.vendor || '', vars), description: tagDesc(tags, '입고', vars), tag: '입고', orderId: id });
}

// ---- 발주 저장 (saveOrder) → { id, cal: 캘린더 오류 문구 } ----
export type OrderIn = { id?: string; o_date?: string; account_id?: string; due?: string; remind?: string; memo?: string; items?: OItem[]; status?: string };
export async function saveOrder(x: OrderIn, old?: Order) {
  const o: any = { updated_at: now() }, oldSt = old?.status, oldDone = old?.done_at;
  (['o_date', 'account_id', 'due', 'remind', 'memo'] as const).forEach(k => { if (x[k] !== undefined) o[k] = String(x[k] ?? '').trim() || null; });
  if (x.items) { const it = x.items.map(i => ({ productId: String(i.productId || ''), qty: qn(i.qty) || '', lot: String(i.lot || '').trim() })).filter(i => i.productId);
    o.items = it; o.product_id = it[0]?.productId ?? null; o.qty = it[0] ? Number(it[0].qty) || null : null; }
  if (x.status !== undefined) { o.status = (ORDER_ST as readonly string[]).includes(x.status) ? x.status : '접수'; o.done_at = o.status === ORDER_DONE ? oldDone || today() : null; if (o.status === ORDER_DONE) o.remind = null; }
  let id = x.id;
  if (id) ok(await supabase.from('orders').update(o).eq('id', id));
  else { if (!o.account_id) throw new Error('거래처를 골라 주세요.'); id = newId('OR');
    ok(await supabase.from('orders').insert({ ...o, id, o_date: o.o_date || today(), status: o.status || '접수', remind: o.remind !== undefined ? o.remind : today(), created_at: now(), pos: Date.now() })); }
  const wasDone = oldSt === ORDER_DONE, isDone = (o.status ?? oldSt) === ORDER_DONE;
  if (wasDone !== isDone) { const { data: cur } = await supabase.from('orders').select('items,product_id,qty').eq('id', id).single();
    const its = ordItems(cur as any);
    if (isDone) await stockMove(its.map(i => ({ productId: i.productId, qty: Number(i.qty) || 0, lot: i.lot })), -1, '출고 완료', id); else await stockRevert(id, '출고 취소');
    if (isDone) supabase.functions.invoke('cron', { body: { job: 'stock', pids: its.map(i => i.productId) } }).catch(() => null);   // ⚠️ 안전 수량 밑이면 알림 메일
    await rebuildLedger().catch(() => null); }
  return { id, cal: await orderCal(id) };
}
export async function deleteOrder(o: Order) {
  if (o.status === ORDER_DONE) throw new Error('출고 완료된 발주예요. 상태를 먼저 되돌리면 재고가 돌아온 뒤 지울 수 있어요.');
  if (o.cal_ev) await gcal({ action: 'delete', calId: (await calTags()).find(x => x[0] === '납품')?.[2] || 'primary', id: toApiId(o.cal_ev) }).catch(() => null);
  ok(await supabase.from('orders').delete().eq('id', o.id));
}
// 출고 완료 → 매출 등록 (메모에 발주ID · 실제로 빠진 Lot)
export async function addSalesFromOrder(o: Order, date: string, lines: { productId: string; qty: number; price: number }[]) {
  const { data: logs } = await supabase.from('stock_log').select('product_id,lot,delta').eq('ref', o.id);
  const lotTxt = (pid: string) => { const m: Record<string, number> = {}; (logs ?? []).filter((x: any) => x.product_id === pid && x.lot).forEach((x: any) => { m[x.lot] = (m[x.lot] || 0) - (Number(x.delta) || 0); }); return Object.keys(m).filter(k => m[k] > 0).map(k => k + '×' + m[k]).join(', '); };
  const rows = lines.filter(l => l.productId && l.qty > 0).map((l, i) => { const lt = lotTxt(l.productId);
    return { id: newId('S'), s_date: date || today(), account_id: o.account_id, product_id: l.productId, qty: l.qty, price: l.price, amount: Math.round(l.qty * l.price), memo: '발주 ' + o.id + (lt ? ' · Lot ' + lt : ''), created_at: now(), pos: Date.now() + i }; });
  if (rows.length) { ok(await supabase.from('erp_sales').insert(rows)); await rebuildLedger().catch(() => null); }
  return rows.length;
}

// ---- 입고 저장 (saveInbound) ----
export type InboundIn = { id?: string; i_date?: string; eta?: string; vendor?: string; remind?: string; memo?: string; order_id?: string; items?: { productId: string; qty: any; price?: any; lot?: string; expiry?: string }[]; status?: string };
export async function saveInbound(x: InboundIn, old: Inbound | undefined, cost: (pid: string) => number) {
  const o: any = { updated_at: now() }, oldSt = old?.status, oldDone = old?.done_at;
  (['i_date', 'eta', 'vendor', 'remind', 'memo', 'order_id'] as const).forEach(k => { if (x[k] !== undefined) o[k] = String(x[k] ?? '').trim() || null; });
  if (x.items) { const it = x.items.map(i => ({ productId: String(i.productId || ''), qty: qn(i.qty), price: i.price === undefined || i.price === '' ? cost(i.productId) : qn(i.price), lot: String(i.lot || '').trim(), expiry: String(i.expiry || '') })).filter(i => i.productId);
    if (!it.length) throw new Error('입고 품목을 하나 이상 골라 주세요.'); o.items = it; o.amount = it.reduce((a, i) => a + i.qty * i.price, 0); }
  if (x.status !== undefined) { o.status = x.status === IN_DONE ? IN_DONE : '입고대기'; o.done_at = o.status === IN_DONE ? oldDone || today() : null; if (o.status === IN_DONE) o.remind = null; }
  let id = x.id;
  if (id) ok(await supabase.from('inbounds').update(o).eq('id', id));
  else { if (!o.eta) throw new Error('입고 예정일을 정해 주세요.'); id = newId('IB'); const r1 = addDays(o.eta, -1);
    ok(await supabase.from('inbounds').insert({ ...o, id, i_date: o.i_date || today(), status: o.status || '입고대기', remind: o.remind !== undefined ? o.remind : r1 > today() ? r1 : today(), created_at: now(), pos: Date.now() })); }
  const wasDone = oldSt === IN_DONE, isDone = (o.status ?? oldSt) === IN_DONE;
  if (wasDone !== isDone) { const { data: cur } = await supabase.from('inbounds').select('items').eq('id', id).single(); const its = (Array.isArray(cur?.items) ? cur!.items : []) as IItem[];
    if (isDone) await stockMove(its.map(i => ({ productId: i.productId, qty: i.qty, lot: i.lot, expiry: i.expiry })), 1, '입고 완료', id); else await stockRevert(id, '입고 취소');
    await rebuildLedger().catch(() => null); }
  return { id, cal: !x.id && o.status === IN_DONE ? '' : await inboundCal(id) };   // 바로 입고는 캘린더에 안 넣음
}
export async function deleteInbound(o: Inbound) {
  if (o.status === IN_DONE) throw new Error('입고 완료된 건이에요. 상태를 먼저 되돌리면 재고가 빠진 뒤 지울 수 있어요.');
  if (o.cal_ev) await gcal({ action: 'delete', calId: (await calTags()).find(x => x[0] === '입고')?.[2] || 'primary', id: toApiId(o.cal_ev) }).catch(() => null);
  ok(await supabase.from('inbounds').delete().eq('id', o.id));
}
