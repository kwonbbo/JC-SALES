import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { newId, useProducts } from './data';
import { today } from './format';
import type { BadgeTone } from './stages';

// 📓 일지: 지금 앱(Apps Script)의 saveIdea · patchIdea · deleteIdea 규칙을 그대로 옮김
export type Journal = { id: string; j_date: string | null; title: string | null; content: string | null; tags: string | null; account_id: string | null; grp: string | null;
  status: string | null; pinned: boolean | null; act_id: string | null; created_at: string; updated_at: string | null };
export type JFile = { id: string; name: string | null; url: string | null; thumb: string | null; mime: string | null; journal_id: string };
export type IdeaCfg = { statuses: [string, string][]; groups: string[] };

const ok = <T extends { error: unknown }>(r: T) => { if (r.error) throw r.error; return r; };
const COLS = 'id,j_date,title,content,tags,account_id,grp,status,pinned,act_id,created_at,updated_at';
const ST_DEF: [string, string][] = [['아이디어', '💡'], ['해볼 것', '🚀'], ['해봄', '✅'], ['보류', '💤']];

export const useJournal = () => useQuery({ queryKey: ['journal'], queryFn: async () => (ok(await supabase.from('journal').select(COLS).order('j_date', { ascending: false })).data ?? []) as Journal[] });
export const useJournalFiles = () => useQuery({ queryKey: ['journal-files'], queryFn: async () =>
  (ok(await supabase.from('files').select('id,name,url,thumb,mime,journal_id').not('journal_id', 'is', null)).data ?? []) as JFile[] });

// 상태·품목군 목록 (설정 IDEA_CFG). 품목군이 비어 있으면 품목의 대분류 이름을 그대로 씀
export function useIdeaCfg() {
  const prods = useProducts();
  const q = useQuery({ queryKey: ['settings', 'IDEA_CFG'], queryFn: async () => {
    const { data } = await supabase.from('settings').select('value').eq('key', 'IDEA_CFG').maybeSingle();
    return (data?.value ?? {}) as { statuses?: [string, string][]; groups?: string[] | null }; } });
  const v = q.data ?? {};
  const groups = Array.isArray(v.groups) ? v.groups : (prods.data ?? []).filter(p => p.type === '대분류').map(p => p.name);
  return { isLoading: q.isLoading || prods.isLoading, cfg: { statuses: v.statuses?.length ? v.statuses : ST_DEF, groups } as IdeaCfg };
}
// 상태 이름에 이모지가 들어 있으면(예: 💡아이디어) 아이콘 칸(•)은 안 붙임
export const stLabel = (cfg: IdeaCfg, st: string | null) => { const ic = cfg.statuses.find(x => x[0] === st)?.[1]; return (ic && ic !== '•' ? ic + ' ' : '') + (st || cfg.statuses[0][0]).replace(/^(\p{Extended_Pictographic}\uFE0F?)(?=\S)/u, '$1 '); };
export const stTone = (st: string | null): BadgeTone => { const s = st ?? '';
  return /이슈/.test(s) ? 'red' : /해볼/.test(s) ? 'blue' : /해봄|완료/.test(s) ? 'green' : /미팅/.test(s) ? 'purple' : /아이디어/.test(s) ? 'yellow' : 'gray'; };
export const jTags = (j: Journal) => (j.tags ?? '').split(',').filter(Boolean);

export type JInput = { title: string; content: string; tags: string; accountId: string; group: string; status: string; date: string };
export async function saveJournal(x: JInput, cfg: IdeaCfg, prev?: Journal | null, hasAtt = false) {
  const content = x.content.trim(), title = x.title.trim().slice(0, 80);
  if (!content && !title && !hasAtt) throw new Error('내용을 적어 주세요.');
  const tags = [...x.tags.split(/[,\s#]+/), ...(content.match(/#[^\s#,.]+/g) ?? []).map(t => t.slice(1))]   // 태그 칸 + 본문의 #태그
    .map(t => t.trim()).filter(Boolean).filter((t, i, a) => a.indexOf(t) === i).slice(0, 10).join(',');
  const names = cfg.statuses.map(s => s[0]), now = new Date().toISOString();
  const row = { title: title || null, content: content.slice(0, 2000) || null, tags: tags || null, account_id: x.accountId || null, grp: x.group || null,
    status: names.includes(x.status) ? x.status : names[0], j_date: x.date || today(), updated_at: now };
  let it: Journal;
  if (prev) { ok(await supabase.from('journal').update(row).eq('id', prev.id)); it = { ...prev, ...row }; }
  else { it = { ...row, id: newId('ID'), pinned: false, act_id: null, created_at: now };
    ok(await supabase.from('journal').insert({ ...it, pos: Date.now() })); }
  await syncActivity(it, prev ?? null);
  return it.id;
}
export async function patchJournal(j: Journal, patch: { status?: string; pinned?: boolean }) {
  const o: Partial<Journal> = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) o.status = patch.status;
  if (patch.pinned !== undefined) o.pinned = patch.pinned;
  ok(await supabase.from('journal').update(o).eq('id', j.id));
  if (o.status && j.account_id) await syncActivity({ ...j, ...o }, j);
}
export async function deleteJournal(j: Journal) {
  if (j.act_id) ok(await supabase.from('activities').delete().eq('id', j.act_id));   // 병원 활동에 남긴 일지 기록도 같이
  ok(await supabase.from('files').delete().eq('journal_id', j.id));                  // 첨부 기록 (드라이브 파일은 남음)
  ok(await supabase.from('journal').delete().eq('id', j.id));
}
// 일지에 병원을 고르면 그 병원 활동에도 '일지' 기록으로 남김 (고치면 같이 고치고, 병원을 바꾸거나 빼면 옮기거나 지움)
async function syncActivity(it: Journal, prev: Journal | null) {
  let actId = prev?.act_id ?? it.act_id;
  if (prev?.act_id && (!it.account_id || (prev.account_id && prev.account_id !== it.account_id))) {
    ok(await supabase.from('activities').delete().eq('id', prev.act_id)); actId = null;
    ok(await supabase.from('journal').update({ act_id: null }).eq('id', it.id));
  }
  if (!it.account_id) return;
  const content = ('[일지] ' + (it.title ? it.title + (it.content ? ' — ' : '') : '') + (it.content ?? '') + (it.status && it.status !== '아이디어' ? ` (${it.status})` : '')).slice(0, 2000);
  const act = { act_date: it.j_date || today(), account_id: it.account_id, product_id: null, type: '일지', content, next_date: null, next_todo: null };
  const cur = actId ? ok(await supabase.from('activities').select('id').eq('id', actId).maybeSingle()).data : null;
  if (cur) ok(await supabase.from('activities').update(act).eq('id', actId!));
  else { const id = newId('T');
    ok(await supabase.from('activities').insert({ ...act, id, created_at: new Date().toISOString(), pos: Date.now() }));
    ok(await supabase.from('journal').update({ act_id: id }).eq('id', it.id)); }
}
