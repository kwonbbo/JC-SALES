# JC 영업관리 — React 화면 (v2)

설계안: React + Vite + TypeScript · Supabase를 화면에서 직접 (구글 로그인 + RLS) · Cloudflare Pages

## Cloudflare Workers 설정 (Workers & Pages › Create application › From Git repository)
- 저장소: kwonbbo/JC-SALES · 프로젝트 이름: `jc-sales` · Advanced › 루트 디렉터리(Path): `web`
- Build command: `npm run build` · Deploy command: `npx wrangler deploy`
- Non-production branch deploy command: `npx wrangler versions upload` → 브랜치마다 미리보기 주소
- 설정 파일: `wrangler.jsonc` (dist를 올리고, 없는 주소는 index.html로)

## 보안
- 화면에는 공개 열쇠(publishable)만 들어가요. 데이터는 RLS가 지켜요: 로그인했고 `app_users` 표에 있는 사람만 읽고 써요.
- 비밀 열쇠(`sb_secret_…`)는 여기 넣지 않아요 (Apps Script 서버에만).

## 지금 들어 있는 것 (설계안 1~2단계)
- 뼈대: 구글 로그인 · 허용 사용자 확인 · PC 사이드바 / 폴드 아이콘 사이드바 / 폰 아래 탭 · 다크모드 · 디자인 토큰(`src/styles/tokens.css`)
- 공통 부품: Badge · Tag · Button · Kpi · Tabs · DataTable · SidePanel · Skeleton
- 영업 현황: 거래처별 한 줄 · KPI · 표/보드 · 상세 패널 · 활동 기록(간단 + 더 보기)
- 나머지 화면은 자리만 — 그동안은 지금 앱(Apps Script)에서
