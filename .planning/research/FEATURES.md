# Feature Research — v2.0 개인 ERP로 전환

**Domain:** 소규모 프로젝트·지출·손익 ERP (광고·행사 대행 출신, 혼자~수십 명 크기 조절형, 개인 소유·포트폴리오)
**Researched:** 2026-12-05
**Confidence:** MEDIUM (경쟁사 사실은 검색 결과 요약 수준 — 아래 「근거 등급」 참고. 우리 시스템 내부 사실은 PROJECT.md·ROADMAP.md·형제 분석 노트 기준)

이 문서는 v1.0 FEATURES.md를 덮어쓴 것이다(v1.0은 git 이력에 있음). 이미 만든 기능(프로젝트·견적 줄·지출결의·결재·카드·증빙·알림·연차·관리 콘솔)은 다시 조사하지 않았고, v2.0 네 범주(써 보기 · PLANT8 분리 · 크기 조절 · 새 기능)만 다룬다.

## 근거 등급과 한계 (먼저 읽을 것)

- 이번 조사에서 WebFetch는 모든 외부 호스트가 막혀 쓸 수 없었다(`getaddrinfo ENOTFOUND`). 모든 경쟁사 사실은 WebSearch 결과 요약에서 나왔고, 원문 페이지를 직접 읽어 확인하지 못했다.
- 등급: **[M]** = 공식 문서/지원 페이지가 검색에 나오고 둘 이상 결과가 일치 · **[L]** = 업체 홍보·블로그·포럼·단일 결과 · **[미확인]** = 찾지 못함(찾지 못함 ≠ 없음).
- 「다른 도구에 없다」는 주장은 전부 「검색에서 못 찾음」이다. 포트폴리오 문구로 쓸 때는 「없다」가 아니라 「흔하지 않다」로 쓸 것.
- 스팬딧·플렉스·이카운트·아마란스10은 가격·세부 기능 근거가 빈약하다(공식 페이지 미확인). 비교표의 해당 칸은 [L] 또는 [미확인].

---

## 범주 1. 써 보기 (Try-it-out)

가짜 회사 자료로 사용자 + AI 직무 역할이 한 달 흐름(프로젝트 → 지출 → 정산 → 손익)을 돌리고, 막힌 곳을 고치고, 기록을 남긴다. 공개 데모 없음.

### 업계 현황 (질문 b에 대한 답)

| 사실 | 근거 | 등급 |
|------|------|------|
| LLM 페르소나 에이전트가 실제 웹사이트를 돌며 사용성 시험을 대신하는 연구는 활발하다. UXAgent는 수천 개 페르소나를 만들고, 영상·행동 추적·추론 기록을 남기고, 재생(replay)과 에이전트 인터뷰 화면을 둔다. 그러나 평가는 UX 연구자 16명이 에이전트 20개 결과를 읽어 본 소규모 연구이고, 저자들도 「사람 참가자의 보완」이라고 한다 | https://arxiv.org/abs/2504.09407 | M |
| 페르소나 모의 사용성 시험은 「전문가 평가를 대체하지 않는 1차 선별 필터」로 설명되고, 에이전트가 실제 결함과 지어낸 제약을 혼동한다는 한계가 보고된다 | https://ceur-ws.org/Vol-4249/paper4.pdf | L |
| LLM 에이전트 탐색 테스트는 가짜 버그(환각) 비율이 높다. 보고된 버그 중 일부는 실행하지도 않은 동작에 대한 것이었다 | https://arxiv.org/abs/2412.08581 | L |
| 에이전트가 이상을 찾았을 때 그것이 앱 결함인지 에이전트의 환각인지 구별이 어렵다 | https://arxiv.org/html/2602.11724v1 | L |
| 자연어로 쓴 테스트를 LLM 에이전트가 실행하면 같은 테스트도 실행마다 달라질 수 있어 재현성이 문제다 | https://arxiv.org/html/2509.19136v2 | L |
| AI 클릭 행동은 사람과 어긋나고(human-AI behavioral misalignment), LLM 페르소나는 근거 없이 그럴듯한 의견을 지어내는 경향이 있다 | https://arxiv.org/pdf/2605.18302 · https://arxiv.org/pdf/2601.22288 | L |
| 에이전트가 120개 웹사이트에서 29개 사용성 문제를 찾았고 저자들이 재현 여부를 사람이 확인했다 — 「사람이 확인한 목록」이 신뢰의 단위 | https://arxiv.org/pdf/2509.05197v1 | L |
| 회사 업무 역할극형 벤치마크(Salesforce CRMArena-Pro: 합성 데이터 + 서비스 매니저/에이전트/분석가 페르소나, TheAgentCompany: 가상 회사 + 부분 점수)가 있다. 즉 「가짜 회사 + 직무 역할」은 확립된 방식이다. 다만 이들은 에이전트의 성능을 재는 것이지 소프트웨어의 완성을 인증하는 것이 아니다 | https://arxiv.org/html/2505.18878v1 · https://arxiv.org/html/2412.14161v3 | M |
| ERP용 합성 데이터 생성기가 있다(월말 5배·연말 10배 물량 배율, 마감 엔진, 벤포드 법칙 준수 주장). 단 한 프로젝트의 자기 문서 주장이고, 단일 합성 데이터셋 결과는 「내부 일관성」일 뿐 운영 검증이 아니라는 단서가 달려 있다 | https://ey-asu-rnd.github.io/SyntheticData · https://arxiv.org/abs/2607.09712 | L |

**기록이 믿을 만해지는 조건 (위 근거에서 도출한 설계 결론):**
1. AI의 판정(「잘 됐다」)을 통과 기준으로 쓰지 않는다. 통과 기준은 **AI 밖의 정답지**(독립 재계산·테스트·DB 불변식)다.
2. 모든 발견은 **증거 + 분류**를 가진다: 진짜 결함 / AI 환각·오해 / 명세 빈칸 / 사용성 마찰. 환각 비율을 숨기지 않고 적는다 — 이것이 기록의 신뢰도다.
3. 실행이 **재현 가능**해야 한다: 시드·모델 버전·역할 카드·행동 로그를 같이 보관한다.
4. 사용자가 표본을 직접 확인한 **일치율**을 적는다(위 연구들이 공통으로 요구하는 「사람 확인」).
5. 주장은 좁게: 「AI 역할 11명이 한 달 흐름을 돌려 N건을 찾았고, 사람이 M건을 확인했다」이지 「검증 완료」가 아니다.

### Table Stakes

| 기능 | 왜 필요한가 | 복잡도 | 기존 기능 의존성 / 메모 |
|------|-------------|--------|-------------------------|
| 결정적(seed) 가짜 회사 생성기 — 사람 10~15명·본부/팀·거래처·카드·프로젝트 8~12건(단계 분산: 수주중/진행/정산/완료/미수주)·견적 줄·외화 1건·리저브 1건 | 재현 가능한 한 달 자료. 같은 시드 = 같은 회사 | M | `domain/seed`, 마스터(Phase 3), `domain/money`(외화), 리저브(Phase 4). 실명·실제 PLANT8 숫자 사용 금지 |
| 직무 역할 카드: 대표 · 경영관리 · 본부 책임자 · 팀장 · 기획 PM · 시스템 관리자(+ 외부 인력은 확인증이 켜질 때만) — 목표, 볼 수 있는 화면, 하루 할 일, 모르는 것 | 「직무별로 돌린다」의 최소 단위. 역할 카드가 없으면 AI가 전지전능하게 행동한다 | S | 권한표·정보 노출표(Phase 3)에서 카드의 「볼 수 있는 것」을 자동 도출하면 불일치 방지 |
| 한 달 일정 스크립트(일 단위): 수주·견적·고객 승인 → 지출결의 → 결재 → 지급·증빙 → 카드 사용 → 마감 14시 → 정산 결재 → 손익 스냅샷 | 「한 달 치 흐름」의 정의. 월말 몰림·마감·공휴일을 넣어야 의미가 있다 | M | Phase 5~7(지출결의·지급·마감·공휴일) + **Phase 9(프로젝트 손익)** |
| 발견 기록부(finding log): ID · 역할 · 단계 · 기대/실제 · 심각도(막힘/중요/경미) · 분류(결함/AI오해/명세빈칸/마찰) · 증거(화면·DOM·행동 로그 ID) · 수정 커밋 · 회귀 테스트 | 「기록」이 이 마일스톤의 완성 기준 | S | `domain/action-log`의 행동 로그 ID를 증거로 연결 |
| 정답지(oracle): 시드 자료에서 손익·잔여 연차·리저브 잔액을 시스템과 별개 코드로 재계산해 화면 숫자와 대조 | AI 눈이 아니라 계산으로 판정. 핵심 가치(같은 숫자)와 직결 | M | `effectiveCost` 식, 설정(매출 기준·귀속). 재계산 코드가 시스템 코드를 import하면 무의미 — 독립 구현 |
| 종료 기준 문서화: 「막힘 0건 + 정답지 불일치 0건 + 열린 중요 결함 N건 이하」 | 「막힘 없이 끝냈다」를 검증 가능한 문장으로 | S | — |
| 수정 루프: 막힘 수정 → 같은 시드로 다시 돌려 통과 → 기록에 첫 실패와 최종 통과를 둘 다 남김 | 고친 사실이 보여야 포트폴리오 가치가 있다 | S | 기존 TDD·게이트 흐름(CLAUDE.md §4~5) 그대로 |

### Differentiators

| 기능 | 가치 | 복잡도 | 메모 |
|------|------|--------|------|
| 금지 동작 시험: 각 역할이 자기 권한 밖 화면·숫자·내보내기를 일부러 시도(기획 PM이 손익 드릴다운, 팀장이 타 팀 비용 등) | 「정보 노출」 원칙은 이 시스템의 핵심 약속. AI 역할극이 가장 잘 맞는 시험 | S~M | Phase 3 누수 스캔 테스트 생성기가 이미 있으므로, 역할극 결과와 대조하는 것이 새 가치 |
| 두 번째 달(새 시드) 회귀 실행: 첫 달 수정이 다른 데이터에서도 유지되는지 | 「한 번 맞춘 시연」과 「일반적으로 동작」을 구별 | S | 시드만 바꿔 같은 스크립트 재실행 |
| 사람 표본 확인 + 환각률 보고: AI 발견 중 무작위 표본을 사용자가 직접 확인하고 일치율을 기록 | 이 분야 연구들이 공통으로 지적한 약점을 정면으로 다룸 — 포트폴리오에서 신뢰도를 사는 부분 | S | 기록부에 「사람 확인」 열 하나 |
| 「설명 없이 다음 행동을 찾았는가」 관찰: AI 역할이 도움말 없이 막히는 지점을 마찰 후보로 수집 | 이 프로젝트의 UX 원칙(안내 문구 최소)과 맞음. 단 AI 막힘 ≠ 사람 막힘이므로 **후보**로만 분류 | S | 위 연구들 근거로 AI 행동은 사람 행동의 대리 지표가 못 됨 — 최종 판정은 사용자 |
| 한 달 실행의 재생 번들: 시드 + 역할 카드 + 모델 버전 + 행동 로그 내보내기 + 화면 증거 | 재현성(위 4번 근거). 포트폴리오 첨부물로도 쓰임 | M | 행동 로그 CSV/Excel 내보내기(Phase 3) 재사용 |

### Anti-Features

| 기능 | 요청 이유 | 문제 | 대안 |
|------|-----------|------|------|
| 공개 데모 사이트 | 보여 주기 쉬움 | 사용자 결정으로 범위 밖. 가짜 데이터라도 운영·악용·비용 부담 | 재생 번들 + 스크린샷 + 기록부로 포트폴리오 구성 |
| 에이전트에게 DB·API 직접 접근 주기 | 빠름, 안정적 | 화면·권한·서버 액션을 건너뛰어 「실제 흐름」 시험이 아니게 됨 | 브라우저(Playwright)로 UI를 통해서만 조작. 데이터 준비(시드)만 스크립트 |
| 수천 페르소나 대량 시뮬레이션(UXAgent식) | 있어 보임 | 10명 규모 시스템에 과잉, 환각 검토 부담만 폭증 | 직무 6~7개 × 한 달 |
| 실제 PLANT8 자료로 시험 | 현실적 | 개인정보·회사 자료, 분리 방향과 충돌 | 합성 자료만. 분포(금액대·건수)만 일반화해 참고 |
| 샘플 행에 `is_sample` 표식을 전 테이블에 추가 | 샘플 삭제 편함 | 스키마 40개 전반 변경, 설정·카운터·로그까지 섞임. Odoo는 데모 데이터를 한번 넣으면 못 지운다는 보고가 있다 [L] https://www.odoo.com/hi_IN/forum/help-1/demo-data-how-to-prevent-the-installation-or-remove-the-data-after-the-installation-178255 | 샘플 회사 = 별도 DB(시드 스크립트로 통째 생성·폐기) |
| 「AI가 검증 완료」식 주장 | 포트폴리오 문구 | 위 연구들이 입증 못 한 주장. 신뢰 하락 | 「N건 발견·M건 사람 확인·정답지 불일치 0」처럼 수치로 |

### 가장 큰 의존성 경고

한 달 흐름의 끝(손익·정산 스냅샷)은 **Phase 9(프로젝트 손익)**이다. 형제 분석에서 `domain/pnl`은 없고 `app/(app)/pnl`은 비어 있다고 보고했다(형제 노트 A §1, 이번에 직접 재확인하지 않음 — 다만 `ls domain`에 `pnl`이 없음은 이번에도 확인). 즉 「써 보기」를 마일스톤 첫 순서에 두면 손익이 없는 채 지출까지만 돌게 된다. 선택지: (a) 손익(Phase 9)을 써 보기 앞에 둔다 (b) 써 보기를 두 번 — 1차 지출·정산까지, 2차 손익 포함. 요구사항·로드맵 단계에서 결정할 것. 또 ROADMAP 체크박스(Phase 5~7 `[ ]`)와 코드(`domain/expenses`·`payments`·`settlements` 존재)·추적표의 불일치가 있어, 써 보기 1일차에 「실제로 어디까지 되는가」 확인이 필요하다(형제 노트 A: 원인 미확인).

---

## 범주 2. PLANT8 분리 (Detachment)

PLANT8 전용 규칙·이름을 「예시 설정」으로 옮기고 특정 회사 전제를 없앤다. **조사 방식:** 경쟁사 비교보다 이 코드의 현황이 핵심이라 형제 분석 노트(A·B·C)의 사실을 근거로 삼았다(이번에 코드를 다시 읽지는 않음).

### 현황 요약 (형제 노트 B·C·A 기준)

| 걸림돌 | 사실 | 분리 방향 |
|--------|------|-----------|
| 회사 하나 전제 | `company_id`/`tenant_id` 0건. 회사 1명 계급 자리잠금 `seat:company:`도 단일 회사 전제 (노트 B §5) | **다중 회사(멀티테넌시)는 만들지 않는다** — 한 배포 = 한 회사/한 사람 (아래 Anti-Features) |
| 계급·조직 시드 | 시드 계급 5종 id가 코드에 박힘(`role-ceo` 폴백, `COMPANY_SEAT_ROLE_IDS`), 조직 2단 고정(본부 ⊃ 팀) (노트 B 걸림돌 2·3) | 시드는 프리셋 파일로, 코드는 id가 아니라 「속성(대표 자리·결재 가능)」으로 판정 |
| 업무 이름 | 「경영관리본부」 판정은 설정 uuid지만 시드 이름·화면 문구·메뉴 라벨 약 45곳에 박힘 (노트 B 걸림돌 4) | 용어를 설정(용어 사전)으로. 형제 노트는 용어 일괄 교체 계층의 유무를 **미확인**으로 남김 |
| 업종 용어 | 「행사명」「PO 금액」, 상태 라벨(수주중/미수주), 소분류 시드(무대·시공·인쇄·제작·인력) (노트 A §2.1~2.2) | 코드표 시드 + 용어 사전을 프리셋으로 |
| 한국 고정값 | 신한 이체 양식, 홈택스 서식, KRW 정수·USD 2통화, Asia/Seoul·ko, 5만원 경품 상수, 근속 가산 연차식 (노트 C 요약) | **한국 회사 한정을 전제로 명시**하고 나라별 현지화는 하지 않는다 |
| 업종 전용 모듈 | 확인증(경품·주민번호), 리저브 대장, 견적 줄 종류 commission/adjustment/out_of_quote, 팀 비용 lost_bid (노트 A §5) | 선택 모듈(기본 꺼짐 가능)로 |
| 브랜딩 | 로그인 로고·제목·확인증 인쇄 등 약 6파일 (노트 B 걸림돌 7) | 회사 정보 설정 키(`print.company_*`는 이미 있음)로 통일 |

### Table Stakes

| 기능 | 왜 필요한가 | 복잡도 | 기존 기능 의존성 / 메모 |
|------|-------------|--------|-------------------------|
| **프리셋 번들**: 설정 JSON(이미 내보내기·가져오기 있음) + 코드표 시드 + 계급·조직 + 알림 규칙 + 커스텀 칸 정의 + 용어를 한 묶음으로 내보내기/가져오기 | 「PLANT8 = 예시 프리셋」이 성립하려면 프리셋이 코드가 아니라 데이터여야 한다 | M | `domain/settings/export.ts`(설정만 지원) 확장. 코드표·계급·조직은 현재 시드 코드에 있음 → 데이터화 |
| PLANT8 프리셋 = 예시로 수록, 기본값은 중립 프리셋 | 이직 후 새 회사에 PLANT8 문구가 새어 나오지 않게 | S | 회사명·로고·문서번호·결재선이 프리셋에서만 오게 |
| 하드코딩된 계급 id·「경영관리」 문구 제거(판정은 속성/설정 uuid, 문구는 용어 사전) | 분리의 실체. 문구 45곳은 테스트로 잔존 여부를 강제 가능 | M | 「화면 문구에 `경영관리본부` 등 시드 이름 리터럴 금지」 린트/메타 테스트 (Phase 3의 「설정 키 서버 읽음 테스트」와 같은 방식) |
| 업종 전용 모듈(확인증·경품·리저브·견적 줄 종류)을 켜고 끄는 스위치 | 일반 회사는 경품 확인증이 필요 없다. 주민번호 수집은 개인 소유 도구에 불필요한 부담 | S~M | 범주 3의 모듈 스위치와 같은 장치. 확인증 Phase 04.3·11은 미착수·플래그 꺼짐 상태 |
| 한국 전용 가정의 명시(통화·세법·서식·연차·공휴일)와 문서화 | 「어느 회사에도 가져간다」의 현실적 범위를 정직하게 | S | 분리 후에도 한국 회사 대상이라는 한 줄을 프로젝트 문서에 |
| 마스터 엑셀 일괄 가져오기(거래처·직원·코드표) | 새 회사 도입 첫날의 고통. 이카운트는 초기 설정(거래처·품목) 대행 서비스가 따로 있고 엑셀 준비를 요구한다 [L] https://kmong.com/gig/496020 | M | 견적·증빙 엑셀 가져오기가 이미 있음(`import-xlsx`, `evidence-import`) — 같은 패턴 재사용. PLANT8의 「데이터 이전 없음」 결정은 인트라넷 이전에 대한 것이라 충돌 아님 |

### Differentiators

| 기능 | 가치 | 복잡도 | 메모 |
|------|------|--------|------|
| 프리셋 미리보기·차이 보기(현재 설정 vs 프리셋) 후 적용 | 설정 수백 개를 한 번에 바꾸는 일의 공포를 줄임 | M | 이력형 설정(`effective_from`)과 충돌 규칙 필요 — 프리셋 적용은 「새 이력 행 추가」로 |
| 프리셋 3종 동봉: 중립 기본 / 소규모 대행사(PLANT8 파생) / 1인 사업자 | 포트폴리오 설명력(「같은 코어, 세 회사」). 범주 3과 결합 | S(프리셋 자체) | 프리셋 메커니즘이 선행 |

### Anti-Features

| 기능 | 요청 이유 | 문제 | 대안 |
|------|-----------|------|------|
| 멀티테넌시(`company_id` 전 스키마) | 「여러 회사에 쓴다」 | 스키마 40개·모든 쿼리·권한 투영 전반을 건드림. 이직할 때 쓰는 도구는 회사마다 **새 배포**면 충분. 260907의 63만 줄 실패를 반복할 위험 | 한 배포 = 한 회사. 이식은 프리셋 번들 + 환경 변수(이미 스크립트 한 번 배포) |
| 다국가 세무·다국어 | 어디서나 쓰게 | 세목 구조 4종·신한 이체·홈택스가 한국 고정. 번역·세법은 끝이 없음 | 한국 한정 명시. 문자열 외부화는 용어 사전 수준까지만 |
| 「업종별 템플릿 마켓」 | Odoo의 업종 패키지(Enterprise 필요 [L] https://apps.odoo.com/apps/modules/saas-18.4/base_industry_data)처럼 | 혼자 유지 불가 | 프리셋 3종 + 직접 가져오기 |
| 확인증(주민번호) 모듈을 v2.0에서 완성 | PLANT8 요구였음 | 개인정보 암호화·보존·파기·`/cso` 2회가 선행 조건. 개인 소유 도구에 법적 부담 | 코드는 두되 기본 꺼짐·미완성 모듈로 격리, v2.0 필수에서 제외(사용자 결정 필요) |
| 소유권·저작권 판단을 문서에 단정 | 마음의 평화 | PROJECT.md에도 「법적 판단 아님」으로 적혀 있음. 개발자가 단정할 영역 아님 | 사실관계 기록만 유지, 필요 시 전문가 확인 |

---

## 범주 3. 크기 조절 (Size Adjustment: 혼자 / 팀 / 회사 전체)

### 업계 현황 (질문 a에 대한 답)

| 도구 | 크기 조절 방식 | 근거 | 등급 |
|------|---------------|------|------|
| Odoo | 앱 단위 설치/삭제. **삭제하면 해당 앱 데이터도 삭제**되고 의존 앱(예: POS → Restaurant)도 같이 지워진다. 삭제 전 영향 앱 목록을 보여 주고, 복제 DB에서 먼저 시험하라고 권한다. 요금제는 「앱 1개 무료(사용자 무제한)」/ 표준 / 커스텀(다중 회사·Studio)이고 Studio를 켜거나 회사를 추가하면 자동으로 Custom 플랜으로 전환된다 | https://www.odoo.com/documentation/19.0/applications/general/apps_modules.html · https://www.odoo.com/pricing-plan | M |
| ERPNext | 사용자별 Module Profile(허용 모듈 묶음)은 있다. 사이트 전체에서 모듈을 끄는 기능은 v15에서 지원되지 않는다는 포럼 답변이 있고 공식 「Show/Hide Modules」 문서는 deprecated 표기 | https://docs.frappe.io/erpnext/v14/user/manual/en/module-profile · https://docs.frappe.io/erpnext/user/manual/en/show-hide-modules · https://discuss.frappe.io/t/hide-modules-globally/163201 | L (포럼 의존) |
| QuickBooks / Xero / Zoho Books | **요금제 단계로** 사용자 수·승인 기능을 막는다. QuickBooks는 Simple Start 1명·Essentials 3명이고 워크플로 맞춤은 Advanced(월 $275). Zoho는 맞춤 승인 워크플로가 상위 요금제에만. Xero는 사용자 무제한이나 기본 승인뿐 | https://blog.approvalmax.com/quickbooks-online-vs-xero (승인 부가 서비스 판매 업체 글 — 편향 가능) · https://www.zoho.com/books/pricing/pricing-comparison.html | L |
| Expensify | 개인용 무료 Submit 플랜(SmartScan 무제한)이 있고, 「자기 승인 방지」 옵션이 있어 혼자 쓰는 워크스페이스는 이 옵션이 꺼져 있어야 한다 | https://use.expensify.com/free-employee-plan · https://help.expensify.com/articles/new-expensify/expenses-&-payments/Approve-and-pay-expenses | M |
| Revolut Business | 맞춤 승인 프로세스는 Grow/Scale/Enterprise 요금제에서만 | https://help.revolut.com/business/help/team-member-management-and-spend-controls/approval-processes/card-expense-or-reimbursement-approval-processes/ | L |
| Toggl Work | 승인을 비용 분류별로 수동/자동 + 금액 임계값으로 설정 | https://community.toggl.com/t/team-approvals-how-to-review-and-automate-expense-approvals-in-toggl-work-admin-view/3174 | L |
| Pleo(블로그) | 소규모에서는 창업자가 모든 지출을 승인하다가 인원이 늘면 병목이 되어 승인 구조를 도입한다는 서술(기능이 아니라 조언) | https://blog.pleo.io/en/scaling-expense-approval-processes | L |
| 이카운트 | 데모에 샘플 데이터가 들어 있으나 회사·사용자별 기능 설정·권한 설정·화면 설정 변경과 데이터 일괄 삭제는 데모에서 제한. 월 약 4만 원 + 가입비 20만 원, 사용자 추가 비용 없음(경쟁사 블로그 인용) | https://ecount.com/us/ecount/trial/demo · https://blog.iquest.co.kr/entry/ERP%EC%B6%94%EC%B2%9C | L |
| 플렉스(flex, 한국) | Core HR 구독 위에 비용관리를 **별도 추가 구독**하는 구조. 비용 정책 유연 설정 | https://intercom.help/flex_team_document/ko/articles/11629702-flex-가격-정책-플렉스-성과관리-비용관리-core-hr-급여정산-등-구독-플랜에-어떤-기능이-포함되어있나요 · https://www.flex.one/ko/employee-expense-management | L |
| 비즈플레이 | 중소 25,000여 곳·중견/대기업 1,500여 곳 이용(2021년 자료). 규모별 요금·모듈 근거는 못 찾음 | (검색 결과 요약 — URL 없음) | L / [미확인] |

**종합:** 시장은 크기를 **가격표(좌석·플랜)**나 **앱 설치/삭제**로 조절한다. 「혼자 / 팀 / 회사」라는 이름 붙은 모드를 코어에 두고 같은 데이터를 유지한 채 승인·권한·알림을 접었다 펴는 방식은 검색에서 못 찾았다 [미확인]. 설치/삭제형(Odoo)은 **데이터를 잃는** 단점, 모듈 숨김형(ERPNext)은 **사이트 전체 비활성이 안 되는** 단점이 보고된다.

### Table Stakes

| 기능 | 왜 필요한가 | 복잡도 | 기존 기능 의존성 / 메모 |
|------|-------------|--------|-------------------------|
| 세 규모 = 설정 묶음(프리셋): 혼자(결재·계급·팀 손익·목표·인센티브 접힘) / 팀(결재 2단, 팀 손익) / 회사(4단 결재·본부·목표·인센티브·행동 로그) | 사용자 요구 그 자체. 새 엔진이 아니라 기존 설정 레지스트리의 값 묶음으로 구현해야 단순 | M | 설정 레지스트리·결재선 설정(Phase 3, 04.1)·권한표·정보 노출표·알림 규칙. 범주 2의 프리셋 메커니즘이 선행 |
| **끄기는 비파괴**: 기능을 꺼도 데이터는 남고 다시 켜면 돌아온다 | Odoo 삭제형의 약점을 피함. 혼자 → 팀 → 혼자 되돌림이 가능해야 「크기 조절」 | M | 메뉴 숨김 + 권한표 열 숨김 + 알림 규칙 비활성 + 결재 단계 건너뜀. 데이터 삭제 코드 경로 없음 |
| 모듈 스위치 레지스트리(메뉴·권한 열·노출 항목·알림 조건·결재 문서 종류가 한 키로 연결) | 스위치가 메뉴만 숨기고 서버가 허용하면 구멍(260907의 「설정 65개 중 서버가 읽는 것 6개」 문제) | M | Phase 3의 「화면 설정 키는 서버가 반드시 읽는다」 강제 테스트에 포함시키기. `domain/permissions/menus.ts` 메뉴 정본 |
| 혼자 모드의 결재 의미 정의: 결재선이 비면 어떻게 되는가 | 결재 기본 4단 + 빈 자리 건너뜀 + 자기 승인 건너뜀이 이미 있으나(Phase 5 계획), **모든 단계가 건너뛰어진 경우**의 상태·기록이 정의돼야 함 | S | 「자동 승인」으로 두되 행동 로그에 「자기 확인」으로 남김. 설계 결정 필요(아래 Pitfall) |
| 혼자 모드 첫 화면 단순화: 계급·권한·결재 개념이 사용자에게 안 보임 | 혼자 쓰는 사람에게 「권한표」는 소음. 기획 원칙(안내 문구 최소) | M | Phase 2 역할별 첫 화면. 계급 5종을 「나 하나」로 접는 표현 계층 |
| 마스터 엑셀 일괄 가져오기 | 범주 2와 동일 항목 — 시작 비용 | M | 위 참고 |

### Differentiators

| 기능 | 가치 | 복잡도 | 메모 |
|------|------|--------|------|
| **전환 미리보기·차단**: 규모를 바꾸기 전에 「메뉴 N개 숨김, 결재 단계 4→2, 진행 중 결재 3건은 구 결재선 유지, 알림 규칙 5개 비활성」을 보여 주고, 진행 중 문서와 충돌하면 먼저 처리하게 안내 | Odoo가 삭제 전에 영향 앱을 나열하는 것과 같은 발상을 **데이터 비파괴 모드 전환**에 적용(후자는 못 찾음 [미확인]). 「제출 시점 고정 결재선」(Phase 04.1)과 정합 | M | 제출 시점 결재선 고정 덕에 진행 중 문서 처리 규칙이 이미 단순 |
| 같은 데이터, 다른 시야: 팀 모드에서 혼자 모드로 돌아가도 이력은 보임 | 이직 후 소규모 시작 → 성장 시나리오 | S | 비파괴 원칙의 결과 |
| 규모별 시드(혼자/팀/회사)를 써 보기 시드와 공유 | 범주 1 회귀 시험을 세 규모로 돌리면 「크기 조절이 실제로 된다」는 증거 | S | 범주 1 시드 생성기에 규모 매개변수 |

### Anti-Features

| 기능 | 요청 이유 | 문제 | 대안 |
|------|-----------|------|------|
| 사용자 수/요금제 기반 기능 잠금 | 경쟁사가 그렇게 함 | 개인 소유 도구에 라이선스 개념이 없음. 구독·라이선스 없음이 프로젝트 제약 | 잠금이 아니라 사용자 선택 스위치 |
| 모듈 설치/삭제(데이터 삭제 동반) | Odoo식 | 되돌릴 수 없는 데이터 손실, 한 사람이 유지 불가 | 비파괴 접기 |
| 세 규모 외 세분화(5단계, 기능별 매트릭스를 규모 축으로 또 추가) | 정밀해 보임 | 권한표·정보 노출표가 이미 계급×메뉴×동작 격자 — 여기에 규모 축을 곱하면 설정 폭발 | 규모 = 프리셋 3개 + 개별 스위치 수정 허용 |
| 인원수로 자동 전환 | 편리해 보임 | 의도치 않은 결재 변화는 돈 흐름에 위험 | 추천 문구만(선택), 전환은 사람이 |
| 회사 간 데이터 합치기(혼자 → 새 회사 이전 시 데이터 병합) | 이직 시나리오 | 멀티테넌시·이전 변환 규칙의 지옥(인트라넷 이전이 접힌 이유와 동일) | 새 회사 = 새 배포 + 프리셋 + 마스터 엑셀 |

---

## 범주 4. 새 기능 (경쟁 도구에 흔하지 않은 것)

선정 기준: (1) 이 시스템에 **이미 있는 독특한 자산**에서 싸게 나온다(견적 줄 원장 + 「가장 굳은 값」 규칙 + 이력형 설정 + 정산 스냅샷 + 단일 규칙 게이트), (2) 「경영관리 전문가 + AI로 만드는 기획자」 포트폴리오에 맞다, (3) 혼자 + AI가 유지 가능, (4) 「또 너무 많이 만드는 것」 방지 — 2~3개만 고른다.

### 비교 기준: 경쟁 도구가 이미 하는 것 (겹치면 새 기능이 아님)

| 영역 | 이미 있는 것 | 근거 | 등급 |
|------|--------------|------|------|
| AI 정책 집행·영수증 매칭·자동 승인 | Ramp Policy Agent(자연어 경비 규정을 모든 거래에 적용, 낮은 위험은 자동 승인·나머지는 에스컬레이션, 근거 조항 인용·감사 기록, 상위 플랜) · Expensify Concierge/SmartScan/RuleBot · Odoo AI·OCR(크레딧 과금) · 비즈플레이(AI OCR + 컴플라이언스 엔진 + 자동승인/검토/반송, 규정 시간대 제한) | https://support.ramp.com/policy-agent-overview · https://ramp.com/blog/ramp-agents-announcement · https://use.expensify.com/blog/expensify-concierge-expense-tracking-ai-agent · https://erpresearch.com/erp/odoo/ai-features · https://zdnet.co.kr/view/?no=20260803110939 · https://www.etnews.com/20260813000072 | 성능 수치는 업체 주장 [L], 기능 존재는 M |
| 한국 접대·참석자 관리 | 스팬딧 앱 설명에 참석자 관리(누적 금액·회계연도, 김영란법 대응), 한도·알림, 카드·계좌 연동, 전자결재 | https://apps.apple.com/us/app/spendit/id1088699127 | L (오래된 앱 설명일 수 있음) |
| 규정 변경 모의 실행 | Ramp Policy Editor: 초안 상태에서 과거 거래 하나에 대해 현행 정책 vs 수정안 결과를 나란히 보여 줌 · Dynamics 365 Audit workbench: 기간 지정해 감사 규칙 시험 · Kount(사기 판정): 과거 주문 기간에 정책 세트를 재생 | https://support.ramp.com/policy-editor-chat-assistant-the-policy-agent · https://learn.microsoft.com/en-us/training/modules/set-up-configure-expense-management/evaluate-policies-audit-workbench · https://support.kount.com/hc/en-us/articles/45336644227092 | M / L |
| 규정 이력 | Ramp는 정책 변경 이력·복원이 없다고 안내(자체 기록 권고) | https://ramp.com/answers/expense-policies/admins-view-history-expense-policy | L |
| 에이전트 접근 | Odoo 공식 문서에 외부 AI 에이전트가 MCP로 접속하는 서버 설명(API 키가 사용자 권한에 묶임), 서드파티 모듈은 모든 호출 감사 로그 | https://www.odoo.com/documentation/master/applications/productivity/ai/mcp_server.html | M(공식 문서 존재) |
| 예산 vs 실적·마진 | Kantata(sold vs delivered 마진 차이), Scoro(예산 소진 차트), Productive(월간 예측 검토), Teamwork(마감 후 견적 마진 vs 실제 마진, 단계별 초과율을 다음 기준에 반영하라는 **조언**), Procore(건설: 확약 비용·예측 잔여·완료 시 추정 비용 열) | https://kantata.com/solutions/estimates-vs-actuals · https://www.teamwork.com/blog/forecast-project-profitability-before-work-starts/ · https://support.procore.com/faq/how-does-the-budget-forecast-report | L (업체 설명) |
| 변동 원인 설명 | Tellius·FloQast·Kognitos 등의 AI 변동 분석(가격/물량/믹스 분해, 드릴다운). 대부분 업체 블로그, 환각 경고도 같이 존재 | https://www.tellius.com/finance/variance-analysis-root-cause · https://help.floqast.com/hc/en-us/articles/27314318605083-Variance-AI-Assisted-Explanations | L |
| 한국 ERP의 AI | 더존 WEHAGO AI Edition(세무·회계·인사·경영 에이전트, 2026-05 출시 보도) — 프로젝트 원가·손익 AI는 못 찾음 | https://www.hankyung.com/article/202605211230P | L / 프로젝트 손익 부분 [미확인] |
| 감사 불변성 | Odoo: 전표 해시 체인·잠금일(Hard Lock는 되돌릴 수 없음) | https://www.odoo.com/documentation/saas-17.1/fr/applications/finance/accounting/reporting/data_inalterability.html | M |

**해석:** 「AI가 영수증을 읽고 규정을 적용한다」는 이미 평범하다. 흔하지 않은 곳은 AI가 아니라 **숫자의 굳기·기준 비교·견적 보정·규정 재생** 같은 **경영관리 로직**이다. 이 시스템의 약속(핵심 가치 = 모두 같은 숫자, 납득)에서 곧바로 나오는 것들이다.

### 후보 목록 (우선순위순)

| # | 기능 | 설명 | 흔하지 않음의 근거 | 복잡도 | 의존성 | 우선 |
|---|------|------|-------------------|--------|--------|------|
| N1 | **숫자 굳기(firmness) 표시** | 프로젝트·팀 손익의 각 숫자에 「증빙 확정 62% · 승인 25% · 예상 13%」처럼 구성 비율 + 「계산 불가」 줄 수를 표시. 이미 `effectiveCost`가 줄마다 증빙 > 승인액 > 실행가 중 하나를 고르므로 비율 집계만 추가 | Procore류는 확약/예측 열을 나눠 보이지만 건설 예산용이고 [L], 한국 SMB 경비·ERP 도구에서 손익의 굳기 비율을 표시하는 것은 못 찾음 [미확인] | S | **Phase 9 손익**(`effectiveCost` 단일 식), 정보 노출표(굳기 비율은 결과 숫자 성격 → 기획본부 노출 가능 항목으로 분리) | **P1** |
| N2 | **매출 기준·귀속 기준 나란히 보기** | 같은 프로젝트의 손익을 발행액/계약금액/입금액 × 발행일/종료일/입금일 조합으로 한 화면에 비교. 설정 선택이 숫자를 얼마나 바꾸는지 보여 줘 기획본부·경영관리 이견을 숫자로 해소 | 못 찾음 [미확인]. 보통 도구는 하나의 기준을 고정하거나 설정하게만 한다 | S~M | Phase 9 설정 두 개, 연간 목표 귀속(Phase 10) | **P1** (N1과 묶어 「손익 신뢰 계층」) |
| N3 | **규정 재생(policy replay)** | 결재선·증빙 필수·지급일·마감 시각 같은 설정을 바꾸기 전에 지난 달 문서에 새 설정을 다시 적용해 「통과→막힘 / 결재선 변화 / 지급일 변화」 목록을 보여 줌. 변경은 이력형 설정(`effective_from`)이라 과거 설정과 새 설정을 둘 다 계산 가능 | Ramp는 **거래 1건** 모의, Dynamics는 감사 규칙 기간 시험 — 즉 완전히 새롭지는 않다(부분 선례 있음). **한국 SMB 도구에서는 못 찾음** [미확인]. 그리고 이것은 크기 조절(범주 3) 전환 미리보기와 같은 엔진이라 재사용 이득이 큼 | M~L | 단일 규칙 게이트 `domain/rules/gate.ts`, 이력형 설정, 결재 모듈(제출 시점 고정 결재선), 행동 로그 | **P1~P2** (써 보기 회귀 시험과 크기 전환 미리보기를 겸함) |
| N4 | **마진 변동 브리지** | 두 시점(견적 차수 간, 또는 정산 스냅샷 vs 현재)의 프로젝트 마진 변화를 원인별로 분해: 줄 추가/삭제, 실행가 초과, 환율, 견적 차수 변경, 리저브 충당. AI 없이 **결정적 분해**로 시작(LLM 문장 요약은 선택) | AI 변동 분석은 GL·제품 믹스 중심 업체 도구에 있음 [L]. **견적 줄 단위 프로젝트 마진 분해는 못 찾음** [미확인]. 모든 줄이 원장에 근거를 가진 이 시스템이라 정확히 분해 가능 | M | Phase 9 손익, 정산 스냅샷, 견적 차수·줄 이력, `domain/money` 환율 | P2 |
| N5 | **견적 보정(quote calibration)** | 닫힌 프로젝트의 실행가(예상) vs 확정 비용을 소분류·거래처별로 쌓아, 견적 줄 입력 때 「이 소분류 실행가는 과거 평균 +x% 초과」를 한 줄로 알림 | Teamwork는 「초과율을 다음 기준에 반영하라」고 **조언**만 하고, Kantata는 시간 기반 PSA의 sold vs delivered 마진 [L]. 줄 단위 행사 대행 견적 보정은 못 찾음 [미확인] | M | **실데이터 필요** — 가짜 한 달 자료로는 통계가 의미 없음(시연용 합성 효과만 보임 → 정직하게 「합성 데이터 시연」 표시). Phase 9·정산 스냅샷, 코드표 분류 | P2 (데이터 쌓인 뒤) |
| N6 | **에이전트 접근 계층(읽기 우선)** | 사용자 권한에 묶인 토큰으로 외부 AI(예: Claude)가 「내 차례」「이 프로젝트 마진」을 **조회**하고 지출결의 **초안**을 만들되 제출·승인은 사람이 한다. 행동 로그에 행위자 = 에이전트 표시 | Odoo가 공식 MCP 서버 문서를 두고 있어 [M] 완전히 새롭진 않으나, 한국 SMB 도구에서 못 찾음 [미확인]. 「AI로 제품을 만드는 기획자」 포트폴리오에 맞음 | M~L | 현재 외부 공개 API 없음(형제 노트 C §10) — 새 공격면. `/cso` 필수, 인증·권한은 위험 경로(사용자가 직접 머지). `domain/permissions` can/visible/scopeFor 재사용 | P2 (써 보기 이후, 조회 전용부터) |
| N7 | **월 마감 팩** | 월말에 경영관리용 한 장: 증빙 누락·미결 결재·미매칭 카드·마감 시각 위반·굳기 비율·전월 대비 변동(N4). 결정적 목록이 본체, LLM 서술은 선택 | AI 마감 도구는 GL 대사 중심 업체 도구에 있음 [L]. 프로젝트·지출 단위 마감 팩은 못 찾음 [미확인] | M | Phase 6·7(마감·알림), N1·N4 | P2~P3 |
| N8 | **혼자용 자기 확인 쿨링오프**(다음 날 어제 지출 재확인) | 자기 승인만 있는 혼자 모드에서 「내가 승인한 건」을 다음 날 한 번 더 보게 함 | 못 찾음 [미확인]. 단 가치는 추측 | S | 혼자 모드, 알림 | P3 (실험) |

**권고:** v2.0에서는 **N1 + N2(묶음) + N3**까지만. N3은 범주 3의 전환 미리보기와 엔진을 공유하므로 따로 만드는 비용이 작고, 범주 1(써 보기)의 두 번째 달 회귀와도 맞는다. N4~N7은 써 보기에서 실제로 아픈 곳이 드러난 뒤 고른다(마일스톤 순서 「써 봐야 줄이고 더할 것이 보인다」와 일치).

### Anti-Features (새 기능 범주)

| 기능 | 요청 이유 | 문제 | 대안 |
|------|-----------|------|------|
| 범용 AI 챗봇(「뭐든 물어보세요」) | 요즘 유행, 업체들이 다 함 | 환각 위험(변동 설명 도구들도 오류 경고를 단다 [L] https://www.lowcode.agency/blog/ai-financial-report-writing), 정보 노출 원칙(역할별 숫자 제한)을 우회할 위험 | N6처럼 권한에 묶인 조회 + 결정적 계산이 근거 |
| 영수증 OCR 자동 입력 | Expensify·Ramp·비즈플레이·스팬딧이 다 함 | 이미 REQUIREMENTS에서 범위 밖(OCR). 경쟁이 가장 치열해 차별화 불가, 크레딧/비용 발생 | 증빙 첨부 + 결재 게이트 유지 |
| 개인별 규정 준수 점수·순위 | 「습관 만들기」 | 행동 로그가 인사평가 참고용이라 처벌·낙인으로 변질 | 「다음 할 일 한 곳」과 마감 알림(이미 있음) |
| AI가 결재를 대신 판단해 자동 승인 | Ramp 등이 함 | 사람 책임·돈 이동. 이 시스템은 결재 통과 없이 지급 불가가 핵심 규칙 | AI는 초안·조회만, 승인은 사람 |
| 은행·카드 자동 연동/마이데이터 | 한국 업체(비즈플레이 등)가 함 | 외부 계약·비용·보안, 개인 소유 도구에 비현실 | 카드 사용 수기 등록 유지 |
| 실시간 환율·세금계산서 API | 편해 보임 | 이미 범위 밖(외부 의존·비용) | 수기 + 설정 기본값 |
| 해시 체인 불변 장부(Odoo식) | 감사 신뢰 | 회계 원장이 아님(위하고 담당). 과잉 | 정산 스냅샷 + 행동 로그로 충분 |

---

## Feature Dependencies

```
[Phase 9 프로젝트 손익 (effectiveCost, 매출 기준·귀속 설정, 정산 스냅샷)]  <- 미착수(domain/pnl 없음)
    ├──required by──> 써 보기: 한 달 흐름의 끝(손익·정산) + 정답지(oracle)
    ├──required by──> N1 굳기 표시, N2 기준 나란히 보기, N4 마진 브리지, N5 견적 보정, N7 마감 팩
    └──Phase 10(팀 손익·목표·인센티브) ──required by──> 크기 조절의 「팀/회사」 스위치 대상

[프리셋 번들 (설정·코드표·계급·조직·알림·커스텀 칸·용어)]  <- PLANT8 분리의 중심
    ├──required by──> 크기 조절(세 규모 = 프리셋)
    ├──required by──> 써 보기 시드(회사 유형별 시드)
    └──requires──> 하드코딩된 계급 id·시드 문구 제거 (분리의 선행 작업)

[모듈 스위치 레지스트리 (메뉴·권한 열·노출 항목·알림·결재 문서 종류)]
    ├──required by──> 크기 조절(비파괴 접기)
    ├──required by──> 업종 전용 모듈 격리(확인증·리저브·견적 줄 종류)
    └──requires──> 「화면 설정 키는 서버가 읽는다」 강제 테스트(Phase 3)

[규칙 게이트 domain/rules/gate.ts + 이력형 설정]
    └──required by──> N3 규정 재생 ──shared engine──> 크기 전환 미리보기

[써 보기 시드 + 정답지] ──feeds──> N3 회귀(두 번째 달), 크기 조절 회귀(세 규모)
[N6 에이전트 접근] ──conflicts-with──> 써 보기 「UI로만 조작」 원칙 (N6가 있으면 쓸 수 있으나 써 보기 기본은 UI)
[멀티테넌시] ──conflicts──> 「작고 깨끗하게」(범위 폭발) — 하지 않음
```

### Dependency Notes

- **Phase 9가 병목:** 써 보기의 완성 기준(한 달 흐름 끝)과 새 기능 N1·N2·N4·N5·N7이 전부 손익에 기댄다. 로드맵에서 손익을 써 보기 앞에 두거나 써 보기를 두 번 나누는 결정이 필요하다.
- **프리셋이 크기 조절의 선행:** 세 규모를 「설정 묶음」으로 구현하려면 코드표·계급·조직 시드가 먼저 데이터(프리셋)여야 한다. 사용자가 정한 순서(써 보기 → PLANT8 분리 → 크기 조절 → 새 기능)와 일치한다.
- **써 보기는 분리 전·후 둘 다 의미가 있다:** 분리 전에 돌리면 현재 상태의 막힘을 찾고, 분리·크기 조절 뒤 같은 스크립트를 세 규모로 다시 돌리면 회귀 시험이 된다 — 시드·역할 카드를 처음부터 재사용 가능하게 만들 것.
- **인증·권한·API 변경은 위험 경로:** N6(에이전트 접근)은 `/cso`와 사용자 직접 머지 대상이 된다(CLAUDE.md §4 머지).

## MVP Definition

### v2.0에 넣을 것 (Launch With)

- [ ] 써 보기: 시드 생성기 + 직무 역할 카드 + 한 달 스크립트 + 발견 기록부 + 정답지 + 종료 기준 — 마일스톤 완성 기준 그 자체
- [ ] PLANT8 분리: 프리셋 번들(설정+코드표+계급+조직+알림+용어) + PLANT8를 예시 프리셋으로 + 하드코딩 계급 id·시드 문구 제거 + 업종 전용 모듈 스위치
- [ ] 크기 조절: 혼자/팀/회사 프리셋 + 비파괴 접기 + 혼자 모드 결재 정의 + 전환 미리보기
- [ ] 새 기능: N1 굳기 + N2 기준 나란히 보기 (+ N3 규정 재생, 크기 전환 미리보기 엔진을 재사용할 때)

### 써 본 뒤 추가 (v2.x)

- [ ] N4 마진 브리지 — 써 보기에서 「마진이 왜 이렇게 변했나」 질문이 반복되면
- [ ] N5 견적 보정 — 실제 닫힌 프로젝트가 충분히 쌓이면
- [ ] N7 마감 팩 — 마감 점검이 수작업으로 아프면
- [ ] N6 에이전트 접근 — 조회 전용부터, `/cso` 통과 후

### 미룰 것 (Future)

- [ ] N8 쿨링오프 — 가치가 추측이라 실험으로만
- [ ] 확인증(주민번호) 모듈 완성 — 개인정보 부담, 기본 꺼짐으로 격리하고 필요가 생기면

## Feature Prioritization Matrix

| 기능 | 사용자 가치 | 구현 비용 | 우선 |
|------|-------------|-----------|------|
| 시드 생성기 + 역할 카드 + 발견 기록부 + 정답지 | HIGH | MEDIUM | P1 |
| 프리셋 번들 + 하드코딩 제거 | HIGH | MEDIUM | P1 |
| 모듈 스위치 레지스트리 + 비파괴 접기 | HIGH | MEDIUM | P1 |
| 혼자 모드 결재 정의·첫 화면 단순화 | HIGH | LOW~MEDIUM | P1 |
| 마스터 엑셀 가져오기 | MEDIUM | MEDIUM | P2 |
| 전환 미리보기·차단 | MEDIUM | MEDIUM | P2 |
| N1 굳기 + N2 기준 나란히 | HIGH | LOW | P1 |
| N3 규정 재생 | MEDIUM~HIGH | MEDIUM~HIGH | P2 |
| 사람 표본 확인 + 환각률 보고 | HIGH(포트폴리오) | LOW | P1 |
| N4 마진 브리지 | MEDIUM | MEDIUM | P2 |
| N5 견적 보정 | MEDIUM | MEDIUM | P3 (데이터 의존) |
| N6 에이전트 접근 | MEDIUM | MEDIUM~HIGH | P3 (보안 선행) |
| N7 마감 팩 | MEDIUM | MEDIUM | P3 |
| N8 쿨링오프 | LOW | LOW | P3 |

**Priority key:** P1 = 이 마일스톤 필수 · P2 = 가능하면 · P3 = 후속

## Competitor Feature Analysis

| 기능 | Odoo / ERPNext | Ramp / Expensify | 한국 도구(비즈플레이·스팬딧·플렉스·이카운트·아마란스) | 우리 방식 |
|------|----------------|------------------|----------------------------------------------------|-----------|
| 크기 조절 | 앱 설치/삭제(데이터 삭제), 사용자별 모듈 프로필, 요금제로 앱·회사 수 제한 | 요금제 단계 · 자기 승인 방지 옵션 | 모듈 추가 구독(flex), 이카운트는 단일 요금 + 초기 설정 대행 [L] | 세 규모 프리셋 + 비파괴 접기 + 전환 미리보기 |
| 규정 집행 | 승인 규칙·AI 모듈 | Policy Agent·Concierge·RuleBot, 자동 승인 | OCR + 컴플라이언스 엔진 + 자동승인/반송(비즈플레이), 참석자·한도 관리(스팬딧) | 결정적 규칙 게이트 + 결재 필수. AI 자동 승인 안 함 |
| 규정 변경 시험 | 미확인 | Ramp: 거래 1건 모의 | 미확인 | N3: 지난 달 전체 재생 |
| 손익 신뢰도 | 프로젝트 원가·마진 보고 | 해당 없음 | 아마란스 프로젝트 원가 근거 못 찾음 | N1 굳기 + N2 기준 비교 + 드릴다운 |
| 에이전트 접근 | MCP 서버(공식 문서) | 자체 에이전트(폐쇄) | 더존 AI 에이전트(폐쇄) | N6: 권한에 묶인 조회, 사람이 제출 |
| 업종 설정 이식 | Industry 모듈(Enterprise) | 해당 없음 | 이카운트 초기 설정 대행(유료) | 프리셋 번들 + 마스터 엑셀 |
| 데모/샘플 | 데모 데이터(삭제 불가 보고) | 해당 없음 | 이카운트 공용 데모(설정 변경 제한) | 시드 스크립트 + 별도 DB, 공개 안 함 |

## Sources

**Odoo / ERPNext**
- https://www.odoo.com/documentation/19.0/applications/general/apps_modules.html — 앱 설치·삭제 (M)
- https://www.odoo.com/pricing-plan · https://www.g2.com/products/odoo-odoo-erp/pricing — 요금제 구조 (M/L, 가격은 지역·시점별로 다름)
- https://www.odoo.com/documentation/master/applications/productivity/ai/mcp_server.html — MCP 서버 (M)
- https://www.odoo.com/app/artificial-intelligence · https://erpresearch.com/erp/odoo/ai-features — AI 기능·OCR 크레딧 (L)
- https://www.odoo.com/documentation/saas-17.1/fr/applications/finance/accounting/reporting/data_inalterability.html — 해시 체인·잠금일 (M)
- https://www.odoo.com/hi_IN/forum/help-1/demo-data-how-to-prevent-the-installation-or-remove-the-data-after-the-installation-178255 · https://apps.odoo.com/apps/modules/saas-18.4/base_industry_data — 데모 데이터·업종 모듈 (L)
- https://docs.frappe.io/erpnext/v14/user/manual/en/module-profile · https://docs.frappe.io/erpnext/user/manual/en/show-hide-modules · https://discuss.frappe.io/t/hide-modules-globally/163201 — ERPNext 모듈 (M/L)

**경비·재무 도구**
- https://support.ramp.com/policy-agent-overview · https://support.ramp.com/policy-editor-chat-assistant-the-policy-agent · https://ramp.com/blog/ramp-agents-announcement · https://ramp.com/answers/expense-policies/admins-view-history-expense-policy (M, 성능 수치는 L)
- https://use.expensify.com/blog/expensify-concierge-expense-tracking-ai-agent · https://use.expensify.com/free-employee-plan · https://help.expensify.com/articles/new-expensify/expenses-&-payments/Approve-and-pay-expenses (M)
- https://blog.pleo.io/en/scaling-expense-approval-processes · https://community.toggl.com/t/team-approvals-how-to-review-and-automate-expense-approvals-in-toggl-work-admin-view/3174 · https://help.revolut.com/business/help/team-member-management-and-spend-controls/approval-processes/card-expense-or-reimbursement-approval-processes/ (L)
- https://blog.approvalmax.com/quickbooks-online-vs-xero · https://www.zoho.com/books/pricing/pricing-comparison.html (L)
- https://learn.microsoft.com/en-us/training/modules/set-up-configure-expense-management/evaluate-policies-audit-workbench · https://support.kount.com/hc/en-us/articles/45336644227092 (규정 모의 선례, M/L)
- https://support.procore.com/faq/how-does-the-budget-forecast-report (확약·예측 열, M)
- https://kantata.com/solutions/estimates-vs-actuals · https://www.teamwork.com/blog/forecast-project-profitability-before-work-starts/ · https://www.teamwork.com/blog/project-profitability-variance-analysis/ · https://productive.io/blog/budget-forecasting/ (L)
- https://www.tellius.com/finance/variance-analysis-root-cause · https://help.floqast.com/hc/en-us/articles/27314318605083-Variance-AI-Assisted-Explanations · https://www.lowcode.agency/blog/ai-financial-report-writing (L)

**한국 도구**
- https://zdnet.co.kr/view/?no=20260803110939 · https://www.etnews.com/20260813000072 — 비즈플레이 AI 경비 (보도, L)
- https://apps.apple.com/us/app/spendit/id1088699127 — 스팬딧(스팬딧 표기 '스팬딧') 앱 설명 (L)
- https://intercom.help/flex_team_document/ko/articles/11629702-flex-가격-정책-플렉스-성과관리-비용관리-core-hr-급여정산-등-구독-플랜에-어떤-기능이-포함되어있나요 · https://www.flex.one/ko/employee-expense-management — flex 비용관리 (L)
- https://ecount.com/us/ecount/trial/demo · https://blog.iquest.co.kr/entry/ERP%EC%B6%94%EC%B2%9C · https://kmong.com/gig/496020 — 이카운트(경쟁사 블로그·외주 글 포함, L)
- https://www.hankyung.com/article/202605211230P · https://www.ddaily.co.kr/page/view/2025052817192125366 — 더존 WEHAGO AI (L)

**AI 페르소나·합성 사용자 시험**
- https://arxiv.org/abs/2504.09407 (UXAgent) · https://ceur-ws.org/Vol-4249/paper4.pdf · https://arxiv.org/abs/2412.08581 · https://arxiv.org/html/2602.11724v1 · https://arxiv.org/html/2509.19136v2 · https://arxiv.org/pdf/2509.05197v1 · https://arxiv.org/pdf/2605.18302 · https://arxiv.org/pdf/2601.22288 (L, 대부분 프리프린트)
- https://arxiv.org/html/2505.18878v1 (CRMArena-Pro) · https://arxiv.org/html/2412.14161v3 (TheAgentCompany) (M)
- https://ey-asu-rnd.github.io/SyntheticData · https://arxiv.org/abs/2607.09712 (합성 ERP 데이터, L)

**내부 근거:** `/home/user/ERP_PLANT8_260917/.planning/PROJECT.md`, `.planning/ROADMAP.md`, `.planning/STATE.md`, `/mnt/project-files/generalization-proposal/notes/{A-domain,B-org-perm,C-money-infra}.md`(형제 분석; 이번에 코드는 재확인하지 않고 `ls domain`으로 `pnl` 부재만 확인)

---
*Feature research for: v2.0 개인 ERP로 전환 (써 보기 · PLANT8 분리 · 크기 조절 · 새 기능)*
*Researched: 2026-12-05*
