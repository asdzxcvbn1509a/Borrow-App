// POST /api/loans (US1 ข้อ 2, 7, 8, FR-009–FR-015, FR-034, FR-037, SC-009, หลักการ II)
// วันนี้คือจันทร์ 7 ธ.ค. 2026
// ตั้งแต่ 002 การจองต้องเข้าสู่ระบบ: book() ใช้บัญชีจาก accountFor ให้เอง ส่วนคำขอที่ยิงตรงส่ง cookie ของบัญชีไปด้วย
// และกฎของชื่อ รหัสนักศึกษา และอีเมลย้ายไปตรวจตอนสมัคร (auth-register.test.js)

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { FIELD_MESSAGES as M, ERROR_MESSAGES } from '../../shared/messages.js';
import {
  setupDb, resetDb, teardown, startApp, api, book, bookingBody, accountFor, insertLoan, findLoan, loanDates, snapshot,
  pool,
} from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
beforeEach(resetDb);
after(teardown);

const LOAN_CODE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;

async function loanCount() {
  const { rows } = await pool.query('SELECT COUNT(*) AS n FROM loans');
  return rows[0].n;
}

test('จองสำเร็จได้ 201 ตามตัวอย่างใน contract และครอบครองทุกวันตามปฏิทิน (US1 ข้อ 2, FR-005, FR-013)', async () => {
  // รับพฤหัส 10 คืนอังคาร 15: 4 วันทำการ แต่ครอบครอง 6 วันรวมเสาร์–อาทิตย์
  const res = await book({
    typeId: 1, pickupDate: '2026-12-10', returnDate: '2026-12-15', fullName: '  สมชาย ใจดี ', studentId: '6501234567',
    email: 'somchai@example.com',
  });
  assert.equal(res.status, 201);
  assert.match(res.body.loanCode, LOAN_CODE);
  assert.deepEqual({ ...res.body, loanCode: 'X' }, {
    loanCode: 'X',
    status: 'booked',
    type: { id: 1, name: 'กล้อง DSLR' },
    assetCode: 'DSLR-001',
    pickupDate: '2026-12-10',
    returnDate: '2026-12-15',
    businessDays: 4,
    fullName: 'สมชาย ใจดี',
    studentIdMasked: '******4567',
  });
  assert.ok(!('email' in res.body));
  assert.deepEqual(await loanDates(res.body.loanCode), [
    '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15',
  ]);
  const row = await findLoan(res.body.loanCode);
  assert.equal(row.email, 'somchai@example.com');
  assert.equal(row.request_id, res.request.requestId);
});

test('รับและคืนวันเดียวกันนับ 1 วันทำการ และรหัสนักศึกษา 8 หลักปิดบังเหลือ 4 หลักท้าย (Edge Cases)', async () => {
  const res = await book({ pickupDate: '2026-12-07', returnDate: '2026-12-07', studentId: '12345678' });
  assert.equal(res.status, 201);
  assert.equal(res.body.businessDays, 1);
  assert.equal(res.body.studentIdMasked, '****5678');
});

test('requestId เดิมส่งซ้ำได้ 200 กับรหัสการยืมเดิม และมีการยืมรายการเดียว (FR-015)', async () => {
  const first = await book();
  assert.equal(first.status, 201);
  const again = await api('POST', '/api/loans', { body: first.request, cookie: first.cookie });
  assert.equal(again.status, 200);
  assert.equal(again.body.loanCode, first.body.loanCode);
  assert.equal(await loanCount(), 1);
});

test('มีการยืมกล้องที่ยังไม่จบ จองกล้องอีกได้ 409 ที่ไม่บอกรายละเอียดการยืมเดิม แต่จองขาตั้งได้ (US1 ข้อ 7, FR-012)', async () => {
  const first = await book({ typeId: 1, studentId: '6501234567' });
  assert.equal(first.status, 201);

  const again = await book({ typeId: 1, studentId: '6501234567', pickupDate: '2026-12-14', returnDate: '2026-12-14' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'ACTIVE_LOAN_SAME_TYPE');
  assert.equal(again.body.error.message, ERROR_MESSAGES.ACTIVE_LOAN_SAME_TYPE);
  const text = JSON.stringify(again.body);
  assert.ok(!text.includes(first.body.loanCode) && !text.includes(first.body.loanCode.replace('-', '')));
  assert.ok(!text.includes(first.body.assetCode));

  // การยืมที่จบแล้ว (picked_up ยังนับว่าไม่จบ) ไม่ขวาง ส่วนประเภทอื่นจองได้เลย
  const tripod = await book({ typeId: 2, studentId: '6501234567' });
  assert.equal(tripod.status, 201);
  assert.equal(await loanCount(), 2);
});

test('รหัสนักศึกษาที่มีของเกินกำหนดคืนจองไม่ได้ทุกประเภท การจองเดิมยังอยู่ และจองได้เมื่อคืนแล้ว (US1 ข้อ 8, FR-037)', async () => {
  const studentId = '6501234567';
  const overdue = await insertLoan({
    assetCode: 'DSLR-001', pickupDate: '2026-12-01', returnDate: '2026-12-04', status: 'picked_up', studentId,
  });
  const existing = await insertLoan({ assetCode: 'TRIPOD-001', pickupDate: '2026-12-14', returnDate: '2026-12-15', studentId });

  for (const typeId of [1, 3, 4]) {
    const res = await book({ typeId, studentId });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'OVERDUE_LOAN');
    assert.equal(res.body.error.message, ERROR_MESSAGES.OVERDUE_LOAN);
    assert.ok(!JSON.stringify(res.body).includes('DSLR-001'));
  }
  assert.equal((await findLoan(existing.loan_code)).status, 'booked');

  await pool.query(
    `UPDATE loans SET status = 'returned', returned_on = '2026-12-07', returned_at = UTC_TIMESTAMP(3) WHERE id = ?`,
    [overdue.id],
  );
  const ok = await book({ typeId: 3, studentId });
  assert.equal(ok.status, 201);
});

test('ของเต็มได้ 409 NO_AVAILABILITY พร้อมจำนวนว่างและทั้งหมด และไม่สร้างการยืม (FR-011)', async () => {
  const range = { typeId: 3, pickupDate: '2026-12-14', returnDate: '2026-12-16' };
  assert.equal((await book(range)).status, 201);
  assert.equal((await book(range)).status, 201);
  const full = await book(range);
  assert.equal(full.status, 409);
  assert.deepEqual(full.body.error, {
    code: 'NO_AVAILABILITY', message: ERROR_MESSAGES.NO_AVAILABILITY, available: 0, total: 2,
  });
  assert.equal(await loanCount(), 2);
});

test('ชิ้นที่ยังอยู่กับการยืมที่เกินกำหนดคืนถูกเลือกเป็นลำดับท้าย (data-model.md "การจอง" ขั้น 3)', async () => {
  await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-01', returnDate: '2026-12-04', status: 'picked_up' });
  const range = { typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16' };
  const codes = [];
  for (let i = 0; i < 3; i += 1) {
    const res = await book(range);
    assert.equal(res.status, 201);
    codes.push(res.body.assetCode);
  }
  assert.deepEqual(codes, ['DSLR-002', 'DSLR-003', 'DSLR-001']);
});

test('ข้อมูลผิดทุกกติกาได้ 400 พร้อมข้อความไทยรายช่อง และไม่เขียนฐานข้อมูลแม้มีการจองที่ไม่มีคนมารับ (FR-034, SC-009)', async () => {
  const noShow = await insertLoan({ assetCode: 'ARD-006', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const valid = bookingBody({ studentId: '6501234567' });
  // สร้างบัญชีก่อนถ่าย snapshot เพราะคำขอที่ไม่ได้เข้าสู่ระบบได้ 401 ก่อนตรวจข้อมูล
  const { cookie } = await accountFor(valid);
  const before = await snapshot();
  const without = (key) => {
    const copy = { ...valid };
    delete copy[key];
    return copy;
  };

  const cases = [
    [without('requestId'), { requestId: M.requestId.invalid }],
    [{ ...valid, requestId: 'not-a-uuid' }, { requestId: M.requestId.invalid }],
    [without('typeId'), { typeId: M.typeId.required }],
    [{ ...valid, typeId: '1' }, { typeId: M.typeId.invalid }],
    [{ ...valid, typeId: 0 }, { typeId: M.typeId.invalid }],
    [{ ...valid, typeId: 99 }, { typeId: M.typeId.notFound }],
    [{ ...valid, pickupDate: '2026-12-12', returnDate: '2026-12-14' }, { pickupDate: M.pickupDate.weekend }],
    [{ ...valid, pickupDate: '2026-12-04' }, { pickupDate: M.pickupDate.past }],
    [{ ...valid, pickupDate: '2026-12-22', returnDate: '2026-12-22' }, { pickupDate: M.pickupDate.tooFar }],
    [{ ...valid, pickupDate: '2026-12-09', returnDate: '2026-12-08' }, { returnDate: M.returnDate.beforePickup }],
    [{ ...valid, pickupDate: '2026-12-14', returnDate: '2026-12-21' }, { returnDate: M.returnDate.tooLong(6) }],
    [{ ...valid, returnDate: 20261209 }, { returnDate: M.returnDate.invalid }],
    [[], {
      requestId: M.requestId.invalid, typeId: M.typeId.required, pickupDate: M.pickupDate.required,
      returnDate: M.returnDate.required,
    }],
  ];
  for (const [body, fields] of cases) {
    const res = await api('POST', '/api/loans', { body, cookie });
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 120));
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(res.body.error.fields, fields, JSON.stringify(body).slice(0, 120));
  }

  const broken = await api('POST', '/api/loans', { rawBody: '{"typeId": 1,', cookie });
  assert.equal(broken.status, 400);
  assert.deepEqual(broken.body.error.fields, { body: M.body.invalidJson });

  const huge = await api('POST', '/api/loans', { body: { ...valid, fullName: 'ก'.repeat(11000) }, cookie });
  assert.equal(huge.status, 400);
  assert.deepEqual(huge.body.error.fields, { body: M.body.tooLarge });

  const notJson = await api('POST', '/api/loans', {
    rawBody: 'typeId=1', headers: { 'Content-Type': 'text/plain' }, cookie,
  });
  assert.equal(notJson.status, 400);
  assert.equal(notJson.body.error.code, 'VALIDATION_ERROR');

  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(noShow.loan_code)).status, 'booked');
});

test('ช่องที่ไม่รู้จักถูกละทิ้ง: ส่ง status, assetCode หรือ loanCode มาเองไม่มีผล (contracts/rest-api.md)', async () => {
  const res = await book({ status: 'returned', assetCode: 'DSLR-003', loanCode: 'AAAA-2222', cancelReason: 'staff' });
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'booked');
  assert.equal(res.body.assetCode, 'DSLR-001');
  assert.notEqual(res.body.loanCode, 'AAAA-2222');
  const row = await findLoan(res.body.loanCode);
  assert.equal(row.cancel_reason, null);
});

test('การจองที่ถูกต้องยกเลิกการจองที่ไม่มีคนมารับก่อนจอง จึงได้ชิ้นที่ว่างแล้ว (FR-036)', async () => {
  // วันนี้ 7 ธ.ค. การจอง DSLR-001 รับ 4 ธ.ค. ถึง 8 ธ.ค. ไม่มีคนมารับ
  await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const res = await book({ typeId: 1, pickupDate: '2026-12-07', returnDate: '2026-12-08' });
  assert.equal(res.status, 201);
  assert.equal(res.body.assetCode, 'DSLR-001');
});
