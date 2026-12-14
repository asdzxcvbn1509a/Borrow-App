// การกระทำของเจ้าหน้าที่ (US2 ข้อ 3, 4, 5, 7 และ 10, FR-024–FR-029, FR-039, Edge Cases, หลักการ I–II)
// วันนี้คือจันทร์ 7 ธ.ค. 2026

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { FIELD_MESSAGES as M, ERROR_MESSAGES } from '../../shared/messages.js';
import { formatLoanCode } from '../../shared/validation.js';
import {
  setupDb, resetDb, teardown, startApp, api, book, bookingBody, accountFor, insertLoan, loginAdmin, findLoan, loanDates,
  snapshot, setToday, duplicateDays, pool,
} from './helpers.js';

let cookie;
before(async () => {
  await setupDb();
  await startApp();
  cookie = await loginAdmin();
});
beforeEach(resetDb);
after(teardown);

const admin = (method, path) => api(method, path, { cookie });
const action = (loan, name) => admin('POST', `/api/admin/loans/${formatLoanCode(loan.loan_code)}/${name}`);

test('"รับแล้ว" ได้เฉพาะการจองในวันรับ และบันทึกเวลา ส่วนวันอื่นได้ 409 NOT_PICKUP_DAY (US2 ข้อ 3, FR-025, FR-028)', async () => {
  const today = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-07', returnDate: '2026-12-09' });
  const tomorrow = await insertLoan({ assetCode: 'DSLR-002', pickupDate: '2026-12-08', returnDate: '2026-12-09' });

  const ok = await action(today, 'pickup');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'picked_up');
  assert.ok(ok.body.pickedUpAt);
  assert.ok((await findLoan(today.loan_code)).picked_up_at instanceof Date);

  const early = await action(tomorrow, 'pickup');
  assert.equal(early.status, 409);
  assert.deepEqual(early.body.error, { code: 'NOT_PICKUP_DAY', message: ERROR_MESSAGES.NOT_PICKUP_DAY });
  assert.equal((await findLoan(tomorrow.loan_code)).status, 'booked');

  const again = await action(today, 'pickup');
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'INVALID_STATE');
  assert.equal(again.body.error.status, 'picked_up');
});

test('"คืนแล้ว" ก่อนวันคืน: returnedOn เป็นวันนี้ วันหลังจากนั้นว่างให้จอง แต่วันนี้ยังเป็นของการยืมเดิม (US2 ข้อ 4, FR-026)', async () => {
  const loan = await insertLoan({ assetCode: 'PROJ-001', pickupDate: '2026-12-07', returnDate: '2026-12-11', status: 'picked_up' });
  // อีกเครื่องรับไปแล้ว (ถ้ายังเป็น booked จะถูกยกเลิกเพราะไม่มารับเมื่อขึ้นวันพุธ)
  await insertLoan({ assetCode: 'PROJ-002', pickupDate: '2026-12-07', returnDate: '2026-12-11', status: 'picked_up' });
  setToday('2026-12-09');

  const res = await action(loan, 'return');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'returned');
  assert.equal(res.body.returnedOn, '2026-12-09');
  assert.ok(res.body.returnedAt);
  assert.deepEqual(await loanDates(loan.loan_code), ['2026-12-07', '2026-12-08', '2026-12-09']);

  const sameDay = await book({ typeId: 3, pickupDate: '2026-12-09', returnDate: '2026-12-10' });
  assert.equal(sameDay.status, 409);
  const thursday = await book({ typeId: 3, pickupDate: '2026-12-10', returnDate: '2026-12-11' });
  assert.equal(thursday.status, 201);
  assert.equal(thursday.body.assetCode, 'PROJ-001');
});

test('เจ้าหน้าที่ยกเลิกการจองได้ cancelled ด้วยเหตุผล staff และทุกวันว่าง (US2 ข้อ 5, FR-027)', async () => {
  const loan = await insertLoan({ assetCode: 'TRIPOD-001', pickupDate: '2026-12-14', returnDate: '2026-12-16' });
  const res = await action(loan, 'cancel');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'cancelled');
  assert.equal(res.body.cancelReason, 'staff');
  assert.ok(res.body.cancelledAt);
  assert.deepEqual(await loanDates(loan.loan_code), []);
});

test('ยกเลิกรายการที่ยกเลิกแล้วหรือคืนแล้ว หรือคืนรายการที่ยังไม่รับ ได้ 409 INVALID_STATE พร้อมสถานะล่าสุด (Edge Cases)', async () => {
  const cancelled = await insertLoan({
    assetCode: 'ARD-001', pickupDate: '2026-12-07', returnDate: '2026-12-08', status: 'cancelled', cancelReason: 'student',
  });
  const returned = await insertLoan({ assetCode: 'ARD-002', pickupDate: '2026-12-01', returnDate: '2026-12-03', status: 'returned' });
  const booked = await insertLoan({ assetCode: 'ARD-003', pickupDate: '2026-12-07', returnDate: '2026-12-08' });
  const before = await snapshot();
  for (const [loan, name, status] of [
    [cancelled, 'cancel', 'cancelled'],
    [returned, 'cancel', 'returned'],
    [returned, 'pickup', 'returned'],
    [booked, 'return', 'booked'],
    [cancelled, 'swap', 'cancelled'],
  ]) {
    const res = await action(loan, name);
    assert.equal(res.status, 409, `${name} ${status}`);
    assert.equal(res.body.error.code, 'INVALID_STATE');
    assert.equal(res.body.error.status, status);
    assert.match(res.body.error.message, /การยืมนี้อยู่ในสถานะ/);
  }
  assert.deepEqual(await snapshot(), before);
});

test('GET /api/admin/loans/:code ได้รายละเอียดเต็ม รวมอีเมล รหัสนักศึกษา เวลาทุกสถานะ และประวัติเปลี่ยนชิ้น (US2 ข้อ 7, FR-024)', async () => {
  const booked = await book({ typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16', studentId: '6501234567' });
  const res = await api('GET', `/api/admin/loans/${booked.body.loanCode.toLowerCase().replace('-', ' ')}`, { cookie });
  assert.equal(res.status, 200);
  assert.equal(res.body.loanCode, booked.body.loanCode);
  assert.equal(res.body.studentId, '6501234567');
  assert.equal(res.body.email, booked.request.email);
  assert.equal(res.body.assetCode, 'DSLR-001');
  assert.equal(res.body.status, 'booked');
  assert.equal(res.body.cancelReason, null);
  assert.ok(res.body.createdAt);
  assert.equal(res.body.pickedUpAt, null);
  assert.equal(res.body.returnedAt, null);
  assert.equal(res.body.cancelledAt, null);
  assert.equal(res.body.returnedOn, null);
  assert.deepEqual(res.body.swaps, []);

  const missing = await admin('GET', '/api/admin/loans/ZZZZ-ZZZZ');
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, { error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND } });
});

test('"เปลี่ยนชิ้น" ได้ชิ้นอื่นประเภทเดียวกันที่ว่างครบทุกวัน และบันทึกประวัติ (US2 ข้อ 10, FR-039)', async () => {
  await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-01', returnDate: '2026-12-04', status: 'picked_up' });
  const loan = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-07', returnDate: '2026-12-09' });

  const res = await action(loan, 'swap');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'booked');
  assert.equal(res.body.assetCode, 'DSLR-002');
  const { rows } = await pool.query(
    `SELECT f.asset_code AS from_code, t.asset_code AS to_code, s.swapped_at
       FROM equipment_swaps s JOIN equipment f ON f.id = s.from_equipment_id JOIN equipment t ON t.id = s.to_equipment_id
      WHERE s.loan_id = ?`,
    [loan.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].from_code, 'DSLR-001');
  assert.equal(rows[0].to_code, 'DSLR-002');
  assert.ok(rows[0].swapped_at instanceof Date);

  const { rows: days } = await pool.query(
    `SELECT DISTINCT e.asset_code FROM loan_days d JOIN equipment e ON e.id = d.equipment_id WHERE d.loan_id = ?`,
    [loan.id],
  );
  assert.deepEqual(days.map((r) => r.asset_code), ['DSLR-002']);

  const detail = await admin('GET', `/api/admin/loans/${formatLoanCode(loan.loan_code)}`);
  assert.equal(detail.body.swaps.length, 1);
  assert.equal(detail.body.swaps[0].fromAssetCode, 'DSLR-001');
  assert.equal(detail.body.swaps[0].toAssetCode, 'DSLR-002');
  assert.ok(detail.body.swaps[0].swappedAt);
  await assert.doesNotReject(async () => assert.deepEqual(await duplicateDays(), []));
});

test('"เปลี่ยนชิ้น" ไม่มีชิ้นว่างครบทุกวัน (หรือชิ้นที่ว่างยังมีของค้างอยู่) ได้ 409 NO_ALTERNATIVE โดยไม่เปลี่ยนอะไร', async () => {
  const loan = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-14', returnDate: '2026-12-16' });
  await insertLoan({ assetCode: 'DSLR-002', pickupDate: '2026-12-16', returnDate: '2026-12-17' });
  await insertLoan({ assetCode: 'DSLR-003', pickupDate: '2026-12-01', returnDate: '2026-12-08', status: 'picked_up' });
  const before = await snapshot();
  const res = await action(loan, 'swap');
  assert.equal(res.status, 409);
  assert.deepEqual(res.body.error, { code: 'NO_ALTERNATIVE', message: ERROR_MESSAGES.NO_ALTERNATIVE });
  assert.deepEqual(await snapshot(), before);
});

test('"รับแล้ว" กับ "ยกเลิก" รายการเดียวกันพร้อมกัน สำเร็จครั้งเดียว อีกครั้งได้ 409 INVALID_STATE (FR-028)', async () => {
  for (let round = 0; round < 5; round += 1) {
    await resetDb();
    const loan = await insertLoan({ assetCode: 'TRIPOD-002', pickupDate: '2026-12-07', returnDate: '2026-12-08' });
    const [pickup, cancel] = await Promise.all([action(loan, 'pickup'), action(loan, 'cancel')]);
    const statuses = [pickup.status, cancel.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    const loser = pickup.status === 409 ? pickup : cancel;
    assert.equal(loser.body.error.code, 'INVALID_STATE');
    const final = await findLoan(loan.loan_code);
    assert.equal(loser.body.error.status, final.status);
  }
});

test('"เปลี่ยนชิ้น" พร้อมกับการจองที่แย่งชิ้นว่างตัวสุดท้าย ได้ชิ้นนั้นเพียงฝ่ายเดียว (Edge Cases)', async () => {
  for (let round = 0; round < 5; round += 1) {
    await resetDb();
    // DSLR-003 เป็นชิ้นเดียวที่ทั้งสองฝ่ายใช้ได้: DSLR-001 ยังติดการจองอื่นวันพฤหัส จึงจอง 14–17 ไม่ได้แม้เปลี่ยนชิ้นแล้ว
    const loan = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-14', returnDate: '2026-12-16' });
    await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-17', returnDate: '2026-12-17' });
    await insertLoan({ assetCode: 'DSLR-002', pickupDate: '2026-12-14', returnDate: '2026-12-17' });
    // สร้างบัญชีของผู้จองก่อน (002) คำขอจองจึงเริ่มพร้อมกับ "เปลี่ยนชิ้น" จริง
    const body = bookingBody({ typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-17' });
    await accountFor(body);
    const [swap, booking] = await Promise.all([action(loan, 'swap'), book(body)]);
    const winners = [swap.status === 200, booking.status === 201].filter(Boolean).length;
    assert.equal(winners, 1, `swap ${swap.status} booking ${booking.status}`);
    if (swap.status === 200) {
      assert.equal(swap.body.assetCode, 'DSLR-003');
      assert.equal(booking.body.error.code, 'NO_AVAILABILITY');
    } else {
      assert.equal(swap.body.error.code, 'NO_ALTERNATIVE');
      assert.equal(booking.body.assetCode, 'DSLR-003');
    }
    assert.deepEqual(await duplicateDays(), []);
  }
});

test(':code ผิดรูปแบบในทุก route ของการยืมได้ 400 และไม่เปลี่ยนฐานข้อมูล ส่วนรหัสที่ไม่มีได้ 404 (หลักการ II)', async () => {
  const noShow = await insertLoan({ assetCode: 'ARD-004', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const before = await snapshot();
  const routes = [
    ['GET', ''], ['POST', '/pickup'], ['POST', '/return'], ['POST', '/cancel'], ['POST', '/swap'],
  ];
  for (const [method, suffix] of routes) {
    for (const bad of ['K7QX-3MP', 'K7QX-3MPO', 'abc!defg', '%20']) {
      const res = await admin(method, `/api/admin/loans/${bad}${suffix}`);
      assert.equal(res.status, 400, `${method} ${bad}${suffix}`);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.fields.code === M.code.format || res.body.error.fields.code === M.code.required);
    }
    const percent = await admin(method, `/api/admin/loans/%E0%A4%A${suffix}`);
    assert.equal(percent.status, 400, `${method} bad percent-encoding${suffix}`);
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(noShow.loan_code)).status, 'booked');

  for (const [method, suffix] of routes) {
    const res = await admin(method, `/api/admin/loans/ZZZZ-ZZZZ${suffix}`);
    assert.equal(res.status, 404, `${method} ZZZZ-ZZZZ${suffix}`);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  }
});
