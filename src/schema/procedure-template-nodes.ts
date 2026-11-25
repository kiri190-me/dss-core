import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { procedureTemplates } from "./procedure-templates";

/**
 * Closed 9-value set per this task's brief. CHECKLIST is the single
 * container node a large cell-anchored inspection form (e.g. (MB) 외관 및
 * 내부 검사) imports into — its sub-sections/items live in
 * procedure_checklist_sections/items, not as separate nodes.
 * TROUBLESHOOTING plays the same container role for a symptom matrix (e.g.
 * (MB) 수리) — see procedure_troubleshooting_entries. Escalation-to-
 * manufacturer nodes (Phase 1 report §2) are represented as an ordinary
 * CORRECTIVE_ACTION node — a distinct ESCALATION type was considered and
 * deliberately dropped to keep this enum matching exactly what this task
 * specified.
 */
export const procedureNodeTypeEnum = pgEnum("procedure_template_node_type", [
  "START",
  "TASK",
  "INSPECTION",
  "DECISION",
  "CORRECTIVE_ACTION",
  "CHECKLIST",
  "TROUBLESHOOTING",
  "DOCUMENT_REFERENCE",
  "END",
]);

/**
 * Immutable once the owning template is PUBLISHED/ARCHIVED — enforced by
 * the mutation layer (procedure-templates.ts), which re-checks the owning
 * template's status inside the same transaction before allowing any write
 * here, never trusting a UI-only guard.
 *
 * source_worksheet/source_shape_id/source_cell_range preserve exactly where
 * this node came from in the original workbook (this task's traceability
 * requirement) — populated for EXCEL_IMPORT templates, left null for
 * MANUAL ones.
 */
export const procedureTemplateNodes = pgTable(
  "procedure_template_nodes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    procedureTemplateId: uuid("procedure_template_id")
      .notNull()
      .references(() => procedureTemplates.id, { onDelete: "restrict" }),
    // Stable within the template, independent of the DB id — e.g.
    // "sheet03-shape14". Uniqueness enforced below; the importer detects and
    // reports a collision as a "duplicate node code" validation issue
    // *before* attempting the insert (see the importer), so this index is a
    // defense-in-depth backstop, not the primary detection path.
    nodeCode: text("node_code").notNull(),
    nodeType: procedureNodeTypeEnum("node_type").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    objective: text("objective"),
    preparation: text("preparation"),
    toolsAndEquipment: text("tools_and_equipment"),
    safetyCaution: text("safety_caution"),
    instructions: text("instructions"),
    expectedNormalResult: text("expected_normal_result"),
    ngSymptoms: text("ng_symptoms"),
    recommendedCorrectiveAction: text("recommended_corrective_action"),
    acceptanceCriteria: text("acceptance_criteria"),
    workerMayAddNextTask: boolean("worker_may_add_next_task")
      .notNull()
      .default(true),
    /**
     * 2026-11-04 — END 노드에서 **다른 절차로 이어가기**(A/S 줄기 B ④).
     *
     * 🔴 비어 있는 것이 기본이고, 비어 있으면 지금까지와 한 치도 다르지 않게
     * 동작한다. 기존 END 행은 한 행도 안 바뀐다. 노드 종류 enum(위의 닫힌 9값)을
     * 늘리지 않으려고 칸으로 푼 것이다 — 열 번째 값을 더하면 갈래 수가 박힌
     * 코드·주석·시험 네 군데를 전부 따라 고쳐야 한다.
     *
     * 🔴 **담기는 값은 판 하나인데, 읽는 쪽은 계열로 푼다.** FK 가 걸려야 없는
     * 절차를 가리키는 일을 DB 가 막아 주므로 id 를 담는다. 그러나 실행할 때는
     * 이 id 를 그대로 열지 않고 그 행의 `code`(계열)를 읽어 **그 계열의 지금
     * 게시본**을 연다 — 절차는 계속 개정되고, 판을 콕 집어 두면 그 판이
     * [만료됨]으로 내려가는 날 이 절차를 가리키는 END 를 전부 손으로 다시
     * 지정해야 하기 때문이다. 푸는 규칙은 A/S 의
     * `src/lib/domain/procedure-next-procedure-link.ts` 한 곳에 있다.
     *
     * 🔴 END 가 **아닌** 노드에 값이 들어가면 안 된다. DB 는 그것을 막지 않는다 —
     * CHECK 로 적으면 drizzle 의 sql 템플릿이 상수를 바인딩 자리로 구워 돌릴 수
     * 없는 마이그레이션이 나온 전례가 있다. 막는 자리는 위 모듈과 쓰기 경로다.
     *
     * 🔴 `onDelete: "restrict"` 라서 **가리켜진 절차는 완전삭제가 거부된다.**
     * 그래서 A/S 의 삭제 판정(countProcedureTemplateReferences)이 이 칸을
     * **반드시 함께 세야** 한다 — 안 세면 휴지통에서 영영 안 사라지는 행이 생기고,
     * 오류도 안 나서 아무도 신고하지 않는다.
     */
    nextProcedureTemplateId: uuid("next_procedure_template_id").references(
      () => procedureTemplates.id,
      { onDelete: "restrict" }
    ),
    /**
     * 2026-11-22 — 이 노드가 가리키는 **사내 서류 한 자리**. 「수리 관련」 공유폴더
     * (`REPAIR_DOCS_ARCHIVE_DIR`) 기준 **상대 경로**다.
     *
     * 🔴 **파일을 받아 두지 않고 자리만 적는다.** 제품 모델 관리의
     * `product_model_share_docs` 와 같은 생각이고(올려 두면 같은 파일이 노드 수만큼
     * 복사되고, 사내에서 원본을 고쳐도 앱에 담긴 사본은 그대로 남는다), 담기는 값의
     * 뜻도 그 표의 `relative_path` 와 **같다** — 아래 CHECK 가 그 표에서 글자 그대로
     * 베껴 온 것인 까닭이다.
     *
     * ── 왜 `relative_path` 가 아니라 `share_doc_relative_path` 인가 ──────────
     * 이 표에는 자리를 가리키는 칸이 이미 셋 있다(source_worksheet ·
     * source_shape_id · source_cell_range — 원본 워크북의 어디서 왔는가). 거기에
     * 맨 `relative_path` 를 더하면 **무엇의 상대 경로인지**가 칸 이름에서 안 읽힌다.
     * 앞의 `share_doc_` 은 제품 모델 쪽 두 표(`*_share_docs`)와 같은 것임을 가리킨다.
     *
     * 🔴 **기준 루트는 행에 담지 않는다.** 루트 설정은 **쌍**이고 값이 서로 다르다 —
     * `REPAIR_DOCS_ARCHIVE_DIR`(서버가 읽을 경로, 운영에서는 컨테이너 안 경로)과
     * `REPAIR_DOCS_ARCHIVE_UNC_ROOT`(사람 PC 탐색기가 보는 UNC, 폴더 열기 도우미의
     * 설치본에만 심긴다). 까닭은 `src/lib/storage/repair-docs-archive.ts` 머리말에
     * 있다. 행마다 루트를 담으면 둘 중 어느 쪽을 담았는지 알 수 없게 되고, 루트가
     * 바뀌는 날 모든 행을 고쳐야 한다.
     *
     * 🔵 **NULL 이 기본이다** — 아무것도 안 가리킨 노드가 보통이고, 지금 있는 행은
     * 한 행도 안 바뀐다. 빈 문자열은 들어오면 안 된다(NULL 과 `""` 가 같은 뜻인 칸은
     * 읽는 자리마다 다르게 풀린다). 아래 CHECK 의 「길이 1 이상」이 그것을 막는다.
     *
     * 🔴 **노드당 하나 · 파일만**(사용자 결정 2026-11-22). 여럿이면 표를 따로 만들어야
     * 했고, 폴더까지 담으면 제품 모델 쪽처럼 `entry_kind`(FILE · FOLDER) 한 칸이 더
     * 필요했다. 둘 다 안 하기로 정해서 **칸 하나**로 끝난다. 🔵 그 결정이 뒤집히는
     * 날은 이 칸을 표로 옮겨 심어야 하고, 그때 본보기는 제품 모델 쪽 표 둘이다.
     *
     * 🔴 **들어온 글자 그대로 담는다**(다듬어 담지 않는다). 공유폴더의 실제 이름에는
     * 공백이 두 칸인 폴더도 있고, 그 이름으로 이어야 열린다 — 다듬은 이름으로 이으면
     * 없는 파일이 된다(`domain/share-folder-naming.ts` 머리말: 「비교할 때만 다듬고,
     * 경로를 이을 때는 디스크의 실제 이름을 쓴다」).
     *
     * 🔴 **노드 종류를 가리지 않는다.** DOCUMENT_REFERENCE 만 갖게 CHECK 로 묶지
     * 않았다 — 쓰는 분이 「노드에」라고만 정했고(검사 노드에 체크시트 양식을 다는
     * 쓰임이 바로 나온다), enum 값을 상수로 적은 CHECK 는 **바로 위
     * next_procedure_template_id 칸 주석**이 적어 둔 그 전례에 걸린다(상수를
     * 끼워 넣으면 drizzle 이 바인딩 자리로 굽는다).
     *
     * 🔴 **이번 조각은 칸까지다.** 고르기 창 · 서버 액션 · 여는 단추는 다음 조각이다.
     * 지금 이 칸을 쓰는 코드는 **판 복제 한 줄뿐**이다(mutations/procedure-templates.ts
     * 의 createNewDraftVersion — 개정해도 가리킴이 안 사라지게).
     */
    shareDocRelativePath: text("share_doc_relative_path"),
    positionX: doublePrecision("position_x").notNull().default(0),
    positionY: doublePrecision("position_y").notNull().default(0),
    // Phase 4A editor — 사용자 배치 (user layout) override, entirely separate
    // from position_x/position_y so the original source-imported (or
    // parent-version-cloned) coordinates are never overwritten. Null means
    // "never repositioned by a reviewer yet"; a node with a null override
    // always falls back to position_x/position_y for rendering. Only ever
    // written by the editor's explicit "저장" (save layout) action — never
    // on every pointer movement, and never backfilled for existing nodes.
    userPositionX: doublePrecision("user_position_x"),
    userPositionY: doublePrecision("user_position_y"),
    sortOrder: integer("sort_order").notNull().default(0),
    sourceWorksheet: text("source_worksheet"),
    sourceShapeId: text("source_shape_id"),
    sourceCellRange: text("source_cell_range"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("procedure_template_nodes_template_code_unique").on(
      table.procedureTemplateId,
      table.nodeCode
    ),
    index("procedure_template_nodes_template_id_idx").on(
      table.procedureTemplateId
    ),
    // 🔴 역방향으로 센다 — "이 절차를 가리키는 END 가 있는가"를 삭제 판정이
    //    매번 물어야 하는데, 그 조회는 이 칸을 **조건**으로 쓴다(위 칸 주석).
    //    대부분의 행이 null 이라 부분 인덱스로 둔다.
    index("procedure_template_nodes_next_template_idx")
      .on(table.nextProcedureTemplateId)
      .where(sql`${table.nextProcedureTemplateId} IS NOT NULL`),
    /**
     * 🔴 가리킨 자리의 **모양**. `product_model_share_docs_relative_path_shape` 에서
     * **글자 그대로 베껴 온 식**이고, 앞에 `IS NULL OR` 한 겹만 더 있다(저쪽은 NOT NULL
     * 칸이고 이쪽은 안 가리킨 노드가 기본이다). 🔴 **세 벌이 같은 식이어야 한다** —
     * 제품 모델 표 · 여기 · repair_case_flowchart_nodes. 한 곳을 고치는 날 나머지 둘을
     * 함께 본다(지킴이 시험: `src/lib/db/schema/flowchart-node-share-doc-path-shape.test.ts`).
     *
     * 일곱 줄이 각각 막는 것:
     *   · `IS NULL OR` — 안 가리킨 노드. 이 칸의 기본이다.
     *   · 길이 1..400 — 빈 값과 터무니없는 값. (실제 한도는 OS 가 정한다 — 윈도우
     *     탐색기의 260 자는 루트까지 합한 길이라 DB 가 대신 셀 수 없다.)
     *   · `= btrim(…)` — 앞뒤 공백. 눈에 안 보이는 차이로 두 줄이 생기는 것을 막는다.
     *   · `strpos(…, chr(92)) = 0` — **역슬래시 금지.** 윈도우 경로나 UNC
     *     (`\\192.168.0.222\…`)를 그대로 붙여 넣은 값이 여기서 걸린다. 글자를
     *     `chr(92)` 로 적은 것은 일부러다 — 역슬래시는 TS → SQL 로 가는 동안 겹수가
     *     조용히 바뀐다.
     *   · `!~ '[|<>"?*:]'` — 윈도우가 이름에 허용하지 않는 글자. `:` 가 걸리므로
     *     `C:/…` 같은 절대 경로도 여기서 막힌다.
     *   · `!~ '[[:cntrl:]]'` — 제어문자(줄바꿈 · 탭 · 방향 뒤집기).
     *   · `!~ '(^/)|(/$)|(//)'` — 앞뒤 슬래시와 빈 마디.
     *   · `!~ '(^|/)[.]{1,2}(/|$)'` — `.` · `..` 마디. **루트를 거슬러 오르는 값이
     *     표에 들어오지 않는다.** 점으로 시작하는 이름(`.hidden`)은 그대로 통과한다.
     *
     * 🔵 인덱스는 두지 않는다 — 이 칸은 **노드를 읽으면 따라오는 값**이지 조회 조건이
     * 아니다(「이 파일을 가리키는 노드가 있는가」를 묻는 자리가 아직 없다). 생기는 날
     * 그 조회를 보고 넣는다.
     */
    check(
      "procedure_template_nodes_share_doc_relative_path_shape",
      sql`${table.shareDocRelativePath} IS NULL OR (
        char_length(${table.shareDocRelativePath}) BETWEEN 1 AND 400
        AND ${table.shareDocRelativePath} = btrim(${table.shareDocRelativePath})
        AND strpos(${table.shareDocRelativePath}, chr(92)) = 0
        AND ${table.shareDocRelativePath} !~ '[|<>"?*:]'
        AND ${table.shareDocRelativePath} !~ '[[:cntrl:]]'
        AND ${table.shareDocRelativePath} !~ '(^/)|(/$)|(//)'
        AND ${table.shareDocRelativePath} !~ '(^|/)[.]{1,2}(/|$)'
      )`
    ),
  ]
);
