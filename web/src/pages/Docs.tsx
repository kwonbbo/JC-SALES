import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAccounts, useLinks, useProducts, type Product } from '../lib/data';
import { md, today } from '../lib/format';
import { COMPANY, DEFAULT_REPS, DOC_KINDS, REPS, RIGHT, docKo, docN, docRows, makeDoc, useDocFiles, useSlips, type DocKind, type DocModel } from '../lib/docs';
import { Button, Skeleton } from '../components/ui';
import { signInWithGoogle } from '../lib/auth';

type L = { productId: string; qty: number; price: number; lot: string; note: string };
const KINDS = Object.keys(DOC_KINDS) as DocKind[];
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const blank = (): L => ({ productId: '', qty: 1, price: 0, lot: '', note: '' });

export function Docs() {
  const qc = useQueryClient(), accs = useAccounts(), prods = useProducts(), links = useLinks(), files = useDocFiles();
  const sp = new URLSearchParams(location.search);
  const [kind, setKind] = useState<DocKind>((KINDS.includes(sp.get('kind') as DocKind) ? sp.get('kind') : '견적서') as DocKind);
  const [aid, setAid] = useState(sp.get('aid') ?? ''), [date, setDate] = useState(today()), [valid, setValid] = useState(addDays(today(), 30));
  const [slip, setSlip] = useState(''), [memo, setMemo] = useState(''), [reps, setReps] = useState<string[]>(DEFAULT_REPS), [lines, setLines] = useState<L[]>([blank()]);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [needDrive, setNeedDrive] = useState(false), [last, setLast] = useState<{ name: string; url: string; stamped: boolean } | null>(null);
  const slips = useSlips(aid), K = DOC_KINDS[kind];
  const P = useMemo(() => new Map((prods.data ?? []).map(p => [p.id, p])), [prods.data]);
  const A = useMemo(() => new Map((accs.data ?? []).map(a => [a.id, a])), [accs.data]);
  const price = (a: string, pid: string) => Number((links.data ?? []).find(l => l.account_id === a && l.product_id === pid)?.price) || 0;
  if (accs.isLoading || prods.isLoading) return <div className="stack"><h1>📄 문서 만들기</h1><Skeleton /></div>;

  const accList = (accs.data ?? []).filter(a => a.kind !== '간납').slice().sort((x, y) => x.name.localeCompare(y.name, 'ko'));
  const prodList = (prods.data ?? []).filter(p => p.type !== '대분류' && p.active !== false).slice().sort((x, y) => (x.doc_name || x.name).localeCompare(y.doc_name || y.name, 'ko'));
  const pLabel = (p?: Product) => !p ? '?' : (p.doc_name || p.name) + (p.spec ? ' · ' + p.spec : '');
  const setLine = (i: number, o: Partial<L>) => setLines(lines.map((l, j) => j === i ? { ...l, ...o } : l));
  const pickAcc = (v: string) => { setAid(v); setSlip(''); setLines(lines.map(l => l.productId ? { ...l, price: price(v, l.productId) || l.price } : l)); };
  const fromSlip = (k: string) => { setSlip(k); const s = (slips.data ?? []).find(x => x.k === k); if (!s) return; setDate(s.date);
    setLines(s.rows.map(x => ({ productId: x.productId, qty: x.qty, price: x.price || price(aid, x.productId), lot: x.lots.map(l => l.lot + (x.lots.length > 1 ? '×' + l.qty : '')).join(', '), note: '' }))); };
  const guide = REPS.filter(r => reps.includes(r.name)).map(r => `${r.name} ${r.title} ${r.phone}`).join(' / ');
  const model: DocModel = { kind, no: 'JC-' + date.replace(/-/g, '') + '-01', date, to: A.get(aid)?.name ?? '(거래처)', valid, memo, guide, C: COMPANY,
    lines: lines.filter(l => l.productId).map(l => { const p = P.get(l.productId); return { name: p?.doc_name || p?.name || '', spec: p?.spec ?? '', unit: p?.unit ?? '', qty: l.qty, price: K.noPrice ? 0 : l.price, lot: K.lot ? l.lot : '', note: l.note }; }) };
  const dcols = ['80px', !K.noPrice && '120px', K.lot && 'minmax(0,1.2fr)', 'minmax(0,1fr)', '36px'].filter(Boolean).join(' ');
  const mine = (files.data ?? []).filter(f => !aid || f.account_id === aid).slice(0, 8);
  const make = async () => { setMsg(''); setNeedDrive(false);
    if (!aid) { setMsg('받는 곳을 골라주세요'); return; }
    const ls = lines.filter(l => l.productId && l.qty > 0); if (!ls.length) { setMsg('품목을 1개 이상 넣어주세요'); return; }
    setBusy(true);
    try { const r = await makeDoc({ kind, accountId: aid, date, valid, memo, reps, lines: ls }); setLast({ name: r.name, url: r.url, stamped: r.stamped });
      qc.invalidateQueries({ queryKey: ['doc-files'] }); window.open(r.url, '_blank'); }
    catch (e) { setMsg('PDF를 못 만들었어요: ' + String((e as Error).message ?? e)); if ((e as { code?: string }).code === 'need_drive') setNeedDrive(true); }
    setBusy(false); };

  return <div className="dpage">
    <div className="stack dform">
      <div><p className="muted">문서 / 새 문서</p><h1>📄 {kind} 만들기</h1></div>
      <div className="chips">{KINDS.map(k => <button key={k} className={'chip' + (kind === k ? ' is-on' : '')} onClick={() => setKind(k)}>{k}</button>)}</div>
      <div className="grid2">
        <label className="field"><span>받는 곳</span><select className="input" value={aid} onChange={e => pickAcc(e.target.value)}><option value="">거래처 고르기</option>{accList.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="field"><span>{K.dl}</span><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        {K.valid && <label className="field"><span>유효기간</span><input className="input" type="date" value={valid} onChange={e => setValid(e.target.value)} /></label>}
        {(K.lot || kind === '선납서') && <label className="field"><span>🔗 ERP 출고에서 불러오기</span><select className="input" value={slip} onChange={e => e.target.value ? fromSlip(e.target.value) : setSlip('')} disabled={!aid}>
          <option value="">{!aid ? '거래처를 먼저 고르세요' : slips.isLoading ? '원장 확인 중…' : slips.data?.length ? `출고 전표 고르기 (${slips.data.length})` : '이 거래처 출고 기록 없음'}</option>
          {(slips.data ?? []).map(s => <option key={s.k} value={s.k}>{md(s.date)} · {s.rows.map(x => (P.get(x.productId)?.short || P.get(x.productId)?.name || '?') + ' ' + x.qty + (x.lots.length ? ' 🏷️' : '')).join(', ').slice(0, 60)}</option>)}</select></label>}
      </div>
      <div className="field"><span>품목{K.lot ? ' · Lot은 ERP 출고에서 채워져요' : ''}</span>
        <div className="dlines">{lines.map((l, i) => <div key={i} className="dline" style={{ ['--dcols' as string]: dcols }}>
          <select className="input dl-p" value={l.productId} onChange={e => setLine(i, { productId: e.target.value, price: price(aid, e.target.value) || l.price })}><option value="">품목 고르기</option>{prodList.map(p => <option key={p.id} value={p.id}>{pLabel(p)}</option>)}</select>
          <label className="dl-n"><small>수량</small><input className="input" type="number" min={0} value={l.qty} onChange={e => setLine(i, { qty: Number(e.target.value) || 0 })} /></label>
          {!K.noPrice && <label className="dl-n"><small>단가(원)</small><input className="input" type="number" min={0} value={l.price} onChange={e => setLine(i, { price: Number(e.target.value) || 0 })} /></label>}
          {K.lot && <label className="dl-t"><small>Lot</small><input className="input" value={l.lot} onChange={e => setLine(i, { lot: e.target.value })} placeholder="Lot" /></label>}
          <label className="dl-t"><small>비고</small><input className="input" value={l.note} onChange={e => setLine(i, { note: e.target.value })} placeholder="비고" /></label>
          <Button kind="icon" icon="x" aria-label="줄 지우기" onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [blank()])} />
        </div>)}</div>
        <span><Button kind="ghost" icon="plus" onClick={() => setLines([...lines, blank()])}>품목 추가 (거래처 단가 자동)</Button></span></div>
      <div className="field"><span>담당자</span><div className="chips">{REPS.map(r => <button key={r.name} className={'chip' + (reps.includes(r.name) ? ' is-on' : '')}
        onClick={() => setReps(reps.includes(r.name) ? reps.filter(x => x !== r.name) : [...reps, r.name])}>{r.name} {r.title}</button>)}</div></div>
      <label className="field"><span>안내 문구 (줄마다 ● 하나)</span><textarea className="input" rows={3} value={memo} onChange={e => setMemo(e.target.value)} placeholder="예: 발주 단위 1BOX(10EA) 입니다." /></label>
      {msg && <p className="danger">{msg}</p>}
      {needDrive && <div className="card static"><b>📁 구글 드라이브 연결이 한 번 필요해요</b><p className="cap">PDF를 거래처 드라이브 폴더에 저장하려면 권한이 필요해요. 구글 화면에서 드라이브·캘린더를 체크하고 계속을 눌러 주세요. 돌아오면 다시 'PDF로 저장'을 눌러 주세요.</p>
        <span><Button kind="primary" onClick={() => signInWithGoogle('/docs', true)}>구글 드라이브 연결</Button></span></div>}
      <div className="row wrap"><Button kind="primary" disabled={busy} onClick={make}>{busy ? 'PDF 만드는 중…' : 'PDF로 저장'}</Button>
        {last ? <a href={last.url} target="_blank" rel="noreferrer">📎 {last.name}{last.stamped ? '' : ' (인감 없음)'}</a> : <span className="cap">인감이 찍힌 PDF가 구글 드라이브 거래처 폴더에 저장되고 파일 목록에도 남아요</span>}</div>
      {mine.length > 0 && <div className="field"><span>{aid ? '이 거래처 최근 문서' : '최근 문서'}</span><div className="stack-s">{mine.map(f =>
        <a key={f.id} className="dfile" href={f.url ?? '#'} target="_blank" rel="noreferrer"><span>📄</span><span className="grow clip">{f.name}</span><span className="cap">{md(f.created_at.slice(0, 10))}</span></a>)}</div></div>}
    </div>
    <div className="dprev"><span className="cap">미리보기 · A4 · 실제 PDF엔 인감이 찍혀요</span><A4><Preview d={model} /></A4></div>
  </div>;
}

// A4(595pt 폭)를 화면 폭에 맞춰 줄여 보여줌
function A4({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [s, setS] = useState(1);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => setS(Math.min(1.15, el.clientWidth / 640))); ro.observe(el); return () => ro.disconnect(); }, []);
  return <div ref={ref} className="a4wrap" style={{ height: 842 * s + 4 }}><div className="a4" style={{ transform: `scale(${s})` }}>{children}</div></div>;
}
// 서버 PDF(render.ts)와 같은 칸·글자 크기 (pt 단위를 px로 그대로)
function Preview({ d }: { d: DocModel }) {
  const K = DOC_KINDS[d.kind], { rows, tq, tsum } = docRows(d), n = K.cols.length, sw = K.w.reduce((a, b) => a + b, 0);
  const empty = Array.from({ length: Math.max(0, K.rows - rows.length) }, (_, i) => K.cols.map((_, j) => j === 0 ? String(rows.length + i + 1) : ''));
  const label = d.kind === '납품확인서' ? '납품 담당자' : d.kind === '견적서' ? '영업 안내' : '담당자';
  return <div className="doc">
    <div className="dh"><div><b className="dlogo">JC MEDI Inc.</b><div className="t75">{d.C.tel}</div></div><span className="dtitle">{K.title}</span></div>
    <table className="dt co"><colgroup><col style={{ width: '14%' }} /><col style={{ width: '20%' }} /><col style={{ width: '10%' }} /><col style={{ width: '16%' }} /><col style={{ width: '40%' }} /></colgroup><tbody>
      <tr><td colSpan={4} style={{ height: 25 }}><b>{d.C.name} 대표 {d.C.ceo}</b> <span className="inm">(인)<i className="stamp-ph">인감</i></span></td>
        <td rowSpan={4} className="to"><div>{K.dl}:</div><div className="tdate">{docKo(d.date)}</div><div>{K.pre} # {d.no}</div><div className="tname"><u>{d.to}&nbsp;&nbsp; 貴下</u></div></td></tr>
      <tr><td>업태</td><td>{d.C.bizType}</td><td>종목</td><td>{d.C.bizItem}</td></tr>
      <tr><td>주 소</td><td colSpan={3}>{d.C.address}</td></tr>
      <tr><td colSpan={2}>사업자등록번호</td><td colSpan={2}>{d.C.bizNo}</td></tr></tbody></table>
    <p className="lead">{K.lead}</p>
    <table className="dt it"><colgroup>{K.w.map((w, i) => <col key={i} style={{ width: (w / sw * 100) + '%' }} />)}</colgroup>
      <thead><tr>{K.cols.map(k => <th key={k}>{k}</th>)}</tr></thead>
      <tbody>{[...rows, ...empty].map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={K.cols[j] === '품명' ? 'l' : RIGHT.includes(K.cols[j]) ? 'r' : ''}>{v}</td>)}</tr>)}
        {K.total && <tr className="b">{K.cols.map(k => <td key={k} className={k === '합계' ? 'r' : ''}>{k === '품명' ? 'Total' : k === '수량' ? docN(tq) : k === '합계' ? docN(tsum) : ''}</td>)}</tr>}
        {K.sum && <tr className="b"><td colSpan={2}>합계 금액</td><td colSpan={n - 2}>금 {docN(tsum)} 원 (V.A.T 포함)</td></tr>}
        <tr><td colSpan={n} className="notes" style={{ height: K.sign ? 112 : 172 }}>
          <p>●&nbsp;&nbsp;<b>{label}:</b> {d.guide}</p>{d.memo.split('\n').filter(x => x.trim()).map((x, i) => <p key={i}>●&nbsp;&nbsp;{x}</p>)}
          {d.kind === '거래명세서' && <p style={{ marginTop: 10 }}><b>●&nbsp;&nbsp;상기 물품 수령하였음을 확인함.</b></p>}</td></tr>
        {K.valid && <tr><td colSpan={n} className="notes nt"><b>●&nbsp;&nbsp;견적서 유효기간: {d.valid ? docKo(d.valid) : '견적일로부터 30일'}</b></td></tr>}
        {K.sign && <tr><td colSpan={n} className="notes nt r"><b>인수자: ______________ (인)</b></td></tr>}
      </tbody></table>
    <div className="dfoot"><span>{K.code}</span><span>Rev.1</span></div>
  </div>;
}
