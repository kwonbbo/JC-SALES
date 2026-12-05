// 🏥 거래처 · 📦 품목 등록/수정/삭제 — 지금 앱 서버의 saveAccount · deleteAccount · saveProduct · reorderProducts와 같은 규칙
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { newId } from './data';
import { DEFAULT_STAGES, type Stage } from './stages';
import { gcal, toApiId } from './gcal';

const ok = <T extends { error: any }>(r: T) => { if (r.error) throw r.error; return r; };
const now = () => new Date().toISOString();
const t = (v: any) => { const s = String(v ?? '').trim(); return s === '' ? null : s; };
async function all(table: string, cols: string) { const out: any[] = []; for (let i = 0; ; i += 1000) { const { data, error } = await supabase.from(table).select(cols).order('pos', { ascending: true }).range(i, i + 999); if (error) throw error; out.push(...(data ?? [])); if (!data || data.length < 1000) return out; } }
async function nextPos(table: string) { const { data } = await supabase.from(table).select('pos').order('pos', { ascending: false }).limit(1); return (Number(data?.[0]?.pos) || 0) + 1; }

export const ACCOUNT_KINDS = ['직납', '대리점'] as const;
export const PRODUCT_TYPES = ['장비', '소모품', '기타', '대분류'] as const;
export type AccFull = { id: string; kind: string; name: string; region: string | null; addr: string | null; contact: string | null; title: string | null; phone: string | null; email: string | null; memo: string | null; erp_name: string | null; dealer_id: string | null; parent_id: string | null; cal_event_id: string | null; pos: number | null };
export type ProdFull = { id: string; name: string; type: string; grp: string | null; spec: string | null; short: string | null; unit: string | null; cost: number | null; cur: string | null; cost_fx: number | null; safety: number | null; gtin: string | null; doc_name: string | null; erp_name: string | null; margin: string | null; other_ch: string | null; note: string | null; active: boolean; pos: number | null };
const ACOLS = 'id,kind,name,region,addr,contact,title,phone,email,memo,erp_name,dealer_id,parent_id,cal_event_id,pos';
const PCOLS = 'id,name,type,grp,spec,short,unit,cost,cur,cost_fx,safety,gtin,doc_name,erp_name,margin,other_ch,note,active,pos';
export const useAccFull = () => useQuery({ queryKey: ['acc-full'], queryFn: () => all('accounts', ACOLS) as Promise<AccFull[]> });
export const useProdFull = () => useQuery({ queryKey: ['prod-full'], queryFn: () => all('products', PCOLS) as Promise<ProdFull[]> });
export const useLinkIds = () => useQuery({ queryKey: ['link-ids'], queryFn: async () => { const out: { id: string; account_id: string; product_id: string; stage: string | null }[] = [];
  for (let i = 0; ; i += 1000) { const { data, error } = await supabase.from('account_products').select('id,account_id,product_id,stage').range(i, i + 999); if (error) throw error; out.push(...(data ?? []) as any); if (!data || data.length < 1000) return out; } } });

// ---- 거래처 저장 (saveAccount) ----
export type AccIn = Partial<AccFull> & { name: string; kind: string; productIds?: string[]; hospitalIds?: string[] };
export async function saveAccount(a: AccIn, accs: AccFull[]) {
  const name = String(a.name || '').trim(); if (!name) throw new Error('거래처명을 적어 주세요.');
  const kind = (ACCOUNT_KINDS as readonly string[]).includes(a.kind) ? a.kind : '직납';
  let dealer = kind === '대리점' ? null : t(a.dealer_id); if (dealer && !accs.some(x => x.id === dealer && x.kind === '대리점')) dealer = null;
  const row: any = { kind, name, region: t(a.region), addr: t(a.addr), contact: t(a.contact), title: t(a.title), phone: t(a.phone), email: t(a.email), memo: t(a.memo), erp_name: t(a.erp_name), dealer_id: dealer, updated_at: now() };
  let id = a.id;
  if (id) ok(await supabase.from('accounts').update(row).eq('id', id));
  else { id = newId('A'); ok(await supabase.from('accounts').insert({ ...row, id, created_at: now(), pos: await nextPos('accounts') })); }
  // 대리점 ↔ 담당 병원 (병원 쪽 dealer_id)
  if (kind === '대리점' && a.hospitalIds) { const hs = new Set(a.hospitalIds);
    const off = accs.filter(x => x.dealer_id === id && !hs.has(x.id)).map(x => x.id), on = accs.filter(x => hs.has(x.id) && x.kind !== '대리점' && x.dealer_id !== id).map(x => x.id);
    if (off.length) ok(await supabase.from('accounts').update({ dealer_id: null }).in('id', off));
    if (on.length) ok(await supabase.from('accounts').update({ dealer_id: id }).in('id', on));
  } else if (kind !== '대리점') { const off = accs.filter(x => x.dealer_id === id).map(x => x.id); if (off.length) ok(await supabase.from('accounts').update({ dealer_id: null }).in('id', off)); }
  // 영업 품목 연결 (새로 붙인 품목은 첫 '진행 중' 단계)
  if (a.productIds) { const want = new Set(a.productIds);
    const { data: cur } = await supabase.from('account_products').select('id,product_id').eq('account_id', id); const have = (cur ?? []) as { id: string; product_id: string }[];
    const del = have.filter(l => !want.has(l.product_id)).map(l => l.id); if (del.length) ok(await supabase.from('account_products').delete().in('id', del));
    const add = [...want].filter(p => !have.some(l => l.product_id === p));
    if (add.length) { const st = await firstOpen(); ok(await supabase.from('account_products').insert(add.map(p => ({ id: newId('L'), account_id: id, product_id: p, stage: st, updated_at: now() })))); }
  }
  return id!;
}
async function firstOpen() { const { data } = await supabase.from('settings').select('value').eq('key', 'STAGE_CFG').maybeSingle(); const v = (Array.isArray(data?.value) && data!.value.length ? data!.value : DEFAULT_STAGES) as Stage[]; return (v.find(s => s.kind === 'open') ?? v[0]).name; }

// 간납업체 (병원 소속 구매대행 — 목록엔 안 보이고 병원에서만)
export async function saveGannap(hospitalId: string, g: { id?: string; name: string; erp_name?: string }) {
  const name = g.name.trim(); if (!name) throw new Error('간납업체 이름을 적어 주세요.');
  if (g.id) ok(await supabase.from('accounts').update({ name, erp_name: t(g.erp_name), updated_at: now() }).eq('id', g.id));
  else ok(await supabase.from('accounts').insert({ id: newId('A'), kind: '간납', name, erp_name: t(g.erp_name), parent_id: hospitalId, created_at: now(), updated_at: now(), pos: await nextPos('accounts') }));
}
export async function deleteGannap(id: string) { ok(await supabase.from('accounts').delete().eq('id', id).eq('kind', '간납')); }

// ---- 거래처 삭제 (deleteAccount: 연결·활동·매출·견적·파일 기록까지 · 드라이브 파일은 남김) ----
export async function countAccountData(id: string) {
  const c = async (tb: string, col = 'account_id') => (await supabase.from(tb).select('id', { count: 'exact', head: true }).eq(col, id)).count ?? 0;
  const [links, acts, sales, quotes, files] = await Promise.all([c('account_products'), c('activities'), c('erp_sales'), c('quotes'), c('files')]);
  return { links, acts, sales, quotes, files };
}
export async function deleteAccount(a: AccFull) {
  const id = a.id;
  if (a.cal_event_id) await gcal({ action: 'delete', id: toApiId(a.cal_event_id) }).catch(() => null);
  ok(await supabase.from('account_products').delete().eq('account_id', id));
  ok(await supabase.from('activities').delete().eq('account_id', id));
  ok(await supabase.from('erp_sales').delete().eq('account_id', id));
  const { data: qs } = await supabase.from('quotes').select('id').eq('account_id', id);
  const qids = (qs ?? []).map((q: any) => q.id); if (qids.length) ok(await supabase.from('quote_items').delete().in('quote_id', qids));
  ok(await supabase.from('quotes').delete().eq('account_id', id));
  ok(await supabase.from('files').delete().eq('account_id', id));
  ok(await supabase.from('accounts').update({ dealer_id: null }).eq('dealer_id', id));
  ok(await supabase.from('account_products').update({ dealer_id: null }).eq('dealer_id', id));
  ok(await supabase.from('accounts').delete().eq('kind', '간납').eq('parent_id', id));
  ok(await supabase.from('accounts').delete().eq('id', id));
}

// ---- 품목 저장 (saveProduct) ----
export async function saveProduct(p: Partial<ProdFull> & { name: string }, prods: ProdFull[]) {
  const name = String(p.name || '').trim(); if (!name) throw new Error('품목명을 적어 주세요.');
  const type = (PRODUCT_TYPES as readonly string[]).includes(String(p.type)) ? String(p.type) : '기타';
  const old = p.id ? prods.find(x => x.id === p.id) : undefined;
  let grp = type === '대분류' ? null : t(p.grp); if (grp && !prods.some(x => x.type === '대분류' && x.name === grp)) grp = null;
  const cur = p.cur === 'USD' ? 'USD' : null, spec = t(p.spec);
  let erp = t(p.erp_name);   // 규격이 있으면 ERP 이름 = '품목명 [규격]' — 직접 고쳐 적은 이름이면 그대로
  if (type !== '대분류' && spec) { const prev = old?.erp_name ?? '', prevAuto = old?.spec ? `${old.name.trim()} [${old.spec.trim()}]` : '';
    if ((!prev || prev === prevAuto) && (!erp || erp === prev)) erp = `${name} [${spec}]`; }
  const num = (v: any) => { const s = String(v ?? '').replace(/[^\d.-]/g, ''); return s === '' ? null : Number(s) || 0; };
  const row: any = { name, type, grp, group_id: grp ? prods.find(x => x.type === '대분류' && x.name === grp)?.id ?? null : null, spec, short: t(p.short), unit: t(p.unit), cost: num(p.cost) ?? 0,
    cur, cost_fx: cur ? num(p.cost_fx) ?? 0 : 0, safety: num(p.safety), gtin: t(String(p.gtin ?? '').replace(/\D/g, '')), doc_name: t(p.doc_name), erp_name: erp,
    margin: ['무상입고', '무상제공'].includes(String(p.margin)) ? p.margin : null, other_ch: p.other_ch === '있음' ? '있음' : null, note: t(p.note), active: p.active !== false, updated_at: now() };
  let id = p.id;
  if (id) ok(await supabase.from('products').update(row).eq('id', id));
  else { id = newId('P'); ok(await supabase.from('products').insert({ ...row, id, created_at: now(), pos: await nextPos('products') })); }
  if (old && old.type === '대분류' && old.name !== name) {   // 대분류 이름 바꾸면 소속 품목도
    ok(await supabase.from('products').update(type === '대분류' ? { grp: name } : { grp: null, group_id: null }).eq('grp', old.name));
  }
  return id!;
}
export async function reorderProducts(ids: string[]) { for (let i = 0; i < ids.length; i++) ok(await supabase.from('products').update({ pos: i + 1 }).eq('id', ids[i])); }
export async function productUse(id: string) {
  const c = async (tb: string) => (await supabase.from(tb).select('id', { count: 'exact', head: true }).eq('product_id', id)).count ?? 0;
  const [links, sales, buys, logs] = await Promise.all([c('account_products'), c('erp_sales'), c('erp_buys'), c('stock_log')]); return links + sales + buys + logs;
}
export async function deleteProduct(id: string) { ok(await supabase.from('products').delete().eq('id', id)); }
