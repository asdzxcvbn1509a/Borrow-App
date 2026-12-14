import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  todayInBangkok,
  isValidISODate,
  addDays,
  isWeekday,
  isBusinessDay,
  countBusinessDays,
  calendarDays,
  maxPickupDate,
  nthBusinessDay,
} from '../dates.js';

// 2026-12-07 เป็นวันจันทร์ ส่วน 2026-12-10 เป็นวันพฤหัสบดี (ตรงกับตัวอย่างใน spec)

test('"วันนี้" คิดตามเวลา Asia/Bangkok ไม่ใช่เวลาของเครื่อง', () => {
  assert.equal(todayInBangkok(new Date('2026-12-06T17:30:00Z')), '2026-12-07');
  assert.equal(todayInBangkok(new Date('2026-12-06T16:59:59Z')), '2026-12-06');
  assert.equal(todayInBangkok(new Date('2026-12-06T17:00:00Z')), '2026-12-07');
  assert.equal(todayInBangkok(new Date('2026-12-31T17:00:00Z')), '2027-01-01');
});

test('ตรวจว่าเป็นวันที่รูปแบบ YYYY-MM-DD ที่มีอยู่จริง', () => {
  for (const ok of ['2026-12-07', '2028-02-29', '2026-01-31']) {
    assert.equal(isValidISODate(ok), true, ok);
  }
  for (const bad of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-12-32',
    '2026-1-07', '07-12-2026', '2026/12/07', '2026-12-07T00:00:00Z', '', ' 2026-12-07',
    20261207, null, undefined, ['2026-12-07'], { date: '2026-12-07' }]) {
    assert.equal(isValidISODate(bad), false, String(bad));
  }
});

test('บวกวันข้ามเดือน ข้ามปี และปีอธิกสุรทิน', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2026-12-07', 14), '2026-12-21');
  assert.equal(addDays('2026-12-07', 0), '2026-12-07');
});

test('เสาร์–อาทิตย์ไม่ใช่วันทำการ ส่วนจันทร์–ศุกร์เป็นวันทำการ', () => {
  assert.equal(isWeekday('2026-12-07'), true); // จันทร์
  assert.equal(isWeekday('2026-12-11'), true); // ศุกร์
  assert.equal(isWeekday('2026-12-12'), false); // เสาร์
  assert.equal(isWeekday('2026-12-13'), false); // อาทิตย์
  assert.equal(isBusinessDay('2026-12-12', []), false);
  assert.equal(isBusinessDay('2026-12-14', []), true);
});

test('วันปิดทำการไม่ใช่วันทำการ รับรายการวันปิดได้หลายรูปแบบ', () => {
  assert.equal(isBusinessDay('2026-12-10', ['2026-12-10']), false);
  assert.equal(isBusinessDay('2026-12-10', new Set(['2026-12-10'])), false);
  assert.equal(isBusinessDay('2026-12-10', [{ date: '2026-12-10', note: 'วันรัฐธรรมนูญ' }]), false);
  assert.equal(isBusinessDay('2026-12-09', [{ date: '2026-12-10', note: 'วันรัฐธรรมนูญ' }]), true);
});

test('นับวันทำการรวมวันรับและวันคืน ตาม Edge Cases ใน spec', () => {
  assert.equal(countBusinessDays('2026-12-14', '2026-12-14', []), 1); // รับและคืนวันเดียวกัน
  assert.equal(countBusinessDays('2026-12-10', '2026-12-15', []), 4); // พฤหัส → อังคารถัดไป
  assert.equal(countBusinessDays('2026-12-07', '2026-12-14', []), 6); // จันทร์ → จันทร์ถัดไป
  assert.equal(countBusinessDays('2026-12-14', '2026-12-18', []), 5); // จันทร์ → ศุกร์
  assert.equal(countBusinessDays('2026-12-15', '2026-12-14', []), 0); // วันคืนก่อนวันรับ
  assert.equal(countBusinessDays('2026-12-07', '2027-12-05', []), 260); // 52 สัปดาห์พอดี
  assert.equal(countBusinessDays('2026-12-07', '2027-12-06', []), 261);
});

test('นับวันทำการไม่นับวันปิด (US4 ข้อ 2: ปิดวันพฤหัส พุธ → จันทร์ถัดไป = 3)', () => {
  const closed = [{ date: '2026-12-10', note: 'วันรัฐธรรมนูญ' }];
  assert.equal(countBusinessDays('2026-12-09', '2026-12-14', closed), 3);
  assert.equal(countBusinessDays('2026-12-09', '2026-12-14', []), 4);
  // วันปิดนอกช่วงหรือวันปิดซ้ำไม่มีผล
  assert.equal(countBusinessDays('2026-12-14', '2026-12-16', ['2026-12-10', '2026-12-17']), 3);
  assert.equal(countBusinessDays('2026-12-09', '2026-12-14', ['2026-12-10', '2026-12-10']), 3);
});

test('วันรับช้าสุดคือวันนี้ + 14 วัน (FR-004)', () => {
  assert.equal(maxPickupDate('2026-12-07'), '2026-12-21'); // จันทร์ → จันทร์ในอีก 2 สัปดาห์
  assert.equal(maxPickupDate('2026-12-25'), '2027-01-08');
});

test('calendarDays คืนทุกวันตามปฏิทินรวมวันหยุด', () => {
  assert.deepEqual(calendarDays('2026-12-10', '2026-12-15'),
    ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
  assert.deepEqual(calendarDays('2026-12-14', '2026-12-14'), ['2026-12-14']);
  assert.deepEqual(calendarDays('2026-12-15', '2026-12-14'), []);
});

test('nthBusinessDay หาวันทำการลำดับที่ n นับจากวันเริ่ม', () => {
  assert.equal(nthBusinessDay('2026-12-14', 1, []), '2026-12-14');
  assert.equal(nthBusinessDay('2026-12-14', 5, []), '2026-12-18');
  assert.equal(nthBusinessDay('2026-12-17', 5, []), '2026-12-23'); // ข้ามสุดสัปดาห์
  assert.equal(nthBusinessDay('2026-12-09', 5, ['2026-12-10']), '2026-12-16'); // ข้ามวันปิด
  assert.equal(nthBusinessDay('2026-12-12', 1, []), '2026-12-14'); // เริ่มวันเสาร์
});
