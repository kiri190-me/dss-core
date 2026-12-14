/**
 * ============================================================================
 * 견적서 목록 한 줄의 모양 — 두 사이트가 **같은 글자로** 본다
 * ============================================================================
 * A/S 관리 시스템과 PO/내자 시스템은 같은 `dss_as` 의 `quotes` 를 본다. 목록
 * 화면이 한 벌(./QuoteListScreen.tsx)이므로, **그 화면이 받는 줄의 모양**도 한
 * 벌이어야 한다 — 두 사이트의 조회가 각자 제 타입을 들고 있으면 한쪽만 칸이
 * 늘거나 이름이 바뀐 날 컴파일러가 아무 말도 하지 않는다.
 *
 * 🔴 **여기에는 조회가 없다.** 값을 실제로 읽어 오는 일(`listQuotes` ·
 * `listDeletedQuotes`)은 각 사이트가 갖는다 — 이 묶음은 DB 에 접속하지 않는다
 * (../../index.ts 머리말). 여기 있는 것은 **읽어 온 값의 모양**과 화면이 그것을
 * 글자로 바꾸는 규칙뿐이다.
 *
 * ⚠️ **화면은 2026-10-07 부터 한 벌이지만, 조회의 타입은 아직 두 벌이다.** A/S 의
 * `src/lib/db/queries/quotes.ts` 가 같은 이름(`QuoteListItem` · `DeletedQuoteRow`)으로
 * 제 벌을 그대로 들고 있다 — 구조는 같다. 저쪽 화면 조각
 * (`src/components/quotes/QuoteListSlots.tsx`)은 여기 있는 타입을 쓰므로, 조회 쪽
 * 타입이 갈라지면 A/S 의 `tsc` 가 그 자리에서 잡는다.
 * ============================================================================
 */

/**
 * ============================================================================
 * DB 에 들어 있을 수 있는 견적서 종류
 * ============================================================================
 * 🔴 `../../schema/quotes.ts` 의 `quoteKindEnum` 과 **같은 셋이어야 한다.**
 * 저쪽을 직접 읽지 않는 까닭은 하나다 — 그 파일은 drizzle 의 pg-core 를 끌고
 * 오고, 이 파일은 **브라우저 묶음에 실리는** 화면이 쓴다. 표 정의를 화면 묶음에
 * 실어 보낼 이유가 없다.
 *
 * 그래서 값이 갈라질 수 있다. 갈라지지 않게 지키는 자리는 가져다 쓰는 사이트의
 * 시험이다(dss-po 의 `src/lib/validation/quote-input.ts` 가 이 목록을 그대로
 * 재수출하고, 그 사이트의 시험이 스키마 이넘과 맞춰 본다).
 *
 * 🔴 앱이 **다루는** 종류(QUOTE_KINDS — 새 견적서 팝업·수정 화면이 고르게 하는
 * 것)와는 다른 목록이다. 여기 있는 것은 **DB 가 내줄 수 있는 것 전부**다. 목록은
 * 있는 것을 보여 주는 자리라, 앱이 아직 다루지 못하는 종류를 만나도 둘 중 하나로
 * 접지 않는다 — 접으면 그 견적서가 남의 딱지를 달고 목록에 앉는다.
 * ============================================================================
 */
export const STORED_QUOTE_KINDS = ["DOMESTIC", "OVERHAUL", "CABLE"] as const;
export type StoredQuoteKind = (typeof STORED_QUOTE_KINDS)[number];

/**
 * 종류마다의 이름표. **DB 에 있을 수 있는 값을 전부 덮는다**(Record<StoredQuoteKind>) —
 * 목록이 읽어 온 값을 그대로 그리기 때문이다. 이름이 없으면 그 줄을 「종류를 알 수
 * 없음」으로 그리거나 둘 중 하나로 접어야 한다.
 *
 * 🔴 **이름표는 여기 말고 한 벌 더 있다** — 가져다 쓰는 사이트의
 * `src/lib/validation/quote-input.ts`. 새 견적서 팝업과 수정 화면은 그쪽을 보고,
 * 목록의 종류 딱지는 여기를 본다. 2026-10-19 에 `CABLE` 을 「케이블 견적서」 →
 * 「기타 견적서」 로 바꾸면서 **A/S 쪽만 바뀌어 같은 작업 안에서 갈라졌다**(팝업은
 * 「기타 견적서」, 목록 딱지는 「케이블 견적서」 — 커밋 하나 뒤에 발견해 바로잡았고
 * 운영에는 안 나갔다). 지금은 A/S 의
 * `src/lib/validation/quote-kind-labels.test.ts` 가 두 벌을 맞춰 본다 — 한쪽만
 * 고치면 그 시험이 깨진다.
 */
export const quoteKindLabels: Record<StoredQuoteKind, string> = {
  DOMESTIC: "내자 견적서",
  OVERHAUL: "OH 견적서",
  /** 2026-10-19 사용자 결정 — 케이블만 담지 않게 되어 「기타 견적서」로 넓혔다. */
  CABLE: "기타 견적서",
};

/**
 * 목록 한 줄. 🔴 **글자 하나까지 A/S 의 `QuoteListItem` 과 같다** — 같은 표를
 * 읽는 두 조회가 같은 모양을 내놓아야 한 화면이 둘을 함께 받을 수 있다.
 */
export type QuoteListItem = {
  id: string;
  /**
   * 🔴 **DB 가 내주는 값을 그대로 받는다**(StoredQuoteKind — 앱이 다루는 QuoteKind 가
   * 아니다). 위 STORED_QUOTE_KINDS 머리말 참조.
   */
  kind: StoredQuoteKind;
  /** 수정 폼이 저장할 때 되돌려 보낼 값. 목록에 그리지는 않는다(휴지통 조작도 이 값을 댄다). */
  version: number;
  quoteNumber: string;
  quoteDate: string;
  customerName: string;
  modelName: string | null;
  lotNumber: string | null;
  serialNumber: string | null;
  faultDescription: string | null;
  subject: string;
  /**
   * 접수 건으로 건너가는 링크. 연결이 없으면 null 이고, 그때는
   * intakeNumberText 만 글자로 남는다.
   */
  repairCaseId: string | null;
  intakeNumber: string | null;
  /** 목록 한 줄. 서버에서 만들어 내려보낸다 — 검색이 붙어도 같은 문자열을 본다. */
  summaryLine: string;
  /**
   * 공급가(부가세 별도). 일반 견적서는 부품 줄 합 + 작업비, **엑셀 전용 견적서는 손으로
   * 적은 공급가액**이다(2026-09-15 Q2).
   *
   * `null` 은 「금액을 알 수 없다」— 엑셀 전용인데 공급가액이 비어 있는 장이다(검증이 필수로
   * 받아 정상 경로로는 생기지 않는다). 화면은 「—」로 그린다. 0 으로 접지 않는다 — 0 은
   * 「무상 견적」이라는 실제 값이다.
   */
  supplyAmount: number | null;
  itemCount: number;
  /** 엑셀 전용 견적서인가(2026-09-15 Q2) — 품목 없이 손으로 만든 엑셀이 곧 보낸 문서다. */
  isExcelOnly: boolean;
  /**
   * 결재 PDF 칸 · 수기 엑셀 칸에 지금 파일이 붙어 있는가(휴지통 것은 세지 않는다).
   *
   * ⚠️ 이 두 값은 **첨부 조각(3d)이 오기 전에도** 줄에 실린다 — 화면의 파일 표시
   * 슬롯(renderFileBadges)이 쓴다. 슬롯을 넘기지 않은 사이트에서는 값이 실려 오되
   * 그려지지 않는다.
   */
  hasSignedPdf: boolean;
  hasExcel: boolean;
  /**
   * 🔴 **「지금 이 내용 그대로 결재 승인됐는가」** — 참일 때만 줄에 체크(✔️)가 붙는다
   * (2026-10-08 사용자 요구: "결재 승인된 견적서에 체크 표시가 보이게").
   *
   * 🔴 **선택이다 — 넘기지 않으면 체크를 그리지 않는다.** PO/내자 사이트는 아직 이 값을
   * 싣지 않고, 실어 보내기 전까지 그 목록은 지금과 **한 글자도 달라지지 않아야 한다.**
   * 그래서 `boolean | undefined` 이고, 화면은 `=== true` 일 때만 그린다.
   *
   * 🔴 **판정을 여기서 하지 않는다.** 결재 상태는 판 번호(`quotes.version`)와 결재선
   * 단계를 아는 **A/S 쪽 구조**가 정한다(그 저장소의 domain/quote-approval-rules.ts 의
   * `resolveQuoteApprovalState`). 이 묶음은 DB 도 그 표도 모른다(파일 머리말) — 넘어오는
   * 것은 그 판정의 **답 하나**뿐이다.
   *
   * 🔴 **이름이 곧 약속이다 — 「승인된 적이 있는가」가 아니다.** 승인을 받은 **뒤에
   * 견적서가 바뀐** 장(A/S 의 `APPROVED_OUTDATED`)은 **거짓**이다. 그 갈림이 이 값이
   * 존재하는 이유다: `isApproved` 같은 모호한 이름이었다면 다음 사람이 낡은 승인까지
   * 참으로 넣고, 그러면 승인 뒤 금액을 고친 견적서에 체크가 그대로 남는다. 결재 중
   * (`PENDING`) · 반려(`REJECTED`) · 올린 적 없음(`NOT_REQUESTED`)도 모두 거짓이다.
   */
  isApprovedForCurrentContent?: boolean;
  /**
   * 🔴 **마지막으로 저장된 때**(`quotes.updated_at`) — ISO 8601 글자다. 2026-12-14
   * 개선요청: 「지금은 발행일자만 관리되고 있는데, 수정시간(저장 기준)으로도 관리가
   * 되도록 해주고, 오름차순 · 내림차순으로 정렬할 수 있도록 해주세요.」
   *
   * 🔴 **선택이다 — 싣지 않은 사이트에서는 수정시간 줄도, 그것으로 줄을 세우는
   * 손잡이도 그려지지 않는다.** PO/내자의 조회는 아직 이 칸을 채우지 않는다. 필수로
   * 두면 저쪽 `tsc` 가 그 자리에서 깨지고, 채우기 전까지 그 목록은 지금과 한 글자도
   * 달라지지 않아야 한다 — 바로 위 `isApprovedForCurrentContent` 와 **같은 결의
   * 판단이고 같은 모양**이다.
   *
   * 🔴 **PO 가 제 조회를 채우는 날에는 같은 이름 · 같은 모양으로 채운다** — 칸 이름은
   * `updatedAt`, 값은 `quotes.updated_at` 을 `toISOString()` 한 글자다. 이름이나 모양이
   * 갈라지면 같은 것이 사이트마다 다른 열쇠를 갖게 되고, 그런 어긋남은 두 사이트를
   * 맞대 보기 전에는 아무도 모른다. 본보기는 A/S 저장소의
   * `src/lib/db/queries/quotes.ts` 의 `selectQuoteList` 다(휴지통 줄의 `deletedAt` 도
   * 같은 방식으로 싣는다).
   *
   * 🔴 **날짜가 아니라 시각이다**(DB 는 timestamptz). 발행일자(`quoteDate`)는 날짜뿐이라
   * 글자를 그대로 쪼개 그리지만, 이 값은 **KST 로 접어** 그린다(아래
   * `formatQuoteListUpdatedAt`). 🔴 **줄을 세우는 데에는 접기 전의 이 값을 쓴다**
   * (./quote-list-sort.ts) — 접은 글자로 세우면 시간대만큼 어긋난다.
   *
   * 🔵 내용이 한 글자도 안 바뀐 저장은 이 칸을 건드리지 않는다(A/S 의
   * mutations/quotes.ts 는 `UNCHANGED` 일 때 UPDATE 자체를 하지 않는다). 쓰는 분이 말한
   * 「저장 기준」과 맞는 동작이다.
   */
  updatedAt?: string;
};

/**
 * 휴지통 한 줄. 🔴 A/S 의 `DeletedQuoteRow` 와 같다.
 *
 * 부품 줄을 읽지 않는다 — 휴지통은 "무엇을 지웠는가"를 알아보고 되살리는 자리라
 * 금액까지 필요하지 않고, 목록 한 줄이면 어느 견적서인지 가려진다.
 */
export type DeletedQuoteRow = {
  id: string;
  version: number;
  quoteNumber: string;
  quoteDate: string;
  summaryLine: string;
  subject: string;
  deletedAt: string | null;
  deleteReason: string | null;
};

/**
 * 금액 옆의 곁말 — 「수기 공급가액」이냐 「n품목」이냐.
 *
 * 🔴 A/S 에서는 이 두 줄이 `components/quotes/quote-attachment-files.ts`(489줄) 안에
 * 있다. 그 파일은 첨부 조회 · 이미지 축소 · 칸 교체까지 들고 있어 **첨부 조각(3d)의
 * 것**이고, 목록이 그것을 끌고 오면 조각 하나가 통째로 따라온다. 목록이 실제로 쓰는
 * 것은 이 두 줄뿐이라 여기로 옮겨 적었다 — 조각 3d 에서 저 파일이 올 때 **이 함수를
 * 다시 만들지 말고 여기 것을 부를 것.**
 */
export function quoteListAmountNote(row: { isExcelOnly: boolean; itemCount: number }): string {
  return row.isExcelOnly ? "수기 공급가액" : `${row.itemCount}품목`;
}

/** 한국은 서머타임이 없다 — 더하는 값이 늘 +9 시간이라 표도 분기도 필요 없다. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * 수정시간을 사람이 읽는 글자로 — `YYYY-MM-DD HH:mm`(**KST**).
 *
 * 🔴 **보이는 글자일 뿐이다 — 줄을 세우는 데 쓰지 않는다**(./quote-list-sort.ts 가
 * 접기 전 ISO 값으로 센다). 접은 글자로 세우면 시간대만큼 어긋나고, 그 어긋남은
 * 하루에 아홉 시간만 드러나 한참 뒤에야 보인다.
 *
 * 🔴 **`toLocaleString` 을 쓰지 않는다.** 그것은 브라우저가 설정한 시간대를 따르므로
 * ① 바깥에서 여는 사람에게 다른 시각이 보이고 ② 서버가 그린 글자(SSR)와 브라우저가
 * 다시 그린 글자가 달라진다. 우리 쪽 시각은 언제나 KST 하나다.
 *
 * 🔴 **A/S 에 같은 식이 한 벌 더 있다** — 그 저장소
 * `src/components/quotes/quote-attachment-files.ts` 의
 * `formatQuoteAttachmentUploadedAt`(첨부 칸의 「올린 때」). 그것을 불러 쓰지 않는
 * 까닭은 바로 위 `quoteListAmountNote` 와 같다: 이 묶음은 가져다 쓰는 사이트의 코드를
 * 부르지 않는다(부르면 PO/내자에서 빌드가 깨진다). 🔵 **두 벌이 갈라지지 않게 A/S 의
 * 시험이 둘을 맞대 본다**(components/quotes/quote-list-sort.test.tsx) — 한쪽만 고치면
 * 그 시험이 깨진다. 종류 이름표 두 벌을 맞춰 보는 quote-kind-labels.test.ts 와 같은
 * 규율이다.
 *
 * 날짜로 읽히지 않는 글자는 **받은 것을 그대로** 돌려준다 — 목록 한 줄에
 * 「Invalid Date」가 앉는 것보다 낫다(A/S 쪽 함수와 같은 규칙).
 */
export function formatQuoteListUpdatedAt(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const kst = new Date(parsed.getTime() + KST_OFFSET_MS);
  return (
    `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(kst.getUTCDate())} ` +
    `${pad2(kst.getUTCHours())}:${pad2(kst.getUTCMinutes())}`
  );
}
