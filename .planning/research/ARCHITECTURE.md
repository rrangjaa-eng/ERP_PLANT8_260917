# Architecture Research — v2.0 개인 ERP로 전환

**Domain:** 설정 주도형 내부 업무 시스템(프로젝트·지출결의·결재·손익)을 회사에 묶이지 않는 개인 소유 ERP로 바꾸는 일
**Researched:** 2026-12-05 (v1.0 문서는 git 기록에 있다 — 이 파일이 덮어썼다)
**Confidence:** HIGH(코드 직독, 줄 번호 확인) · MEDIUM(아래 「확인하지 않은 것」에 적은 항목)
**방법:** 읽기 전용. grep·Read만 했고 코드·다른 파일은 바꾸지 않았다. 건수는 2026-12-05 시점 `app domain ui lib repositories db`(테스트 제외) 기준 줄 수다. 배경 노트 `/mnt/project-files/generalization-proposal/notes/`(A·B·C)는 길잡이로만 썼고, 이 문서의 줄 번호는 직접 연 것만 적었다.

---

## 0. 결론 먼저

1. **분리는 생각보다 얕다.** PLANT8 고유 지식은 (가) 시드가 심는 이름 4개(기획본부·기획1팀·경영관리본부·경영관리팀), (나) 사용자에게 보이는 「PLANT8」 글자 14줄/8파일, (다) 「경영관리」 화면 문구 약 45줄, (라) 시드 계급 5종 id의 코드 상수다. 판정 로직(자금 게이트·결재선·권한표)은 이미 이름이 아니라 설정 uuid·계급 데이터로 돈다.
2. **진짜 걸림돌은 이름이 아니라 「대표 폴백 = `role-ceo`」 하나다.** 결재선이 모두 비면 `role-ceo`만 마지막 결재자가 된다(`domain/approvals/index.ts:84`). 혼자 쓰는 사람은 반드시 `role-ceo` 계급이어야 제출이 선다. 이 상수와 시드 id 5종이 「혼자·팀」 모드의 유일한 코드 변경 지점이다.
3. **크기 조절은 새 스위치가 아니라 「프리셋 = 기존 데이터에 쓰는 묶음」으로 만든다.** 권한표·정보 노출표·결재 단계 on/off·알림 규칙 on/off·자금 본부·코드표가 전부 이미 데이터다. 없는 것은 그 묶음을 이름 붙여 적용하는 곳(`domain/presets/`)과, 설정 JSON 내보내기가 담지 못하는 조직·권한·uuid 값의 이동 수단이다(`domain/settings/export.ts:39-43`은 설정 키만).
4. **써 보기의 맨 끝(손익)이 아직 없다.** `/pnl`은 빈 화면이고(`app/(app)/pnl/page.tsx:34`), 손익 숫자 정보 항목 `pnl.amount`는 DTO가 없다(`domain/permissions/info-items.ts:16`, 쓰는 곳 이 파일 하나). 프로젝트 상세의 단순 수익 요약(`domain/projects/profit-summary.ts:12-14`)만 있다. 「프로젝트 → … → 손익」 한 달 흐름은 지금 코드로는 손익에서 끊긴다. 써 보기 계획이 이 사실을 먼저 받아야 한다.
5. **가짜 회사 시드는 이미 절반 있다.** `scripts/demo-data.ts`(628줄)가 사람 6·거래처 6·프로젝트 4·견적 줄·매출·카드 2·지출결의 6을 도메인 함수만 불러 만든다(`scripts/demo-data.ts:76-86, 266-420`). 모자란 것은 (가) 로그인할 수 있는 계정(임시 비밀번호를 버린다 — `:289`), (나) 결재 승인 → 지급 → 정산 결재 → 손익 구간, (다) 직무별 AI 실행·기록 틀이다.

---

## 1. (a) PLANT8 고유 지식이 박힌 곳

### 1.1 건수 한눈에

| 낱말 | 비테스트 줄 / 파일 | 이 중 화면·사용자에게 보이는 것 | 테스트·스크립트 |
|------|-------------------|-------------------------------|----------------|
| `PLANT8\|plant8\|플랜트8` | 42줄 / 28파일 | 14줄 / 8파일(§1.2) | scripts 34줄 · 테스트 48파일 |
| `경영관리본부` | 22줄 / 10파일 | 0(주석 20 + 시드 이름 조회 4 — §1.3) | scripts 4줄 · 테스트 82파일 |
| `기획본부` | 13줄 / 7파일 | 0(주석 + 시드 `domain/seed/index.ts:165,331-332`) | 테스트 33파일 |
| `경영관리` (낱말만) | 205줄 / 89파일 | 주석 아닌 줄 약 45줄 | scripts 39줄 · 테스트 197파일 |
| 시드 계급 id 문자열(`role-ceo` 등) | 36줄 / 9파일 | — | scripts 55줄 · 테스트 139파일 |
| 계급 id 상수(`CEO_ROLE_ID` 등 6종) | 99줄 / 16파일 | — | 테스트 353파일 |
| 테스트가 시드 팀 이름(`경영관리팀\|기획1팀`)을 직접 참조 | — | — | **147파일** |
| 테스트가 `seedMasterData`를 직접 호출 | — | — | 15파일 |

(`경영관리` 한 낱말은 업무 개념이라 전부를 지울 대상이 아니다. 지울 것은 「PLANT8 경영관리」처럼 회사 이름과 붙은 문구와, 이름으로 조직을 찾는 시드뿐이다.)

### 1.2 사용자에게 보이는 「PLANT8」 (전부 고유 문자열 — 분리 1순위)

| 위치 | 내용 | 대체 방향 |
|------|------|-----------|
| `app/layout.tsx:8-9` | 페이지 제목·설명 `PLANT8 ERP` | 앱 이름 설정 또는 환경 변수 |
| `ui/auth-frame/AuthFrame.tsx:10` | 로그인 로고 글자 `PLANT8` | 같은 앱 이름 |
| `ui/shell/TopBar.tsx:174` | `aria-label="PLANT8 내 차례"` | 같은 앱 이름 |
| `app/print/_frame/company-line.ts:23-26` | 회사명이 비면 `PLANT8` | 빈 값 그대로 또는 앱 이름 |
| `app/print/_frame/print-frame.module.css:13` | `content: "PLANT8 ERP"` | CSS 하드코딩이라 렌더 쪽에서 주입 필요 |
| `app/print/certs/[id]/print-sheet.tsx:73,132,154` | 확인증 인쇄 `PLANT8` · `지급자 PLANT8` · `PLANT8 ERP` | `print.company_name` 설정(`domain/settings/keys.ts:1653`) |
| `app/c/[token]/intake-flow.tsx:164,189,223,254` | 수령자 화면 `PLANT8 경영관리 {전화}` | 회사명 설정 + 담당 부서 이름 설정 |
| `domain/certs/consent.ts:26` | 동의 문구 `PLANT8 · 경영관리 ...` | 같은 설정 |

이미 설정으로 읽는 것: 회사명·주소·사업자번호·대표자·전화 다섯 키(`domain/settings/keys.ts:1653` 이하, 읽기 `domain/print/company.ts:12-24`), 회사 로고(`domain/settings/company-logo.ts`). 즉 **회사 정보 칸은 있고 「빈 값일 때의 대체 글자」와 「화면 제목」만 박혀 있다.**

### 1.3 이름·시드로 박힌 조직 지식

| 위치 | 박힌 것 | 영향 |
|------|---------|------|
| `domain/seed/index.ts:164-167` `ORG_SEED` | 기획본부/기획1팀, 경영관리본부/경영관리팀을 **모든 DB에** 심는다(`:187` `seedMasterData`가 무조건 호출) | 새 회사·혼자 쓰는 DB에도 이 두 본부가 생긴다 |
| `domain/seed/index.ts:331-332` | 증빙 본부 공개 대상 = 이름 「기획본부」로 찾아 설정 uuid에 심음 | 이름이 없으면 조용히 건너뜀 |
| `domain/seed/fund-scope.ts:34` · `approvals-leave.ts:15` · `settlements.ts:9` · `expenses.ts:21` | 이름 「경영관리본부」로 찾아 자금 본부(`permissions.fund.division_org_unit`, `keys.ts:1428`)·③단 결재 특정 부서 3개에 uuid를 채움 | 판정은 uuid이고 **이름 조회는 시드 1회뿐**(`fund-scope.ts:28-29` 주석) — 프리셋으로 옮기기 쉽다 |
| `domain/seed/index.ts:41,55,67` | 코드표 값: 프로젝트 상태 5(수주중·진행·정산·완료·미수주), 견적 소분류 4(무대·시공/인쇄·제작/인력/기타), 증빙 종류 | 소분류 4개는 BTL 행사 업종 지식. 프로젝트 상태 5개는 코드가 의미를 가정한다(`domain/rules/register.ts` 자동 정산 등) — 바꿀 수 없는 구조 |
| `domain/permissions/roles.ts:50-54` | 시드 계급 이름 대표·본부 책임자·팀장·**사원**·시스템 관리자 (PROJECT.md의 「기획 PM」과 이름이 다르다) | 이름은 `renameRole`(`:220`)로 바꿀 수 있다. id는 못 바꾼다 |
| `domain/seed/role-defaults.ts:11-62, 74-85, 93-105` | 계급별 기본 권한·자금 시드·정보 노출 기본값이 계급 id에 박힘 | 프리셋의 재료이자 「기획본부 기본 비공개」라는 PLANT8 정책 그 자체 |

### 1.4 구조로 박힌 것 (이름보다 위험)

1. **대표 폴백 `role-ceo`** — `domain/approvals/index.ts:84`(`FALLBACK_ROLE_ID`), 쓰는 곳 `:253,396,666,740,754,766,1266`; 결재선 설정 기본값 3곳 `domain/settings/keys.ts:698,1047,1602`; 판정 `domain/approvals/route.ts:238-239`; 막힘 문구 `domain/approvals/index.ts:96`(「대표 없음」). 이 줄들이 「대표 한 명 전제」의 전부다.
2. **회사 1인 자리** — `COMPANY_SEAT_ROLE_IDS = [대표, 시스템 관리자]`(`domain/people/seat-rules.ts:38`)가 둘 다 한 명만 허용하고 `users.roleId`는 하나뿐이다(`db/schema/auth.ts:24`). 한 사람이 대표이면서 시스템 관리자일 수는 없다.
3. **대표만 하는 일이 계급 id로 박힘** — 확인증 검토 `domain/certs/review.ts:39`(`viewer.roleId === "role-ceo"`), 팀 구성원 판정 `domain/projects/members.ts:123`, 승인 대기 알림 `domain/notify/kinds/approval-waiting.ts:81`, 사람 등록 `domain/people/index.ts:340,732`, 하단 탭 `ui/shell/role-menu.ts:220-236`(모르는 계급은 기본 탭으로 떨어져 안전: `:211-212`).
4. **조직은 2단 고정** — 팀은 본부에 반드시 속한다(`db/schema/org.ts:16` `orgUnitId`, 팀 이름 유일 `:28`), 본부 이름은 전역 유일(`db/schema/org-units.ts:9`). 혼자 쓰려면 본부 1·팀 1이 필요하다(프로젝트는 팀 필수 — `scripts/demo-data.ts:319`의 `createProject({teamId})`).
5. **상단 메뉴 4개 고정** — `ui/shell/role-menu.ts:54-59`(프로젝트·지출결의·법인카드·결재)는 계급과 무관하게 모두에게 보인다. 기능을 「끄면」 권한표로 화면 접근은 막혀도 메뉴 줄은 남는다.
6. **코드 고정 종류** — 코드표 7종(`domain/code-tables/index.ts:36-45`), 화면 항목 대상 3종(`domain/custom-fields/targets.ts:7-11`), 알림 조건 종류 17종(`domain/notify/condition-kinds.ts:2-17`)은 종류 자체가 코드다(항목·값만 데이터).

### 1.5 인프라·도구에 박힌 이름 (사용자에게 안 보임, 우선순위 낮음)

- `infra/names.sh:14,15,28-35,43-44`(서비스·SQL·SA·버킷 이름 접두어 `plant8-`), `scripts/bootstrap-gcp.sh:19-20,100-188`, `scripts/restore-rehearsal.sh:24,55,61,76-79`, `scripts/restore-rehearsal-cli.ts:56`(정규식에 `plant8-(staging|prod)`).
- 코드 속 식별자: 클립보드 MIME(`ui/table/use-clipboard-paste.ts:17`, `app/(app)/projects/[id]/previous-revision.tsx:486`), 비밀번호 금칙어 `plant8*`(`domain/auth/password.ts:72-77`), 헬스 프로브(`domain/health.ts:11`), 암호화 키 슬롯 심볼(`lib/crypto.ts:66`), ESLint 규칙 접두어 `plant8/…`(여러 주석·`eslint/`).
- 데모 이메일 `@plant8-demo.test`(`scripts/demo-data.ts:63,65,86,289`).
- 판단: 이 묶음은 **바꾸지 않아도 제품 동작에 영향이 없다.** 이름 바꾸기는 GCP 리소스를 새로 만들 때만 의미가 있다(이름이 이미 `$PROJECT` 환경 변수로 파라미터화돼 있어 재현은 가능). v2.0에서는 「표시 이름」만 분리하고 인프라 접두어는 건드리지 않는 것을 권한다.

### 1.6 한국·원화 가정 (PLANT8이 아니라 지역 가정 — 범위 판단 필요)

`html lang="ko"`(`app/layout.tsx:18`), 날짜 경계 Asia/Seoul(`lib/kst-date.ts:5`, `seoulToday()`), 통화 KRW·USD 둘뿐(`domain/money/currency.ts:10`), 신한 대량이체 양식(`domain/bank-transfer/index.ts:5`), 세금 규칙(부가세·원천징수·기타소득)이 증빙 종류에 붙음. 이직할 회사가 한국 회사라면 문제가 없다. **v2.0 범위에서는 손대지 않기를 권한다**(사용자 요구는 「회사 분리」이지 「국가 분리」가 아니다). 요구사항 단계에서 확인할 항목으로만 올린다.

---

## 2. (b) 혼자·팀·회사 모드가 필요로 하는 것

### 2.1 이미 데이터로 끌 수 있는 것

| 켜고 끄는 대상 | 수단 | 근거 |
|----------------|------|------|
| 결재 단계 4개 | 문서 3종(연차·지출결의·정산) × 단계별 `…stepN.enabled` + 담당 계급 + 범위 + 특정 부서 | `domain/settings/keys.ts:554,596,638,680`(연차) · `:902,945,987,1029`(지출) · `:1458,1500,1542,1584`(정산). 단계 키 52개 |
| 자기 승인 정책 | `skip \| self_approve` | `keys.ts:528, 542-551`(연차 기본 skip), `:890-898`, `:1446-1454`(지출·정산 기본 self_approve) |
| 계급·권한 | 계급 생성·이름·범위(`createRole` `domain/permissions/roles.ts:178`, `renameRole :220`, `setRoleWorkScope :247`, `setRoleViewScope :282`) + 권한표 메뉴×동작 + 정보 노출표 | `domain/permissions/menus.ts:18`(MENUS), `info-items.ts`(정보 항목 38개: 공개 기본 23, 비공개 기본 15) |
| 자금 기능(지급·증빙 등록·카드 구매·매출·예산·조정) | 권한표 + 자금 게이트. 계급 보는 범위가 전사이면 면제, 아니면 소속 본부 == 설정 uuid, 설정이 없으면 닫힘 | `domain/permissions/fund-gate.ts:50-71`, `fund-scope.ts:3-12`, `can.ts:33-35` |
| 증빙 필수 | `evidence.required` (끄면 증빙 없이 지급 완료) | `keys.ts:1326-1336` |
| 견적 고객 승인 게이트 | `project.customer_approval_gate` | `keys.ts:265` |
| 알림 | 종류별 `enabled · days · emailEnabled · extraRoleIds` (시드 행 없음, 기본값은 코드) | `db/schema/notifications.ts:83-95`, `domain/notify/condition-kinds.ts:51`. **전체를 한 번에 끄는 스위치는 없다**(종류 17개를 각각). 이메일은 SMTP 환경 변수가 없으면 비활성(`lib/env.ts:78-81` 모두 optional) |
| 확인증 기능 | `cert.enabled`(설정) ∧ `CERT_FEATURE_ALLOWED`(환경) | `keys.ts:346-354`, `lib/env.ts:91` |
| 회사 정보·번호 서식 | `print.company_*` 5키, `document_number.*` 32키 | `keys.ts:1653 이하`, `:284-1306` |

### 2.2 한 명이 쓸 때 부서지는 곳 (코드로 확인)

| # | 증상 | 근거 | 데이터로 해결? |
|---|------|------|----------------|
| 1 | 사용자가 `role-ceo`가 아니면 제출이 거부된다(「대표 없음」). 결재선이 비면 폴백 계급 보유자가 없어 `blocked` | `route.ts:238-239,255-258`, `index.ts:283,96` | **아니오 — 코드 변경 필요**(폴백 계급을 설정으로) |
| 2 | 대표 = 혼자면 폴백은 선다(「본인 승인」). 폴백 자리는 자기 승인 설정을 무시하고 기안자 본인에게 열어 둔다 | `route.ts:245-252`(W7·W8) | 예. 단 **제출 뒤 본인 승인 클릭 1번이 남는다.** 자동 통과는 없다 |
| 3 | 자기 승인 `skip`이면 그 단계는 건너뛰고, 모든 단계가 건너뛰어도 폴백이 한 번 더 요구한다 | `route.ts:168`, `:238`(`approvers.size === 0`) | 예(위와 같음) |
| 4 | `role-ceo` 기본 권한에는 지급·증빙·카드 구매·매출·예산이 없다(자금 시드는 사원·팀장·본부 책임자만) | `domain/seed/role-defaults.ts:74-85` | 예 — 권한표에 셀을 켠다. 자금 게이트는 대표 계급이 전사 범위라 통과(`fund-gate.ts:62`) |
| 5 | **대표의 정보 노출 기본값이 `staffDefault \|\| revenue.*`뿐이다.** `pnl.amount`·`team.cost`·`target.amount`·`incentive.amount`·`vendor.amount` 등 15개가 대표에게도 기본 비공개 | `role-defaults.ts:104`, `info-items.ts:10,16-21,54` | 예 — 노출표를 켠다. 단 **써 보기에서 대표 역할 에이전트가 손익을 못 보는 첫 막힘이 된다** |
| 6 | 한 사람이 대표와 시스템 관리자를 겸할 수 없다. 설정·권한표는 `admin.*` 메뉴 권한이 있어야 열리므로, 혼자 쓸 때는 `role-ceo`에 `admin.*`를 부여해 「소유자」로 쓰거나 `role-sysadmin`이 대표 역할도 해야 한다(후자는 폴백 때문에 불가) | `seat-rules.ts:38`, `domain/permissions/last-admin.ts:19-35`(관리자 = `admin.permissions` 쓰기 보유), `grant-ceiling.ts:30-31` | 부분 — `role-ceo`에 `admin.*`를 주는 방식이 데이터만으로 가능. 부트스트랩은 SYSTEM_VIEWER가 한다 |
| 7 | 조직이 비어 있으면 프로젝트를 못 만든다(팀 필수). 팀 없는 사람은 `users.division_id`만(`db/schema/auth.ts:50`) | `scripts/demo-data.ts:319`, `db/schema/org.ts:16` | 예 — 본부 1·팀 1을 프리셋이 만든다 |
| 8 | 알림이 「나에게 내가 보내는」 꼴: 지급 처리 쓰기 권한자 = 본인, 승인 대기 = 본인 | `domain/notify/recipients.ts:12-14`, `kinds/approval-waiting.ts:81` | 예 — 종류별 `enabled=false` |
| 9 | 상단 메뉴 4개와 「내 차례」는 항상 보인다. 팀·혼자 모드에서 쓰지 않는 기능(법인카드·결재)의 메뉴가 남는다 | `ui/shell/role-menu.ts:54-59, 211-240` | **아니오 — 셸 변경 필요**(권한이 없는 메뉴를 숨기는 것). 우선순위 낮음 |
| 10 | 팀 모드(경영관리본부 없음): 자금 본부 설정을 비우면 자금 기능은 전사 범위 계급만 쓴다(닫힘). 전사 범위 계급을 하나 만들어 자금 권한을 주면 된다 | `fund-gate.ts:11-13,66-70`, `keys.ts:1428` 주석 | 예 |

### 2.3 모드 설계 판단

- **모드 = 프리셋.** 크기별로 코드 분기를 늘리지 않고, 「어떤 데이터를 어떤 값으로 둘지」의 묶음으로 만든다. 새 스위치는 위 #1·#9처럼 데이터로 불가능한 곳에만 둔다.
- **세 모드의 데이터 윤곽(제안, 요구사항 단계에서 확정):**

| 항목 | 혼자 | 팀 | 회사 전체 |
|------|------|----|----------|
| 조직 | 본부 1·팀 1 | 본부 1·팀 1~3 | 본부 N·팀 N (예시 = PLANT8) |
| 계급 | `role-ceo`(= 소유자, `admin.*` 부여) 하나만 사람이 가짐 | 대표·팀장·사원 + 전사 범위 자금 담당 계급 | 5종 + 필요한 만큼 |
| 결재 | 4단 모두 끔 → 폴백 = 본인(1클릭). 설정이 허락하면 자동 통과(§4 후보) | 1~2단(팀장→대표) | 4단 + 정산 |
| 자금 게이트 | 전사 범위라 면제 | 자금 본부 비움 + 전사 범위 자금 계급 | 자금 본부 = 경영관리 본부(예시) |
| 알림 | 대부분 끔, 이메일 끔 | 지급·증빙·마감 몇 개만 | 17종 |
| 정보 노출 | 전부 공개 | 팀장까지 손익 | PLANT8 예시처럼 사원 비공개 |

- **함정 — 시드 의미론과 모드 전환의 충돌:** 시드는 「없을 때만 넣는다」가 규칙이다(관리자가 끈 값을 되살리지 않기 위해: `domain/seed/index.ts:187` 위 주석, `role-defaults.ts:6-7`, `fund-scope.ts:71-72`). 프리셋을 같은 방식으로 적용하면 **혼자 → 팀으로 바꿀 때 이미 정해진 셀을 덮지 못한다.** 모드 전환은 시드와 달리 「덮어쓰기 + 확인 + 행동 로그(`domain/action-log/record.ts`) + 적용 전 diff 미리보기」가 필요하다. 처음 적용(빈 DB)과 전환(덮어쓰기)을 한 함수의 두 모드로 두지 말고 따로 둔다.

---

## 3. (c) 가짜 회사 시드와 AI 직무 실행이 끼는 자리

### 3.1 이미 있는 재료

| 재료 | 위치 | 쓸 수 있는 것 | 모자란 것 |
|------|------|--------------|-----------|
| 견본 데이터 CLI `seed \| purge` | `scripts/demo-data.ts`(`seedDemoData` `:266`, `purgeDemoData` `:445`), 접두어 `[테스트] `(`:61`) | 도메인 함수만 불러(권한·게이트·번호·결재선 그대로) 사람 6·거래처 6·프로젝트 4(수주중·진행 2·정산)·매출 4건·카드 2·지출결의 6(작성 2·제출 3·팀 비용 1)를 만든다. 멱등·물리 삭제 | ① 견본 사용자 비밀번호를 버린다(`:289` `{ userId }`만 받음) → 사람도 AI도 로그인 불가 ② 제출 3건에서 멈춤(결재 승인·지급·증빙 검토·정산 결재 없음) ③ 오늘 기준 상대 날짜라 「한 달」이 아니다 ④ 이메일 도메인·이름이 PLANT8 ⑤ 시드 팀 `경영관리팀`을 이름으로 요구(`:185` `teamIdByName`) → 프리셋 분리 뒤에도 같은 이름이 있어야 돈다 |
| 마스터 시드 | `domain/seed/index.ts:187`, CLI `scripts/seed-master.ts`(`pnpm db:seed`) | 권한·코드·설정 기본값 | PLANT8 이름 시드와 섞여 있음(§1.3) |
| 계정 CLI | `scripts/account-cli.ts`(`create/reset/unlock`), `domain/auth/accounts.ts:22`(`createAccount` → `tempPassword` 반환) | 임시 비밀번호가 반환값에 있다 → 로컬 전용 파일에 쓰면 로그인 정보가 된다 | 비밀번호를 지정할 수 없음(무작위 12자, `:17-19`) — 괜찮다, 파일로 받으면 된다 |
| E2E 픽스처 | `test/e2e/fixtures.ts:39`(`createFixtureUser`: 계급+팀으로 계정 생성), `test/e2e/global-setup.ts`(테스트 DB 비우기 → 마이그레이션 → `seedMasterData`) | 직무별 계정을 만드는 패턴이 이미 있다 | **테스트 DB(`_test`)에만 쓰도록 막혀 있다**(`global-setup.ts` `resetTestSchema`가 `_test` 아니면 거부). 써 보기는 별도 로컬 DB(`erp`)를 쓴다 |
| 전환 도구 | `domain/cutover/index.ts`, `tables.ts:6-37`(지울 표 순서·남길 표), `docs/CUTOVER.md` | 업무 표를 FK 순서로 비우고 마스터는 남긴다 — 「가짜 한 달 지우고 다시」에 재사용 가치 | 1회용 표지(`already_cut_over` 거부, `index.ts:37`) + PLANT8 전환 전용. v2.0에서 Phase 8은 중단(PROJECT.md:94)이라 이 도구를 「초기화」로 바꿀지 결정이 필요 |
| 로컬 DB·서버 | `pnpm db:dev`(`scripts/dev-db.sh`, DB `erp`/`erp_test`), `pnpm dev`, `pnpm db:migrate`, `pnpm db:seed` | 로컬에서 전 흐름이 돈다 | — |

### 3.2 끼울 자리 (제안)

```
        ┌───────────────────────── 로컬 DB(erp) ─────────────────────────┐
 ①  pnpm db:migrate → pnpm db:seed (코어 시드 + 프리셋 "plant8-example"∣solo∣team)
 ②  scripts/fake-company.ts  (demo-data.ts 확장·이름 변경 후보)
        │  domain 함수만 호출(권한·게이트 그대로)
        │  결과: 사람 6~8 · 계정(로컬 .gitignore 파일에 이메일/임시 비밀번호) · 거래처 ·
        │         프로젝트 N · 견적 · 지출결의 제출까지 (한 달 날짜로 분산)
 ③  AI 직무 실행(직무 N명) ── /browse 로 로그인(직무별 계정) ── 화면으로만 조작
        │  CEO · 경영관리(재무) · 팀장 · PM · 시스템 관리자
 ④  기록: docs/trial/YYYY-MM-NN.md (직무별 막힘·재현·화면·기대) → 막힘은 /gsd-capture 로 todo
 ⑤  수정 → 같은 시나리오 재실행(②는 purge 후 재생성)
```

- **②는 도메인 호출, ③은 화면 조작으로 나눈다.** ②가 UI를 거치지 않으면 UI 막힘을 못 찾고, ③만 쓰면 사전 데이터 만들기가 한 달치 클릭이라 느리다. 시드는 「프로젝트·견적·마스터」까지, 에이전트는 「지출결의 작성·제출·승인·지급·정산」을 화면으로 한다.
- **웹 브라우징은 `/browse`만** 쓴다(`CLAUDE.md` §2·§4). `mcp__claude-in-chrome__*` 금지.
- **기록 위치:** `.planning/`은 수동 편집 금지(`CLAUDE.md` §2)이므로 실행 기록은 `docs/trial/`(새 폴더)에, 후속 작업은 GSD 명령(`/gsd-capture`·`/gsd-quick`)으로 올린다.
- **로컬 DB·로컬 서버로 한다.** CI=true 프로덕션 빌드 확인은 완료 판정 규칙이지 써 보기 조건이 아니다(`CLAUDE.md` §5). 다만 수정 PR의 완료 판정은 `CI=true`.
- **직무별 계정(예시 = 회사 모드):** 대표(`role-ceo`) · 경영관리 = 경영관리본부 소속 본부 책임자(`scripts/demo-data.ts:76-84` 주석이 이미 이 방식) · 팀장 · PM(`role-pm`, 화면 이름 「사원」) · 시스템 관리자. 이들의 정보 노출·자금 권한이 PLANT8 기본값 그대로면 §2.2 #4·#5 때문에 대표·재무 역할이 첫 시점에 막힌다. 이것이 의도된 첫 발견이어도 된다. 시나리오 준비 단계에서 어느 쪽으로 할지 정해 두자.

### 3.3 손익 구간 — 써 보기 계획이 먼저 받아야 할 사실

| 구간 | 있는가 | 근거 |
|------|--------|------|
| 프로젝트 등록·견적 줄·고객 승인·상태 전환 | 있음 | `scripts/demo-data.ts:317-345`가 같은 경로를 실행 |
| 지출결의 작성·제출·결재 4단·본인 승인 | 있음 | `domain/approvals/*`, `scripts/demo-data.ts:384-405` |
| 지급·증빙 검토·정산 결재 | 코드는 있음(`domain/payments`, `domain/evidence-reviews`, `domain/settlements`), 시드는 거기까지 안 감 | `domain/settlements/index.ts`(658줄) |
| 프로젝트 단순 수익 요약 | 있음(견적/발행액 기준 − 실행가) | `domain/projects/profit-summary.ts:12-15` |
| 세 층 손익(증빙 > 승인 > 견적, 팀 손익, 목표·인센티브) | **없음** — ROADMAP 9·10 미착수 | `.planning/ROADMAP.md:1505-1506`, `app/(app)/pnl/page.tsx:34`(빈 목록), `domain/settlements/dto.ts:5` 「손익 행은 없다」 |
| 정산 승인 순간 손익 스냅숏(CEO 리뷰 D3, PROJECT.md 168) | 없음(위와 같은 이유) | 같음 |

판단: 써 보기의 「손익」 구간을 **「지금 있는 프로젝트 수익 요약까지 돌리고 세 층 손익 부재를 막힘 1호로 기록」**으로 할지, **Phase 9의 최소 조각을 먼저 만들지** 사용자가 정해야 한다. 이 문서는 전자를 권한다(후자는 써 보기 전에 범위가 부푼다 — PROJECT.md:117 「또 너무 많이 만드는 것」).

---

## 4. (d) 새 것 vs 고칠 것 (명시)

### 4.1 새 컴포넌트

| 컴포넌트 | 위치 제안 | 역할 | 비고 |
|----------|-----------|------|------|
| 프리셋 레지스트리 + 적용 함수 | `domain/presets/`(`index.ts`, `plant8-example.ts`, `size-solo.ts`, `size-team.ts`, `size-company.ts`) | 프리셋 = 이름 키로 기술한 데이터(본부·팀·권한 셀·노출 셀·설정 값·코드 항목·알림 규칙·자금 본부·결재 단계). 적용 시 이름 → uuid를 풀어 **기존 도메인·리포지토리 함수**로 쓴다 | `domain/seed/fund-scope.ts:34-37`의 「이름으로 찾아 uuid를 심는」 방식을 일반화. 시드처럼 권한 판정을 거치지 않는 부트스트랩 경로(SYSTEM_VIEWER) |
| 프리셋 적용 CLI | `scripts/apply-preset.ts` + `pnpm db:preset` | `scripts/seed-master.ts`와 같은 모양 | Cloud Run Job 번들(`scripts/build-cli.mjs`)에도 넣을지는 나중 |
| 모드 전환(덮어쓰기) | `domain/presets/switch.ts` | diff 미리보기 → 확인 → 적용 → 행동 로그 | 처음 적용과 분리(§2.3). 처음에는 CLI만, 화면은 필요해질 때 |
| 가짜 회사 시나리오 시드 | `scripts/fake-company.ts`(`demo-data.ts`를 이어받거나 이름 변경) | §3.1의 모자란 5가지를 채움. 로그인 정보는 로컬 파일 | `[테스트] ` 접두어·purge 방식 재사용 |
| 써 보기 실행 지침·기록 틀 | `docs/trial/RUNBOOK.md`, `docs/trial/TEMPLATE.md` | 직무별 시나리오·로그인 방법·기록 양식 | 코드 아님 |
| 설정 키 몇 개 | `domain/settings/keys.ts` | `approval.fallback_role_id`(폴백 계급), 앱 표시 이름(또는 `print.company_name` 재사용), (후보) 승인 자동 통과 | **등록된 키는 서버가 읽어야 하고 테스트가 강제한다**(ROADMAP.md:157, `readBy` 필드 `registry.ts:52`) — 읽는 코드와 함께 넣을 것 |

### 4.2 고칠 컴포넌트

| 컴포넌트 | 변경 | 위험 경로? |
|----------|------|-----------|
| `domain/approvals/index.ts:84` 외 7곳 + `keys.ts:698,1047,1602` | `FALLBACK_ROLE_ID` 상수 → 설정 읽기(기본값 `role-ceo`로 현행 동작 유지) | 아니오(`domain/permissions/`가 아니다) |
| `domain/certs/review.ts:39`, `projects/members.ts:123`, `notify/kinds/approval-waiting.ts:81` | 「대표」 판정을 같은 설정(폴백 계급)이나 권한 셀로 | 아니오 |
| `domain/seed/index.ts`(ORG_SEED·코드표 소분류·기획본부 공개) · `seed/*.ts` 4개 | 코어 시드(계급·권한·노출·설정 기본값·구조 코드표)와 프리셋(이름 시드·바인딩)을 나눔. 코어 시드는 조직을 만들지 않는다 | 아니오 — 단 `domain/permissions/roles.ts`를 건드리면 **위험 경로**(`CLAUDE.md` §4 머지) |
| `domain/seed/role-defaults.ts` | 현행 표를 `plant8-example` 프리셋으로 이동. 코어는 시스템 관리자(전체)만 | 아니오 |
| 화면 문구 8파일(§1.2) | 앱 이름·회사명·담당 부서를 설정/환경에서 | 아니오 |
| `scripts/demo-data.ts` | 비밀번호 파일 출력, 결재·지급·정산 구간 확장, 한 달 날짜 분산, 이메일 도메인 | 아니오 |
| `test/e2e/global-setup.ts` 외 통합 setup 15파일 | `seedMasterData` 뒤에 `applyPreset("plant8-example")`를 호출해 **현행 147개 테스트가 그대로 돌게** 한다 | 아니오 |
| `ui/shell/role-menu.ts:54-59` | (후순위) 권한 없는 메뉴를 숨김 | 아니오 |
| `domain/cutover/*`, `docs/CUTOVER.md`, Phase 8 | 중단 표시. 지우지 않는다(요청 없는 삭제 금지). 초기화 도구로 전용할지 결정 | 아니오 |
| `docs/ARCHITECTURE.md` | 프리셋 계약 한 항목 추가. **300줄 상한이 테스트로 고정**돼 있고 지금 296줄(`docs/ARCHITECTURE.md:3`, `test/unit/docs-limits.test.ts`)이라 새 항목은 기존 항목을 줄여야 들어간다 | 아니오 |

### 4.3 데이터 흐름 변화

```
현재  마이그레이션(계급 5행) → seedMasterData(권한·노출·코드·설정·본부2·팀2·uuid 바인딩) → 사람 등록
이후  마이그레이션(계급 5행) → seedMasterData(코어: 권한·노출·코드·설정) → applyPreset(name)
                                                      │ 이름→uuid 풀기 · 본부·팀 · 자금 본부 · ③단 · 노출 · 알림 규칙
                                                      └─ "plant8-example" | "solo" | "team" | "company"
```

- DB 스키마 변경은 필요 없다(프리셋은 코드, 적용 결과는 기존 표). `db/migrations/`·`db/schema/`를 안 건드리면 위험 경로 PR을 피한다. 모드 이름을 기억하려면 설정 키 하나(`app.size_mode` 후보)면 된다.
- 결재선은 제출 때 고정되고 담당만 처리 시점에 다시 푼다(`docs/ARCHITECTURE.md` §4-9 (2)) — 모드를 바꿔도 이미 제출된 문서의 단계는 안 바뀐다. 전환 도구가 이 점을 화면·로그에 알려야 한다.

---

## 5. 권장 구현 순서

원칙: 사용자 결정 순서(써 보기 → PLANT8 분리 → 크기 조절 → 새 기능)를 지키되, **앞 단계가 뒷 단계의 전제를 깨지 않도록 한 것만 앞에 둔다.**

| 순서 | 일 | 이유(의존성) | 규모 |
|------|----|-------------|------|
| 0 | 써 보기 범위 결정 두 가지: 손익 구간을 어디까지로 할지(§3.3), 대표·재무 기본 권한을 시나리오 준비로 열지 막힘으로 둘지(§2.2 #4·#5) | 이 둘이 시나리오 길이를 정한다 | 결정 |
| 1 | `scripts/fake-company.ts` + 로그인 정보 파일 + `docs/trial/` 틀 | 써 보기의 전제. **현재 구조(PLANT8 예시 이름 그대로)에서 시작한다** — 분리가 먼저일 필요 없음 | 중 |
| 2 | 직무별 AI 실행 → 기록 → 막힘 수정 반복 | 완성 기준. 수정은 막힘별 `/gsd-quick`, 위험 경로는 별도 PR | 가변 |
| 3 | PLANT8 분리 ①: 화면 문구 8파일(§1.2) | 동작 변경 없음, 가장 눈에 띔, 독립 PR | 소 |
| 4 | PLANT8 분리 ②: 폴백 계급을 설정으로(`approval.fallback_role_id`) + 「대표」 판정 3곳 | **혼자 모드의 유일한 필수 코드 변경.** 기본값이 `role-ceo`라 기존 동작 불변 → 안전 | 소~중 |
| 5 | PLANT8 분리 ③: 시드 분할(코어 / `plant8-example` 프리셋) + 테스트 setup 15파일이 프리셋을 적용 | `domain/presets/`의 뼈대가 이때 생긴다. **테스트 147파일은 고치지 않는다** — 프리셋 적용으로 같은 DB가 만들어지는지로 증명 | 중~대 |
| 6 | 크기 조절 ①: `solo`·`team`·`company` 프리셋 3개를 데이터로 작성, 코어만 있는 빈 DB에서 각 모드 부팅 테스트 | 4·5 위에 얹는 데이터 작업 | 중 |
| 7 | 크기 조절 ②: 같은 가짜 회사 시나리오를 `solo`로 한 번 더 실행(시드 재사용) | 모드가 실제로 쓸 만한지 확인. 써 보기에서 안 보이던 막힘(§2.2 #2·#3·#9)이 여기서 나온다 | 소 |
| 8 | 크기 조절 ③(조건부): 승인 자동 통과·상단 메뉴 숨김 | **7에서 불편이 확인될 때만.** 승인 자동 통과는 결재 전이 계약(`ARCHITECTURE.md` §4-9 (3))을 건드려 설계 검토가 필요하다 | 중 |
| 9 | 새 기능 | 프리셋 레지스트리가 있으니 새 기능마다 「모드별 기본값」을 같이 정의하는 규칙을 둔다 | — |

**순서 근거**
- 3은 순서상 분리 뒤쪽이지만 의존성이 없어 써 보기 중 언제든 끼워도 된다(막힘 수정 PR과 파일이 안 겹침).
- 4를 5보다 앞에 둔 이유: 5는 15개 setup과 147개 테스트에 닿는 큰 변경이라 4를 먼저 넣어야 5의 회귀 범위가 좁다.
- 6~7을 8보다 앞에 둔 이유: 「승인 자동 통과」는 코드를 늘리는 쪽이다. 한 번 눌러 보고도 견딜 수 있으면 만들지 않는다(PROJECT.md:117).
- 위험 경로(`domain/permissions/`·`db/schema/`·`db/migrations/`·`.claude/`) 변경은 사용자 머지가 필요하니(`CLAUDE.md` §4 머지) 4·5에서 그쪽 파일이 필요하면 **별도 PR로 떼어** 나머지가 무인으로 흐르게 한다.

---

## 6. 패턴 · 안티패턴

### 따를 패턴
1. **이름으로 한 번 찾아 uuid로 박기(이미 있는 패턴).** `domain/seed/fund-scope.ts:28-37`. 프리셋 적용도 이 방식(이름 키 → uuid 설정)을 쓴다. 런타임 판정은 계속 uuid만 본다.
2. **도메인 함수로만 쓴다.** `scripts/demo-data.ts:12-19` 머리 주석이 정한 규칙(권한·게이트·번호·결재선 그대로). 프리셋도 SQL을 직접 쓰지 않는다. 단 부트스트랩이라 `can()`은 우회한다(`domain/seed/index.ts` 위 주석: 허용된 호출자는 CLI·테스트 setup뿐, 화면은 import 금지 — 같은 규칙을 프리셋에도).
3. **결정표 하나가 정의.** 결재 동작은 `route.ts`의 W1~W13 결정표가 유일한 정의다. 모드가 결재 동작을 바꾸려 하면 표를 고치지 않고 **입력(설정)만** 바꾸는 쪽을 먼저 본다.

### 피할 안티패턴
1. **`mode === "solo"` 분기를 코드에 흩뿌리기.** 결과가 `if (solo)` 수십 곳이 되고 테스트가 조합 폭발한다. 모드는 데이터(프리셋)이고 코드는 모드를 모른다.
2. **프리셋을 설정 JSON 내보내기로 때우기.** `exportSettings`는 `SETTING_DEFS` 키만 담는다(`domain/settings/export.ts:39-43`). 계급·권한 셀·노출 셀·본부·팀·코드 항목·알림 규칙·uuid 값 설정(`keys.ts:1413,1428` 등 5개)이 빠지고 uuid는 다른 DB에서 의미가 없다.
3. **분리하자고 147개 테스트를 고쳐 쓰기.** 시드 이름이 테스트에 박혀 있어도(`경영관리팀|기획1팀` 147파일) 프리셋으로 같은 DB를 만들면 통과한다. 이름을 지우는 것은 분리의 목적이 아니라 비용이다.
4. **기능을 끄려고 코드 삭제.** 이 프로젝트는 「켜고 끄는」 것이 목적이다(PROJECT.md:18). 혼자 모드에서 안 쓰는 기능은 프리셋에서 권한·알림·결재를 끄는 것이지 모듈을 지우는 것이 아니다.
5. **인프라 접두어(`plant8-`)까지 일괄 치환.** 배포 스크립트·복원 리허설 정규식·IAM이 얽혀 있어(§1.5) 얻는 것 없이 위험하다.

---

## 7. 확장 고려 (이 프로젝트에 맞게)

| 우려 | 혼자 | 팀(≈5) | 회사(≈30) |
|------|------|--------|-----------|
| 결재 단계 | 폴백 1(본인) | 1~2단 | 4단 + 정산 |
| 알림 | 대부분 끔 | 몇 개 | 17종 + tick |
| 인프라 | 로컬 또는 최소 Cloud Run | 동일 | 현행(Cloud Run + Cloud SQL, `min-instances=0`) |
| 첫 병목 | 없음 | 권한표 관리 비용 | 현행과 같음 |

모드 때문에 바뀌는 인프라는 없다. 성능보다 이식성·단순함이 기준이라는 PROJECT.md:144의 제약과 맞는다.

---

## 8. 통합 지점 요약

### 내부 경계

| 경계 | 변경 | 비고 |
|------|------|------|
| `domain/seed` ↔ `domain/presets`(신규) | 코어와 예시·모드를 가른다 | 둘 다 SYSTEM_VIEWER 부트스트랩 경로 |
| `domain/approvals` ↔ `domain/settings` | 폴백 계급을 설정으로 | 결재선 스냅숏 계약(§4-9 (4)): 설정은 트랜잭션 전에 읽는다 — 새 설정도 `prepareSubmission`에서 읽어야 한다(`index.ts:269-285`) |
| `domain/permissions` ↔ 프리셋 | 프리셋이 권한·노출 셀을 쓴다 | `matrix.ts`의 `PERMISSION_REQUIRES`(쓰기 칸은 같은 메뉴 보기 칸이 필요)를 지켜야 한다 — `fund-scope.ts:71-80`의 확인 로직을 재사용 |
| `scripts/` ↔ `test/` | `demo-data.ts`가 `test/integration`에서도 쓰인다(`demo-data.test.ts`, `cutover-demo-delete.test.ts:39,310`) | 이름·반환 모양을 바꾸면 이 두 테스트가 깨진다 — 새 파일로 확장하고 옛 파일은 두는 편이 안전 |

---

## 9. 확인하지 않은 것

- **실제 써 보기를 돌려 보지 않았다.** §2.2의 「부서지는 곳」은 코드 읽기로만 확인했다(결재 폴백·권한 기본값·노출 기본값). 화면에서 실제로 어떻게 보이는지, 어떤 메시지가 나오는지는 미확인.
- **통합·E2E·빌드·린트를 돌리지 않았다.** 테스트 건수는 grep 파일 수다(`test/`).
- **`domain/settlements/index.ts`·`domain/payments/*`·`domain/evidence-reviews/*` 내부를 읽지 않았다.** 존재와 시드가 거기까지 안 간다는 것만 확인. 정산 결재의 기안자·승인자 제약(예: 기안자 = 승인자 금지)은 미확인.
- **`ROADMAP.md` 진행 표와 코드가 어긋난다.** 표는 Phase 5 `0/15 Planned`·Phase 7 미착수(`.planning/ROADMAP.md:1501,1503`)인데 지출결의·지급·증빙 코드는 있다. 어느 쪽이 맞는지(표 갱신 지연인지) 확인하지 않았다 — 써 보기 시작 전에 `/gsd-progress`로 맞춰 둘 것.
- **`/admin/settings` 화면이 설정 키를 어떻게 묶어 보여 주는지, 권한표 화면의 대량 편집 가능 여부는 읽지 않았다.** 프리셋을 화면으로 적용할 때 필요한 UX는 이번 범위 밖.
- **GCP 배포 경로(`scripts/deploy.sh` 등)는 읽지 않았다.** 개인 소유로 옮길 때의 배포 문제(회사 GCP 전제, 조직 정책, 시크릿 위치)는 이 문서가 다루지 않는다. `lib/env.ts`의 `APP_ENV`·SMTP·GCS 변수가 로컬 단독 실행에 충분한지는 일부만 봤다.
- **Google 로그인·이메일 발송을 쓰는 모드는 확인하지 않았다.** `AUTH_PROVIDER` 전환(`lib/env.ts:59`)은 존재만 확인.
- **한국·원화 가정(§1.6)과 법적 제약은 판단하지 않았다.** 특히 PROJECT.md:133의 소유권 서술은 사용자 설명이며 이 문서는 법적 판단을 하지 않는다.
- **연차·구매 요청·리저브·외화·확인증이 프리셋에서 어떤 기본값을 가져야 하는지는 보지 않았다.** 프리셋 내용(§2.3 표)은 윤곽 제안이다.

## 10. 근거 (직접 읽은 파일)

`.planning/PROJECT.md` · `docs/ARCHITECTURE.md`(1-125, 196-222, 285-296) · `domain/seed/{index,fund-scope,approvals-leave,role-defaults}.ts` · `domain/approvals/{route,index}.ts` · `domain/permissions/{roles,can,fund-gate,fund-scope,last-admin,grant-ceiling,menus,info-items}.ts` · `domain/people/seat-rules.ts` · `domain/settings/{keys,export}.ts` · `domain/notify/{recipients,condition-kinds}.ts` · `db/schema/{auth,notifications}.ts`(발췌) · `ui/shell/role-menu.ts` · `app/layout.tsx` · `app/(app)/pnl/page.tsx` · `domain/projects/profit-summary.ts` · `scripts/{demo-data,seed-master,account-cli,dev-db}.ts` · `domain/auth/accounts.ts` · `domain/cutover/{index,tables}.ts` · `test/e2e/{fixtures,global-setup}.ts` · `playwright.config.ts`(머리) · `infra/names.sh` · `.planning/ROADMAP.md`(진행 표). 배경 노트(`/mnt/project-files/generalization-proposal/notes/B-org-perm.md` 등)는 줄 번호 확인 후에만 인용했다.
