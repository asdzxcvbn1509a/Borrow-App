# Data Model: ระบบสมาชิกสำหรับนักศึกษา

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **ฐานข้อมูล**: MySQL 8.4 (`borrow_db`) ตั้งแต่ 2026-12-14 (เดิมเป็น PostgreSQL ดู [research ของ 001](../001-lab-equipment-loans/research.md) ข้อ R15)

เอกสารนี้บอกเฉพาะส่วนที่เพิ่มหรือเปลี่ยนจาก [data model ของ 001](../001-lab-equipment-loans/data-model.md)
ตารางอื่น สถานะของการยืม และ constraint ทั้งหมดของ 001 ยังเหมือนเดิม

## ภาพรวม

```text
student_accounts 1 ──< student_sessions
        │
        ├── 1 ── 0..1 password_reset_codes
        │
        └── 0..1 ──< loans ──< loan_days      (loans.account_id ว่างได้)
```

- บัญชีหนึ่งมี session ได้หลายแถว (เข้าสู่ระบบได้หลายเครื่อง) และมีรหัสตั้งรหัสผ่านใหม่ได้ไม่เกินหนึ่งแถว
- การยืมผูกกับบัญชีได้ไม่เกินหนึ่งบัญชี
  - การยืมที่สร้างก่อนมีระบบสมาชิกและการยืมของบัญชีที่ถูกลบมี `account_id` เป็น NULL (FR-023, FR-029)
- `loans` ยังเก็บชื่อ รหัสนักศึกษา และอีเมล ณ เวลาจองเหมือนเดิม (FR-016)
  รายการของเจ้าหน้าที่และหน้าตรวจสอบการยืมจึงอ่านจาก `loans` ได้โดยไม่ต้องมีบัญชี

## ตาราง

### student_accounts

| คอลัมน์ | ชนิด | กติกา (ที่มา) |
|---|---|---|
| id | INT AUTO_INCREMENT PK | |
| full_name | VARCHAR(100) | 2–100 ตัวอักษร (FR-001) |
| student_id | VARCHAR(13) | ตัวเลข 8–13 หลัก และห้ามซ้ำ (`student_accounts_student_id_key`) (FR-001, FR-002) |
| email | VARCHAR(254) | 3–254 ตัวอักษร ตัดช่องว่างหัวท้ายก่อนบันทึก และห้ามซ้ำแบบไม่สนตัวพิมพ์ (functional unique index `student_accounts_email_key` บน `LOWER(email)`) (FR-002) |
| password_hash | VARCHAR(255) | รูป `scrypt$N$r$p$salt$hash` และต้องขึ้นต้นด้วย `scrypt$` (FR-005, research R1) |
| created_at | DATETIME(3) | เวลา UTC ที่สมัคร ซึ่งเจ้าหน้าที่เห็น (FR-025) |

### student_sessions

| คอลัมน์ | ชนิด | กติกา (ที่มา) |
|---|---|---|
| token_hash | VARBINARY(32) PK | SHA-256 ของ token ยาว 32 ไบต์ ไม่เก็บ token เอง (research R2) |
| account_id | INT | FK → student_accounts `ON DELETE CASCADE` และมี index |
| created_at | DATETIME(3) | เวลา UTC ที่เข้าสู่ระบบ |
| expires_at | DATETIME(3) | created_at + 7 วัน และต้องหลัง created_at (FR-009) |

### password_reset_codes

| คอลัมน์ | ชนิด | กติกา (ที่มา) |
|---|---|---|
| account_id | INT PK | FK → student_accounts `ON DELETE CASCADE` บัญชีละหนึ่งแถว (Key Entities) |
| code_hash | VARBINARY(32) | SHA-256 ของรหัส 8 ตัวแบบไม่มีขีด (research R4) |
| created_at | DATETIME(3) | เวลา UTC ที่ออก |
| expires_at | DATETIME(3) | created_at + 60 นาที และต้องหลัง created_at (FR-026) |
| used_at | DATETIME(3) | ว่างจนกว่าจะใช้ (FR-026, FR-027) |

รหัสที่ใช้ได้คือแถวที่ `used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)`
รหัสที่ใช้แล้ว หมดอายุ หรือถูกแทนด้วยรหัสใหม่ (upsert เปลี่ยน `code_hash`) จึงใช้ไม่ได้ทั้งหมด

### loans (เพิ่มคอลัมน์)

| คอลัมน์ | ชนิด | กติกา (ที่มา) |
|---|---|---|
| account_id | INT | บัญชีที่จอง (FR-016) FK → student_accounts `ON DELETE SET NULL` (`loans_account_id_fkey`) และมี index `loans_account_id_idx` ว่างได้สำหรับการยืมก่อนมีระบบสมาชิก (FR-023) และการยืมของบัญชีที่ถูกลบ (FR-029) |

## เหตุการณ์ของบัญชี

| เหตุการณ์ | session ของบัญชี | รหัสตั้งรหัสผ่านใหม่ | การยืมของบัญชี |
|---|---|---|---|
| สมัคร (FR-006) | สร้าง 1 แถวให้เครื่องที่สมัคร | — | — |
| เข้าสู่ระบบ (FR-007) | สร้าง 1 แถว และลบแถวที่หมดอายุทิ้ง | — | — |
| ออกจากระบบ (FR-010) | ลบเฉพาะแถวของเครื่องนั้น | — | — |
| เจ้าหน้าที่ออกรหัส (FR-026) | ไม่เปลี่ยน | upsert รหัสใหม่ รหัสเดิมจึงใช้ไม่ได้ | — |
| ตั้งรหัสผ่านใหม่ (FR-027) | ลบทุกแถว แล้วสร้างแถวใหม่ให้เครื่องที่ทำรายการ | ตั้ง `used_at` | — |
| เปลี่ยนรหัสผ่าน (FR-033) | ลบทุกแถว แล้วสร้างแถวใหม่ให้เครื่องที่ทำรายการ | ไม่เปลี่ยน | — |
| เจ้าหน้าที่ลบบัญชี (FR-028) | ลบทุกแถวตาม cascade | ลบตาม cascade | `booked` เป็น `cancelled` (`staff`) และคืนทุกวัน ทุกรายการมี `account_id` เป็น NULL |

การเปลี่ยนสถานะของการยืมที่เพิ่มจาก 001 (ตาราง "สถานะของการยืม" ของ 001 ยังใช้ทั้งหมด):

| การเปลี่ยน | ใครทำ | เงื่อนไขที่เพิ่มจาก 001 | ผลต่อ loan_days |
|---|---|---|---|
| booked → cancelled (`student`) ผ่านหน้า "การยืมของฉัน" | เจ้าของบัญชี | `account_id` ต้องเป็นบัญชีที่เข้าสู่ระบบอยู่ (FR-021, FR-022) | ลบทุกแถว |
| booked → cancelled (`staff`) ตอนลบบัญชี | เจ้าหน้าที่ | บัญชีต้องไม่มีการยืม `picked_up` (FR-028) | ลบทุกแถว |

## กติกาที่ตรวจในแอป

| กติกา | ตรวจที่ |
|---|---|
| fullName, studentId และ email ตามกฎเดิมของฟอร์มจอง 001 (ใช้ตัวตรวจรายช่องเดิม) | shared |
| รหัสผ่านใหม่หลังแปลงด้วย NFKC ยาว 8–64 ตัวอักษร (นับแบบ code point) โดยไม่ตัดช่องว่าง (FR-004) | shared |
| รหัสผ่านใหม่ไม่อยู่ในรายการรหัสผ่านที่ใช้บ่อย เมื่อแปลงด้วย NFKC และเป็นตัวเล็ก (FR-004, research R5) | shared (`accountValidation.js`) |
| รหัสผ่านใหม่ไม่เหมือนอีเมลของบัญชี โดยไม่สนตัวพิมพ์ (FR-004) | shared |
| รหัสผ่านใหม่ไม่เหมือนรหัสนักศึกษาของบัญชี (FR-004) | shared ตอนสมัครและเปลี่ยนรหัสผ่าน ส่วนตอนตั้งรหัสผ่านใหม่ตรวจที่ server หลังตรวจรหัสผ่านแล้ว เพราะหน้าเว็บไม่รู้รหัสนักศึกษา (research R4) |
| ช่องยืนยันรหัสผ่านตรงกับรหัสผ่านใหม่ (FR-001, FR-027, FR-033) | shared |
| เข้าสู่ระบบ: อีเมลมีรูปแบบถูกต้อง และรหัสผ่านไม่ว่าง โดยไม่ตรวจกติกา FR-004 | shared |
| รหัสตั้งรหัสผ่านใหม่: หลังตัดขีดและช่องว่าง เป็น 8 ตัวจากชุดเดียวกับรหัสการยืม | shared |
| รหัสผ่านเดิมไม่ว่าง | shared ส่วนการตรวจว่าถูกหรือไม่ทำที่ server |
| คำค้นบัญชี: ตัวเลข 8–13 หลัก หรืออีเมลที่มีรูปแบบถูกต้อง | shared |
| `:id` ของบัญชีเป็นจำนวนเต็ม 1–2147483647 | shared |
| รหัสนักศึกษาและอีเมลไม่ซ้ำกับบัญชีอื่น (FR-002) | server และ UNIQUE |
| การจองใช้ชื่อ รหัสนักศึกษา และอีเมลจากบัญชีเท่านั้น (FR-015) | server |

## SQL สำคัญ

`?` คือค่าที่ส่งแยกจาก SQL ตามลำดับ (ค่าที่ใช้ซ้ำต้องส่งซ้ำ) ตามหัวข้อ "SQL สำคัญ" ของ 001

### สมัคร (FR-001–FR-003, FR-006)

1. ตรวจข้อมูลซ้ำก่อน hash เพื่อไม่ให้เสียเวลา hash คำขอที่ซ้ำ:

   ```sql
   -- ค่าที่ส่ง: studentId, email, studentId, email
   SELECT student_id = ? AS same_student_id, LOWER(email) = LOWER(?) AS same_email
     FROM student_accounts
    WHERE student_id = ? OR LOWER(email) = LOWER(?);
   ```

   - ถ้ามีแถว ตอบ 409 `ACCOUNT_EXISTS` พร้อมข้อความที่ช่องที่ซ้ำทุกช่อง และนับใน `registerThrottle`
2. hash รหัสผ่าน แล้วใน transaction เดียว:
   - `INSERT INTO student_accounts (full_name, student_id, email, password_hash) VALUES (?, ?, ?, ?)` แล้วใช้ `insertId` เป็น id ของบัญชี
   - สร้าง session ตามหัวข้อถัดไป
3. ถ้าได้ค่าซ้ำ (1062) เพราะคำขอที่ส่งพร้อมกัน ให้ดูชื่อ key:
   - `student_accounts_student_id_key` ตอบ 409 ที่ช่อง studentId
   - `student_accounts_email_key` ตอบ 409 ที่ช่อง email

### session (FR-006, FR-009, FR-010)

```sql
-- สร้าง (ลบแถวที่หมดอายุทิ้งก่อน) created_at ใช้ค่าเริ่มต้น UTC_TIMESTAMP(3) ซึ่งเป็นเวลาเดียวกันทั้งคำสั่ง
DELETE FROM student_sessions WHERE expires_at <= UTC_TIMESTAMP(3);
INSERT INTO student_sessions (token_hash, account_id, expires_at)
VALUES (?, ?, UTC_TIMESTAMP(3) + INTERVAL 7 DAY);
SELECT expires_at FROM student_sessions WHERE token_hash = ?;

-- ทุกคำขอที่ต้องเข้าสู่ระบบ
SELECT a.id, a.full_name, a.student_id, a.email, s.expires_at
  FROM student_sessions s
  JOIN student_accounts a ON a.id = s.account_id
 WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP(3);

-- ออกจากระบบ
DELETE FROM student_sessions WHERE token_hash = ?;
```

### เข้าสู่ระบบ (FR-007)

```sql
SELECT id, full_name, student_id, email, password_hash
  FROM student_accounts
 WHERE LOWER(email) = LOWER(?);
```

- ถ้าไม่พบแถว ให้ตรวจรหัสผ่านกับ hash หลอก แล้วตอบ 401 `INVALID_CREDENTIALS` เหมือนรหัสผ่านผิด (research R1)
- ถ้าบัญชีถูกลบระหว่างนั้นจนการสร้าง session ชน foreign key (1452 ของ `student_sessions_account_id_fkey`) ก็ตอบ 401 เดียวกัน

### จองด้วยบัญชี (FR-013, FR-015, FR-016)

ใช้ขั้นตอน "การจอง" ของ 001 โดยเปลี่ยน 3 จุด:
- **ขั้น 1:**
  - ถ้า `request_id` ตรงกับการยืมที่ `account_id` เป็นบัญชีนี้ ส่งรายการเดิมกลับด้วย 200
  - ถ้าตรงกับการยืมอื่น (บัญชีอื่นหรือ NULL) ตอบ 400 ที่ช่อง requestId
- **ขั้น 4:** `INSERT INTO loans` ใส่ `account_id` และชื่อ รหัสนักศึกษา กับอีเมลจากแถวบัญชี
- **การแปลง error:** foreign key (1452) ของ `loans_account_id_fkey` เป็น 401 `LOGIN_REQUIRED` (บัญชีถูกลบระหว่างจอง)

### การยืมของฉัน (FR-019, FR-020)

```sql
-- LOAN_SELECT คือ SELECT เดิมใน server/src/services/loans.js
${LOAN_SELECT}
 WHERE l.account_id = ?
 ORDER BY (l.status IN ('booked', 'picked_up')) DESC,
          CASE WHEN l.status IN ('booked', 'picked_up') THEN l.pickup_date END,
          l.pickup_date DESC, l.id DESC;
```

### ยกเลิกผ่านบัญชี (FR-021, FR-022)

```sql
UPDATE loans SET status = 'cancelled', cancel_reason = 'student', cancelled_at = UTC_TIMESTAMP(3)
 WHERE loan_code = ? AND status = 'booked' AND account_id = ?;
-- ถ้าโดน 1 แถว: อ่านการยืมด้วย loan_code แล้ว DELETE FROM loan_days WHERE loan_id = ? (ใน transaction เดียวกัน)
-- ถ้าไม่โดนแถวใด: SELECT status FROM loans WHERE loan_code = ? AND account_id = ?
--   ไม่พบ → 404 NOT_FOUND, พบ → 409 INVALID_STATE พร้อมสถานะล่าสุด
```

### ออกรหัสตั้งรหัสผ่านใหม่ (FR-026) ทำใน transaction เดียว

```sql
-- UTC_TIMESTAMP(3) เป็นเวลาเดียวกันทั้งคำสั่ง รหัสจึงมีอายุ 60 นาทีพอดี
INSERT INTO password_reset_codes (account_id, code_hash, created_at, expires_at)
VALUES (?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) + INTERVAL 60 MINUTE) AS incoming
ON DUPLICATE KEY UPDATE
   code_hash = incoming.code_hash, created_at = incoming.created_at,
   expires_at = incoming.expires_at, used_at = NULL;
-- อ่านใน transaction เดียวกัน จึงได้ค่าของคำขอนี้แม้มีคำขอของบัญชีเดียวกันส่งพร้อมกัน
SELECT expires_at FROM password_reset_codes WHERE account_id = ?;
```

ถ้าได้ foreign key (1452) ของ `password_reset_codes_account_id_fkey` ตอบ 404 "ไม่พบบัญชีนี้"

### ตั้งรหัสผ่านใหม่ด้วยรหัส (FR-027, research R4) ทำใน transaction เดียว

1. `SELECT id, full_name, student_id, email FROM student_accounts WHERE LOWER(email) = LOWER(?)`
   - ถ้าไม่พบ ให้เทียบกับค่าหลอก แล้วตอบ 401 `INVALID_RESET_CODE`
2. ล็อกแถวรหัสที่ยังใช้ได้ แล้วเทียบ `code_hash` กับ SHA-256 ของรหัสที่ส่งมาด้วย `timingSafeEqual`
   ถ้าไม่พบหรือไม่ตรง ตอบ 401 เดียวกันและนับใน `resetThrottle`:

   ```sql
   SELECT code_hash FROM password_reset_codes
    WHERE account_id = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)
      FOR UPDATE;
   ```

3. ถ้ารหัสผ่านใหม่เหมือนรหัสนักศึกษาของบัญชี ให้ ROLLBACK แล้วตอบ 400 ที่ช่อง newPassword
   ในกรณีนี้รหัสยังไม่ถูกใช้ จึงใช้ซ้ำได้
4. hash รหัสผ่านใหม่ แล้วทำต่อใน transaction เดิม:

   ```sql
   UPDATE password_reset_codes SET used_at = UTC_TIMESTAMP(3) WHERE account_id = ?;
   UPDATE student_accounts SET password_hash = ? WHERE id = ?;
   DELETE FROM student_sessions WHERE account_id = ?;
   -- แล้วสร้าง session ใหม่ให้เครื่องนี้
   ```

### เปลี่ยนรหัสผ่าน (FR-033)

1. `SELECT password_hash FROM student_accounts WHERE id = ?` แล้วตรวจรหัสผ่านเดิม
   ถ้าไม่ถูกต้อง ตอบ 400 ที่ช่อง currentPassword และนับใน `passwordChangeThrottle`
2. hash รหัสผ่านใหม่ แล้วใน transaction เดียว:
   - `UPDATE student_accounts SET password_hash = ? WHERE id = ?` ถ้าไม่โดนแถว (บัญชีถูกลบ) ตอบ 401 `LOGIN_REQUIRED`
   - `DELETE FROM student_sessions WHERE account_id = ?`
   - สร้าง session ใหม่ แล้วส่ง cookie ใหม่ให้เครื่องนี้

### ค้นบัญชี (FR-025)

```sql
SELECT id, full_name, student_id, email, created_at FROM student_accounts WHERE student_id = ?;
-- หรือเมื่อคำค้นเป็นอีเมล
SELECT id, full_name, student_id, email, created_at FROM student_accounts WHERE LOWER(email) = LOWER(?);

-- การยืมที่ยังไม่จบของบัญชี
${LOAN_SELECT}
 WHERE l.account_id = ? AND l.status IN ('booked', 'picked_up')
 ORDER BY l.pickup_date, l.id;
```

### ลบบัญชี (FR-028, research R7) ทำใน transaction เดียว

```sql
SELECT id FROM student_accounts WHERE id = ? FOR UPDATE;             -- ไม่พบ → 404
SELECT id, status FROM loans
 WHERE account_id = ? AND status IN ('booked', 'picked_up')
   FOR UPDATE;                                                        -- มี picked_up → ROLLBACK, 409
-- ถึงตรงนี้ทุกแถวที่ล็อกไว้เป็น booked: cancelLoans(ids, 'staff') ของ 001 ยกเลิกและคืนทุกวัน
DELETE FROM student_accounts WHERE id = ?;  -- session และรหัสลบตาม cascade, loans.account_id เป็น NULL
```

หลัง COMMIT ให้อ่านรายการที่ถูกยกเลิกด้วย `LOAN_SELECT` เพื่อส่งกลับใน `cancelledLoans`

## DDL (ส่วนของ 002 ใน `server/db/schema.sql`)

ตาราง `student_accounts` อยู่ก่อน `loans` เพราะ `loans.account_id` อ้างถึง ส่วนคอลัมน์ `account_id`, index `loans_account_id_idx`
และ foreign key `loans_account_id_fkey` อยู่ในคำสั่ง `CREATE TABLE loans` (ดู [DDL ของ 001](../001-lab-equipment-loans/data-model.md))
ทดสอบบน MySQL 8.4.13 แล้ว (ดู research ของ 001 ข้อ R15) รันซ้ำได้โดยไม่ลบข้อมูล
ผลทดสอบเดิมบน PostgreSQL 18.4 อยู่ใน [research.md](./research.md) ข้อ R11

```sql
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
```

ข้อควรรู้:
- **test ที่จำลองการหมดอายุ:** ต้องเลื่อน `created_at` ไปพร้อมกับ `expires_at` เพราะมี CHECK `expires_at > created_at`
  เช่น `SET created_at = UTC_TIMESTAMP(3) - INTERVAL 61 MINUTE, expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE`
- **ชื่อ key และ constraint:** server อ่านชื่อจากข้อความ error ค่าซ้ำ (1062) และ foreign key (1452) แล้วแปลงเป็นคำตอบ จึงห้ามเปลี่ยนชื่อ
  - `student_accounts_student_id_key`
  - `student_accounts_email_key`
  - `loans_account_id_fkey`
  - `student_sessions_account_id_fkey`
  - `password_reset_codes_account_id_fkey`
