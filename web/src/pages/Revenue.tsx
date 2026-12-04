import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAccounts, useProducts } from '../lib/data';
import { md, num, today, won } from '../lib/format';
import { useSales, type SaleRow } from '../lib/ledger';
import { Kpi, Skeleton, Tabs } from '../components/ui';

type Per = 'm' | 'q' | 'ytd' | '12' | 'ly';
const PERS: [Per, string][] = [['m', '이번 달'], ['q', '이번 분기'], ['ytd', '올해'], ['12', '최근 12개월'], ['ly', '작년']];
const addMonths = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
function range(per: Per): [string, string] {
  const t = today(), y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  if (per === 'm') return [t.slice(0, 8) + '01', t];
  if (per === 'q') return [`${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`, t];
  if (per === 'ly') return [`${y - 1}-01-01`, `${y - 1}-12-31`];
  if (per === '12') return [addMonths(t.slice(0, 7), -11) + '-01', t];
  return [`${y}-01-01`, t];
}
const C_CUR = '#2383E2', C_PREV = '#0F9D7A';   // 고른 기간 · 1년 전 같은 달 (지금 앱 매출 화면과 같은 색)

export function Revenue() {
  const nav = useNavigate(), accs = useAccounts(), prods = useProducts();
  const [per, setPer] = useState<Per>('ytd'), [by, setBy] = useState<'acc' | 'prod'>('acc');
  const [whoBy, setWhoBy] = useState<'hosp' | 'dealer'>(() => { try { return (localStorage.getItem('revWho') as 'hosp' | 'dealer') || 'hosp'; } catch { return 'hosp'; } });
  const [f, t] = range(per), sales = useSales(f, t);
  const A = useMemo(() => new Map((accs.data ?? []).map(a => [a.id, a])), [accs.data]);
  const P = useMemo(() => new Map((prods.data ?? []).map(p => [p.id, p])), [prods.data]);
  const head = <><div><h1>💰 매출</h1><p className="muted">ERP 매출 전표 기준 · 공급가액 · 반품은 빼고 계산</p></div>
    <div className="chips">{PERS.map(([k, l]) => <button key={k} className={'chip' + (per === k ? ' is-on' : '')} onClick={() => setPer(k)}>{l}</button>)}</div></>;
  if (sales.error) return <div className="stack">{head}<p className="danger">매출을 못 불러왔어요: {String((sales.error as Error).message)}</p></div>;
  if (!sales.data || accs.isLoading) return <div className="stack">{head}<Skeleton /></div>;

  const { cur, prev } = sales.data, sum = (a: SaleRow[], i: 3 | 4) => a.reduce((n, r) => n + r[i], 0);
  const whoOf = (r: SaleRow) => whoBy === 'dealer' ? r[1] : (r[5] || r[1]);
  const amt = sum(cur, 4), pAmt = sum(prev, 4), qty = sum(cur, 3), accN = new Set(cur.filter(r => r[4] > 0).map(whoOf)).size;
  const yo = pAmt ? Math.round((amt - pAmt) / pAmt * 100) : null;
  // 월별 막대 (같은 축 하나)
  const months: string[] = []; for (let m = f.slice(0, 7); m <= t.slice(0, 7); m = addMonths(m, 1)) months.push(m);
  const byM = (a: SaleRow[], shift: boolean) => { const o: Record<string, number> = {}; a.forEach(r => { const k = shift ? (Number(r[0].slice(0, 4)) + 1) + r[0].slice(4, 7) : r[0].slice(0, 7); o[k] = (o[k] ?? 0) + r[4]; }); return o; };
  const cm = byM(cur, false), pm = byM(prev, true), mx = Math.max(1, ...months.map(m => Math.max(cm[m] ?? 0, pm[m] ?? 0)));
  const W = 1100, H = 240, pl = 56, pb = 24, cw = (W - pl) / months.length, bw = Math.max(6, Math.min(28, (cw - 10) / 2)), y = (v: number) => H - pb - (H - pb - 8) * Math.max(0, v) / mx;
  const bar = (x: number, v: number, c: string, lbl: string, m: string) => v > 0 ? <path className="bar" d={`M${x},${H - pb} V${y(v) + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H - pb} Z`} fill={c}><title>{`${lbl} ${Number(m.slice(5))}월 · ${num(Math.round(v))}원`}</title></path> : null;
  // 거래처별 · 품목별 표
  const grp = (a: SaleRow[]) => { const o: Record<string, [number, number]> = {}; a.forEach(r => { const k = by === 'acc' ? whoOf(r) : r[2]; o[k] = o[k] ?? [0, 0]; o[k][0] += r[4]; o[k][1] += r[3]; }); return o; };
  const gc = grp(cur), gp = grp(prev), keys = Object.keys(gc).filter(k => gc[k][0] || gc[k][1]).sort((a, b) => gc[b][0] - gc[a][0]), top = Math.max(1, ...keys.map(k => gc[k][0]));
  const nm = (k: string) => by === 'acc' ? A.get(k)?.name || '(거래처 없음)' : (P.get(k)?.short || P.get(k)?.name) || '(품목 없음)';

  return <div className="stack">
    {head}
    <div className="kpis">
      <Kpi label="매출액" value={won(amt)} sub={`${md(f)} – ${md(t)}`} />
      <Kpi label="1년 전 같은 기간 대비" value={yo === null ? '—' : <span className={yo < 0 ? 'danger' : ''}>{(yo > 0 ? '+' : '') + yo + '%'}</span>} sub={`1년 전 ${won(pAmt)}`} />
      <Kpi label="판매 수량" value={num(qty)} sub="반품 뺀 순수량" />
      <Kpi label="거래처" value={accN} sub={whoBy === 'dealer' ? '매출 전표의 거래처 (대리점 기준)' : '매출이 있는 병원 (대리점 납품은 병원으로)'} />
    </div>
    <div className="chart">
      <div className="legend"><span><i style={{ background: C_CUR }} />{t.slice(0, 4)}년{per === 'ly' ? '' : ' (고른 기간)'}</span><span><i style={{ background: C_PREV }} />1년 전 같은 달</span></div>
      <div className="chart-scroll"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="월별 매출">
        {[0, 0.5, 1].map(k => mx * k).map((v, i) => <g key={i}><line x1={pl} x2={W} y1={y(v)} y2={y(v)} stroke="var(--border-subtle)" strokeWidth={1} /><text x={pl - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--text-secondary)">{won(v)}</text></g>)}
        {months.map((m, i) => { const x = pl + i * cw + (cw - bw * 2 - 2) / 2;
          return <g key={m}>{bar(x, pm[m] ?? 0, C_PREV, '1년 전', m)}{bar(x + bw + 2, cm[m] ?? 0, C_CUR, m.slice(0, 4) + '년', m)}
            <text x={pl + i * cw + cw / 2} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--text-secondary)">{Number(m.slice(5))}월</text></g>; })}
      </svg></div>
    </div>
    <div className="row wrap" style={{ alignItems: 'flex-end' }}>
      <div className="grow"><Tabs value={by} items={[['acc', '거래처별'], ['prod', '품목별']]} onChange={setBy} /></div>
      {by === 'acc' && <div className="chips" role="group" aria-label="대리점 납품 묶는 기준"><span className="cap" style={{ alignSelf: 'center' }}>대리점 납품은</span>
        {([['hosp', '병원 기준'], ['dealer', '대리점 기준']] as const).map(([k, l]) => <button key={k} className={'chip' + (whoBy === k ? ' is-on' : '')}
          onClick={() => { setWhoBy(k); try { localStorage.setItem('revWho', k); } catch { /* */ } }}>{l}</button>)}</div>}
    </div>
    {keys.length ? <div className="tbl-wrap"><table className="tbl">
      <thead><tr><th>{by === 'acc' ? '거래처' : '품목'}</th><th className="num">매출</th><th style={{ width: 160 }}>비중</th><th className="num">수량</th><th className="num">1년 전</th><th className="num">증감</th></tr></thead>
      <tbody>{keys.slice(0, 100).map(k => { const c = gc[k], p = (gp[k] ?? [0])[0], dv = c[0] - p, link = by === 'acc' && A.has(k);
        return <tr key={k} className={link ? 'clickable' : ''} onClick={link ? () => nav(`/sales?sel=${k}`) : undefined}>
          <td><b className="strong">{nm(k)}</b>{link && A.get(k)?.kind && <span className="tag"> {A.get(k)?.kind}</span>}</td>
          <td className="num strong">{num(Math.round(c[0]))}</td>
          <td><div className="bar2"><i style={{ width: `${Math.round(c[0] / top * 100)}%` }} /></div></td>
          <td className="num muted">{num(c[1])}</td><td className="num muted">{p ? num(Math.round(p)) : '—'}</td>
          <td className={'num' + (dv < 0 ? ' danger' : '')}>{p ? (dv > 0 ? '+' : '') + won(dv) : <span className="faint">신규</span>}</td></tr>; })}</tbody></table></div>
      : <div className="empty">이 기간 매출이 없어요.</div>}
    <div className="cap">{keys.length}{by === 'acc' ? '곳' : '개 품목'}{keys.length > 100 ? ' · 상위 100개만' : ''}</div>
  </div>;
}
