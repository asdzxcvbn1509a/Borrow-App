---
description: "รายการงานสำหรับ implement ระบบยืมอุปกรณ์ห้องปฏิบัติการ"
---

# Tasks: ระบบยืมอุปกรณ์ห้องปฏิบัติการ

**Input**: เอกสารออกแบบใน `/specs/001-lab-equipment-loans/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/rest-api.md, contracts/ui-routes.md, quickstart.md

**Tests**: มี test เพราะหมวด "ขั้นตอนการพัฒนาและด่านตรวจคุณภาพ" ใน constitution บังคับให้มี test ยืมซ้ำ (409), test ส่งพร้อมกัน (สำเร็จรายการเดียว) และ test ข้อมูลผิด (400) ของทุก endpoint ที่รับข้อมูล ส่วนเครื่องมือใช้ `node:test` ตาม plan.md หัวข้อ Testing

**Organization**: จัดกลุ่มตาม user story เพื่อให้ทำและทดสอบทีละเรื่องได้

## Format: `[ID] [P?] [Story] Description`

- **[P]**: ทำพร้อมกันได้ เพราะแก้คนละไฟล์และไม่รองานที่ยังไม่เสร็จ
- **[Story]**: user story ที่งานนั้นเป็นของ (US1–US4)
- ทุกงานระบุ path ของไฟล์
- **(ผู้ใช้ทำ)**: งานที่ผู้ใช้ต้องทำเอง เพราะต้องใช้รหัสผ่านหรือเข้า CAMPP

## Path Conventions

เป็น web application สามส่วนตาม plan.md:

- `client/`: React + Vite (โค้ดใน `client/src/`, test ใน `client/tests/`)
- `server/`: Express (โค้ดใน `server/src/`, test ใน `server/test/`)
- `shared/`: กฎที่ใช้ร่วมกันทั้งสองฝั่ง (test ใน `shared/test/`)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: ตั้งค่าโปรเจกต์ dependency และไฟล์ตั้งค่าตาม plan.md

- [X] T001 สร้าง `.gitignore` ที่ root ของโปรเจกต์ (`node_modules/`, `dist/`, `.env.local`, `*.local`) และ `server/.gitignore` (`node_modules/`, `.env.local`) ตาม plan.md หัวข้อ Source Code (หลักการ IV)
- [X] T002 ใน `server/` รัน `npm uninstall cors dotenv` และ `npm install pg@8` แล้วแก้ `server/package.json` ให้มี `"type": "module"`, `"main": "src/index.js"`, `"engines": { "node": ">=20.12" }` และ scripts `start` = `node src/index.js`, `dev` = `node --watch src/index.js`, `test` = `node --test --test-concurrency=1 "test/**/*.test.js" "../shared/test/**/*.test.js"` จากนั้นตรวจว่าคำสั่ง test เจอไฟล์ test ของ `shared/` จริง (research R1, R6, R11, R14 และ Complexity Tracking ใน plan.md)
- [X] T003 [P] สร้าง `shared/package.json` เป็น `{ "name": "shared", "private": true, "type": "module" }` ตาม research R11
- [X] T004 [P] สร้าง `server/.env` ที่มีเฉพาะค่าที่ไม่ลับ (`PGHOST=127.0.0.1`, `PGPORT=5433`, `PGUSER=root`, `PGDATABASE=borrow_db`, `PORT=3001`) และ `server/.env.example` ที่มีชื่อตัวแปรครบ 7 ตัว รวม `PGPASSWORD` และ `ADMIN_PASSWORD` โดยไม่มีค่าจริง (research R6, quickstart.md ขั้น 4)
- [X] T005 [P] แก้ `client/vite.config.js` ให้ใช้ plugin `tailwindcss()` จาก `@tailwindcss/vite` ส่ง `/api` ไป `http://localhost:3001` ผ่าน `server.proxy` พร้อม `xfwd: true` และตั้ง `server.fs.allow: ['..']` (research R1, R10, R11)
- [X] T006 [P] แก้ `client/index.html` เป็น `<html lang="th">` ตั้ง `<title>ยืมอุปกรณ์ห้องปฏิบัติการ</title>` และเพิ่ม `<meta name="color-scheme" content="light dark">` (หลักการ V)
- [X] T007 [P] เพิ่ม script `"test": "node --test \"tests/**/*.test.js\""` ใน `client/package.json` ตาม plan.md หัวข้อ Testing
- [ ] T008 (ผู้ใช้ทำ) สร้าง `server/.env.local` จาก `server/.env.example` แล้วกรอก `PGPASSWORD` (รหัสผ่าน root ของ CAMPP) และ `ADMIN_PASSWORD` (อย่างน้อย 8 ตัวอักษร) เอง ห้ามเขียนค่าจริงลงโค้ด เอกสาร หรือ log (หลักการ IV, quickstart.md ขั้น 4)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: ฐานข้อมูล กฎที่ใช้ร่วมกัน แกนของ server และแกนของหน้าเว็บ ที่ทุก user story ต้องใช้

**⚠️ CRITICAL**: ต้องเสร็จก่อนเริ่ม user story ใดๆ

### ฐานข้อมูล

- [X] T009 สร้าง `server/db/schema.sql` โดยคัดลอก DDL ทั้งก้อนจาก data-model.md หัวข้อ "DDL (`server/db/schema.sql`)" โดยไม่แก้ ซึ่งกำหนดฟิลด์ตาม data-model.md ได้แก่ `equipment_types.id`, `equipment_types.code`, `equipment_types.name_th`, `equipment_types.sort_order`, `equipment.id`, `equipment.type_id`, `equipment.asset_code`, `loans.id`, `loans.loan_code`, `loans.request_id`, `loans.type_id`, `loans.equipment_id`, `loans.full_name`, `loans.student_id`, `loans.email`, `loans.pickup_date`, `loans.return_date`, `loans.status`, `loans.cancel_reason`, `loans.returned_on`, `loans.created_at`, `loans.picked_up_at`, `loans.returned_at`, `loans.cancelled_at`, `loan_days.loan_id`, `loan_days.equipment_id`, `loan_days.loan_date`, `equipment_swaps.id`, `equipment_swaps.loan_id`, `equipment_swaps.from_equipment_id`, `equipment_swaps.to_equipment_id`, `equipment_swaps.swapped_at`, `closed_dates.closed_on`, `closed_dates.note` และ `closed_dates.created_at` พร้อม constraint `loan_days_one_loan_per_item_per_day`, index `loans_one_active_loan_per_type` และข้อมูลตั้งต้น 4 ประเภท 15 ชิ้น (FR-001, FR-005, หลักการ I)
- [ ] T010 (ผู้ใช้ทำ) สร้างฐานข้อมูล `borrow_db` ใน CAMPP แล้วรัน `server/db/schema.sql` ตาม quickstart.md ขั้น 1–2 ผลที่คาดคือ `SELECT count(*) FROM equipment` ได้ 15 และรันซ้ำได้โดยไม่มี error (ต้องเสร็จ T008 และ T009 ก่อน)

### กฎที่ใช้ร่วมกัน (`shared/`)

- [X] T011 [P] เขียน unit test ใน `shared/test/dates.test.js`: "วันนี้" ตาม Asia/Bangkok (เช่น `2026-12-06T17:30:00Z` ได้ `2026-12-07`), การบวกวันข้ามเดือนและข้ามปี, เสาร์–อาทิตย์ไม่ใช่วันทำการ, การนับวันทำการตาม Edge Cases ใน spec (รับและคืนวันเดียวกัน = 1, พฤหัส→อังคารถัดไป = 4, จันทร์→จันทร์ถัดไป = 6), ตาม US4 ข้อ 2 (ปิดวันพฤหัส: พุธ→จันทร์ถัดไป = 3) และวันรับช้าสุด = วันนี้ + 14 วัน (FR-002–FR-004)
- [X] T012 [P] เขียน unit test ใน `shared/test/validation.test.js`: ทุกกติกาในตาราง "กติกาที่ตรวจในแอป" ของ data-model.md มีทั้งกรณีผ่านและไม่ผ่าน, ข้อความผิดเป็นภาษาไทยอยู่ใต้ชื่อช่องที่ถูก (`typeId`, `pickupDate`, `returnDate`, `fullName`, `studentId`, `email`, `requestId`, `code`, `date`, `note`), ผิดหลายช่องต้องได้ครบทุกช่องในครั้งเดียว, ผลลัพธ์มีเฉพาะช่องที่รู้จัก และ `k7qx 3mpa` กับ `K7QX-3MPA` แปลงเป็น `K7QX3MPA` ส่วนรหัสที่มี 0, O, 1, I หรือ L ไม่ผ่าน (FR-008, FR-014, FR-034, SC-009)
- [X] T013 [P] เขียน `shared/dates.js` ตาม research R5 เป็นฟังก์ชันล้วนที่รับ `today` เป็นพารามิเตอร์: `todayInBangkok(now)`, `isValidISODate`, `addDays`, `isWeekday`, `isBusinessDay(date, closedSet)`, `countBusinessDays(from, to, closedSet)` (นับรวมวันรับและวันคืน), `calendarDays(from, to)` และ `maxPickupDate(today)` (FR-002–FR-004)
- [X] T014 [P] เขียน `shared/messages.js` ที่รวมข้อความไทยของทุกกติกาในแต่ละช่อง ข้อความของทุก error code ในตาราง "รูปแบบข้อผิดพลาด" ของ contracts/rest-api.md ข้อความ "วันนั้นห้องปิด" (US4 ข้อ 1) ข้อความ "รับอุปกรณ์ไปแล้ว ยกเลิกไม่ได้ กรุณานำอุปกรณ์มาคืนที่เจ้าหน้าที่" (US3 ข้อ 3) ชื่อสถานะ (จองแล้ว, รับแล้ว, คืนแล้ว, ยกเลิกแล้ว) และเหตุผลการยกเลิก (ผู้ยืมยกเลิก, เจ้าหน้าที่ยกเลิก, ไม่มารับ) (FR-031, หลักการ V)
- [X] T015 เขียน `shared/validation.js` (ใช้ T013–T014) ที่มี `validateBooking`, `validateAvailabilityQuery`, `validateClosedDate`, `validateDateParam`, `normalizeLoanCode`, `isValidLoanCode` และ `formatLoanCode` ตามกติกาในหัวข้อ "กติกาที่ตรวจในแอป" ของ data-model.md สำหรับ `loans.full_name`, `loans.student_id`, `loans.email`, `loans.pickup_date`, `loans.return_date`, `loans.loan_code`, `loans.request_id` (รูปแบบ UUID), `closed_dates.closed_on` และ `closed_dates.note` และเพิ่มการตรวจว่า `typeId` เป็นจำนวนเต็มบวกตามหลักการ II ทุกฟังก์ชันรับ `{ today, closedDates }` และคืน `{ ok, value, fields }` ที่ `value` มีเฉพาะช่องที่รู้จัก นับความยาวแบบเดียวกับ `char_length` ของ PostgreSQL แล้วรัน test ของ `shared/` (T011–T012) ให้ผ่าน (FR-008, FR-034, หลักการ II)

### แกนของ server

- [X] T016 [P] เขียน test ใน `server/test/env.test.js` โดยใช้ไฟล์ env ในโฟลเดอร์ชั่วคราว: ขาด `ADMIN_PASSWORD` ต้อง error ที่บอกชื่อตัวแปรโดยไม่มีค่าใดๆ ในข้อความ, `ADMIN_PASSWORD` สั้นกว่า 8 ตัวต้อง error, ไม่มีบรรทัด `PGPASSWORD` ต้อง error แต่ค่าว่างผ่าน และลำดับความสำคัญคือ env ของเครื่อง > `.env.local` > `.env` (research R6, quickstart Q14)
- [X] T017 [P] เขียน `server/src/env.js` ตาม research R6: `loadEnv({ dir, processEnv })` อ่าน `.env` และ `.env.local` ด้วย `util.parseEnv` (ค่าเริ่มต้นของ `dir` คือโฟลเดอร์ `server/` ที่หาจากตำแหน่งของไฟล์นี้ ไม่ใช่ cwd) ตรวจตัวแปรที่ต้องมี แล้วคืน config ที่ `PORT` มีค่าเริ่มต้น 3001 ถ้าขาดตัวใดให้ throw error ที่บอกเฉพาะชื่อตัวแปร และห้ามมีค่าสำรองของค่าลับ (หลักการ IV)
- [X] T018 [P] เขียน `server/src/errors.js`: class `HttpError(status, code, message, extra)` ตัวช่วย `validationError(fields)`, `conflict(code, extra)` และ `notFound()` ที่ใช้ข้อความจาก `shared/messages.js` ให้ได้รูปแบบ error ตาม contracts/rest-api.md และ `toErrorResponse(err)` ที่แปลง error อื่นเป็น 500 `INTERNAL` โดยไม่ส่งรายละเอียดภายใน (หลักการ I: ยืมซ้ำต้องไม่เป็น 500)
- [X] T019 [P] เขียน `server/src/clock.js`: `today()` คืน `todayInBangkok(new Date())` จาก `shared/dates.js` และเมื่อ `NODE_ENV=test` และมี `TEST_TODAY` ให้คืนค่านั้น โดยอ่านค่าใหม่ทุกครั้งที่เรียก (research R5, R14)
- [X] T020 [P] เขียน `server/src/db.js`: `createPool(config, { searchPath })` (ถ้ามี `searchPath` ให้ตั้ง `options: '-c search_path=<schema>'`), `pg.types.setTypeParser(1082, v => v)`, `withTransaction(pool, fn)` ที่ทำ BEGIN/COMMIT/ROLLBACK และคืน client ทุกครั้ง และ `isUniqueViolation(err, constraintName)` ที่ดู code `23505` กับ `err.constraint` โดย SQL ทั้งหมดเป็น parameterized query (research R2, R5)
- [X] T021 เขียน `server/src/middleware/throttle.js` (ใช้ T018): `createThrottle({ maxFailures, windowMs, lockMs, consecutive })` นับในหน่วยความจำแยกตาม `req.ip` มี `check(req)` ที่ throw 429 `TOO_MANY_ATTEMPTS` พร้อม `retryAfter` (วินาที) ให้ error handler ใส่ header `Retry-After`, `fail(req)` และ `reset(req)` (FR-019, FR-021, research R10)
- [X] T022 เขียน `server/src/middleware/sweep.js` (ใช้ T020): `sweepNoShows(db, today)` ใช้ SQL หัวข้อ "ยกเลิกเมื่อไม่มารับ" ใน data-model.md ซึ่งตั้ง data-model.md `loans.status` เป็น `cancelled`, `loans.cancel_reason` เป็น `no_show` และ `loans.cancelled_at` แล้วลบแถว `loan_days` ของรายการเหล่านั้น และ `createSweep({ pool, clock })` ที่คืนฟังก์ชัน `sweep()` (เรียก `sweepNoShows` ด้วยวันนี้จาก `clock`) ให้ route ที่อ่านหรือเขียนข้อมูลการยืมเรียกหลังตรวจข้อมูลผ่านแล้วเท่านั้น ห้ามใส่เป็น middleware ที่รันก่อนการตรวจ (FR-036, research R4, หลักการ II)
- [X] T023 เขียน `server/src/app.js` พร้อม router ว่าง `server/src/routes/public.js` และ `server/src/routes/admin.js`: `createApp({ pool, clock, config })` ตั้ง `trust proxy` เป็น `loopback` ใช้ `express.json({ limit: '10kb' })` สร้าง `sweep` ด้วย `createSweep` แล้วส่งให้ router ทั้งสอง (ไม่ใส่เป็น middleware ของ `/api`) mount `public.js` ที่ `/api` และ `admin.js` ที่ `/api/admin` ให้ `/api` ที่ไม่มี route ตอบ 404 เป็น JSON เสิร์ฟ `client/dist` ด้วย `express.static` เมื่อโฟลเดอร์นั้นมีอยู่ และมี error handler ที่แปลง JSON เสียหรือ body เกิน 10 KB เป็น 400 `VALIDATION_ERROR`, `HttpError` เป็น status และข้อความไทยของมัน (ใส่ `Retry-After` ถ้ามี) และ error อื่นเป็น 500 `INTERNAL` โดย log เฉพาะ stack ไม่ log body หรือค่า env (contracts/rest-api.md "ข้อตกลงทั่วไป", research R1, R10, หลักการ IV)
- [X] T024 เขียน `server/src/index.js` ตาม plan.md: `loadEnv` → `createPool` → ทดสอบการเชื่อมต่อด้วย `SELECT 1` (ถ้าไม่ได้ให้แจ้งเป็นภาษาไทยโดยไม่พิมพ์รหัสผ่าน แล้วหยุด) → `sweepNoShows(today)` → `createApp` → `listen(PORT)`
- [X] T025 เขียน `server/test/helpers.js` ตาม research R14: ตั้ง `process.env.NODE_ENV = 'test'` โหลด env ด้วย `loadEnv` สร้าง pool ที่ `searchPath: 'borrow_test'` แล้วมี `setupDb()` (รัน `CREATE SCHEMA IF NOT EXISTS borrow_test` และ `server/db/schema.sql`), `resetDb()` (ตรวจว่า `SELECT current_schema()` เป็น `borrow_test` ก่อน `TRUNCATE loan_days, equipment_swaps, loans, closed_dates RESTART IDENTITY CASCADE` ทุกครั้ง), `startApp()` (`app.listen(0)` คืน base URL และ `close`), `teardown()`, `setToday(date)`, `api(method, path, { body, cookie })` ที่คืน `{ status, headers, body }`, `book(overrides)` ที่ส่ง POST /api/loans พร้อม `requestId` ใหม่, `insertLoan({ assetCode, pickupDate, returnDate, studentId, status })` ที่เขียน `loans` และ `loan_days` ตรงด้วย SQL (ใส่ค่าที่ CHECK ต้องการตามสถานะ) สำหรับสถานะที่ API สร้างไม่ได้ เช่น การยืมที่เกินกำหนดคืน, `loginAdmin()` ที่คืน cookie และ `snapshot()` ที่เก็บจำนวนแถวและ checksum ของทุกแถว (`md5` ของ `string_agg(t::text …)` ที่เรียงแล้ว) ใน `loans`, `loan_days`, `equipment_swaps` และ `closed_dates` ไว้ตรวจว่าฐานข้อมูลไม่เปลี่ยน ทั้งการเพิ่ม ลบ และแก้แถว
- [X] T026 เขียน test ใน `server/test/sweep.test.js`: ใช้ `insertLoan` สร้างการยืม `booked` ที่วันรับก่อน `TEST_TODAY` หนึ่งรายการ และที่วันรับตรง `TEST_TODAY` หนึ่งรายการ แล้วเรียก `sweepNoShows` รายการแรกต้องเป็น `cancelled` ด้วยเหตุผล `no_show` มี `cancelled_at` และไม่เหลือแถว `loan_days` ส่วนรายการที่สองต้องไม่เปลี่ยน และเรียกซ้ำแล้วไม่มีอะไรเปลี่ยนอีก (FR-036, SC-011)

### แกนของหน้าเว็บ

- [X] T027 [P] เขียน test ใน `client/tests/contrast.test.js`: อ่าน `client/src/globals.css` ดึงค่า token ทั้ง 8 ตัวจาก `:root` และจาก `@media (prefers-color-scheme: dark)` แล้วคำนวณ contrast ตาม WCAG ของทุกคู่ในตาราง contrast ของ research R12 ให้ได้อย่างน้อย 4.5:1 สำหรับข้อความ และ 3:1 สำหรับคู่ของ border ทั้งสองโหมด (SC-008, หลักการ VI)
- [X] T028 [P] สร้าง `client/src/globals.css` ตาม research R12: `@import "tailwindcss";`, `@theme { --color-*: initial; --shadow-*: initial; }`, `@theme inline` ที่ map token 8 ตัวและ `--shadow-card`, ค่า light ใน `:root` พร้อม `color-scheme: light dark`, ค่า dark ใน `@media (prefers-color-scheme: dark) { :root { … } }` และสไตล์พื้นฐานของ `body` (พื้น `background` ตัวอักษร `foreground` และ font ของระบบ) กับช่องกรอกที่ใช้ตัวอักษร 16px (FR-033, หลักการ VI)
- [X] T029 [P] เขียน `client/src/api.js`: `apiFetch(path, { method, body })` ส่งและรับ JSON แบบ same-origin คืน `null` เมื่อได้ 204 และเมื่อไม่ใช่ 2xx ให้ throw `ApiError` ที่มี `status`, `code`, `message`, `fields`, `retryAfter` และข้อมูลอื่นของ error ตามรูปแบบใน contracts/rest-api.md ถ้าเชื่อมต่อไม่ได้ให้ใช้ข้อความภาษาไทย (หลักการ V)
- [X] T030 [P] เขียน `client/src/format.js`: `formatThaiDate(isoDate)` ด้วย `Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })` ตาม research R13 และส่งต่อ `formatLoanCode` จาก `shared/validation.js` (FR-031)
- [X] T031 [P] สร้าง `client/src/components/Card.jsx` (`rounded-2xl bg-surface shadow-card`), `client/src/components/Button.jsx` (แบบ primary, secondary และ danger มีพื้นที่กดอย่างน้อย 44×44px ด้วย `min-h-11 min-w-11` และมีสถานะปิด) และ `client/src/components/Icon.jsx` (SVG inline ที่ใช้ `currentColor`) ตามหัวข้อ "หลักที่ใช้ทุกหน้า" ใน contracts/ui-routes.md โดยใช้สีจาก token เท่านั้น (FR-032, หลักการ V–VI)
- [X] T032 [P] สร้าง `client/src/components/Field.jsx`: label, ช่องกรอก `min-h-11 w-full` (พื้นที่กดอย่างน้อย 44×44px) ตัวอักษร 16px และข้อความผิดใต้ช่องด้วย `text-danger` ที่ผูกด้วย `aria-describedby` ตาม contracts/ui-routes.md
- [X] T033 [P] สร้าง `client/src/components/StatusBadge.jsx` ตามตารางป้ายสถานะใน contracts/ui-routes.md รวมเหตุผลการยกเลิกและ "เกินกำหนดคืน" โดยใช้ชื่อไทยจาก `shared/messages.js`
- [X] T034 สร้าง `client/src/components/ConfirmDialog.jsx` (ใช้ `Button` จาก T031) จาก `<dialog>` ที่มีหัวข้อ เนื้อหา และปุ่มยืนยันกับยกเลิกเป็นภาษาไทย ปิดด้วยปุ่ม Esc ได้ และปิดปุ่มระหว่างรอผล (contracts/ui-routes.md: ทุกการกระทำที่เปลี่ยนข้อมูลต้องผ่าน ConfirmDialog)
- [X] T035 เขียน `client/src/App.jsx` ใหม่ทั้งไฟล์: hook `useHashRoute()` ที่ฟัง `hashchange`, layout ที่มีแถบบนชื่อ "ยืมอุปกรณ์ห้องปฏิบัติการ" และเมนู "จองอุปกรณ์" (`#/`), "ตรวจสอบการยืม" (`#/check`) และ "เจ้าหน้าที่" (`#/admin`), เนื้อหาหน้านักศึกษากว้างสุด `max-w-md` (28rem) และหน้าเจ้าหน้าที่ `max-w-4xl` (56rem), ใช้งานได้ที่ 360px โดยไม่มีแถบเลื่อนแนวนอน และตาราง route ที่แต่ละ story มาเพิ่มหน้า (route ที่ยังไม่มีหน้าแสดง "หน้านี้ยังไม่พร้อมใช้งาน") ตาม contracts/ui-routes.md และ research R13 (FR-032)
- [X] T036 แก้ `client/src/main.jsx` ให้ import `./globals.css` แทน `./index.css` แล้วลบไฟล์ starter ของ Vite ได้แก่ `client/src/index.css`, `client/src/App.css`, `client/src/assets/` และ `client/public/icons.svg` (plan.md: Structure Decision)

**Checkpoint**: `cd server && npm test` ผ่าน test ของ shared, env และ sweep, `cd client && npm test` ผ่าน test contrast และ `cd client && npm run dev` เปิด layout ภาษาไทยได้

---

## Phase 3: User Story 1 - นักศึกษาจองยืมอุปกรณ์ (Priority: P1) 🎯 MVP

**Goal**: นักศึกษาเลือกประเภทและช่วงวัน เห็นจำนวนชิ้นว่าง กรอกข้อมูล แล้วได้รหัสการยืม ระบบเลือกชิ้นที่ว่างครบทุกวันให้ และไม่มีชิ้นใดถูกยืมซ้อนวันแม้ส่งคำขอพร้อมกัน

**Independent Test**: จองหลายรายการในช่วงวันต่างๆ แล้วตรวจว่าจำนวนชิ้นว่างลดลงถูกต้อง ทุกการจองได้รหัสการยืม และไม่มีชิ้นใดถูกจองซ้อนวัน (quickstart.md Q1–Q7)

### Tests for User Story 1 ⚠️

> เขียน test ก่อน และต้องเห็นว่า fail ก่อนเริ่ม implementation

- [X] T037 [P] [US1] เขียน test ใน `server/test/availability.test.js`: GET /api/equipment-types ได้ 4 ประเภทที่ `total` เป็น 3, 4, 2, 6; GET /api/calendar ได้ `today`, `maxPickupDate` (วันนี้ + 14) และ `closedDates`; GET /api/availability ของกล้อง DSLR จันทร์–พุธที่ยังว่างได้ 3 จาก 3 และ `businessDays` 3 (US1 ข้อ 1) หลังจอง 1 รายการได้ 2 จาก 3 และเมื่อทุกวันมีชิ้นว่างแต่ไม่มีชิ้นใดว่างครบทุกวัน (สร้างด้วย `insertLoan`) ได้ 0 (Edge Cases); query ผิดทุกแบบ ได้แก่ ขาดช่อง, รูปแบบวันผิด, วันเสาร์, วันที่ผ่านมาแล้ว, เกินวันนี้ + 14, วันคืนก่อนวันรับ, เกิน 5 วันทำการ และ `typeId` ที่ไม่ใช่ตัวเลขหรือไม่มีอยู่จริง ได้ 400 `VALIDATION_ERROR` พร้อมข้อความไทยรายช่องและ `snapshot()` ไม่เปลี่ยน แม้มีการจองที่เลยวันรับแล้วไม่มีคนมารับค้างอยู่ (สร้างด้วย `insertLoan`) และเมื่อส่ง query ที่ถูกต้อง การจองนั้นจึงเป็น `cancelled` ด้วยเหตุผล `no_show` (FR-006, FR-036, SC-002, หลักการ II)
- [X] T038 [P] [US1] เขียน test ใน `server/test/bookings.test.js`: POST /api/loans สำเร็จได้ 201 ตามตัวอย่างใน contracts/rest-api.md (`loanCode` แบบ `XXXX-XXXX`, `status` `booked`, `assetCode`, `businessDays` และ `studentIdMasked` ที่เห็นแค่ 4 หลักท้ายโดยไม่มี email) และมีแถว `loan_days` ครบทุกวันตามปฏิทินตั้งแต่วันรับถึงวันคืน (US1 ข้อ 2); `requestId` เดิมส่งซ้ำได้ 200 กับ `loanCode` เดิมและมีการยืมรายการเดียว (FR-015); รหัสนักศึกษาที่มีการยืมกล้องที่ยังไม่จบจองกล้องอีกได้ 409 `ACTIVE_LOAN_SAME_TYPE` ที่ไม่มีรหัสหรือรายละเอียดของการยืมเดิม แต่ยังจองขาตั้งได้ (US1 ข้อ 7); รหัสนักศึกษาที่มีการยืมเกินกำหนดคืน (`insertLoan`) จองไม่ได้ทุกประเภทด้วย 409 `OVERDUE_LOAN` โดยการจองเดิมยังอยู่ และจองได้เมื่อการยืมนั้นเป็น `returned` (US1 ข้อ 8, FR-037); ของเต็มได้ 409 `NO_AVAILABILITY` พร้อม `available` และ `total` (FR-011); ชิ้นที่ยังอยู่กับการยืมที่เกินกำหนดคืนถูกเลือกเป็นลำดับท้าย (data-model.md "การจอง" ขั้น 3); ข้อมูลผิดทุกกติกา รวมถึงไม่ส่ง `requestId`, ชนิดข้อมูลผิด, JSON เสีย และ body เกิน 10 KB ได้ 400 พร้อมข้อความไทยรายช่องและ `snapshot()` ไม่เปลี่ยน แม้มีการจองที่ไม่มีคนมารับค้างอยู่ ส่วนช่องที่ไม่รู้จัก เช่น `status` ถูกละทิ้ง (FR-034, SC-009, หลักการ II)
- [X] T039 [P] [US1] เขียน test ใน `server/test/concurrency.test.js` ตามด่านตรวจของ constitution: (1) INSERT แถว `loan_days` ที่ (equipment_id, loan_date) ซ้ำได้ error `23505` ของ `loan_days_one_loan_per_item_per_day`; (2) จองประเภทหนึ่งจนเต็มแล้วจองช่วงที่ทับกันอีกได้ 409 ไม่ใช่ 500; (3) ส่ง POST พร้อมกัน 20 คำขอ (คนละรหัสนักศึกษา) ให้ประเภทที่เหลือว่าง 1 ชิ้น ได้ 201 หนึ่งรายการและ 409 `NO_AVAILABILITY` 19 รายการ (SC-003); (4) เหลือว่าง N ชิ้นแล้วส่ง N คำขอพร้อมกัน ได้ 201 ครบและ `assetCode` ไม่ซ้ำกัน (SC-004, FR-010); (5) รหัสนักศึกษาเดียวกันจองประเภทเดียวกันพร้อมกัน สำเร็จรายการเดียวและที่เหลือได้ 409 `ACTIVE_LOAN_SAME_TYPE` (FR-012); (6) `requestId` เดียวกันส่งพร้อมกัน มีการยืมรายการเดียวและทุกคำตอบได้ `loanCode` เดียวกัน (FR-015); หลังทุกกรณี query ของ quickstart.md Q4 ต้องไม่มีแถว (SC-005, หลักการ I)

### Implementation for User Story 1

- [X] T040 [P] [US1] เขียน `server/src/services/closedDates.js` ส่วนอ่าน: `listClosedDates(db, from, to)` คืน `{ date, note }` เรียงตามวัน จาก data-model.md `closed_dates.closed_on` และ `closed_dates.note` ให้การตรวจวันและ GET /api/calendar ใช้ (FR-002)
- [X] T041 [P] [US1] เขียน `server/src/services/availability.js`: `listEquipmentTypes(db)` ที่เรียงตาม data-model.md `equipment_types.sort_order` ใช้ `equipment_types.name_th` เป็น `name` และนับ `total`, `countAvailable(db, typeId, pickupDate, returnDate)` ด้วย SQL หัวข้อ "จำนวนชิ้นว่าง" และ `findCandidates(db, typeId, pickupDate, returnDate, today)` ด้วย SQL ของ "การจอง" ขั้น 3 ใน data-model.md ที่เรียงตาม `equipment.asset_code` (FR-006, FR-009)
- [X] T042 [P] [US1] เขียน `client/src/components/DayPicker.jsx`: ปุ่มวันเฉพาะวันทำการในช่วง `from`–`to`, วันปิดเป็นปุ่มที่กดไม่ได้พร้อมหมายเหตุ, แสดงวันด้วย `formatThaiDate`, ปุ่มวันมีพื้นที่กดอย่างน้อย 44×44px (`min-h-11 min-w-11`) และขึ้นบรรทัดใหม่โดยไม่มีแถบเลื่อนแนวนอนที่ 360px (contracts/ui-routes.md `#/` ขั้น 2, research R13)
- [X] T043 [US1] เขียน `server/src/services/loans.js` ส่วนการจอง (ใช้ T040–T041): `createLoan(pool, input, { today, closedDates })` ทำตามหัวข้อ "การจอง" ขั้น 1–5 ใน data-model.md ใน transaction เดียว (READ COMMITTED) โดยใช้ `SAVEPOINT pick` ต่อชิ้น เขียน data-model.md `loans.request_id`, `loans.loan_code`, `loans.type_id`, `loans.equipment_id`, `loans.full_name`, `loans.student_id`, `loans.email`, `loans.pickup_date`, `loans.return_date` และ `loan_days.loan_date` หนึ่งแถวต่อวันตามปฏิทิน และแปลง `23505` ตามชื่อ constraint ในตารางของหัวข้อนั้น; รหัสการยืมสุ่มด้วย `crypto.randomInt` จากชุด 31 ตัวใน research R7 และสุ่มใหม่ไม่เกิน 5 ครั้งเมื่อชน `loans_loan_code_key`; และ `toPublicLoan(row)` ที่ให้ผลตามตัวอย่างของ POST /api/loans ใน contracts/rest-api.md โดย `businessDays` คำนวณด้วย `countBusinessDays` (FR-009–FR-015, FR-037, หลักการ I)
- [X] T044 [US1] เพิ่ม route ใน `server/src/routes/public.js` ตาม contracts/rest-api.md: GET /api/equipment-types, GET /api/calendar (`closedDates` ตั้งแต่วันนี้ถึงอีก 31 วัน), GET /api/availability และ POST /api/loans ที่หยิบเฉพาะช่องที่รู้จัก ตรวจด้วย `shared/validation.js` โดยส่งวันนี้และวันปิดในช่วงที่ขอ ตอบ 400 `VALIDATION_ERROR` ที่ช่อง `typeId` เมื่อไม่มีประเภทนั้น เมื่อข้อมูลผ่านแล้ว GET /api/availability และ POST /api/loans จึงเรียก `sweep()` ก่อนนับหรือจอง แล้ว POST /api/loans เรียก `createLoan` ตอบ 201 เมื่อสร้างใหม่และ 200 เมื่อ `requestId` ซ้ำ (FR-006–FR-015, FR-034, FR-036, หลักการ II)
- [X] T045 [US1] เขียน `client/src/pages/BookingPage.jsx` ส่วนเลือกตาม contracts/ui-routes.md `#/` ขั้น 1–3: card เลือกประเภท (ชื่อและ "ทั้งหมด N ชิ้น") → DayPicker วันรับตั้งแต่ `today` ถึง `maxPickupDate` จาก GET /api/calendar → DayPicker วันคืนไม่เกิน 5 วันทำการ → ข้อความ "ว่าง X จาก Y ชิ้น · N วันทำการ" จาก GET /api/availability หรือ "เต็มในช่วงนี้ กรุณาเลือกวันอื่น" โดยไม่แสดงฟอร์ม (FR-006, FR-007)
- [X] T046 [US1] เขียน `client/src/pages/BookingPage.jsx` ส่วนฟอร์มและผลตาม contracts/ui-routes.md `#/` ขั้น 4–7: ฟอร์มชื่อ-นามสกุล รหัสนักศึกษา (`inputmode="numeric"`) และอีเมล (`type="email"`) ที่ตรวจด้วย `shared/validation.js` โดยใช้ `today` จาก API ตอนออกจากช่องและตอนกดจอง → `ConfirmDialog` สรุปรายการ → POST /api/loans พร้อม `requestId` แบบ UUID v4 จาก `crypto.getRandomValues` (research R8) และปิดปุ่มระหว่างส่ง → หน้าสำเร็จที่มีรหัสการยืมตัวใหญ่ ปุ่มคัดลอก (ถ้าใช้ `navigator.clipboard` ไม่ได้ให้เลือกข้อความแทน) สรุปรายการ ข้อความ "จดหรือบันทึกภาพหน้าจอรหัสนี้ไว้ ระบบไม่ส่งอีเมล" ปุ่ม "จองประเภทอื่นช่วงเดียวกัน" ที่เก็บวันกับข้อมูลส่วนตัวไว้และใช้ `requestId` ใหม่ (FR-038) และลิงก์ไป `#/check/<รหัสการยืม>` → ถ้าได้ 409 `NO_AVAILABILITY` แสดงจำนวนว่างล่าสุดแล้วให้เลือกวันใหม่ ส่วน 400 และ 409 แบบอื่นแสดงข้อความจาก API (FR-008–FR-015, FR-038)
- [X] T047 [US1] ผูก `#/` กับ `BookingPage` ใน `client/src/App.jsx`

**Checkpoint**: test ของ US1 ผ่าน และทำ quickstart.md Q1–Q7 ได้ ถึงตรงนี้นักศึกษาจองได้โดยไม่ชนกัน (MVP)

---

## Phase 4: User Story 2 - เจ้าหน้าที่ส่งมอบและรับคืนรายวัน (Priority: P2)

**Goal**: เจ้าหน้าที่เข้าระบบด้วยรหัสผ่านเดียว เห็นรายการส่งมอบ รับคืน และเกินกำหนดคืน แล้วกด "รับแล้ว", "คืนแล้ว", "ยกเลิก" หรือ "เปลี่ยนชิ้น" โดยยืนยันก่อนทุกครั้ง

**Independent Test**: เตรียมการยืมตัวอย่างหลายรายการ แล้วตรวจว่าเข้าสู่ระบบได้เฉพาะเมื่อรหัสผ่านถูก รายการของแต่ละวันถูกต้อง และการเปลี่ยนสถานะเป็นไปตามกติกา (quickstart.md Q8–Q10 และ Q12 ส่วนรหัสผ่าน)

### Tests for User Story 2 ⚠️

- [X] T048 [P] [US2] เขียน test ใน `server/test/admin-auth.test.js`: ทุก route ใต้ /api/admin ยกเว้น login ที่ไม่มี cookie ได้ 401 `UNAUTHENTICATED` โดยไม่มีข้อมูลการยืม (US2 ข้อ 1, FR-020); login ที่ไม่ส่งรหัสผ่านหรือรหัสผ่านไม่ใช่ข้อความได้ 400 และ `snapshot()` ไม่เปลี่ยน รหัสผิดได้ 401 `WRONG_PASSWORD` และรหัสถูกได้ 204 พร้อม cookie `admin_session` ที่มี `HttpOnly`, `SameSite=Strict`, `Path=/api/admin` และ `Max-Age=28800`; GET /api/admin/session ได้ `authenticated: true`; logout ได้ 204 และ cookie เดิมใช้ไม่ได้อีก; ผิด 5 ครั้งติดกันแล้วครั้งที่ 6 ได้ 429 `TOO_MANY_ATTEMPTS` พร้อม `Retry-After` แม้รหัสถูก และเข้าสำเร็จแล้วตัวนับเริ่มใหม่ (US2 ข้อ 8, FR-021); `createSessionStore` ที่ `now` เลย 8 ชั่วโมงแล้วคืน `null` (Assumptions)
- [X] T049 [P] [US2] เขียน test ใน `server/test/admin-day.test.js`: GET /api/admin/day ที่ไม่ส่ง `date` ได้วันนี้; `handovers` คือการยืมที่วันรับตรงวันนั้น และ `returns` คือการยืมที่วันคืนตรงวันนั้น ไม่รวมรายการที่ยกเลิกแล้ว และแต่ละรายการมีทุกช่องตามตัวอย่างใน contracts/rest-api.md (US2 ข้อ 2, FR-022); `overdue` มีเฉพาะเมื่อ `isToday` และแสดงการยืม `picked_up` ที่เลยวันคืนแล้ว (US2 ข้อ 6, FR-023); `itemStillOut` เป็นจริงเมื่อชิ้นนั้นมีการยืมอื่นสถานะ `picked_up` (FR-029); การจองที่ไม่มีคนมารับ เมื่อขึ้นวันใหม่เป็น `cancelled` ด้วยเหตุผล `no_show` และวันที่เหลือว่างให้จอง (US2 ข้อ 9, FR-036, SC-011); `date` ผิดรูปแบบได้ 400 และ `snapshot()` ไม่เปลี่ยน (หลักการ II)
- [X] T050 [P] [US2] เขียน test ใน `server/test/admin-actions.test.js`: "รับแล้ว" ได้เฉพาะ `booked` ในวันรับ วันอื่นได้ 409 `NOT_PICKUP_DAY` และบันทึกเวลา (US2 ข้อ 3, FR-025, FR-028); "คืนแล้ว" ก่อนวันคืนตั้ง `returnedOn` เป็นวันนี้และลบแถว `loan_days` หลังวันนี้ ชิ้นนั้นจองได้ตั้งแต่วันถัดไป แต่วันนี้ยังเป็นของการยืมเดิม (US2 ข้อ 4, FR-026); เจ้าหน้าที่ยกเลิก `booked` ได้ `cancelled` ด้วยเหตุผล `staff` และทุกวันว่าง (US2 ข้อ 5, FR-027); ยกเลิกรายการที่ยกเลิกแล้วหรือคืนแล้วได้ 409 `INVALID_STATE` พร้อมสถานะล่าสุด (Edge Cases); GET /api/admin/loans/:code ได้รายละเอียดเต็ม รวม email รหัสนักศึกษา เวลาทุกสถานะ และประวัติเปลี่ยนชิ้น (US2 ข้อ 7, FR-024); "เปลี่ยนชิ้น" ได้ชิ้นอื่นประเภทเดียวกันที่ว่างครบทุกวัน มีแถวใน `equipment_swaps` และได้ `assetCode` ใหม่ (US2 ข้อ 10, FR-039) ถ้าไม่มีชิ้นว่างได้ 409 `NO_ALTERNATIVE` และ `snapshot()` ไม่เปลี่ยน; ส่ง "รับแล้ว" กับ "ยกเลิก" ของรายการเดียวกันพร้อมกัน ได้ 200 หนึ่งครั้งและ 409 `INVALID_STATE` หนึ่งครั้ง (FR-028); "เปลี่ยนชิ้น" พร้อมกับการจองที่แย่งชิ้นว่างตัวสุดท้าย ได้ชิ้นนั้นเพียงฝ่ายเดียว (Edge Cases); `:code` ผิดรูปแบบในทุก route ของการยืมได้ 400 และ `snapshot()` ไม่เปลี่ยน (หลักการ II)

### Implementation for User Story 2

- [X] T051 [P] [US2] เขียน `server/src/sessions.js`: `createSessionStore({ ttlMs, now })` (ค่าเริ่มต้น 8 ชั่วโมงและ `Date.now`) ที่มี `create()` สุ่ม token 32 ไบต์ด้วย `crypto.randomBytes` แล้วคืน token กับ `expiresAt`, `get(token)` ที่ลบและคืน `null` เมื่อหมดอายุ และ `destroy(token)` (research R9, Assumptions)
- [X] T052 [P] [US2] เขียน `server/src/middleware/adminAuth.js`: `checkPassword(input, adminPassword)` ที่เทียบ SHA-256 ของทั้งสองค่าด้วย `crypto.timingSafeEqual` และ `requireAdmin(store)` ที่อ่าน cookie `admin_session` จาก header `Cookie` เอง (ไม่เพิ่ม dependency) ถ้าไม่มีหรือหมดอายุตอบ 401 `UNAUTHENTICATED` (research R9, FR-020)
- [X] T053 [P] [US2] เขียน `client/src/pages/AdminLoginPage.jsx`: ช่องรหัสผ่าน `type="password"` ที่ส่ง POST /api/admin/login แสดงข้อความของ 401 และ 429 (บอกจำนวนนาทีที่ต้องรอจาก `Retry-After`) และไม่เก็บรหัสผ่านไว้ในเบราว์เซอร์ (contracts/ui-routes.md `#/admin`, ข้อกำหนดด้านความปลอดภัยใน constitution)
- [X] T054 [US2] เพิ่มใน `server/src/services/loans.js`: `getAdminLoan(db, code)` ที่คืนรายละเอียดเต็ม รวม data-model.md `loans.email`, `loans.student_id`, `loans.created_at`, `loans.picked_up_at`, `loans.returned_at`, `loans.cancelled_at`, `loans.cancel_reason`, `loans.returned_on` และประวัติจาก `equipment_swaps` พร้อมรหัสครุภัณฑ์, `toAdminLoan(row)` และ `listDay(db, date, today)` ที่ใช้เงื่อนไขในหัวข้อ "รายการรายวันของเจ้าหน้าที่" ของ data-model.md สำหรับ `handovers`, `returns`, `overdue` (เฉพาะเมื่อ `date` เป็นวันนี้) และ `itemStillOut` (FR-022–FR-024, FR-029)
- [X] T055 [US2] เพิ่มการเปลี่ยนสถานะใน `server/src/services/loans.js` ตามตาราง "สถานะของการยืม" ใน data-model.md โดยแต่ละครั้งเป็น UPDATE ที่ใส่สถานะเดิมใน WHERE และอยู่ใน transaction เดียวกับการลบแถวรายวัน ถ้าไม่โดนแถวใดตอบ 409 `INVALID_STATE` พร้อมสถานะล่าสุด: `pickupLoan` (ตั้ง data-model.md `loans.status` เป็น `picked_up` และ `loans.picked_up_at` ได้เฉพาะเมื่อวันนี้ตรงกับ `loans.pickup_date` ไม่งั้นตอบ 409 `NOT_PICKUP_DAY`), `returnLoan` (ตั้ง `loans.returned_on` เป็นวันนี้และ `loans.returned_at` แล้วลบ `loan_days` ที่หลังวันนี้ตาม SQL หัวข้อ "คืน") และ `cancelLoan(db, code, reason)` (ตั้ง `loans.cancel_reason` เป็น `staff` หรือ `student` และ `loans.cancelled_at` แล้วลบ `loan_days` ทั้งหมด) (FR-017, FR-018, FR-025–FR-028)
- [X] T056 [US2] เพิ่ม `swapLoan(pool, code)` ใน `server/src/services/loans.js` ตามหัวข้อ "เปลี่ยนชิ้น" ขั้น 1–4 ใน data-model.md: ล็อกการยืม `booked` ด้วย `FOR UPDATE` หาชิ้นประเภทเดียวกันที่ไม่ใช่ชิ้นเดิม ว่างครบทุกวันของการยืม และไม่มีการยืม `picked_up` ค้างอยู่ แล้วลองทีละชิ้นด้วย `SAVEPOINT swap` กับ UPDATE data-model.md `loans.equipment_id` (cascade ย้าย `loan_days.equipment_id` ตาม) ถ้าชน `23505` ให้ลองชิ้นถัดไป เมื่อสำเร็จบันทึก `equipment_swaps.from_equipment_id`, `equipment_swaps.to_equipment_id` และ `equipment_swaps.swapped_at` ถ้าไม่มีชิ้นใดได้ตอบ 409 `NO_ALTERNATIVE` โดยไม่เปลี่ยนอะไร (FR-039, หลักการ I)
- [X] T057 [US2] เพิ่ม route ของเจ้าหน้าที่ใน `server/src/routes/admin.js` ตาม contracts/rest-api.md "Admin endpoints" และสร้าง session store กับตัวนับรหัสผ่าน (ผิด 5 ครั้งติดกัน ล็อก 15 นาที) ใน `createApp` ของ `server/src/app.js`: POST login อยู่นอก `requireAdmin` (400 เมื่อไม่ส่งรหัสผ่านหรือไม่ใช่ข้อความ, 429 เมื่อถูกล็อก, รหัสถูกให้ล้างตัวนับและตั้ง cookie `admin_session` ตาม research R9 โดยเพิ่ม `Secure` เมื่อ `req.secure`) ส่วน route อื่นทั้งหมดอยู่หลัง `requireAdmin` ได้แก่ POST logout (ลบ session และ cookie), GET session, GET day (ตรวจ `date` ด้วย `validateDateParam`), GET loans/:code และ POST loans/:code/pickup, return, cancel, swap โดยทุก `:code` ผ่าน `normalizeLoanCode` และตอบ 400 `VALIDATION_ERROR` ที่ช่อง `code` เมื่อผิดรูปแบบ ส่วน GET day และทุก route ของ `:code` เรียก `sweep()` หลังตรวจผ่านแล้วเท่านั้น (FR-020–FR-029, FR-036, FR-039, หลักการ II)
- [X] T058 [US2] เขียน `client/src/pages/AdminDayPage.jsx` ส่วนแสดงรายการตาม contracts/ui-routes.md `#/admin`: เรียก GET /api/admin/session ถ้าได้ 401 แสดง `AdminLoginPage`; แถบเลือกวัน (`<input type="date">` และปุ่ม "วันนี้"), ช่องค้นด้วยรหัสการยืมที่แสดงรายละเอียดจาก GET /api/admin/loans/:code, ปุ่มออกจากระบบ และลิงก์ "วันปิดทำการ"; ส่วนส่งมอบ รับคืน และเกินกำหนดคืน (เฉพาะวันนี้) เป็น card บนมือถือและตารางบนจอกว้าง แต่ละรายการแสดงทุกช่องตาม FR-022 พร้อม `StatusBadge` และคำเตือน "ชิ้นนี้ยังไม่ถูกคืน" เมื่อ `itemStillOut` (FR-020, FR-022–FR-024, FR-029, SC-006)
- [X] T059 [US2] เพิ่มปุ่มใน `client/src/pages/AdminDayPage.jsx` ตามตารางปุ่มใน contracts/ui-routes.md: "รับแล้ว" (จองแล้วและวันนี้เป็นวันรับ), "คืนแล้ว" (รับแล้ว), "ยกเลิก" (จองแล้ว) และ "เปลี่ยนชิ้น" (จองแล้ว และเด่นขึ้นเมื่อมีคำเตือน) ทุกปุ่มผ่าน `ConfirmDialog` แล้วเรียก API และโหลดรายการใหม่ ถ้าได้ 409 แสดงข้อความพร้อมสถานะล่าสุด และถ้าได้ 401 กลับไปที่ฟอร์มรหัสผ่าน (FR-025–FR-028, FR-039, SC-006)
- [X] T060 [US2] ผูก `#/admin` กับ `AdminDayPage` ใน `client/src/App.jsx`

**Checkpoint**: test ของ US1 และ US2 ผ่าน และทำ quickstart.md Q8–Q10 กับ Q12 ส่วนรหัสผ่านได้

---

## Phase 5: User Story 3 - นักศึกษาตรวจสอบหรือยกเลิกด้วยรหัสการยืม (Priority: P3)

**Goal**: นักศึกษาใช้รหัสการยืมดูสถานะ และยกเลิกเองได้ถ้ายังไม่มารับอุปกรณ์

**Independent Test**: สร้างการยืมแล้วใช้รหัสการยืมดูสถานะและยกเลิก รวมถึงลองรหัสผิดและลองยกเลิกรายการที่รับไปแล้ว (quickstart.md Q12 ส่วนรหัสการยืม และ Q13)

### Tests for User Story 3 ⚠️

- [X] T061 [P] [US3] เขียน test ใน `server/test/check.test.js`: GET /api/loans/:code ด้วยรหัสที่ถูก (รวมแบบตัวเล็ก มีช่องว่าง หรือไม่มีขีด) ได้ 200 ที่มีประเภท รหัสครุภัณฑ์ วันรับ วันคืน สถานะ `cancelReason` ชื่อ และ `studentIdMasked` ที่เห็น 4 หลักท้าย โดยไม่มีช่อง email (US3 ข้อ 1, FR-016, FR-035); รหัสที่ไม่มีอยู่ได้ 404 `NOT_FOUND` "ไม่พบการยืมนี้" (US3 ข้อ 4); POST cancel ของ `booked` ได้ `cancelled` ด้วยเหตุผล `student` และจำนวนว่างกลับมาทันที (US3 ข้อ 2, FR-017, FR-018); ยกเลิก `picked_up` ได้ 409 `INVALID_STATE` ที่แนะนำให้นำอุปกรณ์มาคืนที่เจ้าหน้าที่ (US3 ข้อ 3); ยกเลิกรายการที่ยกเลิกแล้วหรือคืนแล้วได้ 409 พร้อมสถานะล่าสุด; `:code` ผิดรูปแบบได้ 400 ทั้งตอนดูและตอนยกเลิก โดย `snapshot()` ไม่เปลี่ยน (หลักการ II); รหัสที่ไม่พบหรือผิดรูปแบบรวม 10 ครั้งภายใน 15 นาที ทั้งตอนดูและตอนยกเลิก ทำให้คำขอถัดไปได้ 429 `TOO_MANY_ATTEMPTS` พร้อม `Retry-After` แม้ใช้รหัสที่ถูก (FR-019, research R10)

### Implementation for User Story 3

- [X] T062 [P] [US3] เพิ่ม `getPublicLoan(db, code)` ใน `server/src/services/loans.js` ที่คืนผลของ `toPublicLoan` พร้อม `cancelReason` ตามตัวอย่างของ GET /api/loans/:code ใน contracts/rest-api.md (FR-016, FR-035)
- [X] T063 [P] [US3] เขียน `client/src/pages/CheckPage.jsx` ตาม contracts/ui-routes.md `#/check`: ช่องรหัสการยืมที่รับทั้งแบบมีและไม่มีขีด (เติมค่าจาก `#/check/XXXX-XXXX`), รายละเอียดพร้อม `StatusBadge` และเหตุผลเมื่อยกเลิกแล้วโดยไม่แสดงอีเมล, ปุ่ม "ยกเลิกการยืม" เฉพาะสถานะจองแล้วที่ผ่าน `ConfirmDialog` ก่อนเรียก POST cancel, 404 แสดง "ไม่พบการยืมนี้" และ 429 แสดงเวลาที่ต้องรอ (FR-016–FR-019)
- [X] T064 [US3] เพิ่ม GET /api/loans/:code และ POST /api/loans/:code/cancel ใน `server/src/routes/public.js` (ใช้ `getPublicLoan` และ `cancelLoan(db, code, 'student')` จาก T055) และสร้างตัวนับรหัสการยืม (ผิด 10 ครั้งใน 15 นาที ล็อก 15 นาที แยกตาม IP) ใน `createApp` ของ `server/src/app.js`: ถูกล็อกอยู่ตอบ 429 ก่อนค้น, `:code` ผิดรูปแบบตอบ 400 ที่ช่อง `code` และนับเป็นการลองผิด, รูปแบบถูกแล้วจึงเรียก `sweep()` ก่อนค้น, ไม่พบตอบ 404 และนับเป็นการลองผิด, ยกเลิก `picked_up` ใช้ข้อความแนะนำให้นำอุปกรณ์มาคืนจาก `shared/messages.js` (FR-016–FR-019, FR-036, research R10)
- [X] T065 [US3] ผูก `#/check` และ `#/check/:code` กับ `CheckPage` ใน `client/src/App.jsx`

**Checkpoint**: test ของ US1–US3 ผ่าน และทำ quickstart.md Q12 กับ Q13 ได้

---

## Phase 6: User Story 4 - เจ้าหน้าที่กำหนดวันปิดทำการ (Priority: P4)

**Goal**: เจ้าหน้าที่เพิ่มและลบวันปิดทำการ เพื่อไม่ให้นักศึกษาเลือกวันนั้นเป็นวันรับหรือวันคืน และไม่นับวันนั้นเป็นวันทำการ

**Independent Test**: เพิ่มวันปิด แล้วตรวจว่านักศึกษาเลือกวันนั้นไม่ได้ และการนับวันทำการไม่นับวันนั้น (quickstart.md Q11)

### Tests for User Story 4 ⚠️

- [X] T066 [P] [US4] เขียน test ใน `server/test/closed-dates.test.js`: ทุก route ของวันปิดต้องมี cookie เจ้าหน้าที่ ไม่มีได้ 401; POST /api/admin/closed-dates ด้วยวันจันทร์–ศุกร์ที่ยังไม่ผ่านพร้อมหมายเหตุได้ 201 และเห็นใน GET /api/admin/closed-dates และ GET /api/calendar; วันเสาร์–อาทิตย์ วันที่ผ่านไปแล้ว รูปแบบวันผิด และหมายเหตุที่ยาวเกินหรือไม่ใช่ข้อความ ได้ 400 โดย `snapshot()` ไม่เปลี่ยน (Edge Cases, หลักการ II); วันเดิมซ้ำได้ 409 `ALREADY_CLOSED` โดยไม่มีการยืมใดถูกยกเลิก; POST /api/admin/closed-dates/preview ที่ไม่ส่ง `date` รูปแบบวันผิด วันเสาร์–อาทิตย์ หรือวันที่ผ่านไปแล้ว ได้ 400 โดย `snapshot()` ไม่เปลี่ยน (หลักการ II); วันศุกร์ที่มีนัดคืน 2 รายการ (`booked` 1 และ `picked_up` 1) preview แสดงทั้ง 2 รายการโดยยังไม่ยกเลิกอะไร และเมื่อเพิ่มวันนั้น รายการ `booked` เป็น `cancelled` ด้วยเหตุผล `staff` มี `cancelled_at` และไม่เหลือแถว `loan_days` ส่วนรายการ `picked_up` ไม่เปลี่ยน และ `affected` ในคำตอบมีทั้ง 2 รายการพร้อมสถานะล่าสุด (US4 ข้อ 3, FR-030); การจอง `booked` ที่วันรับตรงวันปิดถูกยกเลิกแบบเดียวกัน ส่วนการยืมที่วันปิดอยู่ระหว่างวันรับกับวันคืนไม่เปลี่ยน (Edge Cases); เมื่อเลยวันปิดแล้ว รายการ `picked_up` ที่ยังไม่คืนขึ้นใน `overdue` (FR-023); หลังปิดวันพฤหัส GET /api/availability ของพุธถึงจันทร์ถัดไปได้ `businessDays` 3 (US4 ข้อ 2) และการจองที่วันรับหรือวันคืนตรงวันปิดได้ 400 พร้อมข้อความ "วันนั้นห้องปิด" (US4 ข้อ 1); DELETE วันที่มีอยู่ได้ 204 วันที่ไม่มีได้ 404 และรูปแบบผิดได้ 400 โดย `snapshot()` ไม่เปลี่ยน; ลบวันปิดที่อยู่ในช่วงของการยืมที่มีอยู่แล้ว วันนั้นยังเป็นของการยืมเดิม (Edge Cases)

### Implementation for User Story 4

- [X] T067 [P] [US4] เพิ่มใน `server/src/services/closedDates.js`: `listUpcomingClosedDates(db, today)`, `previewClosedDate(db, date)` ด้วย SQL หัวข้อ "รายการที่กระทบเมื่อเพิ่มวันปิด" ใน data-model.md ที่คืนรายการด้วย `toAdminLoan` จาก T054, `addClosedDate(pool, { date, note })` ที่ทำตามหัวข้อ "เพิ่มวันปิด" ใน data-model.md ใน transaction เดียว: เขียน data-model.md `closed_dates.closed_on` และ `closed_dates.note` (ชน primary key ตอบ 409 `ALREADY_CLOSED` โดยไม่ยกเลิกอะไร) ยกเลิกการยืม `booked` ที่วันรับหรือวันคืนตรงวันนั้นโดยตั้ง data-model.md `loans.status` เป็น `cancelled`, `loans.cancel_reason` เป็น `staff` และ `loans.cancelled_at` แล้วลบแถว `loan_days` ของรายการเหล่านั้น และคืน `affected` ด้วย `toAdminLoan` พร้อมสถานะล่าสุด และ `removeClosedDate(db, date)` (FR-030)
- [X] T068 [P] [US4] เขียน `client/src/pages/AdminClosedDatesPage.jsx` ตาม contracts/ui-routes.md `#/admin/closed-dates`: รายการวันปิดที่ยังไม่ผ่าน (วันที่แบบไทยและหมายเหตุ) พร้อมปุ่มลบที่ผ่าน `ConfirmDialog` และฟอร์มเพิ่มที่มี `<input type="date">` กับหมายเหตุ ตรวจด้วย `validateClosedDate` แล้วเรียก POST preview ก่อนเปิด `ConfirmDialog` ถ้ามีรายการที่กระทบให้แสดงชื่อ อีเมล และสถานะของแต่ละรายการ พร้อมบอกว่าการจองที่ยังไม่รับของจะถูกยกเลิกทันทีด้วยเหตุผล "เจ้าหน้าที่ยกเลิก" ของที่รับไปแล้วต้องรับคืนก่อนวันปิดไม่งั้นจะเกินกำหนดคืน และเจ้าหน้าที่ต้องแจ้งผู้ยืมเองเพราะระบบไม่ส่งอีเมล เมื่อยืนยันจึงเรียก POST closed-dates แล้วแสดง `affected` พร้อมสถานะล่าสุด และถ้าได้ 401 กลับไปที่ฟอร์มรหัสผ่าน (FR-030)
- [X] T069 [US4] เพิ่ม route ใน `server/src/routes/admin.js` ภายใต้ `requireAdmin` ตาม contracts/rest-api.md: GET /api/admin/closed-dates, POST /api/admin/closed-dates/preview (ตรวจ `date` ด้วย `validateClosedDate` ผิดตอบ 400 แล้วเรียก `sweep()` ก่อน `previewClosedDate`), POST /api/admin/closed-dates (ตรวจด้วย `validateClosedDate` แล้วเรียก `sweep()` ก่อน `addClosedDate` ตอบ 201 พร้อม `affected` ที่มีสถานะหลังเพิ่ม) และ DELETE /api/admin/closed-dates/:date (ตรวจด้วย `validateDateParam` ผิดรูปแบบตอบ 400) การเรียก `sweep()` ก่อน preview และก่อนเพิ่ม ทำให้การจองที่เลยวันรับไปแล้วถูกยกเลิกด้วยเหตุผล `no_show` ไม่ใช่ `staff` (FR-030, FR-036, หลักการ II)
- [X] T070 [US4] ผูก `#/admin/closed-dates` กับ `AdminClosedDatesPage` ใน `client/src/App.jsx`

**Checkpoint**: test ทั้งหมดผ่าน และทำ quickstart.md Q11 ได้

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: ด่านตรวจของ constitution และการตรวจตาม quickstart.md ก่อนปิดงาน

- [X] T071 [P] เพิ่ม globals ของ Node ให้ไฟล์ใน `client/tests/` ที่ `client/eslint.config.js` แล้วรัน `cd client && npm run lint` ให้ไม่มี error
- [X] T072 [P] รันคำสั่งค้นหาในหัวข้อ "ด่านตรวจตาม constitution ก่อนปิดงาน" ของ quickstart.md (สีตายตัวนอก `client/src/globals.css`, ค่าสำรองของค่าลับใน `server/src/` และ `import.meta.env` ใน `client/src/`) ให้ไม่มีผลลัพธ์ และตรวจว่า `.gitignore` กัน `server/.env.local` (หลักการ IV, VI)
- [X] T073 รัน test ใน `server/` (`npm test`) และใน `client/` (`npm test`) ให้ผ่านทั้งหมด (quickstart.md "ทดสอบอัตโนมัติ")
- [X] T074 เปิดทุกหน้าใน `client/src/pages/` ที่ความกว้าง 360px ทั้งโหมด light และ dark (DevTools → Rendering → `prefers-color-scheme`) แล้วตรวจว่าไม่มีแถบเลื่อนแนวนอน ปุ่มและช่องกรอกมีพื้นที่กดอย่างน้อย 44×44px ข้อความเป็นภาษาไทยทั้งหมด และอ่านได้ชัด (quickstart.md Q15–Q16, SC-007, SC-008)
- [ ] T075 ทำสถานการณ์ Q1–Q14 ใน `specs/001-lab-equipment-loans/quickstart.md` กับ CAMPP ทั้งแบบ dev และแบบใช้งานจริง (`cd client && npm run build` แล้ว `cd server && npm start` และเปิด http://localhost:3001) แล้วบันทึกผล โดย Q1 ต้องจองบนมือถือจนเห็นรหัสการยืมได้ภายใน 2 นาที (SC-001)
- [ ] T076 (ผู้ใช้ทำ) ก่อนเปิดใช้ เปลี่ยนรหัสครุภัณฑ์ตัวอย่าง (`DSLR-001` …) เป็นรหัสจริงด้วย UPDATE ในฐานข้อมูล และแก้ข้อมูลตั้งต้นใน `server/db/schema.sql` ให้ตรงกัน เพราะถ้าแก้แค่ไฟล์แล้วรันซ้ำ ระบบจะเพิ่มชิ้นใหม่แทนการเปลี่ยนรหัส (Assumptions, quickstart.md ขั้น 3)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: เริ่มได้ทันที แต่ T008 ต้องเสร็จก่อนรัน server หรือ test ที่ใช้ฐานข้อมูล
- **Foundational (Phase 2)**: ต้องเสร็จ Setup ก่อน และต้องเสร็จก่อนทุก user story ส่วน T010 ต้องเสร็จก่อนรัน server กับ CAMPP
- **US1 (Phase 3)**: เริ่มได้หลัง Foundational
- **US2 (Phase 4)**: หลัง US1 เพราะ test ใช้ POST /api/loans (`book()`) สร้างข้อมูล
- **US3 (Phase 5)**: หลัง US2 เพราะใช้ `cancelLoan` จาก T055
- **US4 (Phase 6)**: หลัง US2 เพราะใช้การเข้าสู่ระบบ, `requireAdmin` และ `toAdminLoan`
- **Polish (Phase 7)**: หลังทุก story ที่ต้องการส่งมอบ

### User Story Dependencies

```text
Setup → Foundational → US1 (MVP) → US2 ─┬─→ US3
                                        └─→ US4
```

### Within Each User Story

- เขียน test ก่อน และต้องเห็นว่า fail ก่อนเขียนโค้ด
- service ก่อน route และ route ก่อนหน้าเว็บ
- งานที่แก้ไฟล์เดียวกันต้องทำตามลำดับ ได้แก่ `server/src/services/loans.js`, `server/src/services/closedDates.js`, `server/src/routes/public.js`, `server/src/routes/admin.js`, `server/src/app.js`, `client/src/pages/BookingPage.jsx`, `client/src/pages/AdminDayPage.jsx` และ `client/src/App.jsx`
- จบแต่ละ story ที่ checkpoint ก่อนไป story ถัดไป

### Parallel Opportunities

- Setup: T003–T007
- Foundational: T011–T014, T016–T020 และ T027–T033
- US1: test T037–T039 แล้วต่อด้วย T040–T042
- US2: test T048–T050 แล้วต่อด้วย T051–T053
- US3: T061–T063
- US4: T066–T068
- หลัง US2 เสร็จ ทำ US3 กับ US4 พร้อมกันได้ โดยไฟล์ที่แก้ร่วมกันมีแค่ `client/src/App.jsx`
- Polish: T071–T072

---

## Parallel Example: User Story 1

```bash
# test ของ US1 พร้อมกัน
Task: "T037 server/test/availability.test.js"
Task: "T038 server/test/bookings.test.js"
Task: "T039 server/test/concurrency.test.js"

# service และ component ที่ไม่ขึ้นต่อกัน
Task: "T040 server/src/services/closedDates.js (listClosedDates)"
Task: "T041 server/src/services/availability.js"
Task: "T042 client/src/components/DayPicker.jsx"
```

## Parallel Example: User Story 2

```bash
Task: "T048 server/test/admin-auth.test.js"
Task: "T049 server/test/admin-day.test.js"
Task: "T050 server/test/admin-actions.test.js"

Task: "T051 server/src/sessions.js"
Task: "T052 server/src/middleware/adminAuth.js"
Task: "T053 client/src/pages/AdminLoginPage.jsx"
```

## Parallel Example: User Story 3 และ User Story 4

```bash
# US3
Task: "T061 server/test/check.test.js"
Task: "T062 server/src/services/loans.js (getPublicLoan)"
Task: "T063 client/src/pages/CheckPage.jsx"

# US4 (ทำพร้อม US3 ได้หลัง US2 เสร็จ)
Task: "T066 server/test/closed-dates.test.js"
Task: "T067 server/src/services/closedDates.js"
Task: "T068 client/src/pages/AdminClosedDatesPage.jsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. ทำ Phase 1 Setup (ผู้ใช้กรอกรหัสผ่านที่ T008)
2. ทำ Phase 2 Foundational (ผู้ใช้รัน schema ใน CAMPP ที่ T010)
3. ทำ Phase 3 US1
4. **หยุดตรวจ**: test ของ US1 ผ่าน และ quickstart.md Q1–Q7 ได้ผลตามที่คาด
5. demo การจองบนมือถือได้

### Incremental Delivery

1. Setup + Foundational → พื้นฐานพร้อม
2. US1 → ทดสอบ → demo (MVP)
3. US2 → ทดสอบ → demo หน้าเจ้าหน้าที่
4. US3 และ US4 (ทำพร้อมกันได้) → ทดสอบ → demo
5. Polish → ผ่านด่านตรวจของ constitution แล้วปิดงาน

---

## Notes

- [P] คืองานที่แก้คนละไฟล์และไม่รองานที่ยังไม่เสร็จ
- [Story] โยงงานกับ user story ใน spec.md
- งานที่มี "(ผู้ใช้ทำ)" ต้องให้ผู้ใช้ทำเอง เพราะต้องใช้รหัสผ่านหรือเข้า CAMPP
- ค่าลับอยู่ใน `server/.env.local` เท่านั้น ห้ามเขียนลงโค้ด test เอกสาร หรือ log
- test ใช้ schema `borrow_test` ใน `borrow_db` และ helper ตรวจชื่อ schema ทุกครั้งก่อนล้างข้อมูล
- path parameter ที่ผิดรูปแบบ (`:code`, `:date`) ตอบ 400 ทุก endpoint ตามหลักการ II แม้ตาราง Admin endpoints ใน contracts/rest-api.md จะระบุไว้แค่ 404
- route ที่อ่านหรือเขียนข้อมูลการยืมเรียก `sweep()` หลังตรวจข้อมูลผ่านแล้วเท่านั้น คำขอที่ได้ 400 จึงไม่เขียนฐานข้อมูลตามหลักการ II
- การจองต้องผ่าน `ConfirmDialog` ก่อนส่ง ตามหลักใน contracts/ui-routes.md ที่ให้ทุกการกระทำที่เปลี่ยนข้อมูลต้องยืนยันก่อน
- SC-010 (ทดลองกับนักศึกษา 5 คน) วัดหลังส่งมอบ จึงไม่มีงานในรายการนี้
- งานในไฟล์นี้ทำตามเอกสารออกแบบปัจจุบัน ส่วน `checklists/loan-integrity.md` ยังมีข้อที่ไม่ได้ติ๊ก ถ้าแก้ spec ตาม checklist ให้แก้ tasks.md ให้ตรงด้วย และ `/speckit-implement` จะหยุดถามก่อนเริ่มถ้ายังมีข้อที่ไม่ได้ติ๊ก
- ติ๊ก `[X]` เมื่องานเสร็จ และหยุดตรวจที่ checkpoint ของแต่ละ story

---

## Phase 8: Convergence

- [X] T077 CRITICAL: ใน `server/src/app.js` ให้คำขอที่ไม่ใช่ `/api` และไม่ตรงกับไฟล์ใน `client/dist` ได้ 404 เป็นหน้า HTML ภาษาไทย (`<html lang="th">`, meta viewport และ `color-scheme`, ไม่ใส่สีเอง) ที่มีลิงก์ไป `/#/`, `/#/check` และ `/#/admin` แทนหน้า "Cannot GET …" ภาษาอังกฤษของ Express ที่ผู้ใช้เห็นเมื่อพิมพ์ path ผิด เช่น `/admin` ตอนใช้งานจริง แล้วเพิ่ม test ใน `server/test/` ว่า `GET /admin` ได้หน้าไทยนี้ `GET /` ยังได้ `index.html` และ `/api` ที่ไม่มี route ยังได้ 404 JSON per Constitution V (contradicts)
- [X] T078 CRITICAL: สร้าง `client/src/components/DateSelect.jsx` ที่เลือกวัน เดือน (ชื่อเดือนไทย) และปี พ.ศ. ด้วย `<select>` แล้วให้ค่าเป็น `YYYY-MM-DD` มี label ข้อความผิดใต้ช่อง และ `aria-describedby` แบบเดียวกับ `Field` พื้นที่กดอย่างน้อย 44×44px และใช้สีจาก token จากนั้นใช้แทน `<input type="date">` ใน `client/src/pages/AdminDayPage.jsx` (ปี 2569 ถึงปีหน้า) และ `client/src/pages/AdminClosedDatesPage.jsx` (ปีนี้ถึงปีหน้า) เพราะช่องวันที่ของเบราว์เซอร์แสดง "mm/dd/yyyy" และปฏิทินภาษาอังกฤษตามภาษาของเครื่อง แล้วแก้ `contracts/ui-routes.md` ให้ตรง และเปิดสองหน้านี้ที่ 360px ทั้ง light และ dark อีกครั้ง per Constitution V (contradicts)
- [X] T079 CRITICAL: ใน `client/src/pages/AdminDayPage.jsx` เมื่อช่องวันที่ยังเลือกไม่ครบหรือเป็นวันที่ไม่มีจริง ให้แสดงข้อความผิดภาษาไทยใต้ช่องด้วย `validateDateParam` จาก `shared/validation.js` แทนการไม่แจ้งอะไรแล้วแสดงรายการของวันเดิมต่อ per Constitution II (partial)
- [X] T080 เพิ่มรหัสนักศึกษาใน `AffectedList` ของ `client/src/pages/AdminClosedDatesPage.jsx` ทั้งในกล่องยืนยันและการ์ดผลหลังเพิ่มวันปิด ให้รายการที่กระทบมีข้อมูลครบตาม FR-022 per FR-030 (partial)
- [X] T081 ให้ `closedDates` ของ GET /api/calendar ใน `server/src/routes/public.js` ครอบคลุมถึงวันคืนช้าสุดที่เลือกได้ (วันทำการที่ 5 นับจาก `maxPickupDate` โดยนับวันปิดด้วย) แทนการตัดที่ 31 วัน เพื่อให้ปุ่มวันคืนใน `client/src/pages/BookingPage.jsx` ปิดวันปิดและนับ 5 วันทำการถูกเมื่อมีวันปิดต่อกันนาน เช่น ช่วงปิดภาคเรียน แล้วแก้ test ใน `server/test/availability.test.js` และ `contracts/rest-api.md` ให้ตรง per FR-002 (partial)

---

## Phase 9: Convergence

- [X] T082 CRITICAL: ใน `client/src/pages/BookingPage.jsx` ให้ข้อความแจ้ง "วันรับ วันคืน และข้อมูลผู้ยืมถูกกรอกไว้จากการจองก่อนหน้า …" ที่ขึ้นหลังกด "จองประเภทอื่นช่วงเดียวกัน" (FR-038) มี contrast อย่างน้อย 4.5:1 ทั้งโหมด light และ dark เพราะตอนนี้ใช้ `text-primary` บน `bg-primary/10` ที่วางบนพื้น `background` ของหน้าโดยตรง (ไม่อยู่ใน card) จึงได้ 4.43:1 ในโหมด light เช่น ย้ายกล่องนี้ไปวางบนพื้น surface แล้วเพิ่มใน `client/tests/contrast.test.js` ให้ตรวจคู่ตัวอักษรบนพื้นโปร่ง 10% ที่วางบน `background` ซึ่งหน้าเว็บใช้จริง (`Alert` แบบ error ที่อยู่นอก card ใน `client/src/pages/BookingPage.jsx` และ `client/src/pages/CheckPage.jsx`) พร้อมบันทึกในไฟล์ test ว่า `text-primary` บน `bg-primary/10` ใช้ได้เฉพาะบนพื้น surface จากนั้นเปิด `#/` หลังกดปุ่มนี้ที่ 360px ทั้ง light และ dark อีกครั้ง per Constitution VI (contradicts)

---

## Phase 10: Convergence

- [X] T083 CRITICAL: ใน `client/src/components/Button.jsx` ให้ตัวอักษรของปุ่มแบบ `primary` ในสถานะ hover มี contrast อย่างน้อย 4.5:1 ทั้งโหมด light และ dark เพราะตอนนี้ `hover:opacity-90` ทำให้ `text-surface` บนพื้น primary ที่ทึบ 90% วางบน surface (ปุ่ม primary ทุกปุ่มอยู่ใน card หรือ dialog เช่น "จองอุปกรณ์" "รับแล้ว" และ "คืนแล้ว") ได้ 4.48:1 ในโหมด light เมื่อผสมสีด้วย `over()` ใน `client/tests/contrast.test.js` (ค่าที่ไม่ปัดได้ 4.5025:1) เช่น เปลี่ยนเป็น `hover:opacity-95` (light 4.96:1, dark 8.05:1) หรือ `hover:brightness-90` (light 5.16:1, dark 7.36:1) โดยไม่ใส่สีเอง แล้วเพิ่ม test ใน `client/tests/contrast.test.js` ที่ตรวจตัวอักษรของปุ่ม `primary` และ `danger` ในสถานะ hover บนพื้น surface ทั้งสองโหมด จากนั้นตรวจสีของปุ่มในสถานะ hover ในเบราว์เซอร์ทั้งโหมด light และ dark อีกครั้ง per Constitution VI (contradicts)
