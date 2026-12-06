# 공유누리 AI 개발 원칙

- 사용자 화면과 실행 안내는 이해하기 쉬운 한국어로 작성한다.
- Next.js App Router, TypeScript, Tailwind CSS, Lucide를 사용하고 Vercel에서 빌드할 수 있게 유지한다.
- 데모는 API 키 없이 실행한다. 가상 시설, 지도, 요금, 이동시간을 사용하고 공모전용 시제품임을 화면에 표시한다.
- UI, 검색 조건 분석·필터, 가상 데이터를 분리한다. 실제 데이터나 API를 연결할 때도 사용자 화면과 추천 규칙을 각각 검증할 수 있게 한다.
- 프로젝트 범위는 공공시설 검색이다. 로그인, 다른 정책과의 연계, 검색어 저장 기능을 추가하지 않는다.
- 키와 개인정보를 소스나 저장소에 넣지 않는다. 외부 API 연결 시 키는 서버 환경 변수에서만 읽는다.
- 모바일과 PC에서 읽기 쉬운 레이아웃을 유지한다. 검색 입력에 레이블을 제공하고 키보드로 모든 컨트롤을 조작할 수 있게 한다.
- 검색 동작을 수정하면 `npm.cmd test`와 `npm.cmd run build`로 확인한다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
