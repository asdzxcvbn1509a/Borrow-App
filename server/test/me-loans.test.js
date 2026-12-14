// การยืมของฉันและการยกเลิกผ่านบัญชี (002 US3, FR-019–FR-024, SC-005–SC-007, research R8)
// GET /api/me/loans และ POST /api/me/loans/:code/cancel วันนี้คือจันทร์ 7 ธ.ค. 2026

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { CANNOT_CANCEL_PICKED_UP_MESSAGE, ERROR_MESSAGES, FIELD_MESSAGES as M } from '../../shared/messages.js';
import { formatLoanCode } from '../../shared/validation.js';
import {
  setupDb, resetDb, teardown, startApp, api, book, insertLoan, findLoan, loanDates, snapshot, pool, registerStudent,
  loginStudent, loginAdmin,
} from './helpers.js';

let adminCookie;
before(async () => {
  await setupDb();
  await startApp();
  adminCookie = await loginAdmin();
});
beforeEach(resetDb);
after(teardown);

/** ฟิลด์ของแต่ละรายการตามตัวอย่าง GET /api/me/loans ใน contracts/rest-api.md */
const ACCOUNT_LOAN_KEYS = [
  'assetCode', 'cancelReason', 'isOverdue', 'loanCode', 'pickupDate', 'returnDate', 'status', 'type',
];
/** ฟิลด์ของ GET /api/loans/:code ของ 001 */
const PUBLIC_KEYS = [
  'assetCode', 'businessDays', 'cancelReason', 'fullName', 'loanCode', 'pickupDate', 'returnDate', 'status',
  'studentIdMasked', 'type',
];
const TYPES = {
  1: { id: 1, name: 'กล้อง DSLR' },
  2: { id: 2, name: 'ขาตั้งกล้อง' },
  3: { id: 3, name: 'โปรเจกเตอร์พกพา' },
  4: { id: 4, name: 'ชุด Arduino' },
};
const NOT_FOUND = { error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND } };
const LOGIN_REQUIRED = { error: { code: 'LOGIN_REQUIRED', message: ERROR_MESSAGES.LOGIN_REQUIRED } };

function myLoans(cookie, options = {}) {
  return api('GET', '/api/me/loans', { cookie, ...options });
}

function cancelMine(code, cookie, options = {}) {
  return api('POST', `/api/me/loans/${code}/cancel`, { cookie, ...options });
}

async function accountIdOf(studentId) {
  const { rows } = await pool.query('SELECT id FROM student_accounts WHERE student_id = ?', [studentId]);
  return rows[0].id;
}

/** รายการในรูปของ GET /api/me/loans จากแถวที่ insertLoan คืน */
function expectedItem(row, typeId, extra = {}) {
  return {
    loanCode: formatLoanCode(row.loan_code),
    status: row.status,
    cancelReason: row.cancel_reason,
    isOverdue: false,
    type: TYPES[typeId],
    assetCode: extra.assetCode,
    pickupDate: row.pickup_date,
    returnDate: row.return_date,
    ...extra,
  };
}

test('ไม่มี cookie หรือ cookie ใช้ไม่ได้ได้ 401 LOGIN_REQUIRED ก่อนตรวจ :code และไม่เปลี่ยนฐานข้อมูล (FR-019, FR-021)', async () => {
  // การจองที่ไม่มีคนมารับ: ถ้าเรียก sweep() ก่อนตรวจสิทธิ์ snapshot จะเปลี่ยน
  const noShow = await insertLoan({ assetCode: 'ARD-006', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const before = await snapshot();
  const requests = [
    ['GET', '/api/me/loans'],
    ['POST', '/api/me/loans/ZZZZ-ZZZZ/cancel'],
    ['POST', '/api/me/loans/abc/cancel'],
    ['POST', `/api/me/loans/${formatLoanCode(noShow.loan_code)}/cancel`],
  ];
  for (const [method, path] of requests) {
    for (const cookie of [undefined, 'student_session=garbage', adminCookie]) {
      const res = await api(method, path, { cookie });
      assert.equal(res.status, 401, `${method} ${path} ${cookie?.split('=')[0]}`);
      assert.deepEqual(res.body, LOGIN_REQUIRED);
    }
  }
  assert.deepEqual(await snapshot(), before);
});

test('บัญชีเห็นการยืมของตัวเองครบทุกสถานะตามลำดับของ FR-020 โดยไม่เห็นของบัญชีอื่นหรือการยืมเก่า และไม่มีข้อมูลส่วนตัว (US3 ข้อ 1, 4 และ 6, FR-019, FR-020, FR-023, SC-005)', async () => {
  const studentId = '6501234567';
  // จองก่อนเพิ่มการยืมที่เกินกำหนดคืน เพราะรหัสที่มีของเกินกำหนดคืนจองไม่ได้ (001 FR-037)
  const booked = await book({ typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16', studentId });
  assert.equal(booked.status, 201);
  const accountId = await accountIdOf(studentId);
  const pickedUp = await insertLoan({
    assetCode: 'PROJ-001', pickupDate: '2026-12-03', returnDate: '2026-12-04', status: 'picked_up', studentId, accountId,
  });
  const returned = await insertLoan({
    assetCode: 'TRIPOD-001', pickupDate: '2026-12-01', returnDate: '2026-12-02', status: 'returned', studentId, accountId,
  });
  const cancelled = await insertLoan({
    assetCode: 'ARD-001', pickupDate: '2026-12-09', returnDate: '2026-12-10', status: 'cancelled', cancelReason: 'staff',
    studentId, accountId,
  });
  // การยืมเก่าที่รหัสนักศึกษาตรงกับ A และการยืมของบัญชี B
  await insertLoan({ assetCode: 'ARD-002', pickupDate: '2026-12-14', returnDate: '2026-12-15', studentId });
  const other = await book({ typeId: 2, pickupDate: '2026-12-08', returnDate: '2026-12-09' });
  assert.equal(other.status, 201);

  const res = await myLoans(booked.cookie);
  assert.equal(res.status, 200);
  // ยังไม่จบเรียงตามวันรับจากใกล้ไปไกล แล้วจึงเป็นรายการที่จบแล้วจากใหม่ไปเก่า
  assert.deepEqual(res.body, [
    expectedItem(pickedUp, 3, { assetCode: 'PROJ-001', isOverdue: true }),
    {
      loanCode: booked.body.loanCode, status: 'booked', cancelReason: null, isOverdue: false, type: TYPES[1],
      assetCode: 'DSLR-001', pickupDate: '2026-12-14', returnDate: '2026-12-16',
    },
    expectedItem(cancelled, 4, { assetCode: 'ARD-001' }),
    expectedItem(returned, 2, { assetCode: 'TRIPOD-001' }),
  ]);
  for (const item of res.body) assert.deepEqual(Object.keys(item).sort(), ACCOUNT_LOAN_KEYS);
  const text = JSON.stringify(res.body);
  for (const secret of [studentId, booked.request.email, booked.request.fullName]) assert.ok(!text.includes(secret), secret);

  const otherList = await myLoans(other.cookie);
  assert.deepEqual(otherList.body.map((item) => item.loanCode), [other.body.loanCode]);
});

test('การยืมที่ถูกเปลี่ยนชิ้นแสดงรหัสครุภัณฑ์ใหม่ การจองที่เลยวันรับขึ้นเป็น cancelled ด้วย no_show และของที่คืนวันนี้ยังไม่เกินกำหนด (Edge Cases, FR-019)', async () => {
  const account = await registerStudent();
  const accountId = await accountIdOf(account.studentId);
  const booked = await book({ typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16' }, { cookie: account.cookie });
  assert.equal(booked.body.assetCode, 'DSLR-001');
  const swap = await api('POST', `/api/admin/loans/${booked.body.loanCode}/swap`, { cookie: adminCookie });
  assert.equal(swap.status, 200);
  assert.equal(swap.body.assetCode, 'DSLR-002');

  const noShow = await insertLoan({
    assetCode: 'TRIPOD-002', pickupDate: '2026-12-04', returnDate: '2026-12-08', studentId: account.studentId, accountId,
  });
  const dueToday = await insertLoan({
    assetCode: 'PROJ-002', pickupDate: '2026-12-03', returnDate: '2026-12-07', status: 'picked_up',
    studentId: account.studentId, accountId,
  });

  const res = await myLoans(account.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.map(({ loanCode, status, cancelReason, isOverdue, assetCode }) => ({ loanCode, status, cancelReason, isOverdue, assetCode })),
    [
      { loanCode: formatLoanCode(dueToday.loan_code), status: 'picked_up', cancelReason: null, isOverdue: false, assetCode: 'PROJ-002' },
      { loanCode: booked.body.loanCode, status: 'booked', cancelReason: null, isOverdue: false, assetCode: 'DSLR-002' },
      { loanCode: formatLoanCode(noShow.loan_code), status: 'cancelled', cancelReason: 'no_show', isOverdue: false, assetCode: 'TRIPOD-002' },
    ],
  );
  assert.equal((await findLoan(noShow.loan_code)).cancel_reason, 'no_show');
});

test('บัญชีที่ยังไม่มีการยืมได้ [] แม้มีการยืมเก่าที่รหัสนักศึกษาตรงกัน (US3 ข้อ 8, FR-023)', async () => {
  const account = await registerStudent();
  await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-14', returnDate: '2026-12-15', studentId: account.studentId });
  const res = await myLoans(account.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
});

test('ยกเลิกการจองของตัวเองได้ 200 ในรูปเดียวกับรายการ คืนทุกวัน และจำนวนว่างเพิ่ม 1 ทันที (US3 ข้อ 2, FR-021, SC-006)', async () => {
  const range = { typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16' };
  const availability = `/api/availability?typeId=1&pickupDate=${range.pickupDate}&returnDate=${range.returnDate}`;
  const booked = await book(range);
  const code = booked.body.loanCode;
  assert.equal((await api('GET', availability)).body.available, 2);

  // รหัสแบบตัวเล็กและเว้นวรรคแทนขีดใช้ได้เหมือน 001
  const res = await cancelMine(encodeURIComponent(code.toLowerCase().replace('-', ' ')), booked.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    loanCode: code, status: 'cancelled', cancelReason: 'student', isOverdue: false, type: TYPES[1],
    assetCode: 'DSLR-001', pickupDate: '2026-12-14', returnDate: '2026-12-16',
  });
  assert.deepEqual(await loanDates(code), []);
  assert.ok((await findLoan(code)).cancelled_at instanceof Date);
  assert.equal((await api('GET', availability)).body.available, 3);
  assert.deepEqual((await myLoans(booked.cookie)).body, [res.body]);
});

test('รหัสของบัญชีอื่น รหัสการยืมเก่า และรหัสที่ไม่มีได้ 404 แบบเดียวกัน และไม่มีอะไรเปลี่ยน (US3 ข้อ 5, FR-022, SC-005)', async () => {
  const account = await registerStudent();
  const other = await book({ typeId: 2, pickupDate: '2026-12-14', returnDate: '2026-12-15' });
  const legacy = await insertLoan({
    assetCode: 'ARD-003', pickupDate: '2026-12-14', returnDate: '2026-12-15', studentId: account.studentId,
  });
  const before = await snapshot();
  for (const code of [other.body.loanCode, formatLoanCode(legacy.loan_code), 'ZZZZ-ZZZZ']) {
    const res = await cancelMine(code, account.cookie);
    assert.equal(res.status, 404, code);
    assert.deepEqual(res.body, NOT_FOUND);
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(other.body.loanCode)).status, 'booked');
});

test('การยืมของตัวเองที่รับแล้ว คืนแล้ว หรือยกเลิกแล้วได้ 409 INVALID_STATE พร้อมสถานะล่าสุด (US3 ข้อ 3)', async () => {
  const account = await registerStudent();
  const accountId = await accountIdOf(account.studentId);
  const owned = { studentId: account.studentId, accountId };
  const pickedUp = await insertLoan({
    assetCode: 'PROJ-001', pickupDate: '2026-12-07', returnDate: '2026-12-09', status: 'picked_up', ...owned,
  });
  const returned = await insertLoan({
    assetCode: 'ARD-002', pickupDate: '2026-12-01', returnDate: '2026-12-03', status: 'returned', ...owned,
  });
  const cancelled = await insertLoan({
    assetCode: 'ARD-001', pickupDate: '2026-12-08', returnDate: '2026-12-09', status: 'cancelled', cancelReason: 'staff',
    ...owned,
  });
  const before = await snapshot();

  const picked = await cancelMine(formatLoanCode(pickedUp.loan_code), account.cookie);
  assert.equal(picked.status, 409);
  assert.deepEqual(picked.body, {
    error: { code: 'INVALID_STATE', message: CANNOT_CANCEL_PICKED_UP_MESSAGE, status: 'picked_up' },
  });
  for (const [loan, status] of [[returned, 'returned'], [cancelled, 'cancelled']]) {
    const res = await cancelMine(formatLoanCode(loan.loan_code), account.cookie);
    assert.equal(res.status, 409, status);
    assert.equal(res.body.error.code, 'INVALID_STATE');
    assert.equal(res.body.error.status, status);
    assert.match(res.body.error.message, /การยืมนี้อยู่ในสถานะ/);
  }
  assert.deepEqual(await snapshot(), before);
});

test(':code ผิดรูปแบบได้ 400 ที่ช่อง code และไม่เปลี่ยนฐานข้อมูล (หลักการ II)', async () => {
  const account = await registerStudent();
  const noShow = await insertLoan({ assetCode: 'ARD-004', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const before = await snapshot();
  for (const [bad, message] of [
    ['K7QX-3MP', M.code.format],
    ['K7QX-3MPO', M.code.format],
    ['abc!defg', M.code.format],
    ['%20', M.code.required],
  ]) {
    const res = await cancelMine(bad, account.cookie);
    assert.equal(res.status, 400, bad);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(res.body.error.fields, { code: message });
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(noShow.loan_code)).status, 'booked');
});

test('ยกเลิกรายการเดียวกันพร้อมกันสองคำขอได้ 200 หนึ่งรายการและ 409 หนึ่งรายการ (Edge Cases)', async () => {
  const booked = await book({ typeId: 3, pickupDate: '2026-12-14', returnDate: '2026-12-15' });
  const responses = await Promise.all([1, 2].map(() => cancelMine(booked.body.loanCode, booked.cookie)));
  assert.deepEqual(responses.map((res) => res.status).sort(), [200, 409]);
  const loser = responses.find((res) => res.status === 409);
  assert.equal(loser.body.error.status, 'cancelled');
  assert.equal((await findLoan(booked.body.loanCode)).cancel_reason, 'student');
});

test('404 ติดกัน 20 ครั้งจาก IP เดียวไม่ได้ 429 และไม่นับในตัวนับรหัสการยืมของ 001 (research R8)', async () => {
  const account = await registerStudent();
  const ip = '10.251.0.1';
  for (let i = 1; i <= 20; i += 1) {
    const res = await cancelMine('ZZZZ-ZZZZ', account.cookie, { ip });
    assert.equal(res.status, 404, `attempt ${i}`);
  }
  assert.equal((await api('GET', '/api/loans/ZZZZ-ZZZZ', { ip })).status, 404);
});

test('บัญชีที่อีเมลกำลังถูกชะลอการเข้าสู่ระบบยังเรียก GET /api/me/loans ได้ (FR-008, quickstart.md Q9)', async () => {
  const account = await registerStudent();
  for (let i = 0; i < 10; i += 1) {
    const res = await api('POST', '/api/auth/login', { body: { email: account.email, password: 'รหัสผ่านที่ผิดแน่นอน' } });
    assert.equal(res.status, 401);
  }
  assert.equal((await loginStudent(account.email, account.password)).status, 429);
  const res = await myLoans(account.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
});

test('GET /api/loans/:code และการยกเลิกด้วยรหัสการยืมของ 001 ยังใช้ได้ทั้งการยืมเก่าและการยืมของบัญชี และยังปิดบังข้อมูลแม้ส่ง cookie นักศึกษามา (US3 ข้อ 7, FR-024, FR-032, SC-007)', async () => {
  const account = await registerStudent();
  const legacy = await insertLoan({
    assetCode: 'DSLR-003', pickupDate: '2026-12-14', returnDate: '2026-12-15', studentId: '6501234567',
    fullName: 'ผู้ยืม เก่า', email: 'legacy@example.com',
  });
  const booked = await book({ typeId: 2, pickupDate: '2026-12-14', returnDate: '2026-12-15' }, { cookie: account.cookie });
  assert.equal(booked.status, 201);

  const cases = [
    [formatLoanCode(legacy.loan_code), ['6501234567', 'legacy@example.com'], '******4567'],
    [booked.body.loanCode, [account.studentId, account.email], `******${account.studentId.slice(-4)}`],
  ];
  for (const [code, secrets, masked] of cases) {
    for (const cookie of [undefined, account.cookie]) {
      const view = await api('GET', `/api/loans/${code}`, { cookie });
      assert.equal(view.status, 200, code);
      assert.deepEqual(Object.keys(view.body).sort(), PUBLIC_KEYS);
      assert.equal(view.body.studentIdMasked, masked);
      const text = JSON.stringify(view.body);
      for (const secret of secrets) assert.ok(!text.includes(secret), secret);
    }
  }

  const cancelled = await api('POST', `/api/loans/${formatLoanCode(legacy.loan_code)}/cancel`);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal(cancelled.body.cancelReason, 'student');
  assert.ok(!JSON.stringify(cancelled.body).includes('legacy@example.com'));
});
