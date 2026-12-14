-- borrow-app schema (MySQL 8.4) — รันซ้ำได้โดยไม่ลบข้อมูล
-- วิธีที่ง่ายที่สุด: cd server && npm run db:setup (สร้างฐานตาม DB_NAME ถ้ายังไม่มี แล้วรันไฟล์นี้)
-- หรือใน phpMyAdmin/Adminer ของ CAMPP: สร้างฐาน borrow_db แบบ utf8mb4 / utf8mb4_0900_bin เลือกฐานนั้น แล้ววางทั้งไฟล์ในหน้า SQL
--
-- ทุกตารางใช้ collation utf8mb4_0900_bin จึงเทียบข้อความตรงตัวทุกตัวอักษร (อีเมลเทียบแบบไม่สนตัวพิมพ์ด้วย LOWER())
-- คอลัมน์เวลา DATETIME(3) ทุกตัวเก็บเวลา UTC (specs/001-lab-equipment-loans/research.md ข้อ R15)

CREATE TABLE IF NOT EXISTS equipment_types (
  id         SMALLINT     NOT NULL PRIMARY KEY,
  code       VARCHAR(32)  NOT NULL,
  name_th    VARCHAR(100) NOT NULL,
  sort_order SMALLINT     NOT NULL,
  UNIQUE KEY equipment_types_code_key (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS equipment (
  id         INT         NOT NULL AUTO_INCREMENT PRIMARY KEY,
  type_id    SMALLINT    NOT NULL,
  asset_code VARCHAR(50) NOT NULL CHECK (CHAR_LENGTH(asset_code) BETWEEN 1 AND 50),
  UNIQUE KEY equipment_asset_code_key (asset_code),
  UNIQUE KEY equipment_id_type_id_key (id, type_id),
  CONSTRAINT equipment_type_id_fkey FOREIGN KEY (type_id) REFERENCES equipment_types (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

-- 002 ระบบสมาชิกนักศึกษา (specs/002-student-accounts/data-model.md) อยู่ก่อน loans เพราะ loans.account_id อ้างถึง

CREATE TABLE IF NOT EXISTS student_accounts (
  id            INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(100) NOT NULL CHECK (CHAR_LENGTH(full_name) BETWEEN 2 AND 100),
  student_id    VARCHAR(13)  NOT NULL CHECK (student_id REGEXP '^[0-9]{8,13}$'),
  email         VARCHAR(254) NOT NULL CHECK (CHAR_LENGTH(email) BETWEEN 3 AND 254),
  password_hash VARCHAR(255) NOT NULL CHECK (password_hash LIKE 'scrypt$%'),
  created_at    DATETIME(3)  NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  UNIQUE KEY student_accounts_student_id_key (student_id),
  -- อีเมลห้ามซ้ำแบบไม่สนตัวพิมพ์เล็กใหญ่ (FR-002) ส่วนช่องว่างหัวท้ายถูกตัดก่อนบันทึก
  UNIQUE KEY student_accounts_email_key ((LOWER(email)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS loans (
  id            INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  loan_code     VARCHAR(8)   NOT NULL CHECK (loan_code REGEXP '^[2-9A-HJKMNP-Z]{8}$'),
  -- UUID ตัวเล็ก (shared/validation.js แปลงเป็นตัวเล็กก่อนบันทึก)
  request_id    VARCHAR(36)  NOT NULL
                CHECK (request_id REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  type_id       SMALLINT     NOT NULL,
  equipment_id  INT          NOT NULL,
  -- บัญชีที่จอง (002 FR-016) ว่างได้สำหรับการยืมก่อนมีระบบสมาชิกและการยืมของบัญชีที่ถูกลบ (002 FR-023, FR-029)
  account_id    INT          NULL,
  full_name     VARCHAR(100) NOT NULL CHECK (CHAR_LENGTH(full_name) BETWEEN 2 AND 100),
  student_id    VARCHAR(13)  NOT NULL CHECK (student_id REGEXP '^[0-9]{8,13}$'),
  email         VARCHAR(254) NOT NULL CHECK (CHAR_LENGTH(email) BETWEEN 3 AND 254),
  pickup_date   DATE         NOT NULL CHECK (WEEKDAY(pickup_date) < 5),
  return_date   DATE         NOT NULL CHECK (WEEKDAY(return_date) < 5),
  status        VARCHAR(16)  NOT NULL DEFAULT 'booked'
                CHECK (status IN ('booked', 'picked_up', 'returned', 'cancelled')),
  cancel_reason VARCHAR(16)  NULL CHECK (cancel_reason IN ('student', 'staff', 'no_show')),
  returned_on   DATE         NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  picked_up_at  DATETIME(3)  NULL,
  returned_at   DATETIME(3)  NULL,
  cancelled_at  DATETIME(3)  NULL,
  CHECK (return_date >= pickup_date),
  CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL)),
  CHECK ((status = 'returned') = (returned_on IS NOT NULL)),
  UNIQUE KEY loans_loan_code_key (loan_code),
  UNIQUE KEY loans_request_id_key (request_id),
  UNIQUE KEY loans_id_equipment_id_key (id, equipment_id),
  -- ประเภทละ 1 รายการที่ยังไม่จบต่อรหัสนักศึกษา (FR-012): การยืมที่จบแล้วได้ NULL ซึ่งซ้ำกันได้ใน UNIQUE
  UNIQUE KEY loans_one_active_loan_per_type
    ((CASE WHEN status IN ('booked', 'picked_up') THEN student_id END), type_id),
  KEY loans_account_id_idx (account_id),
  -- การยกเลิกเมื่อไม่มารับ (sweep) ล็อกเฉพาะการจองที่เลยวันรับแล้ว (research R15)
  KEY loans_status_pickup_date_idx (status, pickup_date),
  CONSTRAINT loans_equipment_id_type_id_fkey FOREIGN KEY (equipment_id, type_id) REFERENCES equipment (id, type_id),
  CONSTRAINT loans_account_id_fkey FOREIGN KEY (account_id) REFERENCES student_accounts (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

-- หนึ่งแถวต่อ (การยืม, วันตามปฏิทิน) และ UNIQUE (equipment_id, loan_date) กันยืมซ้อน (หลักการ I, research R2)
-- เปลี่ยนชิ้นด้วย UPDATE loans.equipment_id แล้วแถวรายวันย้ายตามผ่าน ON UPDATE CASCADE
CREATE TABLE IF NOT EXISTS loan_days (
  loan_id      INT  NOT NULL,
  equipment_id INT  NOT NULL,
  loan_date    DATE NOT NULL,
  PRIMARY KEY (loan_id, loan_date),
  UNIQUE KEY loan_days_one_loan_per_item_per_day (equipment_id, loan_date),
  CONSTRAINT loan_days_loan_id_equipment_id_fkey FOREIGN KEY (loan_id, equipment_id) REFERENCES loans (id, equipment_id)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS equipment_swaps (
  id                INT         NOT NULL AUTO_INCREMENT PRIMARY KEY,
  loan_id           INT         NOT NULL,
  from_equipment_id INT         NOT NULL,
  to_equipment_id   INT         NOT NULL,
  swapped_at        DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  CHECK (from_equipment_id <> to_equipment_id),
  CONSTRAINT equipment_swaps_loan_id_fkey FOREIGN KEY (loan_id) REFERENCES loans (id) ON DELETE CASCADE,
  CONSTRAINT equipment_swaps_from_equipment_id_fkey FOREIGN KEY (from_equipment_id) REFERENCES equipment (id),
  CONSTRAINT equipment_swaps_to_equipment_id_fkey FOREIGN KEY (to_equipment_id) REFERENCES equipment (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS closed_dates (
  closed_on  DATE         NOT NULL PRIMARY KEY CHECK (WEEKDAY(closed_on) < 5),
  note       VARCHAR(100) NULL CHECK (CHAR_LENGTH(note) <= 100),
  created_at DATETIME(3)  NOT NULL DEFAULT (UTC_TIMESTAMP(3))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS student_sessions (
  token_hash VARBINARY(32) NOT NULL PRIMARY KEY CHECK (LENGTH(token_hash) = 32),
  account_id INT           NOT NULL,
  created_at DATETIME(3)   NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  expires_at DATETIME(3)   NOT NULL,
  CHECK (expires_at > created_at),
  KEY student_sessions_account_id_idx (account_id),
  CONSTRAINT student_sessions_account_id_fkey FOREIGN KEY (account_id) REFERENCES student_accounts (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS password_reset_codes (
  account_id INT           NOT NULL PRIMARY KEY,
  code_hash  VARBINARY(32) NOT NULL CHECK (LENGTH(code_hash) = 32),
  created_at DATETIME(3)   NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  expires_at DATETIME(3)   NOT NULL,
  used_at    DATETIME(3)   NULL,
  CHECK (expires_at > created_at),
  CONSTRAINT password_reset_codes_account_id_fkey FOREIGN KEY (account_id) REFERENCES student_accounts (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

INSERT INTO equipment_types (id, code, name_th, sort_order) VALUES
  (1, 'dslr',      'กล้อง DSLR',      1),
  (2, 'tripod',    'ขาตั้งกล้อง',       2),
  (3, 'projector', 'โปรเจกเตอร์พกพา',  3),
  (4, 'arduino',   'ชุด Arduino',      4)
ON DUPLICATE KEY UPDATE id = id;

-- รหัสครุภัณฑ์ด้านล่างเป็นรหัสตัวอย่าง ต้องเปลี่ยนเป็นรหัสจริงก่อนเปิดใช้
INSERT INTO equipment (type_id, asset_code) VALUES
  (1, 'DSLR-001'), (1, 'DSLR-002'), (1, 'DSLR-003'),
  (2, 'TRIPOD-001'), (2, 'TRIPOD-002'), (2, 'TRIPOD-003'), (2, 'TRIPOD-004'),
  (3, 'PROJ-001'), (3, 'PROJ-002'),
  (4, 'ARD-001'), (4, 'ARD-002'), (4, 'ARD-003'), (4, 'ARD-004'), (4, 'ARD-005'), (4, 'ARD-006')
ON DUPLICATE KEY UPDATE asset_code = asset_code;
