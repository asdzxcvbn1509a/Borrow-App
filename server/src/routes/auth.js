// route สมัคร เข้าสู่ระบบ ออกจากระบบ และ session ของนักศึกษาภายใต้ /api/auth
// (002 contracts/rest-api.md "Endpoint ของนักศึกษา", FR-006–FR-010, FR-032, research R2, R3)
// - ตรวจข้อมูลด้วย shared/ ก่อนเสมอ 400 จึงไม่เขียนฐานข้อมูลและไม่ถูกนับในตัวนับ (หลักการ II)
// - ใช้เฉพาะ value จากตัวตรวจ ช่องที่ไม่รู้จักจึงถูกละทิ้ง และไม่มีการ log body
// - ตัวนับไม่ถูก reset เมื่อสำเร็จ (research R3)

import { Router } from 'express';

import { validateRegistration, validateResetPassword } from '../../../shared/accountValidation.js';
import { validateLogin } from '../../../shared/validation.js';
import { HttpError, invalidCredentials, validationError } from '../errors.js';
import {
  clearStudentCookie, readStudentSession, readStudentToken, setStudentCookie, toSessionResponse,
} from '../middleware/studentAuth.js';
import { authenticate, registerAccount, resetPassword, startSession } from '../services/accounts.js';
import { deleteStudentSession } from '../studentSessions.js';

/** value ของตัวตรวจ หรือ throw 400 พร้อมข้อความรายช่อง */
function validated(result) {
  if (!result.ok) throw validationError(result.fields);
  return result.value;
}

export function createAuthRouter({
  pool, passwords, loginIpThrottle, loginEmailThrottle, registerThrottle, resetThrottle,
}) {
  const router = Router();

  router.post('/register', async (req, res) => {
    const input = validated(validateRegistration(req.body));
    registerThrottle.check(req);
    let created;
    try {
      created = await registerAccount(pool, input, { passwords });
    } catch (err) {
      // รหัสนักศึกษาหรืออีเมลซ้ำนับเป็นการลองผิด กันการไล่ถามว่าอีเมลใดมีบัญชี (FR-008)
      if (err instanceof HttpError && err.code === 'ACCOUNT_EXISTS') registerThrottle.fail(req);
      throw err;
    }
    setStudentCookie(res, req, created.token);
    res.status(201).json(toSessionResponse({ ...created.account, expiresAt: created.expiresAt }));
  });

  router.post('/login', async (req, res) => {
    const credentials = validated(validateLogin(req.body));
    loginIpThrottle.check(req);
    loginEmailThrottle.check(req);
    const account = await authenticate(pool, credentials, { passwords });
    if (!account) {
      // นับทั้งต่อ IP และต่ออีเมล แม้อีเมลนั้นไม่มีบัญชี คำตอบจึงไม่บอกว่าอีเมลใดมีบัญชี (FR-007, FR-008)
      loginIpThrottle.fail(req);
      loginEmailThrottle.fail(req);
      throw invalidCredentials();
    }
    const session = await startSession(pool, account.id);
    setStudentCookie(res, req, session.token);
    res.json(toSessionResponse({ ...account, expiresAt: session.expiresAt }));
  });

  router.post('/logout', async (req, res) => {
    const token = readStudentToken(req);
    if (token) await deleteStudentSession(pool, token);
    clearStudentCookie(res, req);
    res.status(204).end();
  });

  router.get('/session', async (req, res) => {
    res.json(toSessionResponse(await readStudentSession(pool, req)));
  });

  /**
   * ตั้งรหัสผ่านใหม่ด้วยรหัสจากเจ้าหน้าที่ (FR-027, contracts/rest-api.md ลำดับข้อ 1–5, research R4)
   * นับเฉพาะ 401 INVALID_RESET_CODE ต่อ IP ส่วน 400 (รวมรหัสผ่านที่เหมือนรหัสนักศึกษา) ไม่นับ
   * ไม่ดูตัวนับของการเข้าสู่ระบบ อีเมลที่ถูกคนอื่นลองผิดจนต้องรอจึงยังตั้งรหัสผ่านใหม่ได้ (FR-008)
   */
  router.post('/reset-password', async (req, res) => {
    const input = validated(validateResetPassword(req.body));
    resetThrottle.check(req);
    let outcome;
    try {
      outcome = await resetPassword(pool, input, { passwords });
    } catch (err) {
      if (err instanceof HttpError && err.code === 'INVALID_RESET_CODE') resetThrottle.fail(req);
      throw err;
    }
    setStudentCookie(res, req, outcome.token);
    res.json(toSessionResponse({ ...outcome.account, expiresAt: outcome.expiresAt }));
  });

  return router;
}
