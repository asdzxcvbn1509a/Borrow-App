import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateBooking,
  validateAvailabilityQuery,
  validateClosedDate,
  validateDateParam,
  validateLoanCode,
  normalizeLoanCode,
  isValidLoanCode,
  formatLoanCode,
  validateLogin,
  validateAccountQuery,
  validateAccountId,
} from '../validation.js';
import { FIELD_MESSAGES as M, CLOSED_DAY_MESSAGE } from '../messages.js';

// วันนี้ = จันทร์ 7 ธ.ค. 2026 และพฤหัสที่ 10 เป็นวันปิด
const TODAY = '2026-12-07';
const ctx = { today: TODAY, closedDates: [{ date: '2026-12-10', note: 'วันรัฐธรรมนูญ' }] };
const THAI = /[฀-๿]/;

// ตั้งแต่ 002 การจองไม่รับชื่อ รหัสนักศึกษา และอีเมล (ใช้ของบัญชี) กฎของสามช่องนี้ย้ายไปอยู่ใน accountValidation.test.js
const valid = {
  requestId: '9b2f6c1e-4d7a-4b8e-9a51-2c3d4e5f6a7b',
  typeId: 1,
  pickupDate: '2026-12-14',
  returnDate: '2026-12-16',
};
const bookingKeys = Object.keys(valid).sort();

function booking(overrides) {
  return validateBooking({ ...valid, ...overrides }, ctx);
}

function assertOnlyFieldError(result, field, message) {
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result.fields), [field], JSON.stringify(result.fields));
  if (message !== undefined) assert.equal(result.fields[field], message);
  assert.match(result.fields[field], THAI);
}

test('การจองที่ถูกต้องผ่าน และ value มีเฉพาะช่องที่รู้จัก', () => {
  const result = validateBooking({ ...valid, status: 'returned', equipmentId: 9, isAdmin: true }, ctx);
  assert.equal(result.ok, true);
  assert.deepEqual(result.fields, {});
  assert.deepEqual(Object.keys(result.value).sort(), bookingKeys);
  assert.equal(result.value.typeId, 1);
});

test('ชื่อ รหัสนักศึกษา และอีเมลที่แนบมาถูกละทิ้ง ทั้งค่าที่ถูกและผิด โดยไม่มีข้อความผิด (002 FR-015, research R6)', () => {
  const personal = [
    { fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' },
    { fullName: 'ก', studentId: '12', email: 'no-at-sign' },
    { fullName: '   ', studentId: '', email: '' },
    { fullName: null, studentId: null, email: null },
    { fullName: 12345, studentId: 6501234567, email: ['a@b.co'] },
    { fullName: 'ก'.repeat(101), studentId: '６５０１２３４５６７', email: `${'a'.repeat(250)}@x.co` },
  ];
  for (const extra of personal) {
    const result = booking(extra);
    assert.equal(result.ok, true, JSON.stringify(extra));
    assert.deepEqual(result.fields, {});
    assert.deepEqual(Object.keys(result.value).sort(), bookingKeys);
  }
});

test('requestId ต้องเป็น UUID', () => {
  assert.equal(booking({ requestId: '9B2F6C1E-4D7A-4B8E-9A51-2C3D4E5F6A7B' }).ok, true);
  for (const bad of [undefined, '', 'abc', '9b2f6c1e4d7a4b8e9a512c3d4e5f6a7b', 123, null]) {
    assertOnlyFieldError(booking({ requestId: bad }), 'requestId', M.requestId.invalid);
  }
});

test('typeId ต้องเป็นจำนวนเต็มบวก (หลักการ II)', () => {
  assert.equal(booking({ typeId: 4 }).ok, true);
  assertOnlyFieldError(booking({ typeId: undefined }), 'typeId', M.typeId.required);
  for (const bad of [0, -1, 1.5, '1', 'abc', 40000, true, null, [1]]) {
    assertOnlyFieldError(booking({ typeId: bad }), 'typeId');
  }
});

test('pickupDate และ returnDate ต้องเป็นวันที่ YYYY-MM-DD ที่มีอยู่จริง', () => {
  assertOnlyFieldError(booking({ pickupDate: '' }), 'pickupDate', M.pickupDate.required);
  assertOnlyFieldError(booking({ returnDate: undefined }), 'returnDate', M.returnDate.required);
  for (const bad of ['2026-02-30', '2026/12/14', '14-12-2026', '2026-12-14T00:00:00Z', 20261214]) {
    assertOnlyFieldError(booking({ pickupDate: bad }), 'pickupDate', M.pickupDate.invalid);
    assertOnlyFieldError(booking({ returnDate: bad }), 'returnDate', M.returnDate.invalid);
  }
});

test('วันนี้ ≤ วันรับ ≤ วันนี้ + 14 วัน (FR-004)', () => {
  assert.equal(booking({ pickupDate: TODAY, returnDate: TODAY }).ok, true);
  assert.equal(booking({ pickupDate: '2026-12-21', returnDate: '2026-12-21' }).ok, true);
  assertOnlyFieldError(booking({ pickupDate: '2026-12-04', returnDate: '2026-12-07' }), 'pickupDate', M.pickupDate.past);
  assertOnlyFieldError(booking({ pickupDate: '2026-12-22', returnDate: '2026-12-22' }), 'pickupDate', M.pickupDate.tooFar);
});

test('วันคืนต้องไม่ก่อนวันรับ', () => {
  assertOnlyFieldError(booking({ pickupDate: '2026-12-16', returnDate: '2026-12-15' }), 'returnDate', M.returnDate.beforePickup);
});

test('วันรับและวันคืนต้องเป็นวันจันทร์–ศุกร์', () => {
  assertOnlyFieldError(booking({ pickupDate: '2026-12-12', returnDate: '2026-12-14' }), 'pickupDate', M.pickupDate.weekend);
  assertOnlyFieldError(booking({ pickupDate: '2026-12-11', returnDate: '2026-12-13' }), 'returnDate', M.returnDate.weekend);
});

test('วันรับหรือวันคืนที่เป็นวันปิดถูกปฏิเสธว่าวันนั้นห้องปิด (US4 ข้อ 1)', () => {
  assertOnlyFieldError(booking({ pickupDate: '2026-12-10', returnDate: '2026-12-11' }), 'pickupDate', CLOSED_DAY_MESSAGE);
  assertOnlyFieldError(booking({ pickupDate: '2026-12-09', returnDate: '2026-12-10' }), 'returnDate', CLOSED_DAY_MESSAGE);
  assert.match(CLOSED_DAY_MESSAGE, /วันนั้นห้องปิด/);
});

test('จำนวนวันทำการต้องอยู่ระหว่าง 1–5 วัน (FR-003)', () => {
  assert.equal(booking({ pickupDate: '2026-12-14', returnDate: '2026-12-18' }).ok, true); // 5 วัน
  assert.equal(booking({ pickupDate: '2026-12-17', returnDate: '2026-12-22' }).ok, true); // พฤหัส → อังคาร = 4
  assert.equal(booking({ pickupDate: '2026-12-09', returnDate: '2026-12-14' }).ok, true); // ข้ามวันปิด = 3
  const sixDays = booking({ pickupDate: '2026-12-14', returnDate: '2026-12-21' });
  assertOnlyFieldError(sixDays, 'returnDate', M.returnDate.tooLong(6));
  const longWithClosed = validateBooking(
    { ...valid, pickupDate: '2026-12-07', returnDate: '2026-12-14' },
    { today: TODAY, closedDates: [] },
  );
  assertOnlyFieldError(longWithClosed, 'returnDate', M.returnDate.tooLong(6));
  // วันคืนไกลมากก็ยังตอบได้ทันที
  assertOnlyFieldError(booking({ returnDate: '9999-12-31' }), 'returnDate');
});

test('ผิดหลายช่องได้ข้อความครบทุกช่องของการจองในครั้งเดียว และทุกข้อความเป็นภาษาไทย', () => {
  const result = validateBooking({}, ctx);
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result.fields).sort(), bookingKeys);
  for (const message of Object.values(result.fields)) assert.match(message, THAI);

  // ชื่อ รหัสนักศึกษา และอีเมลที่ผิดไม่มีข้อความ เพราะการจองไม่อ่านช่องเหล่านี้
  const mixed = booking({ fullName: 'ก', studentId: '12', email: 'x', requestId: 'abc', typeId: 0, pickupDate: '2026-12-12' });
  assert.deepEqual(Object.keys(mixed.fields).sort(), ['pickupDate', 'requestId', 'typeId']);
});

test('input ที่ไม่ใช่ object ถูกปฏิเสธทุกช่อง', () => {
  for (const bad of [null, undefined, [], 'สมชาย', 42]) {
    const result = validateBooking(bad, ctx);
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.fields).sort(), bookingKeys);
  }
});

test('validateAvailabilityQuery รับค่าจาก query string และใช้กฎวันเดียวกับการจอง', () => {
  const ok = validateAvailabilityQuery({ typeId: '1', pickupDate: '2026-12-14', returnDate: '2026-12-16', extra: 'x' }, ctx);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, { typeId: 1, pickupDate: '2026-12-14', returnDate: '2026-12-16' });
  assert.equal(validateAvailabilityQuery({ typeId: 2, pickupDate: '2026-12-14', returnDate: '2026-12-14' }, ctx).ok, true);

  const empty = validateAvailabilityQuery({}, ctx);
  assert.deepEqual(Object.keys(empty.fields).sort(), ['pickupDate', 'returnDate', 'typeId']);
  for (const bad of ['abc', '0', '-1', '1.5', '1e2', '99999', ['1', '2']]) {
    const result = validateAvailabilityQuery({ typeId: bad, pickupDate: '2026-12-14', returnDate: '2026-12-16' }, ctx);
    assertOnlyFieldError(result, 'typeId');
  }
  const saturday = validateAvailabilityQuery({ typeId: '1', pickupDate: '2026-12-12', returnDate: '2026-12-14' }, ctx);
  assertOnlyFieldError(saturday, 'pickupDate', M.pickupDate.weekend);
  const tooLong = validateAvailabilityQuery({ typeId: '1', pickupDate: '2026-12-14', returnDate: '2026-12-21' }, ctx);
  assertOnlyFieldError(tooLong, 'returnDate', M.returnDate.tooLong(6));
});

test('validateClosedDate: วันจันทร์–ศุกร์ที่ยังไม่ผ่านไป และหมายเหตุไม่เกิน 100 ตัวอักษร', () => {
  const ok = validateClosedDate({ date: '2026-12-10', note: '  วันรัฐธรรมนูญ  ', extra: 1 }, { today: TODAY });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, { date: '2026-12-10', note: 'วันรัฐธรรมนูญ' });
  assert.deepEqual(validateClosedDate({ date: TODAY }, { today: TODAY }).value, { date: TODAY, note: null });
  assert.equal(validateClosedDate({ date: TODAY, note: '' }, { today: TODAY }).value.note, null);
  assert.equal(validateClosedDate({ date: TODAY, note: null }, { today: TODAY }).ok, true);
  assert.equal(validateClosedDate({ date: TODAY, note: 'ก'.repeat(100) }, { today: TODAY }).ok, true);

  assertOnlyFieldError(validateClosedDate({}, { today: TODAY }), 'date', M.date.required);
  assertOnlyFieldError(validateClosedDate({ date: '2026-12-32' }, { today: TODAY }), 'date', M.date.invalid);
  assertOnlyFieldError(validateClosedDate({ date: '2026-12-12' }, { today: TODAY }), 'date', M.date.weekend);
  assertOnlyFieldError(validateClosedDate({ date: '2026-12-04' }, { today: TODAY }), 'date', M.date.past);
  assertOnlyFieldError(validateClosedDate({ date: TODAY, note: 'ก'.repeat(101) }, { today: TODAY }), 'note', M.note.tooLong);
  assertOnlyFieldError(validateClosedDate({ date: TODAY, note: 123 }, { today: TODAY }), 'note', M.note.invalid);
  assert.equal(validateClosedDate(null, { today: TODAY }).ok, false);
});

test('validateDateParam ตรวจเฉพาะรูปแบบวันที่', () => {
  assert.deepEqual(validateDateParam('2026-12-12'), { ok: true, value: '2026-12-12', fields: {} });
  assertOnlyFieldError(validateDateParam(undefined), 'date', M.date.required);
  assertOnlyFieldError(validateDateParam('2026-13-01'), 'date', M.date.invalid);
  assertOnlyFieldError(validateDateParam(['2026-12-12']), 'date', M.date.invalid);
});

test('รหัสการยืม: ไม่สนตัวเล็กตัวใหญ่ ช่องว่าง หรือขีด และไม่มีตัวที่สับสนกัน', () => {
  assert.equal(normalizeLoanCode('k7qx 3mpa'), 'K7QX3MPA');
  assert.equal(normalizeLoanCode('K7QX-3MPA'), 'K7QX3MPA');
  assert.equal(normalizeLoanCode(' k7qx–3mpa '), 'K7QX3MPA');
  assert.equal(normalizeLoanCode(12345678), '');
  assert.equal(isValidLoanCode('K7QX3MPA'), true);
  for (const bad of ['K7QX3MP0', 'K7QX3MPO', 'K7QX3MP1', 'K7QX3MPI', 'K7QX3MPL', 'K7QX3MP', 'K7QX3MPAA', 'k7qx3mpa', 'K7QX-3MPA', '']) {
    assert.equal(isValidLoanCode(bad), false, bad);
  }
  assert.equal(formatLoanCode('K7QX3MPA'), 'K7QX-3MPA');
  assert.equal(formatLoanCode('k7qx 3mpa'), 'K7QX-3MPA');

  assert.deepEqual(validateLoanCode('k7qx-3mpa'), { ok: true, value: 'K7QX3MPA', fields: {} });
  assertOnlyFieldError(validateLoanCode(''), 'code', M.code.required);
  assertOnlyFieldError(validateLoanCode(undefined), 'code', M.code.required);
  assertOnlyFieldError(validateLoanCode('K7QX-3MP0'), 'code', M.code.format);
  assertOnlyFieldError(validateLoanCode('ABC'), 'code', M.code.format);
});

// --- 002 ระบบสมาชิกนักศึกษา: ตัวตรวจที่ไม่ใช้รายการรหัสผ่าน (FR-007, FR-025, FR-031) ---

test('validateLogin: อีเมลถูกรูปแบบ (ตัดช่องว่าง) และรหัสผ่านเป็นข้อความไม่ว่างโดยไม่ใช้กติกา FR-004', () => {
  const ok = validateLogin({ email: '  Somchai@Example.com ', password: ' 1234567 ', remember: true });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, { email: 'Somchai@Example.com', password: ' 1234567 ' });
  // รหัสผ่านสั้น อยู่ในรายการ หรือเป็นช่องว่างล้วนก็ส่งไปตรวจกับบัญชีได้
  for (const password of ['1234567', 'password', 'x', '        ']) {
    assert.equal(validateLogin({ email: 'a@b.co', password }).ok, true, password);
  }

  assertOnlyFieldError(validateLogin({ password: 'x' }), 'email', M.email.required);
  assertOnlyFieldError(validateLogin({ email: 'somchai', password: 'x' }), 'email', M.email.format);
  for (const bad of [undefined, null, '', 12345678, ['x']]) {
    assertOnlyFieldError(validateLogin({ email: 'a@b.co', password: bad }), 'password', M.password.required);
  }
  for (const bad of [{}, [], null, 'x']) {
    assert.deepEqual(Object.keys(validateLogin(bad).fields).sort(), ['email', 'password']);
  }
});

test('validateAccountQuery: รหัสนักศึกษา 8–13 หลัก หรืออีเมล (ตัดช่องว่าง)', () => {
  assert.deepEqual(validateAccountQuery('6501234567'), {
    ok: true,
    value: { kind: 'studentId', studentId: '6501234567' },
    fields: {},
  });
  assert.deepEqual(validateAccountQuery(' 12345678 ').value, { kind: 'studentId', studentId: '12345678' });
  assert.deepEqual(validateAccountQuery('  Somchai@Example.com ').value, { kind: 'email', email: 'Somchai@Example.com' });

  for (const missing of [undefined, null, '', '   ', ['6501234567', 'a@b.co'], ['6501234567']]) {
    assertOnlyFieldError(validateAccountQuery(missing), 'q', M.q.required);
  }
  for (const bad of ['1234567', '12345678901234', 'สมชาย', 'somchai', '65012345a7', { q: '6501234567' }, 6501234567]) {
    assertOnlyFieldError(validateAccountQuery(bad), 'q', M.q.format);
  }
});

test('validateAccountId: จำนวนเต็ม 1–2147483647 ตามตาราง "กติกาที่ตรวจในแอป" ของ data-model.md', () => {
  assert.deepEqual(validateAccountId('1'), { ok: true, value: 1, fields: {} });
  assert.deepEqual(validateAccountId('2147483647'), { ok: true, value: 2147483647, fields: {} });
  for (const bad of ['0', '2147483648', '1.5', '-1', '1e3', 'abc', '', ' 1', '01', undefined, ['1'], 1]) {
    assertOnlyFieldError(validateAccountId(bad), 'id', M.id.invalid);
  }
});
