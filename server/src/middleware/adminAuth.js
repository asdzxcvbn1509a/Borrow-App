// การยืนยันตัวตนของเจ้าหน้าที่ (research R9, FR-020)
// รหัสผ่านมาจาก ADMIN_PASSWORD ใน server/.env.local เท่านั้น และไม่ถูกเก็บหรือ log ที่ใด

import { createHash, timingSafeEqual } from 'node:crypto';

import { unauthenticated } from '../errors.js';

export const SESSION_COOKIE = 'admin_session';

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest();
}

/** เทียบรหัสผ่านโดยใช้เวลาเท่ากันไม่ว่าจะยาวเท่าใดหรือผิดตรงไหน */
export function checkPassword(input, adminPassword) {
  if (typeof input !== 'string' || typeof adminPassword !== 'string' || adminPassword === '') return false;
  return timingSafeEqual(sha256(input), sha256(adminPassword));
}

/** อ่านค่า cookie ชื่อ name จาก header Cookie (ไม่เพิ่ม dependency) */
export function readCookie(header, name) {
  if (typeof header !== 'string') return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index !== -1 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

/** ให้ผ่านเฉพาะคำขอที่มี session ที่ยังไม่หมดอายุ ไม่งั้นตอบ 401 UNAUTHENTICATED */
export function requireAdmin(store) {
  return (req, res, next) => {
    const session = store.get(readCookie(req.headers.cookie, SESSION_COOKIE));
    if (!session) {
      next(unauthenticated());
      return;
    }
    req.adminSession = session;
    next();
  };
}
