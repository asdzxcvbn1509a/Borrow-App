# Data Model: ระบบยืมอุปกรณ์ห้องปฏิบัติการ

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **ฐานข้อมูล**: MySQL 8.4 (`borrow_db`) ตั้งแต่ 2026-12-14 (เดิมเป็น PostgreSQL ดู [research.md](./research.md) ข้อ R15)

## ภาพรวม

```text
equipment_types 1 ──< equipment 1 ──< loans 1 ──< loan_days
                                        │
                                        └──< equipment_swaps

closed_dates   (ไม่ผูกกับตารางอื่น)
```

- อุปกรณ์หนึ่งชิ้นอยู่ในประเภทเดียว
- การยืมหนึ่งรายการได้อุปกรณ์หนึ่งชิ้น และครอบครองหนึ่งแถวใน `loan_days` ต่อหนึ่งวันตามปฏิทิน
- `loan_days.equipment_id` ผูกกับ `loans.equipment_id` ด้วย composite FK แบบ `ON UPDATE CASCADE`
  เมื่อเปลี่ยนชิ้นที่ `loans` แถวรายวันจะย้ายตาม และ UNIQUE จะตรวจการซ้อนให้ทันที

## ตาราง

### equipment_types

| คอลัมน์ | ชนิด | กติกา |
|---|---|---|
| id | SMALLINT PK | 1–4 ตาม seed |
| code | VARCHAR(32) UNIQUE | `dslr`, `tripod`, `projector`, `arduino` |
| name_th | VARCHAR(100) | ชื่อที่แสดง เช่น "กล้อง DSLR" |
| sort_order | SMALLINT | ลำดับการแสดง |

### equipment

| คอลัมน์ | ชนิด | กติกา |
|---|---|---|
| id | INT AUTO_INCREMENT PK | |
| type_id | SMALLINT FK → equipment_types | |
| asset_code | VARCHAR(50) UNIQUE | รหัสครุภัณฑ์ 1–50 ตัวอักษร (FR-001) |
| (id, type_id) | UNIQUE | ให้ `loans` อ้างแบบ composite เพื่อกันการเปลี่ยนเป็นชิ้นต่างประเภท |

### loans

| คอลัมน์ | ชนิด | กติกา (ที่มา) |
|---|---|---|
| id | INT AUTO_INCREMENT PK | |
| loan_code | VARCHAR(8) UNIQUE | 8 ตัวจาก `[2-9A-HJKMNP-Z]` (FR-014) |
| request_id | VARCHAR(36) UNIQUE | UUID ตัวเล็ก กดยืนยันซ้ำแล้วได้การยืมเดิม (FR-015) |
| type_id | SMALLINT | ประเภทที่จอง |
| equipment_id | INT | FK (equipment_id, type_id) → equipment (id, type_id) |
| full_name | VARCHAR(100) | 2–100 ตัวอักษร (FR-008) |
| student_id | VARCHAR(13) | ตัวเลข 8–13 หลัก |
| email | VARCHAR(254) | 3–254 ตัวอักษร (ตรวจรูปแบบในแอป) |
| pickup_date, return_date | DATE | ต้องเป็นวันจันทร์–ศุกร์ และ return ≥ pickup (FR-002, FR-003) |
| status | VARCHAR(16) | `booked` / `picked_up` / `returned` / `cancelled` |
| cancel_reason | VARCHAR(16) | `student` / `staff` / `no_show` มีค่าก็ต่อเมื่อสถานะเป็น cancelled |
| returned_on | DATE | วันที่คืนจริง มีค่าก็ต่อเมื่อสถานะเป็น returned (FR-026) |
| created_at, picked_up_at, returned_at, cancelled_at | DATETIME(3) | เวลา UTC ที่เปลี่ยนสถานะแต่ละครั้ง (FR-028) |

index พิเศษ: `loans_one_active_loan_per_type` เป็น functional UNIQUE index บน
`(CASE WHEN status IN ('booked', 'picked_up') THEN student_id END, type_id)` การยืมที่จบแล้วได้ค่า NULL ซึ่งซ้ำกันได้
จึงห้ามซ้ำเฉพาะแถวที่สถานะเป็น `booked` หรือ `picked_up` (FR-012)
และ `loans_status_pickup_date_idx (status, pickup_date)` ให้การยกเลิกเมื่อไม่มารับล็อกเฉพาะการจองที่เลยวันรับแล้ว

### loan_days

| คอลัมน์ | ชนิด | กติกา |
|---|---|---|
| loan_id | INT | PK (loan_id, loan_date) |
| equipment_id | INT | FK (loan_id, equipment_id) → loans (id, equipment_id) ON UPDATE/DELETE CASCADE |
| loan_date | DATE | วันตามปฏิทิน |
| **(equipment_id, loan_date)** | **UNIQUE** | `loan_days_one_loan_per_item_per_day` ซึ่งเป็นหัวใจของหลักการ I (FR-005, FR-010) |

### equipment_swaps

ประวัติการเปลี่ยนชิ้น (FR-039) เก็บ `loan_id`, `from_equipment_id`, `to_equipment_id` และ `swapped_at`

### closed_dates

วันปิดทำการ (FR-030) เก็บ `closed_on` (DATE PK ต้องเป็นวันจันทร์–ศุกร์), `note` (ไม่เกิน 100 ตัวอักษร) และ `created_at`

## สถานะของการยืม

```text
             ยกเลิกโดยนักศึกษา เจ้าหน้าที่ หรือระบบ (ไม่มารับ)
  booked ──────────────────────────────────────────────▶ cancelled
    │
    │ เจ้าหน้าที่กด "รับแล้ว" (วันนี้ = วันรับ)
    ▼
  picked_up ───── เจ้าหน้าที่กด "คืนแล้ว" ─────▶ returned
```

| การเปลี่ยน | ใครทำ | เงื่อนไข | ผลต่อ loan_days |
|---|---|---|---|
| booked → picked_up | เจ้าหน้าที่ | วันนี้ = pickup_date (FR-025) | ไม่เปลี่ยน |
| picked_up → returned | เจ้าหน้าที่ | — | ลบแถวที่ loan_date > วันที่คืนจริง (FR-026) |
| booked → cancelled (`student`) | ผู้ถือรหัสการยืม | — | ลบทุกแถว (FR-017, FR-018) |
| booked → cancelled (`staff`) | เจ้าหน้าที่ (กดยกเลิก หรือเพิ่มวันปิดที่ตรงวันรับหรือวันคืน) | — | ลบทุกแถว (FR-027, FR-030) |
| booked → cancelled (`no_show`) | ระบบ | pickup_date < วันนี้ (FR-036) | ลบทุกแถว |
| booked → booked (เปลี่ยนชิ้น) | เจ้าหน้าที่ | มีชิ้นประเภทเดียวกันว่างครบทุกวัน (FR-039) | แถวย้ายตามผ่าน cascade |

ค่าที่คำนวณเอา ไม่ได้เก็บ:
- **เกินกำหนดคืน** คือ `status = 'picked_up' AND return_date < วันนี้` (FR-023, FR-037)
- **ชิ้นยังไม่ถูกคืน** (คำเตือนใน FR-029) คือมีการยืมอื่นของชิ้นเดียวกันที่ `status = 'picked_up'`

ทุกการเปลี่ยนสถานะเป็น UPDATE ที่ใส่สถานะเดิมไว้ใน WHERE ถ้าไม่โดนแถวใดเลย แปลว่ามีคนเปลี่ยนไปก่อนแล้ว
ระบบจะตอบ 409 `INVALID_STATE` พร้อมสถานะล่าสุด (FR-028)

## กติกาที่ตรวจในแอป

| กติกา | ตรวจที่ |
|---|---|
| full_name ตัดช่องว่างหัวท้ายแล้วยาว 2–100 ตัวอักษร | shared |
| student_id ตรงกับ `^[0-9]{8,13}$` | shared |
| email ตรงกับ `^[^\s@]+@[^\s@]+\.[^\s@]+$` และยาวไม่เกิน 254 ตัวอักษร | shared |
| pickupDate และ returnDate อยู่ในรูป `YYYY-MM-DD` และเป็นวันที่ที่มีอยู่จริง | shared |
| วันนี้ ≤ pickupDate ≤ วันนี้ + 14 วัน (FR-004) | shared |
| returnDate ≥ pickupDate | shared |
| ทั้งสองวันเป็นวันทำการ คือไม่ใช่เสาร์–อาทิตย์และไม่อยู่ใน closed_dates | shared (รับรายการวันปิดจาก API) |
| จำนวนวันทำการ นับรวมวันรับและวันคืน อยู่ระหว่าง 1–5 (FR-003) | shared |
| typeId มีอยู่จริง | server |
| รหัสนักศึกษานี้ไม่มีการยืมที่เกินกำหนดคืน (FR-037) | server |
| วันปิดใหม่เป็นวันจันทร์–ศุกร์และไม่อยู่ในอดีต (FR-030) | shared + CHECK |

## SQL สำคัญ

ทุกคำสั่งเป็น parameterized query: `?` คือค่าที่ส่งแยกจาก SQL ตามลำดับ (ค่าที่ใช้ซ้ำต้องส่งซ้ำ)
และทุก transaction ทำที่ระดับ READ COMMITTED ซึ่ง `server/src/db.js` ตั้งให้ทุก connection (research R15)

### จำนวนชิ้นว่าง (FR-006)

```sql
SELECT COUNT(*) AS total,
       COUNT(CASE WHEN NOT EXISTS (
         SELECT 1 FROM loan_days d
          WHERE d.equipment_id = e.id AND d.loan_date BETWEEN ? AND ?   -- วันรับ, วันคืน
       ) THEN 1 END) AS available
  FROM equipment e
 WHERE e.type_id = ?;
```

### การจอง (FR-009–FR-012, FR-015, FR-037) ทำใน transaction เดียว

1. `SELECT … FROM loans WHERE request_id = ?` ถ้ามีอยู่แล้วให้ส่งรายการเดิมกลับด้วย 200
2. `SELECT 1 FROM loans WHERE student_id = ? AND status = 'picked_up' AND return_date < ? LIMIT 1` (ค่าหลังคือวันนี้)
   ถ้ามีให้ตอบ 409 `OVERDUE_LOAN`
3. หาชิ้นที่เป็นไปได้:

   ```sql
   SELECT e.id
     FROM equipment e
    WHERE e.type_id = ?
      AND NOT EXISTS (SELECT 1 FROM loan_days d
                       WHERE d.equipment_id = e.id AND d.loan_date BETWEEN ? AND ?)
    ORDER BY EXISTS (SELECT 1 FROM loans o
                      WHERE o.equipment_id = e.id AND o.status = 'picked_up'
                        AND o.return_date < ?),   -- วันนี้: ชิ้นที่ยังค้างคืนไว้ท้ายสุด
             e.asset_code;
   ```

4. ลองทีละชิ้น:
   - `SAVEPOINT pick`
   - `INSERT INTO loans …` แล้วใช้ `insertId` เป็น id ของการยืม
   - `INSERT INTO loan_days (loan_id, equipment_id, loan_date) VALUES (?, ?, ?), (?, ?, ?), …`
     หนึ่งแถวต่อวันตามปฏิทินจาก `calendarDays(วันรับ, วันคืน)` ใน `shared/dates.js`

   ถ้าเจอ error ค่าซ้ำ (1062) ให้ดูชื่อ key ที่ `isUniqueViolation()` อ่านจากข้อความ error:

   | key | สิ่งที่ทำ |
   |---|---|
   | `loan_days_one_loan_per_item_per_day` | `ROLLBACK TO SAVEPOINT pick` แล้วลองชิ้นถัดไป |
   | `loans_one_active_loan_per_type` | ROLLBACK ทั้ง transaction แล้วตอบ 409 `ACTIVE_LOAN_SAME_TYPE` |
   | `loans_request_id_key` | ROLLBACK แล้วอ่านรายการเดิมด้วย request_id ตอบ 200 |
   | `loans_loan_code_key` | สุ่มรหัสใหม่แล้วลองชิ้นเดิมอีกครั้ง |

5. ถ้าไม่มีชิ้นไหนสำเร็จ ให้ ROLLBACK แล้วตอบ 409 `NO_AVAILABILITY` พร้อมจำนวนว่างที่นับใหม่

ถ้า InnoDB ยกเลิก transaction เพราะ deadlock (1213) `withTransaction()` จะรันขั้น 1–5 ใหม่ทั้งหมด ได้สูงสุด 3 ครั้ง

### ยกเลิกหลายรายการ (`cancelLoans()` ใน `server/src/services/loans.js`)

ใช้ร่วมกันในการยกเลิกเมื่อไม่มารับ การเพิ่มวันปิด และการลบบัญชีของ 002 ผู้เรียกต้องล็อกการจองเหล่านั้นด้วย
`SELECT … FOR UPDATE` ใน transaction เดียวกันก่อน (MySQL ไม่มี `UPDATE … RETURNING` จึงหา id ก่อนแล้วแก้ด้วย id)

```sql
UPDATE loans SET status = 'cancelled', cancel_reason = ?, cancelled_at = UTC_TIMESTAMP(3)
 WHERE id IN (?, ?, …);
DELETE FROM loan_days WHERE loan_id IN (?, ?, …);
```

### ยกเลิกเมื่อไม่มารับ (FR-036)

```sql
-- ถามแบบไม่ล็อกก่อน (? = วันนี้) ถ้าไม่มีแถวก็จบโดยไม่เปิด transaction
SELECT 1 FROM loans WHERE status = 'booked' AND pickup_date < ? LIMIT 1;
-- ถ้ามี ทำใน transaction เดียว แล้วยกเลิกด้วย cancelLoans(ids, 'no_show')
SELECT id FROM loans WHERE status = 'booked' AND pickup_date < ? FOR UPDATE;
```

### คืน (FR-026)

```sql
UPDATE loans SET status = 'returned', returned_on = ?, returned_at = UTC_TIMESTAMP(3)   -- ? แรก = วันนี้
 WHERE loan_code = ? AND status = 'picked_up';
-- ถ้าโดน 1 แถว อ่านการยืมด้วย loan_code แล้ว (id ของการยืม, วันนี้)
DELETE FROM loan_days WHERE loan_id = ? AND loan_date > ?;
```

### เปลี่ยนชิ้น (FR-039) ทำใน transaction เดียว

1. `SELECT … FROM loans WHERE loan_code = ? FOR UPDATE` ถ้าไม่พบให้ตอบ 404 และถ้าสถานะไม่ใช่ `booked` ให้ตอบ 409 `INVALID_STATE`
2. หาชิ้นประเภทเดียวกันที่ไม่ใช่ชิ้นเดิม ไม่มี loan_days ทับช่วงของการยืมนี้ และไม่มีการยืมสถานะ `picked_up` ค้างอยู่
3. ลองทีละชิ้น: `SAVEPOINT swap` แล้ว `UPDATE loans SET equipment_id = ? WHERE id = ?` ซึ่ง cascade จะย้าย loan_days ตามไปด้วย
   ถ้าชิ้นนั้นมีคนใช้วันใดวันหนึ่ง MySQL ตอบ 1761 (ค่าซ้ำในตารางลูกจาก cascade) ของ key `loan_days_one_loan_per_item_per_day`
   ให้ `ROLLBACK TO SAVEPOINT swap` แล้วลองชิ้นถัดไป
4. ถ้าสำเร็จ ให้ `INSERT INTO equipment_swaps …` แล้ว COMMIT ถ้าไม่มีชิ้นไหนสำเร็จ ให้ตอบ 409 `NO_ALTERNATIVE`

### รายการรายวันของเจ้าหน้าที่ (FR-022, FR-023, FR-029)

- ส่งมอบ: `WHERE l.pickup_date = ? AND l.status <> 'cancelled'` (? = วันที่ที่เลือก)
- รับคืน: `WHERE l.return_date = ? AND l.status <> 'cancelled'`
- เกินกำหนดคืน (แสดงเฉพาะวันนี้): `WHERE l.status = 'picked_up' AND l.return_date < ?` (? = วันนี้)
- คำเตือนชิ้นยังไม่ถูกคืน (คิดเฉพาะแถวที่ `status = 'booked'`):
  `(l.status = 'booked' AND EXISTS (SELECT 1 FROM loans o WHERE o.equipment_id = l.equipment_id AND o.id <> l.id AND o.status = 'picked_up')) AS item_still_out`
  MySQL คืนค่านี้เป็น 0 หรือ 1 แล้วโค้ดแปลงเป็น boolean

### รายการที่กระทบเมื่อเพิ่มวันปิด (FR-030)

```sql
SELECT … FROM loans
 WHERE status IN ('booked', 'picked_up') AND (pickup_date = ? OR return_date = ?);   -- วันปิดทั้งสองค่า
```

### เพิ่มวันปิด (FR-030) ทำใน transaction เดียว

1. `INSERT INTO closed_dates (closed_on, note) VALUES (?, ?)` ถ้าได้ค่าซ้ำ (1062) ของ key `PRIMARY` ให้ ROLLBACK แล้วตอบ 409 `ALREADY_CLOSED` โดยไม่ยกเลิกอะไร
2. ยกเลิกการจองที่ยังไม่รับของซึ่งวันรับหรือวันคืนตรงวันปิด แล้วคืนทุกวันของรายการเหล่านั้น:

   ```sql
   SELECT id FROM loans
    WHERE status = 'booked' AND (pickup_date = ? OR return_date = ?)
      FOR UPDATE;
   -- แล้ว cancelLoans(ids, 'staff')
   ```

3. COMMIT แล้วคืน `affected` คือรายการที่ถูกยกเลิกในขั้น 2 และการยืม `picked_up` ที่วันรับหรือวันคืนตรงวันปิด (สถานะไม่เปลี่ยน) พร้อมสถานะล่าสุด

## DDL (`server/db/schema.sql`)

ไฟล์ `server/db/schema.sql` ทดสอบบน MySQL 8.4.13 แล้ว (ดู [research.md](./research.md) ข้อ R15) รันซ้ำได้โดยไม่ลบข้อมูล
และไม่มีคำสั่งเฉพาะของ client ใด จึงรันด้วย `npm run db:setup` หรือวางใน phpMyAdmin/Adminer ได้
ด้านล่างคือตารางของ 001 ในไฟล์นั้น ส่วนตารางของระบบสมาชิกอยู่ใน [002 data-model.md](../002-student-accounts/data-model.md)
(คอลัมน์ `loans.account_id` พร้อม index และ foreign key ของคอลัมน์นี้เพิ่มโดย 002)

```sql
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
```
