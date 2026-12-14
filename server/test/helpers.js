// ตัวช่วยของ integration test (research R14, R15)
// - ใช้ฐาน borrow_test ซึ่งแยกจากฐานตาม DB_NAME เท่านั้น และตรวจชื่อฐานทุกครั้งก่อนล้างข้อมูล
// - "วันนี้" มาจาก TEST_TODAY ซึ่งมีผลเฉพาะเมื่อ NODE_ENV=test
// - แต่ละคำขอใช้ IP ใหม่ (X-Forwarded-For) ตัวนับการลองผิดจึงไม่ปนกันข้าม test เว้นแต่ส่ง ip เอง
// - ค่า scrypt ของ test (TEST_SCRYPT) ส่งผ่าน createApp ไม่ใช่ตัวแปร env (research R1, R12)

import { createHash, randomInt, randomUUID } from 'node:crypto';

import { loadEnv } from '../src/env.js';
import { createPool, withTransaction } from '../src/db.js';
import { applySchema, TEST_DATABASE } from '../src/schema.js';
import { clock } from '../src/clock.js';
import { createApp } from '../src/app.js';
import { addDays, calendarDays } from '../../shared/dates.js';
import { normalizeLoanCode } from '../../shared/validation.js';

process.env.NODE_ENV = 'test';

/** วันจันทร์ที่ 7 ธ.ค. 2026 */
export const DEFAULT_TODAY = '2026-12-07';
export { TEST_DATABASE };

const SNAPSHOT_TABLES = [
  'loans', 'loan_days', 'equipment_swaps', 'closed_dates',
  'student_accounts', 'student_sessions', 'password_reset_codes',
];
/** ตารางที่ resetDb ล้าง เรียงจากตารางลูกไปตารางแม่ (อุปกรณ์ตั้งต้นไม่ถูกล้าง) */
const RESET_TABLES = [
  'loan_days', 'equipment_swaps', 'loans', 'closed_dates',
  'password_reset_codes', 'student_sessions', 'student_accounts',
];
const LOAN_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const STUDENT_COOKIE_PREFIX = 'student_session=';

/** scrypt ค่าต่ำสำหรับ test (ราว 2 ms ต่อครั้ง) ส่วนค่าจริงเป็นค่าเริ่มต้นของ createApp (research R1) */
export const TEST_SCRYPT = Object.freeze({ N: 1024, r: 8, p: 1 });
/** รหัสผ่านที่ผ่านกติกา FR-004: ภาษาไทย 17 ตัวอักษร ไม่อยู่ในรายการรหัสผ่านที่ใช้บ่อย */
export const TEST_PASSWORD = 'ทะเลสีครามยามเช้า';

export const config = loadEnv();
// test ลบตารางในฐาน borrow_test ทุกครั้ง จึงห้ามใช้ชื่อนี้เป็นฐานที่ใช้งานจริง
if (config.DB_NAME === TEST_DATABASE) {
  throw new Error(`DB_NAME ต้องไม่ใช่ ${TEST_DATABASE} เพราะ test ลบตารางในฐานนี้ กรุณาแก้ใน server/.env`);
}
export const pool = createPool(config, { database: TEST_DATABASE });

let server;
let baseUrl;
let ipCounter = 0;
let studentCounter = 0;
/** promise ของบัญชีที่ accountFor สร้างไว้ ต่อรหัสนักศึกษา (ล้างใน resetDb) */
const accountsByStudentId = new Map();

export function setToday(date) {
  process.env.TEST_TODAY = date;
}

export function today() {
  return clock.today();
}

setToday(DEFAULT_TODAY);

/** สร้างฐาน borrow_test (ถ้ายังไม่มี) และสร้างตารางใหม่ทั้งหมดจาก server/db/schema.sql ตารางจึงตรงกับไฟล์ล่าสุดเสมอ */
export async function setupDb() {
  await applySchema(config, TEST_DATABASE, { dropTables: true });
  await resetDb();
}

/**
 * ล้างข้อมูลการยืม วันปิด และบัญชีนักศึกษา (อุปกรณ์ตั้งต้นยังอยู่) รวมบัญชีที่ accountFor เก็บไว้
 * และตั้งวันนี้กลับเป็น DEFAULT_TODAY
 */
export async function resetDb() {
  setToday(DEFAULT_TODAY);
  accountsByStudentId.clear();
  const client = await pool.connect();
  try {
    const { rows } = await client.query('SELECT DATABASE() AS name');
    if (rows[0].name !== TEST_DATABASE) {
      throw new Error(`หยุดการล้างข้อมูล: ฐานข้อมูลปัจจุบันคือ ${rows[0].name} ไม่ใช่ ${TEST_DATABASE}`);
    }
    // DELETE แทน TRUNCATE: TRUNCATE ใช้กับตารางที่มี foreign key อ้างถึงไม่ได้ และ test ไม่ได้อาศัยให้ id เริ่มนับใหม่
    for (const table of RESET_TABLES) await client.query(`DELETE FROM ${table}`);
  } finally {
    client.release();
  }
}

/**
 * เปิด app ที่พอร์ตว่าง แล้วคืน base URL และ close
 * options.clientDist ใช้แทน client/dist ได้ และ options.scrypt ใช้แทน TEST_SCRYPT ได้
 */
export async function startApp(options = {}) {
  const app = createApp({ pool, clock, config, scrypt: TEST_SCRYPT, ...options });
  server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { baseUrl, close: closeApp };
}

async function closeApp() {
  if (!server) return;
  const s = server;
  server = undefined;
  s.closeAllConnections();
  await new Promise((resolve) => s.close(resolve));
}

/** ปิดแล้วเปิด app ใหม่ เพื่อล้างตัวนับการลองผิดและ session เจ้าหน้าที่ที่อยู่ในหน่วยความจำ */
export async function restartApp(options = {}) {
  await closeApp();
  return startApp(options);
}

export async function teardown() {
  await closeApp();
  await pool.end();
}

export function nextIp() {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

export function nextStudentId() {
  studentCounter += 1;
  return String(6500000000 + studentCounter);
}

/**
 * ยิงคำขอไปที่ app แล้วคืน { status, headers, body }
 * - body: object ที่จะส่งเป็น JSON, rawBody: ข้อความที่ส่งตามนั้น (เช่น JSON เสีย)
 * - cookie: ค่า header Cookie, ip: IP ของผู้ส่ง (ค่าเริ่มต้นคือ IP ใหม่ทุกครั้ง)
 */
export async function api(method, path, { body, rawBody, cookie, ip = nextIp(), headers = {} } = {}) {
  if (!baseUrl) throw new Error('ต้องเรียก startApp() ก่อน');
  const init = { method, headers: { 'X-Forwarded-For': ip, ...headers } };
  if (rawBody !== undefined) {
    init.body = rawBody;
    init.headers['Content-Type'] ??= 'application/json';
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  if (cookie) init.headers.Cookie = cookie;
  const res = await fetch(baseUrl + path, init);
  const text = await res.text();
  let parsed = null;
  if (text !== '') {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, headers: res.headers, body: parsed };
}

/** ข้อมูลการจองที่ถูกต้องทุกช่อง: กล้อง DSLR วันนี้ถึงอีก 2 วัน และรหัสนักศึกษาใหม่ */
export function bookingBody(overrides = {}) {
  const studentId = overrides.studentId ?? nextStudentId();
  return {
    requestId: randomUUID(),
    typeId: 1,
    pickupDate: today(),
    returnDate: addDays(today(), 2),
    fullName: 'นักศึกษา ทดสอบ',
    studentId,
    email: `s${studentId}@example.com`,
    ...overrides,
  };
}

/**
 * บัญชีของผู้ยืมใน body ของการจอง: สมัครด้วยชื่อ รหัสนักศึกษา และอีเมลของ body ครั้งแรก แล้วใช้บัญชีเดิมต่อ
 * เก็บ promise ไว้ต่อรหัสนักศึกษา คำขอพร้อมกันที่ใช้รหัสเดียวกันจึงได้บัญชีเดียว (002 research R12)
 * คืน promise ของผลจาก registerStudent ซึ่งมี cookie
 */
export function accountFor({ fullName, studentId, email }) {
  if (!accountsByStudentId.has(studentId)) {
    const account = registerStudent({ fullName, studentId, email });
    accountsByStudentId.set(studentId, account);
    // สมัครไม่สำเร็จ: ไม่เก็บผลที่ผิดไว้ใช้ซ้ำ
    account.catch(() => {
      if (accountsByStudentId.get(studentId) === account) accountsByStudentId.delete(studentId);
    });
  }
  return accountsByStudentId.get(studentId);
}

/**
 * POST /api/loans ด้วยข้อมูลจาก bookingBody(overrides) โดย requestId ใหม่ทุกครั้งถ้าไม่ระบุ
 * ตั้งแต่ 002 ต้องเข้าสู่ระบบก่อนจอง: ถ้าไม่ส่ง options.cookie จะใช้ cookie ของ accountFor(body)
 * ข้อมูลผู้ยืมในการยืมจึงตรงกับชื่อ รหัสนักศึกษา และอีเมลใน body เหมือน 001
 * คืน { status, headers, body, request, cookie }
 */
export async function book(overrides = {}, options = {}) {
  const body = bookingBody(overrides);
  const cookie = options.cookie ?? (await accountFor(body)).cookie;
  const res = await api('POST', '/api/loans', { body, ...options, cookie });
  return { ...res, request: body, cookie };
}

function randomLoanCode() {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += LOAN_CODE_ALPHABET[randomInt(LOAN_CODE_ALPHABET.length)];
  return code;
}

/**
 * เขียนการยืมลงฐานข้อมูลตรงๆ สำหรับสถานะที่ API สร้างไม่ได้ เช่น การยืมที่เกินกำหนดคืน
 * ใส่ค่าที่ CHECK ต้องการตามสถานะ และแถว loan_days ตามตาราง "สถานะของการยืม" ใน data-model.md:
 * booked/picked_up ครอบครองทุกวัน, returned ครอบครองถึงวันที่คืนจริง, cancelled ไม่ครอบครอง
 * accountId เขียน loans.account_id (ค่าเริ่มต้น NULL แบบการยืมที่สร้างก่อนมีระบบสมาชิก)
 */
export async function insertLoan({
  assetCode,
  pickupDate,
  returnDate,
  studentId = nextStudentId(),
  status = 'booked',
  fullName = 'ผู้ยืม ทดสอบ',
  email,
  cancelReason,
  returnedOn,
  loanCode = randomLoanCode(),
  accountId = null,
} = {}) {
  const { rows: items } = await pool.query('SELECT id, type_id FROM equipment WHERE asset_code = ?', [assetCode]);
  if (items.length === 0) throw new Error(`ไม่พบรหัสครุภัณฑ์ ${assetCode}`);
  const [item] = items;
  const now = new Date();
  const cancelled = status === 'cancelled';
  const returned = status === 'returned';
  const actualReturn = returned ? (returnedOn ?? returnDate) : null;

  return withTransaction(pool, async (client) => {
    const { insertId: loanId } = await client.query(
      `INSERT INTO loans (loan_code, request_id, type_id, equipment_id, full_name, student_id, email,
                          pickup_date, return_date, status, cancel_reason, returned_on,
                          picked_up_at, returned_at, cancelled_at, account_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        loanCode,
        randomUUID(),
        item.type_id,
        item.id,
        fullName,
        studentId,
        email ?? `s${studentId}@example.com`,
        pickupDate,
        returnDate,
        status,
        cancelled ? (cancelReason ?? 'staff') : null,
        actualReturn,
        status === 'picked_up' || returned ? now : null,
        returned ? now : null,
        cancelled ? now : null,
        accountId,
      ],
    );
    const days = cancelled ? [] : calendarDays(pickupDate, returned && actualReturn < returnDate ? actualReturn : returnDate);
    if (days.length > 0) {
      await client.query(
        `INSERT INTO loan_days (loan_id, equipment_id, loan_date) VALUES ${days.map(() => '(?, ?, ?)').join(', ')}`,
        days.flatMap((day) => [loanId, item.id, day]),
      );
    }
    const { rows } = await client.query('SELECT * FROM loans WHERE id = ?', [loanId]);
    return rows[0];
  });
}

/** แถวของการยืมจากรหัส (รับได้ทั้งแบบมีและไม่มีขีด) */
export async function findLoan(code) {
  const { rows } = await pool.query('SELECT * FROM loans WHERE loan_code = ?', [normalizeLoanCode(code)]);
  return rows[0] ?? null;
}

/** วันที่ที่การยืมนี้ครอบครองอยู่ใน loan_days เรียงตามวัน */
export async function loanDates(code) {
  const { rows } = await pool.query(
    `SELECT d.loan_date FROM loan_days d JOIN loans l ON l.id = d.loan_id
      WHERE l.loan_code = ? ORDER BY d.loan_date`,
    [normalizeLoanCode(code)],
  );
  return rows.map((row) => row.loan_date);
}

/** query ของ quickstart.md Q4: ต้องไม่มีแถว (SC-005) */
export async function duplicateDays() {
  const { rows } = await pool.query(
    'SELECT equipment_id, loan_date, COUNT(*) AS count FROM loan_days GROUP BY equipment_id, loan_date HAVING COUNT(*) > 1',
  );
  return rows;
}

/** เข้าสู่ระบบเจ้าหน้าที่แล้วคืนค่า Cookie ที่ใช้ส่งต่อ (เช่น "admin_session=…") */
export async function loginAdmin(options = {}) {
  const res = await api('POST', '/api/admin/login', { body: { password: config.ADMIN_PASSWORD }, ...options });
  if (res.status !== 204) throw new Error(`เข้าสู่ระบบเจ้าหน้าที่ไม่สำเร็จ (HTTP ${res.status})`);
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0];
}

/** ค่า "student_session=…" จาก Set-Cookie ของคำตอบ (ใช้เป็น header Cookie ต่อได้) หรือ undefined */
export function studentCookie(res) {
  const header = res.headers.getSetCookie().find((value) => value.startsWith(STUDENT_COOKIE_PREFIX));
  return header?.split(';')[0];
}

/**
 * สมัครบัญชีใหม่ด้วยรหัสนักศึกษาใหม่ อีเมล s<รหัส>@example.com และ TEST_PASSWORD (แทนค่าใดก็ได้ด้วย overrides)
 * คืน { cookie, account, email, password, studentId } และ throw เมื่อไม่ได้ 201
 */
export async function registerStudent(overrides = {}, options = {}) {
  const studentId = overrides.studentId ?? nextStudentId();
  const password = overrides.password ?? TEST_PASSWORD;
  const body = {
    fullName: 'นักศึกษา ทดสอบ',
    studentId,
    email: `s${studentId}@example.com`,
    password,
    confirmPassword: password,
    ...overrides,
  };
  const res = await api('POST', '/api/auth/register', { body, ...options });
  if (res.status !== 201) {
    throw new Error(`สมัครสมาชิกไม่สำเร็จ (HTTP ${res.status} ${res.body?.error?.code ?? ''})`.trim());
  }
  return {
    cookie: studentCookie(res),
    account: res.body.account,
    email: body.email,
    password: body.password,
    studentId: body.studentId,
  };
}

/** POST /api/auth/login แล้วคืนคำตอบพร้อม cookie ของ session ใหม่ (ถ้ามี) */
export async function loginStudent(email, password, options = {}) {
  const res = await api('POST', '/api/auth/login', { body: { email, password }, ...options });
  return { ...res, cookie: studentCookie(res) };
}

/**
 * จำนวนแถวและ checksum ของทุกแถวในตารางที่เปลี่ยนได้ ใช้ตรวจว่าคำขอที่ผิดไม่ได้เพิ่ม ลบ หรือแก้แถวใดเลย
 * checksum คือ md5 ของทุกแถวในรูป JSON ที่เรียงแล้ว (ทุกคอลัมน์ รวมเวลาและค่า binary)
 */
export async function snapshot() {
  const result = {};
  for (const table of SNAPSHOT_TABLES) {
    const { rows } = await pool.query(`SELECT * FROM ${table}`);
    const lines = rows.map((row) => JSON.stringify(row)).sort();
    result[table] = { count: rows.length, checksum: createHash('md5').update(lines.join('\n')).digest('hex') };
  }
  return result;
}
