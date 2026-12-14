# Implementation Plan: ระบบยืมอุปกรณ์ห้องปฏิบัติการ

**Branch**: `001-lab-equipment-loans` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-lab-equipment-loans/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

เว็บให้นักศึกษาจองยืมอุปกรณ์ 15 ชิ้น (4 ประเภท) ครั้งละ 1–5 วันทำการ ระบบเลือกชิ้นที่ว่างครบทุกวันให้เอง
ส่วนเจ้าหน้าที่ใช้หน้าเจ้าหน้าที่ที่เข้าด้วยรหัสผ่านเดียว เพื่อส่งมอบ รับคืน ยกเลิก เปลี่ยนชิ้น และกำหนดวันปิดทำการ

แนวทางเทคนิค:
- **ภาษาและเฟรมเวิร์ก:** React 19 + Vite สำหรับหน้าเว็บ และ Express 5 สำหรับ API เขียนด้วย JavaScript ทั้งหมด
- **ฐานข้อมูล:** MySQL 8.4 ของ CAMPP ต่อผ่าน pool ของ `mysql2` (เดิมเป็น PostgreSQL ผ่าน `pg` ย้ายเมื่อ 2026-12-14 ตาม research R15)
- **กันยืมซ้อนที่ฐานข้อมูล:** ตาราง `loan_days` เก็บหนึ่งแถวต่อวันตามปฏิทิน และมี UNIQUE (equipment_id, loan_date)
  การจองไล่ลองทีละชิ้นใน transaction ถ้าไม่เหลือชิ้นว่างตอบ 409
- **กฎตรวจข้อมูล:** อยู่ใน `shared/` ชุดเดียว ใช้ทั้งหน้าเว็บและ API
- **หน้าตา:** Tailwind 4 กับ token สี 8 ตัวโทน teal ใน `globals.css` ที่สลับ light/dark ตามการตั้งค่าเครื่อง

## Technical Context

**Language/Version**: JavaScript (ES2023, ESM) — Node.js 24 (ขั้นต่ำ 20.12 เพราะใช้ `util.parseEnv`), React 19 (JSX)

**Primary Dependencies**:
- client: React 19, Vite 8, Tailwind CSS 4 + `@tailwindcss/vite` (มีอยู่แล้ว ไม่เพิ่ม)
- server: Express 5 และ `mysql2` 3 (เพิ่มใหม่ แทน `pg` 8 ตั้งแต่ 2026-12-14) โดยถอด `cors` และ `dotenv` ออก

**Storage**: MySQL 8.4 ใน CAMPP (127.0.0.1:3307, user `root`, ฐานข้อมูล `borrow_db`) โครงสร้างและข้อมูลตั้งต้นอยู่ใน `server/db/schema.sql`
ซึ่ง `npm run db:setup` สร้างให้ (research R15)

**Testing**: `node:test` + `fetch` ในตัว Node
- integration test ของ API รันกับฐาน `borrow_test` ซึ่งแยกจาก `borrow_db` และ helper สร้างให้เอง (research R14)
- unit test ของ `shared/`
- test contrast ของ `globals.css`

**Target Platform**: เบราว์เซอร์มือถือ (iOS Safari, Android Chrome) กว้างตั้งแต่ 360px และเบราว์เซอร์เดสก์ท็อปสำหรับเจ้าหน้าที่
server เป็น Node process เดียว (dev บน Windows)

**Project Type**: web application (client + server + shared)

**Performance Goals**: เห็นจำนวนชิ้นว่างภายใน 2 วินาที (SC-002) และ API ทั่วไปตอบภายใน 300 ms บนเครื่อง dev

**Constraints**:
- ห้ามยืมซ้อนแม้ส่งคำขอพร้อมกัน และต้องกันที่ฐานข้อมูล
- วันที่ทั้งหมดใช้เวลา Asia/Bangkok
- ข้อความบนหน้าเว็บเป็นภาษาไทยทั้งหมด และใช้งานได้ที่จอกว้าง 360px
- light/dark ใช้สีจาก token เท่านั้น
- dependency น้อยที่สุด และค่าลับอยู่ใน `.env.local` เท่านั้น

**Scale/Scope**: อุปกรณ์ 15 ชิ้น 4 ประเภท, ผู้ใช้หลักร้อยคนต่อภาคเรียน, การยืมไม่เกินหลักพันรายการต่อปี และห้องปฏิบัติการเดียว

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| หลักการ | วิธีที่แผนนี้ทำตาม | ผล |
|---|---|---|
| I. ความถูกต้องของการยืม | `loan_days` เก็บหนึ่งแถวต่อวันตามปฏิทิน รวมวันหยุดที่อยู่ระหว่างกลาง และมี UNIQUE (equipment_id, loan_date) วันเก็บเป็นชนิด `date` และ "วันนี้" ใช้เวลา Asia/Bangkok ถ้าชนกันตอบ 409 พร้อมข้อความไทย ไม่ตอบ 500 การยกเลิก การคืนก่อนกำหนด และการเปลี่ยนชิ้น ทำโดยลบหรือย้ายแถว ไม่ได้ผ่อน constraint | ผ่าน |
| II. ตรวจข้อมูลทุกช่อง | กฎชุดเดียวใน `shared/validation.js` ใช้ทั้งหน้าเว็บและ API ข้อมูลผิดตอบ 400 พร้อมข้อความไทยรายช่องโดยไม่เขียนฐานข้อมูล การยกเลิกการจองที่ไม่มีคนมารับ (FR-036) จึงรันหลังตรวจข้อมูลผ่านแล้วเท่านั้น API หยิบเฉพาะช่องที่รู้จัก และมี CHECK ในฐานข้อมูลอีกชั้น | ผ่าน |
| III. JavaScript + dependency น้อยที่สุด | เป็น JavaScript ล้วน เพิ่ม `mysql2` (เหตุผลอยู่ใน Complexity Tracking) และถอด `cors` กับ `dotenv` ใช้ของในตัว ได้แก่ `node:test`, `fetch`, `Intl`, `crypto` และ `util.parseEnv` | ผ่าน |
| IV. ค่าลับอยู่ใน `.env.local` | DB_PASSWORD และ ADMIN_PASSWORD อยู่ใน `server/.env.local` ซึ่งอยู่ใน .gitignore ค่าที่ไม่ลับอยู่ใน `server/.env` มี `.env.example` ไม่มีค่าสำรองในโค้ด ถ้าขาดตัวแปร server จะไม่เริ่มและแจ้งชื่อตัวแปรที่ขาด ฝั่ง client ไม่มีตัวแปร `VITE_` | ผ่าน |
| V. มือถือ + ภาษาไทย | ออกแบบโดยเริ่มจากจอ 360px ปุ่มและช่องกรอกมีพื้นที่กดอย่างน้อย 44×44px ใช้ `lang="th"` และข้อความกับข้อผิดพลาดทั้งหมดเป็นภาษาไทย รวมถึงที่มาจาก API | ผ่าน |
| VI. Light/Dark ด้วย token | token อยู่ใน `client/src/globals.css` ไฟล์เดียว และมีค่าทั้งสองโหมดผ่าน `prefers-color-scheme` map เข้า Tailwind ด้วย `@theme inline` และปิด palette กับเงาเริ่มต้น ใน component ไม่มีสีตายตัวและไม่มี `dark:` ไอคอน SVG ใช้ `currentColor` และมี test ตรวจ contrast อย่างน้อย 4.5:1 | ผ่าน |
| ข้อกำหนดเทคโนโลยีและความปลอดภัย | SQL ใช้ parameterized query ของ `mysql2` (prepared statement ฝั่ง server) เท่านั้น ตรวจสิทธิ์เจ้าหน้าที่ที่ server ทุก request ผ่าน session cookie แบบ httpOnly และไม่เก็บรหัสผ่านไว้ในเบราว์เซอร์ | ผ่าน |
| ด่านตรวจคุณภาพ | มี test ยืมซ้ำ (409) และส่งพร้อมกัน (สำเร็จ 1) ทุก endpoint ที่รับข้อมูลมี test 400 และตรวจด้วยมือที่จอ 360px ทั้งสองโหมด พร้อมค้นหาสีตายตัวและค่าลับ (ดู [quickstart.md](./quickstart.md)) | ผ่าน |

**ผลก่อน Phase 0**: ผ่านทุกข้อ ไม่มีข้อ "ต้อง" หรือ "ห้าม" ที่ต้องขอยกเว้น

**ผลหลัง Phase 1**: ตรวจซ้ำกับ [data-model.md](./data-model.md), [contracts/](./contracts/) และ [quickstart.md](./quickstart.md) แล้วยังผ่านทุกข้อ
schema และ constraint หลักผ่านการทดสอบบน PostgreSQL 18.4 แล้ว (ดู [research.md](./research.md) ข้อ R3)
และหลังย้ายไป MySQL 8.4 ผ่านการทดสอบอีกครั้ง (ข้อ R15)

**หมายเหตุ:** constitution ข้อ VI เขียนในวงเล็บว่าไฟล์ token "ปัจจุบันคือ `client/src/index.css`" แต่แผนนี้ย้ายไปไว้ที่
`client/src/globals.css` ตามที่ผู้ใช้กำหนด กติกาที่ให้มีไฟล์กลางไฟล์เดียวยังเป็นจริง แต่ควรแก้ถ้อยคำใน constitution เป็นเวอร์ชัน 1.0.1

## Project Structure

### Documentation (this feature)

```text
specs/001-lab-equipment-loans/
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

```text
client/
├── index.html                 # lang="th", ชื่อหน้าไทย, meta color-scheme
├── vite.config.js             # react + tailwind, proxy /api → :3001 (xfwd), server.fs.allow ['..']
├── package.json               # เพิ่ม script "test"
├── src/
│   ├── main.jsx
│   ├── App.jsx                # hash router + layout
│   ├── globals.css            # token สีทั้งหมด + @theme inline (แทน index.css และ App.css)
│   ├── api.js                 # fetch wrapper และรูปแบบ error
│   ├── format.js              # วันที่แบบไทย (th-TH, พ.ศ.) และรหัสการยืม XXXX-XXXX
│   ├── pages/
│   │   ├── BookingPage.jsx           # US1
│   │   ├── CheckPage.jsx             # US3
│   │   ├── AdminLoginPage.jsx        # US2
│   │   ├── AdminDayPage.jsx          # US2
│   │   └── AdminClosedDatesPage.jsx  # US4
│   └── components/            # Card, Button, Field, DayPicker, StatusBadge, ConfirmDialog, Icon
└── tests/
    └── contrast.test.js       # อ่าน globals.css แล้วตรวจ contrast

server/
├── package.json               # "type": "module", deps: express, mysql2, scripts: start, dev, db:setup, test
├── .env                       # ค่าไม่ลับ: DB_HOST, DB_PORT, DB_USER, DB_NAME, PORT
├── .env.local                 # ค่าลับ (gitignore): DB_PASSWORD, ADMIN_PASSWORD
├── .env.example               # ชื่อตัวแปรทั้งหมด ไม่มีค่าจริง
├── .gitignore
├── db/
│   └── schema.sql             # ตาราง + index + ข้อมูลตั้งต้นของ MySQL 8.4 (รันซ้ำได้)
├── scripts/
│   └── setup-db.js            # npm run db:setup: สร้างฐานตาม DB_NAME แล้วรัน schema.sql
├── src/
│   ├── index.js               # โหลด env → ตรวจ → sweep → listen
│   ├── env.js                 # อ่าน .env/.env.local ด้วย util.parseEnv และตรวจตัวแปรที่ต้องมี
│   ├── db.js                  # pool ของ mysql2, DATE เป็นข้อความ, transaction ที่ลองใหม่เมื่อ deadlock, อ่าน error ค่าซ้ำ/FK
│   ├── schema.js              # สร้างฐานแล้วรัน schema.sql (ใช้โดย db:setup และ test)
│   ├── app.js                 # express app, routes, static (prod), error handler
│   ├── clock.js               # วันนี้ตาม Asia/Bangkok (test override ได้)
│   ├── errors.js              # HttpError และการแปลง error ของฐานข้อมูล
│   ├── sessions.js            # session เจ้าหน้าที่ในหน่วยความจำ
│   ├── middleware/            # adminAuth.js, throttle.js, sweep.js
│   ├── routes/                # public.js, admin.js
│   └── services/              # loans.js, availability.js, closedDates.js
└── test/                      # *.test.js (node:test)

shared/
├── package.json               # { "type": "module" }
├── dates.js                   # วันนี้ (Bangkok), วันทำการ, การนับวันทำการ, ช่วงวัน
├── validation.js              # ตรวจข้อมูลการจอง/รหัสการยืม/วันปิด → ข้อความไทยรายช่อง
├── messages.js                # ข้อความไทยที่ใช้ร่วมกัน
└── test/

.gitignore                     # node_modules, dist, .env.local, *.local
```

**Structure Decision**: เป็น web application สามส่วน ได้แก่ `client/` (React), `server/` (Express) และ `shared/`
(กฎที่ใช้ร่วมกัน เพื่อให้กฎสองฝั่งตรงกันตามหลักการ II) `client/` และ `server/` เป็นโฟลเดอร์ที่มีอยู่แล้ว ส่วน `shared/` เพิ่มใหม่
ไฟล์ starter ของ Vite (`index.css`, `App.css`, `assets/`) จะถูกลบออกตอน implement

## Requirement Coverage

| ข้อกำหนด | ออกแบบไว้ที่ |
|---|---|
| FR-001 อุปกรณ์ 4 ประเภท 15 ชิ้น | data-model: `equipment_types`, `equipment` และ seed |
| FR-002–004 วันทำการ, 1–5 วัน, จองล่วงหน้า 14 วัน, เวลาไทย | `shared/dates.js`, `shared/validation.js`; data-model: CHECK วันจันทร์–ศุกร์; research R5 |
| FR-005, FR-010 ห้ามครอบครองซ้อนแม้ส่งพร้อมกัน | data-model: UNIQUE ของ `loan_days`; research R2; contracts: POST /api/loans |
| FR-006–009, FR-011 เลือก ดูจำนวนว่าง จอง และเลือกชิ้นให้ | contracts: GET /api/availability, POST /api/loans; ui-routes: `#/` |
| FR-012, FR-037 ประเภทละ 1 และงดจองระหว่างค้างคืน | data-model: partial unique index; contracts: 409 ACTIVE_LOAN_SAME_TYPE และ OVERDUE_LOAN |
| FR-013–015, FR-038 รหัสการยืม, กดซ้ำ, ปุ่มจองต่อ | research R7–R8; data-model: `request_id`; ui-routes: หน้าจองสำเร็จ |
| FR-016–019, FR-036 ดูหรือยกเลิกด้วยรหัส, ชะลอการลอง, ยกเลิกเมื่อไม่มารับ | contracts: GET/POST /api/loans/:code; research R4 และ R10 |
| FR-020–030, FR-039 หน้าเจ้าหน้าที่ | contracts: /api/admin/*; ui-routes: `#/admin*`; research R9 |
| FR-031–035 ภาษาไทย, 360px, light/dark, ตรวจข้อมูล, ข้อมูลส่วนตัว | ui-routes; research R11–R13; contracts: รูปแบบ error และการปิดบังข้อมูล |
| SC-001–011 | [quickstart.md](./quickstart.md) (สถานการณ์ตรวจสอบ) |

## Complexity Tracking

| รายการ | เหตุผลที่ต้องมี | ทางเลือกที่ง่ายกว่าแต่ไม่พอ เพราะ |
|---|---|---|
| dependency ใหม่ `mysql2` (server) แทน `pg` | ต้องเชื่อมต่อ MySQL ตามที่ผู้ใช้กำหนด (2026-12-14) และต้องมี pool กับ parameterized query แบบ prepared statement | Node ไม่มี client ของ MySQL ในตัว การเขียน wire protocol เองยาวและเสี่ยงเกินไป ส่วนแพ็กเกจ `mysql` ไม่มี prepared statement ฝั่ง server (research R15) |
| โฟลเดอร์ `shared/` เพิ่มจาก client/server | กฎตรวจข้อมูลและการนับวันทำการต้องตรงกันทั้งสองฝั่ง (หลักการ II) | ถ้าเขียนกฎซ้ำสองที่ กฎจะเพี้ยนจากกันได้โดยไม่มีใครเห็น |
