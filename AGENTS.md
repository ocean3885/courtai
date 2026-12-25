# 저장소 작업 지침

## 프로젝트 개요 및 구조
- Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, PostgreSQL(`pg`).
- 주요 도메인:
  - 개인회생: `src/app/case-input`, `src/app/documents`, `src/lib/repayment-*`, `src/lib/document-*`
  - 소송비용액확정: `src/app/litigation-costs`, `src/lib/litigation-*`, `src/lib/footnote-library-*`
  - 경매배당: `src/app/auction-distribution`, `src/lib/auction/*` (현행 기준표·엔진·사례·검증)
- DB 스키마 변경은 `supabase/migrations/`에 새 SQL 파일로 추가하며 기존 마이그레이션은 수정하지 않는다.

## 핵심 개발 규칙
- **금액·법률 계산**: 금액은 정수 원 단위로 계산하고, 경매배당은 검산 불변식(총배당액 + 잔여금 = 배당가능액)과 원 단위 안분 보정을 유지한다.
- **경매배당 사례·기준표**: `src/lib/auction/rules.ts`의 내부 사례 ID(`Example`)는 저장 데이터 호환을 위해 변경하지 않는다(표시 순서·카테고리는 `lessonCatalog`로 관리). 기준표·엔진 변경 시 `src/lib/auction/verification.ts` 및 관련 회귀 테스트를 함께 검증한다.
- **UX 및 실무 용어**: 한국 법원 실무 용어를 우선 사용하고, 입력 폼은 중복 필드·과도한 여백을 피한 콤팩트한 구성을 지향한다. 비로그인/로그인 상태별 버튼(저장·불러오기 등) 노출 기준을 페이지 간 일관되게 유지한다.
- **협업 방식**: 구조 개편이나 UI/로직 방향 선택이 필요한 작업은 구현 전 간단한 대안 또는 플랜을 먼저 제시하고 확인을 받는다.

## 검증 기준
- 코드 변경 후 기본 검증: `npx tsc --noEmit`, `npm run lint`, `npm test`
- 경매배당 주요 화면·흐름 변경 시 필요에 따라 `npm run test:auction:browser`로 E2E 확인.

## Git 및 커밋·푸시 규칙
- 모든 작업은 `main` 브랜치에서만 진행한다(명시적 요청 없이 별도 브랜치 생성 금지, 강제 푸시 금지).
- 커밋과 푸시는 각각 사용자의 명시적 사전 승인을 받은 뒤에만 진행한다(`git push origin main`).
- 승인 요청 전에는 변경 파일, 주요 내용, 검증 결과를 요약해 안내한다.
