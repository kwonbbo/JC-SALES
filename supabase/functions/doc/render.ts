// 📄 문서 4종 PDF 그리기 (pdf-lib). 양식은 화면 미리보기(web/src/lib/docs.ts의 docMarkup)와 같은 모양
// 지금 앱의 docMarkup(HTML → 구글 PDF 변환) 크기를 그대로 옮김: px는 ×0.75pt, pt는 그대로
export type DocKind = '견적서' | '선납서' | '거래명세서' | '납품확인서';
export type KindDef = { title: string; dl: string; pre: string; lead: string; code: string; cols: string[]; w: number[]; rows: number; valid?: boolean; total?: boolean; sum?: boolean; sign?: boolean; lot?: boolean; noPrice?: boolean };
export const DOC_KINDS: Record<DocKind, KindDef> = {
  견적서: { title: '견 적 서', dl: '견적일자', pre: 'QUOT', lead: '아래와 같이 견적 드립니다.', code: 'JC-SA-1', cols: ['No.', '품명', '규격', '단위', '수량', '단가', '비고'], w: [6, 32, 16, 8, 8, 14, 16], rows: 7, valid: true },
  선납서: { title: '선 납 서', dl: '거래일자', pre: 'PI', lead: '아래와 같이 선납합니다.', code: 'JC-SA-4', cols: ['No.', '품명', '규격', '수량', '단가', '공급가액', '부가세', '합계', '비고'], w: [5, 22, 12, 7, 10, 12, 10, 12, 10], rows: 10, total: true },
  거래명세서: { title: '거 래 명 세 서', dl: '거래일자', pre: 'INV', lead: '아래와 같이 납품합니다.', code: 'JC-SA-3', cols: ['No.', '품명', '규격', '수량', '단가', '공급가액', '부가세', '합계', 'LOT'], w: [5, 21, 11, 7, 10, 12, 10, 12, 12], rows: 10, total: true, sum: true, sign: true, lot: true },
  납품확인서: { title: '납 품 확 인 서', dl: '납품일자', pre: 'DLVR', lead: '아래와 같이 납품합니다.', code: 'JC-SA-01', cols: ['No.', '품명', '규격', '단위', '수량', 'Lot No.', '비 고'], w: [6, 30, 15, 8, 8, 18, 15], rows: 8, sign: true, lot: true, noPrice: true },
};
export type Company = { name: string; ceo: string; bizType: string; bizItem: string; address: string; bizNo: string; tel: string };
export type DocLine = { name: string; spec: string; unit: string; qty: number; price: number; lot: string; note: string };
export type DocModel = { kind: DocKind; no: string; date: string; to: string; lines: DocLine[]; memo: string; guide: string; valid: string; C: Company };
export type Img = { bytes: Uint8Array; type: string } | null;

export const docN = (v: number) => Math.round(Number(v) || 0).toLocaleString('ko-KR');
export const docKo = (s: string) => { if (!s) return ''; const p = String(s).slice(0, 10).split('-').map(Number); return `${p[0]}년 ${p[1]}월 ${String(p[2]).padStart(2, '0')}일`; };
// 줄마다 칸 값 (미리보기와 같은 규칙)
export function docRows(d: DocModel) {
  const K = DOC_KINDS[d.kind]; let tq = 0, tsum = 0;
  const rows = d.lines.map((l, i) => { const q = Number(l.qty) || 0, pr = Number(l.price) || 0, sup = Math.round(q * pr), vat = Math.round(sup * 0.1); tq += q; tsum += sup + vat;
    const c: Record<string, string> = { 'No.': String(i + 1), 품명: l.name, 규격: l.spec, 단위: l.unit, 수량: docN(q), 단가: pr > 0 ? docN(pr) + (d.kind === '견적서' ? ' 원' : '') : '-',
      공급가액: docN(sup), 부가세: docN(vat), 합계: docN(sup + vat), 비고: l.note || (d.kind === '견적서' ? '부가세 별도' : ''), LOT: l.lot, 'Lot No.': l.lot, '비 고': l.note };
    return K.cols.map(k => c[k] ?? ''); });
  return { rows, tq, tsum };
}
export const RIGHT = ['단가', '공급가액', '부가세', '합계'];

// deno-lint-ignore no-explicit-any
type Lib = { PDFDocument: any; rgb: (r: number, g: number, b: number) => any };
export async function renderDoc(lib: Lib, fontkit: unknown, fonts: { r: Uint8Array; b: Uint8Array }, d: DocModel, img: { logo: Img; stamp: Img }) {
  const { PDFDocument, rgb } = lib, K = DOC_KINDS[d.kind], C = d.C;
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit);
  pdf.setTitle(`${d.kind} ${d.no}`); pdf.setAuthor(C.name); pdf.setCreator('JC 영업관리');
  // subset: true는 pdf-lib+fontkit에서 한글·숫자 일부가 빠지는 문제 → 글꼴을 자주 쓰는 한글 2,350자로 줄여(약 400KB) 통째로 넣음
  const R = await pdf.embedFont(fonts.r, { subset: false }), B = await pdf.embedFont(fonts.b, { subset: false });
  const PW = 595.28, PH = 841.89, M = 30, W = PW - M * 2, page = pdf.addPage([PW, PH]);
  const black = rgb(0, 0, 0), gray = rgb(0.851, 0.851, 0.851), blue = rgb(0.553, 0.702, 0.886), LW = 0.75;
  const Y = (t: number) => PH - t;   // 위에서부터 잰 거리 → pdf 좌표
  // deno-lint-ignore no-explicit-any
  const wd = (s: string, f: any, sz: number, sp = 0) => f.widthOfTextAtSize(s, sz) + sp * Math.max(0, [...s].length - 1);
  // deno-lint-ignore no-explicit-any
  const put = (s: string, x: number, top: number, sz: number, f: any = R, sp = 0) => {   // top = 글자 윗선
    if (!s) return; const base = Y(top + sz * 0.88);
    if (!sp) { page.drawText(s, { x, y: base, size: sz, font: f, color: black }); return; }
    let cx = x; for (const ch of s) { page.drawText(ch, { x: cx, y: base, size: sz, font: f, color: black }); cx += f.widthOfTextAtSize(ch, sz) + sp; } };
  // deno-lint-ignore no-explicit-any
  const fit = (s: string, max: number, sz: number, f: any = R) => { let z = sz; while (z > 5.5 && wd(s, f, z) > max) z -= 0.25; let t = s;
    if (wd(t, f, z) > max) { while (t.length > 1 && wd(t + '…', f, z) > max) t = t.slice(0, -1); t += '…'; } return { t, z }; };
  // deno-lint-ignore no-explicit-any
  const wrap = (s: string, max: number, sz: number, f: any = R) => { const out: string[] = [];
    for (const para of String(s ?? '').split('\n')) { let cur = '';
      for (const w of para.split(/(\s+)/)) { if (wd(cur + w, f, sz) <= max) { cur += w; continue; }
        if (cur.trim()) { out.push(cur.trimEnd()); cur = ''; } let ww = w.trimStart();
        while (wd(ww, f, sz) > max) { let k = ww.length; while (k > 1 && wd(ww.slice(0, k), f, sz) > max) k--; out.push(ww.slice(0, k)); ww = ww.slice(k); }
        cur = ww; }
      out.push(cur.trimEnd()); }
    return out; };
  const box = (x: number, top: number, w: number, h: number, sides = 'tlbr', fill?: unknown) => {
    if (fill) page.drawRectangle({ x, y: Y(top + h), width: w, height: h, color: fill });
    const ln = (x1: number, t1: number, x2: number, t2: number) => page.drawLine({ start: { x: x1, y: Y(t1) }, end: { x: x2, y: Y(t2) }, thickness: LW, color: black });
    if (sides.includes('t')) ln(x, top, x + w, top); if (sides.includes('b')) ln(x, top + h, x + w, top + h);
    if (sides.includes('l')) ln(x, top, x, top + h); if (sides.includes('r')) ln(x + w, top, x + w, top + h); };
  // deno-lint-ignore no-explicit-any
  const cellText = (s: string, x: number, top: number, w: number, h: number, sz: number, al: 'l' | 'c' | 'r' = 'c', f: any = R, pad = 3) => {
    const { t, z } = fit(s, w - pad * 2, sz, f), tw = wd(t, f, z);
    put(t, al === 'l' ? x + pad : al === 'r' ? x + w - pad - tw : x + (w - tw) / 2, top + (h - z) / 2, z, f); };
  // deno-lint-ignore no-explicit-any
  const embed = async (im: Img): Promise<any> => { if (!im) return null; try { return /png/i.test(im.type) ? await pdf.embedPng(im.bytes) : await pdf.embedJpg(im.bytes); } catch { return null; } };

  let top = M;
  // ① 머리: 로고 + 전화 / 제목 상자
  const logo = await embed(img.logo);
  if (logo) { const h = 30, w = logo.width * h / logo.height; page.drawImage(logo, { x: M, y: Y(top + h), width: w, height: h }); }
  else put('JC MEDI Inc.', M, top + 4, 16, B);
  put(C.tel, M, top + 30 + 2.5, 7.5);
  const ts = 19, sp = 6, tw = wd(K.title, B, ts, sp), bw = tw + 45, bh = ts + 9 + 4;
  page.drawRectangle({ x: M + W - bw, y: Y(top + bh), width: bw, height: bh, borderColor: blue, borderWidth: 2.25 });
  put(K.title, M + W - bw + (bw - tw) / 2, top + (bh - ts) / 2, ts, B, sp);
  top += Math.max(30 + 13, bh) + 9;

  // ② 회사 칸 (왼쪽 60%) + 받는 곳 칸 (오른쪽 40%)
  const LWd = W * 0.6, c = [W * 0.14, W * 0.20, W * 0.10, W * 0.16], RX = M + LWd, RWd = W - LWd;
  const rTxt: [string, number, 'B' | 'R', number][] = [[K.dl + ':', 9, 'R', 3], [docKo(d.date), 11, 'B', 3], [`${K.pre} # ${d.no}`, 9, 'R', 6], [d.to + '   貴下', 10.5, 'B', 4.5]];
  const rH = 3 + 9 + 3 + 11 + 6 + 9 + 4.5 + 10.5 + 6;
  const h1 = 25.5, rest = Math.max(13.5 * 3, rH - h1) / 3, total = h1 + rest * 3;
  box(M, top, LWd, h1);
  const nm = `${C.name} 대표 ${C.ceo}`, inT = ' (인)', nmW = wd(nm, B, 9) + wd(inT, R, 9), nx = M + (LWd - nmW) / 2, ny = top + (h1 - 9) / 2;
  put(nm, nx, ny, 9, B); const inX = nx + wd(nm, B, 9); put(inT, inX, ny, 9, R);
  let t2 = top + h1;
  box(M, t2, c[0], rest); cellText('업태', M, t2, c[0], rest, 9); box(M + c[0], t2, c[1], rest); cellText(C.bizType, M + c[0], t2, c[1], rest, 9);
  box(M + c[0] + c[1], t2, c[2], rest); cellText('종목', M + c[0] + c[1], t2, c[2], rest, 9); box(M + c[0] + c[1] + c[2], t2, c[3], rest); cellText(C.bizItem, M + c[0] + c[1] + c[2], t2, c[3], rest, 9);
  t2 += rest; box(M, t2, c[0], rest); cellText('주 소', M, t2, c[0], rest, 9); box(M + c[0], t2, LWd - c[0], rest); cellText(C.address, M + c[0], t2, LWd - c[0], rest, 9);
  t2 += rest; box(M, t2, c[0] + c[1], rest); cellText('사업자등록번호', M, t2, c[0] + c[1], rest, 9); box(M + c[0] + c[1], t2, c[2] + c[3], rest); cellText(C.bizNo, M + c[0] + c[1], t2, c[2] + c[3], rest, 9);
  box(RX, top, RWd, total);
  { let ty = top + 3; const px = RX + 6, pw = RWd - 12;
    rTxt.forEach(([s, z, f, gap], i) => { const font = f === 'B' ? B : R, ft = fit(s, pw, z, font);
      const x = i === 1 ? px + (pw - wd(ft.t, font, ft.z)) / 2 : i === 3 ? px + pw - wd(ft.t, font, ft.z) : px;
      if (i === 3) { ty = Math.max(ty, top + total - 3 - z - 3); }
      put(ft.t, x, ty, ft.z, font);
      if (i === 3) page.drawLine({ start: { x, y: Y(ty + z + 1.2) }, end: { x: x + wd(ft.t, font, ft.z), y: Y(ty + z + 1.2) }, thickness: 0.6, color: black });
      ty += z + gap; }); }
  const stamp = await embed(img.stamp);   // 인감: (인) 위에 겹쳐 찍음 — 서버에서만
  if (stamp) page.drawImage(stamp, { x: inX + 3, y: Y(ny + 4.5 + 15), width: 30, height: 30 });
  top += total;

  // ③ 안내 문장
  top += 13.5; { const s = K.lead, z = 11; put(s, M + (W - wd(s, B, z)) / 2, top, z, B); top += z + 9; }

  // ④ 품목 표
  const sumW = K.w.reduce((a, b) => a + b, 0), cw = K.w.map(x => W * x / sumW), cx = cw.map((_, i) => M + cw.slice(0, i).reduce((a, b) => a + b, 0));
  const hh = 16; K.cols.forEach((k, i) => { box(cx[i], top, cw[i], hh, 'tlbr', gray); cellText(k, cx[i], top, cw[i], hh, 9, 'c', B); }); top += hh;
  const { rows, tq, tsum } = docRows(d), ni = K.cols.indexOf('품명'), WR = ['품명', '규격', 'LOT', 'Lot No.', '비고', '비 고'];   // 길면 줄바꿈하는 칸
  const drawRow = (r: string[], bold = false) => {
    const ls = r.map((v, i) => !bold && WR.includes(K.cols[i]) ? wrap(v, cw[i] - 6, 8.5) : [v]), h = Math.max(16, ...ls.map(x => x.length * 10.5 + 5));
    K.cols.forEach((k, i) => { box(cx[i], top, cw[i], h);
      if (ls[i].length > 1) ls[i].forEach((ln, j) => { const tw = wd(ln, R, 8.5); put(ln, i === ni ? cx[i] + 3 : cx[i] + (cw[i] - tw) / 2, top + (h - ls[i].length * 10.5) / 2 + j * 10.5 + 1, 8.5); });
      else cellText(r[i], cx[i], top, cw[i], h, 8.5, i === ni && !bold ? 'l' : RIGHT.includes(k) && (!bold || k === '합계') ? 'r' : 'c', bold ? B : R); });
    top += h; };
  rows.forEach(r => drawRow(r));
  for (let i = rows.length; i < K.rows; i++) drawRow(K.cols.map((_, j) => j === 0 ? String(i + 1) : ''));
  if (K.total) drawRow(K.cols.map(k => k === '품명' ? 'Total' : k === '수량' ? docN(tq) : k === '합계' ? docN(tsum) : ''), true);
  if (K.sum) { const a = cw[0] + cw[1], h = 16; box(M, top, a, h); cellText('합계 금액', M, top, a, h, 9, 'c', B); box(M + a, top, W - a, h); cellText(`금 ${docN(tsum)} 원 (V.A.T 포함)`, M + a, top, W - a, h, 9, 'c', B); top += h; }

  // ⑤ 안내 상자
  const label = d.kind === '납품확인서' ? '납품 담당자' : d.kind === '견적서' ? '영업 안내' : '담당자';
  const pad = 10.5, iw = W - pad * 2, z = 9.5, lh = z * 1.35, notes: { s: string; b?: string }[] = [{ b: label + ': ', s: d.guide }, ...String(d.memo ?? '').split('\n').filter(x => x.trim()).map(s => ({ s }))];
  const bullet = '●  ', bw2 = wd(bullet, R, z);
  const blocks = notes.map(n => { const first = n.b ? iw - bw2 - wd(n.b, B, z) : iw - bw2; const ls = wrap(n.s, first, z);
    const tail = ls.slice(1).join(' '); return { n, ls: [ls[0] ?? '', ...(tail ? wrap(tail, iw - bw2, z) : [])] }; });
  const needH = pad * 2 + blocks.reduce((a, b) => a + b.ls.length * lh + 6, 0) + (d.kind === '거래명세서' ? 10.5 + lh : 0);
  const nH = Math.max(K.sign ? 112.5 : 172.5, needH);
  box(M, top, W, nH);
  { let ty = top + 7.5; blocks.forEach(({ n, ls }) => { put(bullet, M + pad, ty, z); let x = M + pad + bw2;
      if (n.b) { put(n.b, x, ty, z, B); put(ls[0], x + wd(n.b, B, z), ty, z); } else put(ls[0], x, ty, z);
      ls.slice(1).forEach(l => { ty += lh; put(l, M + pad + bw2, ty, z); }); ty += lh + 6; });
    if (d.kind === '거래명세서') put('●  상기 물품 수령하였음을 확인함.', M + pad, ty + 10.5 - 6, z, B); }
  top += nH;
  if (K.valid) { const h = 4.5 + z + 6 + 2; box(M, top, W, h, 'lbr'); put('●  견적서 유효기간: ' + (d.valid ? docKo(d.valid) : '견적일로부터 30일'), M + pad, top + 4.5, z, B); top += h; }
  if (K.sign) { const h = 7.5 + z + 10.5 + 2, s = '인수자: ______________ (인)'; box(M, top, W, h, 'lbr'); put(s, M + W - pad - wd(s, B, z), top + 7.5, z, B); top += h; }

  // ⑥ 꼬리
  top += 18; put(K.code, M, top, 7.5); put('Rev.1', M + W - wd('Rev.1', R, 7.5), top, 7.5);
  return await pdf.save();
}
