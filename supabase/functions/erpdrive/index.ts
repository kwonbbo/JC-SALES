// 📂 ERP 업로드 폴더 (구글 드라이브 'JC 영업관리/ERP 업로드') — 목록 · 파일 받기 · '완료'로 옮기기 (지금 앱 erpFiles · erpFile · erpDone_와 같은 자리)
// 하위 폴더: 판매 · 구매 · 재고(+ 재고/요약형 = 기초 재고), 각 폴더 안 '완료'. 'ERP 업로드'에 바로 넣은 파일은 이름을 보고 알맞은 폴더로 옮김
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const APP_FOLDER = '1Ff1yqH0WKP6YRlwDSGkn55_2DLrzWtqF', ERP = 'ERP 업로드', FOLDER = 'application/vnd.google-apps.folder';
const SUBS: [string, RegExp][] = [['기초', /요약형/], ['재고', /재고|로트|수불/], ['구매', /구매|매입/], ['판매', /판매|매출/]];
const keyOf = (name: string) => SUBS.find(([, re]) => re.test(name))?.[0] ?? '';
const DQ = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const isX = (f: { name: string; mimeType: string }) => /\.xlsx$/i.test(f.name) || f.mimeType.includes('spreadsheetml');

async function token(email: string) {
  const { data } = await admin.from('google_tokens').select('refresh_token').eq('email', email).maybeSingle();
  if (!data) throw Object.assign(new Error('구글 드라이브가 아직 연결되지 않았어요'), { code: 'need_drive' });
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: Deno.env.get('GOOGLE_CLIENT_ID') ?? '', client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '', refresh_token: data.refresh_token, grant_type: 'refresh_token' }) });
  const j = await r.json(); if (!r.ok) throw Object.assign(new Error('구글 연결이 끊겼어요 — 다시 연결해 주세요'), { code: 'need_drive' });
  return j.access_token as string;
}
function api(tok: string) {
  const call = async (path: string, init: RequestInit = {}) => {
    const r = await fetch('https://www.googleapis.com/drive/v3/' + path, { ...init, headers: { Authorization: 'Bearer ' + tok, ...(init.headers ?? {}) } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); const m = j.error?.message ?? 'Drive ' + r.status;
      throw Object.assign(new Error('구글 드라이브: ' + m), { code: r.status === 403 && /scope/i.test(m) ? 'need_drive' : 'drive' }); }
    return r; };
  const list = async (q: string) => { const out: any[] = []; let pt = '';
    do { const j = await (await call('files?pageSize=200&fields=nextPageToken,files(id,name,mimeType,modifiedTime,size,parents)&supportsAllDrives=true&includeItemsFromAllDrives=true&q=' + encodeURIComponent(q) + (pt ? '&pageToken=' + pt : ''))).json(); out.push(...j.files); pt = j.nextPageToken ?? ''; } while (pt);
    return out; };
  // 이름으로 하위 폴더 찾기 (없으면 만듦 · 같은 이름이 여럿이면 가장 오래된 것)
  const kid = async (parent: string, name: string) => {
    const fs = await list(`'${parent}' in parents and name = '${DQ(name)}' and mimeType = '${FOLDER}' and trashed = false`);
    if (fs.length) return fs.sort((a, b) => a.modifiedTime.localeCompare(b.modifiedTime))[0].id as string;
    const j = await (await call('files?fields=id&supportsAllDrives=true', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }) })).json();
    return j.id as string; };
  const move = (id: string, to: string, from: string) => call(`files/${id}?addParents=${to}&removeParents=${from}&supportsAllDrives=true&fields=id`, { method: 'PATCH' });
  return { call, list, kid, move };
}
async function folders(d: ReturnType<typeof api>) {
  const root = await d.kid(APP_FOLDER, ERP), o: Record<string, string> = {}, done: Record<string, string> = {};
  for (const n of ['판매', '구매', '재고']) o[n] = await d.kid(root, n);
  o['기초'] = await d.kid(o['재고'], '요약형');
  for (const k of Object.keys(o)) done[k] = await d.kid(o[k], '완료');
  return { root, o, done };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(jwt); const email = u?.user?.email?.toLowerCase();
    if (!email) return json({ error: '로그인이 필요해요' }, 401);
    const { data: allowed } = await admin.from('app_users').select('email').ilike('email', email).maybeSingle();
    if (!allowed) return json({ error: '허용되지 않은 계정이에요' }, 403);
    const o = await req.json().catch(() => ({})), d = api(await token(email));

    if (o.action === 'list') {   // 엑셀 목록 (안 가져온 것 먼저, 최근 순) — done: true면 '완료'도
      const F = await folders(d), doneIds = new Set<string>((o.doneIds ?? []).map(String)), out: any[] = [];
      const rec = (f: any, sub: string, done = false) => ({ id: f.id, name: f.name, updated: Date.parse(f.modifiedTime), size: Number(f.size) || 0, sub, done });
      const sortIn = async (parent: string, here: string) => {
        for (const f of await d.list(`'${parent}' in parents and trashed = false and mimeType != '${FOLDER}'`)) { if (!isX(f)) continue; const k = keyOf(f.name);
          if (k && doneIds.has(f.id)) { await d.move(f.id, F.done[k], parent); continue; }   // 이미 가져온 파일 → 완료
          if (k && k !== here) { await d.move(f.id, F.o[k], parent); out.push(rec(f, k)); continue; }
          out.push(rec(f, here)); } };
      await sortIn(F.root, ''); await sortIn(F.o['재고'], '재고');
      for (const k of ['판매', '구매', '기초']) await sortIn(F.o[k], k);
      if (o.done) for (const k of Object.keys(F.done)) for (const f of await d.list(`'${F.done[k]}' in parents and trashed = false`)) if (isX(f)) out.push(rec(f, k, true));
      out.sort((a, b) => (Number(a.done) - Number(b.done)) || b.updated - a.updated);
      return json({ files: out.slice(0, 500) });
    }
    if (o.action === 'get') {   // 파일 받기 (base64)
      const id = String(o.id ?? ''); if (!id) return json({ error: '파일을 골라주세요' }, 400);
      const meta = await (await d.call(`files/${id}?fields=name,size&supportsAllDrives=true`)).json();
      if (Number(meta.size) > 15e6) return json({ error: '15MB가 넘는 파일은 못 읽어요' }, 400);
      const buf = new Uint8Array(await (await d.call(`files/${id}?alt=media&supportsAllDrives=true`)).arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return json({ name: meta.name, b64: btoa(bin) });
    }
    if (o.action === 'done' || o.action === 'back') {   // 가져온 파일 → 그 폴더의 '완료' (back: 되돌리기 때 원래 폴더로)
      const F = await folders(d), ours = new Set([F.root, ...Object.values(F.o), ...Object.values(F.done)]), moved: string[] = [];
      for (const id of (o.ids ?? []).map(String)) { try {
        const f = await (await d.call(`files/${id}?fields=id,name,parents&supportsAllDrives=true`)).json(), k = keyOf(f.name), from = (f.parents ?? []).find((p: string) => ours.has(p));
        if (!k || !from) continue; const to = o.action === 'back' ? F.o[k] : F.done[k]; if (to !== from) { await d.move(id, to, from); moved.push(id); } } catch { /* 다음 파일 */ } }
      return json({ moved });
    }
    if (o.action === 'trash') {   // ERP 폴더 안 파일만 휴지통으로 (가져온 데이터는 그대로)
      const F = await folders(d), ours = new Set([F.root, ...Object.values(F.o), ...Object.values(F.done)]), n: string[] = [];
      for (const id of (o.ids ?? []).map(String)) { try { const f = await (await d.call(`files/${id}?fields=parents&supportsAllDrives=true`)).json();
        if (!(f.parents ?? []).some((p: string) => ours.has(p))) continue; await d.call(`files/${id}?supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); n.push(id); } catch { /* */ } }
      return json({ trashed: n });
    }
    return json({ error: '모르는 요청이에요' }, 400);
  } catch (e) { return json({ error: String((e as Error)?.message ?? e), code: (e as { code?: string })?.code ?? '' }, 500); }
});
