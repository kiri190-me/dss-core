import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { customers } from "./customers";
import { repairCases } from "./repair-cases";
import { users } from "./users";

/**
 * ============================================================================
 * 고객 안내 창구 — 고객사가 밖에서 보는 현황판과, 거기로 들어온 수리 의뢰
 * ============================================================================
 *
 * 지금 고객사는 「수리의뢰서.xlsx」를 메일로 보내고 진행 상황은 전화로 묻는다.
 * 그 둘을 고객사 전용 비밀 주소 하나로 옮긴다 — 들어가면 맡긴 물건의 현황이
 * 보이고, 거기서 새 의뢰서를 넣는다.
 *
 * ── 네트워크 경계 ───────────────────────────────────────────────────────
 *
 * 그 화면은 **회사 밖 호스팅**(dss-home)에 있고 이 시스템은 사내 NAS에만 있다.
 * **사내로 들어오는 연결은 하나도 만들지 않는다** — 의뢰를 가져오는 것도,
 * 링크를 심는 것도, 현황을 내보내는 것도 전부 이쪽이 먼저 거는 연결이다.
 * 그래서 밖이 통째로 털려도 공격자는 사내망 문 앞까지 오지 못한다.
 *
 * ── 이 파일의 표 다섯 ───────────────────────────────────────────────────
 *
 *  customer_repair_links           고객사별 비밀 주소. **주인은 이쪽이다**
 *  customer_repair_requests        밖에서 당겨온 의뢰(아직 접수가 아니다)
 *  customer_status_options         고객에게 보여줄 상태 목록(관리자 관리)
 *  repair_case_customer_status     접수 한 건의 고객 안내 상태 + 비고
 *  customer_portal_form_settings   **고객사 양식마다**의 켬/끔(2026-12-14)
 * ============================================================================
 */

/**
 * 고객사별 비밀 주소.
 *
 * ■ 주인이 이쪽인 이유
 *
 * 링크는 담당자가 **진짜 고객사 목록에서 골라** 발급한다. 밖에서 만들게 하면
 * 고객사 이름을 자유 입력으로 받게 되고, 그 순간 외부 입력이 고객사 마스터에
 * 닿는 길이 열린다. 여기서 만들어 밖으로 밀어 넣으면 그 길이 아예 없다.
 *
 * ■ 밖으로 나가는 것은 이 행의 `id`뿐이다
 *
 * `customers.id`는 내보내지 않는다. 공개 서버는 인터넷에 열려 있어 언젠가
 * 털린다고 가정해야 하고, 그때 사내 고객사 식별자가 함께 새면 안 된다.
 * 밖에서는 이 `id`를 `nas_link_id`라 부르며, 그것 말고 고객사에 대해 아는 것은
 * 화면에 띄울 이름 하나뿐이다.
 *
 * ■ 인증은 평문을 저장하지 않는다 — 보관용 사본은 따로 있다
 *
 * 들어온 주소가 맞는지 판정하는 것은 `token_hash`(sha256)뿐이다. 32바이트
 * 난수라 사전 공격 대상이 아니어서 느린 해시가 필요 없다.
 *
 * 그와 별개로, 담당자가 "지금 이 고객사 주소가 무엇인지" 다시 볼 수 있도록
 * **암호화된 사본**을 `token_cipher`에 둔다(키는 서버 .env). 예전에는 이
 * 사본이 없어 확인할 방법이 재발급뿐이었는데, 재발급은 옛 주소를 끊으므로
 * 확인하려다 고객이 쓰던 주소를 죽이는 일이 됐다. 자세한 것은 그 칸의 주석에
 * 있다.
 */
export const customerRepairLinks = pgTable(
  "customer_repair_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),

    tokenHash: text("token_hash").notNull(),

    /**
     * 주소를 다시 보여 주기 위한 **암호화된 사본**(AES-256-GCM, 키는 서버
     * .env 의 CUSTOMER_LINK_TOKEN_KEY — server/customer-link-token-cipher.ts).
     *
     * ■ 왜 생겼나
     *
     * 해시만 두면 담당자가 "지금 이 고객사 주소가 무엇인지" 알 방법이 재발급
     * 뿐인데, 재발급은 옛 주소를 끊는다 — **확인하려다 고객이 쓰던 주소를
     * 죽이는** 일이 된다.
     *
     * ■ 평문이 아닌 이유
     *
     * 주소 하나가 그 회사의 A/S 현황 전체를 여는 열쇠다. 평문이면 DB 덤프나
     * 백업 파일이 한 번 새는 순간 모든 고객사 주소가 통째로 넘어간다. 키를
     * DB 밖에 두면 암호문만으로는 아무것도 열지 못한다.
     *
     * ■ 인증에 쓰지 않는다
     *
     * 고객이 들어올 때의 판정은 여전히 `token_hash` 다. 이 칸은 사람이 다시
     * 읽기 위한 것뿐이라, 없거나 못 풀어도 고객 접속에는 아무 영향이 없다.
     *
     * nullable 인 이유: 이 칸이 생기기 전에 발급된 행과, 키를 설정하지 않은
     * 환경에서 발급된 행은 값이 없다. 그런 주소는 원리상 복구되지 않으며
     * 화면이 "재발급해야 확인할 수 있습니다"로 안내한다.
     */
    tokenCipher: text("token_cipher"),

    /** "구매팀용" 처럼 사람이 알아보게 적어 두는 메모. */
    label: text("label"),

    /**
     * 회수. 행을 지우지 않는 이유: 이미 들어온 의뢰가 이 링크를 가리키고 있고,
     * "어느 링크로 들어왔나"는 나중에 유출을 조사할 때 필요한 정보다.
     */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => users.id, {
      onDelete: "restrict",
    }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "restrict",
    }),
  },
  (table) => [
    uniqueIndex("customer_repair_links_token_hash_unique").on(table.tokenHash),
    // 한 고객사에 살아 있는 링크는 하나만. 둘이면 어느 것을 회수해야 하는지
    // 사람이 판단해야 하고, 현황을 내보낼 때도 어디로 보낼지 갈린다.
    uniqueIndex("customer_repair_links_active_customer_unique")
      .on(table.customerId)
      .where(sql`revoked_at IS NULL`),
  ]
);

/**
 * 밖에서 당겨온 수리 의뢰.
 *
 * ■ 이것은 접수(repair_cases)가 아니다
 *
 * 접수에는 `workflowType`(유상/무상 × 제품 3종)과 `billingType`이 필수인데
 * 이건 상업적 판단이라 고객이 알 수 없다. 제품모델도 마스터에 맞춰야 한다.
 * 그래서 이 표는 **담당자가 옮겨 적을 내용을 고객이 대신 채워 준 것**이고,
 * 접수로 만드는 것은 사람이 한다. 자동 전환은 원리상 불가능하다.
 *
 * ■ 고객사 마스터 오염이 구조적으로 불가능하다
 *
 * `customer_id`가 not null인데 그 값이 **링크에서만** 온다 — 링크는 담당자가
 * 진짜 목록에서 고른 것이다. 고객이 친 글자에서 고객사로 가는 경로가 코드에
 * 존재하지 않는다. 전환할 때도 고정된 `customerId`로 가고
 * `resolveOrCreateCustomerByName()`을 타지 않는다.
 *
 * ■ 칸 이름이 「수리의뢰서.xlsx」를 그대로 따른다
 *
 * 담당자와 고객사가 이미 그 양식으로 대화하고 있어서, 이름을 바꾸면 같은 것을
 * 두 이름으로 부르게 된다.
 */
export const customerRepairRequests = pgTable(
  "customer_repair_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    /**
     * 공개 쪽 `repair_requests.id`.
     *
     * **중복 수입을 막는 유일한 근거다.** 당겨오기는 "받았다"고 알려주기 전에
     * 죽으면 같은 건을 다시 받는데(그렇게 만든 것이다 — 잃는 것보다 겹치는
     * 편이 낫다), 그 겹침을 이 unique가 흡수한다.
     */
    sourceId: uuid("source_id").notNull(),

    customerLinkId: uuid("customer_link_id")
      .notNull()
      .references(() => customerRepairLinks.id, { onDelete: "restrict" }),

    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),

    /** 어느 양식으로 받았나. 지금은 RF 하나뿐이고 나중에 제품군별로 갈린다. */
    formKind: text("form_kind").notNull().default("RF"),

    // ───── 고객 정보 ─────
    companyName: text("company_name").notNull(),
    contactName: text("contact_name").notNull(),
    contactPhone: text("contact_phone").notNull(),
    contactEmail: text("contact_email"),

    // ───── 수리 의뢰 품 정보 ─────
    productModelName: text("product_model_name").notNull(),
    lotNumber: text("lot_number").notNull(),
    serialNumber: text("serial_number").notNull(),
    endUser: text("end_user").notNull(),
    returnAddress: text("return_address"),

    // ───── 설비 RF System 정보 (PC1~PC3 × Generator/Matcher) ─────
    chamberInfo: text("chamber_info"),
    pc1GeneratorLotNumber: text("pc1_generator_lot_number"),
    pc1GeneratorModel: text("pc1_generator_model"),
    pc1MatcherLotNumber: text("pc1_matcher_lot_number"),
    pc1MatcherModel: text("pc1_matcher_model"),
    pc2GeneratorLotNumber: text("pc2_generator_lot_number"),
    pc2GeneratorModel: text("pc2_generator_model"),
    pc2MatcherLotNumber: text("pc2_matcher_lot_number"),
    pc2MatcherModel: text("pc2_matcher_model"),
    pc3GeneratorLotNumber: text("pc3_generator_lot_number"),
    pc3GeneratorModel: text("pc3_generator_model"),
    pc3MatcherLotNumber: text("pc3_matcher_lot_number"),
    pc3MatcherModel: text("pc3_matcher_model"),

    // ───── 고장내용 상세 ─────
    alarmName: text("alarm_name"),
    symptomDescription: text("symptom_description").notNull(),
    processSourcePower: text("process_source_power"),
    processBiasPower: text("process_bias_power"),
    issuePower: text("issue_power"),
    normalPosition: text("normal_position"),
    issuePosition: text("issue_position"),
    customerActions: text("customer_actions"),

    // ───── 고객사측 추가 확인 사항 (양식의 ①~⑥) ─────
    issueProcessScope: text("issue_process_scope"),
    issueIntermittency: text("issue_intermittency"),
    issueTiming: text("issue_timing"),
    issueProcessCondition: text("issue_process_condition"),
    chamberCounts: text("chamber_counts"),
    customerInspectionDetail: text("customer_inspection_detail"),

    // ───── 처리 상태 ─────
    /**
     * `NEW` → `CONVERTING` → `CONVERTED` / `REJECTED`.
     *
     * `CONVERTING`이 있는 이유: 두 사람이 동시에 「접수 만들기」를 누르면
     * 접수가 둘 생긴다. 전환은 이 칸을 원자적으로 선점하고 시작한다
     * (`WHERE status='NEW'`가 0행이면 이미 누군가 잡은 것이다).
     *
     * pgEnum을 쓰지 않는다 — enum 값은 나중에 뺄 수 없다. 문자열 + check가
     * 같은 일을 하면서 되돌릴 수 있다.
     */
    status: text("status").notNull().default("NEW"),

    /**
     * 전환된 접수. `on delete set null`인 이유는 `attachments`와 같다 —
     * 접수를 영구 삭제해도 "이런 의뢰가 있었다"는 기록은 남아야 한다.
     */
    convertedRepairCaseId: uuid("converted_repair_case_id").references(
      () => repairCases.id,
      { onDelete: "set null" }
    ),
    convertedAt: timestamp("converted_at", { withTimezone: true }),
    convertedBy: uuid("converted_by").references(() => users.id, {
      onDelete: "restrict",
    }),

    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    rejectedBy: uuid("rejected_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    rejectReason: text("reject_reason"),

    /** 고객이 밖에서 보낸 시각. 우리가 가져온 시각과 다르다. */
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull(),
    pulledAt: timestamp("pulled_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_repair_requests_source_id_unique").on(table.sourceId),
    check(
      "customer_repair_requests_status_check",
      sql`${table.status} IN ('NEW', 'CONVERTING', 'CONVERTED', 'REJECTED')`
    ),
    // 알림과 목록이 매번 도는 조회 — 아직 처리 안 한 것.
    index("customer_repair_requests_new_idx")
      .on(table.submittedAt)
      .where(sql`status = 'NEW'`),
    index("customer_repair_requests_customer_id_idx").on(table.customerId),
  ]
);

/**
 * 고객에게 보여줄 상태 목록 — 관리자가 관리한다.
 *
 * ■ 왜 고정 목록(enum)이 아닌가
 *
 * 사용자가 기본 일곱을 정하면서 "다른 내용을 추가할 수도 있도록"이라고 했다.
 * enum이면 값을 더할 때마다 마이그레이션이고, 뺄 수는 아예 없다.
 *
 * ■ 지우지 않고 비활성만 한다
 *
 * 이미 그 상태를 쓴 접수가 있다. 지우면 그 접수의 상태가 사라지거나 FK가
 * 막는다. 비활성은 "앞으로 고르지 못한다"이지 "지난 것을 없앤다"가 아니다.
 * (이 저장소의 `exception_statuses`가 같은 판단을 하고 있다.)
 *
 * ■ 사내 워크플로 상태와 다른 어휘다
 *
 * `repair_status`(인수점검 대기·교산 회신 대기…)는 사내 업무 단계이고, 이쪽은
 * 고객에게 하는 안내다. 겹치는 말이 있어도(수리 중) 같은 것이 아니다 —
 * 사용자가 "실제 수리품 현황과는 다를 수 있다"고 못 박았다.
 */
export const customerStatusOptions = pgTable(
  "customer_status_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    /** 화면에 그대로 나가는 글자. 코드가 아니라 이것이 곧 표시값이다. */
    label: text("label").notNull(),

    /** 드롭다운에 뜨는 순서. 작을수록 위. */
    displayOrder: integer("display_order").notNull().default(0),

    isActive: boolean("is_active").notNull().default(true),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "restrict",
    }),
  },
  (table) => [
    // 살아 있는 것 중에서만 유일하다. 비활성으로 내린 이름은 나중에 다시
    // 쓸 수 있어야 한다(이 저장소의 부분 unique 관례와 같다).
    uniqueIndex("customer_status_options_active_label_unique")
      .on(table.label)
      .where(sql`is_active = true`),
  ]
);

/**
 * 접수 한 건의 **고객 안내 상태**.
 *
 * ■ repair_cases에 칸을 더하지 않고 표를 나눈 이유 셋
 *
 * 1. 사용자가 못 박았듯 **이 값은 실제 진행과 다를 수 있다.** 별도 표로 두면
 *    그 분리가 관례가 아니라 구조가 된다 — 워크플로 상태와 섞일 수 없다.
 * 2. `repair_cases`는 8개 표와 조인되어 목록·상세·대시보드가 전부 쓴다.
 *    칸을 더하면 그 조인이 함께 넓어진다.
 * 3. `updateRepairCase()`의 구역별 허용 목록(엄격한 화이트리스트)을 건드리지
 *    않는다.
 *
 * ■ 행이 없으면 "정하지 않음"이다
 *
 * 고객 화면에는 `-`로 나간다. 워크플로 상태에서 자동으로 채우지 않는다 —
 * 그러면 "사람이 정한다"는 전제가 첫날부터 무너지고, 사내 진행 단계가
 * 그대로 밖으로 나가게 된다.
 */
export const repairCaseCustomerStatus = pgTable(
  "repair_case_customer_status",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    repairCaseId: uuid("repair_case_id")
      .notNull()
      .references(() => repairCases.id, { onDelete: "cascade" }),

    /**
     * 고른 상태. null이면 비고만 적어 둔 것이다 — 상태는 아직 못 정했는데
     * 남길 말은 있는 경우가 실제로 있다.
     */
    statusOptionId: uuid("status_option_id").references(
      () => customerStatusOptions.id,
      { onDelete: "restrict" }
    ),

    /** 비고. 고객 화면에 그대로 나간다. */
    note: text("note"),

    /**
     * 고객사 양식 표에서 **사람이 줄마다 손으로 적은 값들**(키 → 글자).
     *
     * ■ 무엇인가
     *
     * 고객사들은 저마다 자기 엑셀 현황표를 쓰는데(사용자 요청 2026-09-30), 그
     * 열 중 몇은 이 시스템에 없는 값이다 — JUSUNG 의 `PRV No.` · `Q코드` ·
     * `Q4.Level` · `통문번호` · `수리 요청일`, ICD 의 `중국 재 수출 마감 일자`.
     * 담당자가 「고객 안내 현황」 화면에서 비고를 적듯 그 자리에 적는다.
     *
     * ■ 🔴 칸을 아홉 개 만들지 않은 이유
     *
     * 고객사마다 열이 다르다. 칼럼으로 만들면 ICD 에만 있는 칸이 JUSUNG 줄에도
     * 서고, 고객사가 하나 늘 때마다 마이그레이션이 하나 는다. 어느 키가 뜻이
     * 있는지는 **코드가 갖는** 고객사 양식이 정하고
     * (src/lib/domain/customer-portal-forms.ts), 이 칸은 값만 담는다 — 화면
     * 토큰(ui-theme-tokens.ts)이 쓰는 방식과 같다.
     *
     * ■ 🔴 아무 키나 들어오지 않는다
     *
     * 저장하는 길이 하나뿐이고(actions/customer-portal.ts 의
     * setCustomerStatusAction) 그 길이 **서버가 접수에서 거슬러 올라가 찾은
     * 고객사**의 양식으로 키를 거른다. 양식에 없는 키는 조용히 버려진다. 값
     * 길이 상한도 그 자리에서 막는다.
     *
     * ■ 빈 값은 담기지 않는다
     *
     * 빈 문자열은 키째로 지워 넣는다 — 표의 한 칸이라 "빈 값"과 "안 적음"을
     * 구별할 일이 없고, 구별하지 않으면 jsonb 가 빈 글자로 부푼다. 아무것도
     * 안 적은 줄은 `{}` 다.
     *
     * ■ 고객에게 나가지 않는다
     *
     * 밖으로 보내는 자리(server/services/customer-portal-sync.ts)가 줄을 통째로
     * 펼치지 않고 보낼 칸을 하나씩 적어 옮기는데, 이 값은 그 목록에 없다.
     */
    formValues: jsonb("form_values")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),

    /** 낙관적 잠금. 두 담당자가 같은 건을 동시에 고칠 때 뒤엣것이 앞엣것을 조용히 덮지 않게. */
    version: integer("version").notNull().default(1),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "restrict",
    }),
  },
  (table) => [
    // 접수 한 건에 하나뿐이다.
    uniqueIndex("repair_case_customer_status_case_unique").on(table.repairCaseId),
  ]
);

/**
 * 고객사 **양식마다**의 켬/끔 — 지금은 「사내 목표 완료일을 비고에 함께 내보내는가」
 * 하나다 (쓰는 분 요청 2026-12-14: 「고객 안내 현황 창에서 양식별로 목표완료일을
 * 넣을지 뺄지 선택할 수 있었으면 좋겠어」).
 *
 * ■ 🔴 양식에는 DB 행이 없다 — 그래서 이 표가 생겼다
 *
 * 양식(`ICD` · `INVENIA` · `JUSUNG`)은 **코드 상수**다
 * (src/lib/domain/customer-portal-forms.ts 의 `CUSTOMER_PORTAL_FORMS`). 열 구성은
 * 그 회사와 합의한 양식이라 코드에 있어야 시험이 붙는데, **사람이 화면에서 켜고
 * 끄는 값**은 코드에 둘 수 없다. 그래서 「목록은 코드에, 값만 DB 에」를 그대로
 * 따른다 — 이 표가 그 «값» 쪽이다.
 *
 * ■ 🔴 양식 id 는 **유일 색인**이고, 기본키는 따로 둔 uuid 다
 *
 * 양식 id 하나로 행이 정해지므로 그 글자를 그대로 기본키로 삼고 싶지만, 🔴 그러면
 * **감사 로그가 이 행을 가리키지 못한다** — `audit_logs.target_record_id` 가
 * `uuid NOT NULL` 이다(실측 2026-12-14). 글자를 넣으면 **타입은 `string` 이라
 * tsc 가 통과시키고 저장할 때 DB 가 거절한다** — 끄는 순간에야 터지는 모양이다.
 * 그래서 이 저장소의 같은 꼴(`ui_text_overrides` · `badge_visibility_settings`)을
 * 따른다: **uuid 기본키 + 업무 열쇠에 유일 색인.**
 *
 * 🔴 **여기에 들어갈 수 있는 글자를 check 로 묶지 않는다** — 양식 목록은 코드가
 * 갖고(그 파일의 resolvePortalFormForCustomer 주석), DB 에 한 벌 더 적으면 양식을
 * 더할 때마다 마이그레이션이 하나씩 는다. 등록부에 없는 글자의 행은 아무도 읽지
 * 않는다.
 *
 * ■ 🔴 **행이 없어도 돌아간다 — 없으면 「켬」이다**
 *
 * 설치 직후에는 한 행도 없고, 코드에 양식을 하나 더해도 그 양식의 행은 없다.
 * 그때 「꺼짐」으로 읽히면 **아무 오류 없이 날짜가 안 나가기** 시작한다. 그래서
 * 마이그레이션에서 세 행을 미리 넣지 **않고**, 읽는 길 한 곳이
 * 「없으면 켬」을 책임진다 — src/lib/domain/customer-portal-form-settings.ts 의
 * `resolvePortalFormSettings`. 미리 넣어 두면 그 기본값이 실제로는 한 번도 안
 * 쓰여서, 양식이 늘어난 날 처음 돌다가 틀린다.
 *
 * ■ 지금 칸이 하나뿐이라도 표로 둔다
 *
 * 「양식마다의 설정」이라는 축이 생긴 것이고, 다음 설정은 칸 하나를 더하는 일이
 * 된다. 칸마다 표를 만들면 같은 축이 표 여럿으로 흩어진다.
 */
export const customerPortalFormSettings = pgTable(
  "customer_portal_form_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    /** `CUSTOMER_PORTAL_FORMS` 의 양식 id — `ICD` · `INVENIA` · `JUSUNG`. */
    formId: text("form_id").notNull(),

    /**
     * 이 양식의 비고 칸에 **사내 목표 완료일**을 함께 내보내는가.
     *
     * 🔴 끄면 그 양식의 **모든 줄**에서 화면 미리보기도, 고객사 엑셀의 그 줄도 함께
     * 사라진다 — 둘이 같이 움직여야 한다(「화면 표와 고객사 엑셀이 같은 글자」,
     * 2026-11-26 결정). 판정은 domain/customer-portal-target-date-note.ts 한 곳이다.
     *
     * 🔴 **DB 의 비고(`repair_case_customer_status.note`)는 켜든 끄든 한 글자도 안
     * 바뀐다.** 이 칸이 바꾸는 것은 «내보낼 때 합치는가»뿐이다.
     *
     * 기본값이 `true` 인 까닭은 위 머리말과 같다 — 이 기능은 2026-12-14 에 세 양식
     * 모두에 켜진 채로 들어갔고, 행이 없는 상태가 곧 그때와 같은 상태여야 한다.
     */
    showsInternalTargetDate: boolean("shows_internal_target_date")
      .notNull()
      .default(true),

    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * 누가 마지막으로 바꿨나. 🔴 `on delete restrict` 는 이 파일의 다른 표 넷과 같은
     * 관례다 — 설정을 바꾼 사람을 지우면서 「누가 껐는지」가 조용히 사라지면, 고객사
     * 파일에서 날짜가 빠진 까닭을 되짚을 길이 없다.
     */
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  },
  // 🔴 양식 하나에 행 하나다. 둘이면 어느 쪽이 켬인지 읽는 쪽이 정해야 하고,
  //    그 판단이 생기는 순간 「껐는데 안 꺼지는」 양식이 생긴다.
  (table) => [
    uniqueIndex("customer_portal_form_settings_form_id_unique").on(table.formId),
  ]
);

/**
 * 마지막으로 밖에 내보낸 시각 — 스냅샷 동기화의 기록.
 *
 * 표가 아니라 링크 행에 칸으로 둘 수도 있었지만, 링크는 담당자가 만드는 것이고
 * 이건 기계가 적는 것이라 섞지 않는다. 지금은 「지금 내보내기」가 언제 돌았는지
 * 화면에 보여주는 데만 쓴다.
 */
export const customerPortalSyncLog = pgTable("customer_portal_sync_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerLinkId: uuid("customer_link_id")
    .notNull()
    .references(() => customerRepairLinks.id, { onDelete: "cascade" }),
  itemCount: integer("item_count").notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 씨앗으로 넣을 기본 일곱. 사용자가 정한 말을 그대로 쓴다. */
export const DEFAULT_CUSTOMER_STATUS_LABELS = [
  "점검대기",
  "점검중",
  "PO대기중",
  "수리 대기",
  "수리 중",
  "수리 완료",
  "출하대기",
] as const;
