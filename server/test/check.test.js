// นักศึกษาตรวจสอบหรือยกเลิกด้วยรหัสการยืม (US3, FR-016–FR-019, FR-035, research R10, หลักการ II)
// วันนี้คือจันทร์ 7 ธ.ค. 2026

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { CANNOT_CANCEL_PICKED_UP_MESSAGE, ERROR_MESSAGES, FIELD_MESSAGES as M } from '../../shared/messages.js';
import { formatLoanCode } from '../../shared/validation.js';
import {
  setupDb, resetDb, teardown, startApp, api, book, insertLoan, findLoan, loanDates, snapshot,
} from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
beforeEach(resetDb);
after(teardown);

const PUBLIC_KEYS = [
  'assetCode', 'businessDays', 'cancelReason', 'fullName', 'loanCode', 'pickupDate', 'returnDate', 'status',
  'studentIdMasked', 'type',
];

test('ดูด้วยรหัสที่ถูกได้สถานะและรายละเอียด ไม่ว่าพิมพ์ตัวเล็ก มีช่องว่าง หรือไม่มีขีด โดยไม่มีอีเมลและเห็นรหัสนักศึกษาแค่ 4 หลักท้าย (US3 ข้อ 1, FR-016, FR-035)', async () => {
  const booked = await book({ typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16', studentId: '6501234567' });
  assert.equal(booked.status, 201);
  const code = booked.body.loanCode;
  const raw = code.replace('-', '');

  for (const variant of [code, code.toLowerCase(), raw, `${raw.slice(0, 4)} ${raw.slice(4)}`, ` ${raw.toLowerCase()} `]) {
    const res = await api('GET', `/api/loans/${encodeURIComponent(variant)}`);
    assert.equal(res.status, 200, variant);
    assert.deepEqual(Object.keys(res.body).sort(), PUBLIC_KEYS);
    assert.deepEqual(res.body, {
      loanCode: code,
      status: 'booked',
      cancelReason: null,
      type: { id: 1, name: 'กล้อง DSLR' },
      assetCode: 'DSLR-001',
      pickupDate: '2026-12-14',
      returnDate: '2026-12-16',
      businessDays: 3,
      fullName: booked.request.fullName,
      studentIdMasked: '******4567',
    });
    assert.ok(!JSON.stringify(res.body).includes(booked.request.email));
  }
});

test('รหัสที่ไม่มีอยู่ได้ 404 "ไม่พบการยืมนี้" ทั้งตอนดูและตอนยกเลิก (US3 ข้อ 4)', async () => {
  for (const [method, path] of [['GET', '/api/loans/ZZZZ-ZZZZ'], ['POST', '/api/loans/ZZZZ-ZZZZ/cancel']]) {
    const res = await api(method, path);
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.deepEqual(res.body, { error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND } });
  }
});

test('ยกเลิกการจองได้ cancelled ด้วยเหตุผล student และจำนวนว่างกลับมาทันที (US3 ข้อ 2, FR-017, FR-018)', async () => {
  const range = { typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16' };
  const query = `/api/availability?typeId=1&pickupDate=${range.pickupDate}&returnDate=${range.returnDate}`;
  const booked = await book(range);
  assert.equal((await api('GET', query)).body.available, 2);

  const res = await api('POST', `/api/loans/${booked.body.loanCode.toLowerCase()}/cancel`);
  assert.equal(res.status, 200);
  assert.equal(res.body.loanCode, booked.body.loanCode);
  assert.equal(res.body.status, 'cancelled');
  assert.equal(res.body.cancelReason, 'student');
  assert.ok(!('email' in res.body));
  assert.deepEqual(await loanDates(booked.body.loanCode), []);
  assert.equal((await api('GET', query)).body.available, 3);

  const loan = await findLoan(booked.body.loanCode);
  assert.ok(loan.cancelled_at instanceof Date);
});

test('ยกเลิกรายการที่รับไปแล้วได้ 409 INVALID_STATE พร้อมข้อความให้นำอุปกรณ์มาคืนที่เจ้าหน้าที่ (US3 ข้อ 3)', async () => {
  const loan = await insertLoan({ assetCode: 'PROJ-001', pickupDate: '2026-12-07', returnDate: '2026-12-09', status: 'picked_up' });
  const before = await snapshot();
  const res = await api('POST', `/api/loans/${formatLoanCode(loan.loan_code)}/cancel`);
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, {
    error: { code: 'INVALID_STATE', message: CANNOT_CANCEL_PICKED_UP_MESSAGE, status: 'picked_up' },
  });
  assert.deepEqual(await snapshot(), before);
});

test('ยกเลิกรายการที่ยกเลิกแล้วหรือคืนแล้วได้ 409 พร้อมสถานะล่าสุด (Edge Cases)', async () => {
  const cancelled = await insertLoan({
    assetCode: 'ARD-001', pickupDate: '2026-12-08', returnDate: '2026-12-09', status: 'cancelled', cancelReason: 'staff',
  });
  const returned = await insertLoan({ assetCode: 'ARD-002', pickupDate: '2026-12-01', returnDate: '2026-12-03', status: 'returned' });
  const before = await snapshot();
  for (const [loan, status] of [[cancelled, 'cancelled'], [returned, 'returned']]) {
    const res = await api('POST', `/api/loans/${formatLoanCode(loan.loan_code)}/cancel`);
    assert.equal(res.status, 409, status);
    assert.equal(res.body.error.code, 'INVALID_STATE');
    assert.equal(res.body.error.status, status);
    assert.match(res.body.error.message, /การยืมนี้อยู่ในสถานะ/);

    const view = await api('GET', `/api/loans/${formatLoanCode(loan.loan_code)}`);
    assert.equal(view.body.status, status);
  }
  assert.equal(
    (await api('GET', `/api/loans/${formatLoanCode(cancelled.loan_code)}`)).body.cancelReason,
    'staff',
  );
  assert.deepEqual(await snapshot(), before);
});

test(':code ผิดรูปแบบได้ 400 ที่ช่อง code ทั้งตอนดูและตอนยกเลิก และไม่เปลี่ยนฐานข้อมูล (หลักการ II)', async () => {
  const noShow = await insertLoan({ assetCode: 'ARD-003', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const before = await snapshot();
  for (const suffix of ['', '/cancel']) {
    const method = suffix ? 'POST' : 'GET';
    for (const [bad, message] of [
      ['K7QX-3MP', M.code.format],
      ['K7QX-3MPO', M.code.format],
      ['abc!defg', M.code.format],
      ['%20', M.code.required],
    ]) {
      const res = await api(method, `/api/loans/${bad}${suffix}`);
      assert.equal(res.status, 400, `${method} ${bad}${suffix}`);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.deepEqual(res.body.error.fields, { code: message });
    }
    const percent = await api(method, `/api/loans/%E0%A4%A${suffix}`);
    assert.equal(percent.status, 400, `${method} bad percent-encoding${suffix}`);
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(noShow.loan_code)).status, 'booked');
});

test('ไม่พบหรือผิดรูปแบบรวม 10 ครั้งใน 15 นาที คำขอถัดไปได้ 429 พร้อม Retry-After แม้รหัสถูก และไม่กระทบเครื่องอื่น (FR-019, research R10)', async () => {
  const booked = await book({ typeId: 2, pickupDate: '2026-12-14', returnDate: '2026-12-15' });
  const code = booked.body.loanCode;
  const ip = '10.250.0.1';
  const failures = [
    ['GET', '/api/loans/ZZZZ-ZZZZ', 404],
    ['GET', '/api/loans/abc', 400],
    ['POST', '/api/loans/ZZZZ-ZZZZ/cancel', 404],
    ['POST', '/api/loans/abc/cancel', 400],
  ];
  for (let i = 0; i < 9; i += 1) {
    const [method, path, status] = failures[i % failures.length];
    assert.equal((await api(method, path, { ip })).status, status, `attempt ${i + 1}`);
  }
  // รหัสที่ถูกไม่ล้างตัวนับ
  assert.equal((await api('GET', `/api/loans/${code}`, { ip })).status, 200);
  assert.equal((await api('GET', '/api/loans/ZZZZ-ZZZZ', { ip })).status, 404, 'attempt 10');

  for (const [method, path] of [['GET', `/api/loans/${code}`], ['POST', `/api/loans/${code}/cancel`], ['GET', '/api/loans/abc']]) {
    const locked = await api(method, path, { ip });
    assert.equal(locked.status, 429, `${method} ${path}`);
    assert.equal(locked.body.error.code, 'TOO_MANY_ATTEMPTS');
    assert.equal(locked.body.error.message, ERROR_MESSAGES.TOO_MANY_ATTEMPTS);
    const retryAfter = Number(locked.headers.get('retry-after'));
    assert.ok(retryAfter > 890 && retryAfter <= 900, `Retry-After ${retryAfter}`);
  }
  assert.equal((await findLoan(code)).status, 'booked', 'คำขอที่ถูกล็อกไม่ได้ยกเลิกการจอง');

  const other = await api('GET', `/api/loans/${code}`, { ip: '10.250.0.2' });
  assert.equal(other.status, 200);
});
