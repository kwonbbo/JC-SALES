// 🏷️ 일정 태그 형식 — 지금 앱(c_tag…)과 같은 규칙. 태그 = [이름, 색, 캘린더ID, 제목형식, 내용형식]
// 쓸 수 있는 칸: {제목} {거래처} {품목} {메모} {할일} {상태}. 제목 형식에 칸이 없으면 뒤에 {제목}을 붙임
export type CalTag = [string, string, string?, string?, string?];
export const CAL_TAGS_DEFAULT: CalTag[] = [['컨택', '#2a78d6'], ['납품', '#16a34a'], ['입고', '#0891b2'], ['회의', '#7c3aed'], ['학회', '#db2777'], ['개인', '#64748b']];
const VARS = ['제목', '거래처', '품목', '메모', '할일', '상태'];
const DESC_DEF: Record<string, string> = { 납품: '{품목}\n{메모}', 입고: '{품목}\n{메모}', 컨택: '{할일}\n{메모}' };
const normFmt = (f?: string) => { let s = String(f || '').trim(); if (!s) return ''; if (!VARS.some(v => s.includes(`{${v}}`))) s = s + (/\s$/.test(s) ? '' : ' ') + '{제목}'; return s === '{제목}' ? '' : s; };
export const fmtOf = (tags: CalTag[], tag: string) => { const t = tags.find(x => x[0] === tag); return t ? normFmt(t[3]) : ''; };
const descFmtOf = (tags: CalTag[], tag: string) => { const t = tags.find(x => x[0] === tag), f = t ? String(t[4] || '').trim() : ''; return f || DESC_DEF[tag] || '{메모}'; };
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 이미 형식이 씌워진 제목이면 {제목} 부분만 꺼냄 (고칠 때 '[영업] [영업]'처럼 겹치지 않게)
export function unTitle(tags: CalTag[], title: string, acc: string, only: string[]) {
  title = String(title || '').trim();
  for (const tg of only) { const f = fmtOf(tags, tg); if (!f || !f.includes('{제목}') || !f.replace(/\{[^}]+\}/g, '').trim()) continue;
    const re = new RegExp('^' + f.split(/(\{[^}]+\})/).map(p => p === '{제목}' ? '(.*?)' : p === '{거래처}' ? (acc ? `(?:${reEsc(acc)})?` : '') : /^\{[^}]+\}$/.test(p) ? '.*?' : reEsc(p).replace(/\s+/g, '\\s*')).join('') + '$');
    const m = re.exec(title); if (m && m[1] !== undefined && m[1].trim() && m[1].trim() !== title) return m[1].trim(); }
  return title;
}
type Vars = Record<string, string | string[] | undefined>;
const fill = (f: string, v: Vars, sep: string) => f.replace(/\{([^}]+)\}/g, (_m, k: string) => { const x = v[k]; return x == null ? '' : Array.isArray(x) ? x.join(sep) : String(x); });
export function tagTitle(tags: CalTag[], tag: string, raw: string, acc: string, vars: Vars = {}) {
  const base = unTitle(tags, raw, acc, [tag]), f = fmtOf(tags, tag); if (!f) return base;
  return fill(f, { ...vars, 제목: base, 거래처: acc }, ', ').replace(/\[\s*\]|\(\s*\)/g, '').replace(/\s+/g, ' ').replace(/^\s*[·\-|]\s*|\s*[·\-|]\s*$/g, '').trim() || base;
}
export const tagDesc = (tags: CalTag[], tag: string, vars: Vars) => fill(descFmtOf(tags, tag), vars, '\n').split('\n').map(x => x.replace(/\s+$/, '')).filter(x => x.trim()).join('\n');
