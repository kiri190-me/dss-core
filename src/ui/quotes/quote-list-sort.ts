import type { QuoteListItem } from "./quote-list-rows";

/**
 * ============================================================================
 * 견적서 목록의 **줄 세우기** — 날짜 둘, 오름/내림
 * ============================================================================
 * 2026-12-14 개선요청: 「지금은 발행일자만 관리되고 있는데, 수정시간(저장 기준)으로도
 * 관리가 되도록 해주고, 오름차순 · 내림차순으로 정렬할 수 있도록 해주세요.」
 *
 * 서버에 다시 묻지 않는다. 목록은 이미 전부 내려와 있고(각 사이트의 listQuotes —
 * 페이지 나눔이 없다), 여기서 하는 일은 **받아 둔 줄을 다시 세우는 것**뿐이다. 옆
 * 파일 ./quote-list-search.ts 가 같은 자리에서 같은 일(줄이기)을 한다.
 *
 * 규칙을 화면(./QuoteListScreen.tsx) 안에 두지 않고 이 파일로 꺼낸 까닭도 그 파일과
 * 같다 — 화면 안에 있으면 「같은 머리글을 두 번 누르면 뒤집히는가」·「수정시간이 없는
 * 줄이 섞여도 안 터지는가」를 확인할 길이 브라우저를 띄우는 것밖에 남지 않는다. 이
 * 저장소들의 시험은 DOM 을 띄우지 않는다.
 *
 * ── 🔴 세울 수 있는 칸이 **둘뿐인** 까닭 ───────────────────────────────
 * 쓰는 분 결정(2026-12-14)이다. 요청이 날짜 둘에 대한 것이고, **쓰지 않을 손잡이를
 * 늘리지 않는다** — 견적서 · 품명 · 인수번호 · 공급가 머리글은 지금처럼 누를 수 없는
 * 글자로 남는다. 칸도 늘리지 않는다: 수정시간은 발행일자와 **같은 칸에 포개** 선다
 * (화면의 머리글 한 칸에 두 줄 — A/S 의 수리 건 목록이 「인수번호 / 인수일」을 그렇게
 * 세운다).
 *
 * ── 🔴 처음 그리는 차례는 **서버가 정한 그대로**다 ─────────────────────
 * 기본값은 발행일자 내림차순이고, 조회의 `ORDER BY` 도 그것이다(발행일자 desc →
 * 만든 시각 desc). 그래서 화면을 처음 열었을 때 **한 줄도 자리가 바뀌지 않아야**
 * 한다. 그것을 지키는 것이 아래 두 가지다:
 *
 *  ① **방향을 부호로 뒤집는다 — 세운 뒤 뒤집지(reverse) 않는다.** A/S 의 수리 건
 *     목록(domain/repair-case-filters.ts 의 `sortRows`)은 오름차순으로 세운 뒤
 *     내림이면 통째로 `reverse()` 한다. 그 방식을 그대로 베끼면 **값이 같은 줄끼리의
 *     차례까지 뒤집힌다** — 같은 날짜에 여러 장을 낸 경우(재견적)가 실제로 있고,
 *     그때 서버가 정해 둔 「만든 시각 늦은 것이 위」가 기본 화면에서 거꾸로 선다.
 *     보이는 변경이고 아무도 요청하지 않은 변경이다.
 *  ② `Array.prototype.sort` 는 **제자리를 지킨다**(ES2019 부터 stable). 값이 같은
 *     줄은 받은 차례 그대로 남으므로, 기본값으로 세우는 일은 서버 차례 위에서
 *     **아무것도 바꾸지 않는 셈**이 된다.
 *
 * ── 🔴 수정시간이 **없는 줄**이 섞일 수 있다 ───────────────────────────
 * `updatedAt` 은 선택이다(./quote-list-rows.ts) — PO/내자 사이트는 아직 그 값을 싣지
 * 않는다. 그런 줄이 섞여도 **터지지 않고**, 없는 쪽이 오름차순에서 맨 앞(내림차순에서
 * 맨 뒤)에 선다. 널 자리를 A/S 수리 건 목록의 `compareNullableString` 과 같은 쪽으로
 * 둔 것은 한 저장소 안에서 「빈 값이 어디에 서는가」가 화면마다 달라지지 않게 하기
 * 위해서다.
 *
 * 🔵 애초에 한 사이트 안에서는 섞이지 않는다 — A/S 는 모든 줄이 싣고(그 칸은 NOT
 * NULL), PO 는 한 줄도 싣지 않는다. 그래서 수정시간 손잡이를 **그릴지 말지**도 줄을
 * 보고 정한다(아래 `hasQuoteListUpdatedAt`).
 * ============================================================================
 */

export type QuoteListSortColumn = "quoteDate" | "updatedAt";
export type QuoteListSortDirection = "asc" | "desc";

export type QuoteListSortState = {
  column: QuoteListSortColumn;
  direction: QuoteListSortDirection;
};

/**
 * 처음 그리는 차례 — 🔴 **지금까지와 같다.** 발행일자 내림차순은 조회의 `ORDER BY` 와
 * 같은 뜻이라(위 머리말 '처음 그리는 차례'), 이 값으로 세우면 줄이 하나도 움직이지
 * 않는다. 최근에 낸 견적서를 먼저 보는 것이 이 화면을 여는 목적이다.
 */
export const DEFAULT_QUOTE_LIST_SORT: QuoteListSortState = {
  column: "quoteDate",
  direction: "desc",
};

/**
 * 세우는 데 **실제로 보는 칸만** 요구한다. 줄 전체(QuoteListItem)를 요구하면 이 함수
 * 하나를 재려고 칸 스무 개짜리 표본을 지어내야 하고, 목록에 칸이 하나 늘 때마다
 * 정렬과 상관없는 곳에서 시험이 깨진다(옆 파일 quote-list-search.ts 와 같은 판단).
 */
export type QuoteListSortableRow = Pick<QuoteListItem, "quoteDate" | "updatedAt">;

/**
 * 이 목록에 **수정시간을 가진 줄이 하나라도 있는가** — 화면은 이 답이 참일 때만
 * 수정시간 손잡이를 그린다.
 *
 * 🔴 「하나라도」인 것은 일부러다. 값을 가진 줄은 제 수정시간을 글자로 보여 주는데,
 * 그 칸으로 세울 길이 없으면 **보이는데 못 세우는** 칸이 된다. 반대로 한 줄도 없으면
 * 손잡이는 아무 일도 하지 않는 단추라 그리지 않는다(PO/내자가 지금 그렇다).
 */
export function hasQuoteListUpdatedAt(rows: readonly QuoteListSortableRow[]): boolean {
  return rows.some((row) => row.updatedAt !== undefined);
}

/**
 * 머리글을 눌렀을 때의 다음 차례.
 *
 * **같은 칸을 다시 누르면 오름↔내림이 뒤집히고, 다른 칸을 누르면 내림차순부터**
 * 시작한다.
 *
 * 🔴 **뒤쪽이 A/S 수리 건 목록과 다르다**(그쪽 `handleSortChange` 는 오름차순부터다 —
 * components/repair-cases/RepairCaseListPage.tsx). 2026-12-14 에 쓰는 분이 눌러 보고
 * 정한 것이다: **이 목록의 두 칸은 둘 다 날짜**이고, 날짜는 최근 것부터 보는 것이
 * 기본이다. 「수정시간」을 처음 눌렀을 때 오래 손대지 않은 장이 위로 오면, 보려던 것을
 * 보려고 한 번 더 눌러야 한다. 수리 건 목록은 인수번호 · 고객사처럼 날짜가 아닌 칸도
 * 세우므로 그쪽의 오름차순이 틀린 것이 아니다 — **칸의 성격이 달라서 갈린다.**
 *
 * 🔵 처음 그리는 차례(DEFAULT_QUOTE_LIST_SORT)도 내림차순이라, 어느 칸을 눌러도
 * **처음 보이는 방향이 같다**.
 */
export function nextQuoteListSort(
  prev: QuoteListSortState,
  column: QuoteListSortColumn
): QuoteListSortState {
  if (prev.column === column) {
    return { column, direction: prev.direction === "asc" ? "desc" : "asc" };
  }
  return { column, direction: "desc" };
}

/**
 * 글자 둘을 앞뒤로 — **없는 값은 앞**이다(위 머리말 '없는 줄').
 *
 * 🔴 `localeCompare` 를 쓰지 않는다. 두 칸 다 ISO 8601(`2026-12-14` ·
 * `2026-12-14T09:30:00.000Z`)이라 **글자 차례가 곧 시간 차례**이고, 자릿수가 고정이라
 * 사전식 비교가 언제나 맞는다. 지역 규칙을 끌어들이면 느려지기만 하고 얻는 것이 없다.
 */
function compareOptionalIso(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  return a < b ? -1 : 1;
}

function valueOf(row: QuoteListSortableRow, column: QuoteListSortColumn): string | undefined {
  return column === "quoteDate" ? row.quoteDate : row.updatedAt;
}

/**
 * 줄을 세운다. **받은 배열을 건드리지 않고** 새 배열을 돌려준다 — 화면은 서버가 내려
 * 준 `rows` 를 그대로 들고 있고, 그것을 뒤집어 버리면 검색을 지웠을 때 돌아갈 차례가
 * 사라진다.
 *
 * 🔴 **방향을 부호로 뒤집는다**(`reverse()` 가 아니다) — 까닭은 머리말 ① 에 있다.
 * 값이 같은 줄끼리는 받은 차례가 그대로 남는다.
 */
export function sortQuoteListRows<T extends QuoteListSortableRow>(
  rows: readonly T[],
  sort: QuoteListSortState
): T[] {
  const sign = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort(
    (a, b) => sign * compareOptionalIso(valueOf(a, sort.column), valueOf(b, sort.column))
  );
}
