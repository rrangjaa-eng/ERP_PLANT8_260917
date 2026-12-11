import "@/app/(app)/document-kinds";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import { requireSession } from "@/lib/viewer";
import { roleMenu } from "@/ui/shell/role-menu";
import { Shell } from "@/ui/shell/Shell";
import { UnreadCountProvider } from "@/ui/shell/unread-count";
import { can } from "@/domain/permissions/can";
import { visible } from "@/domain/permissions/visible";
import { MENUS } from "@/domain/permissions/menus";
import { withCertMenusGated } from "@/domain/certs/feature";
import { pnlAccess } from "@/domain/pnl/access";
import { countMyUnread } from "@/domain/notify/inbox";
import { countNextTurnItemsForRequest } from "@/app/(app)/next-turn-request";
import { refreshUnreadCountAction } from "@/app/(app)/notifications/actions";
import { log } from "@/lib/log";

// 05-13 D3 — 모든 앱 화면 첫 로드가 받는 Pretendard 동적 서브셋(자주 쓰는 한글 음절 조각 83~91, 실측 9개 ≈ 230KB)을 문서와 함께
// 미리 받는다. 글꼴 요청은 글자가 처음 그려질 때 시작해 서버 렌더 본문 뒤에 도착하면 대체 글꼴 → Pretendard 교체로 줄바꿈이 바뀌어
// 아래가 움직였다(폰 320 `/projects/[id]` CLS 0.225). 같은 파일을 어차피 받으므로 전송량은 같고 시작만 앞선다.
const PRETENDARD_COMMON_SUBSETS = [83, 84, 85, 86, 87, 88, 89, 90, 91] as const;

// 인증 화면 공통 셸 삽입 지점(D-23). 로그인 화면(app/(auth)/login)은 이 라우트
// 그룹 밖이라 셸에 감싸이지 않는다(§6-7 — 셸 없는 유일한 화면). 루트 레이아웃이
// 아니라 이 레이아웃에 셸을 넣는 이유가 그것이다.
//
// requireSession()을 여기서 부르는 이유: Shell의 userName·역할 매핑 계산에
// 세션이 반드시 필요하다 — 미인증이면 /login으로 보낸다(각 페이지의 자체 인증
// 검사는 그대로 둔다. 예: app/(app)/admin/system-status/page.tsx의 접근 제어
// 세 줄은 이 레이아웃과 무관하게 손대지 않는다).
//
// D-36(03-02): roleMenu는 domain을 import할 수 없으므로(ui 경계) 메뉴별 보기
// 판정을 여기서 미리 계산해 계산된 데이터(allowedMenus)로 넘긴다. MENUS 수만큼
// can() 호출이 생기지만 전부 같은 계급의 권한표 행을 읽는다 — 사용자 10~30명
// 사내 시스템이라 개별 호출을 최적화하지 않는다(03-02-PLAN.md ⑤).
export default async function AppLayout({ children }: { children: ReactNode }) {
  for (const subset of PRETENDARD_COMMON_SUBSETS) {
    preload(`/fonts/pretendard/woff2-dynamic-subset/PretendardVariable.subset.${subset}.woff2`, {
      as: "font",
      type: "font/woff2",
      crossOrigin: "anonymous",
    });
  }
  const { viewer, user } = await requireSession();

  const visibleMenus = await Promise.all(
    MENUS.map(async (menu) => ((await can(viewer, menu.key, "view")) ? menu.key : null)),
  );
  const allowedMenus = visibleMenus.filter((key): key is string => key !== null);

  const gatedMenus = await withCertMenusGated(allowedMenus);

  const canIntakeEvidence = await can(viewer, "evidence.intake", "write");
  // /pnl/reserves 404 게이트(reserves/layout.tsx)와 같은 두 판정 — 어긋나면 404로 가는 링크가 대장의 존재를 알린다(04-42 B-13).
  // 리저브 줄은 손익 메뉴 보기를 위 allowedMenus(can(viewer, "pnl", "view"))로 본다 — 그 조회를 다시 하지 않는다.
  const canViewReserves = allowedMenus.includes("pnl") && (await visible(viewer, "reserve.amount"));
  // 13-09(결정 U4): `/pnl` 404 문턱((list)/layout.tsx)과 같은 함수 — 어긋나면 404로 가는 메뉴가 생긴다. pnl 메뉴 보기가 없으면 pnlAccess가 어차피 거짓이라 조회를 건너뛴다(있으면 pnlAccess가 can(pnl, view)를 한 번 더 본다).
  const canViewPnl = allowedMenus.includes("pnl") && (await pnlAccess(viewer)).view;
  const menu = roleMenu({ roleId: viewer.roleId ?? "", allowedMenus: gatedMenus, canIntakeEvidence, canViewReserves, canViewPnl });

  // D-4219: 첫 값은 레이아웃의 서버 조회 하나뿐이다 — 실패해도 셸 자체는 정상
  // 렌더된다(S1-badge/error, 배지만 없다). 이후 경로 변경마다 다시 받는 일은
  // UnreadCountProvider(클라이언트 경계)가 한다.
  let initialUnreadCount: number | null = null;
  try {
    initialUnreadCount = await countMyUnread(viewer);
  } catch (error) {
    log.warn("notify.unread_count_failed", {
      message: error instanceof Error ? error.message : String(error),
    });
  }

  // 05-10: 폰 하단 탭 `내 차례 N` — 공급 함수의 건수(07.1-17: 결재 시트 재료 없이 센다 · 홈에서 이미 계산한 목록이 있으면 그 길이). 실패하면 건수 없이(라벨 `내 차례`) 셸은 정상 렌더된다. 0이면 넘기지 않는다.
  let nextTurnCount: number | undefined;
  try {
    const count = await countNextTurnItemsForRequest(viewer);
    if (count > 0) nextTurnCount = count;
  } catch (error) {
    log.warn("next_turn.count_failed", {
      message: error instanceof Error ? error.message : String(error),
    });
  }

  return (
    <UnreadCountProvider initial={initialUnreadCount} refresh={refreshUnreadCountAction}>
      <Shell
        topBarMenu={menu.topBarMenu}
        adminMenu={menu.adminMenu}
        accountGroup={menu.accountGroup}
        bottomTabs={menu.bottomTabs}
        userName={user.name}
        nextTurnCount={nextTurnCount}
      >
        {children}
      </Shell>
    </UnreadCountProvider>
  );
}
