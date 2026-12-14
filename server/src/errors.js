// รูปแบบ error ของ API ตาม contracts/rest-api.md "รูปแบบข้อผิดพลาด"
// { "error": { "code", "message", ...ข้อมูลเพิ่ม เช่น fields, available, total, status, retryAfter } }

import { ERROR_MESSAGES, FIELD_MESSAGES, invalidStateMessage } from '../../shared/messages.js';
import { isUniqueViolation } from './db.js';

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message ?? ERROR_MESSAGES[code] ?? ERROR_MESSAGES.INTERNAL);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function validationError(fields) {
  return new HttpError(400, 'VALIDATION_ERROR', ERROR_MESSAGES.VALIDATION_ERROR, { fields });
}

/** 409 พร้อมข้อมูลเพิ่ม เช่น conflict('NO_AVAILABILITY', { available, total }) */
export function conflict(code, extra = {}) {
  const { message, ...rest } = extra;
  return new HttpError(409, code, message ?? ERROR_MESSAGES[code], rest);
}

/** 409 INVALID_STATE พร้อมสถานะล่าสุด */
export function invalidState(status, message) {
  return conflict('INVALID_STATE', { status, message: message ?? invalidStateMessage(status) });
}

export function notFound(message = ERROR_MESSAGES.NOT_FOUND) {
  return new HttpError(404, 'NOT_FOUND', message);
}

export function unauthenticated() {
  return new HttpError(401, 'UNAUTHENTICATED');
}

export function wrongPassword() {
  return new HttpError(401, 'WRONG_PASSWORD');
}

// --- 002 ระบบสมาชิกนักศึกษา (contracts/rest-api.md "error code ที่เพิ่ม") ---

/** 401 ไม่มี session นักศึกษาที่ใช้ได้ */
export function loginRequired() {
  return new HttpError(401, 'LOGIN_REQUIRED');
}

/** 401 อีเมลไม่มีบัญชีหรือรหัสผ่านผิด ใช้ข้อความเดียวกันทั้งสองกรณี (FR-007) */
export function invalidCredentials() {
  return new HttpError(401, 'INVALID_CREDENTIALS');
}

/** 401 ทุกกรณีที่ใช้รหัสตั้งรหัสผ่านใหม่ไม่ได้ ใช้ข้อความเดียวกัน (FR-027) */
export function invalidResetCode() {
  return new HttpError(401, 'INVALID_RESET_CODE');
}

/** 409 รหัสนักศึกษาหรืออีเมลซ้ำ พร้อมข้อความของทุกช่องที่ซ้ำ (FR-003) */
export function accountExists(fields) {
  return conflict('ACCOUNT_EXISTS', { fields });
}

/** 409 ลบบัญชีที่ยังมีอุปกรณ์ที่รับไปแล้วไม่ได้ (FR-028) */
export function accountHasPickedUpLoan() {
  return conflict('ACCOUNT_HAS_PICKED_UP_LOAN');
}

/** 429 พร้อมจำนวนวินาทีที่ต้องรอ ซึ่ง error handler ใส่ใน header Retry-After */
export function tooManyAttempts(retryAfterSeconds) {
  return new HttpError(429, 'TOO_MANY_ATTEMPTS', ERROR_MESSAGES.TOO_MANY_ATTEMPTS, { retryAfter: retryAfterSeconds });
}

function isClientError(err) {
  const status = err?.status ?? err?.statusCode;
  return Number.isInteger(status) && status >= 400 && status < 500;
}

function errorBody(code, message, extra = {}) {
  return { error: { code, message, ...extra } };
}

/**
 * แปลง error ใดๆ เป็น { status, headers, body, log }
 * - HttpError ใช้ status และข้อความไทยของมัน
 * - JSON เสียหรือ body เกิน 10 KB เป็น 400 VALIDATION_ERROR
 * - ยืมซ้ำที่หลุดมาถึงตรงนี้ต้องเป็น 409 ไม่ใช่ 500 (หลักการ I)
 * - error อื่นเป็น 500 INTERNAL โดยไม่ส่งรายละเอียดภายใน
 */
export function toErrorResponse(err) {
  if (err instanceof HttpError) {
    const headers = {};
    if (err.extra.retryAfter !== undefined) headers['Retry-After'] = String(err.extra.retryAfter);
    return { status: err.status, headers, body: errorBody(err.code, err.message, err.extra), log: false };
  }
  if (isClientError(err)) {
    // error ของ express.json (body-parser มี type) หรือ path ที่ถอดรหัส %xx ไม่ได้ (URIError จาก router)
    let fields;
    if (typeof err.type !== 'string') fields = { path: FIELD_MESSAGES.path.invalid };
    else if (err.type === 'entity.too.large') fields = { body: FIELD_MESSAGES.body.tooLarge };
    else fields = { body: FIELD_MESSAGES.body.invalidJson };
    return {
      status: 400,
      headers: {},
      body: errorBody('VALIDATION_ERROR', ERROR_MESSAGES.VALIDATION_ERROR, { fields }),
      log: false,
    };
  }
  if (isUniqueViolation(err, 'loan_days_one_loan_per_item_per_day')) {
    return { status: 409, headers: {}, body: errorBody('NO_AVAILABILITY', ERROR_MESSAGES.NO_AVAILABILITY), log: true };
  }
  return { status: 500, headers: {}, body: errorBody('INTERNAL', ERROR_MESSAGES.INTERNAL), log: true };
}
