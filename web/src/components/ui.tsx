import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { BadgeTone } from '../lib/stages';
import { Icon } from './Icon';

// 공통 부품: 디자인 시스템 미리보기(StageBadge·Button·DataTable·Input)와 같은 모양
export function Badge({ tone = 'gray', children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
export function Tag({ children }: { children: ReactNode }) { return <span className="tag">{children}</span>; }

type BtnKind = 'primary' | 'secondary' | 'ghost' | 'icon';
export function Button({ kind = 'secondary', icon, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; icon?: string }) {
  return <button type="button" className={`btn btn-${kind}`} {...rest}>{icon && <Icon name={icon} />}{children}</button>;
}

export function Kpi({ label, value, sub, active, onClick }: { label: string; value: ReactNode; sub?: ReactNode; active?: boolean; onClick?: () => void }) {
  return <button type="button" className={`kpi${active ? ' is-on' : ''}`} onClick={onClick} aria-pressed={active}>
    <span className="kpi-l">{label}</span><span className="kpi-v">{value}</span>{sub && <span className="kpi-s">{sub}</span>}
  </button>;
}

export function Tabs<T extends string>({ value, items, onChange }: { value: T; items: [T, string][]; onChange: (v: T) => void }) {
  return <div className="tabs" role="tablist">{items.map(([k, l]) =>
    <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'is-on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>;
}

export type Col<R> = { key: string; label: string; num?: boolean; width?: number; render: (r: R) => ReactNode };
export function DataTable<R>({ rows, cols, rowKey, selected, onRow, empty = '조건에 맞는 항목이 없어요.' }:
  { rows: R[]; cols: Col<R>[]; rowKey: (r: R) => string; selected?: string | null; onRow?: (r: R) => void; empty?: string }) {
  if (!rows.length) return <div className="empty">{empty}</div>;
  return <div className="tbl-wrap"><table className="tbl">
    <thead><tr>{cols.map(c => <th key={c.key} className={c.num ? 'num' : ''} style={c.width ? { width: c.width } : undefined}>{c.label}</th>)}</tr></thead>
    <tbody>{rows.map(r => { const k = rowKey(r); return <tr key={k} className={(onRow ? 'clickable ' : '') + (selected === k ? 'is-sel' : '')} onClick={onRow ? () => onRow(r) : undefined}>
      {cols.map(c => <td key={c.key} className={c.num ? 'num' : ''}>{c.render(r)}</td>)}</tr>; })}</tbody>
  </table></div>;
}

export function SidePanel({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  return <aside className="panel" aria-label="상세">
    <div className="panel-hd"><div>{sub && <div className="cap">{sub}</div>}<h2>{title}</h2></div><Button kind="icon" icon="x" aria-label="닫기" onClick={onClose} /></div>
    {children}
  </aside>;
}

export function Skeleton({ lines = 5 }: { lines?: number }) {
  return <div className="skel-wrap">{Array.from({ length: lines }, (_, i) => <div key={i} className="skel" style={{ width: `${92 - i * 9}%` }} />)}</div>;
}
