// 📂 드라이브 'ERP 업로드' 폴더 — Edge Function erpdrive
import { supabase } from '../supabase';

export type DFile = { id: string; name: string; updated: number; size: number; sub: string; done: boolean };
async function call<T>(body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke('erpdrive', { body });
  if (error) { let j: { error?: string; code?: string } = {}; try { j = await (error as { context?: Response }).context!.json(); } catch { /* */ }
    throw Object.assign(new Error(j.error || error.message), { code: j.code || '' }); }
  if ((data as { error?: string })?.error) throw Object.assign(new Error((data as { error: string }).error), { code: (data as { code?: string }).code || '' });
  return data as T;
}
export const driveList = (doneIds: string[], done = false) => call<{ files: DFile[] }>({ action: 'list', doneIds, done }).then(r => r.files);
export async function driveGet(id: string) {
  const r = await call<{ name: string; b64: string }>({ action: 'get', id });
  const bin = atob(r.b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return { name: r.name, buf: u.buffer };
}
export const driveDone = (ids: string[]) => ids.length ? call<{ moved: string[] }>({ action: 'done', ids }) : Promise.resolve({ moved: [] });
export const driveBack = (ids: string[]) => ids.length ? call<{ moved: string[] }>({ action: 'back', ids }) : Promise.resolve({ moved: [] });
