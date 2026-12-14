// route ของนักศึกษาภายใต้ /api (contracts/rest-api.md "Public endpoints")
// ตรวจข้อมูลด้วย shared/validation.js ก่อนเสมอ คำขอที่ได้ 400 จึงไม่เขียนฐานข้อมูล (หลักการ II)
// และเรียก sweep() หลังตรวจผ่านแล้วเท่านั้น (FR-036)
// ตั้งแต่ 002 POST /api/loans ต้องเข้าสู่ระบบนักศึกษา: ตรวจ session ก่อนตรวจข้อมูล (401 ก่อน 400, 002 FR-013)
// ส่วน endpoint อื่นในไฟล์นี้ยังไม่ต้องเข้าสู่ระบบ (002 FR-014, FR-024)

import { Router } from 'express';

import {
  addDays, countBusinessDays, isValidISODate, maxPickupDate, MAX_BUSINESS_DAYS, nthBusinessDay,
} from '../../../shared/dates.js';
import { FIELD_MESSAGES } from '../../../shared/messages.js';
import { validateAvailabilityQuery, validateBooking, validateLoanCode } from '../../../shared/validation.js';
import { HttpError, notFound, validationError } from '../errors.js';
import { requireStudent } from '../middleware/studentAuth.js';
import { countAvailable, listEquipmentTypes, typeExists } from '../services/availability.js';
import { listClosedDates, listUpcomingClosedDates } from '../services/closedDates.js';
import { cancelLoan, createLoan, describePublicLoan, getPublicLoan } from '../services/loans.js';

/** ช่วงวันปิดขั้นต่ำที่อ่านมาใช้ตรวจวันรับและวันคืน */
const MIN_LOOKAHEAD_DAYS = 31;
/** ขอบบนของช่วงวันปิดที่อ่านมาใช้ตรวจ (กันช่วงวันที่ยาวผิดปกติ) */
const MAX_LOOKAHEAD_DAYS = 366;

/** วันปิดตั้งแต่วันนี้จนครอบคลุมวันที่ที่ส่งมา (อย่างน้อย 31 วัน) ใช้ตรวจวันรับ วันคืน และนับวันทำการ */
async function closedDatesFor(db, today, ...rawDates) {
  const limit = addDays(today, MAX_LOOKAHEAD_DAYS);
  let to = addDays(today, MIN_LOOKAHEAD_DAYS);
  for (const raw of rawDates) {
    if (isValidISODate(raw) && raw > to) to = raw < limit ? raw : limit;
  }
  return listClosedDates(db, today, to);
}

/**
 * วันปิดของ GET /api/calendar: ตั้งแต่วันนี้ถึงวันคืนช้าสุดที่เลือกได้
 * คือวันทำการที่ 5 นับจากวันรับช้าสุดโดยข้ามวันปิด (FR-002–FR-004) ช่วงปิดยาวอย่างปิดภาคเรียนจึงเลื่อนวันนี้ออกไปเกิน 31 วันได้
 * อ่านวันปิดที่จะถึงทั้งหมดก่อน (ตารางเล็ก) แล้วนับด้วย nthBusinessDay ตัวเดียวกับที่หน้าเว็บใช้ ผลจึงตรงกันทุกวัน
 */
async function calendarClosedDates(db, today) {
  const upcoming = await listUpcomingClosedDates(db, today);
  const latestReturn = nthBusinessDay(maxPickupDate(today), MAX_BUSINESS_DAYS, upcoming);
  // ไม่มีวันทำการพอภายใน 366 วัน: ส่งวันปิดที่จะถึงทั้งหมด
  return latestReturn ? upcoming.filter((item) => item.date <= latestReturn) : upcoming;
}

/** ประเภทต้องมีอยู่จริง (ตรวจที่ server ตาม data-model.md "กติกาที่ตรวจในแอป") */
async function requireExistingType(db, result) {
  const { typeId } = result.value;
  if (typeId !== undefined && !result.fields.typeId && !(await typeExists(db, typeId))) {
    result.fields.typeId = FIELD_MESSAGES.typeId.notFound;
  }
  if (Object.keys(result.fields).length > 0) throw validationError(result.fields);
  return result.value;
}

export function createPublicRouter({ pool, clock, sweep, codeThrottle }) {
  const router = Router();

  router.get('/equipment-types', async (req, res) => {
    res.json(await listEquipmentTypes(pool));
  });

  router.get('/calendar', async (req, res) => {
    const today = clock.today();
    res.json({
      today,
      maxPickupDate: maxPickupDate(today),
      closedDates: await calendarClosedDates(pool, today),
    });
  });

  router.get('/availability', async (req, res) => {
    const today = clock.today();
    const query = req.query;
    const closedDates = await closedDatesFor(pool, today, query.pickupDate, query.returnDate);
    const { typeId, pickupDate, returnDate } = await requireExistingType(
      pool,
      validateAvailabilityQuery(query, { today, closedDates }),
    );

    await sweep();
    const { available, total } = await countAvailable(pool, typeId, pickupDate, returnDate);
    res.json({
      typeId,
      pickupDate,
      returnDate,
      businessDays: countBusinessDays(pickupDate, returnDate, closedDates),
      available,
      total,
    });
  });

  // ชื่อ รหัสนักศึกษา และอีเมลของการยืมมาจากบัญชี (req.student) ส่วนที่แนบมาใน body ถูกละทิ้ง (002 FR-015)
  router.post('/loans', requireStudent(pool), async (req, res) => {
    const today = clock.today();
    const body = req.body !== null && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const closedDates = await closedDatesFor(pool, today, body.pickupDate, body.returnDate);
    const input = await requireExistingType(pool, validateBooking(req.body, { today, closedDates }));

    await sweep();
    const { created, loan } = await createLoan(pool, input, { today, account: req.student });
    res.status(created ? 201 : 200).json(await describePublicLoan(pool, loan));
  });

  /**
   * :code ของนักศึกษา: IP ที่ถูกล็อกได้ 429 ก่อนตรวจหรือค้น และรูปแบบผิดได้ 400 ที่นับเป็นการลองผิด
   * (FR-019, research R10)
   */
  function requireLoanCode(req) {
    codeThrottle.check(req);
    const result = validateLoanCode(req.params.code);
    if (!result.ok) {
      codeThrottle.fail(req);
      throw validationError(result.fields);
    }
    return result.value;
  }

  /** ไม่พบรหัสนี้: นับเป็นการลองผิดแล้วตอบ 404 */
  function notFoundAttempt(req) {
    codeThrottle.fail(req);
    return notFound();
  }

  router.get('/loans/:code', async (req, res) => {
    const code = requireLoanCode(req);
    await sweep();
    const loan = await getPublicLoan(pool, code);
    if (!loan) throw notFoundAttempt(req);
    res.json(loan);
  });

  router.post('/loans/:code/cancel', async (req, res) => {
    const code = requireLoanCode(req);
    await sweep();
    try {
      await cancelLoan(pool, code, 'student');
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) throw notFoundAttempt(req);
      throw err;
    }
    res.json(await getPublicLoan(pool, code));
  });

  return router;
}
