// 16px 선 아이콘 (지금 새 화면과 같은 모양)
const P: Record<string, string> = {
  sales: 'M2 13h12M4 10v3M8 6v7M12 3v10', act: 'M3 3h10v10H3zM5.5 6.5h5M5.5 9.5h3', note: 'M4 2h6l3 3v9H4zM6 8h5M6 11h3',
  cal: 'M2 4.5h12v9.5H2zM2 7h12M5 2v3M11 2v3', doc: 'M4 2h8v12H4zM6 5h4M6 8h4M6 11h2', box: 'M2 5l6-3 6 3v6l-6 3-6-3zM2 5l6 3 6-3M8 8v6',
  won: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM5 9.5l2-2 1.5 1.5L11 6.5', gear: 'M8 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4',
  x: 'M4 4l8 8M12 4l-8 8', truck: 'M1.5 4h8v7h-8zM9.5 6.5h3l2 2.5V11h-5M4 13a1.3 1.3 0 1 0 0-.01M11.5 13a1.3 1.3 0 1 0 0-.01', list: 'M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01', up: 'M8 10V2.5M5 5.5l3-3 3 3M2.5 10v3.5h11V10', plus: 'M8 3v10M3 8h10', search: 'M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM10.5 10.5L14 14',
  moon: 'M12.5 9.5A5 5 0 0 1 6.5 3.5a5 5 0 1 0 6 6z', back: 'M10 3L5 8l5 5', more: 'M3.5 8h.01M8 8h.01M12.5 8h.01', out: 'M6 3H3v10h3M10 5l3 3-3 3M13 8H6',
};
export function Icon({ name, size = 16 }: { name: keyof typeof P | string; size?: number }) {
  return <svg className="ic" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true"><path d={P[name] ?? ''} /></svg>;
}
