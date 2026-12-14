// Express app (contracts/rest-api.md "ข้อตกลงทั่วไป", research R1, R10, หลักการ IV)
// /api/admin → routes/admin.js, /api/auth → routes/auth.js, /api/me → routes/me.js, /api → routes/public.js
// ตอนใช้งานจริงเสิร์ฟ client/dist จาก origin เดียวกัน
// path อื่นที่ไม่ใช่ไฟล์ใน client/dist ได้หน้า 404 ภาษาไทย (หลักการ V)

import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NOT_FOUND_MESSAGES } from '../../shared/messages.js';
import { notFound, toErrorResponse } from './errors.js';
import { createSweep } from './middleware/sweep.js';
import { sendNotFoundPage } from './notFoundPage.js';
import { createThrottle } from './middleware/throttle.js';
import { createPasswordHasher } from './passwords.js';
import { createSessionStore } from './sessions.js';
import { createPublicRouter } from './routes/public.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createMeRouter } from './routes/me.js';

const CLIENT_DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist');
const FIFTEEN_MINUTES = 15 * 60 * 1000;

/** ตัวนับของ 002: ผิด 10 ครั้งภายใน 15 นาที ล็อก 15 นาที (research R3) */
function accountThrottle(options = {}) {
  return createThrottle({ maxFailures: 10, windowMs: FIFTEEN_MINUTES, lockMs: FIFTEEN_MINUTES, ...options });
}

/** อีเมลใน body ที่ตัดช่องว่างหัวท้ายและเป็นตัวเล็ก ใช้หลังตรวจข้อมูลผ่านแล้ว */
function emailOf(req) {
  const email = req.body?.email;
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/** ให้ทุกคำตอบใต้ /api รวม error และ 404 ไม่ถูกเก็บใน cache (contracts/rest-api.md "ข้อตกลงที่เพิ่ม") */
function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

/** error handler ตัวสุดท้าย: log เฉพาะ stack ของ error ที่ไม่คาดคิด ไม่ log body ของคำขอหรือค่า env */
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const { status, headers, body, log } = toErrorResponse(err);
  if (log) console.error(err?.stack ?? String(err));
  res.status(status).set(headers).json(body);
}

/**
 * scrypt: ค่า N, r, p ของการ hash รหัสผ่าน ค่าเริ่มต้นคือค่าที่ใช้งานจริง (research R1)
 * test ส่งค่าต่ำเข้ามาเองเพื่อให้รันเร็ว ค่าใน production จึงไม่ขึ้นกับตัวแปร env ใด
 */
export function createApp({ pool, clock, config, clientDist = CLIENT_DIST, scrypt }) {
  const app = express();
  app.disable('x-powered-by');
  // ให้ req.ip เป็น IP จริงเมื่อคำขอผ่าน Vite proxy บนเครื่องเดียวกัน (research R10)
  app.set('trust proxy', 'loopback');

  // route เรียก sweep() เองหลังตรวจข้อมูลผ่านแล้ว จึงไม่ใส่เป็น middleware ของ /api (หลักการ II)
  const sweep = createSweep({ pool, clock });
  // session และตัวนับรหัสผ่านอยู่ในหน่วยความจำ ผิด 5 ครั้งติดกันล็อก 15 นาที (research R9, R10, FR-021)
  const sessions = createSessionStore();
  const loginThrottle = createThrottle({ maxFailures: 5, lockMs: 15 * 60 * 1000, consecutive: true });
  // รหัสการยืมที่ไม่พบหรือผิดรูปแบบ 10 ครั้งใน 15 นาที ล็อก 15 นาที แยกตาม IP (FR-019)
  const codeThrottle = createThrottle({ maxFailures: 10, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000 });

  // 002: hasher หนึ่งตัวต่อ app (hash หลอกสร้างครั้งเดียว) และตัวนับของนักศึกษา 5 ตัว (research R1, R3)
  const passwords = createPasswordHasher(scrypt);
  const loginIpThrottle = accountThrottle();
  const loginEmailThrottle = accountThrottle({ keyOf: emailOf });
  const registerThrottle = accountThrottle();
  const resetThrottle = accountThrottle();
  const passwordChangeThrottle = accountThrottle({ keyOf: (req) => req.student.id });

  const deps = {
    pool, clock, config, sweep, sessions, loginThrottle, codeThrottle,
    passwords, loginIpThrottle, loginEmailThrottle, registerThrottle, resetThrottle, passwordChangeThrottle,
  };

  app.use('/api', noStore);
  app.use('/api', express.json({ limit: '10kb' }));
  app.use('/api/admin', createAdminRouter(deps));
  app.use('/api/auth', createAuthRouter(deps));
  app.use('/api/me', createMeRouter(deps));
  app.use('/api', createPublicRouter(deps));
  app.use('/api', (req, res, next) => next(notFound(NOT_FOUND_MESSAGES.route)));

  if (existsSync(clientDist)) app.use(express.static(clientDist));
  // เช่น /admin ที่ลืม # จะได้หน้านี้แทนหน้า "Cannot GET" ภาษาอังกฤษของ Express
  // serve-static ส่ง error 4xx (เช่น path ที่ decode ไม่ได้) ต่อด้วย next() จึงมาถึงตรงนี้เช่นกัน
  app.use(sendNotFoundPage);

  app.use(errorHandler);
  return app;
}
