import { useMemo, useState } from 'react';
import { useAccounts, useProducts, type Product } from '../lib/data';
import { dday, md, num } from '../lib/format';
import { KIND, lotTrace, useLedgerAt, useLogi, type LotRow, type Move, type TraceLot } from '../lib/ledger';
import { Badge, Button, DataTable, Kpi, SidePanel, Skeleton, Tabs, type Col } from '../components/ui';

type Tab = 'stock' | 'lot' | 'move' | 'trace';
type Row = { p: Product; q: number; sf: number; low: boolean; lots: (LotRow & { dd: number | null })[]; ex: (LotRow & { dd: number | null }) | null };
const pn = (p?: Product) => p ? (p.short || p.name) : '?';
// 유효기간 배지: 지났거나 30일 이내 빨강, 90일 이내 노랑
function Exp({ e }: { e: { expiry: string | null; dd: number | null } }) {
  if (e.dd === null || !e.expiry) return <span className="faint">—</span>;
  return <Badge tone={e.dd <= 30 ? 'red' : e.dd <= 90 ? 'yellow' : 'gray'}>{e.expiry.slice(0, 10)}{e.dd < 0 ? ' · 지남' : e.dd <= 90 ? ` · D-${e.dd}` : ''}</Badge>;
}
const Q = ({ v }: { v: number }) => <b className="strong">{v > 0 ? '+' : ''}{num(v)}</b>;

export function Logistics() {
  const lg = useLogi(), prods = useProducts(), accs = useAccounts(), at = useLedgerAt();
  const [tab, setTab] = useState<Tab>('stock'), [q, setQ] = useState(''), [low, setLow] = useState(false), [exp, setExp] = useState(false), [sel, setSel] = useState<string | null>(null);
  const [tq, setTq] = useState(''), [tr, setTr] = useState<{ busy?: boolean; err?: string; r?: TraceLot[] }>({});
  const P = useMemo(() => new Map((prods.data ?? []).map(p => [p.id, p])), [prods.data]);
  const A = useMemo(() => new Map((accs.data ?? []).map(a => [a.id, a])), [accs.data]);
  const m = useMemo(() => {
    if (!lg.data || !prods.data) return null;
    const st = new Map(lg.data.stock.map(x => [x.product_id, Number(x.qty) || 0]));
    const lots = lg.data.lots.map(l => ({ ...l, qty: Number(l.qty) || 0, dd: l.expiry ? dday(l.expiry) : null }));
    const byP = new Map<string, typeof lots>(); lots.forEach(l => byP.set(l.product_id, [...(byP.get(l.product_id) ?? []), l]));
    const rows: Row[] = prods.data.filter(p => p.type !== '대분류' && (st.get(p.id) || p.active !== false)).map(p => { const ls = byP.get(p.id) ?? [], qq = st.get(p.id) ?? 0, sf = Number(p.safety) || 0;
      const ex = ls.filter(l => l.dd !== null).sort((a, b) => a.dd! - b.dd!)[0] ?? null; return { p, q: qq, sf, low: sf > 0 && qq < sf, lots: ls, ex }; })
      .sort((a, b) => Number(b.low) - Number(a.low) || b.q - a.q || a.p.name.localeCompare(b.p.name, 'ko'));
    return { rows, lots };
  }, [lg.data, prods.data]);
  const who = (accountId: string | null, hospitalId: string | null, partner: string | null) => A.get(hospitalId ?? '')?.name || A.get(accountId ?? '')?.name || partner || '';
  const go = async (v: string) => { setTab('trace'); setTq(v); setSel(null); setTr({ busy: true }); try { setTr({ r: await lotTrace(v) }); } catch (e) { setTr({ err: String((e as Error).message ?? e) }); } };

  const head = <div><h1>🚚 물류</h1><p className="muted">재고 · Lot · 입출고 — ERP 재고 파일로 맞춘 거래 원장 기준{at.data ? ` · ${new Date(at.data).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul' })} 맞춤` : ''}</p></div>;
  if (lg.error) return <div className="stack">{head}<p className="danger">원장을 못 불러왔어요: {String((lg.error as Error).message)}</p></div>;
  if (!m) return <div className="stack">{head}<Skeleton /></div>;

  const s = q.trim().toLowerCase(), hit = (p?: Product) => !s || [p?.name, p?.short, p?.spec].join(' ').toLowerCase().includes(s);
  const tot = m.rows.reduce((a, r) => a + r.q, 0), exp90 = m.lots.filter(l => l.dd !== null && l.dd <= 90).length, lowN = m.rows.filter(r => r.low).length;
  const cur = m.rows.find(r => r.p.id === sel) ?? null;

  const stockCols: Col<Row>[] = [
    { key: 'p', label: '품목', render: r => <><b className="strong">{pn(r.p)}</b>{r.low && <> <Badge tone="red">부족</Badge></>}</> },
    { key: 's', label: '규격', render: r => <span className="muted">{r.p.spec}</span> },
    { key: 'q', label: '재고', num: true, render: r => <><b className="strong">{num(r.q)}</b> <span className="faint">{r.p.unit}</span></> },
    { key: 'sf', label: '안전재고', num: true, render: r => <span className="muted">{r.sf ? num(r.sf) : '—'}</span> },
    { key: 'l', label: 'Lot', num: true, render: r => <span className="muted">{r.lots.length || '—'}</span> },
    { key: 'e', label: '가장 빠른 유효기간', render: r => r.ex ? <Exp e={r.ex} /> : <span className="faint">—</span> }];
  type L = (typeof m.lots)[number];
  const lotCols: Col<L>[] = [
    { key: 'n', label: 'Lot', render: l => <b className="strong tnum">{l.lot_no}</b> },
    { key: 'p', label: '품목', render: l => <span className="muted">{pn(P.get(l.product_id))}</span> },
    { key: 'e', label: '유효기간', render: l => <Exp e={l} /> },
    { key: 'q', label: '수량', num: true, render: l => num(l.qty) },
    { key: 't', label: '', render: () => <span className="cap">추적 ›</span> }];
  const moveCols: Col<Move & { i: number }>[] = [
    { key: 'd', label: '날짜', render: x => <span className="muted">{md(x.date)}</span> },
    { key: 'k', label: '구분', render: x => { const k = KIND[x.kind] ?? [x.kind, 'gray']; return <Badge tone={k[1]}>{k[0]}</Badge>; } },
    { key: 'p', label: '품목', render: x => pn(P.get(x.productId)) },
    { key: 'q', label: '수량', num: true, render: x => <Q v={x.q} /> },
    { key: 'w', label: '거래처', render: x => <span className="muted clip">{who(x.accountId, x.hospitalId, x.partner)}</span> }];

  let body;
  if (tab === 'stock') { const rs = m.rows.filter(r => hit(r.p) && (!low || r.low));
    body = <><DataTable rows={rs} cols={stockCols} rowKey={r => r.p.id} selected={sel} onRow={r => setSel(sel === r.p.id ? null : r.p.id)} /><div className="cap">{rs.length}개 품목</div></>; }
  else if (tab === 'lot') { const ls = m.lots.filter(l => (hit(P.get(l.product_id)) || l.lot_no.toLowerCase().includes(s)) && (!exp || (l.dd !== null && l.dd <= 90)));
    body = <><DataTable rows={ls} cols={lotCols} rowKey={l => l.lot_id} onRow={l => go(l.lot_no)} /><div className="cap">{ls.length}개 Lot</div></>; }
  else if (tab === 'move') { const ms = lg.data!.moves.map((x, i) => ({ ...x, i })).filter(x => hit(P.get(x.productId)) || who(x.accountId, x.hospitalId, x.partner).toLowerCase().includes(s)).slice(0, 300);
    body = <><DataTable rows={ms} cols={moveCols} rowKey={x => String(x.i)} /><div className="cap">최근 90일 · {ms.length}줄{ms.length >= 300 ? ' (300줄까지)' : ''}</div></>; }
  else body = <div className="stack-s">
    <div className="filters"><input className="input" style={{ flex: '0 1 320px' }} placeholder="Lot 번호 일부 (2글자 이상)" value={tq} onChange={e => setTq(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') go(tq); }} />
      <Button kind="primary" icon="search" onClick={() => go(tq)}>추적</Button></div>
    {tr.busy ? <Skeleton /> : tr.err ? <p className="danger">{tr.err}</p> : tr.r ? (tr.r.length ? tr.r.map(l => <div key={l.id} className="card static">
      <div className="row wrap"><b className="strong" style={{ fontSize: 16 }}>{l.lotNo}</b><span className="muted">{pn(P.get(l.productId))}</span><Exp e={{ expiry: l.expiry, dd: l.expiry ? dday(l.expiry) : null }} /><span className="grow" /><span>남은 수량 <b className="strong">{num(l.left)}</b></span></div>
      {l.moves.length ? l.moves.map((x, i) => { const k = KIND[x.kind] ?? [x.kind, 'gray'];
        return <div key={i} className="tline"><span className="cap td">{md(x.date)}</span><Badge tone={k[1]}>{k[0]}</Badge><span className="grow">{who(x.accountId, x.hospitalId, x.partner)}{x.manual && <span className="tag"> 직접 붙임</span>}</span><Q v={x.q} /></div>; })
        : <span className="faint">이동 기록 없음</span>}</div>) : <p className="muted">그 번호의 Lot이 없어요.</p>)
      : <p className="muted">Lot 번호로 입고 → 어느 병원에 나갔는지 → 남은 수량까지 날짜순으로 보여줘요.</p>}</div>;

  return <div className="with-panel">
    <div className="stack">
      {head}
      <div className="kpis">
        <Kpi label="총 재고" value={num(tot)} sub={`${m.rows.filter(r => r.q).length}개 품목`} active={tab === 'stock' && !low} onClick={() => { setTab('stock'); setLow(false); }} />
        <Kpi label="Lot" value={m.lots.length} sub="수량이 남은 Lot" active={tab === 'lot' && !exp} onClick={() => { setTab('lot'); setExp(false); }} />
        <Kpi label="유효기간 90일 이내" value={exp90} sub={exp90 ? '먼저 내보낼 Lot' : '없음'} active={tab === 'lot' && exp} onClick={() => { setTab('lot'); setExp(true); }} />
        <Kpi label="안전재고 부족" value={<span className={lowN ? 'danger' : ''}>{lowN}</span>} sub="안전재고보다 적은 품목" active={tab === 'stock' && low} onClick={() => { setTab('stock'); setLow(true); }} />
      </div>
      <Tabs value={tab} items={[['stock', '품목별 재고'], ['lot', 'Lot별'], ['move', '최근 입출고'], ['trace', 'Lot 추적']]} onChange={v => { setTab(v); setSel(null); }} />
      {tab !== 'trace' && <div className="filters"><input className="input grow" type="search" placeholder="품목 · 규격 · Lot · 거래처 검색" value={q} onChange={e => setQ(e.target.value)} />
        {tab === 'lot' && exp && <button className="chip is-on" onClick={() => setExp(false)}>유효기간 90일 이내 ✕</button>}
        {tab === 'stock' && low && <button className="chip is-on" onClick={() => setLow(false)}>부족한 품목만 ✕</button>}</div>}
      {body}
    </div>
    {cur && <SidePanel title={pn(cur.p)} sub={[cur.p.spec, cur.p.unit].filter(Boolean).join(' · ')} onClose={() => setSel(null)}>
      <div className="grid2"><div className="card static"><span className="cap">재고</span><b className="big">{num(cur.q)}</b></div>
        <div className="card static"><span className="cap">안전재고</span><b className={'big' + (cur.low ? ' danger' : '')}>{cur.sf ? num(cur.sf) : '—'}</b></div></div>
      <div><span className="cap">Lot (유효기간 빠른 순)</span>{cur.lots.length ? cur.lots.map(l => <button key={l.lot_id} className="tline hit" onClick={() => go(l.lot_no)}>
        <span className="grow strong">{l.lot_no}</span><Exp e={l} /><b className="tnum" style={{ minWidth: 40, textAlign: 'right' }}>{num(l.qty)}</b></button>) : <div className="faint">Lot 없음</div>}</div>
      <div><span className="cap">최근 입출고</span>{lg.data!.moves.filter(x => x.productId === cur.p.id).slice(0, 12).map((x, i) => { const k = KIND[x.kind] ?? [x.kind, 'gray'];
        return <div key={i} className="tline"><span className="cap td">{md(x.date)}</span><Badge tone={k[1]}>{k[0]}</Badge><span className="muted grow clip">{who(x.accountId, x.hospitalId, x.partner)}</span><Q v={x.q} /></div>; })}
        {!lg.data!.moves.some(x => x.productId === cur.p.id) && <div className="faint">최근 90일 기록 없음</div>}</div>
    </SidePanel>}
  </div>;
}
