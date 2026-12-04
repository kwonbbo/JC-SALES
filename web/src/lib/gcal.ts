import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { CAL_TAGS_DEFAULT, type CalTag } from './caltags';

// 구글 캘린더는 Supabase Edge Function 'gcal'이 대신 읽고 써요 (Apps Script 은퇴)
export type Cal = { id: string; name: string; color: string; ro: boolean; primary?: boolean };
export type GEvent = { id: string; calKey: string; cal: string; color: string; ro: boolean; title: string; allDay: boolean; date: string; endDate: string; time: string; endTime: string;
  location: string; accountId: string; accountIds: string[]; productIds: string[]; memo: string; tag: string; orderId: string; recur: boolean; link: string };
export class GcalError extends Error { code: string; constructor(m: string, c: string) { super(m); this.code = c; } }

export async function gcal<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('gcal', { body });
  if (error) { let j: any = {}; try { j = await (error as any).context?.json?.(); } catch { /* 본문 없음 */ }
    throw new GcalError(j?.error ?? error.message, j?.code ?? 'error'); }
  return data as T;
}
export const useGcalStatus = () => useQuery({ queryKey: ['gcal', 'status'], queryFn: () => gcal<{ connected: boolean }>({ action: 'status' }), staleTime: 5 * 60_000 });
export const useCalendars = (on: boolean) => useQuery({ queryKey: ['gcal', 'cals'], enabled: on, staleTime: 10 * 60_000, queryFn: async () => (await gcal<{ items: Cal[] }>({ action: 'calendars' })).items });
export const useCalTags = () => useQuery({ queryKey: ['settings', 'CAL_TAGS'], staleTime: 5 * 60_000, queryFn: async (): Promise<CalTag[]> => {
  const { data } = await supabase.from('settings').select('value').eq('key', 'CAL_TAGS').maybeSingle(); const v = data?.value; return Array.isArray(v) && v.length ? v as CalTag[] : CAL_TAGS_DEFAULT; } });
export const useCalSettings = () => useQuery({ queryKey: ['settings', 'CAL_SHOW'], staleTime: 5 * 60_000, queryFn: async () => {
  const { data } = await supabase.from('settings').select('key,value').in('key', ['CAL_SHOW', 'CAL_CONTACT']);
  const m = Object.fromEntries((data ?? []).map(r => [r.key, r.value])); return { show: (Array.isArray(m.CAL_SHOW) && m.CAL_SHOW.length ? m.CAL_SHOW : ['primary']) as string[], contact: (typeof m.CAL_CONTACT === 'string' && m.CAL_CONTACT) || 'primary' }; } });
// 예전 앱(Apps Script)은 일정 ID를 'xxx@google.com'으로 저장 → 둘 다 알아보게
export const toApiId = (id?: string | null) => String(id ?? '').replace(/@google\.com$/, '');
export const toAppId = (id: string) => id.includes('@') ? id : id + '@google.com';
