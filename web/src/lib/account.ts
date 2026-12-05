// 🏥 거래처 상세 — 품목 연결 고치기(단가 이력 · 단계 변경 로그) · 다음 컨택(캘린더) · 활동 고치기/지우기 · 파일
// 지금 앱의 upsertLink_ · setStage · nextSet · syncContactEvent_ · updateActivity · deleteActivity · uploadFile/addFileLink · deleteFile 와 같은 규칙
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { newId, type Account } from './data';
import { today } from './format';
import { gcal, toApiId, toAppId } from './gcal';
import { fmtOf, tagDesc, tagTitle, type CalTag } from './caltags';

const ok = <T extends { error: any }>(r: T) => { if (r.error) throw r.error; return r; };
const now = () => new Date().toISOString();
const t = (v: any) => { const s = String(v ?? '').trim(); return s === '' ? null : s; };
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export type LinkFull = { id: string; account_id: string; product_id: string; stage: string | null; situ: string | null; price: number | null; offer_price: number | null; installed_at: string | null; expiry: string | null;
  supply: string | null; dealer_id: string | null; units: string | null; comp_use: string | null; comp_maker: string | null; comp_model: string | null; oc_use: string | null; oc_name: string | null; note: string | null; updated_at: string | null };
export type Sale = { id: string; s_date: string; product_id: string | null; qty: number; price: number; amount: number; memo: string | null; hospital_id: string | null; account_id: string | null; src: string | null };
export type FileRow = { id: string; account_id: string | null; name: string; url: string; kind: string | null; size: number | null; mime: string | null; created_at: string; extra: { storage?: string } | null };
export type PriceRow = { id: string; account_id: string; product_id: string; effective: string; old_price: number | null; new_price: number | null; reason: string | null; created_at: string };

const LCOLS = 'id,account_id,product_id,stage,situ,price,offer_price,installed_at,expiry,supply,dealer_id,units,comp_use,comp_maker,comp_model,oc_use,oc_name,note,updated_at';
export const useAccLinks = (id: string) => useQuery({ queryKey: ['acc-links', id], queryFn: async () => (ok(await supabase.from('account_products').select(LCOLS).eq('account_id', id).order('pos')).data ?? []) as LinkFull[] });
// 이 거래처 매출: 직접 매출 + (병원이면) 대리점 매출 중 이 병원으로 지정된 것
export const useAccSales = (id: string) => useQuery({ queryKey: ['acc-sales', id], queryFn: async () => (ok(await supabase.from('erp_sales').select('id,s_date,product_id,qty,price,amount,memo,hospital_id,account_id,src').or(`account_id.eq.${id},hospital_id.eq.${id}`).order('s_date', { ascending: false }).limit(2000)).data ?? []) as Sale[] });
export const useAccFiles = (id: string) => useQuery({ queryKey: ['acc-files', id], queryFn: async () => (ok(await supabase.from('files').select('id,account_id,name,url,kind,size,mime,created_at,extra').eq('account_id', id).is('journal_id', null).order('created_at', { ascending: false })).data ?? []) as FileRow[] });
export const useAccPrices = (id: string) => useQuery({ queryKey: ['acc-prices', id], queryFn: async () => (ok(await supabase.from('price_history').select('id,account_id,product_id,effective,old_price,new_price,reason,created_at').eq('account_id', id).order('effective', { ascending: false })).data ?? []) as PriceRow[] });

// ---- 품목 연결 고치기 (upsertLink_ + setStage 로그) ----
export type LinkIn = Partial<LinkFull> & { _why?: string; _eff?: string };
export async function saveLink(prev0: LinkFull, x: LinkIn, names: { product: string; oldLab: string; newLab: string }) {
  const prev = { ...prev0 };   // 고치기 전 값 (저장 뒤 비교용)
  const num = (v: any) => { const s = String(v ?? '').replace(/[^\d.]/g, ''); return s === '' ? null : Number(s) || 0; };
  const row: any = { stage: x.stage ?? prev.stage, situ: t(x.situ), price: num(x.price), offer_price: num(x.offer_price), installed_at: t(x.installed_at), expiry: t(x.expiry), units: t(x.units), note: t(x.note), updated_at: now() };
  const comp = x.comp_use === '사용중' || x.comp_use === '없음' ? x.comp_use : null;
  Object.assign(row, { comp_use: comp, comp_maker: comp === '사용중' ? t(x.comp_maker) : null, comp_model: comp === '사용중' ? t(x.comp_model) : null });
  ok(await supabase.from('account_products').update(row).eq('id', prev.id));
  const a = Number(prev.price) || 0, b = Number(row.price) || 0;   // 단가가 바뀌면 이력 한 줄
  if (a !== b) ok(await supabase.from('price_history').insert({ id: newId('PH'), account_id: prev.account_id, product_id: prev.product_id, effective: x._eff || today(), old_price: a, new_price: b, reason: (x._why || '직접 수정').slice(0, 80), created_at: now(), pos: Date.now() }));
  if (row.stage !== prev.stage || (row.situ ?? '') !== (prev.situ ?? '')) {   // 변경 로그 (활동 탭의 '변경 로그'에만)
    const content = (row.situ || prev.situ ? `[상황 변경] ${names.product}: ${names.oldLab} → ${names.newLab}` + (row.stage !== prev.stage ? ` (${prev.stage} → ${row.stage})` : '') : `[단계 변경] ${names.product}: ${prev.stage} → ${row.stage}`);
    ok(await supabase.from('activities').insert({ id: newId('T'), act_date: today(), account_id: prev.account_id, product_id: prev.product_id, type: '로그', content, created_at: now(), pos: Date.now() }));
  }
}

// ---- 📅 다음 컨택 (+ 구글 캘린더 [JC] 종일 일정) ----
const contactTitle = (tags: CalTag[], a: { name: string; next_todo: string | null }) => { const raw = a.name + (a.next_todo ? ' · ' + a.next_todo : ''); return fmtOf(tags, '컨택') ? tagTitle(tags, '컨택', raw, a.name, { 할일: a.next_todo ?? '' }) : '[JC] ' + raw; };
async function calCfg() { const { data } = await supabase.from('settings').select('key,value').in('key', ['CAL_TAGS', 'CAL_CONTACT']); const m = Object.fromEntries((data ?? []).map(r => [r.key, r.value]));
  const tags = (Array.isArray(m.CAL_TAGS) && m.CAL_TAGS.length ? m.CAL_TAGS : [['컨택', '#2a78d6']]) as CalTag[]; return { tags, cal: tags.find(x => x[0] === '컨택')?.[2] || (typeof m.CAL_CONTACT === 'string' && m.CAL_CONTACT) || 'primary' }; }
export async function syncContact(id: string) {   // 다음 컨택일이 있으면 일정을 만들거나 맞추고, 없으면 지움 → 캘린더 오류 문구('' = 잘 됨)
  const { data: a } = await supabase.from('accounts').select('id,name,next_date,next_todo,cal_event_id').eq('id', id).single();
  if (!a) return '';
  try {
    const { tags, cal } = await calCfg(); let gid = toApiId(a.cal_event_id);
    if (!a.next_date) { if (gid) { await gcal({ action: 'delete', calId: cal, id: gid }).catch(() => null); ok(await supabase.from('accounts').update({ cal_event_id: null, cal_synced: null }).eq('id', id)); } return ''; }
    const event = { title: contactTitle(tags, a), description: tagDesc(tags, '컨택', { 거래처: a.name, 할일: a.next_todo ?? '' }), date: a.next_date, accountIds: [a.id], tag: '컨택' };
    try { gid = gid ? (await gcal<{ id: string }>({ action: 'update', id: gid, calId: cal, event })).id : (await gcal<{ id: string }>({ action: 'create', calId: cal, event })).id; }
    catch { gid = (await gcal<{ id: string }>({ action: 'create', calId: cal, event })).id; }
    ok(await supabase.from('accounts').update({ cal_event_id: toAppId(gid), cal_synced: a.next_date + '|' + (a.next_todo ?? '') }).eq('id', id)); return '';
  } catch (e) { return String((e as Error)?.message ?? e); }
}
export async function setNext(a: Pick<Account, 'id'>, date: string, todo: string) {
  ok(await supabase.from('accounts').update({ next_date: date || null, next_todo: date ? t(todo) : null }).eq('id', a.id));
  return syncContact(a.id);
}
export const snooze = (a: Account, n: number) => setNext(a, addDays(a.next_date && a.next_date > today() ? a.next_date : today(), n), a.next_todo ?? '');

// ---- 📝 활동 고치기 · 지우기 ----
export async function updateActivity(id: string, x: { act_date: string; type: string; content: string; product_id: string | null }) {
  ok(await supabase.from('activities').update({ act_date: x.act_date, type: x.type, content: x.content.trim(), product_id: x.product_id || null }).eq('id', id));
}
export async function deleteActivity(id: string) {
  ok(await supabase.from('activities').delete().eq('issue_id', id));   // 이슈면 팔로업 기록도
  ok(await supabase.from('activities').delete().eq('id', id));
}

// ---- 📎 파일 (저장소 'attach' · 10년 링크) · 🔗 링크 ----
export async function uploadAccFile(accountId: string, f: File) {
  if (f.size > 20e6) throw new Error('20MB까지 올릴 수 있어요.');
  const id = newId('F'), path = `accounts/${accountId}/${id}-${f.name.replace(/[^\w.\-가-힣]/g, '_')}`;
  ok(await supabase.storage.from('attach').upload(path, f, { contentType: f.type || 'application/octet-stream' }));
  const { data: s } = await supabase.storage.from('attach').createSignedUrl(path, 3600 * 24 * 365 * 10);
  ok(await supabase.from('files').insert({ id, account_id: accountId, name: f.name, url: s?.signedUrl ?? '', kind: /^image\//.test(f.type) ? '사진' : /pdf/.test(f.type) ? 'PDF' : '파일', size: f.size, mime: f.type, created_at: now(), extra: { storage: path }, pos: Date.now() }));
}
export async function addFileLink(accountId: string, name: string, url: string) {
  if (!/^https?:\/\//.test(url.trim())) throw new Error('http로 시작하는 주소를 넣어 주세요.');
  ok(await supabase.from('files').insert({ id: newId('F'), account_id: accountId, name: name.trim() || url.trim(), url: url.trim(), kind: '링크', created_at: now(), pos: Date.now() }));
}
export async function deleteFile(f: FileRow) {   // 우리 저장소에 올린 파일만 실제로 지움 (드라이브 파일은 그대로)
  if (f.extra?.storage) await supabase.storage.from('attach').remove([f.extra.storage]);
  ok(await supabase.from('files').delete().eq('id', f.id));
}

// ---- 🏷️ 이 거래처로 나간 Lot (리콜·회수 확인용) — 원장 lot_alloc → lines → slips ----
export type AccLot = { lotId: string; lotNo: string; expiry: string | null; productId: string; q: number; n: number; last: string; via: boolean };
export const useAccLots = (id: string) => useQuery({ queryKey: ['acc-lots', id], queryFn: async () => {
  const sel = 'id,qty,lot_id,lots(lot_no,expiry,product_id),lines!inner(direction,hospital_id,product_id,slips!inner(slip_date,kind,account_id))';
  const [a, b] = await Promise.all([supabase.from('lot_alloc').select(sel).eq('lines.slips.account_id', id).eq('lines.slips.kind', 'sale'),
    supabase.from('lot_alloc').select(sel).eq('lines.hospital_id', id).eq('lines.slips.kind', 'sale')]);
  if (a.error) throw a.error; if (b.error) throw b.error;
  const m = new Map<string, AccLot>(), seen = new Set<number>();
  [...(a.data ?? []).map((x: any) => [x, false] as const), ...(b.data ?? []).map((x: any) => [x, true] as const)].forEach(([x, via]: readonly [any, boolean]) => {
    if (!x.lot_id || !x.lots || seen.has(x.id)) return; seen.add(x.id); const q = -Number(x.lines.direction) * (Number(x.qty) || 0), d = String(x.lines.slips.slip_date).slice(0, 10);
    const r = m.get(x.lot_id) ?? { lotId: x.lot_id, lotNo: x.lots.lot_no, expiry: x.lots.expiry, productId: x.lots.product_id, q: 0, n: 0, last: '', via: via && x.lines.slips.account_id !== id };
    r.q += q; r.n++; if (d > r.last) r.last = d; m.set(x.lot_id, r); });
  return [...m.values()].filter(r => r.q).sort((x, z) => z.last.localeCompare(x.last));
} });
