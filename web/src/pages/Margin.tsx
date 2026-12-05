// 💹 매입 · 마진 — 지금 앱 매출 화면의 '📦 매입' · '💹 마진' 탭 (ERP 매출·매입 기준, 판매마다 직전 매입 단가를 원가로)
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { useAccounts } from '../lib/data';
import { useProdFull, type ProdFull } from '../lib/master';
import { today, won, num, md } from '../lib/format';
import { Badge, Kpi, Skeleton, Tabs } from '../components/ui';

type S = { d: string; a: string; p: string; q: number; amt: number };
type B = { d: string; v: string; p: string; q: number; amt: number; price: number };
async function all<T>(table: string, cols: string): Promise<T[]> { const out: T[] = []; for (let i = 0; ; i += 1000) { const { data, error } = await supabase.from(table).select(cols).range(i, i + 999); if (error) throw error; out.push(...(data ?? []) as T[]); if (!data || data.length < 1000) return out; } }
const useMB = () => useQuery({ queryKey: ['margin-src'], queryFn: async () => {
  const [s, b] = await Promise.all([all<any>('erp_sales', 's_date,account_id,product_id,qty,amount'), all<any>('erp_buys', 'b_date,vendor,product_id,qty,amount,price')]);   // eslint-disable-line @typescript-eslint/no-explicit-any
  return { sales: s.map(x => ({ d: String(x.s_date).slice(0, 10), a: x.account_id ?? '', p: x.product_id ?? '', q: Number(x.qty) || 0, amt: Number(x.amount) || 0 })) as S[],
    buys: b.map(x => ({ d: String(x.b_date).slice(0, 10), v: x.vendor ?? '', p: x.product_id ?? '', q: Number(x.qty) || 0, amt: Number(x.amount) || 0, price: Number(x.price) || 0 })) as B[] }; } });
const pct = (r: number | null) => r == null ? '-' : (Math.abs(r) < 10 ? r.toFixed(1) : Math.round(r)) + '%';
const unit = (n: number) => Math.abs(n) < 1e6 ? Math.round(n).toLocaleString('ko-KR') : won(n);
const neg = (v: number) => v < 0 ? 'danger' : '';
const pLabel = (p?: ProdFull) => !p ? '?' : p.spec ? `${p.name} [${p.spec}]` : p.name;

export function Margin() {
  const q = useMB(), pf = useProdFull(), accs = useAccounts(), nav = useNavigate();
  const cy = Number(today().slice(0, 4)), [Y, setY] = useState(cy), [tab, setTab] = useState<'margin' | 'buy'>('margin'), [kind, setKind] = useState(''), [pick, setPick] = useState<number | null>(null), [th, setTh] = useState(15);
  const P = useMemo(() => new Map((pf.data ?? []).map(p => [p.id, p])), [pf.data]), A = useMemo(() => new Map((accs.data ?? []).map(a => [a.id, a])), [accs.data]);
  // 원가: 품목별 매입 단가 목록 (날짜순) → 판매일 직전 매입 단가 · 그 전 매입이 없으면 첫 매입 단가 · '무상입고'면 0 · '무상제공'은 마진에서 빼고 따로
  const bi = useMemo(() => { const m = new Map<string, { d: string; u: number }[]>(); (q.data?.buys ?? []).forEach(b => { if (b.q > 0 && b.amt) (m.get(b.p) ?? m.set(b.p, []).get(b.p)!).push({ d: b.d, u: b.amt / b.q }); });
    m.forEach(l => l.sort((x, z) => x.d.localeCompare(z.d))); return m; }, [q.data]);
  if (q.isLoading || pf.isLoading || accs.isLoading) return <Skeleton lines={8} />;
  if (q.error) return <p className="danger">{String((q.error as Error).message)}</p>;
  const freeIn = (p: string) => P.get(p)?.margin === '무상입고', freeOut = (p: string) => P.get(p)?.margin === '무상제공';
  const unitAt = (p: string, d: string) => { const l = bi.get(p); let r: { u: number } | null = null; if (l) for (const x of l) { if (x.d <= d) r = x; else break; } if (r) return r.u; if (freeIn(p)) return 0; return l ? l[0].u : null; };
  const mOf = (ss: S[]) => { let amt = 0, cost = 0, unk = 0, qq = 0; ss.forEach(s => { if (freeOut(s.p)) return; const c = unitAt(s.p, s.d); if (c != null) { amt += s.amt; cost += s.q * c; qq += s.q; } else unk += s.amt; });
    return { amt, cost, gp: amt - cost, unk, q: qq, rate: amt ? (amt - cost) / amt * 100 : null }; };
  const kindOf = (s: S) => A.get(s.a)?.kind ?? '';
  const sales = (q.data?.sales ?? []).filter(s => !kind || kindOf(s) === kind), buys = q.data?.buys ?? [];
  const years = [...new Set([cy, ...sales.map(s => Number(s.d.slice(0, 4))), ...buys.map(b => Number(b.d.slice(0, 4)))])].filter(Boolean).sort((a, b) => b - a);
  const cols = Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1}월`, test: (d: string) => d.startsWith(`${Y}-${String(i + 1).padStart(2, '0')}`) })).filter((c, i) => Y < cy || i < Number(today().slice(5, 7)));
  const inY = (d: string) => d.startsWith(Y + '-');
  const head = <><div className="row wrap"><h1 className="grow">💹 매입 · 마진</h1><select className="input" value={Y} onChange={e => { setY(Number(e.target.value)); setPick(null); }}>{years.map(y => <option key={y} value={y}>{y}년</option>)}</select></div>
    <Tabs value={tab} onChange={setTab} items={[['margin', '💹 마진'], ['buy', '📦 매입']]} /></>;
  if (!buys.length) return <div className="stack mg-page">{head}<p className="cap">아직 매입 자료가 없어요. ERP 가져오기에서 이카운트 구매현황(매입) 엑셀을 가져오면 마진이 계산돼요.</p></div>;

  if (tab === 'buy') {
    const ids = [...new Set(buys.filter(b => inY(b.d)).map(b => b.p))].sort((a, b) => (P.get(a)?.pos ?? 0) - (P.get(b)?.pos ?? 0));
    const sumB = (f: (b: B) => boolean) => buys.filter(f).reduce((n, b) => n + b.amt, 0);
    const vend: Record<string, number> = {}; buys.filter(b => inY(b.d)).forEach(b => { const k = b.v || '(공급처 없음)'; vend[k] = (vend[k] ?? 0) + b.amt; });
    const vt = Object.values(vend).reduce((a, b) => a + b, 0) || 1, recent = [...buys].sort((x, z) => z.d.localeCompare(x.d)).slice(0, 30);
    return <div className="stack mg-page">{head}
      <section className="card static stack-s"><h3>📦 품목별 매입 · {Y}년</h3><div className="tbl-scroll"><table className="tbl"><thead><tr><th>품목</th>{cols.map(c => <th key={c.label} className="num">{c.label}</th>)}<th className="num">합계</th></tr></thead>
        <tbody>{ids.map(id => <tr key={id}><td>{pLabel(P.get(id))}</td>{cols.map(c => { const v = sumB(b => b.p === id && c.test(b.d)); return <td key={c.label} className="num" title={num(v)}>{v ? won(v) : '-'}</td>; })}<td className="num"><b>{won(sumB(b => b.p === id && inY(b.d)))}</b></td></tr>)}
          <tr className="total"><td>합계</td>{cols.map(c => <td key={c.label} className="num">{won(sumB(b => c.test(b.d))) || '-'}</td>)}<td className="num"><b>{won(sumB(b => inY(b.d)))}</b></td></tr></tbody></table></div></section>
      <section className="card static stack-s"><h3>🏭 공급처별 · {Y}년</h3>{Object.entries(vend).sort((a, b) => b[1] - a[1]).map(([k, v]) => <div key={k} className="mg-bar"><span>{k}</span><span className="mg-track"><i style={{ width: `${Math.max(2, Math.round(v / vt * 100))}%` }} /></span><b>{won(v)}원</b></div>)}</section>
      <section className="card static stack-s"><h3>최근 매입 30건</h3><table className="tbl"><thead><tr><th>일자</th><th>공급처</th><th>품목</th><th className="num">수량</th><th className="num">단가</th><th className="num">금액</th></tr></thead>
        <tbody>{recent.map((b, i) => <tr key={i}><td>{md(b.d)}</td><td>{b.v}</td><td>{pLabel(P.get(b.p))}</td><td className="num">{num(b.q)}</td><td className="num">{unit(b.q ? b.amt / b.q : b.price)}</td><td className="num">{num(b.amt)}</td></tr>)}</tbody></table>
        <p className="cap">잘못 들어온 묶음은 ERP 가져오기 › 이력에서 되돌릴 수 있어요.</p></section>
    </div>;
  }

  const test = pick != null ? cols[pick].test : inY, label = pick != null ? `${Y}년 ${cols[pick].label}` : `${Y}년 전체`;
  const ss = sales.filter(s => test(s.d)), m = mOf(ss), bt = buys.filter(b => test(b.d)).reduce((n, b) => n + b.amt, 0);
  const pr = cols.map((c, i) => ({ c, i, ...mOf(sales.filter(s => c.test(s.d))), buy: buys.filter(b => c.test(b.d)).reduce((n, b) => n + b.amt, 0) }));
  const prow = [...new Set(ss.map(s => s.p))].filter(id => !freeOut(id)).map(id => { const l = ss.filter(s => s.p === id), qq = l.reduce((a, s) => a + s.q, 0), amt = l.reduce((a, s) => a + s.amt, 0), mm = mOf(l), has = bi.has(id) || freeIn(id);
    return { id, q: qq, amt, sp: qq ? amt / qq : 0, cu: has && mm.q ? mm.cost / mm.q : null, mm, has }; }).sort((a, b) => (b.has ? b.mm.gp : -1e15) - (a.has ? a.mm.gp : -1e15));
  const g = new Map<string, S[]>(); ss.forEach(s => (g.get(s.a) ?? g.set(s.a, []).get(s.a)!).push(s));
  const arow = [...g.entries()].map(([id, l]) => ({ id, ...mOf(l) })).filter(r => r.amt);
  // 🔎 마진 점검: 마진율이 기준보다 낮은 거래처(매출 100만 이상) → 같은 구분(직납/대리점) 평균 단가와 비교
  const avg = new Map<string, [number, number]>(); ss.forEach(s => { const k = s.p + '|' + kindOf(s), v = avg.get(k) ?? [0, 0]; v[0] += s.q; v[1] += s.amt; avg.set(k, v); });
  const chk = arow.filter(r => r.amt >= 1e6 && r.rate != null && r.rate < th).map(r => { const l = g.get(r.id)!, by = new Map<string, { q: number; a: number }>();
    l.forEach(s => { if (freeOut(s.p)) return; const v = by.get(s.p) ?? { q: 0, a: 0 }; v.q += s.q; v.a += s.amt; by.set(s.p, v); });
    const items = [...by.entries()].map(([pid, v]) => { const price = v.q ? v.a / v.q : 0, av0 = avg.get(pid + '|' + (A.get(r.id)?.kind ?? '')), av = av0 && av0[0] ? av0[1] / av0[0] : 0, mm = mOf(l.filter(s => s.p === pid));
      return { pid, price, av, cost: mm.q ? mm.cost / mm.q : null, up: av > price ? (av - price) * v.q : 0 }; });
    return { ...r, items, up: items.reduce((n, x) => n + x.up, 0) }; }).sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0));
  const odd = [...bi.entries()].flatMap(([id, l]) => { const us = l.map(x => x.u).sort((a, b) => a - b), med = us[Math.floor((us.length - 1) / 2)]; return l.filter(x => x.u > med * 2 || x.u < med / 2).map(x => ({ id, ...x, med })); });
  const fo = ss.filter(s => freeOut(s.p));
  return <div className="stack mg-page">{head}
    <div className="chips">{[['', '전체'], ['직납', '직납'], ['대리점', '대리점']].map(([k, l]) => <button key={k} className={'chip' + (kind === k ? ' is-on' : '')} onClick={() => setKind(k)}>{l}</button>)}</div>
    <div className="kpis"><Kpi label={`매출 · ${label}`} value={`${won(m.amt + m.unk)}원`} sub={m.unk ? `원가 모르는 ${won(m.unk)}원 포함` : '공급가액'} /><Kpi label="추정 원가" value={`${won(m.cost)}원`} sub="판매마다 직전 ERP 매입 단가" />
      <Kpi label="매출총이익" value={<span className={neg(m.gp)}>{won(m.gp)}원</span>} sub="원가 아는 매출 기준" /><Kpi label="마진율" value={<span className={neg(m.gp)}>{pct(m.rate)}</span>} sub={`같은 기간 매입 지출 ${won(bt)}원`} /></div>
    <section className="card static stack-s"><h3>📅 월별 마진 <span className="cap">월을 누르면 아래가 그 달만 보여요</span></h3><div className="tbl-scroll"><table className="tbl"><thead><tr><th></th>{pr.map(r => <th key={r.i} className="num"><button className={'linkish' + (pick === r.i ? ' mg-on' : '')} onClick={() => setPick(pick === r.i ? null : r.i)}>{r.c.label}</button></th>)}</tr></thead>
      <tbody><tr><td>매출</td>{pr.map(r => <td key={r.i} className="num">{r.amt + r.unk ? won(r.amt + r.unk) : '-'}</td>)}</tr><tr><td>추정 원가</td>{pr.map(r => <td key={r.i} className="num">{r.cost ? won(r.cost) : '-'}</td>)}</tr>
        <tr className="total"><td>이익</td>{pr.map(r => <td key={r.i} className={'num ' + neg(r.gp)}>{r.amt ? won(r.gp) : '-'}</td>)}</tr><tr><td>마진율</td>{pr.map(r => <td key={r.i} className={'num ' + neg(r.gp)}>{pct(r.rate)}</td>)}</tr>
        <tr><td className="cap">매입 지출</td>{pr.map(r => <td key={r.i} className="num cap">{r.buy ? won(r.buy) : '-'}</td>)}</tr></tbody></table></div></section>
    <section className="card static stack-s"><h3>📦 품목별 마진 · {label}</h3><div className="tbl-scroll"><table className="tbl"><thead><tr><th>품목</th><th className="num">수량</th><th className="num">판매가/개</th><th className="num">원가/개</th><th className="num">개당 이익</th><th className="num">매출</th><th className="num">이익</th><th className="num">마진율</th></tr></thead>
      <tbody>{prow.map(r => <tr key={r.id}><td>{pLabel(P.get(r.id))}</td><td className="num">{num(r.q)}</td><td className="num">{unit(r.sp)}</td><td className="num">{r.has ? (r.cu === 0 && freeIn(r.id) ? <Badge tone="green">무상 입고 0</Badge> : unit(r.cu ?? 0)) : <Badge tone="yellow">매입 없음</Badge>}</td>
        <td className={'num ' + (r.has ? neg(r.sp - (r.cu ?? 0)) : '')}>{r.has ? unit(r.sp - (r.cu ?? 0)) : '-'}</td><td className="num">{won(r.amt)}</td><td className={'num ' + (r.has ? neg(r.mm.gp) : '')}>{r.has ? won(r.mm.gp) : '-'}</td><td className={'num ' + (r.has ? neg(r.mm.gp) : '')}>{r.has ? pct(r.mm.rate) : '-'}</td></tr>)}</tbody></table></div>
      {prow.some(r => !r.has) && <p className="cap">'매입 없음' 품목은 ERP 매입 자료가 없어서 이익 계산에서 빠져요.</p>}</section>
    {fo.length > 0 && <section className="card static stack-s"><h3>🎁 무상 제공 · {label} <span className="cap">마진 계산에서 빼고 따로 (품목 › 마진 구분 '무상제공')</span></h3>
      {[...new Set(fo.map(s => s.p))].map(id => { const l = fo.filter(s => s.p === id), qq = l.reduce((n, s) => n + s.q, 0), c = l.reduce((n, s) => n + s.q * (unitAt(s.p, s.d) ?? 0), 0);
        return <div key={id} className="row"><span className="grow">{pLabel(P.get(id))}</span><span className="cap">{num(qq)}개 내줌 · 원가 약 <b>{won(c)}원</b></span></div>; })}</section>}
    <section className="card static stack-s"><h3>🔎 마진 점검 · {label}</h3>
      <div className="row wrap"><span className="cap">마진율</span><div className="chips">{[10, 15, 20, 25].map(v => <button key={v} className={'chip' + (th === v ? ' is-on' : '')} onClick={() => setTh(v)}>{v}%</button>)}</div><span className="cap">보다 낮은 곳 (매출 100만원 이상)</span></div>
      {!chk.length ? <p className="cap">마진율 {th}% 아래인 거래처가 없어요 👍</p> : <><p className="cap">{chk.length}곳 · 단가를 같은 구분(직납/대리점) 평균까지 올리면 <b>+{won(chk.reduce((n, r) => n + r.up, 0))}원</b></p>
        {chk.map(r => <button key={r.id} className="sr-row col" onClick={() => nav(`/account?id=${r.id}`)}>
          <span className="row"><b>{A.get(r.id)?.name ?? '?'}</b><Badge tone="gray">{A.get(r.id)?.kind}</Badge><span className={neg(r.gp)}><b>{pct(r.rate)}</b></span></span>
          <span className="cap">매출 {won(r.amt)}원 · 이익 {won(r.gp)}원{r.up ? ` · 평균가면 +${won(r.up)}원` : ''}</span>
          <span className="cap">{r.items.filter(x => x.cost != null).map(x => `${pLabel(P.get(x.pid))} ${unit(x.price)} (평균 ${unit(x.av)} · 원가 ${unit(x.cost!)})`).join(' / ')}</span></button>)}</>}</section>
    {arow.length > 0 && <section className="card static stack-s"><h3>🏥 거래처별 이익 TOP 10 · {label}</h3><table className="tbl"><thead><tr><th>거래처</th><th className="num">매출</th><th className="num">이익</th><th className="num">마진율</th></tr></thead>
      <tbody>{[...arow].sort((a, b) => b.gp - a.gp).slice(0, 10).map(r => <tr key={r.id} className="clickable" onClick={() => nav(`/account?id=${r.id}`)}><td>{A.get(r.id)?.name ?? '?'}</td><td className="num">{won(r.amt)}</td><td className={'num ' + neg(r.gp)}>{won(r.gp)}</td><td className={'num ' + neg(r.gp)}>{pct(r.rate)}</td></tr>)}</tbody></table></section>}
    {odd.length > 0 && <section className="card static stack-s warnbox"><h3>⚠️ 단가가 다른 줄과 많이 다른 매입 {odd.length}건</h3><p className="cap">이 단가가 적용되는 기간의 판매 이익이 크게 흔들려요. 잘못 들어간 줄이면 ERP에서 고쳐 다시 가져와 주세요.</p>
      {odd.slice(0, 10).map((x, i) => <div key={i} className="cap">{md(x.d)} · {pLabel(P.get(x.id))} · 단가 {unit(x.u)} (보통 {unit(x.med)})</div>)}</section>}
    <p className="cap">ERP 매출·매입 기준 마진이에요 (판매마다 직전 매입 단가). 운송비·대리점 수수료는 빠져 있어요. 장비+소모품 묶음 손익은 아직 지금 앱에만 있어요.</p>
  </div>;
}
