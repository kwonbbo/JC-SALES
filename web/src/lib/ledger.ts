import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { today } from './format';
// 🚚 물류 · 💰 매출: ERP 재고 파일로 맞춘 거래 원장(slips · lines · lots · lot_alloc)을 화면에서 바로 읽음 (지금 앱 sbLogiBoard · sbSalesSum · sbLotTrace와 같은 질의)
export const KIND: Record<string, [string, 'blue' | 'green' | 'purple' | 'gray']> = { sale: ['출고', 'blue'], buy: ['입고', 'green'], use: ['자가사용', 'purple'], adjust: ['조정', 'gray'], move: ['이동', 'gray'] };
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
// Supabase는 한 번에 1,000줄까지만 줘서 끝까지 나눠 받음
// deno-lint-ignore no-explicit-any
async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: any; error: any }>, cap = 20000) {
  const out: T[] = []; for (let i = 0; i < cap; i += 1000) { const { data, error } = await q(i, i + 999); if (error) throw error; out.push(...(data ?? [])); if (!data || data.length < 1000) break; } return out; }

export type StockRow = { product_id: string; qty: number };
export type LotRow = { lot_id: string; product_id: string; lot_no: string; expiry: string | null; qty: number };
export type Move = { date: string; kind: string; productId: string; q: number; accountId: string | null; hospitalId: string | null; partner: string | null };
export const useLogi = () => useQuery({ queryKey: ['logi'], queryFn: async () => {
  const from = addDays(today(), -90);
  const [stock, lots, lines] = await Promise.all([
    all<StockRow>((a, b) => supabase.from('v_stock_product').select('product_id,qty').range(a, b)),
    all<LotRow>((a, b) => supabase.from('v_stock_lot').select('lot_id,product_id,lot_no,expiry,qty').neq('qty', 0).order('expiry', { ascending: true, nullsFirst: false }).order('lot_no').range(a, b)),
    // deno-lint-ignore no-explicit-any
    all<any>((a, b) => supabase.from('lines').select('product_id,qty,direction,hospital_id,slips!inner(slip_date,kind,account_id,partner_name)').gte('slips.slip_date', from).range(a, b), 5000)]);
  const moves: Move[] = lines.map(l => ({ date: String(l.slips.slip_date).slice(0, 10), kind: l.slips.kind, productId: l.product_id, q: Number(l.direction) * (Number(l.qty) || 0),
    accountId: l.slips.account_id, hospitalId: l.hospital_id, partner: l.slips.partner_name })).sort((x, y) => y.date.localeCompare(x.date));
  return { stock, lots, moves };
} });

export type TraceMove = { date: string; kind: string; q: number; accountId: string | null; hospitalId: string | null; partner: string | null; manual: boolean };
export type TraceLot = { id: string; productId: string; lotNo: string; expiry: string | null; left: number; moves: TraceMove[] };
export async function lotTrace(q: string): Promise<TraceLot[]> {
  q = q.trim(); if (q.length < 2) throw new Error('Lot 번호를 2글자 이상 넣어주세요.');
  const { data: lots, error } = await supabase.from('lots').select('id,product_id,lot_no,expiry').ilike('lot_no', `%${q.replace(/[%_,()*]/g, '')}%`).order('lot_no').limit(30);
  if (error) throw error; if (!lots?.length) return [];
  const ids = lots.map(l => l.id);
  const [mv, st] = await Promise.all([
    supabase.from('lot_alloc').select('qty,how,lot_id,lines(direction,hospital_id,slips(slip_date,kind,account_id,partner_name))').in('lot_id', ids),
    supabase.from('v_stock_lot').select('lot_id,qty').in('lot_id', ids)]);
  if (mv.error) throw mv.error; if (st.error) throw st.error;
  const left = new Map((st.data ?? []).map(x => [x.lot_id, Number(x.qty) || 0]));
  // deno-lint-ignore no-explicit-any
  return lots.map(l => ({ id: l.id, productId: l.product_id, lotNo: l.lot_no, expiry: l.expiry, left: left.get(l.id) ?? 0,
    moves: ((mv.data ?? []) as any[]).filter(m => m.lot_id === l.id && m.lines?.slips).map(m => ({ date: String(m.lines.slips.slip_date).slice(0, 10), kind: m.lines.slips.kind,
      q: Number(m.lines.direction) * (Number(m.qty) || 0), accountId: m.lines.slips.account_id, hospitalId: m.lines.hospital_id, partner: m.lines.slips.partner_name, manual: m.how === 'manual' }))
      .sort((a: TraceMove, b: TraceMove) => a.date.localeCompare(b.date)) }));
}

// 매출 줄: [날짜, 거래처(전표), 품목, 수량, 금액(공급가액), 병원(대리점 납품이면 실제 병원)] — 반품은 마이너스
export type SaleRow = [string, string, string, number, number, string];
const back = (d: string) => (Number(d.slice(0, 4)) - 1) + d.slice(4);
async function saleLines(a: string, b: string): Promise<SaleRow[]> {
  // deno-lint-ignore no-explicit-any
  const r = await all<any>((x, y) => supabase.from('lines').select('product_id,qty,direction,amount,hospital_id,slips!inner(slip_date,kind,account_id)').eq('slips.kind', 'sale').gte('slips.slip_date', a).lte('slips.slip_date', b).range(x, y));
  return r.map(l => [String(l.slips.slip_date).slice(0, 10), l.slips.account_id || '', l.product_id || '', -Number(l.direction) * (Number(l.qty) || 0), -Number(l.direction) * (Number(l.amount) || 0), l.hospital_id || '']);
}
export const useSales = (from: string, to: string) => useQuery({ queryKey: ['sales', from, to], queryFn: async () => {
  const [cur, prev] = await Promise.all([saleLines(from, to), saleLines(back(from), back(to))]); return { cur, prev }; } });
// 원장을 마지막으로 ERP 파일과 맞춘 때 (지금 앱이 ERP 가져오기 할 때 남김)
export const useLedgerAt = () => useQuery({ queryKey: ['ledger-at'], queryFn: async () => {
  const { data } = await supabase.from('slips').select('updated_at').order('updated_at', { ascending: false }).limit(1).maybeSingle(); return (data?.updated_at as string | undefined) ?? null; } });
