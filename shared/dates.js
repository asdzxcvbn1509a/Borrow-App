// กฎวันที่ที่ใช้ร่วมกันทั้งหน้าเว็บและ API (research R5, FR-002–FR-004)
// วันที่ทุกตัวเป็นข้อความ YYYY-MM-DD และคำนวณบน UTC เพื่อให้เขตเวลาของเครื่องไม่มีผล
// ทุกฟังก์ชันเป็นฟังก์ชันล้วน: ไม่อ่านเวลาเอง แต่รับ "วันนี้" เป็นพารามิเตอร์

export const TIME_ZONE = 'Asia/Bangkok';
export const MAX_ADVANCE_DAYS = 14;
export const MAX_BUSINESS_DAYS = 5;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

const bangkokDateParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** วันนี้ตามเวลาประเทศไทย ในรูป YYYY-MM-DD */
export function todayInBangkok(now = new Date()) {
  const parts = {};
  for (const { type, value } of bangkokDateParts.formatToParts(now)) parts[type] = value;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function toUtcMs(date) {
  const [, y, m, d] = ISO_DATE.exec(date);
  return Date.UTC(Number(y), Number(m) - 1, Number(d));
}

function fromUtcMs(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** เป็นข้อความ YYYY-MM-DD ของวันที่ที่มีอยู่จริงหรือไม่ */
export function isValidISODate(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [y, m, d] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function addDays(date, days) {
  return fromUtcMs(toUtcMs(date) + days * DAY_MS);
}

/** 0 = อาทิตย์ … 6 = เสาร์ */
export function dayOfWeek(date) {
  return new Date(toUtcMs(date)).getUTCDay();
}

export function isWeekday(date) {
  const day = dayOfWeek(date);
  return day >= 1 && day <= 5;
}

/** รับวันปิดได้ทั้ง Set ของวันที่, array ของวันที่ หรือ array ของ { date } */
export function toDateSet(closedDates) {
  if (closedDates instanceof Set) return closedDates;
  const set = new Set();
  for (const item of closedDates ?? []) {
    const date = typeof item === 'string' ? item : item?.date;
    if (isValidISODate(date)) set.add(date);
  }
  return set;
}

/** วันทำการคือวันจันทร์–ศุกร์ที่ไม่ใช่วันปิด (FR-002) */
export function isBusinessDay(date, closedDates) {
  return isWeekday(date) && !toDateSet(closedDates).has(date);
}

/** จำนวนวันทำการตั้งแต่ from ถึง to โดยนับรวมทั้งสองวัน (FR-003) */
export function countBusinessDays(from, to, closedDates) {
  const start = toUtcMs(from);
  const end = toUtcMs(to);
  if (end < start) return 0;
  const total = Math.round((end - start) / DAY_MS) + 1;
  const fullWeeks = Math.floor(total / 7);
  let count = fullWeeks * 5;
  for (let i = fullWeeks * 7; i < total; i += 1) {
    const day = new Date(start + i * DAY_MS).getUTCDay();
    if (day >= 1 && day <= 5) count += 1;
  }
  for (const closed of toDateSet(closedDates)) {
    if (closed >= from && closed <= to && isWeekday(closed)) count -= 1;
  }
  return count;
}

/** ทุกวันตามปฏิทินตั้งแต่ from ถึง to (รวมเสาร์–อาทิตย์และวันปิด) */
export function calendarDays(from, to) {
  const days = [];
  for (let date = from; date <= to; date = addDays(date, 1)) days.push(date);
  return days;
}

/** วันรับช้าสุด = วันนี้ + 14 วัน (FR-004) */
export function maxPickupDate(today) {
  return addDays(today, MAX_ADVANCE_DAYS);
}

/** วันทำการลำดับที่ n นับจาก from (ถ้า from เป็นวันทำการ จะนับเป็นวันที่ 1) */
export function nthBusinessDay(from, n, closedDates) {
  const closed = toDateSet(closedDates);
  let count = 0;
  let date = from;
  for (let i = 0; i < 366; i += 1, date = addDays(date, 1)) {
    if (isWeekday(date) && !closed.has(date)) {
      count += 1;
      if (count === n) return date;
    }
  }
  return null;
}
