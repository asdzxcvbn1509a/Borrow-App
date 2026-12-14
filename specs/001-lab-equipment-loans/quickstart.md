# Quickstart: ติดตั้ง รัน และตรวจสอบ

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

เอกสารนี้ใช้ตรวจว่าฟีเจอร์ทำงานครบหลัง `/speckit-implement` ประกอบด้วยคำสั่งและผลที่คาด โดยไม่มีโค้ด implementation

## สิ่งที่ต้องมี

- Node.js 20.12 ขึ้นไป (เครื่องนี้มี 24.16)
- CAMPP ที่เปิด MySQL 8.4 ไว้ที่ 127.0.0.1:3307 และรู้รหัสผ่านของ user `root` (ระบบไม่รองรับ MariaDB)
- phpMyAdmin หรือ Adminer ที่มากับ CAMPP ไว้ดูข้อมูลและรัน SQL ในสถานการณ์ตรวจสอบ

## ติดตั้งครั้งแรก

1. **ติดตั้ง package และตั้งค่า server:**
   - `cd server && npm install` และ `cd client && npm install`
   - `server/.env` (อยู่ในโปรเจกต์ ไม่มีค่าลับ): `DB_HOST=127.0.0.1`, `DB_PORT=3307`, `DB_USER=root`, `DB_NAME=borrow_db`, `PORT=3001`
   - สร้าง `server/.env.local` (ห้าม commit) โดยดูชื่อตัวแปรจาก `server/.env.example`
     แล้วใส่ `DB_PASSWORD=<รหัสผ่าน root ของ MySQL ใน CAMPP>` และ `ADMIN_PASSWORD=<รหัสผ่านเจ้าหน้าที่ อย่างน้อย 8 ตัวอักษร ไม่ซ้ำกับรหัสฐานข้อมูล>`
2. **สร้างฐานข้อมูล ตาราง และข้อมูลตั้งต้น:** `cd server && npm run db:setup`
   - สร้างฐานข้อมูลตาม `DB_NAME` ถ้ายังไม่มี (`utf8mb4` / `utf8mb4_0900_bin`) แล้วรัน `server/db/schema.sql`
   - ผลที่คาด: ขึ้นว่า `ฐานข้อมูล root@127.0.0.1:3307/borrow_db พร้อมใช้งาน: อุปกรณ์ 4 ประเภท 15 ชิ้น`
   - รันซ้ำได้โดยไม่ลบข้อมูลเดิม ถ้าเชื่อมต่อไม่ได้ คำสั่งจะบอกสาเหตุและวิธีแก้เป็นภาษาไทยโดยไม่แสดงรหัสผ่าน
3. **เปลี่ยนรหัสครุภัณฑ์:** แก้รหัสตัวอย่าง (DSLR-001 …) ในตาราง `equipment` เป็นรหัสจริงก่อนเปิดใช้ ผ่าน phpMyAdmin หรือ Adminer
   - ข้อมูลตั้งต้นเทียบด้วยรหัสครุภัณฑ์ ถ้ารัน `npm run db:setup` ซ้ำหลังเปลี่ยนรหัสแล้ว ชิ้นตัวอย่างจะถูกเพิ่มกลับมา ต้องลบชิ้นเหล่านั้นออกเอง

## รันช่วงพัฒนา

- terminal 1: `cd server && npm run dev` แล้ว server จะฟังที่ http://localhost:3001
- terminal 2: `cd client && npm run dev` แล้วเปิด http://localhost:5173
- ทดสอบบนมือถือในวง LAN เดียวกัน: รัน `npm run dev -- --host` ใน client แล้วเปิด `http://<IP เครื่อง>:5173`

## รันแบบใช้งานจริง

รัน `cd client && npm run build` แล้วรัน `cd server && npm start` จากนั้นเปิด http://localhost:3001 ซึ่ง Express เสิร์ฟทั้งหน้าเว็บและ API

## ทดสอบอัตโนมัติ

- `cd server && npm test` รัน integration test กับฐานข้อมูล `borrow_test` ที่แยกจาก `borrow_db` พร้อม unit test ของ `shared/`
  - test สร้างตารางใหม่ทุกครั้งและล้างข้อมูลเอง ไม่แตะฐานข้อมูลจริง
  - user ใน `DB_USER` ต้องสร้างฐานข้อมูลได้ ซึ่ง `root` ของ CAMPP ทำได้
- `cd client && npm test` ตรวจ contrast ของ token ใน `globals.css`

ผลที่คาด: ผ่านทั้งหมด

## สถานการณ์ตรวจสอบ

| # | สถานการณ์ | วิธีตรวจ | ผลที่คาด | อ้างอิง |
|---|---|---|---|---|
| Q1 | จองครั้งแรกบนมือถือ | เปิด `#/` บนมือถือ เลือกกล้อง วันรับ วันคืน กรอกข้อมูล แล้วยืนยัน | เห็นรหัสการยืมภายใน 2 นาที และสรุปถูกต้อง | US1, SC-001 |
| Q2 | จำนวนว่างถูกต้องและเร็ว | เลือกช่วงที่มีการจองไปแล้ว 1 ชิ้น | เห็น "ว่าง 2 จาก 3 ชิ้น" ภายใน 2 วินาที | FR-006, SC-002 |
| Q3 | ยืมซ้อนไม่ได้แม้ส่งพร้อมกัน | `npm test` ใน server (ชุด concurrency) | 20 คำขอแย่งชิ้นสุดท้ายได้ 201 หนึ่งรายการและ 409 `NO_AVAILABILITY` 19 รายการ; ว่าง N ชิ้นส่ง N คำขอ ได้ 201 ครบและชิ้นไม่ซ้ำกัน | FR-005, FR-010, SC-003, SC-004 |
| Q4 | ยืนยันว่าไม่มีวันซ้อนในข้อมูลจริง | รัน `SELECT equipment_id, loan_date, COUNT(*) FROM loan_days GROUP BY equipment_id, loan_date HAVING COUNT(*) > 1` | ไม่มีแถว | SC-005 |
| Q5 | ข้อมูลผิด | test ชุด validation และลองกรอกผิดในหน้าเว็บ | ได้ 400 พร้อมข้อความไทยรายช่อง และไม่มีแถวใหม่ใน `loans` | FR-034, SC-009 |
| Q6 | กติกาต่อคน | จองกล้องซ้ำด้วยรหัสนักศึกษาเดิม และทำให้การยืมเกินกำหนดคืนแล้วจองขาตั้ง | ได้ 409 `ACTIVE_LOAN_SAME_TYPE` และ 409 `OVERDUE_LOAN` โดยข้อความไม่บอกรายละเอียดการยืมเดิม | FR-012, FR-037 |
| Q7 | กดยืนยันซ้ำ | ส่ง POST /api/loans ด้วย `requestId` เดิมสองครั้ง | ได้ 201 แล้ว 200 ด้วย `loanCode` เดิม และมีการยืมเพียงรายการเดียว | FR-015 |
| Q8 | ไม่มารับ | test โดยตั้ง `TEST_TODAY` เป็นวันหลังวันรับ | สถานะเป็น cancelled ด้วยเหตุผล `no_show` และจำนวนว่างของวันที่เหลือกลับมา | FR-036, SC-011 |
| Q9 | เจ้าหน้าที่ส่งมอบและรับคืน | เข้าสู่ระบบ กด "รับแล้ว" ในวันรับ แล้วกด "คืนแล้ว" ก่อนวันคืน | สถานะเปลี่ยนตามลำดับ วันหลังวันคืนจริงว่าง และถ้ากด "รับแล้ว" ในวันอื่นได้ 409 `NOT_PICKUP_DAY` | FR-025, FR-026, SC-006 |
| Q10 | เปลี่ยนชิ้น | ทำให้ชิ้นเดิมค้างคืน แล้วกด "เปลี่ยนชิ้น" | ได้ชิ้นใหม่และมีแถวใน `equipment_swaps` ถ้าไม่มีชิ้นว่างได้ 409 `NO_ALTERNATIVE` | FR-029, FR-039 |
| Q11 | วันปิดทำการ | สร้างการจองที่ยังไม่รับของและการยืมที่รับของไปแล้ว ซึ่งทั้งสองนัดคืนวันที่ 10 ธ.ค. แล้วเพิ่มวันนั้นเป็นวันปิด | เห็นทั้งสองรายการพร้อมผลที่จะเกิดก่อนยืนยัน หลังยืนยันการจองเป็น "ยกเลิกแล้ว" ด้วยเหตุผล "เจ้าหน้าที่ยกเลิก" และวันของมันว่าง ส่วนของที่รับไปแล้วยังเป็น "รับแล้ว" นักศึกษาเลือกวันนั้นไม่ได้ และการนับวันทำการข้ามวันปิด | US4, FR-030 |
| Q12 | ชะลอการลองผิด | ใส่รหัสผ่านผิด 5 ครั้ง และรหัสการยืมผิด 10 ครั้ง | ทั้งสองกรณีได้ 429 พร้อม `Retry-After` | FR-019, FR-021 |
| Q13 | ข้อมูลส่วนตัว | เรียก GET /api/loans/:code | ไม่มี email และ studentId เห็นแค่ 4 หลักท้าย | FR-016, FR-035 |
| Q14 | ค่าลับขาด | ลบ ADMIN_PASSWORD ออกจาก `.env.local` แล้วรัน `npm start` | server ไม่เริ่ม และแจ้งว่าขาดตัวแปร ADMIN_PASSWORD โดยไม่พิมพ์ค่าใดๆ | หลักการ IV |
| Q15 | มือถือและภาษาไทย | เปิดทุกหน้าใน DevTools ที่ความกว้าง 360px | ไม่มีแถบเลื่อนแนวนอน ปุ่มและช่องกรอกมีพื้นที่กดอย่างน้อย 44×44px และข้อความเป็นภาษาไทยทั้งหมด | FR-031, FR-032, SC-007 |
| Q16 | light/dark | สลับธีมของเครื่อง หรือใช้ DevTools → Rendering → `prefers-color-scheme` | ทุกหน้าอ่านได้ชัดทั้งสองโหมด และ `npm test` ใน client ผ่าน | FR-033, SC-008 |

## ด่านตรวจตาม constitution ก่อนปิดงาน (PowerShell ที่ root ของโปรเจกต์)

- ไม่มีสีตายตัวนอก `globals.css` (ผลที่คาด: ไม่มีบรรทัดใดออกมา):

  ```powershell
  Get-ChildItem client/src -Recurse -File -Include *.js, *.jsx, *.css |
    Where-Object Name -ne 'globals.css' |
    Select-String -Pattern '#[0-9a-fA-F]{3,8}\b', 'rgba?\(', 'hsla?\(', '\bdark:', '\b(bg|text|border|ring|fill|stroke)-(white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)\b'
  ```

- ไม่มีค่าสำรองของค่าลับในโค้ด (ผลที่คาด: ไม่มีบรรทัดใดออกมา):

  ```powershell
  Get-ChildItem server/src -Recurse -File | Select-String -Pattern '(ADMIN_PASSWORD|DB_PASSWORD)\s*(\|\||\?\?)'
  ```

- หน้าเว็บไม่อ่านตัวแปร env (ไม่มี `VITE_`) (ผลที่คาด: ไม่มีบรรทัดใดออกมา):

  ```powershell
  Get-ChildItem client/src -Recurse -File | Select-String -Pattern 'import\.meta\.env'
  ```

- `.gitignore` มี `.env.local` และ `server/.env.local` ไม่ได้ถูก commit
