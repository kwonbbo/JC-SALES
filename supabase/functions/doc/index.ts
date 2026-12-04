// 📄 문서 4종 PDF (Apps Script makeDoc 대신). 로그인한 허용 사용자만. 인감은 여기(서버)에서만 찍음
// 로고·인감: doc_assets 표 (서버 전용, 지금 앱이 드라이브 이미지를 한 번 올려 둠) · 글꼴: 앱 주소의 /fonts/ (Noto Sans KR 일부)
// PDF는 구글 드라이브의 거래처 폴더(지금 앱과 같은 'JC 영업관리 파일/거래처명 (ID)')에 저장 → files 표에 드라이브 링크로 기록
// 드라이브 권한: 캘린더와 같은 구글 연결(google_tokens)의 갱신용 열쇠. 드라이브 권한이 없으면 code 'need_drive' → 화면에서 다시 연결
import { createClient } from 'npm:@supabase/supabase-js@2';
import { PDFDocument, rgb } from 'npm:pdf-lib@1.17.1';
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { DOC_KINDS, renderDoc, type DocKind, type DocModel } from './render.ts';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const COMPANY = { name: '주식회사 제이씨메디', ceo: '이 창 호', bizType: '도매업', bizItem: '의료기기', address: '경기도 안양시 동안구 부림로 121 304호', bizNo: '286-86-02872', tel: 'TEL. 070.4833.4260 FAX. 070.7543.4261' };
const REPS = [{ name: '유장욱', title: '차장', phone: '010-2995-6100' }, { name: '권호준', title: '과장', phone: '010-7568-2790' }];
const SITES = [Deno.env.get('APP_URL'), 'https://jc-sales.hjkwon201.workers.dev', 'https://react-web-jc-sales.hjkwon201.workers.dev'].filter(Boolean) as string[];
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const newId = (p: string) => p + crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();

let FONTS: { r: Uint8Array; b: Uint8Array } | null = null;
async function fonts() {
  if (FONTS) return FONTS;
  for (const s of SITES) { try {
    const [r, b] = await Promise.all(['Regular', 'Bold'].map(async w => { const x = await fetch(`${s}/fonts/JCKR2-${w}.ttf`); if (!x.ok) throw new Error(String(x.status));
      const u = new Uint8Array(await x.arrayBuffer()); if (u[0] !== 0 || u[1] !== 1 || u[2] !== 0 || u[3] !== 0) throw new Error('글꼴 아님');   // 없는 파일이면 앱 화면(HTML)이 200으로 와서 → TrueType 머리 확인
      return u; }));
    return (FONTS = { r, b }); } catch { /* 다음 주소 */ } }
  throw new Error('한글 글꼴을 못 받았어요 (앱 주소 /fonts/)');
}
async function accessToken(email: string) {
  const { data } = await admin.from('google_tokens').select('refresh_token').eq('email', email).maybeSingle();
  if (!data) throw Object.assign(new Error('구글 드라이브가 아직 연결되지 않았어요'), { code: 'need_drive' });
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: Deno.env.get('GOOGLE_CLIENT_ID') ?? '', client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '', refresh_token: data.refresh_token, grant_type: 'refresh_token' }) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error('구글 연결이 끊겼어요 — 다시 연결해 주세요 (' + (j.error ?? r.status) + ')'), { code: 'need_drive' });
  return j.access_token as string;
}
async function drive(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: 'Bearer ' + tok, ...(init.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const m = j.error?.message ?? 'Drive ' + r.status;
    throw Object.assign(new Error(r.status === 403 && /scope|permission/i.test(m) ? '구글 드라이브 권한이 아직 없어요 — 드라이브 연결을 한 번 눌러 주세요' : '구글 드라이브: ' + m), { code: r.status === 403 && /scope/i.test(m) ? 'need_drive' : 'drive' }); }
  return j;
}
const DQ = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
// 지금 앱 accountFolder_와 같은 자리: 설정 FILES_ROOT_ID 폴더 안 '거래처명 (ID)' — 없으면 만듦
async function accountFolder(tok: string, acct: { id: string; name: string }) {
  const { data: s } = await admin.from('settings').select('value').eq('key', 'FILES_ROOT_ID').maybeSingle();
  const root = typeof s?.value === 'string' ? s.value : ''; if (!root) throw new Error('드라이브 파일 폴더(FILES_ROOT_ID)를 못 찾았어요');
  const name = `${acct.name} (${acct.id})`, A = '&supportsAllDrives=true&includeItemsFromAllDrives=true';
  const q = `'${DQ(root)}' in parents and name = '${DQ(name)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const f = await drive(tok, 'https://www.googleapis.com/drive/v3/files?fields=files(id)&q=' + encodeURIComponent(q) + A);
  if (f.files?.length) return f.files[0].id as string;
  const c = await drive(tok, 'https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [root] }) });
  return c.id as string;
}
async function upload(tok: string, folder: string, name: string, bytes: Uint8Array) {
  const b = 'jc' + crypto.randomUUID().replace(/-/g, '');
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder], mimeType: 'application/pdf' })}\r\n--${b}\r\nContent-Type: application/pdf\r\n\r\n`, bytes, `\r\n--${b}--`]);
  return await drive(tok, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink,size', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
}
async function asset(name: string) {
  const { data } = await admin.from('doc_assets').select('mime,b64').eq('name', name).maybeSingle();
  if (!data) return null;
  return { type: data.mime, bytes: Uint8Array.from(atob(data.b64), c => c.charCodeAt(0)) };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(jwt);
    const email = u?.user?.email?.toLowerCase();
    if (!email) return json({ error: '로그인이 필요해요' }, 401);
    const { data: ok } = await admin.from('app_users').select('email').ilike('email', email).maybeSingle();
    if (!ok) return json({ error: '허용되지 않은 계정이에요' }, 403);
    const o = await req.json().catch(() => ({}));
    if (o.action === 'status') { const { data } = await admin.from('doc_assets').select('name,updated_at'); return json({ assets: data ?? [] }); }

    const kind = o.kind as DocKind, K = DOC_KINDS[kind]; if (!K) return json({ error: '문서 종류를 확인해주세요.' }, 400);
    const { data: acct } = await admin.from('accounts').select('id,name').eq('id', String(o.accountId ?? '')).maybeSingle();
    if (!acct) return json({ error: '거래처를 찾을 수 없어요.' }, 400);
    const want = (Array.isArray(o.lines) ? o.lines : []).filter((l: any) => l && l.productId && Number(l.qty) > 0).slice(0, 30);
    if (!want.length) return json({ error: '품목을 1개 이상 넣어주세요.' }, 400);
    const { data: prods } = await admin.from('products').select('id,name,doc_name,spec,unit').in('id', want.map((l: any) => String(l.productId)));
    const P = new Map((prods ?? []).map(p => [p.id, p]));
    const lines = want.map((l: any) => { const p = P.get(String(l.productId)) ?? {} as any;
      return { name: p.doc_name || p.name || '', spec: p.spec || '', unit: p.unit || '', qty: Number(l.qty) || 0, price: K.noPrice ? 0 : Number(l.price) || 0, lot: K.lot ? String(l.lot ?? '') : '', note: String(l.note ?? '') }; });
    const date = /^\d{4}-\d{2}-\d{2}$/.test(o.date ?? '') ? o.date : today(), pre = 'JC-' + date.replace(/-/g, '') + '-';
    const { count } = await admin.from('files').select('id', { count: 'exact', head: true }).eq('kind', kind).like('name', `%${pre}%`);
    const no = pre + String((count ?? 0) + 1).padStart(2, '0');
    const picked: string[] = Array.isArray(o.reps) ? o.reps.map(String) : [];
    const guide = REPS.filter(r => !picked.length || picked.includes(r.name)).map(r => `${r.name} ${r.title} ${r.phone}`).join(' / ');
    const model: DocModel = { kind, no, date, to: acct.name, lines, memo: String(o.memo ?? '').slice(0, 1000), guide, valid: String(o.valid ?? ''), C: COMPANY };
    const [f, logo, stamp] = await Promise.all([fonts(), asset('logo'), asset('stamp')]);
    const bytes = await renderDoc({ PDFDocument, rgb }, fontkit, f, model, { logo, stamp });

    const name = `${kind}_${no}_${acct.name}.pdf`;
    const tok = await accessToken(email), folder = await accountFolder(tok, acct), up = await upload(tok, folder, name, bytes);
    const id = newId('F'), now = new Date().toISOString();
    const ins = await admin.from('files').insert({ id, account_id: acct.id, name, url: up.webViewLink, drive_id: up.id, size: Number(up.size) || bytes.length, kind, mime: 'application/pdf', created_at: now, pos: Date.now(), extra: { by: email } });
    if (ins.error) throw ins.error;
    return json({ id, name, no, url: up.webViewLink, stamped: !!stamp, logo: !!logo });
  } catch (e) { return json({ error: String((e as Error)?.message ?? e), code: (e as { code?: string })?.code ?? '' }, 500); }
});
