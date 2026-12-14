# REST API Contract

**Feature**: [spec.md](../spec.md) | **Data model**: [data-model.md](../data-model.md) | **UI**: [ui-routes.md](./ui-routes.md)

## ข้อตกลงทั่วไป

- base path คือ `/api` และอยู่ origin เดียวกับหน้าเว็บ
- รับและตอบเป็น JSON (`Content-Type: application/json`) และ body มีขนาดไม่เกิน 10 KB
- วันที่อยู่ในรูป `YYYY-MM-DD` ตามเวลา Asia/Bangkok และชื่อฟิลด์เป็น camelCase
- รหัสการยืมในผลลัพธ์อยู่ในรูป `XXXX-XXXX` ส่วนตอนรับค่า (ใน path หรือ body) ไม่สนตัวเล็กตัวใหญ่ ช่องว่าง หรือขีด
- API อ่านเฉพาะฟิลด์ที่ระบุในสัญญานี้ ฟิลด์อื่นถูกละทิ้ง
- request ที่อ่านหรือเขียนข้อมูลการยืม เมื่อข้อมูลผ่านการตรวจแล้ว ระบบจะยกเลิกการจองที่เลยวันรับแล้วยังไม่มีคนมารับก่อนทำงานต่อ (FR-036) ส่วน request ที่ได้ 400 ไม่เขียนอะไรลงฐานข้อมูล (หลักการ II ใน constitution)

### รูปแบบข้อผิดพลาด

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "ข้อมูลไม่ถูกต้อง กรุณาตรวจช่องที่มีข้อความแจ้งเตือน",
    "fields": { "studentId": "รหัสนักศึกษาต้องเป็นตัวเลข 8–13 หลัก" }
  }
}
```

| HTTP | code | ความหมาย และตัวอย่างข้อความ |
|---|---|---|
| 400 | `VALIDATION_ERROR` | ข้อมูลไม่ผ่านกฎ มี `fields` บอกข้อความรายช่อง |
| 401 | `UNAUTHENTICATED` | ยังไม่ได้เข้าสู่ระบบหรือหมดเวลา: "กรุณาเข้าสู่ระบบเจ้าหน้าที่" |
| 401 | `WRONG_PASSWORD` | "รหัสผ่านไม่ถูกต้อง" |
| 404 | `NOT_FOUND` | "ไม่พบการยืมนี้" |
| 409 | `NO_AVAILABILITY` | "อุปกรณ์ประเภทนี้ถูกจองเต็มในช่วงที่เลือกแล้ว" พร้อม `available` และ `total` |
| 409 | `ACTIVE_LOAN_SAME_TYPE` | "รหัสนักศึกษานี้มีการยืมอุปกรณ์ประเภทนี้ที่ยังไม่จบ หากลืมรหัสการยืม กรุณาติดต่อเจ้าหน้าที่" |
| 409 | `OVERDUE_LOAN` | "รหัสนักศึกษานี้มีอุปกรณ์ที่เกินกำหนดคืน กรุณาติดต่อเจ้าหน้าที่" |
| 409 | `INVALID_STATE` | "การยืมนี้อยู่ในสถานะ … แล้ว" พร้อม `status` ล่าสุด |
| 409 | `NOT_PICKUP_DAY` | "ส่งมอบได้เฉพาะในวันรับ" |
| 409 | `NO_ALTERNATIVE` | "ไม่มีอุปกรณ์ชิ้นอื่นที่ว่างครบทุกวันของการยืมนี้" |
| 409 | `ALREADY_CLOSED` | "วันนี้ถูกกำหนดเป็นวันปิดอยู่แล้ว" |
| 429 | `TOO_MANY_ATTEMPTS` | "ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาที" พร้อม header `Retry-After` |
| 500 | `INTERNAL` | "ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง" โดยไม่มีรายละเอียดภายใน |

## Public endpoints

### GET /api/equipment-types

200:

```json
[{ "id": 1, "code": "dslr", "name": "กล้อง DSLR", "total": 3 }]
```

### GET /api/calendar

200 ข้อมูลสำหรับปุ่มเลือกวัน (`closedDates` ครอบคลุมตั้งแต่วันนี้ถึงวันคืนช้าสุดที่เลือกได้
คือวันทำการที่ 5 นับจาก `maxPickupDate` โดยข้ามวันปิด ช่วงปิดยาวจึงทำให้ไกลเกิน 31 วันได้):

```json
{
  "today": "2026-12-07",
  "maxPickupDate": "2026-12-21",
  "closedDates": [{ "date": "2026-12-10", "note": "วันรัฐธรรมนูญ" }]
}
```

### GET /api/availability?typeId=1&pickupDate=2026-12-14&returnDate=2026-12-16

200:

```json
{ "typeId": 1, "pickupDate": "2026-12-14", "returnDate": "2026-12-16", "businessDays": 3, "available": 2, "total": 3 }
```

ถ้าข้อมูลไม่ผ่านกฎวันที่ตาม [data-model.md](../data-model.md) ตอบ 400 `VALIDATION_ERROR`

### POST /api/loans

request:

```json
{
  "requestId": "9b2f6c1e-4d7a-4b8e-9a51-2c3d4e5f6a7b",
  "typeId": 1,
  "pickupDate": "2026-12-14",
  "returnDate": "2026-12-16",
  "fullName": "สมชาย ใจดี",
  "studentId": "6501234567",
  "email": "somchai@example.com"
}
```

201 เมื่อจองสำเร็จ และ 200 เมื่อ `requestId` ซ้ำกับการจองเดิม:

```json
{
  "loanCode": "K7QX-3MPA",
  "status": "booked",
  "type": { "id": 1, "name": "กล้อง DSLR" },
  "assetCode": "DSLR-002",
  "pickupDate": "2026-12-14",
  "returnDate": "2026-12-16",
  "businessDays": 3,
  "fullName": "สมชาย ใจดี",
  "studentIdMasked": "******4567"
}
```

ข้อผิดพลาดที่เป็นไปได้: 400 `VALIDATION_ERROR` และ 409 `NO_AVAILABILITY` / `ACTIVE_LOAN_SAME_TYPE` / `OVERDUE_LOAN`

### GET /api/loans/:code

200 (ไม่มีอีเมล และรหัสนักศึกษาเห็นแค่ 4 หลักท้าย ตาม FR-016):

```json
{
  "loanCode": "K7QX-3MPA",
  "status": "booked",
  "cancelReason": null,
  "type": { "id": 1, "name": "กล้อง DSLR" },
  "assetCode": "DSLR-002",
  "pickupDate": "2026-12-14",
  "returnDate": "2026-12-16",
  "fullName": "สมชาย ใจดี",
  "studentIdMasked": "******4567"
}
```

ข้อผิดพลาดที่เป็นไปได้: 400 (รูปแบบรหัสผิด ซึ่งนับเป็นการลองผิดด้วย), 404 `NOT_FOUND` และ 429 `TOO_MANY_ATTEMPTS`

### POST /api/loans/:code/cancel

body ว่าง ถ้าสำเร็จตอบ 200 พร้อมการยืมล่าสุดที่มี `status: "cancelled"` และ `cancelReason: "student"`

ข้อผิดพลาดที่เป็นไปได้:
- 409 `INVALID_STATE` เช่น ถ้ารับอุปกรณ์ไปแล้ว ข้อความจะแนะนำให้นำมาคืนที่เจ้าหน้าที่
- 404 และ 429

## Admin endpoints

ทุก endpoint ต้องมี cookie `admin_session` ยกเว้น login ถ้าไม่มีหรือหมดอายุตอบ 401 `UNAUTHENTICATED`

| method + path | request | ผลลัพธ์ |
|---|---|---|
| POST /api/admin/login | `{ "password": "…" }` | 204 พร้อม `Set-Cookie`; 400 ถ้าไม่ส่งรหัสผ่าน; 401 `WRONG_PASSWORD`; 429 |
| POST /api/admin/logout | — | 204 พร้อมลบ session และ cookie |
| GET /api/admin/session | — | 200 `{ "authenticated": true, "expiresAt": "…" }` หรือ 401 |
| GET /api/admin/day?date=YYYY-MM-DD | ไม่ส่ง date = วันนี้ | 200 ตามด้านล่าง; 400 ถ้า date ผิดรูปแบบ |
| GET /api/admin/loans/:code | — | 200 รายละเอียดเต็ม รวม email, studentId, เวลาทุกสถานะ และประวัติเปลี่ยนชิ้น; 404 |
| POST /api/admin/loans/:code/pickup | — | 200 การยืมล่าสุด; 409 `INVALID_STATE` / `NOT_PICKUP_DAY`; 404 |
| POST /api/admin/loans/:code/return | — | 200 การยืมล่าสุด (`returnedOn` = วันนี้); 409 `INVALID_STATE`; 404 |
| POST /api/admin/loans/:code/cancel | — | 200 การยืมล่าสุด (`cancelReason: "staff"`); 409 `INVALID_STATE`; 404 |
| POST /api/admin/loans/:code/swap | — | 200 การยืมล่าสุด (มี `assetCode` ใหม่); 409 `INVALID_STATE` / `NO_ALTERNATIVE`; 404 |
| GET /api/admin/closed-dates | — | 200 `[{ "date", "note" }]` เฉพาะวันนี้เป็นต้นไป เรียงตามวัน |
| POST /api/admin/closed-dates/preview | `{ "date": "…" }` | 200 `{ "date", "affected": [การยืม…] }`; 400 |
| POST /api/admin/closed-dates | `{ "date": "…", "note": "…" }` | 201 `{ "date", "note", "affected": [...] }` โดยการยืมที่เคยเป็น `booked` ถูกยกเลิกแล้ว (`status: "cancelled"`, `cancelReason: "staff"`) ส่วน `picked_up` ไม่เปลี่ยน (ดู data-model.md "เพิ่มวันปิด"); 400; 409 `ALREADY_CLOSED` โดยไม่ยกเลิกอะไร |
| DELETE /api/admin/closed-dates/:date | — | 204; 404 |

ตัวอย่างผลของ GET /api/admin/day (ส่วน `overdue` มีเฉพาะเมื่อ `isToday` เป็นจริง):

```json
{
  "date": "2026-12-14",
  "isToday": true,
  "handovers": [
    {
      "loanCode": "K7QX-3MPA", "status": "booked", "fullName": "สมชาย ใจดี",
      "studentId": "6501234567", "email": "somchai@example.com",
      "type": { "id": 1, "name": "กล้อง DSLR" }, "assetCode": "DSLR-002",
      "pickupDate": "2026-12-14", "returnDate": "2026-12-16", "itemStillOut": false
    }
  ],
  "returns": [],
  "overdue": []
}
```
