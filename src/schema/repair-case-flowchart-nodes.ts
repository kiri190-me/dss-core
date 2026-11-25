import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { repairCaseFlowcharts } from "./repair-case-flowcharts";

/**
 * Phase 5C-6A — closed node-type set for manually-authored case flowcharts.
 * Deliberately narrower than procedure_template_node_type: CHECKLIST/
 * TROUBLESHOOTING are container types whose real content lives in
 * procedure_checklist_sections/procedure_troubleshooting_entries, which have
 * no case-flowchart analog (a case flowchart is never imported and has no
 * child-content authoring path for those types). This is an independently
 * owned Postgres enum — never the same type object as
 * procedure_template_node_type, even though the value set mirrors
 * MANUAL_TECHNICAL_NODE_TYPE_CODES.
 */
export const repairCaseFlowchartNodeTypeEnum = pgEnum(
  "repair_case_flowchart_node_type",
  ["START", "TASK", "INSPECTION", "DECISION", "CORRECTIVE_ACTION", "DOCUMENT_REFERENCE", "END"]
);

/**
 * flowchart_id + a UNIQUE(flowchart_id, id) constraint below exist so
 * repair_case_flowchart_edges can composite-FK against (flowchart_id, id)
 * instead of id alone — see repair-case-flowchart-edges.ts's own doc
 * comment for why (cross-flowchart edge references must be rejected by the
 * database itself, not only by application-level checks).
 *
 * Hard-deleted only (no soft-delete columns here) — an individual node
 * delete is a real DELETE, always preceded by its own
 * repair_case_flowchart_edit_history row (same insert-history-then-delete
 * ordering the procedure-template editor already uses). Whole-flowchart
 * removal is a soft delete at the parent table instead; see
 * repair-case-flowcharts.ts.
 *
 * No sourceWorksheet/sourceShapeId/sourceCellRange, no sortOrder, no
 * separate user-position-override columns: unlike procedure_template_nodes,
 * a case flowchart is never Excel-imported and never version-cloned, so
 * there is no "source-imported position" to preserve separately from a
 * "reviewer override" — position_x/position_y is the one and only
 * authoritative placement, always written by the editor's save action.
 */
export const repairCaseFlowchartNodes = pgTable(
  "repair_case_flowchart_nodes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    flowchartId: uuid("flowchart_id")
      .notNull()
      .references(() => repairCaseFlowcharts.id, { onDelete: "cascade" }),
    nodeType: repairCaseFlowchartNodeTypeEnum("node_type").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    instructions: text("instructions"),
    /**
     * 2026-11-22 — 이 노드가 가리키는 **사내 서류 한 자리**. 「수리 관련」 공유폴더
     * (`REPAIR_DOCS_ARCHIVE_DIR`) 기준 **상대 경로**다.
     *
     * 🔴 **까닭은 procedure_template_nodes.share_doc_relative_path 와 글자 그대로
     * 같다** — 왜 파일을 안 받아 두는지, 왜 기준 루트를 행에 안 담는지(설정이 **쌍**
     * 이다), 왜 칸 이름에 `share_doc_` 이 붙는지, 왜 들어온 글자를 안 다듬는지,
     * 왜 노드 종류를 안 가리는지. 그쪽 칸 주석을 읽어라. 여기서 되풀이하지 않는 것은
     * **두 벌이 서로 어긋나는 것이 가장 나쁘기 때문**이다(제품 모델 쪽 표 둘이 쓰는
     * 그 방식 그대로다). 🔴 그쪽이 바뀌는 날 이 칸도 함께 본다.
     *
     * 🔵 **NULL 이 기본이다** — 아무것도 안 가리킨 노드가 보통이고, 지금 있는 행은 한
     * 행도 안 바뀐다.
     *
     * ── 🔵 기술 절차 쪽과 **다른 것 하나** ─────────────────────────────────
     * 이 표는 판 복제가 없다(머리말: 「never version-cloned」). 그래서 기술 절차
     * 쪽에서 복제 목록에 한 줄 더해야 했던 일이 여기에는 없다 — 이 칸을 쓰는 코드는
     * 지금 저장소에 **한 줄도 없다**. 고르기 창 · 서버 액션 · 여는 단추는 다음 조각이다.
     */
    shareDocRelativePath: text("share_doc_relative_path"),
    positionX: doublePrecision("position_x").notNull().default(0),
    positionY: doublePrecision("position_y").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("repair_case_flowchart_nodes_flowchart_id_idx").on(table.flowchartId),
    uniqueIndex("repair_case_flowchart_nodes_flowchart_id_id_unique").on(
      table.flowchartId,
      table.id
    ),
    /**
     * 🔴 가리킨 자리의 **모양**. `product_model_share_docs_relative_path_shape` 에서
     * 베껴 왔고, `procedure_template_nodes_share_doc_relative_path_shape` 와는
     * 이름 말고 **한 글자도 다르지 않아야 한다.** 일곱 줄이 각각 무엇을 막는지는
     * 기술 절차 쪽 CHECK 주석에 적어 두었다 — 여기 또 적으면 두 벌이 어긋난다.
     * 🔴 셋이 같은 식인지는 지킴이 시험이 본다
     * (`src/lib/db/schema/flowchart-node-share-doc-path-shape.test.ts`).
     */
    check(
      "repair_case_flowchart_nodes_share_doc_relative_path_shape",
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
