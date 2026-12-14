// unit test ของกติกาบัญชีนักศึกษาและรายการรหัสผ่านที่ใช้บ่อย (002 FR-001, FR-004, FR-031, SC-010, research R5)
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { COMMON_PASSWORDS } from '../commonPasswords.js';
import { validateRegistration, validateResetPassword, validatePasswordChange } from '../accountValidation.js';
import { FIELD_MESSAGES as M } from '../messages.js';

const THAI = /[฀-๿]/;
const PASSWORD = 'ทะเลสีครามยามเช้า';

const valid = {
  fullName: 'สมชาย ใจดี',
  studentId: '6501234567',
  email: 'somchai@example.com',
  password: PASSWORD,
  confirmPassword: PASSWORD,
};

function registration(overrides) {
  return validateRegistration({ ...valid, ...overrides });
}

/** รหัสผ่านใหม่ที่ใส่ทั้งสองช่องเหมือนกัน */
function withPassword(password, overrides = {}) {
  return registration({ password, confirmPassword: password, ...overrides });
}

function assertOnlyFieldError(result, field, message) {
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result.fields), [field], JSON.stringify(result.fields));
  if (message !== undefined) assert.equal(result.fields[field], message);
  assert.match(result.fields[field], THAI);
}

// --- รายการรหัสผ่านที่ใช้บ่อย (research R5) ---

test('COMMON_PASSWORDS มีอย่างน้อย 3,000 รายการที่ยาว 8–64 ตัวอักษร เป็นตัวเล็ก ผ่าน NFKC แล้ว และไม่ซ้ำ', () => {
  assert.ok(COMMON_PASSWORDS.length >= 3000, `มี ${COMMON_PASSWORDS.length} รายการ`);
  assert.ok(Object.isFrozen(COMMON_PASSWORDS));
  assert.equal(new Set(COMMON_PASSWORDS).size, COMMON_PASSWORDS.length);
  for (const entry of COMMON_PASSWORDS) {
    assert.equal(typeof entry, 'string');
    const length = [...entry].length;
    assert.ok(length >= 8 && length <= 64, entry);
    assert.equal(entry, entry.toLowerCase(), entry);
    assert.equal(entry, entry.normalize('NFKC'), entry);
  }
  for (const example of ['12345678', 'password', 'qwerty123']) assert.ok(COMMON_PASSWORDS.includes(example), example);
});

// --- validateRegistration ---

test('สมัคร: ข้อมูลครบผ่าน และ value มีเฉพาะชื่อ รหัสนักศึกษา อีเมล และรหัสผ่าน', () => {
  const result = validateRegistration({ ...valid, id: 7, passwordHash: 'scrypt$x', isAdmin: true });
  assert.equal(result.ok, true);
  assert.deepEqual(result.fields, {});
  assert.deepEqual(result.value, {
    fullName: 'สมชาย ใจดี',
    studentId: '6501234567',
    email: 'somchai@example.com',
    password: PASSWORD,
  });
});

test('สมัคร: ตัดช่องว่างหัวท้ายของชื่อ รหัสนักศึกษา และอีเมล แต่รหัสผ่านไม่ถูกตัดและผ่าน NFKC', () => {
  const spaced = `  ${PASSWORD} `;
  const result = registration({
    fullName: '  สมชาย ใจดี  ',
    studentId: ' 6501234567 ',
    email: ' Somchai@Example.com ',
    password: spaced,
    confirmPassword: spaced,
  });
  assert.equal(result.ok, true, JSON.stringify(result.fields));
  assert.equal(result.value.fullName, 'สมชาย ใจดี');
  assert.equal(result.value.studentId, '6501234567');
  // อีเมลเก็บตามที่พิมพ์หลังตัดช่องว่าง ส่วนการเทียบแบบไม่สนตัวพิมพ์ทำที่ server
  assert.equal(result.value.email, 'Somchai@Example.com');
  assert.equal(result.value.password, spaced);

  const fullWidth = 'Ｓｕｎｓｅｔ　Ｂｅａｃｈ';
  const normalized = withPassword(fullWidth);
  assert.equal(normalized.ok, true, JSON.stringify(normalized.fields));
  assert.equal(normalized.value.password, 'Sunset Beach');
});

test('รหัสผ่าน: ไม่กรอกหรือไม่ใช่ข้อความ', () => {
  for (const bad of [undefined, null, '', 12345678, ['ทะเลสีครามยามเช้า'], { a: 1 }, true]) {
    const result = registration({ password: bad });
    assert.equal(result.fields.password, M.password.required, JSON.stringify(bad));
    assert.match(result.fields.password, THAI);
  }
});

test('รหัสผ่าน: ยาว 8–64 ตัวอักษรนับแบบ code point ทั้งภาษาไทยและอีโมจิ', () => {
  for (const ok of ['ก'.repeat(8), 'ก'.repeat(64), '😀'.repeat(8), '😀'.repeat(64), 'river stone 42']) {
    const result = withPassword(ok);
    assert.equal(result.ok, true, `${ok}: ${JSON.stringify(result.fields)}`);
  }
  for (const bad of ['1234567', 'ก'.repeat(7), '😀'.repeat(7), 'ข'.repeat(65), '😀'.repeat(65)]) {
    assertOnlyFieldError(withPassword(bad), 'password', M.password.length);
  }
  // ช่องว่างนับเป็นตัวอักษร และไม่ถูกตัดก่อนนับ
  assert.equal(withPassword('       ก').ok, true);
  assertOnlyFieldError(withPassword('ก      '), 'password', M.password.length);
});

test('รหัสผ่าน: ห้ามเหมือนรหัสนักศึกษา และห้ามเหมือนอีเมลแม้ตัวพิมพ์ต่างกัน', () => {
  assertOnlyFieldError(withPassword('6501234567'), 'password', M.password.sameAsStudentId);
  // ตัวเลขเต็มความกว้างเหมือนรหัสนักศึกษาหลังแปลงด้วย NFKC
  assertOnlyFieldError(withPassword('６５０１２３４５６７'), 'password', M.password.sameAsStudentId);
  assertOnlyFieldError(withPassword('somchai@example.com'), 'password', M.password.sameAsEmail);
  assertOnlyFieldError(withPassword('SOMCHAI@Example.COM'), 'password', M.password.sameAsEmail);
  assertOnlyFieldError(withPassword('somchai@example.com', { email: '  Somchai@Example.com  ' }), 'password', M.password.sameAsEmail);
  // ส่วนหนึ่งของอีเมลไม่ถือว่าเหมือนอีเมล
  assert.equal(withPassword('somchai@example').ok, true);
});

test('รหัสผ่าน: ห้ามอยู่ในรายการรหัสผ่านที่ใช้บ่อย โดยเทียบหลังเป็นตัวเล็ก', () => {
  assertOnlyFieldError(withPassword('12345678'), 'password', M.password.common);
  assertOnlyFieldError(withPassword('Password'), 'password', M.password.common);
  assertOnlyFieldError(withPassword('QWERTY123'), 'password', M.password.common);
});

test('รหัสผ่านที่ผิดหลายข้อแสดงเฉพาะข้อแรกตามลำดับในตาราง', () => {
  // 12345678 เหมือนรหัสนักศึกษาและอยู่ในรายการด้วย จึงได้ข้อความเรื่องรหัสนักศึกษา
  assertOnlyFieldError(withPassword('12345678', { studentId: '12345678' }), 'password', M.password.sameAsStudentId);
  // อีเมลที่อยู่ในรายการด้วย (ถ้ามี) ก็ได้ข้อความเรื่องอีเมลก่อนเรื่องรายการ
  const listedEmail = COMMON_PASSWORDS.find((entry) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry));
  if (listedEmail) {
    assertOnlyFieldError(withPassword(listedEmail, { email: listedEmail }), 'password', M.password.sameAsEmail);
  }
});

test('ยืนยันรหัสผ่าน: ไม่กรอก ไม่ตรงกัน และต่างกันแค่ช่องว่างท้าย', () => {
  for (const bad of [undefined, '', null, 42]) {
    assertOnlyFieldError(registration({ confirmPassword: bad }), 'confirmPassword', M.confirmPassword.required);
  }
  assertOnlyFieldError(registration({ confirmPassword: 'ทะเลสีครามยามค่ำ' }), 'confirmPassword', M.confirmPassword.mismatch);
  assertOnlyFieldError(registration({ confirmPassword: `${PASSWORD} ` }), 'confirmPassword', M.confirmPassword.mismatch);
  assertOnlyFieldError(registration({ confirmPassword: PASSWORD.toUpperCase() + 'A' }), 'confirmPassword', M.confirmPassword.mismatch);
});

test('สระอำ (U+0E33) กับนิคหิต + สระอา (U+0E4D U+0E32) ถือเป็นรหัสผ่านเดียวกัน', () => {
  const saraAm = 'น้ำใจงามยามเช้า';
  const nikhahitSaraAa = 'น้ําใจงามยามเช้า';
  assert.notEqual(saraAm, nikhahitSaraAa);
  const result = registration({ password: saraAm, confirmPassword: nikhahitSaraAa });
  assert.equal(result.ok, true, JSON.stringify(result.fields));
  assert.equal(result.value.password, nikhahitSaraAa.normalize('NFKC'));
  assert.equal(result.value.password, saraAm.normalize('NFKC'));
});

// กรณีของชื่อ รหัสนักศึกษา และอีเมลที่ย้ายมาจาก validateBooking (002 T033)

test('fullName: ตัดช่องว่างแล้วยาว 2–100 ตัวอักษร', () => {
  assert.equal(registration({ fullName: 'สม' }).ok, true);
  assert.equal(registration({ fullName: 'ก'.repeat(100) }).ok, true);
  assertOnlyFieldError(registration({ fullName: '' }), 'fullName', M.fullName.required);
  assertOnlyFieldError(registration({ fullName: '   ' }), 'fullName', M.fullName.required);
  assertOnlyFieldError(registration({ fullName: undefined }), 'fullName', M.fullName.required);
  assertOnlyFieldError(registration({ fullName: 'ก' }), 'fullName', M.fullName.length);
  assertOnlyFieldError(registration({ fullName: ' ก ' }), 'fullName', M.fullName.length);
  assertOnlyFieldError(registration({ fullName: 'ก'.repeat(101) }), 'fullName', M.fullName.length);
  assertOnlyFieldError(registration({ fullName: 12345 }), 'fullName');
  assertOnlyFieldError(registration({ fullName: ['สมชาย'] }), 'fullName');
});

test('ความยาวของชื่อนับแบบเดียวกับ CHAR_LENGTH ของ MySQL ที่ใช้ utf8mb4 (นับเป็น code point)', () => {
  assert.equal(registration({ fullName: '😀'.repeat(100) }).ok, true);
  assertOnlyFieldError(registration({ fullName: '😀'.repeat(101) }), 'fullName', M.fullName.length);
});

test('studentId: ตัวเลข 8–13 หลัก', () => {
  assert.equal(registration({ studentId: '12345679' }).ok, true);
  assert.equal(registration({ studentId: '1234567890123' }).ok, true);
  assertOnlyFieldError(registration({ studentId: '' }), 'studentId', M.studentId.required);
  assertOnlyFieldError(registration({ studentId: '1234567' }), 'studentId', M.studentId.format);
  assertOnlyFieldError(registration({ studentId: '12345678901234' }), 'studentId', M.studentId.format);
  assertOnlyFieldError(registration({ studentId: '65012345a7' }), 'studentId', M.studentId.format);
  assertOnlyFieldError(registration({ studentId: '650 1234567' }), 'studentId', M.studentId.format);
  assertOnlyFieldError(registration({ studentId: '６５０１２３４５６７' }), 'studentId', M.studentId.format);
  assertOnlyFieldError(registration({ studentId: 6501234567 }), 'studentId');
});

test('email: รูปแบบถูกต้องและยาวไม่เกิน 254 ตัวอักษร', () => {
  assert.equal(registration({ email: 'a@b.co' }).ok, true);
  assert.equal(registration({ email: 'นักศึกษา@มหาวิทยาลัย.ไทย' }).ok, true);
  const local = 'a'.repeat(64);
  const longOk = `${local}@${'b'.repeat(254 - 64 - 1 - 4)}.com`;
  assert.equal([...longOk].length, 254);
  assert.equal(registration({ email: longOk }).ok, true);
  assertOnlyFieldError(registration({ email: `${local}@${'b'.repeat(254 - 64 - 4)}.com` }), 'email', M.email.tooLong);
  assertOnlyFieldError(registration({ email: '' }), 'email', M.email.required);
  for (const bad of ['abc', 'a@b', '@b.co', 'a@.co', 'a b@c.co', 'a@b c.co', 'a@@b.co']) {
    assertOnlyFieldError(registration({ email: bad }), 'email', M.email.format);
  }
  assertOnlyFieldError(registration({ email: 42 }), 'email');
});

test('สมัคร: ผิดหลายช่องได้ครบทุกช่องในครั้งเดียว ข้อความเป็นภาษาไทย และ body ที่ไม่ใช่ object ถือเป็น object ว่าง', () => {
  const keys = ['confirmPassword', 'email', 'fullName', 'password', 'studentId'];
  for (const input of [{}, [], null, undefined, 'สมชาย', 42]) {
    const result = validateRegistration(input);
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.fields).sort(), keys, JSON.stringify(input));
    for (const message of Object.values(result.fields)) assert.match(message, THAI);
  }
  const mixed = registration({ fullName: 'ก', email: 'x', password: '1234567' });
  assert.deepEqual(Object.keys(mixed.fields).sort(), ['confirmPassword', 'email', 'fullName', 'password']);
});

// --- validateResetPassword ---

const reset = {
  email: 'somchai@example.com',
  resetCode: 'K7QX-3MPA',
  newPassword: PASSWORD,
  confirmPassword: PASSWORD,
};

function resetPassword(overrides) {
  return validateResetPassword({ ...reset, ...overrides });
}

test('ตั้งรหัสผ่านใหม่: รับรหัสแบบมีขีด เว้นวรรค ไม่มีขีด และตัวเล็ก แล้ว value มีเฉพาะช่องที่รู้จัก', () => {
  for (const code of ['k7qx-3mpa', 'K7QX 3MPA', 'k7qx3mpa', ' K7QX-3MPA ']) {
    const result = resetPassword({ resetCode: code, studentId: '6501234567', extra: true });
    assert.equal(result.ok, true, `${code}: ${JSON.stringify(result.fields)}`);
    assert.deepEqual(result.value, { email: 'somchai@example.com', resetCode: 'K7QX3MPA', newPassword: PASSWORD });
  }
  assert.equal(resetPassword({ email: ' Somchai@Example.com ' }).value.email, 'Somchai@Example.com');
});

test('ตั้งรหัสผ่านใหม่: รหัสต้องมี 8 ตัวจากชุดของรหัสการยืม', () => {
  for (const bad of [undefined, '', '   ', 12345678]) {
    assertOnlyFieldError(resetPassword({ resetCode: bad }), 'resetCode', M.resetCode.required);
  }
  for (const bad of ['K7QX-3MP0', 'K7QX-3MPO', 'K7QX-3MP1', 'K7QX-3MPI', 'K7QX-3MPL', 'K7QX-3MP', 'K7QX-3MPAA', 'ABC']) {
    assertOnlyFieldError(resetPassword({ resetCode: bad }), 'resetCode', M.resetCode.format);
  }
});

test('ตั้งรหัสผ่านใหม่: ตรวจรหัสผ่านใหม่กับอีเมลที่กรอก แต่ไม่ตรวจกับรหัสนักศึกษา (research R4)', () => {
  const sameAsEmail = 'SOMCHAI@example.com';
  assertOnlyFieldError(
    resetPassword({ newPassword: sameAsEmail, confirmPassword: sameAsEmail }),
    'newPassword',
    M.newPassword.sameAsEmail,
  );
  const digits = '6501234567';
  assert.equal(resetPassword({ newPassword: digits, confirmPassword: digits }).ok, true);
  assertOnlyFieldError(resetPassword({ newPassword: 'Password', confirmPassword: 'Password' }), 'newPassword', M.newPassword.common);
  assertOnlyFieldError(resetPassword({ newPassword: '1234567', confirmPassword: '1234567' }), 'newPassword', M.newPassword.length);
  // ไม่กรอกรหัสผ่านใหม่แต่กรอกช่องยืนยัน: แจ้งทั้งสองช่อง
  assert.deepEqual(resetPassword({ newPassword: undefined }).fields, {
    newPassword: M.newPassword.required,
    confirmPassword: M.confirmPassword.mismatch,
  });
  assertOnlyFieldError(resetPassword({ confirmPassword: `${PASSWORD} ` }), 'confirmPassword', M.confirmPassword.mismatch);
  assertOnlyFieldError(resetPassword({ confirmPassword: '' }), 'confirmPassword', M.confirmPassword.required);
});

test('ตั้งรหัสผ่านใหม่: ผิดหลายช่องได้ครบทุกช่อง และ body ที่ไม่ใช่ object ถือเป็น object ว่าง', () => {
  const keys = ['confirmPassword', 'email', 'newPassword', 'resetCode'];
  for (const input of [{}, [], null, 'x']) {
    const result = validateResetPassword(input);
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.fields).sort(), keys);
    for (const message of Object.values(result.fields)) assert.match(message, THAI);
  }
});

// --- validatePasswordChange ---

const account = { studentId: '6501234567', email: 'Somchai@Example.com' };
const change = { currentPassword: 'รหัสเดิมของฉัน', newPassword: PASSWORD, confirmPassword: PASSWORD };

function passwordChange(overrides) {
  return validatePasswordChange({ ...change, ...overrides }, account);
}

test('เปลี่ยนรหัสผ่าน: ข้อมูลครบผ่าน และ value มีเฉพาะรหัสผ่านเดิมกับรหัสผ่านใหม่', () => {
  const result = passwordChange({ studentId: '1', email: 'x@y.z' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { currentPassword: 'รหัสเดิมของฉัน', newPassword: PASSWORD });
});

test('เปลี่ยนรหัสผ่าน: รหัสผ่านเดิมไม่ใช้กติกา FR-004 แต่ต้องกรอก', () => {
  for (const current of ['1234567', 'password', ' x ', '6501234567']) {
    const result = passwordChange({ currentPassword: current });
    assert.equal(result.ok, true, current);
    assert.equal(result.value.currentPassword, current);
  }
  for (const bad of [undefined, '', null, 42]) {
    assertOnlyFieldError(passwordChange({ currentPassword: bad }), 'currentPassword', M.currentPassword.required);
  }
});

test('เปลี่ยนรหัสผ่าน: รหัสผ่านใหม่เทียบกับรหัสนักศึกษาและอีเมลของบัญชี', () => {
  assertOnlyFieldError(
    passwordChange({ newPassword: '6501234567', confirmPassword: '6501234567' }),
    'newPassword',
    M.newPassword.sameAsStudentId,
  );
  assertOnlyFieldError(
    passwordChange({ newPassword: 'somchai@example.com', confirmPassword: 'somchai@example.com' }),
    'newPassword',
    M.newPassword.sameAsEmail,
  );
  assertOnlyFieldError(passwordChange({ newPassword: '12345678', confirmPassword: '12345678' }), 'newPassword', M.newPassword.common);
  assertOnlyFieldError(passwordChange({ confirmPassword: 'อย่างอื่น' }), 'confirmPassword', M.confirmPassword.mismatch);
});

test('เปลี่ยนรหัสผ่าน: ผิดหลายช่องได้ครบทุกช่อง และ body ที่ไม่ใช่ object ถือเป็น object ว่าง', () => {
  const keys = ['confirmPassword', 'currentPassword', 'newPassword'];
  for (const input of [{}, [], null, 7]) {
    const result = validatePasswordChange(input, account);
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.fields).sort(), keys);
    for (const message of Object.values(result.fields)) assert.match(message, THAI);
  }
});
