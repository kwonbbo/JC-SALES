// 📅 구글 캘린더 중계 (Apps Script 대신). 로그인한 허용 사용자만.
// 비밀값: GOOGLE_CLIENT_ID · GOOGLE_CLIENT_SECRET (Supabase › Edge Functions › Secrets). 갱신용 열쇠는 google_tokens 표 (서버 전용)
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const G = 'https://www.googleapis.com/calendar/v3';
const TZ = 'Asia/Seoul';

async function accessToken(email: string) {
  const { data } = await admin.from('google_tokens').select('refresh_token').eq('email', email).maybeSingle();
  if (!data) throw Object.assign(new Error('구글 캘린더가 아직 연결되지 않았어요'), { code: 'not_connected' });
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: Deno.env.get('GOOGLE_CLIENT_ID') ?? '', client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '', refresh_token: data.refresh_token, grant_type: 'refresh_token' }) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error('구글 연결이 끊겼어요 — 다시 연결해 주세요 (' + (j.error ?? r.status) + ')'), { code: j.error === 'invalid_grant' ? 'not_connected' : 'google' });
  return j.access_token as string;
}
async function g(tok: string, path: string, init: RequestInit = {}) {
  const r = await fetch(G + path, { ...init, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || 'Google ' + r.status);
  return j;
}
const kst = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString();   // 한국 시각 문자열
const addDay = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
// 앱이 붙이는 숨은 표시(예전 Apps Script setTag와 호환: shared/private 둘 다 읽음, 설명란의 JC_… 줄도)
function meta(ev: any) {
  const p = { ...(ev.extendedProperties?.private ?? {}), ...(ev.extendedProperties?.shared ?? {}) }, d = String(ev.description ?? '');
  const a = d.match(/JC_ACCOUNT:(\w+)/), t = d.match(/JC_TAG:([^\n]+)/), o = d.match(/JC_ORDER:(\w+)/);
  return { acc: p.jcAcc || (a ? a[1] : ''), tag: p.jcTag || (t ? t[1].trim() : ''), order: p.jcOrder || (o ? o[1] : ''), prod: p.jcProd || '',
    memo: p.jcMemo != null ? p.jcMemo : d.replace(/\n?JC_(ACCOUNT|TAG|ORDER):[^\n]*/g, '').trim() };
}
function shape(ev: any, cal: { id: string; name: string; color: string; ro: boolean }) {
  const m = meta(ev), all = !!ev.start?.date;
  const sd = all ? ev.start.date : kst(ev.start.dateTime).slice(0, 10), ed = all ? addDay(ev.end.date, -1) : kst(ev.end.dateTime).slice(0, 10);
  const accs = String(m.acc || '').split(',').filter(Boolean);
  return { id: ev.id, calKey: cal.id, cal: cal.name, color: cal.color, ro: cal.ro, title: ev.summary ?? '(제목 없음)', allDay: all, date: sd, endDate: ed,
    time: all ? '' : kst(ev.start.dateTime).slice(11, 16), endTime: all ? '' : kst(ev.end.dateTime).slice(11, 16), location: ev.location ?? '',
    accountId: accs[0] ?? '', accountIds: accs, productIds: String(m.prod || '').split(',').filter(Boolean), memo: m.memo, tag: m.tag || (m.order ? '납품' : ''), orderId: m.order,
    recur: !!ev.recurringEventId, link: ev.htmlLink ?? '' };
}
// 앱 입력 → 구글 일정 몸체
function body(e: any) {
  const shared: Record<string, string> = {};
  [['jcAcc', (e.accountIds ?? []).join(',')], ['jcTag', e.tag], ['jcOrder', e.orderId], ['jcMemo', e.memo], ['jcProd', (e.productIds ?? []).join(',')]]
    .forEach(([k, v]) => { shared[k as string] = String(v ?? '').slice(0, 900); });
  const b: any = { summary: e.title, description: e.description ?? '', location: e.location ?? '', extendedProperties: { shared } };
  if (/^\d{2}:\d{2}$/.test(e.time ?? '')) {
    const st = `${e.date}T${e.time}:00+09:00`;
    let en = /^\d{2}:\d{2}$/.test(e.endTime ?? '') ? `${e.endDate || e.date}T${e.endTime}:00+09:00` : new Date(Date.parse(st) + (Number(e.minutes) || 60) * 60000).toISOString();
    if (Date.parse(en) <= Date.parse(st)) throw new Error('종료 시간이 시작 시간보다 늦어야 해요.');
    b.start = { dateTime: st, timeZone: TZ }; b.end = { dateTime: en, timeZone: TZ };
  } else { const end = e.endDate && e.endDate > e.date ? e.endDate : e.date; b.start = { date: e.date }; b.end = { date: addDay(end, 1) }; }
  return b;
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
    const a = await req.json().catch(() => ({}));

    if (a.action === 'connect') {   // 로그인 직후 화면이 받은 갱신용 열쇠를 보관
      if (!a.refresh_token) return json({ error: '갱신용 열쇠가 없어요 — 다시 연결해 주세요' }, 400);
      await admin.from('google_tokens').upsert({ email, refresh_token: a.refresh_token, scope: a.scope ?? null, updated_at: new Date().toISOString() });
      return json({ ok: true });
    }
    if (a.action === 'status') { const { data } = await admin.from('google_tokens').select('updated_at').eq('email', email).maybeSingle(); return json({ connected: !!data, at: data?.updated_at ?? null }); }

    const tok = await accessToken(email);
    if (a.action === 'calendars') {
      const r = await g(tok, '/users/me/calendarList?maxResults=250');
      return json({ items: (r.items ?? []).map((c: any) => ({ id: c.primary ? 'primary' : c.id, name: c.summaryOverride || c.summary, color: c.backgroundColor, ro: !['owner', 'writer'].includes(c.accessRole), primary: !!c.primary })) });
    }
    if (a.action === 'list') {   // {from, to, cals:[{id,name,color,ro}]}
      const tMin = `${a.from}T00:00:00+09:00`, tMax = `${addDay(a.to, 1)}T00:00:00+09:00`, items: any[] = [], errs: string[] = [];
      await Promise.all((a.cals ?? []).map(async (c: any) => {
        try { let page = ''; do {
          const r = await g(tok, `/calendars/${encodeURIComponent(c.id)}/events?singleEvents=true&orderBy=startTime&maxResults=2500&timeMin=${encodeURIComponent(tMin)}&timeMax=${encodeURIComponent(tMax)}${page ? '&pageToken=' + page : ''}`);
          (r.items ?? []).filter((ev: any) => ev.status !== 'cancelled').forEach((ev: any) => items.push(shape(ev, c))); page = r.nextPageToken ?? ''; } while (page);
        } catch (e) { errs.push(`${c.name}: ${(e as Error).message}`); }
      }));
      return json({ items, errs });
    }
    if (a.action === 'create') { const r = await g(tok, `/calendars/${encodeURIComponent(a.calId || 'primary')}/events`, { method: 'POST', body: JSON.stringify(body(a.event)) }); return json({ id: r.id }); }
    if (a.action === 'update') {
      if (a.calId && a.fromCal && a.calId !== a.fromCal) {   // 캘린더를 바꾸면 새 캘린더에 만들고 원래 것은 지움 (예전 앱과 같음)
        const r = await g(tok, `/calendars/${encodeURIComponent(a.calId)}/events`, { method: 'POST', body: JSON.stringify(body(a.event)) });
        await g(tok, `/calendars/${encodeURIComponent(a.fromCal)}/events/${encodeURIComponent(a.id)}`, { method: 'DELETE' });
        return json({ id: r.id });
      }
      const r = await g(tok, `/calendars/${encodeURIComponent(a.calId || 'primary')}/events/${encodeURIComponent(a.id)}`, { method: 'PATCH', body: JSON.stringify(body(a.event)) });
      return json({ id: r.id });
    }
    if (a.action === 'delete') { await g(tok, `/calendars/${encodeURIComponent(a.calId || 'primary')}/events/${encodeURIComponent(a.id)}`, { method: 'DELETE' }); return json({ ok: true }); }
    return json({ error: '모르는 요청이에요' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message, code: (e as any).code ?? 'error' }, (e as any).code === 'not_connected' ? 409 : 500);
  }
});
