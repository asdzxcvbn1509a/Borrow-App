// เรียก API แบบ same-origin (research R1) และแปลง error ตามรูปแบบใน contracts/rest-api.md
// หน้าเว็บไม่อ่านตัวแปร env ใดๆ (หลักการ IV)

import { ERROR_MESSAGES, NETWORK_ERROR_MESSAGE, tooManyAttemptsMessage } from '../../shared/messages.js';

/**
 * event ที่ apiFetch ประกาศบน window เมื่อได้ 401 LOGIN_REQUIRED (session นักศึกษาใช้ไม่ได้แล้ว)
 * StudentSessionProvider ฟัง event นี้เพื่อล้างข้อมูลบัญชีแล้วพาไปหน้าเข้าสู่ระบบ (FR-009, research R9)
 */
export const LOGIN_REQUIRED_EVENT = 'student-login-required';

export class ApiError extends Error {
  /** status คือ HTTP status ส่วน details คือข้อมูลอื่นใน body ของ error เช่น available, total และ status ล่าสุดของการยืม */
  constructor({ status, code, message, fields, retryAfter, details }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields ?? {};
    this.retryAfter = retryAfter ?? null;
    this.details = details ?? {};
  }
}

function retryAfterFrom(res, error) {
  if (Number.isFinite(error?.retryAfter)) return error.retryAfter;
  const header = Number(res.headers.get('Retry-After'));
  return Number.isFinite(header) && header > 0 ? header : null;
}

/**
 * ส่งและรับ JSON: คืนข้อมูลเมื่อสำเร็จ, null เมื่อได้ 204
 * และ throw ApiError (status, code, message, fields, retryAfter, details) เมื่อไม่ใช่ 2xx หรือเชื่อมต่อไม่ได้
 */
export async function apiFetch(path, { method = 'GET', body } = {}) {
  const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK', message: NETWORK_ERROR_MESSAGE });
  }
  if (res.status === 204) return null;

  // คำตอบที่ไม่ใช่ JSON (เช่น proxy ต่อ server ไม่ได้) ถือว่าไม่มีข้อมูล
  const data = await res.json().catch(() => null);
  if (res.ok) return data;

  const error = data?.error ?? {};
  // 409 INVALID_STATE มี status ของการยืมใน body จึงเก็บไว้ใน details ไม่ให้ทับ HTTP status
  const { code, message, fields, retryAfter, ...details } = error;
  if (res.status === 401 && code === 'LOGIN_REQUIRED') {
    window.dispatchEvent(new CustomEvent(LOGIN_REQUIRED_EVENT));
  }
  throw new ApiError({
    status: res.status,
    code: code ?? 'INTERNAL',
    message: message ?? ERROR_MESSAGES.INTERNAL,
    fields,
    retryAfter: retryAfterFrom(res, { retryAfter }),
    details,
  });
}

/** ข้อความของ error ใดๆ สำหรับแสดงผล โดย 429 บอกจำนวนนาทีที่ต้องรอ */
export function errorMessage(err) {
  if (!(err instanceof ApiError)) return ERROR_MESSAGES.INTERNAL;
  if (err.code === 'TOO_MANY_ATTEMPTS') return tooManyAttemptsMessage(err.retryAfter);
  return err.message;
}

/**
 * requestId แบบ UUID v4 จาก crypto.getRandomValues (research R8)
 * ไม่ใช้ crypto.randomUUID เพราะมือถือที่เปิดผ่าน http://<IP เครื่อง> ไม่ใช่ secure context
 */
export function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
