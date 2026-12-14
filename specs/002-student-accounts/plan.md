# Implementation Plan: ระบบสมาชิกสำหรับนักศึกษา

**Branch**: `002-student-accounts` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-student-accounts/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

เพิ่มบัญชีนักศึกษาให้ระบบยืมอุปกรณ์ของ [001](../001-lab-equipment-loans/plan.md)
- **นักศึกษา:**
  - สมัครด้วยชื่อ รหัสนักศึกษา อีเมล และรหัสผ่าน แล้วเข้าสู่ระบบด้วยอีเมล
  - จองโดยระบบใช้ข้อมูลผู้ยืมจากบัญชี
  - ดูและยกเลิกการยืมของตัวเองในหน้า "การยืมของฉัน" และเปลี่ยนรหัสผ่านเองได้
- **เจ้าหน้าที่:** ค้นบัญชี ออกรหัสตั้งรหัสผ่านใหม่ให้นักศึกษาที่ลืมรหัสผ่าน และลบบัญชีที่ไม่ถูกต้อง
- **การยืมเก่า:** การยืมที่สร้างก่อนมีระบบสมาชิกยังดูและยกเลิกด้วยรหัสการยืมได้เหมือนเดิม

แนวทางเทคนิค (รายละเอียดใน [research.md](./research.md)):
- **รหัสผ่าน (R1, R5):**
  - เก็บด้วย `crypto.scrypt` ในตัว Node (N = 2^15, r = 8, p = 3) หลังแปลงด้วย NFKC
  - ตรวจกับรายการรหัสผ่านที่ใช้บ่อย 5,000 รายการซึ่งอยู่ใน `shared/` จึงตรวจได้ทั้งหน้าเว็บและ API
- **session (R2):**
  - token สุ่มอยู่ใน cookie `student_session` แบบ HttpOnly และ SameSite=Strict
  - ตาราง `student_sessions` เก็บเฉพาะ SHA-256 ของ token และ session อยู่ได้ 7 วัน
- **ชะลอการลองผิด (R3):** ใช้ `createThrottle` เดิมที่เพิ่มให้นับต่อ IP ต่ออีเมล หรือต่อบัญชีได้
- **การจอง (R6):** ใช้ขั้นตอนจองของ 001 ทั้งหมด ต่างแค่ข้อมูลผู้ยืมมาจากบัญชี และการยืมผูกกับบัญชีผ่าน `loans.account_id`
- **การลบบัญชี (R7):** ทำใน transaction เดียวที่ล็อกบัญชีและการยืมที่ยังไม่จบก่อน
- **หน้าเว็บ (R9):** hash router เดิมที่อ่าน query ได้ session context ของนักศึกษา และหน้าใหม่ 6 หน้า
- ไม่เพิ่ม dependency และไม่มีค่าลับใหม่

## Technical Context

**Language/Version**: เหมือน 001 คือ JavaScript (ES2023, ESM) บน Node.js 24 (ขั้นต่ำ 20.12) และ React 19 (JSX)

**Primary Dependencies**: ไม่เพิ่มและไม่ถอด
- client: React 19, Vite 8, Tailwind CSS 4 และ `@tailwindcss/vite`
- server: Express 5 และ `mysql2` 3 (ตอนวางแผน 002 เป็น `pg` 8 แล้วเปลี่ยนเมื่อ 2026-12-14 ตาม [research ของ 001](../001-lab-equipment-loans/research.md) ข้อ R15)
- ของในตัวที่ใช้เพิ่ม:
  - `node:crypto`: `scrypt`, `randomBytes`, `randomInt`, `createHash` และ `timingSafeEqual`
  - `String.prototype.normalize` และ `React.lazy`

**Storage**: MySQL 8.4 ของ CAMPP (`borrow_db`) ตั้งแต่ 2026-12-14 ตอนวางแผน 002 เป็น PostgreSQL ของ CAMPP (001 R15)
- เพิ่มตาราง `student_accounts`, `student_sessions`, `password_reset_codes` และคอลัมน์ `loans.account_id` ใน `server/db/schema.sql`
- ไฟล์ยังรันซ้ำได้โดยไม่ลบข้อมูล (ดู [data-model.md](./data-model.md))

**Testing**: `node:test` และ `fetch` เหมือน 001
- integration test ไฟล์ใหม่ 6 ไฟล์ รันกับฐานข้อมูล `borrow_test` (เดิมเป็น schema `borrow_test` ใน PostgreSQL)
- unit test ของ `shared/accountValidation.js` (ไฟล์ใหม่) และของตัวตรวจที่เพิ่มหรือแก้ใน `shared/validation.js` (`shared/test/validation.test.js`)
- test ของ 001 ยังรันได้ทั้งหมด (research R12)

**Target Platform**: เหมือน 001 คือเบราว์เซอร์มือถือตั้งแต่ 360px และเบราว์เซอร์เดสก์ท็อปของเจ้าหน้าที่
ส่วน server เป็น Node process เดียว

**Project Type**: web application (client + server + shared) ตามโครงของ 001

**Performance Goals**:
- สมัคร เข้าสู่ระบบ ตั้งรหัสผ่านใหม่ และเปลี่ยนรหัสผ่านตอบภายใน 1 วินาทีบนเครื่อง dev (scrypt ใช้ราว 160 ms ต่อครั้ง ตาม research R1)
- นักศึกษาใหม่จองสำเร็จภายใน 3 นาที (SC-001) และผู้ที่เข้าสู่ระบบอยู่จองสำเร็จภายใน 1 นาที (SC-002)
- หน้าจองไม่ต้องโหลดรายการรหัสผ่าน (22 KB เมื่อบีบอัด)

**Constraints**:
- รหัสผ่านไม่ออกจาก server ในรูปใดๆ และไม่ถูก log (FR-005)
- ไม่ส่งอีเมล ไม่เรียกบริการภายนอก และไม่มีค่าลับใหม่
- session ของนักศึกษาแยกจากของเจ้าหน้าที่ (FR-012)
- การกันยืมซ้อนยังเป็น UNIQUE ของ `loan_days` เดิม และ test 409 กับ concurrency ของ 001 ต้องยังผ่าน
- ตัวนับการลองผิดอยู่ในหน่วยความจำของ process เดียว และใช้ IP แทน "เครื่อง" (research R3)

**Scale/Scope**:
- บัญชีเพิ่มหลักร้อยต่อภาคเรียน และ session ไม่เกินหลักพันแถว
- endpoint ใหม่ 12 ตัว และเปลี่ยน 1 ตัว (POST /api/loans)
- หน้าใหม่ 6 หน้า และแถบบัญชี

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| หลักการ | วิธีที่แผนนี้ทำตาม | ผล |
|---|---|---|
| I. ความถูกต้องของการยืม | การจองผ่านบัญชีใช้ขั้นตอนจองของ 001 ทั้งหมด และ UNIQUE (equipment_id, loan_date) ของ `loan_days` ไม่เปลี่ยน การยกเลิกผ่านบัญชีและการยกเลิกตอนลบบัญชีลบแถวของ `loan_days` แบบเดียวกับ `cancelLoan` ของ 001 จึงไม่ได้ผ่อน constraint การลบบัญชีล็อกบัญชีและการยืมที่ยังไม่จบก่อน จึงไม่ชนกับการจองหรือการกด "รับแล้ว" ที่เกิดพร้อมกัน (R7) การจองซ้ำยังตอบ 409 และ test 409 กับ concurrency ของ 001 ยังรันได้ โดย `book()` เข้าสู่ระบบเอง และ test ที่เรียก POST /api/loans ตรงใน `bookings.test.js` กับ `concurrency.test.js` สร้างบัญชีก่อนแล้วส่ง cookie ของบัญชีนั้น | ผ่าน |
| II. ตรวจข้อมูลทุกช่อง | กฎของบัญชีอยู่ใน `shared/` และใช้ทั้งหน้าเว็บและ API กฎที่ใช้รายการรหัสผ่านที่ใช้บ่อย (สมัคร ตั้งรหัสผ่านใหม่ และเปลี่ยนรหัสผ่าน) อยู่ใน `shared/accountValidation.js` ส่วนกฎของการเข้าสู่ระบบ การค้นบัญชี และ `:id` อยู่ใน `shared/validation.js` รายการจึงไม่ติดไปใน bundle หลัก (R5) ข้อมูลผิดตอบ 400 พร้อมข้อความไทยรายช่องก่อนแตะฐานข้อมูล กติกาที่ต้องรู้ข้อมูลในฐานข้อมูล (ข้อมูลซ้ำ รหัสผ่านเดิม และรหัสผ่านใหม่ที่เหมือนรหัสนักศึกษาตอนตั้งรหัสผ่านใหม่) ตรวจที่ server โดยไม่เขียนอะไร API หยิบเฉพาะช่องที่รู้จัก และข้อมูลผู้ยืมที่แนบมากับการจองถูกละทิ้ง ฐานข้อมูลมี CHECK อีกชั้น | ผ่าน |
| III. JavaScript + dependency น้อยที่สุด | ไม่เพิ่ม dependency ใช้ `node:crypto` แทน bcrypt, argon2 และ express-session ใช้ hash router กับตัวนับเดิมแทน react-router และ express-rate-limit รายการรหัสผ่านเป็นไฟล์ข้อมูลใน `shared/` ไม่ใช่ package | ผ่าน |
| IV. ค่าลับอยู่ใน `.env.local` | ไม่มีค่าลับใหม่ ไม่ใช้ pepper หรือ signing key ค่าของ scrypt เป็นค่าคงที่ในโค้ดซึ่งไม่ใช่ค่าลับ token และรหัสตั้งรหัสผ่านใหม่เก็บเฉพาะ SHA-256 ไม่มีตัวแปร `VITE_` ใหม่ และไม่มีคำตอบใดส่ง hash กลับ | ผ่าน |
| V. มือถือ + ภาษาไทย | หน้าใหม่ 6 หน้าและแถบบัญชีออกแบบจากจอ 360px ปุ่มและช่องกรอกใช้ขนาดเดิมของ 001 รวมปุ่มแสดงรหัสผ่านขนาด 44×44px ข้อความใหม่ทั้งหมดอยู่ใน `shared/messages.js` เป็นภาษาไทย รวมถึงข้อผิดพลาดจาก API | ผ่าน |
| VI. Light/Dark ด้วย token | ใช้ component และ token เดิม ไม่เพิ่มสีใหม่ ไอคอนของปุ่มแสดงรหัสผ่านใช้ `currentColor` | ผ่าน |
| ข้อกำหนดเทคโนโลยีและความปลอดภัย | SQL ใช้ parameterized query ทั้งหมด สิทธิ์ของนักศึกษาและของเจ้าหน้าที่ตรวจที่ server ทุก request ด้วย cookie คนละตัว การกันไม่ให้เห็นการยืมของคนอื่นอยู่ใน `WHERE` ของ SQL (R8) รหัสผ่านไม่ถูกเก็บในเบราว์เซอร์ และ API ตอบ `Cache-Control: no-store` | ผ่าน |
| ด่านตรวจคุณภาพ | test 409 และ concurrency ของ 001 ยังรัน และเพิ่ม test สมัครพร้อมกัน ทุก endpoint ใหม่ที่รับข้อมูลมี test 400 ที่ `snapshot()` รวมตารางใหม่ด้วย ตรวจทุกหน้าที่แก้ที่ 360px ทั้งสองโหมด และค้นหาสีตายตัว ค่าลับ การใช้ที่เก็บของเบราว์เซอร์ และการ log รหัสผ่าน (ดู [quickstart.md](./quickstart.md)) | ผ่าน |

**ผลก่อน Phase 0**: ผ่านทุกข้อ ไม่มีข้อ "ต้อง" หรือ "ห้าม" ที่ต้องขอยกเว้น และ Technical Context ไม่มีข้อ NEEDS CLARIFICATION

**ผลหลัง Phase 1**: ตรวจซ้ำกับ [data-model.md](./data-model.md), [contracts/](./contracts/) และ [quickstart.md](./quickstart.md) แล้ว ยังผ่านทุกข้อ
- DDL ผ่านการตรวจ 21 ข้อบน PostgreSQL 18.4 รวมการลบบัญชีที่เกิดพร้อมการจองและการกด "รับแล้ว" (research R11)
  - หลังย้ายไป MySQL 8.4 ตรวจ constraint ซ้ำและ test ทั้งชุดผ่าน รวม test ของการลบบัญชีที่เกิดพร้อมกัน (001 R15)
- endpoint ใหม่ทุกตัวตรวจสิทธิ์ก่อนตรวจข้อมูล และคำขอที่ได้ 400 ไม่เขียนฐานข้อมูล (contracts/rest-api.md)

**หมายเหตุ:** หมวด "ข้อกำหนดด้านเทคโนโลยีและความปลอดภัย" ของ constitution พูดถึงเฉพาะรหัสผ่านเจ้าหน้าที่
แผนนี้ใช้กติกาเดียวกันกับรหัสผ่านนักศึกษา คือตรวจที่ server และไม่เก็บไว้ในเบราว์เซอร์ และเพิ่มการเก็บแบบ scrypt
ถ้าต้องการให้ฟีเจอร์ต่อไปยึดตาม ควรเพิ่มข้อกำหนดของรหัสผ่านผู้ใช้ใน constitution เป็นเวอร์ชัน 1.1.0 (MINOR)

## Project Structure

### Documentation (this feature)

```text
specs/002-student-accounts/
├── spec.md
├── plan.md              # ไฟล์นี้
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── rest-api.md      # Phase 1
│   └── ui-routes.md     # Phase 1
├── checklists/
│   └── requirements.md
└── tasks.md             # สร้างโดย /speckit-tasks
```

### Source Code (repository root)

แสดงเฉพาะไฟล์ที่เพิ่ม (ใหม่) หรือแก้ (แก้) ไฟล์อื่นเป็นไปตาม [plan ของ 001](../001-lab-equipment-loans/plan.md)

```text
server/
├── db/
│   └── schema.sql                 # แก้: เพิ่ม 3 ตารางและ loans.account_id ตาม data-model.md
├── src/
│   ├── app.js                     # แก้: Cache-Control no-store, ตัวนับใหม่ 5 ตัว, ค่า scrypt, mount /api/auth และ /api/me
│   ├── db.js                      # แก้: เพิ่ม isForeignKeyViolation คู่กับ isUniqueViolation
│   ├── errors.js                  # แก้: error ใหม่ของบัญชี (LOGIN_REQUIRED, INVALID_CREDENTIALS ฯลฯ)
│   ├── passwords.js               # ใหม่: hash และตรวจรหัสผ่านด้วย scrypt พร้อม hash หลอก (R1)
│   ├── studentSessions.js         # ใหม่: สร้าง หา และลบ session ในฐานข้อมูล (R2)
│   ├── middleware/
│   │   ├── throttle.js            # แก้: option keyOf (R3)
│   │   └── studentAuth.js         # ใหม่: requireStudent และ cookie student_session (R2)
│   ├── routes/
│   │   ├── auth.js                # ใหม่: /api/auth/* (สมัคร เข้าและออกจากระบบ session ตั้งรหัสผ่านใหม่)
│   │   ├── me.js                  # ใหม่: /api/me/* (การยืมของฉัน ยกเลิก เปลี่ยนรหัสผ่าน)
│   │   ├── public.js              # แก้: POST /api/loans ต้องเข้าสู่ระบบ (R6)
│   │   └── admin.js               # แก้: /api/admin/accounts* (ค้น ออกรหัส ลบ)
│   └── services/
│       ├── accounts.js            # ใหม่: สมัคร ค้น ออกและใช้รหัส เปลี่ยนรหัสผ่าน และลบบัญชี (R4, R7)
│       └── loans.js               # แก้: การจองรับบัญชี, cancelLoan รับบัญชี, รายการการยืมของบัญชี (R6, R8)
└── test/
    ├── helpers.js                 # แก้: registerStudent, loginStudent, book() เข้าสู่ระบบเอง, ล้างและ snapshot ตารางใหม่
    ├── auth-register.test.js      # ใหม่
    ├── auth-login.test.js         # ใหม่
    ├── auth-password.test.js      # ใหม่
    ├── me-loans.test.js           # ใหม่
    ├── account-bookings.test.js   # ใหม่
    ├── admin-accounts.test.js     # ใหม่
    ├── bookings.test.js           # แก้: ส่ง cookie ของบัญชี และ test ของชื่อ รหัสนักศึกษา และอีเมลย้ายไป auth-register
    └── concurrency.test.js        # แก้: สร้างบัญชีก่อนส่งคำขอพร้อมกัน แล้วส่ง cookie ของบัญชี

shared/
├── validation.js                  # แก้: export ตัวตรวจรายช่องเดิม เพิ่ม validateLogin, validateAccountQuery และ validateAccountId และ validateBooking ไม่ตรวจข้อมูลส่วนตัวแล้ว
├── accountValidation.js           # ใหม่: กฎที่ใช้รายการรหัสผ่าน คือ สมัคร ตั้งรหัสผ่านใหม่ และเปลี่ยนรหัสผ่าน (R5)
├── commonPasswords.js             # ใหม่: รายการรหัสผ่านที่ใช้บ่อย 5,000 รายการพร้อมที่มาและสัญญาอนุญาต (R5)
├── messages.js                    # แก้: ข้อความใหม่ตาม contracts/rest-api.md
└── test/
    ├── accountValidation.test.js  # ใหม่
    └── validation.test.js         # แก้: test ของ validateLogin, validateAccountQuery, validateAccountId และ validateBooking แบบใหม่

client/src/
├── App.jsx                        # แก้: route ใหม่, query, StudentSessionProvider, แถบบัญชี, React.lazy พร้อม error boundary
├── api.js                         # แก้: ประกาศ event student-login-required
├── session.jsx                    # ใหม่: StudentSessionProvider และ useStudentSession (R9)
├── components/
│   ├── AccountBar.jsx             # ใหม่: แถบบัญชี
│   ├── Field.jsx                  # แก้: prop trailing สำหรับปุ่มท้ายช่อง
│   ├── Icon.jsx                   # แก้: ไอคอน eye และ eye-off
│   └── PasswordField.jsx          # ใหม่: ช่องรหัสผ่านพร้อมปุ่มแสดงหรือซ่อน
└── pages/
    ├── BookingPage.jsx            # แก้: เก็บที่เลือกใน query, ขั้นยืนยันแบบบัญชี, หน้าจองสำเร็จ
    ├── LoginPage.jsx              # ใหม่
    ├── RegisterPage.jsx           # ใหม่ (lazy)
    ├── ResetPasswordPage.jsx      # ใหม่ (lazy)
    ├── ChangePasswordPage.jsx     # ใหม่ (lazy)
    ├── MyLoansPage.jsx            # ใหม่
    ├── AdminAccountsPage.jsx      # ใหม่
    ├── AdminDayPage.jsx           # แก้: ลิงก์ "บัญชีนักศึกษา"
    └── AdminClosedDatesPage.jsx   # แก้: ลิงก์ "บัญชีนักศึกษา"
```

**Structure Decision**: ใช้โครง `client/`, `server/` และ `shared/` ของ 001 ต่อ โดยไม่มีโฟลเดอร์ใหม่ ไฟล์ใหม่วางตามหน้าที่เดิม
ของเดิมที่ใช้ซ้ำแทนการเขียนใหม่:
- server: `readCookie`, `withTransaction`, `isUniqueViolation`, `createThrottle`, `LOAN_SELECT`, `cancelLoan`, `toAdminLoan` และ `sweep`
- shared: ตัวตรวจรายช่องใน `validation.js`, `normalizeLoanCode`, `charLength` และ `tooManyAttemptsMessage`
- client: `Field`, `ConfirmDialog`, `StatusBadge`, `Alert`, `Toast`, `Card`, `Button` และ `RequireAdmin`

## Requirement Coverage

| ข้อกำหนด | ออกแบบไว้ที่ |
|---|---|
| FR-001–FR-003 สมัคร ห้ามซ้ำ และบอกช่องที่ซ้ำ | data-model: `student_accounts` และ "สมัคร"; contracts: POST /api/auth/register และ 409 `ACCOUNT_EXISTS`; ui-routes: `#/register` |
| FR-004 กติการหัสผ่าน | research R1 (NFKC) และ R5; data-model: "กติกาที่ตรวจในแอป"; contracts: ข้อความรายช่อง |
| FR-005 เก็บรหัสผ่านแบบอ่านกลับไม่ได้ ไม่ log และไม่เก็บในเบราว์เซอร์ | research R1 และ R9; ui-routes: `PasswordField`; quickstart: Q14 และด่านตรวจ |
| FR-006 สมัครแล้วเข้าสู่ระบบทันที | contracts: register ตอบ 201 พร้อม `Set-Cookie`; research R2 |
| FR-007 ข้อความเดียวเมื่อเข้าสู่ระบบไม่ผ่าน | contracts: `INVALID_CREDENTIALS`; research R1 (hash หลอก) |
| FR-008 ชะลอการลองผิดต่อเครื่องและต่ออีเมล | research R3; contracts: ลำดับการทำงานของ register, login และ reset-password |
| FR-009 session 7 วัน และหมดอายุแล้วพากลับหน้าเดิม | research R2 และ R9; data-model: `student_sessions`; ui-routes: session และ `next` |
| FR-010 ออกจากระบบเฉพาะเครื่อง | contracts: POST /api/auth/logout และ `Cache-Control`; ui-routes: แถบบัญชี |
| FR-011 แถบบัญชีทุกหน้านักศึกษา | ui-routes: แถบบัญชี |
| FR-012 แยกสิทธิ์จากเจ้าหน้าที่ | research R2 (cookie คนละตัว); contracts: ข้อตกลงที่เพิ่ม; quickstart: Q15 |
| FR-013–FR-016 จองต้องเข้าสู่ระบบ ใช้ข้อมูลจากบัญชี และผูกบัญชี | research R6; data-model: `loans.account_id` และ "จองด้วยบัญชี"; contracts: POST /api/loans; ui-routes: `#/` |
| FR-017 กติกาต่อรหัสนักศึกษานับการยืมเก่า | research R6 และ R11; quickstart: Q4 |
| FR-018 หน้าจองสำเร็จและการจองประเภทอื่นต่อ | ui-routes: `#/` |
| FR-019–FR-020 การยืมของฉันและลำดับ | research R8; data-model: "การยืมของฉัน"; contracts: GET /api/me/loans; ui-routes: `#/my-loans` |
| FR-021–FR-022 ยกเลิกผ่านบัญชีและกันสิทธิ์ | research R8; data-model: "ยกเลิกผ่านบัญชี"; contracts: POST /api/me/loans/:code/cancel |
| FR-023 การยืมเก่าไม่ผูกบัญชี | data-model: `loans.account_id` ว่างได้; quickstart: ขั้น "เพิ่มตาราง" และ Q5 |
| FR-024 หน้าตรวจสอบด้วยรหัสการยืมไม่เปลี่ยน | contracts และ ui-routes: ส่วนของ 001 ที่ไม่เปลี่ยน; quickstart: Q8 |
| FR-025 ค้นบัญชี | data-model: "ค้นบัญชี"; contracts: GET /api/admin/accounts; ui-routes: `#/admin/accounts` |
| FR-026–FR-027 ออกและใช้รหัสตั้งรหัสผ่านใหม่ | research R4; data-model: `password_reset_codes`; contracts: reset-code และ reset-password; ui-routes: `#/reset-password` |
| FR-028–FR-029 ลบบัญชีและเก็บการยืมไว้ | research R7; data-model: "ลบบัญชี"; contracts: DELETE /api/admin/accounts/:id |
| FR-030 ภาษาไทย 360px และ light/dark | ui-routes: หลักที่เพิ่ม; quickstart: Q16 |
| FR-031 ข้อมูลผิดตอบ 400 รายช่อง | contracts: ข้อความรายช่องที่เพิ่ม; research R12 (test 400 กับ `snapshot()`) |
| FR-032 ข้อมูลบัญชีเห็นเฉพาะเจ้าของและเจ้าหน้าที่ | contracts: endpoint ของบัญชีต้องมี session และหน้าตรวจสอบยังปิดบังข้อมูล |
| FR-033 เปลี่ยนรหัสผ่าน | research R2 และ R3; contracts: POST /api/me/password; ui-routes: `#/password` |
| SC-001–SC-012 | quickstart: SC-001 Q1, SC-002 Q2, SC-003 Q3, SC-004 Q4, SC-005 Q5 และ Q7, SC-006 Q6, SC-007 Q8, SC-008 Q11, SC-009 Q16, SC-010 Q13, SC-011 Q17, SC-012 Q9 |

## Complexity Tracking

ไม่มีรายการ ไม่มีข้อใดใน Constitution Check ที่ต้องขอยกเว้น ไม่เพิ่ม dependency และไม่ละเว้นข้อ "ควร" ข้อใด
