# Research: ระบบยืมอุปกรณ์ห้องปฏิบัติการ

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-12-06

Technical Context ใน plan.md ไม่มีข้อ NEEDS CLARIFICATION เหลือ เอกสารนี้บันทึกการตัดสินใจทางเทคนิคแต่ละเรื่อง
ในรูป Decision / Rationale / Alternatives considered

## R1. หน้าเว็บกับ API อยู่ origin เดียวกัน

- **Decision**: ช่วงพัฒนา Vite (พอร์ต 5173) ส่งต่อ `/api` ไปที่ Express (พอร์ต 3001) ผ่าน `server.proxy` โดยเปิด `xfwd: true`
  ตอนใช้งานจริง Express เสิร์ฟทั้ง `client/dist` และ `/api` จาก origin เดียวกัน จึงถอด `cors` ออก
- **Rationale**: ไม่ต้องตั้ง CORS ทำให้ cookie ของเจ้าหน้าที่ใช้ `SameSite=Strict` ได้ ลดช่องทาง CSRF
  และลด dependency ตามหลักการ III อีกทั้งฝั่ง client ไม่ต้องมีตัวแปร env เลย (ไม่มี `VITE_`)
- **Alternatives considered**: เปิด CORS ข้ามพอร์ต ซึ่งต้องใช้แพ็กเกจ `cors` และต้องยอมให้ส่ง cookie ข้าม origin

## R2. กันยืมซ้อนด้วย `loan_days` และการเลือกชิ้นให้อัตโนมัติ

- **Decision**:
  - `loan_days` เก็บหนึ่งแถวต่อ (การยืม, วันตามปฏิทิน) ตั้งแต่วันรับถึงวันคืน รวมเสาร์–อาทิตย์และวันปิดที่อยู่ระหว่างกลาง
  - มี `UNIQUE (equipment_id, loan_date)` ชื่อ `loan_days_one_loan_per_item_per_day`
  - การจองทำใน transaction เดียวที่ระดับ READ COMMITTED ขั้นตอนเต็มอยู่ใน [data-model.md](./data-model.md) หัวข้อ "การจอง"
    1. หาชิ้นของประเภทนั้นที่ไม่มีแถวใน `loan_days` ในช่วงที่เลือก แล้วเรียงชิ้นที่ไม่มีการยืมเกินกำหนดค้างอยู่ไว้ก่อน ตามด้วยรหัสครุภัณฑ์
    2. ลองทีละชิ้นด้วย `SAVEPOINT` ถ้าการ INSERT แถวรายวันชนค่าซ้ำ (MySQL error 1062) ของ key นี้ ให้ `ROLLBACK TO SAVEPOINT` แล้วลองชิ้นถัดไป
    3. ถ้าลองครบทุกชิ้นแล้วไม่สำเร็จ ตอบ 409 `NO_AVAILABILITY` พร้อมจำนวนว่างล่าสุด
- **Rationale**:
  - UNIQUE ถูกต้องเสมอแม้มีคำขอพร้อมกัน จึงเป็นด่านสุดท้ายตามหลักการ I ส่วนการเช็กด้วย NOT EXISTS ใช้แค่เลือกชิ้นล่วงหน้า
  - การไล่ลองชิ้นถัดไปทำให้คำขอที่ชนกันได้ชิ้นอื่นแทนที่จะล้มเหลว (FR-010, SC-004)
  - การเก็บทุกวันตามปฏิทินทำให้ถ้าเจ้าหน้าที่ลบวันปิดทีหลัง วันนั้นก็ยังเป็นของการยืมเดิม (Edge Case ใน spec)
- **Alternatives considered**:
  - เก็บเป็นช่วงวันแบบ `daterange` + `EXCLUDE USING gist` ของ PostgreSQL: MySQL ไม่มีความสามารถนี้ และไม่ตรงกับแนวทาง UNIQUE ที่ผู้ใช้และ constitution กำหนด
  - ใช้ `SELECT … FOR UPDATE` หรือ advisory lock เป็นด่านเดียว: ถ้าโค้ดลืมล็อกก็จองซ้อนได้ และ constitution ห้ามให้โค้ดเป็นด่านเดียว
  - เก็บเฉพาะวันทำการ: ถ้าเจ้าหน้าที่ลบวันปิดทีหลัง จะเปิดช่องให้จองซ้อน

## R3. ผลทดสอบ schema กับ PostgreSQL จริง (ประวัติ)

> ตั้งแต่ 2026-12-14 ระบบใช้ MySQL 8.4 แทน PostgreSQL ผลทดสอบ schema ปัจจุบันอยู่ใน R15 ท้ายเอกสารนี้
> ข้อนี้เก็บไว้เป็นประวัติของ schema รุ่นแรก

- **Decision**: ใช้ DDL ใน [data-model.md](./data-model.md) เป็น `server/db/schema.sql` ตามที่เขียนไว้
- **Rationale**: วันที่ 2026-12-06 ทดสอบบน PostgreSQL 18.4 ด้วย instance ชั่วคราวที่สร้างด้วย initdb ในโฟลเดอร์ scratchpad แล้วลบทิ้ง
  โดยไม่ได้แตะฐานข้อมูลของ CAMPP
  - รัน schema ซ้ำ 2 รอบไม่มี error และยังได้ 4 ประเภท 15 ชิ้นเท่าเดิม
  - ผ่านการตรวจพฤติกรรม 15 ข้อ:
    - วันที่ซ้อนกันถูกปฏิเสธ และลองชิ้นถัดไปได้
    - เปลี่ยนชิ้นไปวันที่มีคนใช้อยู่ถูกปฏิเสธ และแถวเดิมไม่เปลี่ยน
    - การเปลี่ยนชิ้นไหลไปถึง `loan_days` เอง แต่เปลี่ยนข้ามประเภทถูกปฏิเสธ
    - กติกาประเภทละ 1 รายการทำงาน และจองประเภทอื่นได้
    - วันเสาร์ถูกปฏิเสธ และการยกเลิกต้องมีเหตุผล
    - sweep ยกเลิกรายการที่ไม่มารับและคืนวันให้ หลังยกเลิกแล้วจองประเภทเดิมได้อีก
    - `request_id` ซ้ำถูกปฏิเสธ
    - วันปิดที่เป็นเสาร์–อาทิตย์ถูกปฏิเสธ ส่วนวันธรรมดาเพิ่มได้
    - รหัสการยืมต้องอยู่ในชุดตัวอักษรที่กำหนด
- **ข้อจำกัด**: ยังไม่ได้รันกับ PostgreSQL ของ CAMPP เพราะ user `root` ต้องใช้รหัสผ่าน แต่ทุกคุณสมบัติที่ใช้มีมาตั้งแต่ PostgreSQL 10
  และจะยืนยันอีกครั้งตอนรัน schema จริงตาม [quickstart.md](./quickstart.md)

## R4. ยกเลิกเมื่อไม่มารับ (FR-036) โดยไม่ใช้ scheduler

- **Decision**: ฟังก์ชัน `sweepNoShows(pool, today)` ตามหัวข้อ "ยกเลิกเมื่อไม่มารับ" ใน [data-model.md](./data-model.md)
  - ถามแบบไม่ล็อกก่อนว่ามีการยืมที่ยังเป็น `booked` และวันรับอยู่ก่อนวันนี้หรือไม่ กรณีปกติที่ไม่มีจึงไม่ต้องเปิด transaction
  - ถ้ามี จะล็อกรายการเหล่านั้นด้วย `SELECT … FOR UPDATE` ใน transaction แล้วเปลี่ยนเป็น `cancelled` ด้วยเหตุผล `no_show`
    และ DELETE แถว `loan_days` ของรายการเหล่านั้น (MySQL ไม่มี `UPDATE … RETURNING` จึงทำในคำสั่งเดียวแบบเดิมไม่ได้ ดู R15)
  - รันตอน server เริ่ม และใน route ที่อ่านหรือเขียนข้อมูลการยืม หลังตรวจข้อมูลของ request ผ่านแล้ว คำขอที่ได้ 400 จึงไม่เขียนฐานข้อมูลตามหลักการ II
- **Rationale**:
  - เป็นคำสั่งที่รันซ้ำได้โดยไม่เกิดผลซ้ำ และให้ผลถูกต้องทันทีที่ขึ้นวันใหม่สำหรับทุกคนที่เปิดหน้าเว็บ (SC-011)
  - ถูกต้องแม้ server ปิดอยู่ตอนเที่ยงคืนหรือเครื่องหลับ
  - ข้อมูลมีน้อยมาก จึงเพิ่มเวลาเพียงราว 1 ms
- **Alternatives considered**:
  - `node-cron`: เป็น dependency เพิ่ม
  - `setTimeout` ไปเที่ยงคืน: พลาดได้ถ้าเครื่องหลับหรือ restart
  - Event Scheduler ของ MySQL: ต้องเปิด `event_scheduler` ใน CAMPP และพลาดได้ถ้า MySQL ปิดอยู่ตอนเที่ยงคืน

## R5. วันที่และเขตเวลา

- **Decision**:
  - วันที่ทุกตัวเป็นข้อความ `YYYY-MM-DD` ทั้งใน JSON, ในฐานข้อมูล (ชนิด `DATE`) และในฟังก์ชันของ `shared/dates.js`
  - "วันนี้" คำนวณด้วย `new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(now)`
  - การบวกวันและหาวันในสัปดาห์คำนวณบน UTC (`Date.UTC`, `getUTCDay`)
  - ฝั่ง server ตั้ง `dateStrings: ['DATE']` ใน pool ของ `mysql2` ให้ค่าชนิด `DATE` กลับมาเป็นข้อความ
  - คอลัมน์เวลา (`DATETIME(3)`) เก็บเวลา UTC: ทุก connection ตั้ง `time_zone = '+00:00'` และ `mysql2` ใช้ `timezone: 'Z'` (R15)
  - วันทำการคือวันจันทร์–ศุกร์ที่ไม่อยู่ใน `closed_dates`
- **Rationale**: โดยค่าเริ่มต้น `mysql2` แปลง `DATE` เป็น `Date` เวลาเที่ยงคืนตามเขตเวลาของ connection ซึ่งทำให้วันเลื่อนเมื่อแปลงเป็น JSON
  การใช้ข้อความตลอดทางตัดปัญหา timezone ออกทั้งหมด (FR-004)
- **Alternatives considered**: ใช้ไลบรารีวันที่อย่าง dayjs หรือ date-fns ซึ่งเป็น dependency ที่ไม่จำเป็น เพราะ `Intl` ทำได้อยู่แล้ว

## R6. การอ่านค่า env และค่าลับ

- **Decision**: `server/src/env.js` อ่าน `server/.env` และ `server/.env.local` ด้วย `util.parseEnv`
  - ลำดับความสำคัญคือ env ของเครื่อง > `.env.local` > `.env`
  - ตัวแปรที่ต้องมี: DB_HOST, DB_PORT, DB_USER, DB_NAME, DB_PASSWORD (ค่าว่างได้แต่ต้องมีบรรทัดนี้) และ ADMIN_PASSWORD (อย่างน้อย 8 ตัวอักษร)
    (ก่อน 2026-12-14 ใช้ชื่อ PGHOST, PGPORT, PGUSER, PGDATABASE และ PGPASSWORD ของ PostgreSQL ดู R15)
  - PORT ไม่บังคับ ค่าเริ่มต้น 3001 (ไม่ใช่ค่าลับ)
  - ถ้าขาดตัวใด server จะหยุดตั้งแต่ตอนเริ่ม และพิมพ์ชื่อตัวแปรที่ขาดโดยไม่พิมพ์ค่า
- **Rationale**:
  - ตรงตามหลักการ IV คือไม่มีค่าสำรองในโค้ด และหยุดทันทีเมื่อค่าขาด
  - ตรงตามหลักการ III เพราะ Node มีของในตัวแล้ว จึงถอด `dotenv` ได้
  - การแยกสองไฟล์ทำให้ค่าเชื่อมต่อที่ไม่ลับยังอยู่ใน `.env` ตามที่ผู้ใช้กำหนดได้
- **Alternatives considered**:
  - `dotenv`: เป็น dependency ที่ซ้ำกับของในตัว
  - `process.loadEnvFile`: ใช้ได้เหมือนกัน แต่ `parseEnv` คุมลำดับความสำคัญได้ชัดกว่า
  - ใส่ DB_PASSWORD ใน `.env`: ผิดหลักการ IV

## R7. รหัสการยืม

- **Decision**:
  - ยาว 8 ตัว จากชุด `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31 ตัว ไม่มี 0/O/1/I/L) สุ่มด้วย `crypto.randomInt`
  - เก็บแบบไม่มีขีดและบังคับรูปแบบด้วย CHECK แต่แสดงเป็น `XXXX-XXXX`
  - ตอนรับค่า ระบบแปลงเป็นตัวใหญ่และตัดช่องว่างกับขีดออกก่อน
  - ถ้าชน UNIQUE ให้สุ่มใหม่ ไม่เกิน 5 ครั้ง
- **Rationale**: มีราว 8.5 × 10¹¹ แบบ (ประมาณ 40 บิต) เมื่อรวมกับการชะลอที่ 10 ครั้งต่อ 15 นาที (FR-019) จึงเดาไม่ได้ในทางปฏิบัติ
  ขณะเดียวกันก็สั้นพอจะจด และไม่มีตัวที่สับสนกัน (FR-014)
- **Alternatives considered**:
  - UUID: ยาวเกินกว่าจะจด
  - เลขลำดับ: เดาได้
  - ใช้ตัวเล็กปน: สับสนเวลาพิมพ์บนมือถือ

## R8. กดยืนยันซ้ำและ retry (FR-015)

- **Decision**: หน้าเว็บสร้าง `requestId` แบบ UUID v4 ด้วย `crypto.getRandomValues` หนึ่งค่าต่อการจองหนึ่งครั้ง และปิดปุ่มยืนยันระหว่างส่ง
  ถ้า server พบว่ามีการยืมที่ใช้ `request_id` นี้อยู่แล้ว ไม่ว่าจะเจอตอนตรวจก่อนหรือจากค่าซ้ำของ `request_id` จะส่งการยืมเดิมกลับด้วย 200
- **Rationale**:
  - ถ้า response หายระหว่างทางแล้วนักศึกษากดใหม่ จะได้รหัสการยืมเดิม แทนที่จะโดนปฏิเสธจากกติกาประเภทละ 1
  - ใช้ `crypto.randomUUID` ไม่ได้ เพราะมือถือที่เปิดผ่าน `http://<IP เครื่อง>` ไม่ใช่ secure context
- **Alternatives considered**: พึ่งแค่กติกาประเภทละ 1 ซึ่งกันข้อมูลซ้ำได้ แต่นักศึกษาจะเห็นข้อผิดพลาดและไม่ได้รหัส

## R9. การเข้าสู่ระบบของเจ้าหน้าที่

- **Decision**:
  - เทียบรหัสผ่านด้วย `crypto.timingSafeEqual` บนค่า SHA-256 ของรหัสที่กรอกกับของ ADMIN_PASSWORD
  - ถ้าผ่าน สร้าง token สุ่ม 32 ไบต์ เก็บใน `Map` ในหน่วยความจำ แล้วส่ง cookie `admin_session` แบบ
    `HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=28800` (เพิ่ม `Secure` เมื่อเป็น HTTPS)
  - ออกจากระบบให้ลบ token ทิ้ง
  - ทุก route ใต้ `/api/admin` ยกเว้น login ต้องผ่าน middleware ตรวจ session
- **Rationale**:
  - ไม่เพิ่ม dependency และรหัสผ่านไม่เคยอยู่ในเบราว์เซอร์
  - `SameSite=Strict` รวมกับการรับเฉพาะ JSON จาก origin เดียวกัน กัน CSRF ได้
  - restart server แล้วต้องเข้าสู่ระบบใหม่ ซึ่งยอมรับได้สำหรับทีมเล็ก (Assumption ใน spec)
- **Alternatives considered**:
  - `express-session`: เป็น dependency เพิ่ม
  - JWT: ต้องมีค่าลับเพิ่ม และยกเลิก token ได้ยาก
  - เก็บรหัสผ่านใน localStorage: ผิดข้อกำหนดด้านความปลอดภัยของ constitution

## R10. ชะลอการลองผิด (FR-019, FR-021)

- **Decision**: นับในหน่วยความจำแยกตาม IP
  - รหัสผ่านเจ้าหน้าที่ผิด 5 ครั้งติดกันต้องรอ 15 นาที และตัวนับเริ่มใหม่เมื่อเข้าสำเร็จ
  - รหัสการยืมที่ไม่พบ 10 ครั้งภายใน 15 นาที นับทั้งตอนดูและตอนยกเลิก ต้องรอ 15 นาที
  - ทั้งสองกรณีตอบ 429 พร้อม `Retry-After` และข้อความไทย
  - Express ตั้ง `trust proxy` เป็น `loopback` และ Vite proxy เปิด `xfwd` เพื่อให้ `req.ip` เป็น IP จริงของเครื่องที่ใช้งานแม้ช่วงพัฒนา
- **Rationale**: ทำตามตัวเลขใน spec ได้โดยไม่เพิ่ม dependency และ server เป็น process เดียว จึงไม่ต้องมีที่เก็บกลาง
- **Alternatives considered**:
  - `express-rate-limit`: เป็น dependency เพิ่ม
  - ล็อกบัญชี: มีบัญชีเดียว จึงกลายเป็นช่องให้คนอื่นล็อกเจ้าหน้าที่ออกจากระบบได้

## R11. กฎชุดเดียวใช้สองฝั่งผ่าน `shared/` (หลักการ II)

- **Decision**:
  - `shared/` เป็น ESM (`shared/package.json` มี `"type": "module"`) และเก็บเฉพาะฟังก์ชันล้วนที่ไม่อ่านเวลาเอง แต่รับ `today` เป็นพารามิเตอร์
  - server เปลี่ยนเป็น `"type": "module"` แล้ว import แบบ relative
  - client import ผ่าน Vite โดยตั้ง `server.fs.allow: ['..']`
  - กฎใน shared ได้แก่ รูปแบบทุกช่อง ช่วงจองล่วงหน้า 14 วัน วันทำการ 1–5 วัน วันปิด และรูปแบบรหัสการยืม
  - server ตรวจเพิ่มเรื่องที่ต้องใช้ฐานข้อมูล ได้แก่ ประเภทมีอยู่จริง จำนวนว่าง กติกาประเภทละ 1 และการค้างคืน
- **Rationale**: กฎสองฝั่งตรงกันโดยโครงสร้าง ไม่ต้องคอยระวังให้เขียนเหมือนกัน และข้อความไทยมาจากแหล่งเดียว
- **Alternatives considered**:
  - เขียนกฎซ้ำสองที่: เพี้ยนจากกันได้
  - ส่งกฎจาก server ให้ client ตอน runtime: ซับซ้อนกว่า
  - ให้ server คงเป็น CommonJS แล้วพึ่ง `require(esm)`: สับสนโดยไม่จำเป็น

## R12. Theme token และ Tailwind 4

- **Decision**: `client/src/globals.css` เป็นไฟล์เดียวที่มีค่าสี
  - เริ่มด้วย `@import "tailwindcss";`
  - ปิดค่าเริ่มต้นด้วย `@theme { --color-*: initial; --shadow-*: initial; }`
  - map token ด้วย `@theme inline { --color-background: var(--background); … --shadow-card: var(--card-shadow); }`
  - ค่าจริงอยู่ใน `:root` (light) และใน `@media (prefers-color-scheme: dark) { :root { … } }` พร้อมตั้ง `color-scheme: light dark`
  - ตัวอักษรบนพื้นสีทึบใช้ `text-surface` และสีโปร่งใสใช้ opacity ของ token เช่น `bg-primary/10`
  - ค่า token:

  | token | light | dark |
  |---|---|---|
  | background | `#f3f7f7` | `#0b1517` |
  | surface | `#ffffff` | `#132225` |
  | foreground | `#102a2a` | `#e3f0ef` |
  | muted | `#4a6262` | `#9db3b2` |
  | border | `#738d8d` | `#5f7f7f` |
  | primary | `#0f766e` | `#2dd4bf` |
  | success | `#15803d` | `#4ade80` |
  | danger | `#b91c1c` | `#f87171` |

  - contrast ตาม WCAG ที่คำนวณได้:

  | คู่สี (ตัวอักษร / พื้น) | light | dark |
  |---|---|---|
  | foreground / background, surface | 14.03, 15.14 | 15.85, 14.01 |
  | muted / background, surface | 6.05, 6.53 | 8.40, 7.42 |
  | primary / background, surface | 5.07, 5.47 | 9.95, 8.79 |
  | success / surface | 5.02 | 9.39 |
  | danger / surface | 6.47 | 5.92 |
  | surface บน primary, success, danger | 5.47, 5.02, 6.47 | 8.79, 9.39, 5.92 |
  | border / surface, background (ขอบช่องกรอก เกณฑ์ 3:1) | 3.55, 3.28 | 3.76, 4.26 |

- **Rationale**:
  - ทำตามที่ผู้ใช้กำหนด (token 8 ตัวโทน teal ผ่าน `@theme`) และตามหลักการ VI
  - การปิด palette ทำให้เขียน `bg-blue-500` ไม่ได้ตั้งแต่ต้น
  - `inline` ทำให้ utility อ้างตัวแปรตรงๆ จึงสลับโหมดตาม media query ได้ถูกต้อง
  - เงามีสีอยู่ในตัว จึงต้องเป็น token ด้วย (`shadow-card`)
  - `client/tests/contrast.test.js` จะอ่านค่าจากไฟล์นี้แล้วตรวจทุกคู่ข้างบนทุกครั้ง (SC-008)
- **Alternatives considered**:
  - ใช้สี palette ของ Tailwind โดยตรง: ผิดหลักการ VI
  - เพิ่ม token `primary-foreground`: ใช้ `surface` ได้ผลเท่ากัน
  - ปุ่มสลับโหมดเอง: spec ให้ตามการตั้งค่าของเครื่อง

## R13. หน้าตาและการใช้งานบนมือถือ

- **Decision**:
  - เปลี่ยนหน้าด้วย hash route (`#/`, `#/check`, `#/admin`, `#/admin/closed-dates`) ผ่าน hook สั้นๆ ที่ฟัง `hashchange`
  - นักศึกษาเลือกวันรับและวันคืนจากปุ่มวัน (DayPicker) ในช่วง 14 วัน
    - แสดงเฉพาะวันทำการ วันปิดแสดงด้วยแต่กดไม่ได้
    - ปุ่มวันคืนจำกัดไม่เกิน 5 วันทำการนับจากวันรับ
  - เจ้าหน้าที่เลือกวันด้วย `<input type="date">`
  - วันที่แสดงด้วย `Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })` ซึ่งได้ปี พ.ศ.
  - card ใช้ `rounded-2xl bg-surface shadow-card`
  - ปุ่มและช่องกรอกมีพื้นที่กดอย่างน้อย 44×44px (ปุ่ม `min-h-11 min-w-11` ช่องกรอก `min-h-11 w-full`) และช่องกรอกใช้ตัวอักษร 16px เพื่อไม่ให้ iOS ซูม
  - ไอคอนเป็น SVG inline ที่ใช้ `currentColor`
  - ตอนใช้งานจริง Express เสิร์ฟ `client/dist` ส่วน hash route ทำให้ไม่ต้องตั้ง fallback ของ server
- **Rationale**:
  - ไม่ต้องใช้ react-router และไม่มี UI library ตามที่ผู้ใช้กำหนด
  - ช่วงที่จองได้มีเพียง 15 วัน ปุ่มวันจึงกดง่ายบนมือถือ และเลือกวันผิดกติกาไม่ได้
  - date picker ของเครื่องหลายรุ่นแสดงปี ค.ศ. และไม่ปิดวันหยุดให้
- **Alternatives considered**:
  - `react-router`: เป็น dependency เพิ่ม
  - `<input type="date">` ฝั่งนักศึกษา: เลือกวันเสาร์ได้แล้วค่อยโดนปฏิเสธ
  - ปฏิทินเต็มเดือน: ใหญ่เกินกว่าช่วง 14 วัน

## R14. กลยุทธ์การทดสอบ

- **Decision**:
  - ใช้ `node:test` ทั้งหมด
  - integration test เปิด app ด้วย `app.listen(0)` แล้วยิงคำขอด้วย `fetch`
  - ฐานข้อมูลทดสอบคือฐาน `borrow_test` บน MySQL ตัวเดียวกัน แยกจากฐานตาม `DB_NAME` (R15)
    - helper สร้างฐานนี้เองถ้ายังไม่มี แล้วลบเฉพาะตารางของแอปและสร้างใหม่จาก `schema.sql` ทุกครั้งที่เริ่มไฟล์ test
    - ก่อนล้างข้อมูลทุกครั้ง helper ยืนยันว่า `DATABASE()` เป็น `borrow_test` และไม่ยอมทำงานถ้า `DB_NAME` เป็น `borrow_test`
    - ล้างข้อมูลด้วย `DELETE` ทีละตารางจากตารางลูกไปตารางแม่ เพราะ MySQL ใช้ `TRUNCATE` กับตารางที่มี foreign key อ้างถึงไม่ได้
  - "วันนี้" ปรับได้ด้วย `TEST_TODAY` ซึ่งมีผลเฉพาะเมื่อ `NODE_ENV=test`
  - test รันทีละไฟล์ (`--test-concurrency=1`) ส่วนภายในไฟล์ใช้ `Promise.all` ยิงคำขอพร้อมกันเพื่อทดสอบ SC-003 และ SC-004
- **Rationale**:
  - ไม่เพิ่ม dependency (ไม่ใช้ jest, vitest หรือ supertest)
  - ผู้ใช้ไม่ต้องสร้างฐานข้อมูลเพิ่ม เพราะ helper สร้าง `borrow_test` ให้
  - การตรวจชื่อฐานกันการล้างข้อมูลจริงโดยไม่ตั้งใจ
  - การสร้างตารางใหม่ทุกครั้งทำให้ตารางของ test ตรงกับ `schema.sql` ล่าสุดเสมอ (MySQL ไม่มี `ADD COLUMN IF NOT EXISTS`)
- **Alternatives considered**:
  - schema `borrow_test` ภายใน `borrow_db` แบบที่ใช้กับ PostgreSQL: MySQL ไม่มี schema ซ้อนอยู่ในฐาน
  - ใช้ transaction แล้ว rollback: ทดสอบคำขอพร้อมกันข้าม connection ไม่ได้
  - mock ฐานข้อมูล: ไม่ได้พิสูจน์ว่า UNIQUE ทำงานจริงตามที่ constitution ต้องการ

## R15. ย้ายจาก PostgreSQL ไป MySQL 8.4

วันที่ 2026-12-14 ผู้ใช้ขอเปลี่ยนฐานข้อมูลจาก PostgreSQL เป็น MySQL โดยตกลงว่าใช้ MySQL 8.4 ของ CAMPP ที่ 127.0.0.1:3307
เริ่มฐาน `borrow_db` ใหม่จาก `schema.sql` โดยไม่ย้ายข้อมูล (ฐาน PostgreSQL เดิมไม่ถูกแตะ) และรองรับ MySQL 8 เท่านั้น ไม่รองรับ MariaDB

- **Decision**:
  - driver คือ `mysql2` (promise API) แทน `pg` ส่วน `server/src/db.js` ห่อให้ทุกที่ยังเรียก `db.query(sql, params)`
    แล้วได้ `{ rows, rowCount, insertId }` และ `pool.connect()` / `client.release()` แบบเดิม
    - คำสั่งที่มี parameter ส่งด้วย `execute()` ซึ่งเป็น prepared statement ฝั่ง server จึงยังเป็น parameterized query ตามหลักการ
    - คำสั่งที่ไม่มี parameter (`START TRANSACTION`, `SAVEPOINT`) ส่งด้วย `query()`
  - ทุก connection ใหม่ตั้ง `transaction_isolation = 'READ-COMMITTED'`, `time_zone = '+00:00'`,
    `sql_mode = 'TRADITIONAL,ONLY_FULL_GROUP_BY'` และ `lc_messages = 'en_US'`
    และ `mysql2` ตั้ง `charset: 'UTF8MB4_0900_BIN'`, `dateStrings: ['DATE']`, `timezone: 'Z'`
  - ทุกตารางเป็น InnoDB แบบ `utf8mb4` / `utf8mb4_0900_bin` ข้อความจึงเทียบตรงตัวทุกตัวอักษร อีเมลยังเทียบแบบไม่สนตัวพิมพ์ด้วย `LOWER()`
  - schema ใช้ความสามารถของ MySQL แทนของ PostgreSQL:

    | PostgreSQL | MySQL 8.4 |
    |---|---|
    | `integer GENERATED ALWAYS AS IDENTITY` | `INT AUTO_INCREMENT` และอ่าน id จาก `insertId` |
    | `text` | `VARCHAR(n)` ยาวตามที่ CHECK กำหนด |
    | `uuid` | `VARCHAR(36)` + CHECK รูป UUID ตัวเล็ก |
    | `bytea` | `VARBINARY(32)` + `CHECK (LENGTH(x) = 32)` |
    | `timestamptz DEFAULT now()` | `DATETIME(3)` เก็บเวลา UTC + `DEFAULT (UTC_TIMESTAMP(3))` |
    | `~ 'regex'` และ `extract(isodow …)` | `REGEXP` และ `WEEKDAY(d) < 5` |
    | partial unique index ของ "ประเภทละ 1 รายการ" | functional unique index `((CASE WHEN status IN ('booked', 'picked_up') THEN student_id END), type_id)` |
    | unique index บน `lower(email)` | functional unique index `((LOWER(email)))` |
    | `INSERT … ON CONFLICT` | `INSERT … ON DUPLICATE KEY UPDATE` หรือจับ error ค่าซ้ำ |
    | `UPDATE … RETURNING` และ CTE ที่แก้ข้อมูล | `SELECT … FOR UPDATE` แล้ว UPDATE/DELETE ด้วย id ผ่าน `cancelLoans()` ใน `services/loans.js` |
    | `generate_series` | `calendarDays()` ใน `shared/dates.js` แล้ว INSERT ทุกแถวในคำสั่งเดียว |
    | `count(*) FILTER (WHERE …)` และ `= ANY($1::integer[])` | `COUNT(CASE WHEN … THEN 1 END)` และ `IN (?, ?, …)` จาก `placeholders()` |

  - ชื่อ key และ constraint ทุกตัวที่โค้ดอ้างถึงยังเป็นชื่อเดิม และ error อ่านดังนี้
    - ค่าซ้ำคือ errno 1062 หรือ 1761 (ค่าซ้ำในตารางลูกที่เกิดจาก `ON UPDATE CASCADE` ตอนเปลี่ยนชิ้น)
      `isUniqueViolation()` อ่านชื่อ key จากท้ายข้อความ error (MySQL ไม่มีช่องชื่อ constraint แยกแบบ `pg`)
    - foreign key คือ errno 1452 ซึ่ง `isForeignKeyViolation()` อ่านชื่อ constraint จากข้อความ
    - deadlock คือ errno 1213: `withTransaction()` รันทั้ง transaction ใหม่ได้สูงสุด 3 ครั้ง ทุก fn ที่ส่งเข้าไปทำงานเฉพาะในฐานข้อมูลจึงรันซ้ำได้
  - `allowPublicKeyRetrieval` เปิดเฉพาะเมื่อ `DB_HOST` เป็นเครื่องนี้ (localhost, 127.x.x.x, ::1)
  - `npm run db:setup` (`server/scripts/setup-db.js`) สร้างฐานตาม `DB_NAME` ถ้ายังไม่มีแล้วรัน `schema.sql` แทนการใช้ psql
  - ชื่อตัวแปร env เปลี่ยนเป็น DB_HOST, DB_PORT, DB_USER, DB_NAME และ DB_PASSWORD (R6) ส่วน test ใช้ฐาน `borrow_test` แยก (R14)
- **Rationale**:
  - `mysql2` เป็น dependency ใหม่ตัวเดียว เพราะ Node ไม่มี client ของ MySQL ในตัว และรองรับ prepared statement ฝั่ง server (หลักการ III)
  - ค่าเริ่มต้นของ MySQL คือ REPEATABLE READ ซึ่งล็อกช่องว่างระหว่างแถวด้วย READ COMMITTED ทำงานตรงกับขั้นตอนใน data-model.md
    ที่ออกแบบไว้ เช่น นับจำนวนว่างใหม่หลังชน และล็อกเฉพาะแถวที่ตรงเงื่อนไข
  - collation เริ่มต้น `utf8mb4_0900_ai_ci` ไม่สนตัวพิมพ์และวรรณยุกต์ ซึ่งจะเปลี่ยนความหมายของ UNIQUE และ CHECK ที่ใช้ `REGEXP`
    (เช่น รหัสการยืมตัวเล็กจะผ่าน CHECK)
  - `lc_messages = 'en_US'` ทำให้ข้อความ error เป็นรูปเดียวเสมอ การอ่านชื่อ key จากข้อความจึงแน่นอน
  - InnoDB เกิด deadlock ได้ง่ายกว่า PostgreSQL เพราะการรอค่าซ้ำถือ shared lock และสองคำสั่งอาจเข้าแถวเดียวกันผ่านคนละ index
    ทั้งคู่เป็นพฤติกรรมปกติของ InnoDB การลองใหม่จึงเป็นวิธีที่ MySQL แนะนำ
  - user `root` ของ CAMPP ใช้ `caching_sha2_password` ซึ่งการเชื่อมต่อแรกหลังเปิด MySQL ต้องตรวจรหัสผ่านแบบเต็ม
    ถ้าไม่มี TLS ต้องขอ public key ของ server มาเข้ารหัสรหัสผ่าน ซึ่ง `mysql2` ปิดไว้โดยค่าเริ่มต้นเพราะคนกลางสวมรอยได้
    แต่บน loopback ผู้ที่จะสวมรอยได้ต้องคุมเครื่องนี้อยู่แล้ว จึงเปิดเฉพาะกรณีนั้น
- **Alternatives considered**:
  - รองรับทั้ง PostgreSQL และ MySQL: SQL และ test ต้องมีสองชุด
  - MariaDB 12.3 ซึ่งมีใน CAMPP เช่นกัน: ไม่มี functional index และ collation `utf8mb4_0900_bin` และรหัส error บางตัวต่างกัน ผู้ใช้เลือกไม่รองรับ
  - แพ็กเกจ `mysql` (mysqljs): ไม่มี prepared statement ฝั่ง server และไม่มี promise API
  - ORM หรือ query builder (Prisma, Knex, Sequelize): dependency ใหญ่เกินกว่าที่ต้องใช้ (หลักการ III)
  - เชื่อมต่อผ่าน TLS: ต้องตั้งค่า certificate ของ CAMPP เพิ่ม และบน loopback ไม่ได้ปลอดภัยขึ้น
  - ล้างข้อมูล test ด้วย `TRUNCATE`: ใช้กับตารางที่มี foreign key อ้างถึงไม่ได้ และช้ากว่า `DELETE` กับตารางเล็ก
- **ผลทดสอบ** (2026-12-14, MySQL 8.4.13 ของ CAMPP):
  - `npm run db:setup` 2 รอบไม่มี error และได้ 4 ประเภท 15 ชิ้นเท่าเดิม
  - ค่าของ session ถูกตั้งจริง และชนิดข้อมูลที่ได้กลับมาตรงกับที่โค้ดคาด: `DATE` เป็นข้อความ, `DATETIME(3)` เป็น `Date` เวลา UTC,
    `COUNT(*)` เป็นตัวเลข และผลของการเทียบหรือ `EXISTS` เป็น 0 หรือ 1 (โค้ดแปลงเป็น boolean เอง)
  - ตรวจ schema ตรงๆ ใน `borrow_test` ภายใน transaction ที่ ROLLBACK ทิ้ง:
    - การยืมที่ยังไม่จบประเภทเดียวกันของรหัสนักศึกษาเดิมได้ 1062 ของ `loans_one_active_loan_per_type`
      ส่วนรายการ cancelled สองรายการและ returned ของคนเดิมประเภทเดิมเพิ่มได้
    - วันที่ซ้อนกันได้ 1062 ของ `loan_days_one_loan_per_item_per_day` และเปลี่ยนชิ้นไปชิ้นที่มีคนใช้วันเดียวกันได้ 1761 ของ key เดียวกัน
    - อีเมลที่ต่างกันแค่ตัวพิมพ์ได้ 1062 ของ `student_accounts_email_key` และรหัสนักศึกษาซ้ำได้ 1062 ของ `student_accounts_student_id_key`
    - CHECK (3819) ปฏิเสธวันรับที่เป็นวันเสาร์ วันคืนก่อนวันรับ รหัสการยืมที่มีตัว I หรือเป็นตัวเล็ก UUID ตัวใหญ่
      การยกเลิกที่ไม่มีเหตุผล `password_hash` ที่ไม่ใช่ scrypt และวันปิดที่เป็นวันเสาร์
    - บัญชีที่ไม่มีอยู่ได้ 1452 ของ `loans_account_id_fkey` และชิ้นที่ไม่ใช่ประเภทนั้นได้ 1452 ของ `loans_equipment_id_type_id_fkey`
    - ชื่อภาษาไทย 100 ตัวอักษรบันทึกได้ ส่วน 101 ตัวอักษรได้ 1406 เพราะ `VARCHAR(n)` นับเป็นตัวอักษรเหมือน `charLength()` ใน `shared/validation.js`
  - อีเมล:
    - `LOWER()` แปลงตัวอักษรนอก ASCII (เช่น É, Σ และ Д) ได้ตรงกับ `toLowerCase()` ของ JS ข้อจำกัดเรื่อง locale ใน 002 R11 จึงไม่มีแล้ว
    - เมื่อใส่บัญชีทดลอง 300 แถว (ลบทิ้งหลังตรวจ) การค้นด้วย `LOWER(email) = LOWER(?)` ใช้ `student_accounts_email_key` แบบ const
      ส่วนการหาข้อมูลซ้ำตอนสมัคร (รหัสนักศึกษา OR อีเมล) ใช้ index_merge ของทั้งสอง key
  - SQL ทุกคำสั่งใน quickstart ของ 001 และ 002 รันได้ภายใต้ `sql_mode` เริ่มต้นของ CAMPP ซึ่งเป็นค่าที่ phpMyAdmin และ Adminer ใช้
    และคำสั่งของ 002 Q2 ทำให้ session หมดอายุจริง
  - รัน test ชุดเต็มของ server 6 รอบ รอบแรกไม่ผ่าน 1 ข้อเพราะ test ที่รอ lock (ดูเรื่อง `performance_schema` ด้านล่าง)
    หลังแก้แล้วผ่านทุกรอบ รอบสุดท้ายผ่านครบ 202 ข้อ รวม test ใหม่สองชุด:
    `concurrency.test.js` ข้อ (1b) ที่ยืนยัน error 1761 ที่ "เปลี่ยนชิ้น" อาศัย และ `db.test.js` ที่ตรวจการอ่านชื่อ key และ constraint จากข้อความ error
  - ระหว่างรัน test ที่ส่งคำขอพร้อมกัน 3 รอบ ตัวนับ `lock_deadlocks` ของ InnoDB เพิ่มขึ้น 2 ครั้ง ทุกครั้ง `withTransaction()` ลองใหม่แล้วได้ผลถูก
    ตัวอย่างคือ "รับแล้ว" กับ "ยกเลิก" รายการเดียวกันพร้อมกัน ซึ่ง InnoDB เข้าแถวนั้นผ่านคนละ index
    ฝั่งที่ InnoDB เลือก rollback ลองใหม่แล้วได้ 409 INVALID_STATE
  - test ที่ต้องรอให้คำสั่งติด lock อ่านจาก `performance_schema.data_lock_waits` เพราะ `information_schema.INNODB_TRX`
    มาจาก cache ที่ไม่อัปเดตเลยถ้าถูกอ่านถี่กว่าทุก 0.1 วินาที
  - ยืนยันการตรวจรหัสผ่านแบบเต็มของ `caching_sha2_password` ด้วย user ชั่วคราวที่ยังไม่เคยเข้าสู่ระบบ (ลบทิ้งหลังตรวจ):
    ถ้าไม่เปิด `allowPublicKeyRetrieval` ได้ `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` และเมื่อเปิดแล้วเชื่อมต่อได้
  - server เริ่มทำงานกับ `borrow_db` และตอบ `/api/equipment-types`, `/api/calendar` และ `/api/availability` เป็นภาษาไทยถูกต้อง
    ส่วนพอร์ตผิด ชื่อฐานที่ไม่มี user ผิด และฐานที่ยังไม่มีตาราง ได้คำแนะนำภาษาไทยที่ตรงเหตุโดยไม่มีรหัสผ่านในข้อความ
