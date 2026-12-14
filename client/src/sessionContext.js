// context และตัวช่วยของ session นักศึกษา (contracts/ui-routes.md "session ของนักศึกษา" และ "next", research R9)
// แยกจาก session.jsx เพราะกฎ lint react-refresh/only-export-components ไม่ให้ไฟล์ .jsx export hook หรือฟังก์ชันคู่กับ component
// ข้อมูลบัญชีอยู่ใน memory เท่านั้น ห้ามเก็บในที่เก็บของเบราว์เซอร์ (Web Storage) (FR-005, FR-010)

import { createContext, useContext } from 'react';

export const StudentSessionContext = createContext(null);

/**
 * สถานะ session ของนักศึกษา:
 * - status: 'loading' | 'anonymous' | 'authenticated' | 'error'
 * - account: { fullName, studentId, email } เมื่อ authenticated, expiresAt
 * - refresh(), setSession(sessionResponse), clearSession()
 * - notify(text), notice, dismissNotice() สำหรับ Toast ที่ต้องแสดงหลังเปลี่ยนหน้า
 * - epoch: เพิ่มขึ้นทุกครั้งที่ล้าง session ใช้เป็นส่วนหนึ่งของ key ของหน้า หน้าจึงเริ่มใหม่หลังออกจากระบบ
 */
export function useStudentSession() {
  const value = useContext(StudentSessionContext);
  if (!value) throw new Error('useStudentSession ต้องใช้ภายใน StudentSessionProvider');
  return value;
}

/** หน้าที่ห้ามใช้เป็น next เพราะจะวนกลับมาที่หน้าเข้าสู่ระบบ */
const AUTH_PATHS = ['/login', '/register', '/reset-password'];

/** path ของค่าแบบ hash (ส่วนก่อน ?) ที่ decode แล้วแบบเดียวกับ router */
function pathOf(value) {
  const raw = value.split('?')[0];
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** true เมื่อค่าแบบ hash เป็นหน้าเข้าสู่ระบบ สมัคร หรือตั้งรหัสผ่านใหม่ */
export function isAuthPath(value) {
  return typeof value === 'string' && AUTH_PATHS.includes(pathOf(value));
}

/** ค่า next ที่ใช้ได้: ขึ้นต้นด้วย / และไม่ใช่หน้าเข้าสู่ระบบ สมัคร หรือตั้งรหัสผ่านใหม่ ไม่งั้นคืน "/" */
export function safeNext(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || isAuthPath(value)) return '/';
  return value;
}

/** path ของ hash ปัจจุบันพร้อม query ตามที่อยู่ใน URL เช่น "/?type=1&pickup=2026-12-14" */
export function currentHashPath() {
  const raw = window.location.hash.replace(/^#/, '');
  return raw === '' ? '/' : raw;
}

/** ลิงก์ไปหน้า page ("/login" หรือ "/register") พร้อม next ที่ encode แล้ว (ละไว้เมื่อ next เป็น "/") */
export function authHref(page, next = '/', extra = '') {
  const target = safeNext(next);
  const params = target === '/' ? '' : `next=${encodeURIComponent(target)}`;
  const query = [params, extra].filter(Boolean).join('&');
  return `#${page}${query ? `?${query}` : ''}`;
}
