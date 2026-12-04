const WD = ['일', '월', '화', '수', '목', '금', '토'];
export const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // 한국 날짜
export const md = (d?: string | null) => { if (!d) return ''; const x = new Date(d.slice(0, 10) + 'T00:00:00Z'); return `${x.getUTCMonth() + 1}/${x.getUTCDate()}(${WD[x.getUTCDay()]})`; };
export const dday = (d: string) => Math.round((Date.parse(d.slice(0, 10)) - Date.parse(today())) / 864e5);
export const won = (v: number) => { const a = Math.abs(v), s = v < 0 ? '-' : ''; return a >= 1e8 ? `${s}${(a / 1e8).toFixed(a >= 1e9 ? 0 : 1)}억` : a >= 1e4 ? `${s}${Math.round(a / 1e4).toLocaleString('ko-KR')}만` : `${s}${Math.round(a).toLocaleString('ko-KR')}원`; };
export const num = (v: number) => v.toLocaleString('ko-KR');
