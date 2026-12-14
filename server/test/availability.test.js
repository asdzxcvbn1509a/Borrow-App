// GET /api/equipment-types, /api/calendar, /api/availability (FR-006, FR-036, SC-002, หลักการ II)
// วันนี้คือจันทร์ 7 ธ.ค. 2026: จันทร์หน้าคือ 14, อังคาร 15, พุธ 16 และวันรับช้าสุดคือ 21 ธ.ค.

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { MAX_BUSINESS_DAYS, calendarDays, isWeekday, nthBusinessDay } from '../../shared/dates.js';
import { FIELD_MESSAGES as M, ERROR_MESSAGES } from '../../shared/messages.js';
import { setupDb, resetDb, teardown, startApp, api, book, insertLoan, findLoan, snapshot, pool } from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
beforeEach(resetDb);
after(teardown);

function availability(query) {
  return api('GET', `/api/availability?${new URLSearchParams(query)}`);
}

test('GET /api/equipment-types ได้ 4 ประเภทตามลำดับ พร้อมจำนวนทั้งหมด 3, 4, 2, 6 (FR-001)', async () => {
  const res = await api('GET', '/api/equipment-types');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
    { id: 1, code: 'dslr', name: 'กล้อง DSLR', total: 3 },
    { id: 2, code: 'tripod', name: 'ขาตั้งกล้อง', total: 4 },
    { id: 3, code: 'projector', name: 'โปรเจกเตอร์พกพา', total: 2 },
    { id: 4, code: 'arduino', name: 'ชุด Arduino', total: 6 },
  ]);
});

test('GET /api/calendar ได้วันนี้ วันรับช้าสุด (วันนี้ + 14) และวันปิดตั้งแต่วันนี้ถึงวันคืนช้าสุดที่เลือกได้ (FR-002, FR-004)', async () => {
  // ศุกร์ 25 และจันทร์ 28 ปิด: 5 วันทำการนับจากวันรับช้าสุด (จันทร์ 21) จึงจบที่อังคาร 29 ธ.ค.
  await pool.query(
    `INSERT INTO closed_dates (closed_on, note) VALUES
       ('2026-12-01', 'ผ่านไปแล้ว'), ('2026-12-10', 'วันรัฐธรรมนูญ'), ('2026-12-25', NULL),
       ('2026-12-28', 'ปิดปรับปรุงห้อง'), ('2026-12-30', 'เลยวันคืนช้าสุด')`,
  );
  const res = await api('GET', '/api/calendar');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    today: '2026-12-07',
    maxPickupDate: '2026-12-21',
    closedDates: [
      { date: '2026-12-10', note: 'วันรัฐธรรมนูญ' },
      { date: '2026-12-25', note: null },
      { date: '2026-12-28', note: 'ปิดปรับปรุงห้อง' },
    ],
  });
});

test('วันปิดต่อกันยาวเกิน 31 วัน (เช่น ปิดภาคเรียน) ยังส่งครบถึงวันคืนช้าสุด หน้าเว็บจึงนับวันคืนได้ถูก (FR-002)', async () => {
  // ปิดทุกวันจันทร์–ศุกร์ตั้งแต่ 22 ธ.ค. ถึง 29 ม.ค. (29 วัน): จองรับ 21 ธ.ค. แล้วคืนช้าสุดได้วันพฤหัสที่ 4 ก.พ.
  const closed = calendarDays('2026-12-22', '2027-01-29').filter(isWeekday).map((date) => [date, 'ปิดภาคเรียน']);
  closed.push(['2027-02-05', 'เลยวันคืนช้าสุด']);
  await pool.query(
    `INSERT INTO closed_dates (closed_on, note) VALUES ${closed.map(() => '(?, ?)').join(', ')}`,
    closed.flat(),
  );
  const res = await api('GET', '/api/calendar');
  assert.equal(res.status, 200);
  const { maxPickupDate, closedDates } = res.body;
  assert.equal(closedDates.length, 29);
  assert.deepEqual(closedDates[0], { date: '2026-12-22', note: 'ปิดภาคเรียน' });
  assert.deepEqual(closedDates.at(-1), { date: '2027-01-29', note: 'ปิดภาคเรียน' });
  // BookingPage คำนวณวันคืนช้าสุดด้วยฟังก์ชันนี้และ closedDates ชุดนี้
  assert.equal(nthBusinessDay(maxPickupDate, MAX_BUSINESS_DAYS, closedDates), '2027-02-04');
});

test('กล้อง DSLR จันทร์–พุธที่ยังว่าง ได้ 3 จาก 3 และ 3 วันทำการ หลังจอง 1 รายการเหลือ 2 จาก 3 (US1 ข้อ 1)', async () => {
  const query = { typeId: '1', pickupDate: '2026-12-14', returnDate: '2026-12-16' };
  let res = await availability(query);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16', businessDays: 3, available: 3, total: 3,
  });

  const booked = await book({ typeId: 1, pickupDate: '2026-12-15', returnDate: '2026-12-15' });
  assert.equal(booked.status, 201);
  res = await availability(query);
  assert.equal(res.body.available, 2);
  assert.equal(res.body.total, 3);
});

test('ทุกวันมีชิ้นว่างแต่ไม่มีชิ้นใดว่างครบทุกวัน นับเป็นว่าง 0 (Edge Cases)', async () => {
  await insertLoan({ assetCode: 'PROJ-001', pickupDate: '2026-12-14', returnDate: '2026-12-14' });
  await insertLoan({ assetCode: 'PROJ-002', pickupDate: '2026-12-16', returnDate: '2026-12-16' });
  const res = await availability({ typeId: '3', pickupDate: '2026-12-14', returnDate: '2026-12-16' });
  assert.equal(res.status, 200);
  assert.equal(res.body.available, 0);
  assert.equal(res.body.total, 2);
});

test('โปรเจกเตอร์ถูกจองครบในวันอังคาร ช่วงจันทร์–พุธจึงว่าง 0 (US1 ข้อ 3)', async () => {
  await insertLoan({ assetCode: 'PROJ-001', pickupDate: '2026-12-15', returnDate: '2026-12-15' });
  await insertLoan({ assetCode: 'PROJ-002', pickupDate: '2026-12-11', returnDate: '2026-12-15' });
  const res = await availability({ typeId: '3', pickupDate: '2026-12-14', returnDate: '2026-12-16' });
  assert.equal(res.body.available, 0);
});

test('query ที่ผิดทุกแบบได้ 400 พร้อมข้อความไทยรายช่อง และไม่เขียนฐานข้อมูลแม้มีการจองที่ไม่มีคนมารับค้างอยู่ (หลักการ II)', async () => {
  const noShow = await insertLoan({ assetCode: 'DSLR-003', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const before = await snapshot();

  const cases = [
    [{}, { typeId: M.typeId.required, pickupDate: M.pickupDate.required, returnDate: M.returnDate.required }],
    [{ typeId: '1', pickupDate: '2026-13-01', returnDate: '2026-12-16' }, { pickupDate: M.pickupDate.invalid }],
    [{ typeId: '1', pickupDate: '14/12/2026', returnDate: '2026-12-16' }, { pickupDate: M.pickupDate.invalid }],
    [{ typeId: '1', pickupDate: '2026-12-12', returnDate: '2026-12-14' }, { pickupDate: M.pickupDate.weekend }],
    [{ typeId: '1', pickupDate: '2026-12-04', returnDate: '2026-12-08' }, { pickupDate: M.pickupDate.past }],
    [{ typeId: '1', pickupDate: '2026-12-22', returnDate: '2026-12-22' }, { pickupDate: M.pickupDate.tooFar }],
    [{ typeId: '1', pickupDate: '2026-12-16', returnDate: '2026-12-14' }, { returnDate: M.returnDate.beforePickup }],
    [{ typeId: '1', pickupDate: '2026-12-14', returnDate: '2026-12-21' }, { returnDate: M.returnDate.tooLong(6) }],
    [{ typeId: 'abc', pickupDate: '2026-12-14', returnDate: '2026-12-16' }, { typeId: M.typeId.invalid }],
    [{ typeId: '1.5', pickupDate: '2026-12-14', returnDate: '2026-12-16' }, { typeId: M.typeId.invalid }],
    [{ typeId: '99', pickupDate: '2026-12-14', returnDate: '2026-12-16' }, { typeId: M.typeId.notFound }],
  ];
  for (const [query, fields] of cases) {
    const res = await availability(query);
    assert.equal(res.status, 400, JSON.stringify(query));
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.equal(res.body.error.message, ERROR_MESSAGES.VALIDATION_ERROR);
    assert.deepEqual(res.body.error.fields, fields, JSON.stringify(query));
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(noShow.loan_code)).status, 'booked');

  // query ที่ถูกต้องจึงยกเลิกการจองที่ไม่มีคนมารับ (FR-036)
  const ok = await availability({ typeId: '1', pickupDate: '2026-12-14', returnDate: '2026-12-16' });
  assert.equal(ok.status, 200);
  const after = await findLoan(noShow.loan_code);
  assert.equal(after.status, 'cancelled');
  assert.equal(after.cancel_reason, 'no_show');
});
