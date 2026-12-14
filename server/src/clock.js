// "วันนี้" ตามเวลา Asia/Bangkok (research R5)
// test เปลี่ยนวันได้ด้วย TEST_TODAY เฉพาะเมื่อ NODE_ENV=test (research R14) และอ่านค่าใหม่ทุกครั้งที่เรียก

import { todayInBangkok } from '../../shared/dates.js';

export function today() {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_TODAY) return process.env.TEST_TODAY;
  return todayInBangkok(new Date());
}

export const clock = { today };
