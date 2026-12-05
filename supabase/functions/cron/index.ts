// ⏰ 정해진 시간 일 (Apps Script 트리거 대신) — Supabase pg_cron이 부름
//   briefing : 평일 아침 8시 브리핑 메일 (+ 매월 1일 ERP 업로드 알림 · 주말이어도)
//   backup   : 매주 금요일 오후 6시 — 모든 표를 드라이브 '백업' 폴더에 JSON(gzip)으로
//   stock    : 재고가 안전 수량 밑으로 떨어지면 알림 메일 (품목마다 하루 한 번) — 새 앱이 출고·입고 뒤에 부름
// 부르는 쪽: ① pg_cron (헤더 x-cron-key = private.cron_key) ② 로그인한 허용 사용자 (지금 보내기 · 시험)
// 메일은 연결된 구글 계정(gmail.send)으로 보냄. 받는 사람 = settings BRIEF_TO (없으면 보내는 계정)
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-key', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const TITLE = 'JC 영업관리', APP_URL = Deno.env.get('APP_URL') || 'https://jc-sales.hjkwon201.workers.dev', BACKUP_FOLDER = '1XkD3Vgr-8_PO3XFUIIXUyzaK5HE-OMZ0', EXPIRY_DAYS = 60;
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dow = (d: string) => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return w === 0 ? 7 : w; };
const h = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const md = (d: string) => String(d).slice(5).replace('-', '/');
const nowKr = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');

async function all(table: string, cols = '*') { const out: any[] = []; for (let i = 0; ; i += 1000) { const { data, error } = await admin.from(table).select(cols).range(i, i + 999); if (error) throw new Error(table + ': ' + error.message); out.push(...(data ?? [])); if (!data || data.length < 1000) return out; } }
async function getSet(key: string) { const { data } = await admin.from('settings').select('value').eq('key', key).maybeSingle(); return data?.value; }
async function putSet(key: string, value: unknown) { await admin.from('settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' }); }
async function logRun(job: string, r: Record<string, unknown>) { const cur = (await getSet('CRON_LAST')) ?? {}; await putSet('CRON_LAST', { ...cur, [job]: { at: nowKr(), ...r } }); }

// ---- 구글 (메일 · 드라이브 · 캘린더) — 보낸이 = 연결된 계정 중 gmail.send 권한이 있는 것 ----
async function google(need: 'gmail' | 'drive' | 'calendar') {
  const { data } = await admin.from('google_tokens').select('email,refresh_token,scope').order('updated_at', { ascending: false });
  const t = (data ?? []).find(x => String(x.scope ?? '').includes(need === 'gmail' ? 'gmail.send' : need === 'drive' ? 'auth/drive' : 'auth/calendar')) ?? (need === 'gmail' ? null : data?.[0]);
  if (!t) throw Object.assign(new Error(need === 'gmail' ? '메일 보내기 권한이 없어요 — 설정 › 연결에서 구글을 다시 연결해 주세요' : '구글이 연결되지 않았어요'), { code: 'need_google' });
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: Deno.env.get('GOOGLE_CLIENT_ID') ?? '', client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '', refresh_token: t.refresh_token, grant_type: 'refresh_token' }) });
  const j = await r.json(); if (!r.ok) throw Object.assign(new Error('구글 연결이 끊겼어요 — 다시 연결해 주세요 (' + (j.error ?? r.status) + ')'), { code: 'need_google' });
  return { tok: j.access_token as string, email: t.email as string };
}
const b64 = (s: string) => { const u = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(bin); };
async function sendMail(subject: string, html: string) {
  const g = await google('gmail'), to = String((await getSet('BRIEF_TO')) || g.email);
  const mime = [`To: ${to}`, `Subject: =?UTF-8?B?${b64(subject)}?=`, 'MIME-Version: 1.0', 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(html).replace(/.{76}/g, '$&\r\n')].join('\r\n');
  const raw = b64(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { Authorization: 'Bearer ' + g.tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error('메일 보내기 실패: ' + (j.error?.message ?? r.status)); }
  return to;
}

// ---- 📥 매월 1일: 지난달 ERP 업로드 알림 (erpMonthEndReminder_) ----
async function erpReminder(force: boolean) {
  const t = today(); if (!force && t.slice(8) !== '01') return false;
  if (!force && (await getSet('ERP_REMIND_DAY')) === t) return false;
  const pEnd = addDays(t.slice(0, 8) + '01', -1), ym = pEnd.slice(0, 7), m = Number(pEnd.slice(5, 7)), log: any[] = (await getSet('ERP_LOG')) ?? [];
  const last = (k: string) => log.filter(b => b.kind === k).sort((x, z) => String(z.to || '').localeCompare(String(x.to || '')))[0];
  const row = (label: string, b: any) => `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee">${label}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${b ? md(b.to) + '까지 반영' + (String(b.to || '') >= pEnd ? ' ✅' : String(b.to || '').slice(0, 7) === ym ? ' · 말일까지 아직 ⚠️' : ` ⚠️ ${m}월 자료 없음`) : '아직 없음 ⚠️'}</td></tr>`;
  const html = `<div style="font-family:sans-serif;max-width:560px"><h2 style="margin:0 0 8px">📥 ${m}월 마감 · ERP 업로드할 날이에요</h2>
    <p style="margin:0 0 12px">이카운트 ERP에서 <b>${m}월 매입·매출·재고수불부</b> 엑셀을 내려받아 앱에 가져와 주세요.</p>
    <table style="border-collapse:collapse;font-size:14px;margin-bottom:12px">${row('💰 매출', last('sales'))}${row('🧾 매입', last('buy'))}${row('🏷️ 재고(Lot)', last('stock'))}</table>
    <ol style="padding-left:18px;margin:0 0 12px;line-height:1.7"><li>ERP → 판매/구매 현황 엑셀 (${m}/1 ~ ${m}/${Number(pEnd.slice(8))})</li><li>ERP → 시리얼/로트No. 재고수불부 엑셀 (같은 기간)</li><li>드라이브 'JC 영업관리/ERP 업로드' 폴더에 넣기</li><li>앱 › ERP 가져오기에서 판매·구매·재고 각각 가져오기</li></ol>
    <a href="${APP_URL}/erp" style="background:#1a56db;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">ERP 가져오기 열기</a></div>`;
  await sendMail(`[${TITLE}] 📥 ${m}월 ERP 매입·매출·재고 업로드할 날이에요`, html);
  if (!force) await putSet('ERP_REMIND_DAY', t);
  return true;
}

// ---- 🗓️ 오늘 일정 (캘린더를 못 읽어도 브리핑은 그대로) ----
async function todayEvents(t: string) {
  try {
    const g = await google('calendar'), show: string[] = (await getSet('CAL_SHOW')) ?? ['primary'], out: any[] = [];
    for (const cal of (Array.isArray(show) && show.length ? show : ['primary'])) {
      const q = new URLSearchParams({ timeMin: t + 'T00:00:00+09:00', timeMax: addDays(t, 1) + 'T00:00:00+09:00', singleEvents: 'true', orderBy: 'startTime', maxResults: '50' });
      const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events?` + q, { headers: { Authorization: 'Bearer ' + g.tok } }); if (!r.ok) continue;
      ((await r.json()).items ?? []).forEach((e: any) => { const p = { ...(e.extendedProperties?.private ?? {}), ...(e.extendedProperties?.shared ?? {}) }, d = String(e.description ?? '');
        const tg = p.jcTag || (d.match(/JC_TAG:([^\n]+)/)?.[1] ?? '').trim(), acc = p.jcAcc || d.match(/JC_ACCOUNT:(\w+)/)?.[1] || '';
        out.push({ title: e.summary ?? '(제목 없음)', allDay: !!e.start?.date, time: e.start?.dateTime ? new Date(Date.parse(e.start.dateTime) + 9 * 3600e3).toISOString().slice(11, 16) : '', tag: tg || (acc ? '컨택' : '기타') }); });
    }
    return out.sort((x, z) => x.allDay === z.allDay ? x.time.localeCompare(z.time) : x.allDay ? -1 : 1);
  } catch { return []; }
}

// ---- ☀️ 아침 브리핑 (briefing_) ----
async function briefing(force: boolean) {
  const t = today(), d = dow(t);
  if (!force && d >= 6) return { sent: false, why: '주말' };
  const [accs, prods, links, acts, orders, inbounds, sales, confs, guests, stages, log, tags] = await Promise.all([
    all('accounts', 'id,name,kind,next_date,next_todo,parent_id'), all('products', 'id,name,short,type,grp,safety,stock_legacy,active'), all('account_products', 'account_id,product_id,stage,expiry'),
    all('activities', 'account_id,type,content,next_date,resolved_at'), all('orders', 'account_id,product_id,qty,items,status,remind,due,memo'), all('inbounds', 'vendor,items,status,remind,eta,amount'),
    all('erp_sales', 's_date,amount'), all('conferences', 'name,start_date,end_date,created_at'), all('guests', 'conf_name,account_id'), getSet('STAGE_CFG'), getSet('ERP_LOG'), getSet('CAL_TAGS')]);
  const A = new Map(accs.map(a => [a.id, a])), P = new Map(prods.map(p => [p.id, p])), pn = (id: string) => { const p = P.get(id); return p ? p.short || p.name : '?'; };
  const openSt = new Set(((Array.isArray(stages) && stages.length ? stages : [{ name: '리드', kind: 'open' }, { name: '제안/견적', kind: 'open' }, { name: '데모', kind: 'open' }, { name: '설명회', kind: 'open' }, { name: '협상', kind: 'open' }, { name: '계약진행', kind: 'open' }]) as any[]).filter(s => s.kind === 'open').map(s => s.name));
  const horizon = d === 5 ? addDays(t, 3) : t, weekEnd = addDays(t, 7 - d);
  const list = accs.filter(a => a.next_date && a.kind !== '간납').sort((a, b) => a.next_date.localeCompare(b.next_date));
  const groups: [string, any[]][] = [['⚠️ 지연', list.filter(a => a.next_date < t)], [d === 5 ? '📌 오늘 ~ 월요일' : '📌 오늘', list.filter(a => a.next_date >= t && a.next_date <= horizon)], ['🗓️ 이번 주 남은 일정', list.filter(a => a.next_date > horizon && a.next_date <= weekEnd)]];
  const count = groups.reduce((n, g) => n + g[1].length, 0);
  const gName = (p: any) => !p ? '?' : p.type === '대분류' ? p.name : p.grp || p.short || p.name;
  const noNext: Record<string, { a: any; items: Record<string, string> }> = {};
  links.forEach(l => { const a = A.get(l.account_id); if (!a || a.kind === '대리점' || a.kind === '간납' || a.next_date || !openSt.has(l.stage)) return; (noNext[a.id] ??= { a, items: {} }).items[gName(P.get(l.product_id))] = l.stage; });
  const noNextL = Object.values(noNext).sort((x, z) => x.a.name.localeCompare(z.a.name, 'ko'));
  const ordItems = (o: any) => Array.isArray(o.items) && o.items.length ? o.items : o.product_id ? [{ productId: o.product_id, qty: o.qty }] : [];
  const ordL = orders.filter(o => o.status !== '출고완료' && ((o.remind && o.remind <= t) || (o.due && o.due <= addDays(t, 2)))).sort((x, z) => String(x.due || x.remind || '9').localeCompare(String(z.due || z.remind || '9')));
  const inL = inbounds.filter(o => o.status !== '입고완료' && ((o.remind && o.remind <= t) || (o.eta && o.eta <= addDays(t, 1)))).sort((x, z) => String(x.eta).localeCompare(String(z.eta)));
  const lowL = prods.filter(p => p.active !== false && p.type !== '대분류' && Number(p.safety) > 0 && (Number(p.stock_legacy) || 0) < Number(p.safety));
  const issues = acts.filter(x => x.type === '이슈' && !x.resolved_at && A.get(x.account_id)), issDue = issues.filter(x => x.next_date && x.next_date <= t).sort((a, b) => a.next_date.localeCompare(b.next_date));
  const exp = links.filter(l => l.expiry && A.get(l.account_id) && l.expiry <= addDays(t, EXPIRY_DAYS)).sort((a, b) => a.expiry.localeCompare(b.expiry));
  const recent = confs.filter(c => { const e = c.end_date || c.start_date || String(c.created_at || '').slice(0, 10); return e && e >= addDays(t, -45) && (c.start_date || e) <= t; });
  const confSec = recent.map(c => { const gs = guests.filter(g => g.conf_name === c.name), ids: string[] = [];
    gs.forEach(g => { let a = A.get(g.account_id); if (a && a.kind === '간납' && a.parent_id) a = A.get(a.parent_id) ?? a; if (a && a.kind !== '대리점' && !ids.includes(a.id)) ids.push(a.id); });
    const due = ids.map(i => A.get(i)).filter(a => a && a.next_date && a.next_date <= addDays(t, 7)).sort((x, z) => x.next_date.localeCompare(z.next_date)), none = ids.map(i => A.get(i)).filter(a => a && !a.next_date);
    return { c, n: gs.length, un: gs.filter(g => !g.account_id).length, linked: ids.length, due, none }; }).filter(x => x.n);
  const ev = await todayEvents(t);
  if (!force && !count && !exp.length && !issDue.length && !noNextL.length && !ordL.length && !inL.length && !lowL.length && !ev.length && !confSec.length) return { sent: false, why: '알릴 게 없음' };

  let html = `<div style="font-family:sans-serif;font-size:14px;line-height:1.6"><h2 style="color:#1a56db;margin:0 0 4px">${TITLE} 아침 브리핑</h2><p style="color:#64748b;margin:0 0 12px">${t} (${'월화수목금토일'.charAt(d - 1)})</p>`;
  if (ev.length) { const tc: Record<string, string> = {}; (Array.isArray(tags) ? tags : [['컨택', '#2a78d6'], ['납품', '#16a34a'], ['입고', '#0891b2'], ['회의', '#7c3aed'], ['학회', '#db2777'], ['개인', '#64748b']]).forEach((x: any) => { tc[x[0]] = x[1]; });
    const cnt: Record<string, number> = {}; ev.forEach(e => { cnt[e.tag] = (cnt[e.tag] || 0) + 1; });
    html += `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;margin:0 0 12px"><b>🗓️ 오늘 일정 ${ev.length}건</b><div style="margin:6px 0 4px">${Object.keys(cnt).map(k => `<span style="display:inline-block;padding:2px 9px;border-radius:999px;margin:0 4px 4px 0;font-size:12px;font-weight:700;background:${tc[k] || '#64748b'}1f;color:${tc[k] || '#475569'}">${h(k)} ${cnt[k]}</span>`).join('')}</div>
      <ul style="padding-left:18px;margin:0">${ev.slice(0, 12).map(e => `<li><span style="color:${tc[e.tag] || '#64748b'};font-weight:700">[${h(e.tag)}]</span> ${e.allDay ? '' : `<b>${h(e.time)}</b> `}${h(String(e.title).replace(/^\[JC\]\s*/, ''))}</li>`).join('')}${ev.length > 12 ? `<li>외 ${ev.length - 12}건</li>` : ''}</ul></div>`; }
  // 💰 이번 달 매출 (같은 날짜까지 지난달 · 작년과 비교)
  { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)), day = Number(t.slice(8)), ym = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1)).toISOString().slice(0, 7);
    const lastDay = (k: string) => new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0)).getUTCDate(), cut = (k: string) => k + '-' + String(Math.min(day, lastDay(k))).padStart(2, '0');
    const tot = (k: string, c: string) => sales.filter(x => String(x.s_date).slice(0, 7) === k && x.s_date <= c).reduce((n, x) => n + (Number(x.amount) || 0), 0);
    const now = tot(ym(y, m), t), pv = tot(ym(y, m - 1), cut(ym(y, m - 1))), lv = tot(ym(y - 1, m), cut(ym(y - 1, m)));
    const sh = (n: number) => n >= 1e8 ? (n / 1e8).toFixed(2).replace(/\.?0+$/, '') + '억' : n >= 1e4 ? Math.round(n / 1e4).toLocaleString('ko-KR') + '만' : n.toLocaleString('ko-KR');
    const pc = (a: number, b: number) => !b ? '<span style="color:#94a3b8">없음</span>' : ((r: number) => `<b style="color:${r >= 0 ? '#16a34a' : '#dc2626'}">${r >= 0 ? '▲' : '▼'} ${Math.abs(r)}%</b>`)(Math.round((a - b) / b * 100));
    const b0 = Array.isArray(log) ? log[0] : null;
    html += `<p style="margin:0 0 12px;padding:8px 12px;background:#f0fdf4;border-radius:8px">💰 <b>이번 달 매출 ${sh(now)}원</b> (1~${day}일) · 지난달 ${pc(now, pv)} · 작년 ${pc(now, lv)} · ${b0 ? `<span style="color:#64748b">ERP 반영 ${md(String(b0.at).slice(0, 10))}</span>` : '<span style="color:#b45309">ERP 반영 전</span>'}</p>`; }
  groups.forEach(([label, g]) => { if (!g.length) return; html += `<h3 style="margin:16px 0 6px">${label} (${g.length})</h3><ul style="padding-left:18px;margin:0">${g.map(a => `<li><b>${h(a.name)}</b> <span style="color:#64748b">[${h(a.kind)}] ${md(a.next_date)}</span><br>${h(a.next_todo || '할 일 미정')}</li>`).join('')}</ul>`; });
  if (!count) html += '<p>예정된 컨택이 없어요. 🎉</p>';
  if (ordL.length) { const nx: Record<string, string> = { 접수: '출고 준비', 출고대기: '출고하기' };
    html += `<h3 style="margin:16px 0 6px">📦 발주 리마인더 (${ordL.length})</h3><ul style="padding-left:18px;margin:0">${ordL.map(o => { const late = o.due && o.due < t;
      return `<li><b>${h(A.get(o.account_id)?.name ?? '?')}</b> ${h(ordItems(o).map((i: any) => pn(i.productId) + (i.qty ? ' × ' + i.qty : '')).join(', '))} <span style="color:${late ? '#dc2626' : '#64748b'}">[${h(o.status)}]${o.due ? ' 납기 ' + md(o.due) + (late ? ' 지남' : o.due === t ? ' 오늘' : '') : ''}</span><br>→ ${h(nx[o.status] || '')}${o.memo ? ' · ' + h(o.memo) : ''}</li>`; }).join('')}</ul>`; }
  if (lowL.length) html += `<h3 style="margin:16px 0 6px;color:#dc2626">⚠️ 재고 부족 (${lowL.length})</h3><ul style="padding-left:18px;margin:0">${lowL.map(p => `<li><b>${h(p.short || p.name)}</b> 현재고 ${Number(p.stock_legacy) || 0} / 안전 ${p.safety}</li>`).join('')}</ul>`;
  if (Number(t.slice(8)) <= 7) { const pEnd = addDays(t.slice(0, 8) + '01', -1), sl = (Array.isArray(log) ? log : []).filter((b: any) => b.kind === 'stock').sort((x: any, z: any) => String(z.to || '').localeCompare(String(x.to || '')))[0];
    if (!sl || String(sl.to || '') < pEnd) html += `<h3 style="margin:16px 0 6px">📥 재고수불부 업로드할 때예요</h3><p style="margin:0">이카운트 → 시리얼/로트No. 재고수불부(${Number(pEnd.slice(5, 7))}월) 엑셀을 ERP 업로드 폴더에 넣고 앱 › ERP 가져오기에서 가져와 주세요. ${sl ? '마지막 반영: ' + md(sl.to) + ' 기준' : '아직 한 번도 반영 안 했어요'}</p>`; }
  if (inL.length) html += `<h3 style="margin:16px 0 6px">🚚 입고 리마인더 (${inL.length})</h3><ul style="padding-left:18px;margin:0">${inL.map(o => { const late = o.eta < t;
    return `<li>${o.vendor ? `<b>${h(o.vendor)}</b> ` : ''}${h((Array.isArray(o.items) ? o.items : []).map((i: any) => pn(i.productId) + (i.qty ? ' × ' + i.qty : '')).join(', '))} <span style="color:${late ? '#dc2626' : '#64748b'}">[입고 예정 ${md(o.eta)}${late ? ' 지남' : o.eta === t ? ' 오늘' : ''}]</span>${o.amount ? ' · ' + Number(o.amount).toLocaleString('ko-KR') + '원' : ''}</li>`; }).join('')}</ul>`;
  if (confSec.length) html += '<h3 style="margin:16px 0 6px">🎪 학회 컨택</h3>' + confSec.map(x => `<div style="margin:0 0 8px"><b>${h(x.c.name)}</b> <span style="color:#64748b">방명록 ${x.n}명 · 영업 연결 ${x.linked}곳${x.un ? ` · <b style="color:#b45309">거래처 미연결 ${x.un}명</b>` : ''}</span>${x.due.length || x.none.length ? `<ul style="padding-left:18px;margin:4px 0 0">${[...x.due, ...x.none].slice(0, 12).map(a => `<li><b>${h(a.name)}</b> <span style="color:${a.next_date && a.next_date < t ? '#dc2626' : '#64748b'}">${a.next_date ? md(a.next_date) + (a.next_date < t ? ' 지연' : a.next_date === t ? ' 오늘' : '') : '컨택일 없음'}</span></li>`).join('')}</ul>` : ''}</div>`).join('');
  if (noNextL.length) html += `<h3 style="margin:16px 0 6px">🕳️ 진행 중인데 컨택 일정 없는 병원 (${noNextL.length}) <small style="color:#64748b;font-weight:400">대리점 제외</small></h3><ul style="padding-left:18px;margin:0">${noNextL.slice(0, 15).map(x => `<li><b>${h(x.a.name)}</b> <span style="color:#64748b">${h(Object.keys(x.items).map(g => g + ' ' + x.items[g]).join(' · '))}</span></li>`).join('')}${noNextL.length > 15 ? `<li style="color:#64748b">외 ${noNextL.length - 15}곳</li>` : ''}</ul>`;
  if (issues.length) { html += `<h3 style="margin:16px 0 6px">🚨 진행 중 이슈 ${issues.length}건${issDue.length ? ' · 오늘 팔로업 ' + issDue.length + '건' : ''}</h3>`;
    if (issDue.length) html += `<ul style="padding-left:18px;margin:0">${issDue.slice(0, 10).map(x => `<li><b>${h(A.get(x.account_id)!.name)}</b> · ${h(String(x.content).slice(0, 60))} <span style="color:${x.next_date < t ? '#b91c1c' : '#64748b'}">${x.next_date < t ? '(팔로업 지남 ' + x.next_date + ')' : '(오늘)'}</span></li>`).join('')}</ul>`; }
  if (exp.length) html += `<h3 style="margin:16px 0 6px">📑 계약 만료 임박 (${exp.length})</h3><ul style="padding-left:18px;margin:0">${exp.map(l => `<li><b>${h(A.get(l.account_id)!.name)}</b> · ${h(P.get(l.product_id)?.name ?? '?')} <span style="color:${l.expiry < t ? '#b91c1c' : '#64748b'}">${l.expiry}${l.expiry < t ? ' (만료됨)' : ` (D-${Math.round((Date.parse(l.expiry) - Date.parse(t)) / 864e5)})`}</span></li>`).join('')}</ul>`;
  html += `<p style="margin-top:18px"><a href="${APP_URL}" style="background:#1a56db;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">앱 열기</a></p></div>`;
  const to = await sendMail(`[${TITLE}] ${t} 컨택 ${count}건`, html);
  return { sent: true, to, count };
}

// ---- ⚠️ 재고 부족 알림 (stockAlert_) — 품목마다 하루 한 번 ----
async function stockAlert(pids: string[]) {
  const t = today(), sent: Record<string, string> = (await getSet('STOCK_ALERTED')) ?? {};
  const { data } = await admin.from('products').select('id,name,short,unit,safety,stock_legacy,active').in('id', pids.length ? pids : ['-']);
  const low = (data ?? []).filter(p => p.active !== false && Number(p.safety) > 0 && (Number(p.stock_legacy) || 0) < Number(p.safety) && sent[p.id] !== t);
  if (!low.length) return { sent: false };
  const html = `<div style="font-family:sans-serif;font-size:14px;line-height:1.6"><h3 style="color:#dc2626;margin:0 0 8px">⚠️ 안전 수량보다 적어졌어요</h3><ul>${low.map(p => `<li><b>${h(p.short || p.name)}</b> 현재고 <b style="color:#dc2626">${Number(p.stock_legacy) || 0}</b> / 안전 ${p.safety}${p.unit ? ' ' + h(p.unit) : ''}</li>`).join('')}</ul><p style="color:#64748b">앱 › 발주 · 입고에서 입고 예정을 잡아 주세요. <a href="${APP_URL}/orders?tab=in">앱 열기</a></p></div>`;
  await sendMail(`⚠️ [${TITLE}] 재고 부족 ${low.length}품목 · ${low.map(p => p.short || p.name).slice(0, 3).join(', ')}`, html);
  low.forEach(p => { sent[p.id] = t; }); await putSet('STOCK_ALERTED', Object.fromEntries(Object.entries(sent).filter(([, d]) => d >= addDays(t, -7))));
  return { sent: true, n: low.length };
}

// ---- 💾 주간 백업: 모든 표 → 드라이브 '백업' 폴더 JSON.gz (구글 토큰·도장 이미지는 뺌) ----
const SKIP = new Set(['google_tokens', 'doc_assets']);
async function backup() {
  const t0 = Date.now(), { data: tl, error } = await admin.rpc('cron_tables'); if (error) throw new Error('표 목록: ' + error.message);
  const tables = (tl as string[]).filter(x => !SKIP.has(x)), dump: Record<string, unknown[]> = {}, counts: Record<string, number> = {};
  for (const tb of tables) { dump[tb] = await all(tb); counts[tb] = dump[tb].length; }
  const body = new TextEncoder().encode(JSON.stringify({ app: TITLE, at: new Date().toISOString(), counts, tables: dump }));
  const gz = new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const g = await google('drive'), name = `JC_DB백업_${today()}.json.gz`, bd = 'jcbk' + crypto.randomUUID().slice(0, 8);
  const head = new TextEncoder().encode(`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [BACKUP_FOLDER], description: `${TITLE} DB 전체 (${tables.length}개 표 · ${Object.values(counts).reduce((a, b) => a + b, 0)}줄)` })}\r\n--${bd}\r\nContent-Type: application/gzip\r\n\r\n`), tail = new TextEncoder().encode(`\r\n--${bd}--`);
  const all8 = new Uint8Array(head.length + gz.length + tail.length); all8.set(head); all8.set(gz, head.length); all8.set(tail, head.length + gz.length);
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink', { method: 'POST', headers: { Authorization: 'Bearer ' + g.tok, 'Content-Type': 'multipart/related; boundary=' + bd }, body: all8 });
  const j = await r.json(); if (!r.ok) throw new Error('드라이브 올리기 실패: ' + (j.error?.message ?? r.status));
  return { name, id: j.id, url: j.webViewLink, tables: tables.length, rows: Object.values(counts).reduce((a, b) => a + b, 0), kb: Math.round(gz.length / 1024), sec: Math.round((Date.now() - t0) / 1000) };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const o = await req.json().catch(() => ({})), job = String(o.job ?? '');
  try {
    // 누가 불렀나: pg_cron(열쇠) 또는 허용된 로그인 사용자
    let viaCron = false;
    const key = req.headers.get('x-cron-key');
    if (key) { const { data } = await admin.rpc('cron_key_ok', { k: key }); viaCron = data === true; if (!viaCron) return json({ error: '열쇠가 틀려요' }, 401); }
    else { const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, ''); const { data: u } = await admin.auth.getUser(jwt); const email = u?.user?.email?.toLowerCase();
      if (!email) return json({ error: '로그인이 필요해요' }, 401);
      const { data: ok } = await admin.from('app_users').select('email').ilike('email', email).maybeSingle(); if (!ok) return json({ error: '허용되지 않은 계정이에요' }, 403); }
    const cfg = (await getSet('CRON_CFG')) ?? {};   // { briefing: true, backup: true } — 새 앱이 맡을지 (켜기 전엔 지금 앱이 보냄)
    if (job === 'briefing') {
      if (viaCron && !cfg.briefing) return json({ skip: '새 앱 브리핑이 꺼져 있어요' });
      const out: any = {}; try { out.erp = await erpReminder(!!o.test && o.erp === true); } catch (e) { out.erpErr = String((e as Error).message); }
      const r = await briefing(!!o.test); await logRun('briefing', { ...r, ...out, by: viaCron ? 'cron' : 'app' }); return json({ ...r, ...out });
    }
    if (job === 'backup') {
      if (viaCron && !cfg.backup) return json({ skip: '새 앱 백업이 꺼져 있어요' });
      const r = await backup(); await logRun('backup', { ...r, by: viaCron ? 'cron' : 'app' }); return json(r);
    }
    if (job === 'stock') { if (!cfg.briefing) return json({ skip: '새 앱 알림이 꺼져 있어요' }); return json(await stockAlert((o.pids ?? []).map(String))); }
    return json({ error: '모르는 일이에요' }, 400);
  } catch (e) {
    const msg = String((e as Error)?.message ?? e); if (job === 'briefing' || job === 'backup') await logRun(job, { error: msg }).catch(() => null);
    return json({ error: msg, code: (e as { code?: string })?.code ?? '' }, 500);
  }
});
