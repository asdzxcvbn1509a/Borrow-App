// รูปแบบการแสดงผล: วันที่แบบไทย (ปี พ.ศ.) ตามเวลา Asia/Bangkok และรหัสการยืม XXXX-XXXX (FR-031, research R13)

import { isValidISODate, TIME_ZONE } from '../../shared/dates.js';
import { formatLoanCode } from '../../shared/validation.js';

export { formatLoanCode };

const thaiDate = new Intl.DateTimeFormat('th-TH', {
  timeZone: TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const thaiDateTime = new Intl.DateTimeFormat('th-TH', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** "จันทร์ 7 ธ.ค. 2569" จากวันที่ YYYY-MM-DD */
export function formatThaiDate(isoDate) {
  if (!isValidISODate(isoDate)) return isoDate ?? '';
  // เที่ยงวันตามเวลาไทย จึงได้วันเดียวกันไม่ว่าเครื่องตั้งเขตเวลาใด
  return thaiDate.format(new Date(`${isoDate}T12:00:00+07:00`));
}

const thaiTime = new Intl.DateTimeFormat('th-TH', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});

/** วันและเวลาแบบไทยจาก timestamp ของ API (ISO 8601) */
export function formatThaiDateTime(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? '' : thaiDateTime.format(date);
}

/** เวลาแบบ "11:15" ตามเวลาไทยจาก timestamp ของ API เช่น เวลาหมดอายุของรหัสตั้งรหัสผ่านใหม่ (002 FR-026) */
export function formatThaiTime(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? '' : thaiTime.format(date);
}
