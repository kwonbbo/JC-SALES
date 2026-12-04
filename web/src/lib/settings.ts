import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { Stage } from './stages';
// ⚙️ 설정 저장: settings 표에 쓰고 updated_at을 찍음 → 지금 앱(Apps Script)이 2분 안에 가져가서 두 앱이 같은 설정을 봄
const ok = <T extends { error: unknown }>(r: T) => { if (r.error) throw r.error; return r; };
export async function putSetting(key: string, value: unknown) {
  ok(await supabase.from('settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' }));
}
export type Situ = { ic: string; name: string; stage: string; todo?: string; days?: number };
export const useSitu = () => useQuery({ queryKey: ['settings', 'SITU_CFG'], staleTime: 5 * 60_000, queryFn: async () => {
  const { data } = await supabase.from('settings').select('value').eq('key', 'SITU_CFG').maybeSingle(); return (Array.isArray(data?.value) ? data!.value : []) as Situ[]; } });

// 영업 단계 저장 — 지금 앱 saveStages와 같은 규칙: 이름을 바꾸면 거래처 품목의 단계도 새 이름으로, 지운 단계는 첫 '진행 중' 단계로
export type StageEdit = Stage & { orig: string };
export async function saveStages(list: StageEdit[], old: Stage[]) {
  const clean = list.map(x => ({ ...x, name: x.name.trim(), short: (x.short ?? '').trim().slice(0, 6) }));
  if (!clean.length) throw new Error('단계가 비어 있어요.');
  if (clean.some(x => !x.name)) throw new Error('이름이 빈 단계가 있어요.');
  const names = clean.map(x => x.name); if (new Set(names).size !== names.length) throw new Error('같은 이름의 단계가 있어요.');
  if (!clean.some(x => x.kind === 'won')) throw new Error("'계약 성공' 단계가 1개 이상 있어야 해요.");
  if (!clean.some(x => x.kind === 'open')) throw new Error("'진행 중' 단계가 1개 이상 있어야 해요.");
  if (clean.filter(x => x.kind === 'hold').length > 1 || clean.filter(x => x.kind === 'lost').length > 1) throw new Error("'보류'·'실패' 단계는 각각 1개까지만 돼요.");
  const oldNames = old.map(s => s.name), firstOpen = clean.find(x => x.kind === 'open')!.name;
  const moves: [string, string][] = [];
  clean.forEach(x => { if (x.orig && oldNames.includes(x.orig) && x.orig !== x.name) moves.push([x.orig, x.name]); });
  const kept = new Set(clean.map(x => x.orig).filter(Boolean));
  oldNames.filter(n => !kept.has(n) && !names.includes(n)).forEach(n => moves.push([n, firstOpen]));
  // 이름 맞바꾸기(A↔B)도 안전하게: 임시 이름을 거쳐서
  const tmp = moves.map(([a], i) => [a, `__tmp${i}_${Date.now()}`] as [string, string]);
  for (const [a, t] of tmp) ok(await supabase.from('account_products').update({ stage: t }).eq('stage', a));
  for (let i = 0; i < moves.length; i++) ok(await supabase.from('account_products').update({ stage: moves[i][1] }).eq('stage', tmp[i][1]));
  await putSetting('STAGE_CFG', clean.map(x => { const o: Stage = { name: x.name, kind: x.kind }; if (x.short) o.short = x.short; return o; }));
  return moves.length;
}
// 일지 상태·품목군 저장 — 지금 앱 saveIdeaCfg와 같은 규칙 (이름을 바꾸면 일지의 상태·품목군도 같이)
export async function saveIdeaCfg(cfg: { statuses: [string, string][]; groups: string[] | null }, renames: { status: Record<string, string>; group: Record<string, string> }) {
  const seen = new Set<string>(), st = cfg.statuses.map(x => [x[0].trim().slice(0, 20), (x[1] || '').trim().slice(0, 4) || '•'] as [string, string]).filter(x => x[0] && !seen.has(x[0]) && seen.add(x[0]));
  if (!st.length) throw new Error('상태가 하나는 있어야 해요.');
  const sg = new Set<string>(), gs = cfg.groups === null ? null : cfg.groups.map(g => g.trim().slice(0, 30)).filter(g => g && !sg.has(g) && sg.add(g));
  for (const [a, b] of Object.entries(renames.status)) if (a !== b) ok(await supabase.from('journal').update({ status: b }).eq('status', a));
  for (const [a, b] of Object.entries(renames.group)) if (a !== b) ok(await supabase.from('journal').update({ grp: b }).eq('grp', a));
  await putSetting('IDEA_CFG', { statuses: st, groups: gs });
}
export async function saveSitu(list: Situ[], stages: string[]) {
  const seen = new Set<string>();
  const c = list.map(x => ({ ic: x.ic.trim().slice(0, 4), name: x.name.trim().slice(0, 30), stage: x.stage, todo: (x.todo ?? '').trim().slice(0, 60), days: Math.max(0, Math.min(365, Math.round(Number(x.days) || 0))) }))
    .filter(x => x.name && stages.includes(x.stage) && !seen.has(x.name) && seen.add(x.name));
  if (!c.length) throw new Error('상황이 하나는 있어야 해요.');
  await putSetting('SITU_CFG', c);
}
