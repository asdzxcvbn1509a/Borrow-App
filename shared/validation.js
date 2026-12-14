// กฎตรวจข้อมูลชุดเดียวที่ใช้ทั้งหน้าเว็บและ API (หลักการ II, research R11)
// ตาม "กติกาที่ตรวจในแอป" ใน data-model.md
// ทุกฟังก์ชันคืน { ok, value, fields }: value มีเฉพาะช่องที่รู้จัก ส่วน fields คือข้อความไทยรายช่อง

import { FIELD_MESSAGES as M } from './messages.js';
import {
  isValidISODate,
  isWeekday,
  maxPickupDate,
  countBusinessDays,
  toDateSet,
  MAX_BUSINESS_DAYS,
} from './dates.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STUDENT_ID = /^[0-9]{8,13}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOAN_CODE = /^[2-9A-HJKMNP-Z]{8}$/;
const DIGITS = /^[0-9]{1,5}$/;
const SMALLINT_MAX = 32767;
// :id ของบัญชี (002 data-model.md "กติกาที่ตรวจในแอป") ไม่รับเลข 0 นำหน้า
const ACCOUNT_ID = /^[1-9][0-9]{0,9}$/;
const INTEGER_MAX = 2147483647;

/** นับความยาวแบบเดียวกับ CHAR_LENGTH และ VARCHAR(n) ของ MySQL ที่ใช้ utf8mb4 (นับเป็น code point) */
export function charLength(text) {
  return [...text].length;
}

// ตัวช่วยและตัวตรวจรายช่องด้านล่างถูก export ให้ shared/accountValidation.js ใช้ร่วม จึงไม่ต้องเขียนกฎซ้ำ (002 T008)

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isMissing(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

/** ผลของตัวตรวจทุกตัว: { ok, value, fields } */
export function validationResult(value, fields) {
  return { ok: Object.keys(fields).length === 0, value, fields };
}

const result = validationResult;

function requireToday(today) {
  if (!isValidISODate(today)) throw new TypeError('ต้องส่ง today ในรูป YYYY-MM-DD');
}

// --- ช่องแต่ละแบบ ---

function checkTypeId(raw, fields, { fromQuery }) {
  if (isMissing(raw)) {
    fields.typeId = M.typeId.required;
    return undefined;
  }
  let id;
  if (typeof raw === 'number') id = raw;
  else if (fromQuery && typeof raw === 'string' && DIGITS.test(raw)) id = Number(raw);
  if (!Number.isInteger(id) || id < 1 || id > SMALLINT_MAX) {
    fields.typeId = M.typeId.invalid;
    return undefined;
  }
  return id;
}

export function checkFullName(raw, fields) {
  if (isMissing(raw)) {
    fields.fullName = M.fullName.required;
    return undefined;
  }
  if (typeof raw !== 'string') {
    fields.fullName = M.fullName.length;
    return undefined;
  }
  const name = raw.trim();
  const length = charLength(name);
  if (length < 2 || length > 100) fields.fullName = M.fullName.length;
  return name;
}

export function checkStudentId(raw, fields) {
  if (isMissing(raw)) {
    fields.studentId = M.studentId.required;
    return undefined;
  }
  const id = typeof raw === 'string' ? raw.trim() : '';
  if (!STUDENT_ID.test(id)) fields.studentId = M.studentId.format;
  return id;
}

export function checkEmail(raw, fields) {
  if (isMissing(raw)) {
    fields.email = M.email.required;
    return undefined;
  }
  const email = typeof raw === 'string' ? raw.trim() : '';
  if (charLength(email) > 254) fields.email = M.email.tooLong;
  else if (!EMAIL.test(email)) fields.email = M.email.format;
  return email;
}

/**
 * รหัสผ่านที่ผู้ใช้พิมพ์เพื่อพิสูจน์ตัวตน (เข้าสู่ระบบ หรือรหัสผ่านเดิม): ต้องเป็นข้อความที่ไม่ว่าง
 * ไม่ตัดช่องว่างและไม่ใช้กติกา FR-004 เพราะไม่ได้ตั้งรหัสผ่านใหม่ (002 FR-007)
 */
export function checkPasswordEntered(raw, fields, field) {
  if (typeof raw !== 'string' || raw === '') {
    fields[field] = M[field].required;
    return undefined;
  }
  return raw;
}

function checkRequestId(raw, fields) {
  if (typeof raw !== 'string' || !UUID.test(raw)) {
    fields.requestId = M.requestId.invalid;
    return undefined;
  }
  return raw.toLowerCase();
}

/**
 * ตรวจวันรับและวันคืนตามกฎใน data-model.md:
 * รูปแบบ, วันนี้ ≤ วันรับ ≤ วันนี้ + 14, วันคืน ≥ วันรับ, วันทำการ และ 1–5 วันทำการ
 */
function checkLoanDates(pickupRaw, returnRaw, { today, closedDates }, fields) {
  const closed = toDateSet(closedDates);
  let pickupDate;
  let returnDate;

  if (isMissing(pickupRaw)) fields.pickupDate = M.pickupDate.required;
  else if (!isValidISODate(pickupRaw)) fields.pickupDate = M.pickupDate.invalid;
  else {
    pickupDate = pickupRaw;
    if (pickupDate < today) fields.pickupDate = M.pickupDate.past;
    else if (pickupDate > maxPickupDate(today)) fields.pickupDate = M.pickupDate.tooFar;
    else if (!isWeekday(pickupDate)) fields.pickupDate = M.pickupDate.weekend;
    else if (closed.has(pickupDate)) fields.pickupDate = M.pickupDate.closed;
  }

  if (isMissing(returnRaw)) fields.returnDate = M.returnDate.required;
  else if (!isValidISODate(returnRaw)) fields.returnDate = M.returnDate.invalid;
  else {
    returnDate = returnRaw;
    if (pickupDate !== undefined && returnDate < pickupDate) fields.returnDate = M.returnDate.beforePickup;
    else if (!isWeekday(returnDate)) fields.returnDate = M.returnDate.weekend;
    else if (closed.has(returnDate)) fields.returnDate = M.returnDate.closed;
  }

  if (pickupDate !== undefined && returnDate !== undefined && !fields.pickupDate && !fields.returnDate) {
    const businessDays = countBusinessDays(pickupDate, returnDate, closed);
    if (businessDays < 1 || businessDays > MAX_BUSINESS_DAYS) fields.returnDate = M.returnDate.tooLong(businessDays);
  }

  return { pickupDate, returnDate };
}

// --- ฟังก์ชันที่ใช้จากภายนอก ---

/**
 * ข้อมูลการจอง (POST /api/loans): requestId, typeId, pickupDate และ returnDate
 * ตั้งแต่ 002 ชื่อ รหัสนักศึกษา และอีเมลมาจากบัญชีที่เข้าสู่ระบบ ช่องเหล่านี้ที่แนบมาจึงถูกละทิ้ง (002 FR-015, research R6)
 */
export function validateBooking(input, { today, closedDates } = {}) {
  requireToday(today);
  const src = isPlainObject(input) ? input : {};
  const fields = {};
  const value = {};
  value.requestId = checkRequestId(src.requestId, fields);
  value.typeId = checkTypeId(src.typeId, fields, { fromQuery: false });
  Object.assign(value, checkLoanDates(src.pickupDate, src.returnDate, { today, closedDates }, fields));
  return result(value, fields);
}

/** query ของ GET /api/availability (ค่ามาจาก query string จึงรับ typeId เป็นข้อความตัวเลขได้) */
export function validateAvailabilityQuery(query, { today, closedDates } = {}) {
  requireToday(today);
  const src = isPlainObject(query) ? query : {};
  const fields = {};
  const value = {};
  value.typeId = checkTypeId(src.typeId, fields, { fromQuery: true });
  Object.assign(value, checkLoanDates(src.pickupDate, src.returnDate, { today, closedDates }, fields));
  return result(value, fields);
}

/** วันปิดทำการใหม่: วันจันทร์–ศุกร์ที่ยังไม่ผ่านไป และหมายเหตุไม่เกิน 100 ตัวอักษร (FR-030) */
export function validateClosedDate(input, { today } = {}) {
  requireToday(today);
  const src = isPlainObject(input) ? input : {};
  const fields = {};
  const value = { date: undefined, note: null };

  if (isMissing(src.date)) fields.date = M.date.required;
  else if (!isValidISODate(src.date)) fields.date = M.date.invalid;
  else {
    value.date = src.date;
    if (!isWeekday(src.date)) fields.date = M.date.weekend;
    else if (src.date < today) fields.date = M.date.past;
  }

  if (src.note !== undefined && src.note !== null) {
    if (typeof src.note !== 'string') fields.note = M.note.invalid;
    else {
      const note = src.note.trim();
      if (charLength(note) > 100) fields.note = M.note.tooLong;
      value.note = note === '' ? null : note;
    }
  }
  return result(value, fields);
}

/** วันที่ใน query หรือ path (เช่น ?date= และ /closed-dates/:date) ตรวจเฉพาะรูปแบบ */
export function validateDateParam(raw) {
  const fields = {};
  if (isMissing(raw)) fields.date = M.date.required;
  else if (!isValidISODate(raw)) fields.date = M.date.invalid;
  return result(fields.date ? undefined : raw, fields);
}

/** ตัดช่องว่างและขีดออก แล้วแปลงเป็นตัวใหญ่ */
export function normalizeLoanCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[\s\-‐-―−]+/g, '');
}

/** รหัสที่แปลงแล้วมี 8 ตัวจากชุดที่ไม่มี 0, O, 1, I และ L (research R7) */
export function isValidLoanCode(code) {
  return typeof code === 'string' && LOAN_CODE.test(code);
}

/** แสดงรหัสการยืมเป็น XXXX-XXXX */
export function formatLoanCode(code) {
  const normalized = normalizeLoanCode(code);
  return normalized.length === 8 ? `${normalized.slice(0, 4)}-${normalized.slice(4)}` : normalized;
}

/** รหัสการยืมจากผู้ใช้หรือจาก path (ผลอยู่ในช่อง code) */
export function validateLoanCode(raw) {
  const fields = {};
  const code = normalizeLoanCode(raw);
  if (code === '') fields.code = M.code.required;
  else if (!isValidLoanCode(code)) fields.code = M.code.format;
  return result(fields.code ? undefined : code, fields);
}

// --- 002 ระบบสมาชิกนักศึกษา: ตัวตรวจที่ไม่ใช้รายการรหัสผ่าน ---
// อยู่ในไฟล์นี้แทน accountValidation.js เพราะหน้าเข้าสู่ระบบและหน้าบัญชีนักศึกษาไม่ได้โหลดแบบ lazy
// ถ้า import จาก accountValidation.js รายการรหัสผ่านจะติดไปใน bundle หลัก (research R5)

/** เข้าสู่ระบบนักศึกษา (POST /api/auth/login, FR-007): อีเมลถูกรูปแบบและรหัสผ่านไม่ว่าง */
export function validateLogin(input) {
  const src = isPlainObject(input) ? input : {};
  const fields = {};
  const value = {};
  value.email = checkEmail(src.email, fields);
  value.password = checkPasswordEntered(src.password, fields, 'password');
  return result(value, fields);
}

/**
 * คำค้นบัญชีของเจ้าหน้าที่ (GET /api/admin/accounts?q=, FR-025)
 * ได้ { kind: 'studentId', studentId } หรือ { kind: 'email', email } หลังตัดช่องว่างหัวท้าย
 */
export function validateAccountQuery(raw) {
  const fields = {};
  if (Array.isArray(raw) || isMissing(raw)) {
    fields.q = M.q.required;
    return result(undefined, fields);
  }
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (STUDENT_ID.test(text)) return result({ kind: 'studentId', studentId: text }, fields);
  if (charLength(text) <= 254 && EMAIL.test(text)) return result({ kind: 'email', email: text }, fields);
  fields.q = M.q.format;
  return result(undefined, fields);
}

/** :id ของบัญชีใน path เป็นจำนวนเต็ม 1–2147483647 (ผลอยู่ในช่อง id) */
export function validateAccountId(raw) {
  const fields = {};
  const id = typeof raw === 'string' && ACCOUNT_ID.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(id) || id > INTEGER_MAX) {
    fields.id = M.id.invalid;
    return result(undefined, fields);
  }
  return result(id, fields);
}
