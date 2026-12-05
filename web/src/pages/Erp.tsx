// 📥 ERP 가져오기 — 이카운트 엑셀(판매·구매·재고)을 드라이브 'ERP 업로드' 폴더나 내 기기에서 골라 미리 보고 반영 · 이력 되돌리기 · 원장 점검
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { readXlsx, erpParse, erpParseStock, erpParseLotList, erpParseStockSum, erpGuess, type SaleRow, type Block } from '../lib/erp/parse';
import { loadSrc, importSales, importStock, undoBatches, getLog, checkLedger, rebuildLedger, type Src, type Batch } from '../lib/erp/store';
import { driveList, driveGet, driveDone, driveBack, type DFile } from '../lib/erp/drive';
import { signInWithGoogle, useAuth } from '../lib/auth';
import { today, won } from '../lib/format';
import { Badge, Button, Skeleton, Tabs } from '../components/ui';

const err = (e: unknown) => String((e as Error)?.message ?? e);
const SUB: Record<string, string> = { 판매: '판매', 구매: '구매', 재고: '재고', 기초: '기초 재고', '': '분류 전' };
const KIND: Record<string, string> = { sales: '판매', buy: '구매', stock: '재고' };
const MODE: Record<string, string> = { bal: '기말 재고에 맞춤', base: '기초 재고', delta: '입출고만 더함' };
const HOW: Record<string, [string, 'green' | 'blue' | 'yellow' | 'gray']> = { saved: ['기억', 'green'], same: ['같은 이름', 'green'], gtin: ['GTIN', 'green'], guess: ['추측', 'yellow'], gannap: ['간납', 'blue'] };
type File0 = { id: string; name: string };
type PV =
  | { kind: 'sales' | 'buy'; file: File0; period: string; rows: SaleRow[]; accs: string[]; prods: string[]; amap: Record<string, string>; pmap: Record<string, string>; ahow: Record<string, string>; phow: Record<string, string>; dup: number; from: string; to: string; dropManual: boolean }
  | { kind: 'stock'; file: File0; period: string; from: string; until: string; blocks: Block[]; prods: string[]; pmap: Record<string, string>; phow: Record<string, string>; mode: 'bal' | 'base' | 'delta'; zeroNeg: boolean; warn: string[] };

function build(rows: Awaited<ReturnType<typeof readXlsx>>, file: File0, src: Src): PV {
  const plist = src.prod.filter(x => x.type !== '대분류').map(x => ({ ...x, name: x.spec ? `${x.name} [${x.spec}]` : x.name }));
  const t = today(), st = erpParseStock(rows, t) || erpParseLotList(rows, t) || erpParseStockSum(rows, t);
  if (st) { const prods = [...new Set(st.blocks.map(b => b.name))], pmap: Record<string, string> = {}, phow: Record<string, string> = {};
    prods.forEach(n => { const gt = st.blocks.find(b => b.name === n && b.gtin)?.gtin, byG = gt && src.prod.find(x => x.gtin.replace(/\D/g, '') === String(gt).replace(/\D/g, ''));
      if (byG) { pmap[n] = byG.id; phow[n] = 'gtin'; return; } const g = erpGuess(n, plist); pmap[n] = g.id; phow[n] = g.how || ''; });
    return { kind: 'stock', file, period: st.period, from: st.from || '', until: st.until, blocks: st.blocks, prods, pmap, phow, warn: st.warn || [], zeroNeg: false,
      mode: st.sum ? (/요약형|기초/.test(file.name) ? 'base' : 'bal') : st.delta ? 'delta' : 'bal' }; }
  const p = erpParse(rows), kind = p.buyHead || /매입|구매/.test(file.name) ? 'buy' : 'sales';
  const have = new Set((kind === 'buy' ? src.buys : src.sales).map(x => x.erpKey).filter(Boolean)), A = new Map(src.acc.map(a => [a.id, a]));
  const accs = [...new Set(p.rows.map(r => r.acc))], prods = [...new Set(p.rows.map(r => r.prod))], ships = [...new Set(p.rows.map(r => r.ship).filter(Boolean))];
  const amap: Record<string, string> = {}, pmap: Record<string, string> = {}, ahow: Record<string, string> = {}, phow: Record<string, string> = {};
  accs.forEach(n => { const g = erpGuess(n, src.acc); amap[n] = g.id; ahow[n] = g.how ? (A.get(g.id)?.kind === '간납' ? 'gannap' : g.how) : ''; });
  ships.forEach(n => { if (!(n in amap)) { const g = erpGuess(n, src.acc.filter(a => a.kind !== '대리점' && a.kind !== '간납')); if (g.id) amap[n] = g.id; } });
  prods.forEach(n => { const g = erpGuess(n, plist); pmap[n] = g.id; phow[n] = g.how || ''; });
  const ds = p.rows.map(r => r.date).sort();
  return { kind, file, period: p.period, rows: p.rows, accs, prods, amap, pmap, ahow, phow, dup: p.rows.filter(r => have.has(r.key)).length, from: ds[0] || '', to: ds[ds.length - 1] || '', dropManual: false };
}

export function Erp() {
  const [tab, setTab] = useState<'in' | 'log' | 'check'>('in');
  return <div className="stack erp-page">
    <div className="row wrap"><h1>ERP 가져오기</h1><span className="grow" />
      <Tabs value={tab} onChange={setTab} items={[['in', '가져오기'], ['log', '이력 · 되돌리기'], ['check', '원장 점검']]} /></div>
    {tab === 'in' ? <Import /> : tab === 'log' ? <Log /> : <Check />}
  </div>;
}

// ---------- 가져오기 ----------
function Import() {
  const qc = useQueryClient(), { email } = useAuth();
  const log = useQuery({ queryKey: ['erp-log'], queryFn: getLog });
  const [showDone, setShowDone] = useState(false);
  const files = useQuery({ queryKey: ['erp-files', showDone], enabled: log.isSuccess, retry: false,
    queryFn: () => driveList([...new Set((log.data ?? []).map(b => b.fileId).filter(Boolean))], showDone) });
  const [pv, setPv] = useState<PV | null>(null), [src, setSrc] = useState<Src | null>(null), [busy, setBusy] = useState(''), [msg, setMsg] = useState('');
  const open = async (get: () => Promise<{ name: string; buf: ArrayBuffer }>, id: string) => {
    setBusy('파일 읽는 중…'); setMsg(''); setPv(null);
    try { const [f, s] = await Promise.all([get(), loadSrc()]); setSrc(s); setPv(build(await readXlsx(f.buf), { id, name: f.name }, s)); } catch (e) { setMsg('❌ ' + err(e)); }
    setBusy(''); };
  const run = async () => { if (!pv) return; setBusy('반영 중… (원장까지 다시 만들어요)'); setMsg('');
    try { const by = email ?? '';
      const b: Batch = pv.kind === 'stock' ? await importStock({ file: pv.file, period: pv.period, from: pv.from, until: pv.until, mode: pv.mode, zeroNeg: pv.zeroNeg, pmap: pv.pmap, blocks: pv.blocks, by })
        : await importSales({ kind: pv.kind, file: pv.file, period: pv.period, rows: pv.rows, amap: pv.amap, pmap: pv.pmap, dropManual: pv.dropManual, by });
      if (pv.file.id) await driveDone([pv.file.id]).catch(() => null);
      setMsg(`✅ ${KIND[b.kind]} ${b.kind === 'stock' ? `품목 ${b.n}개 · 입출고 ${b.moves ?? 0}건` : `${b.n}줄 · ${won(b.amount)}`} 반영했어요` + (b.dup ? ` · 이미 있던 ${b.dup}줄은 건너뜀` : '') + (b.skip ? ` · 맞추지 못한 ${b.skip}줄 빠짐` : ''));
      setPv(null); qc.invalidateQueries({});
    } catch (e) { setMsg('❌ ' + err(e)); }
    setBusy(''); };
  const needDrive = (files.error as { code?: string })?.code === 'need_drive';
  return <>
    <section className="card static stack">
      <div className="row wrap"><h2>드라이브 'ERP 업로드' 폴더</h2><span className="grow" />
        <label className="row cap"><input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} /> 완료된 것도</label>
        <label className="btn btn-secondary">내 기기에서 고르기<input type="file" accept=".xlsx" hidden onChange={e => { const f = e.target.files?.[0]; if (f) open(async () => ({ name: f.name, buf: await f.arrayBuffer() }), ''); e.target.value = ''; }} /></label></div>
      {files.isLoading || log.isLoading ? <Skeleton lines={3} /> : needDrive ? <div className="row wrap"><span className="cap">구글 드라이브 연결이 필요해요.</span><Button kind="primary" onClick={() => signInWithGoogle('/erp', true)}>구글 드라이브 연결</Button></div>
        : files.error ? <p className="danger">{err(files.error)}</p>
        : !files.data?.length ? <p className="cap">새 엑셀이 없어요. 이카운트에서 받은 엑셀을 드라이브 'JC 영업관리/ERP 업로드'에 넣어 주세요 — 이름에 판매·구매·재고가 들어 있으면 알아서 나눠요.</p>
        : <ul className="erp-files">{files.data.map((f: DFile) => <li key={f.id}>
            <button className="erp-file" disabled={!!busy} onClick={() => open(() => driveGet(f.id), f.id)}>
              <Badge tone={f.done ? 'gray' : 'blue'}>{SUB[f.sub] ?? f.sub}</Badge><span className="grow ellip">{f.name}</span>
              <span className="cap">{new Date(f.updated).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}{f.done ? ' · 완료' : ''}</span></button></li>)}</ul>}
    </section>
    {busy && <p className="cap">⏳ {busy}</p>}
    {msg && <p className={msg.startsWith('✅') ? 'ok' : 'danger'}>{msg}</p>}
    {pv && src && <Preview pv={pv} src={src} set={setPv} onRun={run} busy={!!busy} />}
  </>;
}

function Pick({ value, list, onChange, extra }: { value: string; list: { id: string; name: string }[]; onChange: (v: string) => void; extra: [string, string][] }) {
  return <select className="input" value={value} onChange={e => onChange(e.target.value)}>
    <option value="">— 빼고 가져오기 —</option>{extra.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    {list.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>;
}

function Preview({ pv, src, set, onRun, busy }: { pv: PV; src: Src; set: (p: PV | null) => void; onRun: () => void; busy: boolean }) {
  const plist = useMemo(() => src.prod.filter(x => x.type !== '대분류').map(x => ({ id: x.id, name: x.spec ? `${x.name} [${x.spec}]` : x.name })), [src]);
  const alist = useMemo(() => src.acc.map(a => ({ id: a.id, name: `${a.name}${a.kind ? ' · ' + a.kind : ''}` })).sort((a, b) => a.name.localeCompare(b.name, 'ko')), [src]);
  const Map_ = ({ names, map, how, list, extra, onSet, count }: { names: string[]; map: Record<string, string>; how: Record<string, string>; list: { id: string; name: string }[]; extra: [string, string][]; onSet: (n: string, v: string) => void; count: (n: string) => number }) =>
    <div className="erp-map">{names.map(n => <div key={n} className={'erp-mrow' + (map[n] ? '' : ' miss')}>
      <div><b>{n}</b> <span className="cap">{count(n)}줄</span> {HOW[how[n]] && <Badge tone={HOW[how[n]][1]}>{HOW[how[n]][0]}</Badge>}</div>
      <Pick value={map[n] || ''} list={list} extra={extra} onChange={v => onSet(n, v)} /></div>)}</div>;
  if (pv.kind === 'stock') {
    const miss = pv.prods.filter(n => !pv.pmap[n]).length, moves = pv.blocks.reduce((a, b) => a + b.moves.length, 0);
    return <section className="card static stack">
      <div className="row wrap"><h2>📦 재고 · {pv.file.name}</h2><span className="grow" /><Button kind="ghost" onClick={() => set(null)}>닫기</Button></div>
      <p className="cap">{pv.period || `${pv.from || '처음'} ~ ${pv.until}`} · 품목 {pv.prods.length}개 · Lot {pv.blocks.length}개 · 입출고 {moves}건</p>
      {pv.warn.map(w => <p key={w} className="danger">⚠️ {w}</p>)}
      <div className="row wrap"><span className="cap">반영 방식</span>
        <select className="input" value={pv.mode} onChange={e => set({ ...pv, mode: e.target.value as 'bal' })}>{Object.entries(MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="row cap"><input type="checkbox" checked={pv.zeroNeg} onChange={e => set({ ...pv, zeroNeg: e.target.checked })} /> 마이너스 재고는 0으로</label></div>
      <h3>품목 맞추기 {miss ? <Badge tone="yellow">{miss}개 안 맞음</Badge> : <Badge tone="green">다 맞음</Badge>}</h3>
      <Map_ names={pv.prods} map={pv.pmap} how={pv.phow} list={plist} extra={[]} onSet={(n, v) => set({ ...pv, pmap: { ...pv.pmap, [n]: v }, phow: { ...pv.phow, [n]: '' } })} count={n => pv.blocks.filter(b => b.name === n).length} />
      <div className="row"><span className="grow" /><Button kind="primary" disabled={busy || miss === pv.prods.length} onClick={onRun}>재고 반영</Button></div>
    </section>;
  }
  const buy = pv.kind === 'buy', ok = pv.rows.filter(r => pv.pmap[r.prod] && (buy || pv.amap[r.acc])).length - pv.dup, amt = pv.rows.reduce((a, r) => a + r.supply, 0);
  const missA = buy ? 0 : pv.accs.filter(n => !pv.amap[n]).length, missP = pv.prods.filter(n => !pv.pmap[n]).length;
  return <section className="card static stack">
    <div className="row wrap"><h2>{buy ? '🛒 구매' : '💰 판매'} · {pv.file.name}</h2><span className="grow" /><Button kind="ghost" onClick={() => set(null)}>닫기</Button></div>
    <p className="cap">{pv.period || `${pv.from} ~ ${pv.to}`} · {pv.rows.length}줄 · {won(amt)}{pv.dup ? ` · 이미 있는 ${pv.dup}줄은 건너뜀` : ''}</p>
    {!buy && <><h3>거래처 맞추기 {missA ? <Badge tone="yellow">{missA}곳 안 맞음</Badge> : <Badge tone="green">다 맞음</Badge>}</h3>
      <Map_ names={pv.accs} map={pv.amap} how={pv.ahow} list={alist} extra={[['new:직납', '＋ 새 병원(직납)으로 등록'], ['new:대리점', '＋ 새 대리점으로 등록']]}
        onSet={(n, v) => set({ ...pv, amap: { ...pv.amap, [n]: v }, ahow: { ...pv.ahow, [n]: '' } })} count={n => pv.rows.filter(r => r.acc === n).length} /></>}
    <h3>품목 맞추기 {missP ? <Badge tone="yellow">{missP}개 안 맞음</Badge> : <Badge tone="green">다 맞음</Badge>}</h3>
    <Map_ names={pv.prods} map={pv.pmap} how={pv.phow} list={plist} extra={[['new:소모품', '＋ 새 소모품으로 등록'], ['new:장비', '＋ 새 장비로 등록']]}
      onSet={(n, v) => set({ ...pv, pmap: { ...pv.pmap, [n]: v }, phow: { ...pv.phow, [n]: '' } })} count={n => pv.rows.filter(r => r.prod === n).length} />
    {!buy && <label className="row cap"><input type="checkbox" checked={pv.dropManual} onChange={e => set({ ...pv, dropManual: e.target.checked })} /> 이 기간에 손으로 넣은 매출은 지우고 ERP 것으로 바꾸기</label>}
    <div className="row"><span className="cap">새로 들어갈 줄 약 {Math.max(ok, 0)}줄</span><span className="grow" /><Button kind="primary" disabled={busy || (!pv.rows.length && !pv.file.id)} onClick={onRun}>{pv.rows.length ? `${buy ? '구매' : '판매'} 가져오기` : '빈 파일로 기록'}</Button></div>
  </section>;
}

// ---------- 이력 · 되돌리기 ----------
function Log() {
  const qc = useQueryClient(), log = useQuery({ queryKey: ['erp-log'], queryFn: getLog });
  const [pick, setPick] = useState<string[]>([]), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  if (log.isLoading) return <Skeleton lines={6} />;
  const undo = async () => { if (!confirm(`고른 ${pick.length}건을 되돌릴까요? 그때 들어온 매출·매입·재고 기록이 지워지고 원장을 다시 만들어요.`)) return;
    setBusy(true); setMsg('');
    try { const back = await undoBatches(pick); await driveBack(back).catch(() => null); setPick([]); setMsg(`✅ ${pick.length}건 되돌렸어요` + (back.length ? ` · 파일 ${back.length}개를 '완료'에서 꺼냈어요` : '')); qc.invalidateQueries({}); }
    catch (e) { setMsg('❌ ' + err(e)); } setBusy(false); };
  return <section className="card static stack">
    <div className="row wrap"><h2>가져오기 이력</h2><span className="cap">최근 40건 · 지금 앱과 같이 씀</span><span className="grow" />
      <Button kind="secondary" disabled={!pick.length || busy} onClick={undo}>{busy ? '되돌리는 중…' : `↩ 되돌리기${pick.length ? ` (${pick.length})` : ''}`}</Button></div>
    {msg && <p className={msg.startsWith('✅') ? 'ok' : 'danger'}>{msg}</p>}
    {!log.data?.length ? <p className="cap">아직 가져온 적이 없어요.</p> : <ul className="erp-log">{log.data.map(b => <li key={b.id}><label className="row">
      <input type="checkbox" checked={pick.includes(b.id)} onChange={e => setPick(p => e.target.checked ? [...p, b.id] : p.filter(x => x !== b.id))} />
      <Badge tone={b.kind === 'stock' ? 'blue' : b.kind === 'buy' ? 'yellow' : 'green'}>{KIND[b.kind]}{b.mode ? ' · ' + MODE[b.mode] : ''}</Badge>
      <span className="grow"><b className="ellip">{b.file || '(직접 고른 파일)'}</b><br /><span className="cap">{b.at} · {b.from}{b.to ? ' ~ ' + b.to : ''} · {b.empty ? '거래 없음' : b.kind === 'stock' ? `품목 ${b.n} · 입출고 ${b.moves ?? 0}` : `${b.n}줄 · ${won(b.amount)}`}{b.dup ? ` · 중복 ${b.dup}` : ''}{b.skip ? ` · 빠짐 ${b.skip}` : ''}</span></span></label></li>)}</ul>}
  </section>;
}

// ---------- 원장 점검 ----------
function Check() {
  const qc = useQueryClient(), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const r = useQuery({ queryKey: ['erp-check'], queryFn: checkLedger, staleTime: 0 });
  const redo = async () => { if (!confirm('원장(전표·줄·Lot 배분)을 새 앱 방식으로 다시 만들까요?')) return; setBusy(true); setMsg('');
    try { const x = await rebuildLedger() as { slips: number; lines: number; allocs: number }; setMsg(`✅ 전표 ${x.slips} · 줄 ${x.lines} · Lot 배분 ${x.allocs}로 다시 만들었어요`); qc.invalidateQueries({}); } catch (e) { setMsg('❌ ' + err(e)); } setBusy(false); };
  if (r.isLoading) return <Skeleton lines={6} />;
  if (r.error) return <p className="danger">{err(r.error)}</p>;
  const d = r.data!, rows: [string, keyof typeof d.now][] = [['전표', 'slips'], ['줄', 'lines'], ['Lot 배분', 'allocs'], ['수량 합(+입 −출)', 'qty'], ['금액 합', 'amount']];
  return <section className="card static stack">
    <div className="row wrap"><h2>원장 점검</h2>{d.same ? <Badge tone="green">똑같아요</Badge> : <Badge tone="yellow">차이 있음</Badge>}<span className="grow" />
      <Button onClick={() => r.refetch()}>다시 점검</Button><Button kind="primary" disabled={busy} onClick={redo}>원장 다시 만들기</Button></div>
    <p className="cap">새 앱이 원본(매출·매입·재고기록)으로 원장을 만들어 보고, 지금 원장과 비교만 해요. 저장은 안 해요.</p>
    {msg && <p className={msg.startsWith('✅') ? 'ok' : 'danger'}>{msg}</p>}
    <table className="tbl"><thead><tr><th></th><th className="num">지금 원장</th><th className="num">새 앱이 만든 것</th></tr></thead>
      <tbody>{rows.map(([l, k]) => <tr key={k} className={d.now[k] !== d.built[k] ? 'warn' : ''}><td>{l}</td><td className="num">{d.now[k].toLocaleString()}</td><td className="num">{d.built[k].toLocaleString()}</td></tr>)}</tbody></table>
    {!d.same && <p className="cap">새 앱에만 있는 줄 {d.nOnlyNew} · 지금 원장에만 있는 줄 {d.nOnlyOld} · 내용이 다른 줄 {d.nDiff} · Lot 배분 차이 {d.aDiff}
      {d.nOnlyNew + d.nOnlyOld + d.nDiff > 0 && <><br /><code>{[...d.onlyNew.map(x => '+' + x), ...d.onlyOld.map(x => '−' + x), ...d.diff.map(x => '≠' + x)].slice(0, 12).join(' ')}</code></>}</p>}
  </section>;
}
