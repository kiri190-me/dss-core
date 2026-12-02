import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { domesticOrders } from "./domestic-orders";
import { quotes } from "./quotes";

/**
 * ============================================================================
 * 내자 정리 — 한 줄에 달리는 견적서들 (2026-12-02)
 * ============================================================================
 * 원래 견적서는 domestic_orders 의 칸 셋이었다(quote_id · quote_number ·
 * quote_issued_date). 한 줄에 견적서가 하나뿐이라는 뜻인데, **기타건**은 그렇지
 * 않다 — 수리 건이 안 붙은 줄이라 여러 건의 견적을 한 줄로 묶어 처리하는 일이
 * 흔하다(사용자 요청 2026-12-02 — 「내자정리에서 기타건의 경우 견적서를 복수로
 * 적을 수 있도록」).
 *
 * 그래서 납기요청일과 **똑같은 길**을 간다: 칸을 딸린 표로 뺀다
 * (domestic-order-due-dates.ts 가 같은 까닭으로 먼저 그렇게 했다).
 *
 * ── 🔴 한 표에 갈래가 **둘**이다 ────────────────────────────────────────
 * 쓰는 분의 요청이 둘이었다 — 「여러건을 고를 수도 있고, 번호를 임의로 적을 수도
 * 있어야 하는거야」. 그 둘을 **한 표**로 받는다:
 *
 *   ① `quote_id` 가 **있다** → 이 시스템이 만든 견적서다. 번호·발행일은 그쪽을
 *      따르므로 아래 두 칸은 비어 있어도 된다.
 *   ② `quote_id` 가 **없다** → 시스템에 없는 견적서를 사람이 **번호로만** 적은
 *      줄이다. 그때는 `quote_number` 가 반드시 있다(아래 check).
 *
 * 🔴 **두 갈래를 다른 표로 나누지 않은 까닭**: 쓰는 쪽에서 둘은 같은 물건이다 —
 * 견적서 탭은 어느 쪽이든 **번호 + 연도**로 공유폴더를 찾고(domain/
 * domestic-order-quote-archive.ts), 화면도 한 목록에 섞어 보여 준다. 표를 나누면
 * 그 목록을 만들 때마다 두 번 읽어 합치고 **차례를 다시 매겨야** 한다.
 *
 * ── ON DELETE 가 갈래마다 다른 이유 ────────────────────────────────────
 * · `domestic_order_id` 는 **CASCADE** — 이 줄은 그 발주 줄에 딸린 값이다. 부모
 *   없이 남은 견적 연결은 "무엇의 견적인가"를 말할 수 없다.
 * · `quote_id` 는 **SET NULL** — 견적서를 지워도 **사람이 적은 번호는 남겨야**
 *   한다. 부모 표의 같은 칸이 이미 그 규칙이다(domestic-orders.ts 의 quote_id).
 *   🔴 다만 번호가 비어 있던 ① 줄은 SET NULL 뒤에 **빈 줄**이 된다 — 그래서
 *   견적서를 지우는 통로가 번호를 먼저 적어 넣는다(mutations 쪽 책임이고, 이
 *   표에서는 check 가 그 사고를 **막지 못한다**. UPDATE 는 check 를 다시 보지만
 *   SET NULL 도 UPDATE 라서 그 자리에서 막히고, 막히면 견적서 삭제가 통째로
 *   실패한다 — 그 동작이 맞다. 연결을 **먼저 풀어야** 지울 수 있다).
 *
 * ── 🔴 기존 칸 셋은 **그대로 둔다** ─────────────────────────────────────
 * domestic_orders 의 quote_id · quote_number · quote_issued_date 를 지우지 않았다.
 * 목록 검색(견적서번호로 찾기) · 주간보고 · 승인함이 그 칸을 읽고 있어서, 지우면
 * 그 셋이 한꺼번에 조용히 빈다.
 * 🔴 그래서 **같은 정보가 두 곳에 있다** — 어긋나면 어느 쪽이 참인지 답할 수
 * 없으므로, 저장 통로가 **이 표의 첫 줄을 부모 칸에 함께 쓴다**. 부모 칸은
 * 「대표 한 건」이고 이 표가 전체다.
 *
 * ── PII ────────────────────────────────────────────────────────────────
 * 견적서번호는 사람 이름이 아니지만 **거래처를 특정한다**(발주서 번호와 같은
 * 결이다). 로그나 오류 문구에 그대로 싣지 않는다 — 부모 표의 같은 칸 규칙이다.
 * ============================================================================
 */
export const domesticOrderQuotes = pgTable(
  "domestic_order_quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // 딸린 값이라 CASCADE 다 — 파일 헤더의 'ON DELETE 가 갈래마다 다른 이유' 참조.
    domesticOrderId: uuid("domestic_order_id")
      .notNull()
      .references(() => domesticOrders.id, { onDelete: "cascade" }),
    /**
     * 이 시스템이 만든 견적서. NULL 이면 사람이 번호로만 적은 줄이다(갈래 ②).
     * 🔴 SET NULL 인 까닭은 파일 헤더에 있다 — 사람이 적은 번호는 남겨야 한다.
     */
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "set null" }),
    /**
     * 사람이 적은 견적서번호. 🔴 **갈래 ② 에서는 이 칸이 유일한 단서다** — 공유
     * 폴더를 찾는 열쇠가 번호라서, 비면 그 줄은 아무것도 못 찾는다.
     * 🔵 갈래 ① 에서는 비어 있어도 된다(연결된 견적서의 번호를 쓴다).
     */
    quoteNumber: text("quote_number"),
    /**
     * 사람이 적은 견적발행일. 🔴 **공유폴더의 연도 폴더를 고르는 값**이다
     * (domain/domestic-order-quote-archive.ts 의 ①). 비면 번호 안의 연도로
     * 때우므로 NULL 을 허용한다 — 때운 날짜도 같은 규칙에 통과시켜 쓴다.
     */
    quoteIssuedDate: date("quote_issued_date"),
    /** 사람이 정한 차례. 부모 표의 딸린 표들과 같은 이름·같은 뜻이다. */
    displayOrder: integer("display_order"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // 목록 조회가 보이는 줄들의 견적을 한 번에 걷어 오는 길이다(N+1 을 만들지
    // 않으려고 domestic_order_id IN (...) 로 한 번에 읽는다). 부분 인덱스가
    // 아닌 것은 이 표에 is_deleted 가 없기 때문이다 — 납기요청일 표와 같다.
    index("domestic_order_quotes_order_id_idx").on(table.domesticOrderId),
    // 견적서를 지울 때 그 견적서를 가리키는 줄들을 찾는 길. NULL 이 많은 칸이라
    // 인덱스가 작다.
    index("domestic_order_quotes_quote_id_idx").on(table.quoteId),
    // 🔴 **빈 줄은 들어오지 못한다.** 연결도 없고 번호도 없으면 그 줄은 "무엇의
    // 견적인가"를 답할 수 없고, 화면에서는 **빈 칸 하나**로 보여 사람이 지울
    // 대상인지조차 모른다. 갈래 ①(연결 있음)과 ②(번호 있음) 중 하나여야 한다.
    check(
      "domestic_order_quotes_quote_or_number",
      sql`quote_id IS NOT NULL OR (quote_number IS NOT NULL AND btrim(quote_number) <> '')`
    ),
  ]
);
