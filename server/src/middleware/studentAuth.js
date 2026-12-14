// การเข้าสู่ระบบของนักศึกษา (FR-009, FR-012, FR-032, research R2)
// cookie และ middleware แยกจากของเจ้าหน้าที่ route ของเจ้าหน้าที่ไม่อ่าน cookie นี้เลย

import { loginRequired } from '../errors.js';
import { findStudentSession } from '../studentSessions.js';
import { readCookie } from './adminAuth.js';

export const STUDENT_COOKIE = 'student_session';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** cookie ตาม contracts/rest-api.md "ข้อตกลงที่เพิ่ม" ใส่ Secure เมื่อคำขอมาทาง https */
function cookieOptions(req) {
  return { httpOnly: true, sameSite: 'strict', path: '/api', secure: req.secure };
}

export function setStudentCookie(res, req, token) {
  res.cookie(STUDENT_COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_TTL_MS });
}

export function clearStudentCookie(res, req) {
  res.clearCookie(STUDENT_COOKIE, cookieOptions(req));
}

/** token ใน cookie ของคำขอ หรือ undefined */
export function readStudentToken(req) {
  return readCookie(req.headers.cookie, STUDENT_COOKIE);
}

/** session ที่ยังใช้ได้ของคำขอนี้ หรือ null */
export function readStudentSession(pool, req) {
  return findStudentSession(pool, readStudentToken(req));
}

/** ให้ผ่านเฉพาะคำขอที่มี session นักศึกษาที่ใช้ได้ ไม่งั้นตอบ 401 LOGIN_REQUIRED ก่อนตรวจข้อมูลอื่น */
export function requireStudent(pool) {
  return async (req, res, next) => {
    const session = await readStudentSession(pool, req);
    if (!session) throw loginRequired();
    req.student = session;
    next();
  };
}

/** รูป "ข้อมูล session" ของ contracts/rest-api.md ไม่มี id token หรือ hash ใดๆ */
export function toSessionResponse(session) {
  if (!session) return { authenticated: false };
  const { fullName, studentId, email, expiresAt } = session;
  return {
    authenticated: true,
    account: { fullName, studentId, email },
    expiresAt: new Date(expiresAt).toISOString(),
  };
}
