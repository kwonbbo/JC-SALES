import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

// 정식 표 그대로 (시트 은퇴 2단계에서 만든 표)
export type Account = { id: string; name: string; kind: string; region: string | null; next_date: string | null; next_todo: string | null; dealer_id: string | null; parent_id: string | null; pipe_off: string | null; memo: string | null };
export type Product = { id: string; name: string; short: string | null; spec: string | null; unit: string | null; type: string | null; group_id: string | null; active: boolean; doc_name?: string | null; safety?: number | null };
export type Link = { id: string; account_id: string | null; product_id: string | null; stage: string | null; price: number | null; updated_at: string };
export type Activity = { id: string; act_date: string; account_id: string | null; product_id: string | null; type: string | null; content: string | null; next_date: string | null; next_todo: string | null; issue_id: string | null; resolved_at: string | null; created_at: string };

async function all<T>(table: string, select: string, order?: [string, boolean]): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {   // 한 번에 1000줄까지라서 나눠 받음
    let q = supabase.from(table).select(select).range(from, from + 999);
    if (order) q = q.order(order[0], { ascending: order[1] });
    const { data, error } = await q;
    if (error) throw error;
    out.push(...(data as T[]));
    if (!data || data.length < 1000) return out;
  }
}
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: () => all<Account>('accounts', 'id,name,kind,region,next_date,next_todo,dealer_id,parent_id,pipe_off,memo', ['pos', true]) });
export const useProducts = () => useQuery({ queryKey: ['products'], queryFn: () => all<Product>('products', 'id,name,short,spec,unit,type,group_id,active,doc_name,safety', ['pos', true]) });
export const useLinks = () => useQuery({ queryKey: ['links'], queryFn: () => all<Link>('account_products', 'id,account_id,product_id,stage,price,updated_at') });
export const useActivities = () => useQuery({ queryKey: ['activities'], queryFn: () => all<Activity>('activities', 'id,act_date,account_id,product_id,type,content,next_date,next_todo,issue_id,resolved_at,created_at', ['act_date', false]) });

export const newId = (prefix: string) => prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();   // 앱과 같은 모양 (T + 10자리)
export const pName = (p?: Product) => !p ? '?' : p.short || (p.spec ? `${p.name.split(/\s+/)[0]}[${p.spec}]` : p.name);
