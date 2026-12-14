// วันปิดทำการ (US4, FR-002, FR-023, FR-030, Edge Cases, หลักการ II)
// วันนี้คือจันทร์ 7 ธ.ค. 2026: พฤหัส 10, ศุกร์ 11, เสาร์ 12, จันทร์ 14, พุธ 16 ธ.ค.

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import {
  CLOSED_DAY_MESSAGE, ERROR_MESSAGES, FIELD_MESSAGES as M, NOT_FOUND_MESSAGES,
} from '../../shared/messages.js';
import { formatLoanCode } from '../../shared/validation.js';
import {
  setupDb, resetDb, teardown, startApp, api, book, insertLoan, loginAdmin, findLoan, loanDates, snapshot, setToday,
} from './helpers.js';

let cookie;
before(async () => {
  await setupDb();
  await startApp();
  cookie = await loginAdmin();
});
beforeEach(resetDb);
after(teardown);

const admin = (method, path, body) => api(method, path, { cookie, body });
const close = (date, note) => admin('POST', '/api/admin/closed-dates', note === undefined ? { date } : { date, note });
const codeOf = (loan) => formatLoanCode(loan.loan_code);
const byCode = (list) => Object.fromEntries(list.map((loan) => [loan.loanCode, loan]));

test('ทุก route ของวันปิดต้องเข้าสู่ระบบเจ้าหน้าที่ก่อน', async () => {
  for (const [method, path] of [
    ['GET', '/api/admin/closed-dates'],
    ['POST', '/api/admin/closed-dates/preview'],
    ['POST', '/api/admin/closed-dates'],
    ['DELETE', '/api/admin/closed-dates/2026-12-10'],
  ]) {
    const res = await api(method, path, { body: method === 'GET' ? undefined : { date: '2026-12-10' } });
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  }
});

test('เพิ่มวันจันทร์–ศุกร์ที่ยังไม่ผ่านพร้อมหมายเหตุได้ 201 และเห็นทั้งในรายการวันปิดและปฏิทินของนักศึกษา (FR-030)', async () => {
  const res = await close('2026-12-10', '  ปิดปรับปรุงห้อง  ');
  assert.equal(res.status, 201);
  assert.deepEqual(res.body, { date: '2026-12-10', note: 'ปิดปรับปรุงห้อง', affected: [] });
  assert.equal((await close('2026-12-07')).status, 201, 'ปิดวันนี้ได้');
  assert.equal((await close('2026-12-11', 'ก'.repeat(100))).status, 201, 'หมายเหตุ 100 ตัวอักษรพอดีผ่าน');

  const list = await admin('GET', '/api/admin/closed-dates');
  assert.equal(list.status, 200);
  assert.deepEqual(list.body, [
    { date: '2026-12-07', note: null },
    { date: '2026-12-10', note: 'ปิดปรับปรุงห้อง' },
    { date: '2026-12-11', note: 'ก'.repeat(100) },
  ]);
  const calendar = await api('GET', '/api/calendar');
  assert.deepEqual(calendar.body.closedDates, list.body);
});

test('รายการวันปิดแสดงเฉพาะวันนี้เป็นต้นไป', async () => {
  assert.equal((await close('2026-12-08')).status, 201);
  setToday('2026-12-09');
  assert.deepEqual((await admin('GET', '/api/admin/closed-dates')).body, []);
});

test('วันเสาร์–อาทิตย์ วันที่ผ่านไปแล้ว รูปแบบวันผิด และหมายเหตุผิด ได้ 400 ทั้งตอนดูผลกระทบและตอนเพิ่ม โดยไม่เปลี่ยนฐานข้อมูล (หลักการ II)', async () => {
  const noShow = await insertLoan({ assetCode: 'ARD-001', pickupDate: '2026-12-04', returnDate: '2026-12-10' });
  const before = await snapshot();
  const cases = [
    [{}, { date: M.date.required }],
    [{ date: '' }, { date: M.date.required }],
    [{ date: '2026-12-12' }, { date: M.date.weekend }],
    [{ date: '2026-12-13' }, { date: M.date.weekend }],
    [{ date: '2026-12-04' }, { date: M.date.past }],
    [{ date: '2026-02-30' }, { date: M.date.invalid }],
    [{ date: '10/12/2026' }, { date: M.date.invalid }],
    [{ date: 20261210 }, { date: M.date.invalid }],
    [{ date: '2026-12-10', note: 'ก'.repeat(101) }, { note: M.note.tooLong }],
    [{ date: '2026-12-10', note: 42 }, { note: M.note.invalid }],
  ];
  for (const path of ['/api/admin/closed-dates/preview', '/api/admin/closed-dates']) {
    for (const [body, fields] of cases) {
      const res = await admin('POST', path, body);
      assert.equal(res.status, 400, `${path} ${JSON.stringify(body)}`);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.deepEqual(res.body.error.fields, fields);
    }
    const array = await admin('POST', path, ['2026-12-10']);
    assert.equal(array.status, 400);
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(noShow.loan_code)).status, 'booked');
});

test('เพิ่มวันเดิมซ้ำได้ 409 ALREADY_CLOSED และไม่ยกเลิกการยืมใด', async () => {
  assert.equal((await close('2026-12-10')).status, 201);
  const loan = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-10', returnDate: '2026-12-11' });
  const before = await snapshot();
  const res = await close('2026-12-10', 'ซ้ำ');
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, { error: { code: 'ALREADY_CLOSED', message: ERROR_MESSAGES.ALREADY_CLOSED } });
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(loan.loan_code)).status, 'booked');
});

test('วันศุกร์ที่มีนัดคืน 2 รายการ: ดูผลกระทบได้ทั้ง 2 รายการโดยยังไม่ยกเลิก แล้วเพิ่มจริงยกเลิกเฉพาะ booked (US4 ข้อ 3, FR-030)', async () => {
  const booked = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-09', returnDate: '2026-12-11' });
  const pickedUp = await insertLoan({ assetCode: 'PROJ-001', pickupDate: '2026-12-07', returnDate: '2026-12-11', status: 'picked_up' });
  await insertLoan({ assetCode: 'DSLR-002', pickupDate: '2026-12-08', returnDate: '2026-12-10' });

  const before = await snapshot();
  const preview = await admin('POST', '/api/admin/closed-dates/preview', { date: '2026-12-11' });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.date, '2026-12-11');
  const previewed = byCode(preview.body.affected);
  assert.deepEqual(Object.keys(previewed).sort(), [codeOf(booked), codeOf(pickedUp)].sort());
  assert.equal(previewed[codeOf(booked)].status, 'booked');
  assert.equal(previewed[codeOf(booked)].email, booked.email);
  assert.equal(previewed[codeOf(pickedUp)].status, 'picked_up');
  assert.deepEqual(await snapshot(), before, 'preview ไม่เปลี่ยนอะไร');

  const res = await close('2026-12-11', 'สัมมนา');
  assert.equal(res.status, 201);
  const affected = byCode(res.body.affected);
  assert.deepEqual(Object.keys(affected).sort(), [codeOf(booked), codeOf(pickedUp)].sort());
  assert.equal(affected[codeOf(booked)].status, 'cancelled');
  assert.equal(affected[codeOf(booked)].cancelReason, 'staff');
  assert.equal(affected[codeOf(pickedUp)].status, 'picked_up');

  const cancelled = await findLoan(booked.loan_code);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancel_reason, 'staff');
  assert.ok(cancelled.cancelled_at instanceof Date);
  assert.deepEqual(await loanDates(booked.loan_code), []);
  assert.equal((await findLoan(pickedUp.loan_code)).status, 'picked_up');
  assert.equal((await loanDates(pickedUp.loan_code)).length, 5);
});

test('การจองที่วันรับตรงวันปิดถูกยกเลิก ส่วนการยืมที่วันปิดอยู่ระหว่างวันรับกับวันคืนไม่เปลี่ยน (Edge Cases)', async () => {
  const startsThatDay = await insertLoan({ assetCode: 'TRIPOD-001', pickupDate: '2026-12-16', returnDate: '2026-12-17' });
  const spans = await insertLoan({ assetCode: 'TRIPOD-002', pickupDate: '2026-12-14', returnDate: '2026-12-18' });
  const res = await close('2026-12-16');
  assert.equal(res.status, 201);
  assert.deepEqual(res.body.affected.map((loan) => loan.loanCode), [codeOf(startsThatDay)]);
  assert.equal((await findLoan(startsThatDay.loan_code)).status, 'cancelled');
  assert.equal((await findLoan(spans.loan_code)).status, 'booked');
  assert.equal((await loanDates(spans.loan_code)).length, 5);
});

test('การจองที่เลยวันรับแล้วถูกยกเลิกด้วยเหตุผล no_show ก่อน ไม่ใช่ staff (FR-036)', async () => {
  const noShow = await insertLoan({ assetCode: 'ARD-001', pickupDate: '2026-12-04', returnDate: '2026-12-10' });
  const res = await close('2026-12-10');
  assert.equal(res.status, 201);
  assert.deepEqual(res.body.affected, []);
  assert.equal((await findLoan(noShow.loan_code)).cancel_reason, 'no_show');
});

test('เลยวันปิดแล้ว รายการ picked_up ที่ยังไม่คืนขึ้นในเกินกำหนดคืน (FR-023)', async () => {
  const pickedUp = await insertLoan({ assetCode: 'PROJ-002', pickupDate: '2026-12-07', returnDate: '2026-12-11', status: 'picked_up' });
  assert.equal((await close('2026-12-11')).status, 201);
  setToday('2026-12-14');
  const day = await admin('GET', '/api/admin/day');
  assert.deepEqual(day.body.overdue.map((loan) => loan.loanCode), [codeOf(pickedUp)]);
});

test('หลังปิดวันพฤหัส พุธถึงจันทร์ถัดไปนับได้ 3 วันทำการ และจองที่วันรับหรือวันคืนตรงวันปิดได้ 400 "วันนั้นห้องปิด" (US4 ข้อ 1–2)', async () => {
  assert.equal((await close('2026-12-10', 'อบรม')).status, 201);
  const availability = await api('GET', '/api/availability?typeId=1&pickupDate=2026-12-09&returnDate=2026-12-14');
  assert.equal(availability.status, 200);
  assert.equal(availability.body.businessDays, 3);

  const pickup = await book({ typeId: 1, pickupDate: '2026-12-10', returnDate: '2026-12-11' });
  assert.equal(pickup.status, 400);
  assert.equal(pickup.body.error.fields.pickupDate, CLOSED_DAY_MESSAGE);
  const ret = await book({ typeId: 1, pickupDate: '2026-12-09', returnDate: '2026-12-10' });
  assert.equal(ret.status, 400);
  assert.equal(ret.body.error.fields.returnDate, CLOSED_DAY_MESSAGE);

  const spanning = await book({ typeId: 1, pickupDate: '2026-12-09', returnDate: '2026-12-14' });
  assert.equal(spanning.status, 201);
  assert.equal(spanning.body.businessDays, 3);
});

test('ลบวันปิดที่มีได้ 204 ที่ไม่มีได้ 404 และรูปแบบผิดได้ 400 โดยไม่เปลี่ยนฐานข้อมูล', async () => {
  assert.equal((await close('2026-12-10')).status, 201);
  const removed = await admin('DELETE', '/api/admin/closed-dates/2026-12-10');
  assert.equal(removed.status, 204);
  assert.deepEqual((await admin('GET', '/api/admin/closed-dates')).body, []);

  const missing = await admin('DELETE', '/api/admin/closed-dates/2026-12-10');
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, { error: { code: 'NOT_FOUND', message: NOT_FOUND_MESSAGES.closedDate } });

  assert.equal((await close('2026-12-11')).status, 201);
  const before = await snapshot();
  for (const bad of ['2026-02-30', '11-12-2026', 'abc', '%20']) {
    const res = await admin('DELETE', `/api/admin/closed-dates/${bad}`);
    assert.equal(res.status, 400, bad);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(res.body.error.fields.date);
  }
  assert.deepEqual(await snapshot(), before);
});

test('ลบวันปิดที่อยู่ในช่วงของการยืมที่มีอยู่แล้ว วันนั้นยังเป็นของการยืมเดิม (Edge Cases)', async () => {
  assert.equal((await close('2026-12-16')).status, 201);
  const spans = await book({ typeId: 2, pickupDate: '2026-12-14', returnDate: '2026-12-18' });
  assert.equal(spans.status, 201);
  assert.ok((await loanDates(spans.body.loanCode)).includes('2026-12-16'));

  assert.equal((await admin('DELETE', '/api/admin/closed-dates/2026-12-16')).status, 204);
  assert.ok((await loanDates(spans.body.loanCode)).includes('2026-12-16'));
  assert.equal((await findLoan(spans.body.loanCode)).status, 'booked');
});
