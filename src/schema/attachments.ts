import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { productModelKindEnum, productModels } from "./product-models";
import { quotes } from "./quotes";
import { repairCases } from "./repair-cases";
import { users } from "./users";

/**
 * ============================================================================
 * 첨부 파일 — 이 표가 무엇이고, 무엇이 아닌가
 * ============================================================================
 * **이 표에 파일 내용은 들어오지 않는다.** 바이너리는 디스크에 있고
 * (저장 루트: C:\DSS-AS-DATA\uploads), 이 표는 그 파일이 무엇인지 · 어디 있는지 ·
 * 누가 언제 올렸는지만 적는다. bytea/large object 컬럼은 일부러 두지 않았다 —
 * 회로도·펌웨어·오실로스코프 덤프처럼 큰 파일이 들어올 자리라 DB에 넣으면
 * 백업과 복제가 감당하지 못한다.
 *
 * 지금까지 첨부는 "데모"였다. 화면과 분류는 있었지만 파일 내용을 읽는 코드가
 * 저장소에 한 줄도 없었고, 메타데이터는 브라우저 localStorage에만 있었다
 * (src/lib/domain/local/attachments/attachment-types.ts). 이 표가 그 데모를
 * 실제 저장으로 바꾸는 첫 단계이며, **이번 단계는 표와 권한 자리를 만드는
 * 데까지다** — 업로드·다운로드·저장소 어댑터는 다음 단계다.
 *
 * ── 첨부 대상은 접수 건 · 제품 모델 · 견적서 · 제품 종류 넷이다 ─────────
 * 처음에는 A/S 접수 건 하나뿐이었다. 여기에 **제품 모델**(product_models)이
 * 더해졌다 — 모델의 외형 사진과 회로도를 붙이기 위해서다. 대상이 둘이 된
 * 지금도 다형 참조(owner_type + owner_id)를 쓰지 않는다: 그 구조는 외래키를
 * 포기해야 하고, 그러면 지금 ON DELETE SET NULL 이 공짜로 해 주는 일을
 * 애플리케이션 코드가 손으로 해야 한다. 대신 **주인 후보마다 NULL 허용 FK
 * 컬럼을 하나씩 두고, 둘이 동시에 차는 것만 CHECK 로 막는다**(아래
 * attachments_owner_not_both 참조).
 *
 * 셋째 주인은 **견적서**(quotes)다(2026-09-15) — [새 견적서] · [견적서 수정]에서
 * 결재 사인이 들어간 PDF 와 손으로 만든 엑셀 견적서를 붙이기 위해서다(견적서마다
 * 결재 PDF 1개 + 엑셀 1개). 앞의 두 주인과 똑같은 방식이다 — NULL 허용 FK 칸 하나,
 * 부분 인덱스 하나, 기존 CHECK 를 고쳐 쓰지 않고 **따로 더한** CHECK 하나
 * (attachments_quote_owner_alone).
 *
 * 넷째 주인은 **제품 종류**(제너레이터 / 매쳐 / Total Controller)다(2026-10-06) —
 * 모델 하나가 아니라 종류 전체가 공유하는 공통 서류를 붙이기 위해서다. 앞의 셋과
 * 다른 점이 하나 있다: 이 주인은 **행이 아니라 분류**라 FK 가 없다(product_model_kind
 * 컬럼 주석 참조). 나머지는 같은 방식이다 — NULL 허용 칸 하나, 부분 인덱스 하나,
 * 기존 CHECK 를 고쳐 쓰지 않고 **따로 더한** CHECK 하나(attachments_kind_owner_alone).
 * 이번 단계는 **자리를 만드는 데까지다** — 이 칸을 채우는 화면과 업로드 통로는 다음이다.
 *
 * 같은 표를 쓰는 것도 의도된 선택이다. 백업 스크립트(scripts/backup-attachments.ts)가
 * 이 표를 조건절 없이 통째로 읽고 저장 루트 전체를 훑기 때문에, 같은 표에
 * 얹으면 백업·SHA-256 대조·휴지통·중복 판단·감사 기록이 손대지 않은 채
 * 그대로 따라온다. 표를 따로 만들면 그 다섯을 전부 두 벌 만들어야 한다.
 *
 * 작업기록(repair_case_work_records)이나 결재(repair_case_approvals)에 붙는
 * 첨부는 여전히 만들지 않는다. 교산 승인 증빙 첨부도 폐기된 설계라
 * shipment_approval_id 컬럼이 없다.
 *
 * ── stored_path 에는 절대경로를 넣지 않는다 ──────────────────────────────
 * 저장 루트 기준 **상대 경로**만 넣는다(예: "2026/08/<uuid>.jpg").
 * "C:\DSS-AS-DATA\uploads\2026\08\..." 처럼 루트를 통째로 적으면, 저장소를
 * NAS나 다른 드라이브로 옮기는 순간 이 표의 **모든 행을 UPDATE 해야 한다.**
 * 루트는 설정값 하나로 남기고 행에는 루트 아래의 자리만 적어 두면, 이전은
 * 파일을 복사하고 설정 한 줄을 바꾸는 일이 된다.
 *
 * original_file_name 도 디스크 경로에는 쓰지 않는다. 사용자가 올린 이름에는
 * 경로 구분자나 "..", 윈도우 예약어가 섞일 수 있어 그대로 파일명으로 쓰면
 * 저장 루트 밖으로 나가는 경로가 만들어진다. 표시와 다운로드 시 파일명으로만
 * 쓰고, 디스크의 이름은 stored_path 가 따로 정한다.
 *
 * ── 접수 건이 영구 삭제돼도 파일 기록은 남는다 ───────────────────────────
 * repair_case_id 는 NULL 을 허용하고 ON DELETE SET NULL 이다. 접수 건을
 * 영구 삭제하면 **연결만 끊기고** 이 행도 디스크의 실물도 그대로 남는다.
 * repair_case_approvals 가 같은 이유로 같은 방식을 쓴다(그 파일의 주석 참조) —
 * 그쪽은 "승인 결정은 역사적 사실"이라서였고, 여기서는 지운 뒤에야 필요해지는
 * 증빙(고객 분쟁, 반입 상태 사진)이 접수 건과 함께 사라지면 안 되기 때문이다.
 * NOT NULL + RESTRICT 로 두면 접수 건 영구 삭제 자체가 DB 레벨에서 막힌다.
 *
 * ── PII ──────────────────────────────────────────────────────────────────
 * 이 표의 컬럼에는 고객 연락처가 없다. 다만 original_file_name 과 description
 * 은 사람이 자유롭게 적는 값이라 고객사명·담당자명이 섞일 수 있다 — 로그나
 * 오류 보고로 그대로 내보내지 않는다.
 * ============================================================================
 */

/**
 * 값·순서 모두 src/lib/domain/attachment-category.ts 의
 * ATTACHMENT_CATEGORY_CODES 와 정확히 같아야 한다. 스키마 레이어는 도메인
 * 레이어를 import 하지 않는 규칙이라(repair-cases.ts 의 billingTypeEnum 주석)
 * 값을 복제해 두고, 어긋남은 attachment-category.test.ts 가 잡는다.
 * 둘 중 하나를 바꾸면 반드시 같이 바꿀 것.
 */
export const attachmentCategoryEnum = pgEnum("attachment_category", [
  "INTAKE_PHOTO",
  "EXTERNAL_CONDITION",
  "IN_REPAIR",
  "AFTER_REPAIR",
  "SHIPMENT_PHOTO",
  "INSPECTION_REPORT",
  "REPAIR_REPORT",
  "QUOTE",
  "KYOSAN_DOCUMENT",
  "CUSTOMER_DOCUMENT",
  "OSCILLOSCOPE_DATA",
  "LOG_FILE",
  "FIRMWARE",
  "CIRCUIT_DIAGRAM",
  // 화면 사진(2026-09-13). 지금은 어느 주인에도 붙지 않는다(domain/attachment-category.ts
  // 의 OWNERLESS_ATTACHMENT_CATEGORIES) — 이미 이 값으로 저장된 행이 있어 값은 남긴다.
  // 기타 **앞**에 둔다 — 기타는
  // 언제나 목록의 맨 끝이다(attachment-category.test.ts). 중간에 끼운 값은
  // drizzle-kit 이 `ADD VALUE ... BEFORE 'OTHER'` 로 만든다 — 0047(IN_REPAIR 등)·
  // 0083(QUOTE)과 같은 방식이고, 지우고 다시 만드는 일이 없다.
  "SCREENSHOT",
  // 견적서에 붙는 두 칸 — 결재 견적서 PDF · 수기 견적서 엑셀(2026-09-15). 둘 다
  // 기타 **앞**이고 `ADD VALUE ... BEFORE 'OTHER'` 로 더해진다(0099). 위 QUOTE 와는
  // 다른 것이다 — 그쪽은 수리 건 파일의 분류 이름이고 뜻을 바꾸지 않는다.
  "SIGNED_QUOTE_PDF",
  "QUOTE_EXCEL",
  // 제품 모델 전용 기본 자료 셋 — 파라미터 · 통전검사 · 점검표(2026-09-30). 셋 다
  // 기타 **앞**이고 `ADD VALUE ... BEFORE 'OTHER'` 로 더해진다. 주인은 제품 모델
  // 하나뿐이다(domain/attachment-category.ts 의 PRODUCT_MODEL_ONLY_CATEGORIES) —
  // 접수 건 파일 탭에는 나오지 않는다.
  "PARAMETER",
  "POWER_TEST",
  "CHECKLIST",
  // 통문증(2026-10-01) — 고객사 주성엔지니어링이 발행하는 반출·환입 서류이고
  // 장비와 함께 들어온다. 주성 것이 대표적일 뿐 **다른 고객사도 통문증을 쓴다 —
  // 이 분류는 고객사를 가리지 않는다**(2026-10-01 사용자). 「주성 건에서만 보이게」
  // 좁히지 말 것. 기타 **앞**이고 `ADD VALUE ... BEFORE 'OTHER'` 로
  // 더해진다(0109) — 0097(SCREENSHOT) · 0099(견적서 두 칸) · 0106(모델 기본 자료
  // 셋)과 같은 방식이고, 지우고 다시 만드는 일이 없다.
  //
  // 주인은 **접수 건 하나뿐이다**(domain/attachment-category.ts 의
  // REPAIR_CASE_ONLY_CATEGORIES) — 들어온 그 건의 서류라 모델마다 한 벌 두는
  // 자료가 아니고, 견적서 두 칸과도 관계가 없다. 제품 모델 · 견적서 화면에는
  // 나오지 않는다.
  //
  // 영문 코드는 이 저장소가 이미 쓰는 말이다 — 통문번호를 A/S 쪽
  // domain/customer-portal-forms.ts 가 `passNumber`(「통문번호」)로 적는다.
  "PASS_SLIP",
  // 수리 의뢰서(2026-10-19) — 고객이 수리를 맡기며 함께 보내는 의뢰 서류다.
  // 기타 **앞**이고 `ADD VALUE ... BEFORE 'OTHER'` 로 더해진다(0118) —
  // 0097(SCREENSHOT) · 0099(견적서 두 칸) · 0106(모델 기본 자료 셋) ·
  // 0109(통문증)와 같은 방식이고, 지우고 다시 만드는 일이 없다.
  //
  // 주인은 **접수 건 하나뿐이다**(domain/attachment-category.ts 의
  // REPAIR_CASE_ONLY_CATEGORIES — 바로 위 PASS_SLIP 과 같은 자리다). 그 건으로
  // 들어오는 서류라 모델마다 한 벌 두는 자료가 아니고, 견적서 두 칸과도 관계가
  // 없다. 제품 모델 · 종류 서류함 · 견적서 화면에는 나오지 않는다.
  //
  // 🔴 위 REPAIR_REPORT(「수리 보고서」)와 **다른 것이다.** 그쪽은 수리를 마치고
  // **우리가 만들어 고객에게 보내는** 문서이고, 이쪽은 수리를 맡기며 **고객이
  // 보내오는** 문서다. 코드가 닮아서 한쪽을 다른 쪽으로 고치기 쉽다 — 둘 다 남는다.
  "REPAIR_REQUEST",
  // DATA(2026-11-26 사용자: "분류에 DATA 도 추가") — 측정 자료처럼 그 건에서 나온
  // 날것의 자료를 넣는 자리다. 기타 **앞**이고 `ADD VALUE ... BEFORE 'OTHER'` 로
  // 더해진다(0134) — 0097(SCREENSHOT) · 0099(견적서 두 칸) · 0106(모델 기본 자료
  // 셋) · 0109(통문증) · 0118(수리 의뢰서)과 같은 방식이고, 지우고 다시 만드는
  // 일이 없다.
  //
  // 🔴 **이름표가 영문 `DATA` 인 것은 실수가 아니다.** 다른 분류는 모두 한글인데
  // 이것만 영문인 까닭은, 연락서 폴더 안에 이미 있는 **`DATA` 하위 폴더와 글자가
  // 같아야** 하기 때문이다(A/S 쪽 domain/contact-folder-naming.ts 의
  // CONTACT_FOLDER_DATA_FOLDER_NAME). 분류 폴더 이름은 **사람이 보는 이름표**를
  // 그대로 쓰므로(contactFolderCategoryFolderName), 이 분류로 올린 파일은
  // [DATA에 저장] 단추가 쓰는 그 폴더에 들어간다. 한글로 옮기면 폴더가 둘로 갈라진다.
  //
  // 주인은 **접수 건 하나뿐이다**(domain/attachment-category.ts 의
  // REPAIR_CASE_ONLY_CATEGORIES — PASS_SLIP · REPAIR_REQUEST 와 같은 자리다).
  // `DATA` 폴더는 그 건의 연락서 폴더 안에만 있는 자리라, 제품 모델 · 종류
  // 서류함 · 견적서에는 가리킬 폴더가 없다.
  "DATA",
  "OTHER",
]);

/**
 * 검사 엔진은 아직 없다 — 상태를 적을 자리만 먼저 만든다. 지금 들어오는 모든
 * 행은 NOT_SCANNED 이고, 그것이 "검사하지 않았다"는 사실의 기록이다.
 *
 * 데모 파일의 LocalMalwareScanStatus(NOT_SCANNED/PENDING/CLEAN/BLOCKED/ERROR)와
 * 뒤 두 값이 다르다. 승인된 설계가 INFECTED/FAILED 이고, 두 목록을 섞어 쓰지
 * 않는다. 마찬가지로 domain/types.ts 의 AttachmentMetadata.malwareScanStatus
 * (PENDING/CLEAN/INFECTED 세 값)와도 다른 타입이다.
 */
export const malwareScanStatusEnum = pgEnum("attachment_malware_scan_status", [
  "NOT_SCANNED",
  "PENDING",
  "CLEAN",
  "INFECTED",
  "FAILED",
]);

export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // NULL 허용 + ON DELETE SET NULL — 파일 정본이 접수 건보다 오래 산다.
    // 파일 헤더의 '접수 건이 영구 삭제돼도' 항목 참조.
    repairCaseId: uuid("repair_case_id").references(() => repairCases.id, {
      onDelete: "set null",
    }),
    // 제품 모델(장비 종류)에 붙는 파일 — 모델의 외형 사진과 회로도가 여기
    // 걸린다. 접수 건과 달리 **모델 첨부는 건마다가 아니라 모델마다 한 벌**이라,
    // 같은 회로도를 접수 건 수만큼 다시 올리지 않아도 된다.
    //
    // repairCaseId 와 같은 이유로 NULL 허용 + ON DELETE SET NULL 이다 — 파일
    // 정본이 모델보다 오래 산다. restrict 로 두면 모델 마스터 행을 영영 지울 수
    // 없고, cascade 로 두면 모델 하나를 지우는 실수가 그 모델의 회로도 전부를
    // 함께 지운다. 연결만 끊고 파일 기록과 디스크 실물은 남긴다.
    productModelId: uuid("product_model_id").references(() => productModels.id, {
      onDelete: "set null",
    }),
    // 견적서에 붙는 파일 — 결재 견적서 PDF · 수기 견적서 엑셀이 여기 걸린다
    // (2026-09-15). 한 견적서에 분류마다 한 파일이라는 규칙은 앱이 정한다
    // (domain/attachment-category.ts 의 QUOTE_ATTACHMENT_SLOT_CATEGORIES).
    //
    // 앞의 두 주인 칸과 같은 이유로 NULL 허용 + ON DELETE SET NULL 이다. 견적서는
    // 휴지통(소프트 삭제)을 쓰므로 평소에는 이 FK 가 돌 일이 없고, 영구 삭제될 때에만
    // 연결이 끊긴다 — 그때도 첨부 행과 디스크 실물은 남는다. cascade 로 두면 행만
    // 사라지고 실물이 주인도 기록도 없이 남고, restrict 로 두면 파일이 붙은 견적서를
    // 영구 삭제할 수 없다.
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "set null" }),
    /**
     * 넷째 주인 — **제품 종류**(제너레이터 / 매쳐 / Total Controller)(2026-10-06).
     *
     * 🔴 **앞의 세 주인과 생김새가 다르다. 이 주인은 행이 아니라 분류다.**
     * 그래서 FK 가 없고 ON DELETE SET NULL 도 없다 — 가리키는 대상이 다른 표의
     * 행이 아니라 enum 값이라, 지워질 주인 행이 애초에 없다. 앞의 세 칸이
     * SET NULL 로 지키려던 일("주인이 사라져도 파일 기록은 남는다")이 여기서는
     * 지킬 필요가 없는 일이 된다.
     *
     * 왜 필요한가: 모델 하나가 아니라 **종류 전체가 공유하는 공통 서류**를 붙이기
     * 위해서다(예: 제너레이터 공통 점검표). 바로 위 productModelId 주석이
     * "모델 첨부는 건마다가 아니라 모델마다 한 벌"이라 적은 것과 같은 결로, 이
     * 칸은 거기서 한 단 더 올라간다 — **종류마다 한 벌**이라, 같은 점검표를
     * 모델 수만큼 다시 올리지 않아도 된다.
     *
     * enum 은 product-models.ts 의 productModelKindEnum 을 **그대로 가져다 쓴다.**
     * 새로 만들지 않는 것은 이 저장소의 관례다 — quotes.labor_equipment_kind ·
     * repair_task_catalog.equipment_kind · repair_labor_settings.equipment_kind ·
     * power_test_tasks.equipment_kind 가 이미 같은 enum 을 재사용한다. 종류 목록이
     * 늘어나는 날 한 곳만 고치면 전부 따라온다.
     *
     * NULL 을 허용하는 까닭: 이 칸이 생기기 전의 행은 **전부 NULL** 이고(종류를
     * 받은 적이 없다), 주인이 접수 건·모델·견적서인 행도 이 칸은 비어 있는 것이
     * 정상이다. 나아가 주인이 아무도 없는 행 자체가 이 표의 정상 상태다(파일
     * 헤더의 '접수 건이 영구 삭제돼도' 항목). NOT NULL 로 둘 수 있는 값이 아니다.
     *
     * 이 칸을 실제로 채우는 화면·업로드 통로는 **아직 없다** — 이번 단계는 자리를
     * 만드는 데까지다.
     */
    productModelKind: productModelKindEnum("product_model_kind"),
    category:attachmentCategoryEnum("category").notNull(),
    // 사용자가 올린 그대로의 이름. 표시와 다운로드 파일명으로만 쓰고, 디스크
    // 경로를 만드는 데는 절대 쓰지 않는다(파일 헤더 참조).
    originalFileName: text("original_file_name").notNull(),
    // **저장 루트 기준 상대 경로.** 절대경로 금지 — 루트를 행마다 적으면
    // 저장소를 옮길 때 모든 행을 UPDATE 해야 한다(파일 헤더 참조).
    storedPath: text("stored_path").notNull(),
    // 섬네일/미리보기 파일의 상대 경로. 생성기가 아직 없어 이번 단계에서는
    // 항상 NULL 이다 — 나중에 컬럼을 새로 만들지 않으려고 자리만 둔다.
    previewPath: text("preview_path"),
    mimeType: text("mime_type").notNull(),
    // 상한은 앱에서 20MB 로 강제한다. 그런데도 integer 가 아니라 bigint 인
    // 이유는, 상한을 올리는 날 컬럼 타입을 바꾸지 않기 위해서다 — integer 로
    // 두면 2GB 에서 막히고, 그때의 ALTER 는 큰 표에서 잠금을 오래 잡는다.
    fileSize: bigint("file_size", { mode: "number" }).notNull(),
    // 업로드된 바이트의 SHA-256(소문자 hex). 같은 파일이 두 번 올라왔는지,
    // 디스크의 실물이 그대로인지 판단하는 유일한 근거다.
    checksumSha256: text("checksum_sha256").notNull(),
    malwareScanStatus: malwareScanStatusEnum("malware_scan_status")
      .notNull()
      .default("NOT_SCANNED"),
    description: text("description"),
    // 업로더가 비활성화되거나 퇴사해도 파일은 계속 열람된다(보안 정책).
    // 그래서 RESTRICT — users 행을 실제로 지우는 일 자체를 막는다. 이
    // 저장소의 다른 표들이 users 를 가리키는 방식과 같다.
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /**
     * 원본 파일이 **올린 사람 PC 에서 마지막으로 저장된 시각**(2026-09-30).
     * 바로 위 uploaded_at(우리 시스템에 들어온 때)과 **뜻이 다르다** — 제품 모델
     * 상세의 파일 목록이 둘을 나란히 보여 주는 것은 「이 양식이 언제 갱신된
     * 것인가」를 알기 위해서다(사용자 요청). 두 칸을 붙여 둔 것도 그래서다.
     *
     * 🔴 **NULL 을 허용한다. 그리고 그 NULL 을 메우지 않는다.**
     *   · 이 칸이 생기기 전에 올라온 행은 전부 NULL 이다 — 그 값을 받은 적이 없다.
     *     uploaded_at 으로 채우는 백필은 **하지 않는다**(사용자 결정): 그 순간
     *     "언제 저장된 양식인가"에 대한 거짓이 표에 박히고, 나중에 그것이 진짜
     *     값인지 메운 값인지 가릴 방법이 없다.
     *   · 지금 이 값을 실어 보내는 것은 **제품 모델 업로드 통로 하나뿐**이다.
     *     접수 건 · 견적서 · 교산 연락서 이식은 예전 그대로 부르고 그 행은 NULL 이다.
     *     칸은 주인을 가리지 않으므로 넓히는 날 통로 한 줄만 고치면 된다.
     *
     * 🔴 **값의 출처가 브라우저(File.lastModified)라 믿을 수 없다.** 올리는 PC 의
     * 시계가 틀리면 그대로 들어오고, 파일시스템이 수정 시각을 모르면 0 이나
     * 1980-01-01 같은 바닥값이 대신 온다. 그래서 표에 닿기 전에 걸러낸다 —
     * 규칙과 근거는 A/S 쪽 src/lib/domain/attachment-original-modified-at.ts 에
     * 한 벌로 있다. 걸러진 결과는 거절이 아니라 NULL 이다: **날짜 하나 때문에
     * 업로드가 막히는 길은 없다.**
     *
     * DB 레벨 CHECK 로 범위를 막지 않는 까닭: 경계(무엇이 터무니없는 값인가)는
     * "지금"에 기대는 판단이라 제약으로 굳히면 시간이 지나며 뜻이 달라지고,
     * 무엇보다 거절이 아니라 **빈칸**이 답이어야 해서 DB 가 던지는 것은 이 값이
     * 바라는 결말이 아니다.
     */
    originalModifiedAt: timestamp("original_modified_at", { withTimezone: true }),
    // 소프트 삭제 4컬럼 (DATABASE_DESIGN.md #8). 휴지통에 있는 동안 디스크의
    // 실물은 건드리지 않는다 — 복원이 파일을 되찾는 일이 아니라 플래그를
    // 되돌리는 일이어야 하기 때문이다.
    isDeleted: boolean("is_deleted").notNull().default(false),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    deleteReason: text("delete_reason"),
  },
  (table) => [
    // 접수 건 상세의 파일 탭이 매번 쏘는 질의다 — "이 건의 안 지워진 첨부".
    // 부분 인덱스인 것은 이 저장소의 휴지통 패턴이고
    // (repair_case_flowcharts_repair_case_id_not_deleted_idx 와 같은 모양),
    // 지워진 행이 인덱스에 남지 않아 목록 질의가 그만큼 가벼워진다.
    index("attachments_repair_case_id_not_deleted_idx")
      .on(table.repairCaseId)
      .where(sql`is_deleted = false`),
    // 모델 상세의 사진·회로도 목록이 쏘는 질의 — "이 모델의 안 지워진 첨부".
    // 위 접수 건 인덱스와 똑같은 모양의 부분 인덱스다.
    index("attachments_product_model_id_not_deleted_idx")
      .on(table.productModelId)
      .where(sql`is_deleted = false`),
    // 견적서의 결재 PDF · 엑셀 칸이 쏘는 질의 — "이 견적서의 안 지워진 첨부".
    // 위 두 인덱스와 똑같은 모양의 부분 인덱스다.
    index("attachments_quote_id_not_deleted_idx")
      .on(table.quoteId)
      .where(sql`is_deleted = false`),
    // 제품 종류 공통 서류 목록이 쏘는 질의 — "이 종류의 안 지워진 첨부".
    // 위 세 인덱스와 똑같은 모양의 부분 인덱스이고, 부분으로 두는 까닭은
    // 맨 위 접수 건 인덱스 주석에 적어 둔 것과 같다.
    index("attachments_product_model_kind_not_deleted_idx")
      .on(table.productModelKind)
      .where(sql`is_deleted = false`),
    // ── 주인은 둘일 수 없다 (하지만 없을 수는 있다) ─────────────────────
    // 파일 하나가 접수 건과 모델 양쪽에 동시에 걸리면 그 파일이 어느 폴더에
    // 사는지(stored_path 의 첫 마디가 repair-cases 인지 product-models 인지)가
    // 정해지지 않는다. 그 모순만 DB 가 직접 막는다.
    //
    // ⚠️ **XOR("정확히 하나")로 걸면 안 된다.** 위 두 컬럼이 모두
    // ON DELETE SET NULL 이라, 접수 건을 영구 삭제하면 repair_case_id 가 NULL 이
    // 되면서 **주인이 아무도 없는 행이 정상적으로 생긴다.** 그것은 이 표가
    // 일부러 허용하는 상태다(파일 헤더의 '접수 건이 영구 삭제돼도' 항목) —
    // XOR 로 걸면 그 삭제 자체가 DB 단에서 막혀 버린다. 지금 실측으로 그런 행은
    // 0건이지만 앞으로 생길 수 있는 정상 상태이므로, 막는 것은 "둘 다 찬 경우"
    // 하나뿐이다.
    check(
      "attachments_owner_not_both",
      sql`NOT (${table.repairCaseId} IS NOT NULL AND ${table.productModelId} IS NOT NULL)`
    ),
    // ── 견적서 주인도 혼자다 (2026-09-15) ────────────────────────────────
    // 셋째 주인(quote_id)이 차 있으면 앞의 두 주인은 비어 있어야 한다 — 파일이 사는
    // 폴더(quotes 인지 아닌지)가 하나로 정해져야 한다. 위 CHECK 는 **한 글자도
    // 고치지 않고** 이것을 따로 더한다. 두 CHECK 를 함께 읽으면 "셋 중 둘 이상이
    // 차는 일은 없다"가 된다.
    //
    // ⚠️ 여기도 **XOR 가 아니다.** 세 칸 모두 ON DELETE SET NULL 이라 주인 없는 행은
    // 정상 상태다(위 attachments_owner_not_both 주석).
    check(
      "attachments_quote_owner_alone",
      sql`${table.quoteId} IS NULL OR (${table.repairCaseId} IS NULL AND ${table.productModelId} IS NULL)`
    ),
    // ── 제품 종류 주인도 혼자다 (2026-10-06) ─────────────────────────────
    // 넷째 주인(product_model_kind)이 차 있으면 앞의 세 주인은 전부 비어 있어야
    // 한다 — 파일이 사는 폴더가 하나로 정해져야 하고, "이 파일은 종류 전체의
    // 공통 서류"와 "이 파일은 이 모델/이 건의 것"은 동시에 참일 수 없다.
    // 앞의 두 CHECK 는 **한 글자도 고치지 않고** 이것을 따로 더한다. 세 CHECK 를
    // 함께 읽으면 "넷 중 둘 이상이 차는 일은 없다"가 된다.
    //
    // ⚠️ 여기도 **XOR 가 아니다.** 앞의 세 칸이 ON DELETE SET NULL 이라 주인 없는
    // 행은 정상 상태다(위 attachments_owner_not_both 주석). 이 칸 자체는 FK 가
    // 아니라 저절로 비워지는 일이 없지만, 다른 셋 때문에 생기는 "주인 없는 행"을
    // 막아서는 안 되므로 조건을 "차 있으면 나머지는 비어 있다"로만 적는다.
    check(
      "attachments_kind_owner_alone",
      sql`${table.productModelKind} IS NULL OR (${table.repairCaseId} IS NULL AND ${table.productModelId} IS NULL AND ${table.quoteId} IS NULL)`
    ),
    // 중복 업로드 판단과 디스크 실물 대조용. 부분 인덱스가 아닌 것은 일부러다 —
    // 휴지통에 있는 파일까지 찾아야 "이미 올린 파일인데 지워져 있다"를 말할 수
    // 있고, 실물 대조는 삭제 여부와 무관하게 전 행을 훑는다.
    index("attachments_checksum_sha256_idx").on(table.checksumSha256),
  ]
);
