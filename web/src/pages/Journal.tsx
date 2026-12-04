import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAccounts, useActivities, useProducts, type Activity } from '../lib/data';
import { md, today } from '../lib/format';
import { deleteJournal, removeJournalFile, uploadJournalFile, jTags, patchJournal, saveJournal, stLabel, stTone, useIdeaCfg, useJournal, useJournalFiles, type IdeaCfg, type JFile, type Journal as J } from '../lib/journal';
import { FollowupForm, IssueList } from '../components/Issues';
import { Badge, Button, SidePanel, Skeleton, Tabs, Tag } from '../components/ui';

type Tab = 'journal' | 'issue';
const refresh = (qc: ReturnType<typeof useQueryClient>) => Promise.all(['journal', 'journal-files', 'activities'].map(k => qc.invalidateQueries({ queryKey: [k] })));
const useWide = () => { const m = () => window.matchMedia('(min-width: 1024px)').matches; const [w, setW] = useState(m);
  useEffect(() => { const f = () => setW(m()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []); return w; };
// 본문의 #태그를 칩 모양으로
const Body = ({ text }: { text: string }) => <>{text.split(/(#[^\s#,.]+)/g).map((p, i) => p.startsWith('#') ? <span key={i} className="itag">{p}</span> : p)}</>;
const fileIc = (f: JFile) => /pdf/.test(f.mime ?? f.name ?? '') ? '📄' : /sheet|xls/.test(f.mime ?? f.name ?? '') ? '📊' : /image/.test(f.mime ?? '') ? '🖼️' : '📎';

export function Journal() {
  const qc = useQueryClient(), nav = useNavigate(), wide = useWide();
  const js = useJournal(), files = useJournalFiles(), accs = useAccounts(), acts = useActivities(), prods = useProducts(), { cfg, isLoading: cfgL } = useIdeaCfg();
  const [tab, setTab] = useState<Tab>('journal'), [q, setQ] = useState(''), [st, setSt] = useState(''), [g, setG] = useState(''), [tag, setTag] = useState('');
  const [sel, setSel] = useState<string | null>(null), [form, setForm] = useState<{ j?: J; content?: string } | null>(null), [fu, setFu] = useState<Activity | null>(null);
  const [quick, setQuick] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const A = useMemo(() => new Map((accs.data ?? []).map(a => [a.id, a])), [accs.data]);
  const P = useMemo(() => new Map((prods.data ?? []).map(p => [p.id, p])), [prods.data]);
  const F = useMemo(() => { const m = new Map<string, JFile[]>(); (files.data ?? []).forEach(f => m.set(f.journal_id, [...(m.get(f.journal_id) ?? []), f])); return m; }, [files.data]);
  const err = js.error || accs.error || acts.error;
  if (err) return <div className="stack"><h1>📓 일지 · 이슈</h1><p className="danger">데이터를 못 불러왔어요: {String((err as Error).message)}</p></div>;
  if (js.isLoading || accs.isLoading || acts.isLoading || cfgL) return <div className="stack"><h1>📓 일지 · 이슈</h1><Skeleton /></div>;

  const all = (js.data ?? []).slice().sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || ((b.j_date ?? '') + b.created_at).localeCompare((a.j_date ?? '') + a.created_at));
  const tagCnt = new Map<string, number>(); all.forEach(j => jTags(j).forEach(t => tagCnt.set(t, (tagCnt.get(t) ?? 0) + 1)));
  const topTags = [...tagCnt].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const s = q.trim().toLowerCase();
  const rows = all.filter(j => (!st || j.status === st) && (!g || j.grp === g) && (!tag || jTags(j).includes(tag))
    && (!s || [j.title, j.content, j.tags, A.get(j.account_id ?? '')?.name].join(' ').toLowerCase().includes(s)));
  const acts0 = (acts.data ?? []), issues = acts0.filter(t => t.type === '이슈' && !t.resolved_at);
  const cur = all.find(j => j.id === sel) ?? null;
  const pinned = all.filter(j => j.pinned).length;

  const quickSave = async () => { if (!quick.trim()) { setMsg('내용을 적어 주세요'); return; }
    setBusy(true); setMsg('');
    try { await saveJournal({ title: '', content: quick, tags: '', accountId: '', group: '', status: cfg.statuses[0][0], date: today() }, cfg); setQuick(''); await refresh(qc); }
    catch (e) { setMsg('저장 못 했어요: ' + String((e as Error).message ?? e)); } setBusy(false); };
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await refresh(qc); } catch (e) { alert('저장 못 했어요: ' + String((e as Error).message ?? e)); } };
  const del = (j: J) => { const n = F.get(j.id)?.length ?? 0;
    if (!confirm(`'${(j.title || j.content || '').slice(0, 40)}' 일지를 지울까요?${j.act_id ? '\n병원 활동에 남긴 일지 기록도 같이 지워요.' : ''}${n ? `\n첨부 ${n}개는 기록만 지우고 드라이브 파일은 남아요.` : ''}`)) return;
    setSel(null); act(() => deleteJournal(j)); };
  const detail = (j: J) => <JDetail j={j} cfg={cfg} files={F.get(j.id) ?? []} acc={A.get(j.account_id ?? '')?.name}
    onEdit={() => setForm({ j })} onDel={() => del(j)} onPin={() => act(() => patchJournal(j, { pinned: !j.pinned }))}
    onStatus={v => act(() => patchJournal(j, { status: v }))} onAcc={() => nav(`/sales?sel=${j.account_id}`)}
    onUpload={fs => act(async () => { for (const f of fs) await uploadJournalFile(j, f); })} onRmFile={f => { if (confirm(`'${f.name}' 첨부를 뺄까요?`)) act(() => removeJournalFile(f)); }} />;
  const chip = (on: boolean, label: ReactNode, onClick: () => void, key: string) => <button key={key} className={'chip' + (on ? ' is-on' : '')} onClick={onClick}>{label}</button>;

  return <div className="with-panel">
    <div className="stack">
      <div className="row"><div className="grow"><h1>📓 일지 · 이슈</h1><p className="muted">영업 아이디어·미팅 메모와 해결 전 이슈를 한곳에서</p></div>
        {tab === 'journal' && <Button kind="primary" icon="plus" onClick={() => setForm({})}>새 일지</Button>}</div>
      <Tabs value={tab} items={[['journal', `일지 ${all.length}`], ['issue', `열린 이슈 ${issues.length}`]]} onChange={v => { setTab(v); setSel(null); }} />
      {tab === 'journal' && <>
        <div className="card static jquick">
          <textarea className="input" rows={2} value={quick} onChange={e => setQuick(e.target.value)} placeholder="💡 떠오른 생각을 바로 적어요 · #태그 를 붙이면 자동 분류 (Ctrl+Enter 저장)"
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); quickSave(); } }} />
          <div className="row"><span className="cap grow">빨리 적고, 병원·품목군은 나중에 붙여도 돼요</span>
            <Button kind="ghost" onClick={() => { setForm({ content: quick }); }}>자세히</Button><Button kind="primary" disabled={busy} onClick={quickSave}>{busy ? '저장 중…' : '저장'}</Button></div>
          {msg && <p className="danger">{msg}</p>}
        </div>
        <div className="filters"><input className="input grow" type="search" placeholder="내용 · 태그 · 병원 검색" value={q} onChange={e => setQ(e.target.value)} /></div>
        <div className="chips">{chip(!st, `전체 ${all.length}`, () => setSt(''), '_')}
          {cfg.statuses.map(([n]) => chip(st === n, `${stLabel(cfg, n)} ${all.filter(j => j.status === n).length}`, () => setSt(st === n ? '' : n), n))}
          {pinned > 0 && <span className="cap jpin-n">📌 고정 {pinned}</span>}</div>
        {(cfg.groups.length > 0 || topTags.length > 0) && <div className="chips scroll">
          {cfg.groups.map(x => chip(g === x, x, () => setG(g === x ? '' : x), 'g' + x))}
          {cfg.groups.length > 0 && topTags.length > 0 && <span className="jsep" />}
          {topTags.map(([t, n]) => chip(tag === t, <>#{t} <small className="faint">{n}</small></>, () => setTag(tag === t ? '' : t), 't' + t))}</div>}
        {rows.length ? <div className="jlist">{rows.map(j => { const open = sel === j.id, fs = F.get(j.id)?.length ?? 0;
          return <div key={j.id} className={'card jcard' + (open ? ' is-sel' : '') + (j.pinned ? ' is-pin' : '')}>
            <button className="jhit" onClick={() => setSel(open ? null : j.id)} aria-expanded={open}>
              <div className="row"><Badge tone={stTone(j.status)}>{stLabel(cfg, j.status)}</Badge><span className="cap">{md(j.j_date)}</span>
                {j.grp && <Tag>{j.grp}</Tag>}<span className="grow" />{fs > 0 && <span className="cap">📎 {fs}</span>}{j.pinned && <span title="고정">📌</span>}</div>
              {j.title && <b className="strong">{j.title}</b>}
              {j.content && <div className={'pre jbody' + (open && !wide ? '' : ' clamp')}><Body text={j.content} /></div>}
              {j.account_id && <span className="cap">🏥 {A.get(j.account_id)?.name ?? '?'}</span>}
            </button>
            {open && !wide && <div className="jinline">{detail(j)}</div>}
          </div>; })}</div>
          : <div className="empty">{all.length ? '조건에 맞는 일지가 없어요.' : '아직 적은 일지가 없어요. 위 칸에 바로 적어 보세요 ✍️'}</div>}
        <div className="cap">{rows.length}건</div>
      </>}
      {tab === 'issue' && <IssueList issues={issues} all={acts0} A={A} P={P} onFollow={setFu} />}
    </div>
    {wide && tab === 'journal' && cur && <SidePanel title={cur.title || (cur.content ?? '').replace(/#[^\s#,.]+/g, '').trim().split('\n')[0].slice(0, 30) || '일지'} sub={`${md(cur.j_date)} · ${stLabel(cfg, cur.status)}`} onClose={() => setSel(null)}>
      {cur.content && <div className="pre"><Body text={cur.content} /></div>}
      {detail(cur)}
    </SidePanel>}
    {form && <JournalForm j={form.j} preset={form.content} cfg={cfg} onClose={() => setForm(null)} onSaved={id => { if (!form.j) setQuick(''); setForm(null); setSel(id); refresh(qc); }} />}
    {fu && <FollowupForm issue={fu} name={A.get(fu.account_id ?? '')?.name ?? ''} onClose={() => setFu(null)} />}
  </div>;
}

function JDetail({ j, cfg, files, acc, onEdit, onDel, onPin, onStatus, onAcc, onUpload, onRmFile }: { j: J; cfg: IdeaCfg; files: JFile[]; acc?: string;
  onEdit: () => void; onDel: () => void; onPin: () => void; onStatus: (v: string) => void; onAcc: () => void; onUpload: (f: File[]) => Promise<unknown> | void; onRmFile: (f: JFile) => void }) {
  const [up, setUp] = useState(false);
  return <div className="stack-s">
    {files.length > 0 && <div className="jatt">{files.map(f => <a key={f.id} href={f.url ?? '#'} target="_blank" rel="noreferrer" className={f.thumb ? 'jimg' : 'jdoc'} title={f.name ?? ''}>
      {f.thumb ? <img src={f.thumb} alt="" /> : <>{fileIc(f)} <span className="clip">{f.name}</span></>}
      <button className="jx" aria-label="첨부 빼기" onClick={e => { e.preventDefault(); onRmFile(f); }}>×</button></a>)}</div>}
    <label className={'btn btn-ghost jup' + (up ? ' is-busy' : '')}>{up ? '올리는 중…' : '📎 사진·파일 첨부'}
      <input type="file" multiple hidden disabled={up} onChange={async e => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (!fs.length) return; setUp(true); await onUpload(fs); setUp(false); }} /></label>
    <dl className="kv"><dt>태그</dt><dd>{jTags(j).length ? jTags(j).map(t => <span key={t} className="itag">#{t}</span>) : '—'}</dd>
      <dt>품목군</dt><dd>{j.grp ?? '—'}</dd><dt>병원</dt><dd>{acc ? <button className="link" onClick={onAcc}>🏥 {acc}</button> : '—'}</dd></dl>
    <div className="cap">상태 바꾸기</div>
    <div className="chips">{cfg.statuses.map(([n]) => <button key={n} className={'chip' + (j.status === n ? ' is-on' : '')} disabled={j.status === n} onClick={() => onStatus(n)}>{stLabel(cfg, n)}</button>)}</div>
    <div className="row wrap"><Button kind="primary" onClick={onEdit}>수정</Button><Button onClick={onPin}>{j.pinned ? '📌 고정 풀기' : '📌 맨 위 고정'}</Button>
      <span className="grow" /><Button kind="ghost" onClick={onDel}>삭제</Button></div>
  </div>;
}

function JournalForm({ j, preset, cfg, onClose, onSaved }: { j?: J; preset?: string; cfg: IdeaCfg; onClose: () => void; onSaved: (id: string) => void }) {
  const accs = useAccounts();
  const [v, setV] = useState({ title: j?.title ?? '', content: j?.content ?? preset ?? '', tags: j?.tags ?? '', accountId: j?.account_id ?? '', group: j?.grp ?? '',
    status: j?.status ?? cfg.statuses[0][0], date: j?.j_date ?? today() });
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const sts = [...cfg.statuses.map(s => s[0]), ...(v.status && !cfg.statuses.some(s => s[0] === v.status) ? [v.status] : [])];
  const gs = [...cfg.groups, ...(v.group && !cfg.groups.includes(v.group) ? [v.group] : [])];
  const save = async () => { setBusy(true); setMsg('');
    try { onSaved(await saveJournal(v, cfg, j ?? null)); } catch (e) { setMsg('저장 못 했어요: ' + String((e as Error).message ?? e)); setBusy(false); } };
  return <div className="overlay" onClick={onClose}><div className="dialog" role="dialog" aria-label="일지" onClick={e => e.stopPropagation()}>
    <div className="row"><h2 className="grow">{j ? '일지 수정' : '새 일지'}</h2><Button kind="icon" icon="x" aria-label="닫기" onClick={onClose} /></div>
    <label className="field"><span>제목 (선택)</span><input className="input" value={v.title} onChange={set('title')} placeholder="예: 학회 부스에서 TEG 무료 데모 쿠폰" /></label>
    <label className="field"><span>내용</span><textarea className="input" rows={8} value={v.content} onChange={set('content')} placeholder="떠오른 생각을 그대로 적어요. #태그 를 붙이면 분류돼요"
      onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }} /></label>
    <div className="cap">상태</div>
    <div className="chips">{sts.map(n => <button key={n} className={'chip' + (v.status === n ? ' is-on' : '')} onClick={() => setV({ ...v, status: n })}>{stLabel(cfg, n)}</button>)}</div>
    <div className="grid2">
      <label className="field"><span>관련 품목군</span><select className="input" value={v.group} onChange={set('group')}><option value="">(전체·무관)</option>{gs.map(x => <option key={x}>{x}</option>)}</select></label>
      <label className="field"><span>날짜</span><input className="input" type="date" value={v.date} onChange={set('date')} /></label>
    </div>
    <label className="field"><span>관련 병원 (선택) <small className="faint">· 고르면 그 병원 활동에도 '일지'로 남아요</small></span>
      <select className="input" value={v.accountId} onChange={set('accountId')}><option value="">(없음)</option>
        {(accs.data ?? []).filter(a => a.kind !== '간납').slice().sort((x, y) => x.name.localeCompare(y.name, 'ko')).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label className="field"><span>태그 (쉼표로)</span><input className="input" value={v.tags} onChange={set('tags')} placeholder="예: 학회, 가격, 경쟁사" /></label>
    <p className="cap">📎 사진·파일은 저장한 뒤 일지를 펼쳐서 붙여요</p>
    {msg && <p className="danger">{msg}</p>}
    <div className="row end"><Button kind="ghost" onClick={onClose}>취소</Button><Button kind="primary" disabled={busy} onClick={save}>{busy ? '저장 중…' : '저장'}</Button></div>
  </div></div>;
}
