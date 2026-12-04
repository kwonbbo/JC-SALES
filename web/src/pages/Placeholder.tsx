// 아직 옮기지 않은 화면: 설계안 순서대로 하나씩 채워요. 그동안은 지금 앱(Apps Script)에서
export function Placeholder({ title, step }: { title: string; step: number }) {
  return <div className="stack">
    <h1>{title}</h1>
    <p className="muted">이 화면은 설계안 {step}단계에서 옮겨요. 그동안은 지금 앱에서 써 주세요 — 두 앱이 같은 데이터를 써서 어느 쪽에서 저장해도 같아요.</p>
  </div>;
}
