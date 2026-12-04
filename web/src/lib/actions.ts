import { supabase } from './supabase';
import { newId } from './data';
import { today } from './format';

// 지금 앱(Apps Script)의 저장 규칙을 그대로 옮김: addActivity · addIssue · addFollowup
const ok = <T extends { error: unknown }>(r: T) => { if (r.error) throw r.error; return r; };
const nowIso = () => new Date().toISOString();

async function account(id: string) {
  const r = ok(await supabase.from('accounts').select('id,next_date,next_todo').eq('id', id).maybeSingle());
  if (!r.data) throw new Error('거래처를 찾을 수 없어요.');
  return r.data as { id: string; next_date: string | null; next_todo: string | null };
}

export async function addActivity(t: { accountId: string; productId?: string; type: string; content: string; date: string; stage?: string; nextDate?: string; nextTodo?: string; setNext?: boolean }) {
  if (!t.content.trim()) throw new Error('내용을 적어주세요.');
  if (t.stage && !t.productId) throw new Error('단계를 바꾸려면 관련 품목을 골라주세요.');
  await account(t.accountId);
  const now = nowIso();
  if (t.stage) {   // 단계 바꾸면 거래처품목도 바꾸고, 내용 앞에 [단계→…]
    const ex = ok(await supabase.from('account_products').select('id').eq('account_id', t.accountId).eq('product_id', t.productId!).limit(1));
    if (ex.data?.length) ok(await supabase.from('account_products').update({ stage: t.stage, updated_at: now }).eq('id', ex.data[0].id));
    else ok(await supabase.from('account_products').insert({ id: newId('L'), account_id: t.accountId, product_id: t.productId, stage: t.stage, updated_at: now, pos: Date.now() }));
  }
  const next = t.nextDate || null;
  ok(await supabase.from('activities').insert({ id: newId('T'), act_date: t.date || today(), account_id: t.accountId, product_id: t.productId || null, type: t.type,
    content: (t.stage ? `[단계→${t.stage}] ` : '') + t.content.trim(), next_date: next, next_todo: next ? t.nextTodo || null : null, created_at: now, pos: Date.now() }));
  if (t.setNext !== false && next) ok(await supabase.from('accounts').update({ next_date: next, next_todo: t.nextTodo || null }).eq('id', t.accountId));
}

export async function addIssue(t: { accountId: string; productId?: string; content: string; date: string; nextDate?: string; nextTodo?: string }) {
  if (!t.content.trim()) throw new Error('이슈 내용을 적어주세요.');
  const a = await account(t.accountId), next = t.nextDate || null, todo = t.nextTodo || '이슈 팔로업';
  ok(await supabase.from('activities').insert({ id: newId('T'), act_date: t.date || today(), account_id: a.id, product_id: t.productId || null, type: '이슈',
    content: t.content.trim(), next_date: next, next_todo: next ? todo : null, created_at: nowIso(), pos: Date.now() }));
  if (next && (!a.next_date || next < a.next_date)) ok(await supabase.from('accounts').update({ next_date: next, next_todo: todo }).eq('id', a.id));
}

export async function addFollowup(t: { issueId: string; content: string; date: string; resolve: boolean; nextDate?: string; nextTodo?: string }) {
  if (!t.content.trim()) throw new Error('팔로업 내용을 적어주세요.');
  const r = ok(await supabase.from('activities').select('id,account_id,product_id,type').eq('id', t.issueId).maybeSingle());
  const iss = r.data as { id: string; account_id: string; product_id: string | null; type: string } | null;
  if (!iss || iss.type !== '이슈') throw new Error('이슈를 찾을 수 없어요.');
  const next = t.resolve ? null : t.nextDate || null, todo = t.nextTodo || '이슈 팔로업';
  ok(await supabase.from('activities').insert({ id: newId('T'), act_date: t.date || today(), account_id: iss.account_id, product_id: iss.product_id, type: '팔로업',
    content: (t.resolve ? '[해결] ' : '') + t.content.trim(), issue_id: iss.id, created_at: nowIso(), pos: Date.now() }));
  ok(await supabase.from('activities').update({ next_date: next, next_todo: next ? todo : null, resolved_at: t.resolve ? today() : null }).eq('id', iss.id));
  if (!t.resolve && next) { const a = await account(iss.account_id);
    if (!a.next_date || next < a.next_date || a.next_date < today()) ok(await supabase.from('accounts').update({ next_date: next, next_todo: todo }).eq('id', a.id)); }
}
