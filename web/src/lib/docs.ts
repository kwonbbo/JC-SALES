import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
// 양식 정의·칸 계산은 서버 PDF(Edge Function)와 같은 파일을 씀 → 미리보기와 PDF가 어긋나지 않게
export { DOC_KINDS, docRows, docKo, docN, RIGHT, type DocKind, type DocModel, type DocLine } from '../../../supabase/functions/doc/render';

export const COMPANY = { name: '주식회사 제이씨메디', ceo: '이 창 호', bizType: '도매업', bizItem: '의료기기', address: '경기도 안양시 동안구 부림로 121 304호', bizNo: '286-86-02872', tel: 'TEL. 070.4833.4260 FAX. 070.7543.4261' };
export const REPS = [{ name: '유장욱', title: '차장', phone: '010-2995-6100' }, { name: '권호준', title: '과장', phone: '010-7568-2790' }];
export const DEFAULT_REPS = ['권호준'];

export type SlipRow = { productId: string; qty: number; price: number; lots: { lot: string; qty: number }[] };
export type Slip = { k: string; date: string; rows: SlipRow[] };
// 이 거래처 매출(출고) 전표 + 품목별 Lot — Supabase 원장 (지금 앱 sbDocSlips와 같은 모양)
export const useSlips = (aid: string) => useQuery({ queryKey: ['doc-slips', aid], queryFn: async () => {
  if (!aid) return [] as Slip[];
  const { data, error } = await supabase.from('slips').select('slip_no,slip_date,lines(product_id,qty,direction,unit_price,lot_alloc(qty,how,lots(lot_no)))')
    .eq('kind', 'sale').eq('account_id', aid).order('slip_date', { ascending: false }).limit(40);
  if (error) throw error;
  // deno-lint-ignore no-explicit-any
  return ((data ?? []) as any[]).map(s => ({ k: s.slip_no, date: String(s.slip_date ?? '').slice(0, 10),
    rows: (s.lines ?? []).filter((l: any) => Number(l.direction) < 0).map((l: any) => ({ productId: l.product_id, qty: Number(l.qty) || 0, price: Number(l.unit_price) || 0,
      lots: (l.lot_alloc ?? []).filter((x: any) => x.lots?.lot_no).map((x: any) => ({ lot: x.lots.lot_no, qty: Number(x.qty) || 0 })) })) })).filter(s => s.rows.length) as Slip[];
} });
export type DocFile = { id: string; name: string; url: string | null; kind: string | null; created_at: string; account_id: string | null };
export const useDocFiles = () => useQuery({ queryKey: ['doc-files'], queryFn: async () => {
  const { data, error } = await supabase.from('files').select('id,name,url,kind,created_at,account_id').in('kind', ['견적서', '선납서', '거래명세서', '납품확인서']).order('created_at', { ascending: false }).limit(60);
  if (error) throw error; return (data ?? []) as DocFile[]; } });
export async function makeDoc(body: unknown) {
  const { data, error } = await supabase.functions.invoke('doc', { body });
  if (error) { let m = error.message, code = ''; try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) { m = j.error; code = j.code ?? ''; } } catch { /* */ } throw Object.assign(new Error(m), { code }); }
  if (data?.error) throw Object.assign(new Error(data.error), { code: data.code ?? '' });
  return data as { id: string; name: string; no: string; url: string; stamped: boolean; logo: boolean };
}
