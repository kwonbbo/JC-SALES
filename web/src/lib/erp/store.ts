// 📥 ERP 가져오기 · 되돌리기 · 원장 만들기 — 지금 앱 서버(server.gs)의 erpImport · erpImportBuy_ · erpStockImport · ledgerLink_ · erpUndo_ · sbLedgerBuild_를 그대로 옮김
// 원본 표: erp_sales(매출) · erp_buys(매입) · stock_log(재고기록) · lots · products · accounts → 원장(slips · lines · lot_alloc)은 ledger_replace로 통째로 바꿈
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from '../supabase';
import { newId } from '../data';
import { today } from '../format';
import type { Block, SaleRow } from './parse';

const ok = <T extends { error: any }>(r: T) => { if (r.error) throw r.error; return r; };
const nowIso = () => new Date().toISOString();
const date_ = (v: any, def = '') => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : def;
const sbN = (v: any) => { const s = String(v == null ? '' : v).replace(/,/g, '').trim(); if (s === '') return null; const n = Number(s); return isFinite(n) ? n : null; };
const sbS = (v: any) => { const s = String(v == null ? '' : v); return s === '' ? null : s; };
const sbD = (v: any) => { const s = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };
const alias = (cur: any, name: string) => { const a = String(cur || '').split('|').map(x => x.trim()).filter(Boolean); if (!a.includes(name)) a.push(name); return a.join('|'); };

// ---- 표 ↔ 지금 앱 모양(같은 이름을 써야 옮긴 코드가 그대로 돎) ----
export type Acc = { id: string; name: string; kind: string; erpName: string; parentId: string };
export type Prod = { id: string; name: string; spec: string; type: string; erpName: string; gtin: string; stock: number; safety: number };
export type Lot = { id: string; productId: string; lot: string; expiry: string; qty: number };
export type Sale = { id: string; date: string; accountId: string; productId: string; qty: number; price: number; amount: number; memo: string; hospitalId: string; src: string; erpKey: string; batchId: string; slip: string; lots: string; priceOk: string };
export type Buy = { id: string; date: string; vendor: string; productId: string; qty: number; price: number; amount: number; memo: string; src: string; erpKey: string; batchId: string; slip: string; lots: string };
export type SLog = { id: string; date: string; productId: string; delta: number; after: number; reason: string; ref: string; lot: string; who: string; src: string; erpKey: string; batchId: string; slip: string };
export type Src = { acc: Acc[]; prod: Prod[]; lots: Lot[]; sales: Sale[]; buys: Buy[]; stockLog: SLog[] };

async function all(table: string, cols: string) {
  const out: any[] = []; for (let i = 0; ; i += 1000) { const { data, error } = await supabase.from(table).select(cols).range(i, i + 999); if (error) throw error; out.push(...(data ?? [])); if (!data || data.length < 1000) break; } return out; }
const s = (v: any) => v == null ? '' : String(v), n = (v: any) => Number(v) || 0;
export async function loadSrc(): Promise<Src> {
  const [a, p, l, sa, bu, sl] = await Promise.all([
    all('accounts', 'id,name,kind,erp_name,parent_id'), all('products', 'id,name,spec,type,erp_name,gtin,stock_legacy,safety'), all('lots', 'id,product_id,lot_no,expiry,qty'),
    all('erp_sales', 'id,s_date,account_id,product_id,qty,price,amount,memo,hospital_id,src,erp_key,batch_id,slip,lots,price_ok,created_at,pos'),
    all('erp_buys', 'id,b_date,vendor,product_id,qty,price,amount,memo,src,erp_key,batch_id,slip,lots,created_at,pos'),
    all('stock_log', 'id,l_date,product_id,delta,after_qty,reason,ref,lot,who,src,erp_key,batch_id,slip,created_at,pos')]);
  const byPos = (x: any, y: any) => (Number(x.pos) || 0) - (Number(y.pos) || 0) || s(x.created_at).localeCompare(s(y.created_at));   // 시트 순서 = pos
  return {
    acc: a.map(x => ({ id: x.id, name: s(x.name), kind: s(x.kind), erpName: s(x.erp_name), parentId: s(x.parent_id) })),
    prod: p.map(x => ({ id: x.id, name: s(x.name), spec: s(x.spec), type: s(x.type), erpName: s(x.erp_name), gtin: s(x.gtin).replace(/^'/, ''), stock: n(x.stock_legacy), safety: n(x.safety) })),
    lots: l.map(x => ({ id: x.id, productId: s(x.product_id), lot: s(x.lot_no), expiry: s(x.expiry).slice(0, 10), qty: n(x.qty) })),
    sales: sa.sort(byPos).map(x => ({ id: x.id, date: s(x.s_date).slice(0, 10), accountId: s(x.account_id), productId: s(x.product_id), qty: n(x.qty), price: n(x.price), amount: n(x.amount), memo: s(x.memo), hospitalId: s(x.hospital_id), src: s(x.src), erpKey: s(x.erp_key), batchId: s(x.batch_id), slip: s(x.slip), lots: s(x.lots), priceOk: s(x.price_ok) })),
    buys: bu.sort(byPos).map(x => ({ id: x.id, date: s(x.b_date).slice(0, 10), vendor: s(x.vendor), productId: s(x.product_id), qty: n(x.qty), price: n(x.price), amount: n(x.amount), memo: s(x.memo), src: s(x.src), erpKey: s(x.erp_key), batchId: s(x.batch_id), slip: s(x.slip), lots: s(x.lots) })),
    stockLog: sl.sort(byPos).map(x => ({ id: x.id, date: s(x.l_date).slice(0, 10), productId: s(x.product_id), delta: n(x.delta), after: n(x.after_qty), reason: s(x.reason), ref: s(x.ref), lot: s(x.lot), who: s(x.who), src: s(x.src), erpKey: s(x.erp_key), batchId: s(x.batch_id), slip: s(x.slip) })),
  };
}
let POS = Date.now();
const pos = () => POS++;
const saleRow = (x: Sale) => ({ id: x.id, s_date: x.date, account_id: x.accountId || null, product_id: x.productId || null, qty: x.qty, price: x.price, amount: x.amount, memo: sbS(x.memo), hospital_id: sbS(x.hospitalId), src: sbS(x.src), erp_key: sbS(x.erpKey), batch_id: sbS(x.batchId), slip: sbS(x.slip), lots: sbS(x.lots), created_at: nowIso(), pos: pos() });
const buyRow = (x: Buy) => ({ id: x.id, b_date: x.date, vendor: sbS(x.vendor), product_id: x.productId || null, qty: x.qty, price: x.price, amount: x.amount, memo: sbS(x.memo), src: sbS(x.src), erp_key: sbS(x.erpKey), batch_id: sbS(x.batchId), slip: sbS(x.slip), lots: sbS(x.lots), created_at: nowIso(), pos: pos() });
const logRow = (x: SLog) => ({ id: x.id, l_date: x.date, product_id: x.productId, delta: x.delta, after_qty: x.after, reason: sbS(x.reason), ref: sbS(x.ref), lot: sbS(x.lot), who: sbS(x.who), src: sbS(x.src), erp_key: sbS(x.erpKey), batch_id: sbS(x.batchId), slip: sbS(x.slip), created_at: nowIso(), pos: pos() });
async function insertMany(table: string, rows: any[]) { for (let i = 0; i < rows.length; i += 500) ok(await supabase.from(table).insert(rows.slice(i, i + 500))); }

// ---- 가져오기 이력 (settings ERP_LOG · 지금 앱과 같이 씀) ----
export type Batch = { id: string; at: string; kind: 'sales' | 'buy' | 'stock'; mode?: string; pfrom?: string; empty?: boolean; file: string; fileId: string; period: string; from: string; to: string; n: number; dup: number; skip: number; dropped: number; amount: number; moves?: number; fresh?: number; by?: string };
export async function getLog(): Promise<Batch[]> { const { data } = await supabase.from('settings').select('value').eq('key', 'ERP_LOG').maybeSingle(); return Array.isArray(data?.value) ? data!.value as Batch[] : []; }
async function saveLog(log: Batch[]) { ok(await supabase.from('settings').upsert({ key: 'ERP_LOG', value: log.slice(0, 40), updated_at: nowIso() }, { onConflict: 'key' })); }
const nowKr = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');

// ---- 이름 맞추기 저장 (+ '새로 등록') ----
async function applyAccMap(src: Src, amap: Record<string, string>) {
  for (const name of Object.keys(amap)) {
    const v = String(amap[name] || ''); if (!v) continue;
    if (v.startsWith('new:')) { const kind = v.slice(4) === '대리점' ? '대리점' : '직납', id = newId('A');
      ok(await supabase.from('accounts').insert({ id, name, kind, memo: 'ERP 가져오기로 자동 등록', erp_name: name, created_at: nowIso(), pos: pos() }));
      src.acc.push({ id, name, kind, erpName: name, parentId: '' }); amap[name] = id; continue; }
    const a = src.acc.find(x => x.id === v); if (!a) { amap[name] = ''; continue; }
    if (a.name !== name) { const al = alias(a.erpName, name); if (al !== a.erpName) { ok(await supabase.from('accounts').update({ erp_name: al }).eq('id', a.id)); a.erpName = al; } }
  }
}
async function applyProdMap(src: Src, pmap: Record<string, string>, allowNew = true) {
  for (const name of Object.keys(pmap)) {
    let v = String(pmap[name] || ''); if (!v) continue;
    if (v.startsWith('new:') && allowNew) { const type = v.slice(4) === '장비' ? '장비' : '소모품'; v = newId('P');
      ok(await supabase.from('products').insert({ id: v, name, type, active: true, erp_name: name, created_at: nowIso(), pos: pos() }));
      src.prod.push({ id: v, name, spec: '', type, erpName: name, gtin: '', stock: 0, safety: 0 }); pmap[name] = v; }
    const x = src.prod.find(q => q.id === v); if (!x) { pmap[name] = ''; continue; }
    if (!name.startsWith('GTIN ') && x.name !== name) { const al = alias(x.erpName, name); if (al !== x.erpName) { ok(await supabase.from('products').update({ erp_name: al }).eq('id', x.id)); x.erpName = al; } }
  }
}

// ---- 매출 · 매입 가져오기 (erpImport · erpImportBuy_) ----
export type SalesIn = { kind: 'sales' | 'buy'; file: { id: string; name: string }; period: string; rows: SaleRow[]; amap: Record<string, string>; pmap: Record<string, string>; dropManual?: boolean; by?: string };
export async function importSales(p: SalesIn): Promise<Batch> {
  const src = await loadSrc(), log = await getLog(), rows = p.rows, amap = { ...p.amap }, pmap = { ...p.pmap };
  if (!rows.length) {   // 빈 파일 = 그 기간 거래 없음
    if (!p.file.id) throw new Error('가져올 줄이 없어요.');
    const b: Batch = { id: newId('B'), at: nowKr(), kind: p.kind, empty: true, file: p.file.name.slice(0, 80), fileId: p.file.id, period: p.period.slice(0, 40), from: '', to: '', n: 0, dup: 0, skip: 0, dropped: 0, amount: 0, by: p.by };
    await saveLog([b, ...log]); return b;
  }
  if (rows.length > 3000) throw new Error('한 번에 3,000줄까지만 가져올 수 있어요. 기간을 나눠서 받아주세요.');
  await applyProdMap(src, pmap);
  if (p.kind === 'sales') await applyAccMap(src, amap);
  const byId = new Map(src.acc.map(a => [a.id, a])), have = new Set((p.kind === 'buy' ? src.buys : src.sales).map(x => x.erpKey).filter(Boolean));
  const batchId = newId('B'), addS: Sale[] = [], addB: Buy[] = []; let dup = 0, skip = 0, amount = 0, minD = '9', maxD = '';
  rows.forEach(r => {
    const date = date_(r.date), pid = pmap[r.prod], qty = Number(r.qty) || 0, supply = Math.round(Number(r.supply) || 0);
    if (!date || !r.key) { skip++; return; }
    if (date < minD) minD = date; if (date > maxD) maxD = date;
    if (have.has(r.key)) { dup++; return; }
    if (p.kind === 'buy') { if (!pid) { skip++; return; } have.add(r.key);
      addB.push({ id: newId('BU'), date, vendor: String(r.acc || '').slice(0, 60), productId: pid, qty, price: qty ? Math.round(supply / qty) : 0, amount: supply, memo: '', src: 'ERP', erpKey: r.key, batchId, slip: r.slip || '', lots: '' });
      amount += supply; return; }
    const aid = amap[r.acc];
    if (!aid || !byId.get(aid) || !pid) { skip++; return; }
    have.add(r.key);
    let hospitalId = '', memo = '';
    const base = { id: newId('S'), date, productId: pid, qty, price: Math.round(Number(r.price) || (qty ? supply / qty : 0)), amount: supply, src: 'ERP', erpKey: r.key, batchId, slip: r.slip || '', lots: '', priceOk: '' };
    const A0 = byId.get(aid)!;
    if (A0.kind === '간납') {   // 간납업체 매출 → 소속 병원의 직납 매출로
      const sib = src.acc.filter(x => x.kind === '간납' && (x.id === A0.id || (x.erpName && A0.erpName && x.erpName === A0.erpName) || x.name === A0.name));
      const sh = r.ship && amap[r.ship] ? amap[r.ship] : '';
      const pick = sib.find(x => x.parentId === sh) || (sib.length === 1 || !r.ship ? A0 : null);
      if (!pick || !byId.get(pick.parentId)) { skip++; have.delete(r.key); return; }
      addS.push({ ...base, accountId: pick.parentId, memo: '간납: ' + pick.name, hospitalId: '' }); amount += supply; return;
    }
    const shipA = r.ship && amap[r.ship] ? byId.get(amap[r.ship]) : undefined;
    if (A0.kind === '대리점' && shipA && shipA.kind !== '대리점') hospitalId = shipA.id;
    else if (r.ship && r.ship !== r.acc) memo = '실납처: ' + String(r.ship).slice(0, 60);
    addS.push({ ...base, accountId: aid, memo, hospitalId }); amount += supply;
  });
  let dropped = 0;
  if (p.kind === 'sales' && p.dropManual && addS.length) { const drop = src.sales.filter(x => !x.src && x.date >= minD && x.date <= maxD).map(x => x.id);
    for (let i = 0; i < drop.length; i += 200) ok(await supabase.from('erp_sales').delete().in('id', drop.slice(i, i + 200)));
    dropped = drop.length; src.sales = src.sales.filter(x => !drop.includes(x.id)); }
  if (addS.length) { await insertMany('erp_sales', addS.map(saleRow)); src.sales.push(...addS); }
  if (addB.length) { await insertMany('erp_buys', addB.map(buyRow)); src.buys.push(...addB); }
  const added = p.kind === 'buy' ? addB : addS;
  if (added.length) await ledgerLink(src, [...new Set(added.map(x => x.productId))], minD, maxD);
  if (p.file.id) log.forEach(b => { if (b.fileId === p.file.id) b.skip = skip; });
  const b: Batch = { id: batchId, at: nowKr(), kind: p.kind, file: p.file.name.slice(0, 80), fileId: p.file.id, period: p.period.slice(0, 40), from: minD === '9' ? '' : minD, to: maxD, n: added.length, dup, skip, dropped, amount, by: p.by };
  await saveLog([b, ...log]);
  await rebuildLedger(src);
  return b;
}

// ---- 재고 파일 가져오기 (erpStockImport) ----
export type StockIn = { file: { id: string; name: string }; period: string; from: string; until: string; mode: 'bal' | 'base' | 'delta'; zeroNeg?: boolean; pmap: Record<string, string>; blocks: Block[]; by?: string };
export async function importStock(p: StockIn): Promise<Batch> {
  const blocks = p.blocks, pmap = { ...p.pmap };
  if (!blocks.length) throw new Error('가져올 Lot이 없어요.');
  const src = await loadSrc(), log = await getLog();
  await applyProdMap(src, pmap, false);
  const pm = new Map(src.prod.map(x => [x.id, x])), have = new Set<string>(), erpBefore = new Set<string>();
  src.stockLog.forEach(l => { if (l.erpKey) have.add(l.erpKey); if (l.src === 'ERP') erpBefore.add(l.productId); });
  const batchId = newId('B'), until = date_(p.until) || today(), add: SLog[] = [], gtinSet: Record<string, string> = {};
  const mode = p.mode === 'base' || p.mode === 'delta' ? p.mode : 'bal', from0 = date_(p.from) || until;
  if (mode !== 'base') { const fam = (m?: string) => m === 'delta' ? 'delta' : m === 'base' ? 'base' : 'bal', fid = p.file.id;
    const hit = log.find(b => b.kind === 'stock' && fam(b.mode) !== mode && fam(b.mode) !== 'base' && (!fid || b.fileId !== fid) && String(b.pfrom || b.from || '0') <= until && from0 <= String(b.to || '9'));
    if (hit) throw new Error('이 기간은 이미 다른 재고 파일(' + hit.file + ')로 반영했어요. 재고수불부와 로트 내역현황을 같은 달에 둘 다 넣으면 두 번 빠져요 — 그 이력을 먼저 되돌려 주세요.'); }
  const after: Record<string, number> = {};
  if (mode === 'base') src.stockLog.forEach(l => { if (l.src === 'ERP' && l.erpKey && l.date >= from0) { const k = l.productId + '\u0001' + l.lot; after[k] = (after[k] || 0) + l.delta; } });
  let dup = 0, skip = 0, moves = 0, minD = '9', freshN = 0;
  const byP: Record<string, Block[]> = {};
  blocks.forEach(b => { const pid = pmap[b.name]; if (!pid || !pm.get(pid)) { skip++; return; } (byP[pid] = byP[pid] || []).push(b);
    if (b.gtin && !pm.get(pid)!.gtin && !gtinSet[pid]) gtinSet[pid] = String(b.gtin).replace(/\D/g, ''); });
  const pids = Object.keys(byP), lotSaves: { id: string; isNew: boolean; product_id: string; lot_no: string; expiry: string | null; qty: number }[] = [], prodSaves: Record<string, any> = {};
  const saveLot = (L: Lot | undefined, pid: string, lot: string, expiry: string, qty: number) => {
    if (L) { lotSaves.push({ id: L.id, isNew: false, product_id: pid, lot_no: lot, expiry: expiry || null, qty }); L.qty = qty; L.expiry = expiry; }
    else { const id = newId('LT'); lotSaves.push({ id, isNew: true, product_id: pid, lot_no: lot, expiry: expiry || null, qty }); src.lots.push({ id, productId: pid, lot, expiry, qty }); } };
  pids.forEach(pid => {
    const P0 = pm.get(pid)!; let stock = P0.stock; const tgt: Record<string, { bal: number; expiry: string }> = {}, moved: Record<string, number> = {}, plots = src.lots.filter(l => l.productId === pid);
    const fresh = !plots.some(l => l.qty) && !stock && !erpBefore.has(pid); if (fresh) freshN++;
    byP[pid].forEach(b => {
      const lot = String(b.lot || '').trim(); if (!lot) return;
      const t = tgt[lot] = tgt[lot] || { bal: 0, expiry: '' }, bal = mode === 'base' ? Number(b.carry) || 0 : Number(b.bal) || 0;
      t.bal += p.zeroNeg && bal < 0 ? 0 : bal; if (!t.expiry && b.expiry) t.expiry = date_(b.expiry);
      (mode === 'base' ? [] : b.moves || []).forEach(m => {
        const key = String(m.key || ''); if (!key) return; if (have.has(key)) { dup++; return; } have.add(key);
        const d = (Number(m.inQ) || 0) - (Number(m.outQ) || 0); if (!d) return; const dt = date_(m.date) || until;
        if (dt < minD) minD = dt; stock += d; moved[lot] = (moved[lot] || 0) + d; moves++;
        add.push({ id: newId('SL'), date: dt, productId: pid, delta: d, after: stock, reason: ('ERP ' + (m.kind || '입출고') + (m.memo ? ' · ' + m.memo : '')).slice(0, 120), ref: '', lot, who: String(m.acc || '').slice(0, 60), src: 'ERP', erpKey: key, batchId, slip: String(m.slip || '') });
      });
    });
    if (mode === 'delta') {
      Object.keys(tgt).forEach(lot => { const L = plots.find(l => l.lot === lot), d = moved[lot] || 0, e = tgt[lot].expiry;
        if (L) { if (d || (e && e !== L.expiry && !L.expiry)) saveLot(L, pid, lot, L.expiry || e || '', L.qty + d); } else saveLot(undefined, pid, lot, e || '', d); });
      prodSaves[pid] = { stock_legacy: stock, stock_at: until, ...(gtinSet[pid] ? { gtin: gtinSet[pid] } : {}) }; P0.stock = stock; return;
    }
    if (mode === 'base') Object.keys(tgt).forEach(lot => { tgt[lot].bal += after[pid + '\u0001' + lot] || 0; });
    plots.forEach(l => { const k = pid + '\u0001' + l.lot; if (mode === 'base' && !tgt[l.lot] && after[k]) tgt[l.lot] = { bal: after[k], expiry: '' }; });
    const adjD = mode === 'base' ? from0 : until, adjR = mode === 'base' ? 'ERP 기초 재고 (' + from0 + ')' : fresh ? 'ERP 재고 맞춤 (첫 반영)' : 'ERP 재고 맞춤';
    const names = Object.keys(tgt); plots.forEach(l => { if (!names.includes(l.lot)) names.push(l.lot); });
    let total = 0;
    names.forEach(lot => {
      const L = plots.find(l => l.lot === lot), cur = L ? L.qty : 0, want = tgt[lot] ? tgt[lot].bal : 0, res = want - (cur + (moved[lot] || 0));
      total += want;
      if (res) { stock += res; add.push({ id: newId('SL'), date: adjD, productId: pid, delta: res, after: stock, reason: adjR, ref: '', lot, who: '', src: 'ERP', erpKey: '', batchId, slip: '' }); }
      if (L) { if (L.qty !== want || (tgt[lot] && tgt[lot].expiry && tgt[lot].expiry !== L.expiry)) saveLot(L, pid, lot, (tgt[lot] && tgt[lot].expiry) || L.expiry || '', want); }
      else if (tgt[lot]) saveLot(undefined, pid, lot, tgt[lot].expiry || '', want);
    });
    if (stock !== total) { add.push({ id: newId('SL'), date: adjD, productId: pid, delta: total - stock, after: total, reason: mode === 'base' ? adjR + ' · Lot 미지정' : fresh ? 'ERP 재고 맞춤 (첫 반영)' : 'ERP 재고 맞춤 (Lot 미지정)', ref: '', lot: '', who: '', src: 'ERP', erpKey: '', batchId, slip: '' }); stock = total; }
    prodSaves[pid] = { stock_legacy: stock, stock_at: until, ...(gtinSet[pid] ? { gtin: gtinSet[pid] } : {}) }; P0.stock = stock;
  });
  // 쓰기: Lot(새 것은 넣고 있는 것은 고침) → 품목 현재고 → 재고기록
  const now = nowIso();
  const last = new Map(lotSaves.map(l => [l.id, l]));   // 같은 Lot을 두 번 고쳤으면 마지막 값만
  const ins = [...last.values()].filter(l => l.isNew).map(({ isNew: _n, ...l }) => ({ ...l, created_at: now, updated_at: now, pos: pos() }));
  if (ins.length) await insertMany('lots', ins);
  for (const l of [...last.values()].filter(l => !l.isNew)) ok(await supabase.from('lots').update({ qty: l.qty, expiry: l.expiry, updated_at: now }).eq('id', l.id));
  for (const [pid, o] of Object.entries(prodSaves)) ok(await supabase.from('products').update({ ...o, updated_at: now }).eq('id', pid));
  if (add.length) { await insertMany('stock_log', add.map(logRow)); src.stockLog.push(...add); }
  if (pids.length) await ledgerLink(src, pids, p.from || (minD === '9' ? until : minD), until);
  const b: Batch = { id: batchId, at: nowKr(), kind: 'stock', mode, pfrom: from0, file: p.file.name.slice(0, 80), fileId: p.file.id, period: p.period.slice(0, 40),
    from: mode === 'base' ? from0 : minD === '9' ? '' : minD, to: until, n: pids.length, moves, fresh: freshN, dup, skip, dropped: 0, amount: 0, by: p.by };
  await saveLog([b, ...log]);
  await rebuildLedger(src);
  return b;
}

// ---- 🔗 매출·매입 줄에 Lot 붙이기 (ledgerLink_) — 결과는 erp_sales/erp_buys.lots ----
async function ledgerLink(src: Src, pids: string[], from: string, to: string) {
  await linkSide(src, 'sales', /^ERP 판매/, -1, pids, from, to); await linkSide(src, 'buys', /^ERP 구매/, 1, pids, from, to);
}
async function linkSide(src: Src, tbl: 'sales' | 'buys', re: RegExp, sign: number, pids: string[], from: string, to: string) {
  pids = pids.filter(Boolean); if (!pids.length) return 0;
  from = String(from || '0000'); to = String(to || '9999');
  const want = new Set(pids), exp: Record<string, string> = {}; src.lots.forEach(l => { exp[l.productId + '|' + l.lot] = String(l.expiry || '9999'); });
  const logs = src.stockLog.filter(l => l.src === 'ERP' && want.has(l.productId) && l.lot && re.test(l.reason || '') && l.delta * sign > 0);
  const rng = (l: SLog): [string, string] => { const sl = String(l.slip || ''); if (sl.startsWith('P:')) { const [a, b] = sl.slice(2).split('~'); return [a, b]; } const d = String(l.date); return [d.slice(0, 8) + '01', d.slice(0, 8) + '31']; };
  const rows = (src[tbl] as (Sale | Buy)[]).filter(x => want.has(x.productId) && Number(x.qty) > 0);
  const changes: [string, string][] = [];
  pids.forEach(pid => {
    const ls = logs.filter(l => l.productId === pid), ss = rows.filter(x => x.productId === pid).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const touch = ss.filter(x => x.date >= from && x.date <= to);
    if (!touch.length && !ls.length) return;
    const res: Record<string, any[] | null> = {}; ss.forEach(x => { res[x.id] = null; });
    const keep: Record<string, 1> = {}; ss.forEach(x => { let a: any[] = []; try { a = JSON.parse(x.lots || '[]') || []; } catch { /* */ } a = (Array.isArray(a) ? a : []).filter(l => l.how === 'manual' || l.how === 'none'); if (a.length) { res[x.id] = a; keep[x.id] = 1; } });
    const used: Record<number, 1> = {};
    ss.forEach(x => { if (!x.slip || keep[x.id]) return; ls.forEach((l, i) => { if (!used[i] && l.slip && !l.slip.startsWith('P:') && l.slip === x.slip) { (res[x.id] = res[x.id] || []).push({ lot: l.lot, qty: l.delta * sign, how: 'slip' }); used[i] = 1; } }); });
    const groups: Record<string, { r: [string, string]; pool: Record<string, number> }> = {};
    ls.forEach((l, i) => { if (used[i]) return; const r = rng(l), k = r.join('~'); (groups[k] = groups[k] || { r, pool: {} }).pool[l.lot] = (groups[k].pool[l.lot] || 0) + l.delta * sign; });
    Object.keys(groups).forEach(k => {
      const g = groups[k], rest = ss.filter(x => !res[x.id] && x.date >= g.r[0] && x.date <= g.r[1]);
      const lotsK = Object.keys(g.pool).filter(x => g.pool[x] > 0).sort((a, b) => (exp[pid + '|' + a] || '9999').localeCompare(exp[pid + '|' + b] || '9999') || a.localeCompare(b));
      const tot = lotsK.reduce((a, x) => a + g.pool[x], 0), single = rest.length === 1 && tot === Number(rest[0].qty);
      rest.forEach(x => { let need = Number(x.qty) || 0; const out: any[] = [];
        lotsK.forEach(lot => { if (need <= 0 || g.pool[lot] <= 0) return; const t = Math.min(need, g.pool[lot]); g.pool[lot] -= t; need -= t; out.push({ lot, qty: t, how: single ? 'qty' : 'auto' }); });
        if (out.length) { if (need > 0) out.push({ lot: '', qty: need, how: 'short' }); res[x.id] = out; } });
    });
    ss.forEach(x => { const v = res[x.id] ? JSON.stringify(res[x.id]) : ''; if (String(x.lots || '') !== v) { x.lots = v; changes.push([x.id, v]); } });
  });
  const table = tbl === 'sales' ? 'erp_sales' : 'erp_buys';
  for (const [id, v] of changes) ok(await supabase.from(table).update({ lots: v || null }).eq('id', id));
  return changes.length;
}

// ---- ↩ 되돌리기 (erpUndo_ · erpStockUndo_) — 최근 것부터 ----
export async function undoBatches(ids: string[]) {
  const log = await getLog(), order = log.map(b => b.id); ids = [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const src = await loadSrc();
  for (const batchId of ids) {
    const ls = src.stockLog.filter(l => l.batchId === batchId);
    if (ls.length) {
      const net: Record<string, number> = {}, pn: Record<string, number> = {};
      ls.forEach(l => { pn[l.productId] = (pn[l.productId] || 0) + l.delta; if (l.lot) { const k = l.productId + '\u0001' + l.lot; net[k] = (net[k] || 0) + l.delta; } });
      for (const k of Object.keys(net)) { const [pid, lot] = k.split('\u0001'), L = src.lots.find(x => x.productId === pid && x.lot === lot);
        if (L && net[k]) { L.qty -= net[k]; ok(await supabase.from('lots').update({ qty: L.qty, updated_at: nowIso() }).eq('id', L.id)); } }
      for (const pid of Object.keys(pn)) { const x = src.prod.find(q => q.id === pid); if (x && pn[pid]) { x.stock -= pn[pid]; ok(await supabase.from('products').update({ stock_legacy: x.stock, stock_at: today() }).eq('id', pid)); } }
      ok(await supabase.from('stock_log').delete().eq('batch_id', batchId)); src.stockLog = src.stockLog.filter(l => l.batchId !== batchId);
      const ds = ls.map(l => l.date).sort(); await ledgerLink(src, Object.keys(pn), ds[0].slice(0, 8) + '01', ds[ds.length - 1]);
    }
    ok(await supabase.from('erp_sales').delete().eq('batch_id', batchId)); ok(await supabase.from('erp_buys').delete().eq('batch_id', batchId));
    src.sales = src.sales.filter(x => x.batchId !== batchId); src.buys = src.buys.filter(x => x.batchId !== batchId);
  }
  const left = log.filter(b => !ids.includes(b.id)); await saveLog(left);
  await rebuildLedger(src);
  return log.filter(b => ids.includes(b.id) && b.fileId && !left.some(x => x.fileId === b.fileId)).map(b => b.fileId);   // '완료'에서 꺼낼 파일
}

// ---- 📒 원장 만들기 (sbLedgerBuild_) → ledger_replace ----
export function buildLedger(d: Src) {
  const A: Record<string, string> = {}, P: Record<string, string> = {}; d.acc.forEach(a => { A[a.id] = a.name || a.id; }); d.prod.forEach(p => { P[p.id] = p.name || p.id; });
  const num = (v: any) => sbN(v) || 0;
  const lotId: Record<string, string> = {}; d.lots.forEach(l => { const nn = String(l.lot || '').trim(); if (nn) lotId[l.productId + '|' + nn] = l.id; });
  const slips: Record<string, any> = {}, lines: any[] = [], allocs: any[] = [], cap: Record<string, any[]> = {}, seenLine: Record<string, number> = {};
  const st: Record<string, number> = { sale: 0, buy: 0, linked: 0, stockOnly: 0, extra: 0, noLot: 0, unlinked: 0, multiAcc: 0, dupLine: 0 };
  const slipOf = (no: string, o: any) => { if (!slips[no]) slips[no] = Object.assign({ slip_no: no, status: 'done', source: 'ERP', account_id: null, partner_name: null, memo: null, n: 0 }, o); return slips[no]; };
  const addLine = (ln: any) => { if (seenLine[ln.id]) { st.dupLine++; ln.id = ln.id + '~' + (++seenLine[ln.id]); } else seenLine[ln.id] = 1;
    const sx = slips[ln.slip_no]; sx.n++; ln.line_no = sx.n; lines.push(ln); return ln; };
  const capKey = (kind: string, slip: string, date: string | null, pid: string, dir: number) => kind + '|' + (slip || 'D' + date) + '|' + pid + '|' + dir;
  const money = (r: any, kind: 'sale' | 'buy', no: string, slip: string, extraSlip: any) => {
    const pid = P[r.productId] ? r.productId : null, q = num(r.qty), dir = kind === 'sale' ? (q < 0 ? 1 : -1) : (q < 0 ? -1 : 1);
    slipOf(no, extraSlip);
    const ln = addLine({ id: r.id, slip_no: no, product_id: pid, product_name: pid ? P[pid] : null, qty: Math.abs(q), direction: dir, unit_price: sbN(r.price), amount: sbN(r.amount),
      hospital_id: kind === 'sale' && A[r.hospitalId] ? r.hospitalId : null, price_ok: kind === 'sale' ? sbS(r.priceOk) : null, memo: sbS(r.memo), extra: { erp_key: r.erpKey || null, batch: r.batchId || null } });
    let man: any[] = []; try { man = JSON.parse(r.lots || '[]') || []; } catch { /* */ } man = (Array.isArray(man) ? man : []).filter(l => l.how === 'manual' || l.how === 'none');
    if (pid && ln.qty) { const k = capKey(kind, slip, sbD(r.date), pid, dir); (cap[k] = cap[k] || []).push({ ln, left: ln.qty, man, pid, slipNo: no }); }
    st[kind]++;
  };
  const multi: Record<string, Record<string, string>> = {};
  const saleNo = (slip: string, acc: string | null) => { const m = multi[slip] = multi[slip] || {}; const k = acc || '-'; if (!(k in m)) { const nn = Object.keys(m).length; m[k] = 'S:' + slip + (nn ? '/' + (nn + 1) : ''); if (nn) st.multiAcc++; } return m[k]; };
  d.sales.forEach(r => { const slip = String(r.slip || '').trim(), acc = A[r.accountId] ? r.accountId : null, no = slip ? saleNo(slip, acc) : 'S:APP-' + r.id;
    money(r, 'sale', no, slip, { slip_date: sbD(r.date) || '2000-01-01', kind: 'sale', source: r.src === 'ERP' && slip ? 'ERP' : 'app', account_id: acc, partner_name: acc ? A[acc] : null }); });
  d.buys.forEach(r => { const slip = String(r.slip || '').trim();
    money(r, 'buy', slip ? 'B:' + slip : 'B:APP-' + r.id, slip, { slip_date: sbD(r.date) || '2000-01-01', kind: 'buy', source: r.src === 'ERP' && slip ? 'ERP' : 'app', partner_name: sbS(r.vendor) }); });
  const KIND: [RegExp, string, string][] = [[/^(ERP\s*)?자가사용/, 'use', 'U'], [/^(ERP\s*)?창고이동/, 'move', 'M'], [/^(ERP\s*)?(판매|출고 완료)/, 'sale', 'S'], [/^(ERP\s*)?(구매|입고 완료)/, 'buy', 'B'], [/.*/, 'adjust', 'J']];
  d.stockLog.forEach((r: any) => {
    const reason = String(r.reason || ''), k = KIND.find(x => x[0].test(reason))!, delta = num(r.delta), pid = P[r.productId] ? r.productId : null;
    if (!delta || !pid) return;
    const slip = String(r.slip || '').trim(), date = sbD(r.date) || '2000-01-01', ln = String(r.lot || '').trim(), lot = ln ? lotId[pid + '|' + ln] || null : null, dir = delta < 0 ? -1 : 1;
    if (ln && !lot) st.noLot++;
    let need = Math.abs(delta), free = false;
    if (k[1] === 'sale' || k[1] === 'buy') {
      (cap[capKey(k[1], slip, date, pid, dir)] || []).forEach(c => { if (!need || !c.left) return; const t = Math.min(c.left, need); c.left -= t; need -= t; allocs.push({ line_id: c.ln.id, lot_id: lot, qty: t, how: 'slip' }); st.linked++; });
      if (!need) return;
      st.extra++;
      if ((cap[capKey(k[1], slip, date, pid, dir)] || []).length) free = true;
    } else st.stockOnly++;
    const srcK = r.src === 'ERP' && slip ? 'ERP' : 'app', no = k[2] + ':' + (srcK === 'ERP' ? slip : 'APP-' + (r.ref || r.id));
    const memo = reason.replace(/^ERP\s*/, '').replace(/^(판매|구매|재고조정|자가사용|창고이동 \((출고|입고)\)|출고 완료|입고 완료)\s*·?\s*/, '') || null, mb = k[1] === 'sale' || k[1] === 'buy';
    slipOf(no, { slip_date: date, kind: k[1], source: srcK, partner_name: sbS(r.who), memo: mb ? null : memo });
    const x = addLine({ id: r.id, slip_no: no, product_id: pid, product_name: P[pid], qty: need, direction: dir, unit_price: free ? 0 : null, amount: free ? 0 : null,
      memo: free ? '무상 ' + (k[1] === 'sale' ? '출고' : '입고') + ' (전표 수량보다 더 움직인 재고 · 금액 보상 등)' : mb ? '재고 이동만 있음 (' + (k[1] === 'sale' ? '매출' : '매입') + ' 줄 없음)' + (memo ? ' · ' + memo : '') : memo,
      extra: { erp_key: r.erpKey || null, batch: r.batchId || null, reason, free: free || undefined } });
    if (free) st.free = (st.free || 0) + need;
    allocs.push({ line_id: x.id, lot_id: lot, qty: need, how: 'slip' });
  });
  Object.keys(cap).forEach(k => cap[k].forEach(c => {
    c.man.forEach((m: any) => { if (m.how === 'none') { c.none = true; return; } const t = Math.min(c.left, Math.abs(num(m.qty))), ln = String(m.lot || '').trim(); if (!t || !ln) return;
      c.left -= t; allocs.push({ line_id: c.ln.id, lot_id: lotId[c.pid + '|' + ln] || null, qty: t, how: 'manual' }); st.manual = (st.manual || 0) + 1; });
    if (c.left && !c.none) st.unlinked++; }));
  return { slips: Object.keys(slips).map(k => { const o = { ...slips[k] }; delete o.n; return o; }), lines, allocs, stat: st };
}
export async function rebuildLedger(src?: Src) {
  const d = src ?? await loadSrc(), b = buildLedger(d);
  const { data, error } = await supabase.rpc('ledger_replace', { p_slips: b.slips, p_lines: b.lines, p_allocs: b.allocs });
  if (error) throw error;
  return { ...(data as object), stat: b.stat };
}

// ---- 🔍 원장 점검 — 새 앱이 만든 원장과 지금 원장을 비교만 (저장 안 함) ----
export async function checkLedger() {
  const b = buildLedger(await loadSrc());
  const [sl, ln, la] = await Promise.all([all('slips', 'slip_no,kind'), all('lines', 'id,slip_no,qty,direction,amount,product_id'), all('lot_alloc', 'line_id,lot_id,qty')]);
  const key = (l: any) => [l.slip_no, l.product_id ?? '', Number(l.qty) * Number(l.direction), Number(l.amount ?? 0)].join('|');
  const mine = new Map(b.lines.map((l: any) => [l.id, key(l)])), theirs = new Map(ln.map((l: any) => [l.id, key(l)]));
  const onlyNew = [...mine.keys()].filter(k => !theirs.has(k)), onlyOld = [...theirs.keys()].filter(k => !mine.has(k)), diff = [...mine.keys()].filter(k => theirs.has(k) && theirs.get(k) !== mine.get(k));
  const aKey = (a: any) => a.line_id + '|' + (a.lot_id ?? '') + '|' + Number(a.qty), cnt = (xs: any[]) => { const m: Record<string, number> = {}; xs.forEach(x => { const k = aKey(x); m[k] = (m[k] || 0) + 1; }); return m; };
  const am = cnt(b.allocs), ao = cnt(la), aDiff = [...new Set([...Object.keys(am), ...Object.keys(ao)])].filter(k => am[k] !== ao[k]).length;
  const sum = (xs: any[], f: (x: any) => number) => xs.reduce((a, x) => a + f(x), 0);
  return {
    now: { slips: sl.length, lines: ln.length, allocs: la.length, qty: sum(ln, l => Number(l.qty) * Number(l.direction)), amount: sum(ln, l => Number(l.amount) || 0) },
    built: { slips: b.slips.length, lines: b.lines.length, allocs: b.allocs.length, qty: sum(b.lines, l => Number(l.qty) * Number(l.direction)), amount: sum(b.lines, l => Number(l.amount) || 0) },
    onlyNew: onlyNew.slice(0, 20), onlyOld: onlyOld.slice(0, 20), diff: diff.slice(0, 20), nOnlyNew: onlyNew.length, nOnlyOld: onlyOld.length, nDiff: diff.length, aDiff, stat: b.stat,
    same: !onlyNew.length && !onlyOld.length && !diff.length && !aDiff && sl.length === b.slips.length,
  };
}
