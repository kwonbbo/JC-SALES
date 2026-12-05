// 📥 이카운트 엑셀 읽기 · 해석 — 지금 앱(index.html)의 readXlsx · erpParse* · gs1Parse를 그대로 옮김 (규칙이 같아야 두 앱 결과가 같음)
/* eslint-disable @typescript-eslint/no-explicit-any */
type Cell = string | number;
export type Rows = Cell[][];

// --- xlsx 읽기: zip 풀기(브라우저 내장 압축 해제) + 시트 XML → 2차원 배열 ---
export async function readXlsx(buf: ArrayBuffer): Promise<Rows> {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), td = new TextDecoder();
  let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('엑셀(.xlsx) 파일이 아니에요.');
  const n = dv.getUint16(e + 10, true); let o = dv.getUint32(e + 16, true); const ent: Record<string, { method: number; csize: number; lo: number }> = {};
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(o + 10, true), csize = dv.getUint32(o + 20, true), nl = dv.getUint16(o + 28, true), el = dv.getUint16(o + 30, true), cl = dv.getUint16(o + 32, true), lo = dv.getUint32(o + 42, true);
    ent[td.decode(u8.subarray(o + 46, o + 46 + nl))] = { method, csize, lo }; o += 46 + nl + el + cl;
  }
  const get = async (name: string) => { const x = ent[name]; if (!x) return '';
    const st = x.lo + 30 + dv.getUint16(x.lo + 26, true) + dv.getUint16(x.lo + 28, true), raw = u8.subarray(st, st + x.csize);
    if (x.method === 0) return td.decode(raw);
    return await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); };
  const xml = (t: string) => new DOMParser().parseFromString(t, 'application/xml');
  const ssT = await get('xl/sharedStrings.xml');
  const ss = ssT ? [...xml(ssT).getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].filter(t => t.parentNode?.nodeName !== 'rPh').map(t => t.textContent).join('')) : [];
  const sheet = Object.keys(ent).filter(k => /^xl\/worksheets\/sheet\d*\.xml$/.test(k)).sort((a, b) => (parseInt(a.replace(/\D/g, '')) || 0) - (parseInt(b.replace(/\D/g, '')) || 0))[0];
  if (!sheet) throw new Error('엑셀 안에서 시트를 찾지 못했어요.');
  const rows: Rows = [];
  [...xml(await get(sheet)).getElementsByTagName('row')].forEach(r => { const row: Cell[] = [];
    [...r.getElementsByTagName('c')].forEach(c => { const ref = (c.getAttribute('r') || '').replace(/\d/g, ''); let ci = 0; for (const ch of ref) ci = ci * 26 + ch.charCodeAt(0) - 64;
      const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0], vt = v ? v.textContent ?? '' : '';
      row[ci - 1] = t === 's' ? (ss[+vt] || '') : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(x => x.textContent).join('') : (t === 'str' || t === 'b' || t === 'e') ? vt : vt === '' ? '' : (isNaN(+vt) ? vt : +vt); });
    rows.push(Array.from(row, x => x === undefined ? '' : x)); });
  return rows;
}

const GS1_FIX: Record<string, number> = { '00': 18, '01': 14, '02': 14, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6, '20': 2 };
export function gs1Parse(raw: string) {
  let t = String(raw || '').replace(/^\][A-Za-z]\d/, '').trim(); const out: { gtin?: string; expiry?: string; lot?: string; serial?: string; made?: string } = {};
  const ymd = (v: string) => { if (!/^\d{6}$/.test(v)) return ''; const y = 2000 + +v.slice(0, 2), m = +v.slice(2, 4); let d = +v.slice(4, 6); if (!d) d = new Date(y, m, 0).getDate(); return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };
  const put = (ai: string, v: string) => { if (ai === '01' || ai === '02') out.gtin = v; else if (ai === '17') out.expiry = ymd(v); else if (ai === '10') out.lot = v; else if (ai === '21') out.serial = v; else if (ai === '11') out.made = ymd(v); };
  if (/^\(\d{2,4}\)/.test(t)) {
    t.replace(/\((\d{2,4})\)([^(]*)/g, (_m0, ai, v) => { put(ai, v.trim()); return ''; });
  } else if (/^(01|02|10|17|11|21)\d/.test(t) && /^\d{2}/.test(t)) {
    let i = 0, guard = 0;
    while (i < t.length && guard++ < 20) {
      if (t[i] === '\x1d') { i++; continue; }
      const ai2 = t.substr(i, 2);
      if (GS1_FIX[ai2]) { put(ai2, t.substr(i + 2, GS1_FIX[ai2])); i += 2 + GS1_FIX[ai2]; continue; }
      const ai = /^(24[0-3]|25[0-4]|71[0-9]|7003|723\d)/.test(t.substr(i)) ? (t.substr(i, 4).match(/^(7003|723\d)/) ? t.substr(i, 4) : t.substr(i, 3)) : ai2;
      if (!/^\d+$/.test(ai)) break;
      const st = i + ai.length, gs = t.indexOf('\x1d', st), end = gs < 0 ? t.length : gs;
      put(ai, t.slice(st, Math.min(end, st + 30))); i = end;
    }
  }
  if (!out.lot && !out.gtin && !out.expiry) out.lot = t.replace(/[\x00-\x1f]/g, '').slice(0, 40);
  return out;
}

const txt = (v: any) => String(v == null ? '' : v).trim();
const ymdOf = (v: any) => { const m = /(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/.exec(txt(v)); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''; };

export type SaleRow = { key: string; slip: string; date: string; acc: string; prod: string; qty: number; price: number; supply: number; ship: string };
// --- 이카운트 '판매현황' / '구매현황' 양식 ---
export function erpParse(rows: Rows) {
  const nnum = (v: any) => typeof v === 'number' ? v : Number(String(v).replace(/[,\s원]/g, '')) || 0;
  const hi = rows.findIndex(r => r.some(c => /^일자/.test(txt(c))) && r.some(c => /품목/.test(txt(c))));
  if (hi < 0) throw new Error("이카운트 양식을 못 알아봤어요. '일자-No.'와 '품목명' 열이 있는 판매현황 엑셀인지 확인해주세요.");
  const H = rows[hi].map(txt), col = (re: RegExp) => H.findIndex(h => re.test(h));
  const C = { date: col(/^일자/), prod: col(/^품목명|^품목/), qty: col(/^수량/), price: col(/^단가/), supply: col(/^공급가/), acc: col(/^거래처명|^거래처/), ship: col(/^실납처|^납품처/) };
  const miss = ([['date', '일자'], ['prod', '품목명'], ['qty', '수량'], ['supply', '공급가액'], ['acc', '거래처명']] as const).filter(([k]) => C[k] < 0).map(x => x[1]);
  if (miss.length) throw new Error('엑셀에 이 열이 없어요: ' + miss.join(', ') + ' (이카운트에서 열 설정을 확인해주세요)');
  const head = rows.slice(0, hi).map(r => r.map(txt).join(' ')).join(' ');
  const buyHead = /구매|매입/.test(head) && !/판매|매출/.test(head);
  const pm = /(\d{4}\/\d{2}\/\d{2})\s*~\s*(\d{4}\/\d{2}\/\d{2})/.exec(head);
  const out: SaleRow[] = [], occ: Record<string, number> = {};
  rows.slice(hi + 1).forEach(r => { const m: any = /^(\d{4})(?:[/.-](\d{1,2})[/.-](\d{1,2})|(\d{2})(\d{2}))\s*(?:-\s*(\d+))?/.exec(txt(r[C.date])); if (!m) return;
    if (!m[2]) { m[2] = m[4]; m[3] = m[5]; } m[4] = m[6];
    const date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, prod = txt(r[C.prod]), acc = txt(r[C.acc]), qty = nnum(r[C.qty]), supply = nnum(r[C.supply]);
    if (!prod || !acc) return;
    const base = `${date}-${m[4] || ''}|${acc}|${prod}|${qty}|${supply}`; occ[base] = (occ[base] || 0) + 1;
    out.push({ key: base + '#' + occ[base], slip: date + '#' + (m[4] || ''), date, acc, prod, qty, price: C.price >= 0 ? nnum(r[C.price]) : 0, supply, ship: C.ship >= 0 ? txt(r[C.ship]) : '' }); });
  return { rows: out, period: pm ? pm[1] + ' ~ ' + pm[2] : '', buyHead, empty: !out.length };
}
export function slipNorm(t: any) { const m = /^(\d{4})(?:[/.-](\d{1,2})[/.-](\d{1,2})|(\d{2})(\d{2}))\s*(?:-\s*(\d+))?/.exec(String(t || '').trim()); if (!m) return '';
  const mo = m[2] || m[4], d = m[3] || m[5]; return `${m[1]}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}#${m[6] || ''}`; }

export type Move = { key: string; slip: string; date: string; kind: string; acc: string; memo: string; inQ: number; outQ: number };
export type Block = { name: string; lot: string; gtin: string; expiry: string; carry: number; inQ: number; outQ: number; bal: number; moves: Move[] };
export type StockParse = { blocks: Block[]; period: string; from: string; until: string; head: string; sum?: boolean; delta?: boolean; warn: string[] };
// --- '시리얼/로트 재고현황(요약형)' ---
export function erpParseStockSum(rows: Rows, today: string): StockParse | null {
  const nnum = (v: any) => typeof v === 'number' ? v : Number(String(v).replace(/[,\s]/g, '')) || 0;
  const hi = rows.findIndex(r => r.some(c => /시리얼|로트/.test(txt(c))) && r.some(c => /잔량|전월이월/.test(txt(c))));
  if (hi < 0) return null;
  const H = rows[hi].map(txt), H2 = (rows[hi + 1] || []).map(txt), col = (re: RegExp) => H.findIndex(h => re.test(h));
  const C = { prod: col(/^품목명/), ser: col(/시리얼|로트/), carry: col(/전월이월/), exp: col(/유효/), bal: col(/잔량/), inc: col(/^증가/), dec: col(/^감소/) };
  if (C.ser < 0 || C.inc < 0 || C.dec < 0) return null;
  const span = (a: number, b: number) => { const o: [number, string][] = []; for (let i = a; i < b; i++) if (H2[i] && !/소계/.test(H2[i])) o.push([i, H2[i]]); return o; };
  const incC = span(C.inc, C.dec), decC = span(C.dec, C.bal > C.dec ? C.bal : H2.length);
  const head = rows.slice(0, hi).map(r => r.map(txt).join(' ')).join(' ');
  const pm = /(\d{4}\/\d{2}\/\d{2})\s*~\s*(\d{4}\/\d{2}\/\d{2})/.exec(head);
  const from = pm ? ymdOf(pm[1]) : '', until = pm ? ymdOf(pm[2]) : today, tseg = head.split(' / ').map(x => x.trim()), titleProd = tseg.length >= 3 && !/~/.test(tseg[1]) ? tseg[1] : '';
  const blocks: Block[] = [], warn: string[] = [];
  rows.slice(hi + 2).forEach(r => {
    const ser = txt(r[C.ser]); if (!ser || /^합계/.test(txt(r[0]))) return;
    const g = gs1Parse(ser), lot = g.lot || g.serial || ser, colExp = C.exp >= 0 ? ymdOf(r[C.exp]) : '', expiry = g.expiry || colExp;
    if (g.expiry && colExp && g.expiry !== colExp) warn.push(`${lot}: 바코드 ${g.expiry} · ERP ${colExp}`);
    const carry = C.carry >= 0 ? nnum(r[C.carry]) : 0, moves: Move[] = [];
    let inQ = 0, outQ = 0;
    incC.forEach(([i, k]) => { const q = nnum(r[i]); if (q) { inQ += q; moves.push({ key: `SS:${from}~${until}|${lot}|${k}|in`, slip: `P:${from}~${until}`, date: until, kind: k, acc: '', memo: '', inQ: q, outQ: 0 }); } });
    decC.forEach(([i, k]) => { const q = nnum(r[i]); if (q) { outQ += q; moves.push({ key: `SS:${from}~${until}|${lot}|${k}|out`, slip: `P:${from}~${until}`, date: until, kind: k, acc: '', memo: '', inQ: 0, outQ: q }); } });
    blocks.push({ name: txt(r[C.prod]) || titleProd || (g.gtin ? 'GTIN ' + g.gtin : '품목 미상'), lot, gtin: g.gtin || '', expiry, carry, inQ, outQ, bal: carry + inQ - outQ, moves });
  });
  if (!blocks.length) throw new Error('재고현황에서 Lot을 찾지 못했어요.');
  return { blocks, period: pm ? pm[1] + ' ~ ' + pm[2] : '', from, until, head, sum: true, warn };
}
// --- '시리얼/로트No. 내역현황' (움직임만) ---
const LL_IN = /구매|입고|생산|증가|이동입고/, LL_OUT = /판매|출고|사용|소모|폐기|불량|증정|견본|샘플|감소|이동출고|조정/;
export function erpParseLotList(rows: Rows, today: string): StockParse | null {
  const nnum = (v: any) => typeof v === 'number' ? v : Number(String(v).replace(/[,\s]/g, '')) || 0;
  const hi = rows.findIndex(r => r.some(c => /^일자/.test(txt(c))) && r.some(c => /시리얼|로트/.test(txt(c))) && r.some(c => /^수량$/.test(txt(c))) && !r.some(c => /재고수량|잔량|전월이월/.test(txt(c))));
  if (hi < 0) return null;
  const H = rows[hi].map(txt), col = (re: RegExp) => H.findIndex(h => re.test(h));
  const C = { ref: col(/^일자/), link: col(/연결전표/), prod: col(/^품목/), ser: col(/^시리얼|^로트/), exp: col(/유효/), kind: col(/전표구분|^구분/), acc: col(/거래처/), memo: col(/적요/), qty: col(/^수량$/) };
  if (C.ser < 0 || C.qty < 0 || C.kind < 0) return null;
  const head = rows.slice(0, hi).map(r => r.map(txt).join(' ')).join(' ');
  const pm = /(\d{4}\/\d{2}\/\d{2})\s*~\s*(\d{4}\/\d{2}\/\d{2})/.exec(head);
  const tseg = head.split(' / ').map(x => x.trim()), titleProd = tseg.length >= 3 && !/~/.test(tseg[1]) && !/현황/.test(tseg[1]) ? tseg[1] : '';
  const bk: Record<string, Block> = {}, order: string[] = [], occ: Record<string, number> = {}, warn: string[] = [], odd: Record<string, 1> = {};
  rows.slice(hi + 1).forEach(r => {
    const ser = txt(r[C.ser]), ref = txt(r[C.ref]); if (!ser || !slipNorm(ref)) return;
    const g = gs1Parse(ser), lot = g.lot || g.serial || ser, colExp = C.exp >= 0 ? ymdOf(r[C.exp]) : '', expiry = g.expiry || colExp, kind = txt(r[C.kind]);
    if (g.expiry && colExp && g.expiry !== colExp) warn.push(`${lot}: 바코드 ${g.expiry} · ERP ${colExp}`);
    let q = nnum(r[C.qty]); if (!q) return;
    let dir = LL_IN.test(kind) ? 1 : LL_OUT.test(kind) ? -1 : 0; if (!dir) { odd[kind || '(빈칸)'] = 1; dir = 1; }
    if (/반품/.test(kind)) dir = -dir; if (q < 0) { q = -q; dir = -dir; }
    const name = txt(r[C.prod]) || titleProd || (g.gtin ? 'GTIN ' + g.gtin : '품목 미상'), k = name + '\u0001' + lot;
    const b = bk[k] || (bk[k] = (order.push(k), { name, lot, gtin: g.gtin || '', expiry: '', carry: 0, inQ: 0, outQ: 0, bal: 0, moves: [] }));
    if (!b.expiry && expiry) b.expiry = expiry;
    const slip = (C.link >= 0 && slipNorm(txt(r[C.link]))) || slipNorm(ref), acc = C.acc >= 0 ? txt(r[C.acc]) : '', base = `${slipNorm(ref)}|${lot}|${kind}|${acc}|${dir * q}`; occ[base] = (occ[base] || 0) + 1;
    const inQ = dir > 0 ? q : 0, outQ = dir < 0 ? q : 0; b.inQ += inQ; b.outQ += outQ; b.bal = b.inQ - b.outQ;
    b.moves.push({ key: 'LL:' + base + '#' + occ[base], slip, date: ymdOf(ref), kind, acc, memo: C.memo >= 0 ? txt(r[C.memo]) : '', inQ, outQ });
  });
  if (!order.length) throw new Error('로트 내역현황에서 움직인 줄을 찾지 못했어요.');
  if (Object.keys(odd).length) warn.push(`전표구분을 모르는 줄(입고로 봄): ${Object.keys(odd).join(', ')}`);
  return { blocks: order.map(k => bk[k]), period: pm ? pm[1] + ' ~ ' + pm[2] : '', from: pm ? ymdOf(pm[1]) : '', until: pm ? ymdOf(pm[2]) : today, head, delta: true, warn };
}
// --- '시리얼/로트No. 재고수불부' ---
export function erpParseStock(rows: Rows, today: string): StockParse | null {
  const nnum = (v: any) => typeof v === 'number' ? v : Number(String(v).replace(/[,\s]/g, '')) || 0;
  const hi = rows.findIndex(r => r.some(c => /시리얼|로트/.test(txt(c))) && r.some(c => /재고수량/.test(txt(c))));
  if (hi < 0) return null;
  const H = rows[hi].map(txt), col = (re: RegExp) => H.findIndex(h => re.test(h));
  const C = { prod: col(/^품목/), ser: col(/시리얼|로트/), exp: col(/유효/), kind: col(/전표구분|구분/), acc: col(/거래처/), memo: col(/적요/), inQ: col(/입고/), outQ: col(/출고/), bal: col(/재고수량/), ref: col(/연결전표|일자/) };
  const head = rows.slice(0, hi).map(r => r.map(txt).join(' ')).join(' ');
  const pm = /(\d{4}\/\d{2}\/\d{2})\s*~\s*(\d{4}\/\d{2}\/\d{2})/.exec(head);
  const titleProd = (() => { const t = head.split(' / ').map(x => x.trim()); return t.length >= 4 && !/~/.test(t[2]) ? t[2] : ''; })();
  const blocks: (Block & { code?: string })[] = [], occ: Record<string, number> = {}; let carry = 0, cur: any = null;
  rows.slice(hi + 1).forEach(r => {
    const a = txt(r[0]);
    if (/^전월이월/.test(a)) { carry = nnum(r[C.bal]); return; }
    if (/^합계/.test(a)) return;
    const ser = txt(r[C.ser]);
    if (/\s계$/.test(a) && !ser) {
      const code = a.replace(/\s*계$/, ''), g = gs1Parse(code), b = cur && cur.code === code ? cur : { code, name: '', moves: [], inQ: 0, outQ: 0 };
      b.lot = g.lot || g.serial || code; b.gtin = g.gtin || ''; b.expiry = b.expiry || g.expiry || ''; b.carry = carry; b.bal = carry + b.inQ - b.outQ;
      blocks.push(b); cur = null; carry = 0; return;
    }
    if (!ser) return;
    if (!cur || cur.code !== ser) cur = { code: ser, name: '', moves: [], inQ: 0, outQ: 0 };
    if (a && !cur.name) cur.name = a;
    if (C.exp >= 0 && !cur.expiry) cur.expiry = ymdOf(r[C.exp]);
    const inQ = nnum(r[C.inQ]), outQ = nnum(r[C.outQ]), ref = txt(r[C.ref]), kind = txt(r[C.kind]), acc = txt(r[C.acc]);
    cur.inQ += inQ; cur.outQ += outQ;
    const base = `${ref}|${ser}|${kind}|${acc}|${inQ}|${outQ}`; occ[base] = (occ[base] || 0) + 1;
    cur.moves.push({ key: 'ST:' + base + '#' + occ[base], slip: slipNorm(ref), date: ymdOf(ref), kind, acc, memo: C.memo >= 0 ? txt(r[C.memo]) : '', inQ, outQ });
  });
  if (!blocks.length) throw new Error('재고수불부에서 Lot을 찾지 못했어요.');
  const g2n: Record<string, string> = {}; blocks.forEach(b => { if (b.name && b.gtin) g2n[b.gtin] = b.name; });
  blocks.forEach(b => { if (!b.name) b.name = (b.gtin && g2n[b.gtin]) || titleProd || (b.gtin ? 'GTIN ' + b.gtin : '품목 미상'); delete b.code; });
  return { blocks, period: pm ? pm[1] + ' ~ ' + pm[2] : '', from: pm ? ymdOf(pm[1]) : '', until: pm ? ymdOf(pm[2]) : today, head, warn: [] };
}

// 이름 맞추기: 기억해 둔 이름 → 같은 이름 → 한쪽이 다른 쪽을 포함(하나뿐일 때)
export const erpNorm = (t: any) => String(t || '').toLowerCase().replace(/주식회사|유한회사|\(주\)|㈜|의료법인|학교법인|재단법인|사회복지법인/g, '').replace(/[\s()[\]{}.,·\-_/]/g, '');
export function erpGuess(name: string, list: { id: string; name: string; erpName?: string | null }[]): { id: string; how?: 'saved' | 'same' | 'guess' } {
  const al = (x: { erpName?: string | null }) => String(x.erpName || '').split('|').map(v => v.trim()).filter(Boolean);
  let h = list.find(x => al(x).includes(name)); if (h) return { id: h.id, how: 'saved' };
  const n = erpNorm(name); if (!n) return { id: '' };
  h = list.find(x => erpNorm(x.name) === n); if (h) return { id: h.id, how: 'same' };
  const c = list.filter(x => { const m = erpNorm(x.name); return m.length >= 3 && (n.includes(m) || m.includes(n)); });
  return c.length === 1 ? { id: c[0].id, how: 'guess' } : { id: '' };
}
