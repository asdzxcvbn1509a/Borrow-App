// กติกาของบัญชีนักศึกษาที่ใช้รายการรหัสผ่านที่ใช้บ่อย (002 FR-001, FR-004, FR-027, FR-033, หลักการ II)
// แยกจาก validation.js เพื่อให้รายการรหัสผ่านอยู่ใน chunk ของหน้าที่ตั้งรหัสผ่านเท่านั้น (research R5)
// ทุกฟังก์ชันคืน { ok, value, fields } แบบเดียวกับ validation.js

import { COMMON_PASSWORDS } from './commonPasswords.js';
import { FIELD_MESSAGES as M } from './messages.js';
import {
  charLength,
  checkEmail,
  checkFullName,
  checkPasswordEntered,
  checkStudentId,
  isPlainObject,
  isValidLoanCode,
  normalizeLoanCode,
  validationResult,
} from './validation.js';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 64;
const COMMON = new Set(COMMON_PASSWORDS);

/** แปลงเพื่อเทียบตามกติกา FR-004: NFKC แล้วเป็นตัวเล็ก */
function comparable(text) {
  return text.normalize('NFKC').toLowerCase();
}

/**
 * รหัสผ่านเหมือนรหัสนักศึกษาตามกติกา FR-004
 * server ใช้ตอนตั้งรหัสผ่านใหม่ด้วยรหัสจากเจ้าหน้าที่ ซึ่งรู้รหัสนักศึกษาหลังตรวจรหัสแล้วเท่านั้น (research R4)
 */
export function isSameAsStudentId(password, studentId) {
  if (typeof password !== 'string' || typeof studentId !== 'string' || studentId.trim() === '') return false;
  return comparable(password) === comparable(studentId.trim());
}

/**
 * รหัสผ่านที่ตั้งใหม่ตามกติกา FR-004 ใช้ข้อความผิดข้อแรกตามลำดับในตาราง "ข้อความรายช่องที่เพิ่ม"
 * คืนรหัสผ่านที่แปลงด้วย NFKC แล้วโดยไม่ตัดช่องว่าง
 * studentId และ email คือค่าที่ใช้เทียบ (ข้ามได้ถ้าไม่มี เช่น ตอนตั้งรหัสผ่านใหม่ซึ่ง server ตรวจรหัสนักศึกษาเอง)
 */
function checkNewPassword(raw, fields, field, { studentId, email } = {}) {
  const messages = M[field];
  if (typeof raw !== 'string' || raw === '') {
    fields[field] = messages.required;
    return undefined;
  }
  const password = raw.normalize('NFKC');
  const length = charLength(password);
  const key = password.toLowerCase();
  if (length < MIN_PASSWORD_LENGTH || length > MAX_PASSWORD_LENGTH) fields[field] = messages.length;
  else if (isSameAsStudentId(password, studentId)) fields[field] = messages.sameAsStudentId;
  else if (typeof email === 'string' && email.trim() !== '' && key === comparable(email.trim())) {
    fields[field] = messages.sameAsEmail;
  } else if (COMMON.has(key)) fields[field] = messages.common;
  return password;
}

/** ช่องยืนยันต้องตรงกับรหัสผ่านใหม่ทุกตัวหลังแปลงด้วย NFKC (ไม่ตัดช่องว่าง) */
function checkConfirmPassword(raw, newPasswordRaw, fields) {
  if (typeof raw !== 'string' || raw === '') {
    fields.confirmPassword = M.confirmPassword.required;
    return;
  }
  const expected = typeof newPasswordRaw === 'string' ? newPasswordRaw.normalize('NFKC') : '';
  if (raw.normalize('NFKC') !== expected) fields.confirmPassword = M.confirmPassword.mismatch;
}

/** รหัสตั้งรหัสผ่านใหม่จากเจ้าหน้าที่: รับแบบมีขีด เว้นวรรค และตัวเล็ก แล้วคืน 8 ตัวแบบไม่มีขีด */
function checkResetCode(raw, fields) {
  const code = normalizeLoanCode(raw);
  if (code === '') {
    fields.resetCode = M.resetCode.required;
    return undefined;
  }
  if (!isValidLoanCode(code)) {
    fields.resetCode = M.resetCode.format;
    return undefined;
  }
  return code;
}

/** สมัครสมาชิก (POST /api/auth/register) */
export function validateRegistration(input) {
  const src = isPlainObject(input) ? input : {};
  const fields = {};
  const value = {};
  value.fullName = checkFullName(src.fullName, fields);
  value.studentId = checkStudentId(src.studentId, fields);
  value.email = checkEmail(src.email, fields);
  value.password = checkNewPassword(src.password, fields, 'password', {
    studentId: value.studentId,
    email: value.email,
  });
  checkConfirmPassword(src.confirmPassword, src.password, fields);
  return validationResult(value, fields);
}

/**
 * ตั้งรหัสผ่านใหม่ด้วยรหัสจากเจ้าหน้าที่ (POST /api/auth/reset-password)
 * เทียบรหัสผ่านใหม่กับอีเมลที่กรอก ส่วนรหัสนักศึกษา server ตรวจหลังตรวจรหัสแล้ว (research R4)
 */
export function validateResetPassword(input) {
  const src = isPlainObject(input) ? input : {};
  const fields = {};
  const value = {};
  value.email = checkEmail(src.email, fields);
  value.resetCode = checkResetCode(src.resetCode, fields);
  value.newPassword = checkNewPassword(src.newPassword, fields, 'newPassword', { email: value.email });
  checkConfirmPassword(src.confirmPassword, src.newPassword, fields);
  return validationResult(value, fields);
}

/**
 * เปลี่ยนรหัสผ่านเอง (POST /api/me/password)
 * account คือรหัสนักศึกษาและอีเมลของบัญชีที่เข้าสู่ระบบอยู่ รหัสผ่านเดิมไม่ใช้กติกา FR-004
 */
export function validatePasswordChange(input, { studentId, email } = {}) {
  const src = isPlainObject(input) ? input : {};
  const fields = {};
  const value = {};
  value.currentPassword = checkPasswordEntered(src.currentPassword, fields, 'currentPassword');
  value.newPassword = checkNewPassword(src.newPassword, fields, 'newPassword', { studentId, email });
  checkConfirmPassword(src.confirmPassword, src.newPassword, fields);
  return validationResult(value, fields);
}
