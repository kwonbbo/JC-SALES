-- 📒 거래 원장(전표·줄·Lot 배분)을 한 번에 통째로 바꿈 — 새 앱이 ERP 가져오기 뒤에 부름 (한 트랜잭션)
create or replace function public.ledger_replace(p_slips jsonb, p_lines jsonb, p_allocs jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare n_s int; n_l int; n_a int;
begin
  if not private.is_app_user() then raise exception '허용되지 않은 계정이에요'; end if;
  delete from lot_alloc where true; delete from lines where true; delete from slips where true;
  insert into slips (slip_no, slip_date, kind, status, source, account_id, partner_name, memo, extra, updated_at)
    select s.slip_no, s.slip_date, s.kind, coalesce(s.status, 'done'), coalesce(s.source, 'ERP'), s.account_id, s.partner_name, s.memo, '{}'::jsonb, now()
    from jsonb_to_recordset(p_slips) as s(slip_no text, slip_date date, kind text, status text, source text, account_id text, partner_name text, memo text);
  get diagnostics n_s = row_count;
  insert into lines (id, slip_no, line_no, product_id, product_name, qty, direction, unit_price, amount, hospital_id, price_ok, memo, extra)
    select l.id, l.slip_no, coalesce(l.line_no, 1), l.product_id, l.product_name, coalesce(l.qty, 0), l.direction, l.unit_price, l.amount, l.hospital_id, l.price_ok, l.memo, coalesce(l.extra, '{}'::jsonb)
    from jsonb_to_recordset(p_lines) as l(id text, slip_no text, line_no int, product_id text, product_name text, qty numeric, direction smallint, unit_price numeric, amount numeric, hospital_id text, price_ok text, memo text, extra jsonb);
  get diagnostics n_l = row_count;
  insert into lot_alloc (line_id, lot_id, qty, how)
    select a.line_id, a.lot_id, a.qty, coalesce(a.how, 'slip') from jsonb_to_recordset(p_allocs) as a(line_id text, lot_id text, qty numeric, how text);
  get diagnostics n_a = row_count;
  return jsonb_build_object('slips', n_s, 'lines', n_l, 'allocs', n_a);
end $$;
revoke all on function public.ledger_replace(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.ledger_replace(jsonb, jsonb, jsonb) to authenticated;
