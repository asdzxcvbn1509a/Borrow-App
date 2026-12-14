---
description: "รายการงานสำหรับ implement ระบบสมาชิกสำหรับนักศึกษา"
---

# Tasks: ระบบสมาชิกสำหรับนักศึกษา

**Input**: เอกสารออกแบบใน `/specs/002-student-accounts/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/rest-api.md, contracts/ui-routes.md, quickstart.md

**Tests**: มี test เพราะหมวด "ขั้นตอนการพัฒนาและด่านตรวจคุณภาพ" ใน constitution บังคับให้ทุก endpoint ที่รับข้อมูลมี test ข้อมูลผิด (400 และฐานข้อมูลไม่เปลี่ยน) และงานที่แตะการยืมต้องยังผ่าน test ยืมซ้ำ (409) กับ test ส่งพร้อมกัน ไฟล์ test ใหม่เป็นไปตาม research R12 และใช้ `node:test` กับ schema `borrow_test` เหมือน 001

**Organization**: จัดกลุ่มตาม user story เพื่อให้ทำและทดสอบทีละเรื่องได้

## Format: `[ID] [P?] [Story] Description`

- **[P]**: ทำพร้อมกันได้ เพราะแก้คนละไฟล์และไม่รองานที่ยังไม่เสร็จ
- **[Story]**: user story ที่งานนั้นเป็นของ (US1–US4)
- ทุกงานระบุ path ของไฟล์
- **(ผู้ใช้ทำ)**: งานที่ผู้ใช้ต้องทำเอง เพราะต้องเข้า CAMPP หรือใช้มือถือจริง

## Path Conventions

เป็น web application สามส่วนตาม plan.md เหมือน 001:

- `client/`: React + Vite (โค้ดใน `client/src/`, test ใน `client/tests/`)
- `server/`: Express (โค้ดใน `server/src/`, test ใน `server/test/`)
- `shared/`: กฎที่ใช้ร่วมกันทั้งสองฝั่ง (test ใน `shared/test/`)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: ยืนยันว่าระบบของ 001 ผ่าน test ก่อนเริ่ม และสร้างรายการรหัสผ่านที่ใช้บ่อย ฟีเจอร์นี้ไม่เพิ่ม dependency และไม่มีค่าลับใหม่

- [X] T001 รัน `cd server && npm test`, `cd client && npm test` และ `cd client && npm run lint` ให้ผ่านทั้งหมด (CAMPP ต้องเปิดอยู่) แล้วจดจำนวน test ที่ผ่านไว้เทียบเมื่อจบแต่ละ phase ถ้ามีข้อที่ไม่ผ่านอยู่ก่อน ให้หยุดแจ้งผู้ใช้ เพราะจะแยกไม่ออกว่าเกิดจากงานนี้หรือไม่ (`server/package.json`, `client/package.json`)
- [X] T002 [P] สร้าง `shared/commonPasswords.js` ตาม research R5: ดาวน์โหลด `https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/Common-Credentials/100k-most-used-passwords-NCSC.txt` ลงโฟลเดอร์ใหม่ที่ว่างนอกโปรเจกต์ และถือเป็นข้อมูลที่ไม่น่าเชื่อถือ แล้วกรองด้วยสคริปต์ Node ที่เก็บไว้คนละโฟลเดอร์ โดยส่ง path ของไฟล์เป็น argument (แยกบรรทัดด้วย `/\r?\n/` → `normalize('NFKC')` → `toLowerCase()` → เก็บที่ยาว 8–64 ตัวอักษรนับแบบ code point → ตัดตัวซ้ำโดยคงลำดับ → เก็บ 5,000 รายการแรก) จากนั้นเทียบผลกับตัวเลขใน R5 (ไฟล์มี 99,839 บรรทัด เหลือ 46,483 รายการที่ยาว 8–64 ตัวอักษร 5,000 รายการแรกมาจาก 12,694 บรรทัดแรก และมี `password` อันดับ 4, `12345678` อันดับ 6 และ `qwerty123` อันดับ 35) ถ้าไม่ตรงให้บันทึกตัวเลขจริงไว้ในหัวไฟล์และแจ้งผู้ใช้ หัวไฟล์ต้องระบุ URL ที่มา สัญญาอนุญาต MIT ของ SecLists วันที่ดึง และวิธีกรอง แล้ว `export const COMMON_PASSWORDS = Object.freeze([...])` โดยเขียนแต่ละรายการด้วย `JSON.stringify` เครื่องหมายคำพูดและ backslash ในรหัสผ่านจึงไม่ทำให้ไฟล์เสีย ไฟล์ที่ดาวน์โหลดและสคริปต์กรองไม่อยู่ในโปรเจกต์ (FR-004)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: ตารางใหม่ กฎของบัญชีที่ใช้ร่วมกัน แกนของ server (รหัสผ่าน session ตัวนับ) และแกนของหน้าเว็บ (session ของนักศึกษาและ router ที่อ่าน query) ที่ทุก user story ต้องใช้

**⚠️ CRITICAL**: ต้องเสร็จก่อนเริ่ม user story ใดๆ

### ฐานข้อมูล

- [X] T003 เพิ่ม DDL ทั้งก้อนจาก data-model.md หัวข้อ "DDL (เพิ่มใน `server/db/schema.sql`)" ลงใน `server/db/schema.sql` โดยไม่แก้ และวางต่อจากตาราง `closed_dates` ก่อนข้อมูลตั้งต้น DDL นี้กำหนดฟิลด์ตาม data-model.md ได้แก่ `student_accounts.id`, `student_accounts.full_name`, `student_accounts.student_id`, `student_accounts.email`, `student_accounts.password_hash`, `student_accounts.created_at`, `student_sessions.token_hash`, `student_sessions.account_id`, `student_sessions.created_at`, `student_sessions.expires_at`, `password_reset_codes.account_id`, `password_reset_codes.code_hash`, `password_reset_codes.created_at`, `password_reset_codes.expires_at`, `password_reset_codes.used_at` และ `loans.account_id` พร้อมชื่อ constraint ที่ห้ามเปลี่ยน คือ `student_accounts_student_id_key`, `student_accounts_email_key`, `loans_account_id_fkey` และ `password_reset_codes_account_id_fkey` จากนั้นรัน `cd server && npm test` ซึ่ง `setupDb()` รัน schema นี้กับ `borrow_test` ให้ test ของ 001 ยังผ่าน (FR-002, FR-016, FR-023, FR-029, research R11)
- [X] T004 (ผู้ใช้ทำ) รัน `server/db/schema.sql` ฉบับใหม่กับ `borrow_db` ใน CAMPP ตาม quickstart.md หัวข้อ "ปรับระบบเดิม" ขั้น 1 (Adminer หรือ psql) แล้วตรวจผลที่คาด: ไม่มี error ทั้งรอบแรกและเมื่อรันซ้ำ, `SELECT count(*) FROM student_accounts` ได้ 0 และ `SELECT count(*) FROM loans WHERE account_id IS NOT NULL` ได้ 0 ขั้นนี้ยืนยัน DDL กับ CAMPP ซึ่ง research R11 ยังไม่ได้ทำ ต้องเสร็จก่อนรัน server กับ `borrow_db` แต่ไม่จำเป็นต่อ `npm test` (ต้องเสร็จ T003 ก่อน) (FR-023)

### กฎที่ใช้ร่วมกัน (`shared/`)

- [X] T005 [P] เพิ่มข้อความใน `shared/messages.js` ตาม contracts/rest-api.md: ใน `FIELD_MESSAGES` เพิ่มกรณีของ `password` (คง `required` เดิมที่หน้าเข้าสู่ระบบเจ้าหน้าที่ใช้) และ `newPassword` ให้ครบ 5 กรณี (`required`, `length`, `sameAsStudentId`, `sameAsEmail`, `common`), `confirmPassword` (`required`, `mismatch`), `currentPassword` (`required`, `wrong`), `resetCode` (`required`, `format`), `q` (`required`, `format`) และ `id` (`invalid`) ตามตาราง "ข้อความรายช่องที่เพิ่ม" รวมถึง `studentId.exists` และ `email.exists` ตามตัวอย่าง 409 `ACCOUNT_EXISTS`; ใน `ERROR_MESSAGES` เพิ่ม `LOGIN_REQUIRED`, `INVALID_CREDENTIALS`, `INVALID_RESET_CODE`, `ACCOUNT_EXISTS` และ `ACCOUNT_HAS_PICKED_UP_LOAN` ตามตาราง "error code ที่เพิ่ม"; เพิ่ม `NOT_FOUND_MESSAGES.account` ("ไม่พบบัญชีนี้") และ `PASSWORD_RULES_HINT` คือคำอธิบายใต้ช่องรหัสผ่านใน contracts/ui-routes.md `#/register` ที่หน้าสมัคร ตั้งรหัสผ่านใหม่ และเปลี่ยนรหัสผ่านใช้ร่วมกัน (FR-003, FR-007, FR-027, FR-028, FR-031, หลักการ V)
- [X] T006 [P] เขียน unit test ใน `shared/test/accountValidation.test.js` (ต้อง fail ก่อน T009): `COMMON_PASSWORDS` มีอย่างน้อย 3,000 รายการ ทุกรายการยาว 8–64 ตัวอักษร เป็นตัวเล็ก ผ่าน NFKC แล้ว ไม่ซ้ำ และมี `12345678`, `password` และ `qwerty123` (research R5); `validateRegistration` ผ่านเมื่อข้อมูลครบ และ `value` มีเฉพาะ `fullName`, `studentId`, `email` (ตัดช่องว่างหัวท้าย) กับ `password` (แปลงด้วย NFKC และไม่ตัดช่องว่าง); กติกาของรหัสผ่านใหม่ทุกกรณีในตาราง "ข้อความรายช่องที่เพิ่ม" ได้แก่ ไม่กรอกหรือไม่ใช่ข้อความ, `1234567` และรหัสยาว 65 ตัวไม่ผ่าน แต่ยาว 8 และ 64 ตัวผ่าน (นับแบบ code point ทั้งภาษาไทยและอีโมจิ), เหมือนรหัสนักศึกษา, เหมือนอีเมลแม้ตัวพิมพ์ต่างกัน, `12345678` และ `Password` อยู่ในรายการ และเมื่อผิดหลายข้อแสดงเฉพาะข้อแรกตามลำดับในตาราง; `confirmPassword` ที่ไม่กรอกและไม่ตรงกัน รวมถึงรหัสที่ต่างกันแค่ช่องว่างท้าย; สระอำ (U+0E33) กับนิคหิต + สระอา (U+0E4D U+0E32) ถือเป็นรหัสเดียวกัน; กรณีชื่อ รหัสนักศึกษา และอีเมลที่ย้ายมาจากกรณีของ `validateBooking` ใน `shared/test/validation.test.js`; `validateResetPassword` รับ `k7qx-3mpa`, `K7QX 3MPA` และ `k7qx3mpa` เป็น `K7QX3MPA` ไม่รับรหัสที่มี 0, O, 1, I หรือ L หรือยาวไม่ครบ และตรวจรหัสผ่านใหม่กับอีเมลที่กรอกแต่ไม่ตรวจกับรหัสนักศึกษา; `validatePasswordChange(input, { studentId, email })` ตรวจรหัสผ่านใหม่กับรหัสนักศึกษาและอีเมลของบัญชี และไม่ใช้กติกา FR-004 กับ `currentPassword`; ทุกตัวตรวจ: ผิดหลายช่องได้ครบทุกช่องในครั้งเดียว ข้อความเป็นภาษาไทยจาก `shared/messages.js` ช่องที่ไม่รู้จักถูกละทิ้ง และ body ที่ไม่ใช่ object (เช่น `[]`) ถือเป็น object ว่างแบบเดียวกับ `validateBooking` (FR-001, FR-004, FR-031, SC-010, หลักการ II)
- [X] T007 [P] เพิ่ม unit test ใน `shared/test/validation.test.js` ของตัวตรวจที่ไม่ใช้รายการรหัสผ่าน (ต้อง fail ก่อน T008): `validateLogin` ต้องมีอีเมลที่ถูกรูปแบบและรหัสผ่านที่เป็นข้อความไม่ว่าง โดยไม่ใช้กติกา FR-004 (`1234567` ผ่าน) อีเมลใน `value` ตัดช่องว่างหัวท้าย และรหัสผ่านไม่ถูกตัด; `validateAccountQuery` ได้ `{ kind: 'studentId' }` เมื่อเป็นตัวเลข 8–13 หลัก ได้ `{ kind: 'email' }` เมื่อเป็นอีเมล (ตัดช่องว่างหัวท้าย) และได้ข้อความที่ช่อง `q` เมื่อไม่กรอก ส่งมาหลายค่า (array) หรือไม่ใช่ทั้งสองแบบ; `validateAccountId` รับ `'1'` และ `'2147483647'` แต่ไม่รับ `'0'`, `'2147483648'`, `'1.5'`, `'-1'`, `'1e3'` และ `'abc'` ตามตาราง "กติกาที่ตรวจในแอป" ของ data-model.md (FR-007, FR-025, FR-031)
- [X] T008 แก้ `shared/validation.js` (ใช้ T005): export ตัวตรวจรายช่องเดิม (`checkFullName`, `checkStudentId`, `checkEmail` และตัวช่วยที่ต้องใช้ร่วม เช่น `isMissing` และ `isPlainObject`) ให้ `shared/accountValidation.js` ใช้โดยไม่เขียนกฎซ้ำ แล้วเพิ่ม `validateLogin`, `validateAccountQuery` และ `validateAccountId` ซึ่งไม่ใช้รายการรหัสผ่าน หน้าเข้าสู่ระบบและหน้าบัญชีนักศึกษาที่ไม่ได้โหลดแบบ lazy จึงไม่ดึงรายการเข้า bundle หลัก (research R5) ส่วน `validateBooking` ยังตรวจชื่อ รหัสนักศึกษา และอีเมลเหมือนเดิมจนถึง T036 แล้วรัน `shared/test/validation.test.js` ให้ผ่าน (FR-007, FR-025, หลักการ II)
- [X] T009 เขียน `shared/accountValidation.js` (ใช้ T002, T005 และ T008): `validateRegistration(input)`, `validateResetPassword(input)` และ `validatePasswordChange(input, { studentId, email })` ตามตาราง "กติกาที่ตรวจในแอป" ของ data-model.md สำหรับ data-model.md `student_accounts.full_name`, `student_accounts.student_id` และ `student_accounts.email` (ใช้ตัวตรวจรายช่องจาก T008) และกติกาของรหัสผ่านใหม่ตาม FR-004 ซึ่งแปลงด้วย `normalize('NFKC')` นับความยาวด้วย `charLength` แล้วเทียบกับรหัสนักศึกษา อีเมล และ `new Set(COMMON_PASSWORDS)` หลังเป็นตัวเล็ก ส่วน `resetCode` ใช้ `normalizeLoanCode` กับ `isValidLoanCode` เดิม ทุกฟังก์ชันคืน `{ ok, value, fields }` แบบเดียวกับ 001 แล้วรัน T006 ให้ผ่าน (FR-001, FR-004, FR-027, FR-033, หลักการ II)

### แกนของ server

- [X] T010 [P] เพิ่ม option `keyOf(req)` ให้ `createThrottle` ใน `server/src/middleware/throttle.js` ตาม research R3 โดยค่าเริ่มต้นยังเป็น `req.ip ?? 'unknown'` และ `check`, `fail` กับ `reset` ใช้ key เดียวกัน ตัวนับ `loginThrottle` และ `codeThrottle` ของ 001 จึงทำงานเหมือนเดิม (FR-008)
- [X] T011 [P] เพิ่ม `isForeignKeyViolation(err, constraintName)` ใน `server/src/db.js` (ดู code `23503` กับ `err.constraint` คู่กับ `isUniqueViolation`) และตัวช่วยใน `server/src/errors.js` ที่ใช้ข้อความจาก `shared/messages.js` ได้แก่ `loginRequired()` (401 `LOGIN_REQUIRED`), `invalidCredentials()` (401 `INVALID_CREDENTIALS`), `invalidResetCode()` (401 `INVALID_RESET_CODE`), `accountExists(fields)` (409 `ACCOUNT_EXISTS` พร้อม `fields`) และ `accountHasPickedUpLoan()` (409) ตามตาราง "error code ที่เพิ่ม" ใน contracts/rest-api.md (FR-003, FR-007, FR-027, FR-028)
- [X] T012 [P] เขียน `server/src/passwords.js` ตาม research R1: `createPasswordHasher({ N = 32768, r = 8, p = 3 } = {})` คืน `hash(password)`, `verify(password, stored)` และ `verifyDummy(password)` โดยแปลงรหัสผ่านด้วย NFKC ทุกครั้ง ใช้ `crypto.scrypt` แบบ async ที่ได้ผล 32 ไบต์ salt 16 ไบต์จาก `randomBytes` และ `maxmem` 64 MiB แล้วเก็บเป็น `scrypt$N$r$p$<salt>$<hash>` แบบ base64url ตามกติกาของ data-model.md `student_accounts.password_hash`; `verify` อ่าน N, r และ p จากข้อความที่เก็บ เทียบด้วย `timingSafeEqual` และคืน `false` เมื่อข้อความผิดรูป; `verifyDummy` ตรวจกับ hash หลอกที่สร้างครั้งเดียวต่อ hasher แล้วคืน `false` เสมอ ห้าม log รหัสผ่าน (FR-005, FR-007)
- [X] T013 [P] เขียน `server/src/studentSessions.js` ตาม research R2 และ SQL หัวข้อ "session" ใน data-model.md โดยทุกฟังก์ชันรับ pool หรือ client ของ transaction: `createStudentSession(db, accountId)` ลบ session ที่หมดอายุทิ้งก่อน แล้วสุ่ม token 32 ไบต์ (ค่าใน cookie เป็น base64url) และเพิ่มแถวที่เก็บ SHA-256 ของค่า token ใน data-model.md `student_sessions.token_hash` กับ `student_sessions.account_id` โดย `student_sessions.created_at` ใช้ค่าเริ่มต้น และ `student_sessions.expires_at` เป็นเวลานั้นบวก 7 วัน แล้วคืน `{ token, expiresAt }`; `findStudentSession(db, token)` คืนข้อมูลบัญชีกับ `expiresAt` เฉพาะ session ที่ยังไม่หมดอายุ และคืน `null` เมื่อ token ว่างหรือไม่ใช่ข้อความ; `deleteStudentSession(db, token)` และ `deleteAccountSessions(db, accountId)` (FR-006, FR-009, FR-010)
- [X] T014 เขียน `server/src/middleware/studentAuth.js` (ใช้ T011 และ T013): `STUDENT_COOKIE = 'student_session'`; `setStudentCookie(res, req, token)` ตั้งค่าตาม contracts/rest-api.md "ข้อตกลงที่เพิ่ม" (`httpOnly`, `sameSite: 'strict'`, `path: '/api'`, `maxAge` 7 วัน และ `secure: req.secure`); `clearStudentCookie(res, req)`; `readStudentSession(pool, req)` อ่าน cookie ด้วย `readCookie` จาก `server/src/middleware/adminAuth.js` แล้วคืน session หรือ `null`; `requireStudent(pool)` ใส่ `req.student` (`id`, `fullName`, `studentId`, `email`, `expiresAt`) หรือ throw `loginRequired()`; และ `toSessionResponse(session)` คืนรูป "ข้อมูล session" ของ contracts/rest-api.md โดยไม่มี id หรือ hash ใดๆ ส่วน route ของเจ้าหน้าที่ไม่อ่าน cookie นี้เลย (FR-009, FR-012, FR-032)
- [X] T015 แก้ `server/src/app.js` (ใช้ T010–T014): ให้ทุกคำตอบใต้ `/api` มี `Cache-Control: no-store` รวม endpoint ของ 001 คำตอบ error และ 404 (วาง middleware ก่อน router); รับ option `scrypt` ใน `createApp` แล้วสร้าง `passwords = createPasswordHasher(scrypt)` ครั้งเดียวต่อ app; สร้างตัวนับใหม่ 5 ตัวตาม research R3 แบบ `{ maxFailures: 10, windowMs: 15 นาที, lockMs: 15 นาที }` ได้แก่ `loginIpThrottle`, `loginEmailThrottle` (`keyOf` คืนอีเมลใน body ที่ตัดช่องว่างหัวท้ายและเป็นตัวเล็ก ใช้หลังตรวจข้อมูลผ่านแล้ว), `registerThrottle`, `resetThrottle` และ `passwordChangeThrottle` (`keyOf` คืน `req.student.id`); เพิ่ม `passwords` และตัวนับลงใน `deps`; แล้ว mount router ใหม่ที่ยังว่าง `server/src/routes/auth.js` ที่ `/api/auth` และ `server/src/routes/me.js` ที่ `/api/me` ก่อน router `/api` ของ 001 ส่วน `server/src/index.js` ไม่ต้องแก้ เพราะค่าเริ่มต้นของ scrypt คือค่าที่ใช้งานจริง (FR-008, FR-010, research R1)
- [X] T016 แก้ `server/test/helpers.js` (ใช้ T003 และ T015): เพิ่ม `student_accounts`, `student_sessions` และ `password_reset_codes` ใน `SNAPSHOT_TABLES` และใน `TRUNCATE` ของ `resetDb()`; export `TEST_SCRYPT = { N: 1024, r: 8, p: 1 }` ที่ `startApp()` ส่งเข้า `createApp` เป็นค่าเริ่มต้น และ `TEST_PASSWORD` ที่ผ่านกติกา FR-004 (เช่น `'ทะเลสีครามยามเช้า'`); เพิ่ม `studentCookie(res)` ที่ดึง `student_session=…` จาก `res.headers.getSetCookie()`, `registerStudent(overrides, options)` ที่ส่ง POST /api/auth/register ด้วยรหัสนักศึกษาใหม่จาก `nextStudentId()` อีเมล `s<รหัส>@example.com` และ `TEST_PASSWORD` แล้วคืน `{ cookie, account, email, password, studentId }` (ถ้าไม่ได้ 201 ให้ throw error ที่บอก HTTP status), `loginStudent(email, password, options)` ที่คืนคำตอบพร้อม `cookie`, `restartApp(options)` ที่ปิดแล้วเปิด app ใหม่เพื่อล้างตัวนับในหน่วยความจำ และ option `accountId` ของ `insertLoan` ที่เขียน data-model.md `loans.account_id` (ค่าเริ่มต้น NULL แบบการยืมเก่า) แล้วรัน `cd server && npm test` ให้ test ของ 001 ยังผ่านทั้งหมด (research R12)

### แกนของหน้าเว็บ

- [X] T017 [P] แก้ `client/src/api.js`: เมื่อได้ 401 ที่ `code` เป็น `LOGIN_REQUIRED` ให้เรียก `window.dispatchEvent(new CustomEvent('student-login-required'))` ก่อน throw `ApiError` และ export ชื่อ event เป็นค่าคงที่ (FR-009, research R9)
- [X] T018 [P] สร้าง `client/src/components/PasswordField.jsx` ตาม contracts/ui-routes.md `PasswordField`: ใช้ `client/src/components/Field.jsx` สำหรับป้าย คำอธิบาย ข้อความผิด และ `aria-describedby` โดยเพิ่ม prop `trailing` ให้ `Field` วางปุ่มไว้ท้ายช่องได้ (หน้าเดิมที่ใช้ `Field` ไม่เปลี่ยน); ปุ่มขนาด 44×44px (`min-h-11 min-w-11`) สลับ `type` ระหว่าง `password` กับ `text` มี `aria-label` เป็น "แสดงรหัสผ่าน" หรือ "ซ่อนรหัสผ่าน" และ `aria-pressed` และใช้ไอคอน `eye` กับ `eye-off` ที่เพิ่มใน `client/src/components/Icon.jsx` ด้วย `currentColor`; รับ `autoComplete` จากผู้เรียก ไม่ตัดช่องว่าง ไม่กันการวาง และไม่ปิดตัวจัดการรหัสผ่าน (FR-005, หลักการ V–VI)
- [X] T019 เขียน `client/src/session.jsx` (ใช้ T017) ตาม contracts/ui-routes.md "session ของนักศึกษา": `StudentSessionProvider` เรียก GET /api/auth/session ครั้งเดียวตอนเปิดเว็บ และเก็บสถานะ `loading`, `anonymous`, `authenticated` หรือ `error` (เรียก session ไม่สำเร็จ เช่น เครือข่ายล้มหรือ server ตอบ 500) พร้อมข้อมูลบัญชีใน memory เท่านั้น; `useStudentSession()` คืนสถานะ, `refresh()` ที่กลับเป็น `loading` แล้วเรียก session ใหม่, `setSession(sessionResponse)` สำหรับคำตอบของการสมัคร เข้าสู่ระบบ ตั้งรหัสผ่านใหม่ และเปลี่ยนรหัสผ่าน, `clearSession()` และ `notify(text)` กับ `notice` สำหรับ Toast ที่ต้องแสดงหลังเปลี่ยนหน้า; เมื่อได้ event `student-login-required` ให้ล้างข้อมูลบัญชีแล้วไป `#/login?next=<หน้าเดิม>&reason=expired`; `safeNext(value)` คืนค่าเมื่อขึ้นต้นด้วย `/` และ path ไม่ใช่ `/login`, `/register` หรือ `/reset-password` ไม่งั้นคืน `/`; และ `RequireStudent` แสดงสถานะกำลังโหลดระหว่าง `loading` พาไป `#/login?next=<หน้านี้>` โดยไม่แสดงข้อมูลใดเมื่อ `anonymous` แสดง children เมื่อ `authenticated` และเมื่อ `error` แสดง `Alert` "ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ" พร้อมปุ่ม "ลองใหม่" ที่เรียก `refresh()` โดยไม่พาไปหน้าเข้าสู่ระบบ ห้ามใช้ `localStorage` หรือ `sessionStorage` (FR-009, FR-010, FR-014)
- [X] T020 แก้ `client/src/App.jsx` (ใช้ T019): `readHash()` แยกส่วนหลัง `?` ออกก่อนแล้ว decode เฉพาะ path ส่วน query อ่านด้วย `URLSearchParams`; จับคู่ route ด้วย path เท่านั้นและส่ง `query` ให้หน้าเพิ่มจาก `params`; ครอบทั้งแอปด้วย `StudentSessionProvider` และแสดง `notice` ด้วย `Toast` เดิม โดยเมนูหลัก 3 รายการของ 001 ไม่เปลี่ยน (contracts/ui-routes.md "router", research R9)

**Checkpoint**: `cd server && npm test`, `cd client && npm test` และ `cd client && npm run lint` ผ่าน หน้าเว็บทุกหน้าทำงานเหมือน 001 (การจองยังไม่ต้องเข้าสู่ระบบ) และคำตอบของ GET /api/equipment-types มี `Cache-Control: no-store`

---

## Phase 3: User Story 1 - นักศึกษาสมัครสมาชิก เข้าสู่ระบบ และออกจากระบบ (Priority: P1) 🎯 MVP

**Goal**: นักศึกษาสมัครแล้วเข้าสู่ระบบทันที เข้าสู่ระบบด้วยอีเมลที่ไม่สนตัวพิมพ์ เปลี่ยนรหัสผ่านเอง และออกจากระบบเฉพาะเครื่องนั้นได้ ระบบไม่มีบัญชีซ้ำแม้สมัครพร้อมกัน และชะลอการลองผิดต่อ IP ต่ออีเมล และต่อบัญชี

**Independent Test**: สมัคร สมัครซ้ำ เข้าสู่ระบบด้วยรหัสผ่านที่ถูกและผิด เปลี่ยนรหัสผ่าน แล้วออกจากระบบ จากนั้นตรวจว่าไม่มีบัญชีซ้ำและข้อความทุกกรณีตรงตามที่กำหนด (quickstart.md Q3, Q9, Q10, Q13–Q15)

### Tests for User Story 1 ⚠️

> เขียน test ก่อน และต้องเห็นว่า fail ก่อนเริ่ม implementation

- [X] T021 [P] [US1] เขียน test ใน `server/test/auth-register.test.js`: POST /api/auth/register สำเร็จได้ 201 พร้อม `Set-Cookie` ของ `student_session` ที่มี `HttpOnly`, `SameSite=Strict`, `Path=/api` และ `Max-Age=604800` (ไม่มี `Secure` เมื่อเรียกทาง http) และ body ในรูป "ข้อมูล session" ของ contracts/rest-api.md ที่ชื่อกับรหัสนักศึกษาถูกตัดช่องว่าง อีเมลเก็บตามที่พิมพ์หลังตัดช่องว่างหัวท้าย และ `expiresAt` ห่างจากตอนนี้ 7 วัน แล้ว GET /api/auth/session ด้วย cookie นั้นได้ `authenticated: true` (US1 ข้อ 1, FR-006); แถวในฐานข้อมูลมี `password_hash` ที่ขึ้นต้นด้วย `scrypt$1024$8$1$` และไม่มีรหัสผ่านอยู่ในแถวหรือในคำตอบใดเลย (FR-005); รหัสนักศึกษาซ้ำกับอีเมลอื่นได้ 409 `ACCOUNT_EXISTS` ที่ `fields.studentId` เท่านั้น (US1 ข้อ 2), `Somchai@Example.com` เมื่อมี `somchai@example.com` แล้วได้ 409 ที่ `fields.email` (US1 ข้อ 3), ซ้ำทั้งสองช่องได้ทั้งสองช่อง และคำตอบไม่มีชื่อหรืออีเมลของบัญชีที่มีอยู่ (FR-003); ส่ง 10 คำขอพร้อมกันด้วยรหัสนักศึกษาเดียวกัน (อีเมลต่างกัน) และอีกชุดด้วยอีเมลเดียวกันที่ตัวพิมพ์ต่างกัน แต่ละชุดได้ 201 หนึ่งรายการและ 409 เก้ารายการโดยไม่มี 500 และ SQL ตรวจรหัสนักศึกษาซ้ำกับ `lower(email)` ซ้ำใน quickstart.md Q3 ไม่มีแถว (SC-003, FR-002); 409 ครบ 10 ครั้งจาก IP เดียวทำให้ครั้งที่ 11 ได้ 429 `TOO_MANY_ATTEMPTS` พร้อม `Retry-After` แม้ข้อมูลไม่ซ้ำ ส่วน 400 ไม่ถูกนับ (FR-008); ข้อมูลผิดทุกกรณีของ T006 (รวม `1234567`, `12345678`, `Password`, รหัสผ่านที่เหมือนรหัสนักศึกษา และรหัสผ่านสองช่องไม่ตรงกัน) กรณีชื่อ รหัสนักศึกษา และอีเมลที่ย้ายมาจาก `server/test/bookings.test.js` JSON เสีย และ body ที่ไม่ใช่ object ได้ 400 `VALIDATION_ERROR` พร้อมข้อความไทยที่ช่องที่ผิด และ `snapshot()` ไม่เปลี่ยน; ช่องที่ไม่รู้จัก เช่น `passwordHash` และ `id` ถูกละทิ้ง (FR-031, SC-010, หลักการ II)
- [X] T022 [P] [US1] เขียน test ใน `server/test/auth-login.test.js`: POST /api/auth/login ด้วยอีเมลที่ตัวพิมพ์ต่างกันและมีช่องว่างหัวท้ายได้ 200 พร้อม cookie และข้อมูล session (US1 ข้อ 5, FR-007); รหัสผ่านผิดและอีเมลที่ไม่มีบัญชีได้ 401 `INVALID_CREDENTIALS` ที่ body เหมือนกันทุกตัวอักษร (US1 ข้อ 6); การเข้าสู่ระบบไม่ใช้กติกา FR-004 แต่อีเมลผิดรูปแบบหรือไม่ส่งรหัสผ่านได้ 400 ที่ไม่ถูกนับ และ `snapshot()` ไม่เปลี่ยน; ผิด 10 ครั้งจาก IP เดียว (คนละอีเมล) แล้วครั้งที่ 11 ได้ 429 แม้รหัสผ่านถูก (US1 ข้อ 7) และผิด 10 ครั้งด้วยอีเมลเดียวจาก 10 IP แล้วครั้งต่อไปจาก IP ใหม่ได้ 429 ทั้งอีเมลที่มีและไม่มีบัญชีด้วยคำตอบเดียวกัน (US1 ข้อ 8, SC-012); อีเมลเดียวกันที่ตัวพิมพ์ต่างกันหรือมีช่องว่างหัวท้าย (เช่น `Somchai@Example.com` และ `SOMCHAI@example.com` ที่มีเว้นวรรคหน้าและหลัง) นับรวมในตัวนับต่ออีเมลตัวเดียวกัน (Edge Cases); เข้าสู่ระบบสำเร็จไม่ล้างตัวนับ (research R3); เครื่องที่เข้าสู่ระบบอยู่ก่อนยังได้ `authenticated: true` จาก GET /api/auth/session ระหว่างที่อีเมลนั้นต้องรอ (FR-008); GET /api/auth/session ที่ไม่มี cookie ได้ 200 `{ "authenticated": false }`, session ที่หมดอายุ (เลื่อน `created_at` และ `expires_at` ไปในอดีตพร้อมกันตาม "ข้อควรรู้" ใน data-model.md) ได้ `authenticated: false` และ POST /api/me/password ได้ 401 `LOGIN_REQUIRED` และการเรียก session ไม่ต่ออายุ `expires_at` (FR-009); การสร้าง session ลบแถวที่หมดอายุทิ้ง; POST /api/auth/logout ได้ 204 ล้าง cookie และลบเฉพาะ session ของเครื่องนั้น อีกเครื่องยังเข้าสู่ระบบอยู่ และเรียกโดยไม่มี cookie ก็ได้ 204 (US1 ข้อ 9, FR-010); cookie นักศึกษาเรียก GET /api/admin/session และ GET /api/admin/day ได้ 401 `UNAUTHENTICATED` ส่วน cookie เจ้าหน้าที่เรียก GET /api/auth/session ได้ `authenticated: false` (US1 ข้อ 10, FR-012); คำตอบใต้ `/api` ทั้ง endpoint ของ 001 คำตอบ error และ 404 มี `Cache-Control: no-store`; บัญชีที่ hash ด้วยค่า N อื่น (สร้างด้วย `createPasswordHasher({ N: 2048, r: 8, p: 1 })` แล้วเขียนลงตารางตรง) ยังเข้าสู่ระบบได้ (research R1); test ที่ทำให้ต้องรอใช้อีเมลที่ไม่ซ้ำ หรือเรียก `restartApp()` เพื่อไม่ให้ตัวนับค้างข้าม test
- [X] T023 [P] [US1] เขียน test ส่วนเปลี่ยนรหัสผ่านใน `server/test/auth-password.test.js`: POST /api/me/password ที่ไม่มี cookie ได้ 401 `LOGIN_REQUIRED` ก่อนตรวจข้อมูล แม้ body ผิด; เปลี่ยนสำเร็จได้ 200 พร้อม cookie ใหม่ที่ token ไม่ซ้ำของเดิมและข้อมูล session แล้ว cookie เดิมของเครื่องนี้และของเครื่องอื่นได้ `authenticated: false` ส่วน cookie ใหม่ยังใช้ได้ บัญชีเหลือ session 1 แถว รหัสผ่านเดิมเข้าสู่ระบบไม่ได้ และรหัสผ่านใหม่เข้าได้ (US1 ข้อ 11, FR-033); รหัสผ่านเดิมผิดได้ 400 ที่ `currentPassword` ("รหัสผ่านเดิมไม่ถูกต้อง") โดย hash และ session ไม่เปลี่ยน และผิด 10 ครั้งแล้วครั้งที่ 11 ได้ 429 แม้รหัสผ่านเดิมถูก โดยบัญชีอื่นไม่ติด และการเข้าสู่ระบบของบัญชีนี้ไม่ติด (US1 ข้อ 12, research R3); รหัสผ่านใหม่ที่ผิดกติกา FR-004 เมื่อเทียบกับรหัสนักศึกษาและอีเมลของบัญชี ช่องที่ไม่กรอก และสองช่องไม่ตรงกัน ได้ 400 ที่ไม่ถูกนับ และ `snapshot()` ไม่เปลี่ยน (SC-010); cookie ของบัญชีที่ถูกลบตรงในฐานข้อมูลได้ 401 `LOGIN_REQUIRED`

### Implementation for User Story 1

- [X] T024 [US1] เขียน `server/src/services/accounts.js` ส่วนของนักศึกษา (ใช้ T012–T013) ตาม SQL ใน data-model.md: `registerAccount(pool, input, { passwords })` ตามหัวข้อ "สมัคร" ตรวจข้อมูลซ้ำก่อน hash แล้ว throw `accountExists(fields)` พร้อมข้อความของทุกช่องที่ซ้ำ จากนั้น hash แล้วเพิ่มแถวที่เขียน data-model.md `student_accounts.full_name`, `student_accounts.student_id`, `student_accounts.email` และ `student_accounts.password_hash` พร้อมสร้าง session ใน transaction เดียว และแปลง 23505 ของ `student_accounts_student_id_key` กับ `student_accounts_email_key` เป็น 409 ที่ช่องนั้น; `authenticate(pool, { email, password }, { passwords })` ตามหัวข้อ "เข้าสู่ระบบ" หาด้วย `lower(email)` และเรียก `verifyDummy` เมื่อไม่พบบัญชี แล้วคืนบัญชีหรือ `null`; `startSession(pool, accountId)` แปลง 23503 (บัญชีถูกลบระหว่างนั้น) เป็น `invalidCredentials()`; `changePassword(pool, accountId, { currentPassword, newPassword }, { passwords })` ตามหัวข้อ "เปลี่ยนรหัสผ่าน" คืน `{ wrongCurrentPassword: true }` เมื่อรหัสผ่านเดิมไม่ถูก ไม่งั้นเปลี่ยน hash (ไม่โดนแถวให้ throw `loginRequired()`) ลบทุก session ของบัญชี และสร้าง session ใหม่ใน transaction เดียว; ไม่มีฟังก์ชันใดคืน `password_hash` (FR-001–FR-003, FR-005–FR-007, FR-033)
- [X] T025 [US1] เขียน `server/src/routes/auth.js` (ใช้ T014 และ T024) ตามลำดับการทำงานใน contracts/rest-api.md: POST /register `validateRegistration` (400 ไม่นับ) → `registerThrottle.check` → `registerAccount` (409 ให้ `registerThrottle.fail` ก่อน throw ต่อ) → ตั้ง cookie แล้วตอบ 201 ด้วย `toSessionResponse`; POST /login `validateLogin` → `loginIpThrottle.check` และ `loginEmailThrottle.check` → `authenticate` ถ้าไม่ผ่านให้ `fail` ทั้งสองตัวแล้วตอบ 401 `INVALID_CREDENTIALS` → สร้าง session ตั้ง cookie แล้วตอบ 200 โดยไม่ `reset` ตัวนับ; POST /logout ลบ session ของ cookie ถ้ามี ล้าง cookie แล้วตอบ 204 เสมอ; GET /session ตอบ 200 `{ "authenticated": false }` หรือข้อมูล session โดยไม่ต่ออายุ; ทุก route ใช้เฉพาะ `value` จากตัวตรวจ และไม่ log body (FR-006–FR-010, FR-032)
- [X] T026 [US1] เขียน `server/src/routes/me.js` (ใช้ T014 และ T024): `router.use(requireStudent(pool))` ก่อนทุก route แล้วเพิ่ม POST /password ตาม contracts/rest-api.md: `validatePasswordChange(req.body, { studentId: req.student.studentId, email: req.student.email })` (400 ไม่นับ) → `passwordChangeThrottle.check(req)` → `changePassword` ถ้ารหัสผ่านเดิมไม่ถูกให้ `fail(req)` แล้วตอบ 400 ที่ช่อง `currentPassword` ด้วย `FIELD_MESSAGES.currentPassword.wrong` → ตั้ง cookie ใหม่แล้วตอบ 200 ด้วย `toSessionResponse` จากนั้นรัน T021–T023 ให้ผ่าน (FR-033, US1 ข้อ 11–12)
- [X] T027 [P] [US1] เขียน `client/src/components/AccountBar.jsx` ตาม contracts/ui-routes.md "แถบบัญชี": ระหว่าง `loading` เป็นที่ว่างสูงเท่าแถบ; `anonymous` มีลิงก์ "เข้าสู่ระบบ" และ "สมัครสมาชิก" ที่ `next` เป็นหน้าปัจจุบัน (ถ้าอยู่ที่ `/login`, `/register` หรือ `/reset-password` ให้ส่ง `next` เดิมของหน้านั้นต่อ); `authenticated` แสดงชื่อของบัญชีแบบ `truncate` คู่กับ `min-w-0` และปุ่ม "ออกจากระบบ" ที่เรียก POST /api/auth/logout ทันทีโดยไม่ต้องยืนยัน ได้ 204 ให้ล้าง session แล้วไป `#/` แบบเริ่มหน้าใหม่ ข้อมูลของหน้าก่อนจึงไม่ค้าง ส่วนเมื่อไม่สำเร็จแสดง "ออกจากระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" และคงสถานะเดิม; `error` แสดง "ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ" แบบ `truncate` คู่กับปุ่ม "ลองใหม่" ที่เรียก `refresh()`; ทุกอย่างอยู่ในแถวเดียวที่ 360px และพื้นที่กดอย่างน้อย 44×44px (ลิงก์ "การยืมของฉัน" เพิ่มใน T044) (FR-010, FR-011)
- [X] T028 [P] [US1] เขียน `client/src/pages/LoginPage.jsx` ตาม contracts/ui-routes.md `#/login`: ช่องอีเมล (`type="email"`, `inputMode="email"`, `autoComplete="username"`) และ `PasswordField` แบบ `current-password` ที่ตรวจด้วย `validateLogin` ตอนออกจากช่องและตอนกดส่ง; ข้อความ "หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่" เมื่อมี `reason=expired`; ปุ่มส่งถูกปิดระหว่างส่ง; สำเร็จแล้ว `setSession` และไป `safeNext(query.get('next'))`; 401 `INVALID_CREDENTIALS` แสดงข้อความด้วย `Alert` (`role="alert"`) คงอีเมลไว้ ล้างช่องรหัสผ่าน และย้าย focus ไปที่ช่องนั้น; 429 แสดงเวลารอด้วย `tooManyAttemptsMessage`; ลิงก์ "ยังไม่มีบัญชี? สมัครสมาชิก" ไป `#/register` พร้อม `next` เดิม และ "ลืมรหัสผ่าน?" ที่แสดงคำอธิบายให้ติดต่อเจ้าหน้าที่พร้อมบัตรนักศึกษา (ลิงก์ "มีรหัสจากเจ้าหน้าที่แล้ว" เพิ่มใน T054); ถ้าเข้าสู่ระบบอยู่แล้วให้ไปที่ `next` ทันที (FR-007, FR-008, FR-009)
- [X] T029 [P] [US1] เขียน `client/src/pages/RegisterPage.jsx` (export default สำหรับ `React.lazy`) ตาม contracts/ui-routes.md `#/register`: ช่องตามลำดับ คือ ชื่อ-นามสกุล (`autoComplete="name"`), รหัสนักศึกษา (`inputMode="numeric"`), อีเมล (`type="email"`, `autoComplete="username"`), รหัสผ่านพร้อม `PASSWORD_RULES_HINT` และยืนยันรหัสผ่าน (`PasswordField` แบบ `new-password` ทั้งคู่) ที่ตรวจด้วย `validateRegistration`; สำเร็จ (201) แล้ว `setSession` ล้างรหัสผ่านใน state และไปที่ `safeNext(next)`; 409 `ACCOUNT_EXISTS` แสดงข้อความจาก `fields` ที่ช่องรหัสนักศึกษาหรืออีเมล; 400 แสดง `fields` ใต้ช่อง; 429 แสดงเวลารอ; ลิงก์ "มีบัญชีแล้ว? เข้าสู่ระบบ" พร้อม `next` เดิม; ถ้าเข้าสู่ระบบอยู่แล้วให้ไปที่ `next` ทันที (FR-001, FR-003, FR-004, FR-006)
- [X] T030 [P] [US1] เขียน `client/src/pages/ChangePasswordPage.jsx` (export default สำหรับ `React.lazy`) ตาม contracts/ui-routes.md `#/password`: อยู่ใน `RequireStudent`; ช่องอีเมลของบัญชีแบบ `readOnly` กับ `autoComplete="username"`, รหัสผ่านเดิม (`current-password`) และรหัสผ่านใหม่กับยืนยัน (`new-password` พร้อม `PASSWORD_RULES_HINT`) ที่ตรวจด้วย `validatePasswordChange(form, { studentId, email })` ของบัญชี; สำเร็จแล้ว `setSession` ล้างทุกช่อง และ `notify("เปลี่ยนรหัสผ่านแล้ว เครื่องอื่นที่เข้าสู่ระบบด้วยบัญชีนี้ถูกออกจากระบบแล้ว")` แล้วไป `#/` จนกว่า T044 จะเปลี่ยนเป็น `#/my-loans`; 400 ที่ `currentPassword` แสดงใต้ช่องและล้างช่องนั้น; 429 แสดงเวลารอ (FR-033, US1 ข้อ 11–12)
- [X] T031 [US1] แก้ `client/src/App.jsx` (ใช้ T027–T030): เพิ่ม route `/login` (`LoginPage`), `/register` และ `/password` (โหลดด้วย `React.lazy` ใน `Suspense` ที่แสดงสถานะกำลังโหลด) เป็น area `student` และแสดง `AccountBar` ใต้แถบบนเฉพาะหน้า area `student`; ครอบ `Suspense` ด้วย error boundary (class component ในไฟล์เดียวกัน เพราะ client ยังไม่มี) ที่ใช้ path เป็น `key` เพื่อให้เปลี่ยนหน้าแล้วเริ่มใหม่ และเมื่อโหลดหน้าไม่สำเร็จแสดง "โหลดหน้าไม่สำเร็จ" พร้อมปุ่ม "ลองใหม่" ที่โหลดหน้าเว็บใหม่ เพราะ `React.lazy` จำผลที่ล้มเหลวไว้ (contracts/ui-routes.md "route ใหม่" และ "หน้าที่ตั้งรหัสผ่าน", research R5, FR-011)

**Checkpoint**: test T021–T023 และ test ของ 001 ผ่าน และทำ quickstart.md Q3, Q9 (ส่วน auth-login), Q13 (ส่วนหน้าสมัคร), Q14 และ Q15 (ส่วน `#/admin` และ API ของเจ้าหน้าที่ โดยใช้ GET /api/admin/day แทน GET /api/admin/accounts) ได้ ส่วน Q10 ทำได้โดยเปิด `#/password` ตรงๆ ถึงตรงนี้นักศึกษาสมัคร เข้าสู่ระบบ เปลี่ยนรหัสผ่าน และออกจากระบบได้ แต่การจองยังเป็นแบบ 001 (MVP สำหรับ demo)

---

## Phase 4: User Story 2 - จองด้วยข้อมูลจากบัญชี (Priority: P2)

**Goal**: ผู้ที่ยังไม่เข้าสู่ระบบเลือกประเภทและวันและเห็นจำนวนว่างได้เหมือนเดิม แต่ต้องเข้าสู่ระบบก่อนยืนยัน แล้วกลับมาที่การจองเดิม การยืมใหม่ใช้ชื่อ รหัสนักศึกษา และอีเมลจากบัญชีเท่านั้น และผูกกับบัญชี

**Independent Test**: ส่งคำขอจองโดยไม่เข้าสู่ระบบแล้วตรวจว่าถูกปฏิเสธ จากนั้นเข้าสู่ระบบแล้วจอง และตรวจว่าการยืมมีข้อมูลตรงกับบัญชีและกติกาของ 001 ยังครบ (quickstart.md Q1, Q2, Q4)

### Tests for User Story 2 ⚠️

> เขียน test ก่อน และต้องเห็นว่า fail ก่อนเริ่ม implementation

- [X] T032 [P] [US2] เขียน test ใน `server/test/account-bookings.test.js`: POST /api/loans ที่ไม่มี cookie ได้ 401 `LOGIN_REQUIRED` ทั้งเมื่อ body ถูกและเมื่อผิดกติกา และ `snapshot()` ไม่เปลี่ยน รวมถึง cookie ที่ออกจากระบบแล้ว session ที่หมดอายุ และ cookie ของบัญชีที่ถูกลบ (US2 ข้อ 5 และ 8, FR-013); เข้าสู่ระบบแล้วจองได้ 201 ในรูปเดิมของ 001 และแถวใน `loans` มีชื่อ รหัสนักศึกษา และอีเมลของบัญชี กับ data-model.md `loans.account_id` เป็นบัญชีนั้น แม้ body แนบ `fullName`, `studentId` และ `email` อื่นมา (US2 ข้อ 4 และ 6, FR-015, FR-016) และหลังจองหลายรายการ SQL ที่เทียบ `loans` กับ `student_accounts` ไม่พบรายการที่ไม่ตรง (SC-004); การยืมเก่าจาก `insertLoan` (ไม่มีบัญชี) ที่ใช้รหัสนักศึกษาเดียวกันทำให้การจองกล้องได้ 409 `ACTIVE_LOAN_SAME_TYPE` ที่ไม่มีรายละเอียดของการยืมเก่า แต่จองขาตั้งได้ 201 และการยืมเก่าที่เกินกำหนดคืนทำให้ได้ 409 `OVERDUE_LOAN` (US2 ข้อ 7, FR-017); `requestId` เดิมของบัญชีเดียวกันได้ 200 พร้อมรายการเดิม ส่วน `requestId` ของการยืมของบัญชีอื่นหรือของการยืมเก่าได้ 400 ที่ช่อง `requestId` และการยืมนั้นไม่เปลี่ยน รวมถึงเมื่อสองบัญชีส่ง `requestId` เดียวกันพร้อมกัน ซึ่งต้องมีการยืมรายการเดียวและบัญชีที่ไม่ใช่เจ้าของได้ 400 ทุกคำขอ; บัญชีถูกลบระหว่างจอง: client แยกล็อกแถวบัญชีด้วย `SELECT … FOR UPDATE` ส่งคำขอจอง รอจน `pg_stat_activity` เห็นคำขอที่รอ lock แล้วลบบัญชีและ COMMIT ต้องได้ 401 `LOGIN_REQUIRED` และไม่มีการยืมถูกสร้าง (research R6)
- [X] T033 [P] [US2] แก้ `shared/test/validation.test.js`: ลบกรณีชื่อ รหัสนักศึกษา และอีเมลของ `validateBooking` (ย้ายไปอยู่ใน T006 แล้ว) เพิ่มกรณีที่ `validateBooking` ละทิ้ง `fullName`, `studentId` และ `email` ทั้งค่าที่ถูกและผิดโดยไม่มีข้อความผิด และให้กรณีผิดหลายช่องคาดเฉพาะช่องของการจอง (FR-015, research R6)
- [X] T034 [US2] แก้ `book(overrides, options)` ใน `server/test/helpers.js`: ถ้าไม่ได้ส่ง `options.cookie` ให้ใช้ `accountFor(body)` ซึ่งสร้างบัญชีด้วย `registerStudent({ fullName: body.fullName, studentId: body.studentId, email: body.email })` และเก็บ promise ไว้ต่อรหัสนักศึกษา (ล้างใน `resetDb()`) คำขอพร้อมกันที่ใช้รหัสนักศึกษาเดียวกันจึงได้บัญชีเดียว แล้วส่ง POST /api/loans พร้อม cookie และคืน `{ ...res, request: body, cookie }`; export `accountFor` ให้ test สร้างบัญชีไว้ก่อนส่งคำขอพร้อมกัน ข้อมูลผู้ยืมในการยืมจึงเหมือนที่ test ของ 001 คาดไว้ (research R12, หลักการ I)
- [X] T035 [US2] แก้ test ของ 001 ที่เรียก POST /api/loans ตรง: ใน `server/test/bookings.test.js` ส่ง cookie จาก `accountFor` ทุกคำขอ รวมคำขอที่ JSON เสียหรือ body ใหญ่เกิน ลบกรณี 400 ของชื่อ รหัสนักศึกษา และอีเมล (ย้ายไปอยู่ใน T021 แล้ว) และให้ body `[]` คาดเฉพาะช่อง `requestId`, `typeId`, `pickupDate` และ `returnDate`; ใน `server/test/concurrency.test.js` กรณี (3) และ (4) สร้างบัญชีของทุกคำขอด้วย `accountFor` ก่อนแล้วจึงส่งคำขอจองพร้อมกันด้วย `Promise.all`, กรณี (5) สร้างบัญชีของรหัสนักศึกษา `6509999999` ก่อนแล้วส่ง 6 คำขอด้วย cookie เดียวกัน และกรณี (6) ส่ง cookie ของบัญชีเดียวกันทั้ง 8 คำขอ โดยยังคาดจำนวน 201, 200 และ 409 เท่าเดิม (ด่านตรวจของ constitution, หลักการ I)

### Implementation for User Story 2

- [X] T036 [US2] แก้ `validateBooking` ใน `shared/validation.js` ให้ตรวจเฉพาะ `requestId`, `typeId`, `pickupDate` และ `returnDate` และ `value` ไม่มี `fullName`, `studentId` หรือ `email` (research R6) แล้วรัน T033 ให้ผ่าน งานนี้ต้องทำต่อเนื่องกับ T037–T038 ก่อนรัน test ของ server เพราะถ้า POST /api/loans ยังไม่ใช้ข้อมูลจากบัญชี การเพิ่มแถวใน `loans` จะไม่มีชื่อผู้ยืมแล้วได้ 500 (FR-015)
- [X] T037 [US2] แก้ส่วนการจองใน `server/src/services/loans.js` ตาม data-model.md หัวข้อ "จองด้วยบัญชี" (ใช้ T011): `createLoan(pool, input, { today, account })` ส่ง `account` (`req.student`) ต่อให้ `bookInTransaction`; เพิ่ม `l.account_id` ใน `LOAN_SELECT` เพื่อให้รายการที่ `findLoanByRequestId` คืนมีบัญชีของการยืมเดิม (`toPublicLoan` และ `toAdminLoan` ไม่ส่งค่านี้ออก); ขั้น 1 เมื่อ `request_id` ตรงกับการยืมที่ data-model.md `loans.account_id` เป็นบัญชีนี้ให้คืนรายการเดิม (200) ไม่งั้น throw `validationError` ที่ช่อง `requestId` ด้วย `FIELD_MESSAGES.requestId.invalid`; `tryItem` เพิ่ม `account_id` และใช้ชื่อ รหัสนักศึกษา และอีเมลจากแถวบัญชี ซึ่งผ่านกติกาของ data-model.md `student_accounts.full_name`, `student_accounts.student_id` และ `student_accounts.email` แล้ว; ใน catch ของ `createLoan` เมื่อได้ 23505 ของ `loans_request_id_key` ให้อ่านการยืมนั้นแล้วตัดสินแบบขั้น 1 และเมื่อ `isForeignKeyViolation(err, 'loans_account_id_fkey')` ให้ throw `loginRequired()`; กติกาอื่นของ 001 รวมการนับตามรหัสนักศึกษาไม่เปลี่ยน (FR-016, FR-017, FR-022, research R6)
- [X] T038 [US2] แก้ POST /api/loans ใน `server/src/routes/public.js` ให้ผ่าน `requireStudent(pool)` ก่อนตรวจข้อมูล (401 ก่อน 400) แล้วตรวจด้วย `validateBooking` ที่ไม่มีข้อมูลส่วนตัว เรียก `sweep()` และ `createLoan(pool, input, { today, account: req.student })` ตามเดิม ส่วน GET /api/loans/:code และการยกเลิกด้วยรหัสการยืมไม่เปลี่ยน (JSON เสียหรือ body เกิน 10 KB ยังได้ 400 จาก `express.json` ก่อนถึง route) จากนั้นรัน T032–T035 และ test ทั้งหมดของ 001 ให้ผ่าน (FR-013, FR-024)
- [X] T039 [P] [US2] แก้ `client/src/pages/BookingPage.jsx` ตาม contracts/ui-routes.md `#/` (เปลี่ยนจาก 001): ทุกครั้งที่เลือก เขียน `type`, `pickup` และ `return` ลง query ด้วย `history.replaceState` และตอนเปิดหน้าอ่านค่าจาก `query` แล้วตรวจว่าประเภทมีอยู่และวันผ่าน `validateAvailabilityQuery` ค่าที่ไม่ผ่านถูกละทิ้งโดยไม่แสดงข้อผิดพลาด แล้วดึงจำนวนว่างใหม่ (US2 ข้อ 2, FR-014); ขั้นยืนยันแทนฟอร์มข้อมูลส่วนตัวของ 001: `anonymous` แสดง card "เข้าสู่ระบบเพื่อจอง" พร้อมปุ่ม "เข้าสู่ระบบ" และ "สมัครสมาชิก" ที่ส่ง URL การจองปัจจุบันเป็น `next` (US2 ข้อ 1) และ `authenticated` แสดง "ผู้ยืม" เป็นชื่อ รหัสนักศึกษา และอีเมลจากบัญชีโดยไม่มีช่องกรอก แล้วปุ่ม "ยืนยันการจอง" เปิด `ConfirmDialog` เหมือนเดิม (US2 ข้อ 3, FR-015) ส่วน `loading` แสดงสถานะกำลังโหลด และ `error` แสดง `Alert` "ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ" พร้อมปุ่ม "ลองใหม่" ที่เรียก `refresh()` แทน card เข้าสู่ระบบ; request ส่งเฉพาะ `requestId`, `typeId`, `pickupDate` และ `returnDate`; ลบ `EMPTY_FORM` ช่องกรอกข้อมูลผู้ยืม และการตรวจข้อมูลส่วนตัวในหน้า (หน้านี้เรียก `validateBooking` จึงตรวจผลในหน้าได้ถูกต้องเมื่อ T036 เสร็จแล้ว เพราะก่อนหน้านั้น `validateBooking` ยังบังคับชื่อ รหัสนักศึกษา และอีเมล); แก้คำอธิบายใต้หัวหน้าและข้อความแจ้งหลังกด "จองประเภทอื่นช่วงเดียวกัน" ไม่ให้พูดถึงการกรอกข้อมูลผู้ยืม โดยข้อความแจ้งยังมี contrast ตามที่แก้ไว้ใน 001; 401 `LOGIN_REQUIRED` ระหว่างยืนยันให้ provider พาไปหน้าเข้าสู่ระบบ โดย URL ยังมี query ของการจอง (US2 ข้อ 8); "จองประเภทอื่นช่วงเดียวกัน" เก็บวันไว้และใช้ `requestId` ใหม่ (US2 ข้อ 9, FR-018)

**Checkpoint**: test T032–T035 และ test ทั้งหมดของ 001 ผ่าน รวมด่าน 409 และ concurrency และทำ quickstart.md Q1 (ถึงหน้าจองสำเร็จ), Q2 และ Q4 ได้ ถึงตรงนี้การจองต้องเข้าสู่ระบบ และเปิดให้นักศึกษาใช้จริงได้

---

## Phase 5: User Story 3 - ดูการยืมของตัวเองและยกเลิกโดยไม่ใช้รหัสการยืม (Priority: P3)

**Goal**: นักศึกษาที่เข้าสู่ระบบเห็นการยืมทุกรายการที่จองผ่านบัญชี เรียงรายการที่ยังไม่จบไว้ก่อน และยกเลิกรายการ "จองแล้ว" ได้ทันที โดยเห็นหรือยกเลิกการยืมของคนอื่นไม่ได้ ส่วนการยืมเก่ายังใช้รหัสการยืมได้เหมือนเดิม

**Independent Test**: สร้างการยืมหลายสถานะให้สองบัญชี แล้วตรวจว่าแต่ละบัญชีเห็นเฉพาะของตัวเอง ยกเลิกได้เฉพาะ "จองแล้ว" ของตัวเอง และการยืมเก่ายังใช้รหัสการยืมได้ (quickstart.md Q5–Q8)

### Tests for User Story 3 ⚠️

> เขียน test ก่อน และต้องเห็นว่า fail ก่อนเริ่ม implementation

- [X] T040 [P] [US3] เขียน test ใน `server/test/me-loans.test.js`: GET /api/me/loans และ POST /api/me/loans/:code/cancel ที่ไม่มี cookie ได้ 401 `LOGIN_REQUIRED` ก่อนตรวจ `:code`; บัญชี A มีการยืม 4 สถานะ (จองแล้วจาก `book()` ส่วนรับแล้ว คืนแล้ว และยกเลิกแล้วจาก `insertLoan({ accountId })`) บัญชี B มี 1 รายการ และมีการยืมเก่าที่รหัสนักศึกษาตรงกับ A แล้ว A เห็นครบ 4 รายการตามลำดับของ FR-020 ไม่เห็นของ B หรือการยืมเก่า และแต่ละรายการมีเฉพาะฟิลด์ในตัวอย่าง GET /api/me/loans ของ contracts/rest-api.md โดยไม่มีชื่อ รหัสนักศึกษา หรืออีเมล (US3 ข้อ 1 และ 6, FR-019, FR-020, FR-023, SC-005); รายการ "รับแล้ว" ที่เลยวันคืนมี `isOverdue: true` (US3 ข้อ 4) การยืมที่ถูก "เปลี่ยนชิ้น" แสดงรหัสครุภัณฑ์ใหม่ และการจองที่เลยวันรับขึ้นเป็น `cancelled` ด้วย `no_show` (Edge Cases); บัญชีที่ยังไม่มีการยืมได้ `[]` (US3 ข้อ 8); ยกเลิกการจองของตัวเองได้ 200 ในรูปเดียวกับรายการ สถานะ `cancelled` เหตุผล `student` แถว `loan_days` ถูกลบ และ GET /api/availability ของช่วงนั้นว่างเพิ่ม 1 (US3 ข้อ 2, FR-021, SC-006); รหัสของ B รหัสการยืมเก่า และรหัสที่ไม่มีอยู่ได้ 404 `NOT_FOUND` แบบเดียวกัน และการยืมของ B ไม่เปลี่ยน (US3 ข้อ 5, FR-022, SC-005); การยืม "รับแล้ว" ของตัวเองได้ 409 `INVALID_STATE` พร้อม `status` และข้อความ "รับอุปกรณ์ไปแล้ว ยกเลิกไม่ได้ …" ส่วน "คืนแล้ว" และ "ยกเลิกแล้ว" ได้ 409 พร้อม `status` (US3 ข้อ 3); `:code` ผิดรูปแบบได้ 400 ที่ช่อง `code` และ `snapshot()` ไม่เปลี่ยน; ยกเลิกรายการเดียวกันพร้อมกันสองคำขอได้ 200 หนึ่งรายการและ 409 หนึ่งรายการ (Edge Cases); 404 ติดกัน 20 ครั้งจาก IP เดียวไม่ได้ 429 (research R8); บัญชีที่อีเมลกำลังถูกชะลอการเข้าสู่ระบบยังเรียก GET /api/me/loans ได้ (FR-008, quickstart.md Q9); GET /api/loans/:code และการยกเลิกด้วยรหัสการยืมของ 001 ยังใช้กับการยืมเก่าได้ และเมื่อส่ง cookie นักศึกษามาด้วยก็ยังไม่แสดงอีเมลและแสดงรหัสนักศึกษาแค่ 4 หลักท้าย (US3 ข้อ 7, FR-024, FR-032, SC-007)

### Implementation for User Story 3

- [X] T041 [US3] เพิ่มใน `server/src/services/loans.js` ตาม data-model.md หัวข้อ "การยืมของฉัน" และ "ยกเลิกผ่านบัญชี": `toAccountLoan(row, today)` คืนฟิลด์ตาม GET /api/me/loans ใน contracts/rest-api.md และคิด `isOverdue` แบบเดียวกับ `toAdminLoan`; `listAccountLoans(db, accountId, today)` ใช้ `LOAN_SELECT` กรองด้วย data-model.md `loans.account_id` ใน `WHERE` และเรียงตาม FR-020; และให้ `cancelLoan(pool, code, reason, { accountId })` เพิ่มเงื่อนไข `account_id` ทั้งใน UPDATE และ SELECT ที่ตามมา (ไม่พบเป็น 404 สถานะอื่นเป็น 409 `INVALID_STATE` พร้อมข้อความเดิม) โดยการเรียกเดิมที่ไม่ส่ง `accountId` ทำงานเหมือน 001 (FR-019–FR-022, research R8)
- [X] T042 [US3] เพิ่ม route ใน `server/src/routes/me.js` ตาม contracts/rest-api.md: GET /loans เรียก `sweep()` แล้ว `listAccountLoans` ของ `req.student.id`; POST /loans/:code/cancel ตรวจ `:code` ด้วย `validateLoanCode` (400 ที่ช่อง `code`) → `sweep()` → `cancelLoan(pool, code, 'student', { accountId: req.student.id })` → 200 ด้วย `toAccountLoan` โดยไม่ใช้ `codeThrottle` จากนั้นรัน T040 ให้ผ่าน (FR-021, FR-022, research R8)
- [X] T043 [P] [US3] เขียน `client/src/pages/MyLoansPage.jsx` ตาม contracts/ui-routes.md `#/my-loans`: อยู่ใน `RequireStudent`; ส่วนหัวแสดงชื่อ รหัสนักศึกษา และอีเมลของบัญชีพร้อมลิงก์ "เปลี่ยนรหัสผ่าน" ไป `#/password` (FR-033); ดึง GET /api/me/loans ทุกครั้งที่เปิดหน้าและแสดงตามลำดับที่ได้ (FR-020); card ละการยืมมีรหัสการยืม ประเภท รหัสครุภัณฑ์ วันรับ วันคืน (`formatThaiDate`) และ `StatusBadge` พร้อม `cancelReason` กับ `overdue` และรายการที่เกินกำหนดคืนมี "กรุณานำอุปกรณ์มาคืนที่เจ้าหน้าที่" (FR-019, US3 ข้อ 4); ปุ่ม "ยกเลิกการจอง" เฉพาะสถานะ "จองแล้ว" ที่เปิด `ConfirmDialog` "ยกเลิกการจอง <รหัส>? วันที่จองไว้จะว่างให้คนอื่นจองทันที" แล้วเรียก POST /api/me/loans/:code/cancel และแทนรายการนั้นด้วยผลที่ได้ (SC-006) ส่วน 404 หรือ 409 แสดงข้อความจาก API แล้วดึงรายการใหม่ (US3 ข้อ 3); ไม่มีการยืมแสดง "ยังไม่มีการยืม" พร้อมลิงก์ "จองอุปกรณ์" ไป `#/` (US3 ข้อ 8); ท้ายหน้ามีข้อความเรื่องการยืมที่จองก่อนมีระบบสมาชิกพร้อมลิงก์ไป `#/check` (FR-023, FR-024); มีสถานะโหลดและผิดพลาด
- [X] T044 [US3] ผูก `#/my-loans` กับ `MyLoansPage` (area `student`) ใน `client/src/App.jsx`, เพิ่มลิงก์ "การยืมของฉัน" ใน `client/src/components/AccountBar.jsx` เมื่อ `authenticated` (FR-011) และให้ `client/src/pages/ChangePasswordPage.jsx` ไป `#/my-loans` พร้อม Toast หลังเปลี่ยนรหัสผ่านสำเร็จ ตาม contracts/ui-routes.md `#/password` (FR-033)
- [X] T045 [US3] แก้หน้าจองสำเร็จใน `client/src/pages/BookingPage.jsx`: เปลี่ยน "จดหรือบันทึกภาพหน้าจอรหัสนี้ไว้ ระบบไม่ส่งอีเมล" เป็น "ดูการยืมนี้และยกเลิกได้ที่หน้า "การยืมของฉัน" และแจ้งรหัสนี้กับเจ้าหน้าที่ตอนรับอุปกรณ์" พร้อมลิงก์ไป `#/my-loans` ตาม contracts/ui-routes.md (FR-018, US2 ข้อ 4)

**Checkpoint**: test T040 ผ่าน และทำ quickstart.md Q5–Q8 ได้ รวมถึงส่วนที่เหลือของ Q1 (เห็นการยืมในหน้า "การยืมของฉัน"), Q9 (ส่วน me-loans), Q10 (ไปหน้าเปลี่ยนรหัสผ่านจากหน้า "การยืมของฉัน") และ Q15 (ออกจากระบบแล้วกดย้อนกลับ)

---

## Phase 6: User Story 4 - เจ้าหน้าที่ช่วยกู้บัญชี (Priority: P4)

**Goal**: เจ้าหน้าที่ค้นบัญชีด้วยรหัสนักศึกษาหรืออีเมล ออกรหัสตั้งรหัสผ่านใหม่ที่ใช้ได้ครั้งเดียวใน 60 นาที และลบบัญชีที่ไม่ถูกต้องโดยการยืมยังอยู่ ส่วนนักศึกษาใช้รหัสนั้นตั้งรหัสผ่านใหม่ได้เอง

**Independent Test**: ค้นบัญชี ออกรหัส ใช้รหัสตั้งรหัสผ่านใหม่แล้วลองใช้รหัสซ้ำ จากนั้นลบบัญชีที่มีการจองค้างอยู่ และตรวจว่ารหัสนักศึกษานั้นสมัครใหม่ได้ (quickstart.md Q11–Q12)

### Tests for User Story 4 ⚠️

> เขียน test ก่อน และต้องเห็นว่า fail ก่อนเริ่ม implementation

- [X] T046 [P] [US4] เขียน test ใน `server/test/admin-accounts.test.js`: ทุก endpoint ใต้ `/api/admin/accounts` ที่ไม่มี cookie เจ้าหน้าที่ รวมถึงที่มีแค่ cookie นักศึกษา ได้ 401 `UNAUTHENTICATED` ก่อนตรวจข้อมูล (FR-012, quickstart.md Q15); GET /api/admin/accounts?q= ด้วยรหัสนักศึกษา และด้วยอีเมลที่ตัวพิมพ์ต่างกันและมีช่องว่าง ได้ 200 ที่มี `account` (`id`, `fullName`, `studentId`, `email`, `createdAt`) และ `activeLoans` เฉพาะ "จองแล้ว" กับ "รับแล้ว" เรียงตามวันรับ ในรูปการยืมแบบเต็มของ 001 ที่ไม่มี `swaps` และ JSON ทั้งก้อนไม่มี `password`, hash หรือ `scrypt$` (US4 ข้อ 1, FR-025) ไม่พบได้ 404 "ไม่พบบัญชีนี้" และ `q` ที่ไม่ส่ง ส่งหลายค่า หรือผิดรูปแบบได้ 400 ที่ช่อง `q`; GET /api/admin/accounts/:id ได้ 200 ที่มี `account` และ `activeLoans` ในรูปเดียวกับการค้น ซึ่งหน้าเจ้าหน้าที่ใช้ตรวจการยืม "รับแล้ว" ก่อนลบบัญชี (FR-028) ได้ 404 เมื่อไม่มีบัญชี และ 400 ที่ช่อง `id` (เช่น `0`, `abc`, `2147483648`); POST /api/admin/accounts/:id/reset-code ได้ 201 `{ code, expiresAt }` ที่ `code` อยู่ในรูป `XXXX-XXXX` และ `expiresAt` ห่าง 60 นาที ฐานข้อมูลเก็บเฉพาะ SHA-256 ใน data-model.md `password_reset_codes.code_hash` และออกซ้ำแล้วยังมีแถวเดียว (US4 ข้อ 2, FR-026) ส่วนบัญชีที่ไม่มีได้ 404; DELETE /api/admin/accounts/:id ของบัญชีที่มีการจอง 1 รายการได้ 200 `cancelledLoans` ที่มีรายการนั้นในสถานะ `cancelled` เหตุผล `staff` แถว `loan_days` ถูกลบ cookie ของบัญชีเรียก GET /api/me/loans ได้ 401 `LOGIN_REQUIRED` แถวใน `password_reset_codes` หายไป การยืมทุกรายการของบัญชีมี `account_id` เป็น NULL แต่ยังมีชื่อ รหัสนักศึกษา และอีเมลเดิม GET /api/admin/loans/:code ยังเห็นชื่อเดิม และสมัครด้วยรหัสนักศึกษากับอีเมลเดิมได้ 201 ทันที (US4 ข้อ 5 และ 7, FR-028, FR-029) และการจองที่เลยวันรับถูกยกเลิกเป็น `no_show` ก่อน จึงไม่อยู่ใน `cancelledLoans`; บัญชีที่มีการยืม "รับแล้ว" ได้ 409 `ACCOUNT_HAS_PICKED_UP_LOAN` และ `snapshot()` ไม่เปลี่ยน (US4 ข้อ 6); ลบบัญชีพร้อมกับการจองของบัญชีนั้น และลบบัญชีพร้อมกับการกด "รับแล้ว" ด้วย `Promise.all` แล้วต้องไม่มีการยืม "จองแล้ว" หรือ "รับแล้ว" ของรหัสนักศึกษานั้นที่ `account_id` เป็น NULL (research R7); `:id` หรือ `q` ที่ผิดของทุก endpoint ได้ 400 โดย `snapshot()` ไม่เปลี่ยน (FR-031)
- [X] T047 [P] [US4] เพิ่ม test ส่วนตั้งรหัสผ่านใหม่ใน `server/test/auth-password.test.js` โดยออกรหัสผ่าน endpoint ของเจ้าหน้าที่: POST /api/auth/reset-password ด้วยรหัสแบบมีขีด ไม่มีขีด และตัวเล็ก ได้ 200 พร้อม cookie และข้อมูล session แถวรหัสมีค่า data-model.md `password_reset_codes.used_at` รหัสผ่านเดิมเข้าสู่ระบบไม่ได้ รหัสผ่านใหม่เข้าได้ และ session อื่นทุกเครื่องได้ `authenticated: false` โดยบัญชีเหลือ session 1 แถว (US4 ข้อ 3, FR-027); อีเมลที่ตัวพิมพ์ต่างจากตอนสมัครและมีช่องว่างหัวท้ายก็ได้ 200 (Edge Cases); รหัสที่ใช้แล้ว รหัสที่หมดอายุ (เลื่อน data-model.md `password_reset_codes.created_at` และ `password_reset_codes.expires_at` ไปในอดีตพร้อมกัน) รหัสแรกหลังออกรหัสใหม่แทน รหัสผิด และอีเมลที่ไม่มีบัญชี ได้ 401 `INVALID_RESET_CODE` ข้อความเดียวกัน และรหัสผ่านไม่เปลี่ยน (US4 ข้อ 4, FR-026); รหัสผ่านใหม่ที่เหมือนรหัสนักศึกษาของบัญชีได้ 400 ที่ `newPassword` หลังตรวจรหัสแล้ว ไม่ถูกนับ และรหัสยังใช้ได้ (research R4); 401 ครบ 10 ครั้งจาก IP เดียวทำให้ครั้งที่ 11 ได้ 429 แม้รหัสถูก ส่วน 400 ไม่ถูกนับ และอีเมลที่ถูกชะลอการเข้าสู่ระบบยังตั้งรหัสผ่านใหม่ได้ (FR-008, Edge Cases); ใช้รหัสเดียวกันพร้อมกันสองคำขอได้ 200 หนึ่งรายการและ 401 หนึ่งรายการ (research R4); ข้อมูลผิดทุกกรณี (ไม่กรอก รหัสผิดรูปแบบ รหัสผ่านใหม่ผิดกติกาเมื่อเทียบกับอีเมลที่กรอก และสองช่องไม่ตรงกัน) ได้ 400 และ `snapshot()` ไม่เปลี่ยน (SC-010)

### Implementation for User Story 4

- [X] T048 [US4] เพิ่มใน `server/src/services/accounts.js` ตาม SQL ใน data-model.md: `findAccount(db, query)` และ `getAccount(db, id)` ตามหัวข้อ "ค้นบัญชี" ที่คืน `id`, `fullName`, `studentId`, `email` และ `createdAt` จาก data-model.md `student_accounts.created_at` (FR-025); `issueResetCode(pool, accountId)` สุ่มรหัส 8 ตัวจาก `23456789ABCDEFGHJKMNPQRSTUVWXYZ` ด้วย `randomInt` แล้ว upsert ตามหัวข้อ "ออกรหัสตั้งรหัสผ่านใหม่" ซึ่งเขียน data-model.md `password_reset_codes.account_id`, `password_reset_codes.code_hash` (SHA-256 ของรหัสแบบไม่มีขีด), `password_reset_codes.created_at` และ `password_reset_codes.expires_at` และล้าง `password_reset_codes.used_at` แปลง 23503 ของ `password_reset_codes_account_id_fkey` เป็น 404 "ไม่พบบัญชีนี้" แล้วคืน `{ code: formatLoanCode(code), expiresAt }` (FR-026); `resetPassword(pool, input, { passwords })` ตามหัวข้อ "ตั้งรหัสผ่านใหม่ด้วยรหัส" ใน transaction เดียว: ไม่พบอีเมลให้เทียบกับค่าหลอกแล้ว throw `invalidResetCode()`, ล็อกแถวรหัสที่ยังใช้ได้ด้วย `FOR UPDATE` แล้วเทียบด้วย `timingSafeEqual`, รหัสผ่านใหม่เหมือนรหัสนักศึกษาให้ ROLLBACK แล้ว throw 400 ที่ `newPassword`, จากนั้น hash ตั้ง `used_at` เปลี่ยน hash ลบทุก session และสร้าง session ใหม่ (FR-027, research R4); `deleteAccount(pool, id)` ตามหัวข้อ "ลบบัญชี" และ research R7 ที่คืน id ของการจองที่ถูกยกเลิก (FR-028, FR-029)
- [X] T049 [P] [US4] เพิ่มใน `server/src/services/loans.js`: `listActiveAccountLoans(db, accountId, today)` ด้วย SQL การยืมที่ยังไม่จบของบัญชีในหัวข้อ "ค้นบัญชี" ของ data-model.md ซึ่งกรองด้วย data-model.md `loans.account_id` แล้วคืนด้วย `toAdminLoan` โดยไม่มี `swaps` และ `listLoansByIds(db, ids, today)` สำหรับ `cancelledLoans` หลัง COMMIT ของการลบบัญชี (FR-025, FR-028)
- [X] T050 [US4] เพิ่ม route ใน `server/src/routes/admin.js` ภายใต้ `requireAdmin` ตาม contracts/rest-api.md "Endpoint ของเจ้าหน้าที่ที่เพิ่ม" (ใช้ T048–T049): GET /accounts (`validateAccountQuery` → 400 → `sweep()` → `findAccount` → 404 → `listActiveAccountLoans`), GET /accounts/:id (`validateAccountId` → 400 → `sweep()` → `getAccount` → 404 → `listActiveAccountLoans` แล้วตอบรูปเดียวกับ GET /accounts คือ `account` และ `activeLoans`), POST /accounts/:id/reset-code (201) และ DELETE /accounts/:id (`validateAccountId` → `sweep()` → `deleteAccount` → `listLoansByIds` → 200 `{ cancelledLoans }`) โดยไม่มีคำตอบใดมีรหัสผ่านหรือ hash (FR-025, FR-026, FR-028)
- [X] T051 [US4] เพิ่ม POST /reset-password ใน `server/src/routes/auth.js` ตามลำดับใน contracts/rest-api.md: `validateResetPassword` (400 ไม่นับ) → `resetThrottle.check` → `resetPassword` (401 ให้ `resetThrottle.fail` ก่อน throw ต่อ) → ตั้ง cookie แล้วตอบ 200 ด้วย `toSessionResponse` โดยไม่ดูตัวนับของการเข้าสู่ระบบ จากนั้นรัน T046–T047 ให้ผ่าน (FR-008, FR-027)
- [X] T052 [P] [US4] เขียน `client/src/pages/ResetPasswordPage.jsx` (export default สำหรับ `React.lazy`) ตาม contracts/ui-routes.md `#/reset-password`: คำอธิบายเหนือฟอร์ม; ช่องอีเมล (`type="email"`, `autoComplete="username"`), รหัสตั้งรหัสผ่านใหม่ (`autoComplete="one-time-code"`, `autoCapitalize="characters"`, `spellCheck={false}` รับทั้งแบบมีและไม่มีขีด) และรหัสผ่านใหม่กับยืนยัน (`PasswordField` แบบ `new-password` พร้อม `PASSWORD_RULES_HINT`) ที่ตรวจด้วย `validateResetPassword`; สำเร็จแล้ว `setSession` `notify("ตั้งรหัสผ่านใหม่แล้ว")` และไป `#/my-loans` ซึ่ง T044 สร้าง (ถ้าทำ US4 ก่อน US3 ให้ไป `#/` ไปก่อน แล้วเปลี่ยนเป็น `#/my-loans` ตอนทำ T044); 401 `INVALID_RESET_CODE` แสดงข้อความจาก API ด้วย `Alert` โดยไม่ชี้ช่องและคงค่าทุกช่อง; 400 ที่ `newPassword` แสดงใต้ช่อง; 429 แสดงเวลารอ (FR-027, SC-008)
- [X] T053 [P] [US4] เขียน `client/src/pages/AdminAccountsPage.jsx` ตาม contracts/ui-routes.md `#/admin/accounts`: อยู่ใน `RequireAdmin` แบบเดียวกับ `AdminClosedDatesPage.jsx` และมีลิงก์ไป `#/admin` และ `#/admin/closed-dates`; ช่อง "รหัสนักศึกษาหรืออีเมล" กับปุ่ม "ค้นหา" ที่ตรวจด้วย `validateAccountQuery` และ 404 แสดง "ไม่พบบัญชีนี้"; ผลการค้นแสดงชื่อ รหัสนักศึกษา อีเมล วันที่สมัคร (`formatThaiDateTime`) และการยืมที่ยังไม่จบ (รหัสการยืม ประเภท วันรับ วันคืน และ `StatusBadge`); ปุ่ม "ออกรหัสตั้งรหัสผ่านใหม่" ผ่าน `ConfirmDialog` แล้วแสดงรหัสตัวใหญ่ เวลาหมดอายุ และ "รหัสนี้แสดงครั้งเดียว …" โดยเก็บรหัสไว้ใน state ของหน้าเท่านั้นและล้างเมื่อค้นใหม่หรือออกจากหน้า; ปุ่ม "ลบบัญชี" (danger) ดึง GET /api/admin/accounts/:id ใหม่ก่อน ถ้ามีการยืม "รับแล้ว" แสดงข้อความให้รับคืนก่อนโดยไม่เปิด dialog ไม่งั้นเปิด `ConfirmDialog` ที่แสดงการจองที่จะถูกยกเลิกและผลของการลบตาม contracts แล้วเรียก DELETE และแสดง "ลบบัญชีแล้ว" พร้อมรหัสการยืมที่ถูกยกเลิก; 404 หรือ 409 แสดงข้อความจาก API แล้วดึงข้อมูลใหม่ และ 401 เรียก `onUnauthorized` (FR-025, FR-026, FR-028)
- [X] T054 [US4] ผูก `#/reset-password` (โหลดด้วย `React.lazy`, area `student`) และ `#/admin/accounts` (area `admin`) ใน `client/src/App.jsx` เพิ่มลิงก์ "มีรหัสจากเจ้าหน้าที่แล้ว" ไป `#/reset-password` ในคำอธิบาย "ลืมรหัสผ่าน?" ของ `client/src/pages/LoginPage.jsx` และเพิ่มลิงก์ "บัญชีนักศึกษา" ไป `#/admin/accounts` ใน `client/src/pages/AdminDayPage.jsx` และ `client/src/pages/AdminClosedDatesPage.jsx` (FR-025, FR-027)

**Checkpoint**: test ทั้งหมดผ่าน และทำ quickstart.md Q11–Q12 ได้

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: ด่านตรวจของ constitution และการตรวจตาม quickstart.md ก่อนปิดงาน

- [X] T055 [P] รัน `cd client && npm run lint` ให้ไม่มี error รวมไฟล์ใหม่ใน `client/src/`
- [X] T056 [P] รันคำสั่งค้นหาในหัวข้อ "ด่านตรวจตาม constitution ก่อนปิดงาน" ของ `specs/002-student-accounts/quickstart.md` ได้แก่ทุกคำสั่งของ quickstart ของ 001 (สีตายตัว ค่าสำรองของค่าลับ `import.meta.env` และ `.gitignore`) และคำสั่งใหม่ที่ค้น `localStorage` กับ `sessionStorage` ใน `client/src/` และการ log รหัสผ่านหรือ `req.body` ใน `server/src/` ให้ไม่มีผลลัพธ์ (FR-005, หลักการ IV)
- [X] T057 รัน `cd client && npm run build` แล้วค้น `qwerty123` ใน `client/dist/assets/*.js` ต้องพบเฉพาะใน chunk ที่แยกออกมา ไม่ใช่ใน entry chunk ที่ `client/dist/index.html` โหลด เพื่อยืนยันว่าหน้าจอง หน้าเข้าสู่ระบบ และหน้าบัญชีนักศึกษาไม่ต้องโหลดรายการรหัสผ่าน (research R5)
- [X] T058 รัน test ใน `server/` (`npm test`) และใน `client/` (`npm test`) ให้ผ่านทั้งหมด (quickstart.md "ทดสอบอัตโนมัติ")
- [X] T059 เปิดทุกหน้าที่ฟีเจอร์นี้แก้ที่ความกว้าง 360px ทั้งโหมด light และ dark ตามด่านตรวจของ constitution (DevTools → Rendering → `prefers-color-scheme`) ได้แก่ `#/`, `#/check` และหน้า "ไม่พบหน้านี้" เช่น `#/xyz` (มีแถบบัญชีจาก T031), `#/admin` และ `#/admin/closed-dates` (มีลิงก์ "บัญชีนักศึกษา" จาก T054) และทุกหน้าใหม่ใน `client/src/pages/` รวมแถบบัญชีใน `client/src/components/AccountBar.jsx` ของบัญชีที่ชื่อยาว 100 ตัวอักษร แล้วตรวจว่าไม่มีแถบเลื่อนแนวนอน แถบบัญชีไม่ล้น ปุ่มและช่องกรอกรวมปุ่มแสดงรหัสผ่านมีพื้นที่กดอย่างน้อย 44×44px และข้อความเป็นภาษาไทยทั้งหมด (FR-030, SC-009, quickstart.md Q16)
- [X] T060 ทำสถานการณ์ Q1–Q16 และ Q18 ใน `specs/002-student-accounts/quickstart.md` กับ CAMPP ทั้งแบบ dev และแบบใช้งานจริง (`cd client && npm run build` แล้ว `cd server && npm start` และเปิด http://localhost:3001) โดย Q18 ทำเฉพาะแบบ dev แล้วบันทึกผล พร้อมเวลาที่ใช้ใน Q1, Q2 และ Q11 เทียบกับ SC-001, SC-002 และ SC-008 และเวลาตอบของ POST /api/auth/register, POST /api/auth/login, POST /api/auth/reset-password และ POST /api/me/password ในแบบใช้งานจริงจาก DevTools → Network เทียบกับเป้า 1 วินาทีใน Performance Goals ของ plan.md ยกเว้นขั้นที่อยู่ใน T061
- [ ] T061 (ผู้ใช้ทำ) ทำขั้นใน `specs/002-student-accounts/quickstart.md` ที่ต้องเข้า CAMPP หรือใช้มือถือจริง: รัน SQL ของ Q2 (ทำให้ session หมดอายุ), Q3 (ตรวจบัญชีซ้ำ) และ Q14 (ตรวจ `password_hash`) ใน Adminer กับ `borrow_db`, ทำ Q1 บนมือถือจริงจนเห็นรหัสการยืมภายใน 3 นาที (SC-001) และเปิดหน้าต่าง private ตาม Q10 แล้วแจ้งผลเพื่อบันทึกใน T060

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: เริ่มได้ทันที และ T002 ทำพร้อม T001 ได้
- **Foundational (Phase 2)**: ต้องเสร็จ Setup ก่อน เพราะ T009 ใช้ไฟล์จาก T002 และต้องเสร็จก่อนทุก user story ส่วน T004 ต้องเสร็จก่อนรัน server กับ `borrow_db` แต่ไม่จำเป็นต่อ `npm test`
- **US1 (Phase 3)**: เริ่มได้หลัง Foundational
- **US2 (Phase 4)**: หลัง US1 เพราะ `book()` สร้างบัญชีผ่าน POST /api/auth/register (T025) และขั้นยืนยันการจองพาไปหน้าเข้าสู่ระบบกับหน้าสมัคร (T028–T029)
- **US3 (Phase 5)**: หลัง US2 เพราะ test ใช้ `book()` ที่เข้าสู่ระบบเอง และ T045 แก้ `BookingPage.jsx` ต่อจาก T039
- **US4 (Phase 6)**: หลัง US2 เพราะ test การลบบัญชีระหว่างจองใช้การจองผ่านบัญชี และ T054 แก้ `LoginPage.jsx` ต่อจาก T028 ส่วนหน้าที่ T052 พาไปหลังตั้งรหัสผ่านใหม่คือ `#/my-loans` ซึ่งสร้างใน T044 (US3) ถ้าทำ US4 ก่อน US3 ให้ T052 พาไป `#/` ไปก่อน แล้วเปลี่ยนเป็น `#/my-loans` ตอนทำ T044
- **Polish (Phase 7)**: หลังทุก story ที่ต้องการส่งมอบ

### User Story Dependencies

```text
Setup → Foundational → US1 (MVP) → US2 ─┬─→ US3
                                        └─→ US4
```

### Within Each User Story

- เขียน test ก่อน และต้องเห็นว่า fail ก่อนเขียนโค้ด
- `shared/` ก่อน service, service ก่อน route และ route ก่อนหน้าเว็บ
- T036–T038 ต้องทำต่อเนื่องกันก่อนรัน test ของ server
- งานที่แก้ไฟล์เดียวกันต้องทำตามลำดับ:
  - `shared/validation.js`: T008 → T036
  - `shared/test/validation.test.js`: T007 → T033
  - `server/test/helpers.js`: T016 → T034
  - `server/test/auth-password.test.js`: T023 → T047
  - `server/src/services/accounts.js`: T024 → T048
  - `server/src/services/loans.js`: T037 → T041 → T049
  - `server/src/routes/auth.js`: T015 → T025 → T051
  - `server/src/routes/me.js`: T015 → T026 → T042
  - `client/src/App.jsx`: T020 → T031 → T044 → T054
  - `client/src/pages/BookingPage.jsx`: T039 → T045
  - `client/src/pages/LoginPage.jsx`: T028 → T054
  - `client/src/pages/ChangePasswordPage.jsx`: T030 → T044
  - `client/src/components/AccountBar.jsx`: T027 → T044
- จบแต่ละ story ที่ checkpoint ก่อนไป story ถัดไป

### Parallel Opportunities

- Setup: T002 ทำพร้อม T001
- Foundational: T005–T007, T010–T013 และ T017–T018
- US1: test T021–T023 แล้วต่อด้วยหน้าเว็บ T027–T030 พร้อมกับฝั่ง server T024–T026
- US2: test T032–T033 และหน้าเว็บ T039 ทำพร้อมกับ T034–T038
- US3: หลัง T040 ทำ T043 พร้อมกับ T041–T042
- US4: test T046–T047, T049 พร้อมกับ T048 และหน้าเว็บ T052–T053
- หลัง US2 เสร็จ ทำ US3 กับ US4 พร้อมกันได้ แต่ไฟล์ที่แก้ร่วมกัน คือ `server/src/services/loans.js` (T041 กับ T049) และ `client/src/App.jsx` (T044 กับ T054) ต้องทำทีละงาน และหน้าที่ T052 พาไปขึ้นกับ T044 (ดู Phase Dependencies)
- Polish: T055–T056

---

## Parallel Example: User Story 1

```bash
# test ของ US1 พร้อมกัน
Task: "T021 server/test/auth-register.test.js"
Task: "T022 server/test/auth-login.test.js"
Task: "T023 server/test/auth-password.test.js (ส่วนเปลี่ยนรหัสผ่าน)"

# หน้าเว็บทำพร้อมกับ server (T024 → T025 → T026)
Task: "T027 client/src/components/AccountBar.jsx"
Task: "T028 client/src/pages/LoginPage.jsx"
Task: "T029 client/src/pages/RegisterPage.jsx"
Task: "T030 client/src/pages/ChangePasswordPage.jsx"
```

## Parallel Example: User Story 2

```bash
Task: "T032 server/test/account-bookings.test.js"
Task: "T033 shared/test/validation.test.js"

# หน้าเว็บทำพร้อมกับ T034 → T035 → T036 → T037 → T038
Task: "T039 client/src/pages/BookingPage.jsx"
```

## Parallel Example: User Story 3 และ User Story 4

```bash
# US3
Task: "T040 server/test/me-loans.test.js"
Task: "T043 client/src/pages/MyLoansPage.jsx"

# US4 (ทำพร้อม US3 ได้หลัง US2 เสร็จ)
Task: "T046 server/test/admin-accounts.test.js"
Task: "T047 server/test/auth-password.test.js (ส่วนตั้งรหัสผ่านใหม่)"
Task: "T052 client/src/pages/ResetPasswordPage.jsx"
Task: "T053 client/src/pages/AdminAccountsPage.jsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. ทำ Phase 1 Setup (T002 สร้างรายการรหัสผ่าน)
2. ทำ Phase 2 Foundational (ผู้ใช้รัน schema กับ CAMPP ที่ T004 ก่อนเปิด server กับ `borrow_db`)
3. ทำ Phase 3 US1
4. **หยุดตรวจ**: test ของ US1 และของ 001 ผ่าน และ quickstart.md ได้ผลตามที่คาดในส่วนที่ checkpoint ของ Phase 3 ระบุ
5. demo การสมัคร เข้าสู่ระบบ และออกจากระบบได้ ส่วนการจองยังเป็นแบบ 001

ถ้าจะให้นักศึกษาใช้จริง ต้องส่งมอบ US1 คู่กับ US2 เพราะการบังคับเข้าสู่ระบบก่อนจองอยู่ใน US2

### Incremental Delivery

1. Setup + Foundational → พื้นฐานพร้อม
2. US1 → ทดสอบ → demo ระบบบัญชี (MVP)
3. US2 → ทดสอบ → เปิดใช้จริงครั้งแรก การจองต้องเข้าสู่ระบบ
4. US3 และ US4 (ทำพร้อมกันได้) → ทดสอบ → ส่งมอบ ควรตามมาเร็ว เพราะก่อนมี US4 นักศึกษาที่ลืมรหัสผ่านจะจองไม่ได้
5. Polish → ผ่านด่านตรวจของ constitution แล้วปิดงาน

---

## Notes

- [P] คืองานที่แก้คนละไฟล์และไม่รองานที่ยังไม่เสร็จ
- [Story] โยงงานกับ user story ใน spec.md
- งานที่มี "(ผู้ใช้ทำ)" ต้องให้ผู้ใช้ทำเอง เพราะต้องเข้า CAMPP หรือใช้มือถือจริง
- ฟีเจอร์นี้ไม่มีค่าลับใหม่ ค่าลับเดิมอยู่ใน `server/.env.local` เท่านั้น ห้ามเขียนลงโค้ด test เอกสาร หรือ log และค่า scrypt ของ test ส่งผ่าน `createApp` ไม่ใช่ตัวแปร env
- ห้าม log รหัสผ่าน รหัสตั้งรหัสผ่านใหม่ token หรือ body ของคำขอ และหน้าเว็บห้ามใช้ `localStorage` หรือ `sessionStorage` (FR-005)
- endpoint ที่ต้องเข้าสู่ระบบตรวจ session ก่อนตรวจข้อมูล (401 ก่อน 400) ส่วน endpoint ที่มีตัวนับทำตามลำดับ ตรวจข้อมูล → ดูว่าต้องรอหรือไม่ → ตรวจรหัสผ่านหรือรหัส และไม่ล้างตัวนับเมื่อสำเร็จ (research R3)
- ตัวนับอยู่ในหน่วยความจำของ app และ `RESTART IDENTITY` ทำให้ id ของบัญชีซ้ำกันข้าม test จึงให้ test ที่ทำให้ต้องรอใช้อีเมลหรือ IP ที่ไม่ซ้ำ หรือเรียก `restartApp()`
- test ที่จำลองการหมดอายุต้องเลื่อน `created_at` ไปพร้อม `expires_at` เพราะมี CHECK `expires_at > created_at` (data-model.md "ข้อควรรู้")
- `validateLogin`, `validateAccountQuery` และ `validateAccountId` อยู่ใน `shared/validation.js` (T008) ไม่ใช่ `shared/accountValidation.js` เพราะหน้าเข้าสู่ระบบและหน้าบัญชีนักศึกษาไม่ได้โหลดแบบ lazy ถ้า import จาก `accountValidation.js` รายการรหัสผ่านจะติดไปใน bundle หลักซึ่งขัด research R5 ส่วน `accountValidation.js` มีเฉพาะตัวตรวจที่ใช้รายการ และ T057 เป็นตัวยืนยัน
- ลิงก์ที่ชี้ไปหน้าของ story ถัดไปเพิ่มใน story ที่สร้างหน้านั้น (T044, T045 และ T054) เมื่อหยุดที่ checkpoint จึงไม่มีลิงก์ไปหน้าที่ยังไม่มี
- SC-011 (ทดลองกับนักศึกษา 5 คนตาม quickstart.md Q17) วัดหลังส่งมอบ จึงไม่มีงานในรายการนี้
- plan.md เสนอให้เพิ่มข้อกำหนดรหัสผ่านของผู้ใช้ใน constitution เป็นเวอร์ชัน 1.1.0 เรื่องนี้ผู้ใช้ตัดสินใจเองผ่าน `/speckit-constitution` จึงไม่มีงานในรายการนี้
- ติ๊ก `[X]` เมื่องานเสร็จ และหยุดตรวจที่ checkpoint ของแต่ละ story

---

## Phase 8: Convergence

- [X] T062 CRITICAL (ผู้ใช้ทำ) ลบบรรทัด `PGPASSWORD` และ `ADMIN_PASSWORD` ออกจาก `server/.env` ให้ไฟล์นี้เหลือเฉพาะค่าที่ไม่ลับ (`PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` และ `PORT`) เพราะ `.gitignore` ที่ root และใน `server/` กันเฉพาะ `.env.local` ค่าลับใน `.env` จึงจะถูก commit ไปด้วย ซึ่งขัดกับ Notes ข้างบนที่ว่าค่าลับเดิมอยู่ใน `server/.env.local` เท่านั้น ทั้งสองค่ามีอยู่ใน `server/.env.local` แล้ว และ `loadEnv()` ใน `server/src/env.js` ให้ค่าใน `.env.local` ทับค่าใน `.env` ค่าที่ server ใช้จึงไม่เปลี่ยน ระหว่างแก้ห้ามคัดลอกค่าลงโค้ด เอกสาร หรือ log จากนั้นรัน `cd server && npm test` ให้ผ่าน (CAMPP ต้องเปิดอยู่) per Constitution IV (contradicts)
