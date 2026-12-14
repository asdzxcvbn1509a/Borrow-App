// route ของเจ้าหน้าที่ภายใต้ /api/admin (contracts/rest-api.md "Admin endpoints")
// login อยู่นอก requireAdmin ส่วน route อื่นทั้งหมดต้องมี session (FR-020)
// ตรวจข้อมูลก่อนเสมอ และเรียก sweep() หลังตรวจผ่านแล้วเท่านั้น (หลักการ II, FR-036)
// 002: บัญชีนักศึกษาใต้ /accounts (002 contracts/rest-api.md "Endpoint ของเจ้าหน้าที่ที่เพิ่ม")
// cookie ของนักศึกษาไม่ให้สิทธิ์ใดที่นี่ (002 FR-012)

import { Router } from 'express';

import { FIELD_MESSAGES, NOT_FOUND_MESSAGES } from '../../../shared/messages.js';
import {
  validateAccountId, validateAccountQuery, validateClosedDate, validateDateParam, validateLoanCode,
} from '../../../shared/validation.js';
import { notFound, validationError, wrongPassword } from '../errors.js';
import { SESSION_COOKIE, checkPassword, requireAdmin } from '../middleware/adminAuth.js';
import { SESSION_TTL_MS } from '../sessions.js';
import { deleteAccount, findAccount, getAccount, issueResetCode } from '../services/accounts.js';
import {
  addClosedDate, listUpcomingClosedDates, previewClosedDate, removeClosedDate,
} from '../services/closedDates.js';
import {
  cancelLoan, describeAdminLoan, getAdminLoan, listActiveAccountLoans, listDay, listLoansByIds, pickupLoan, returnLoan,
  swapLoan,
} from '../services/loans.js';

/** cookie ตาม research R9 ใส่ Secure เมื่อคำขอมาทาง https */
function cookieOptions(req) {
  return { httpOnly: true, sameSite: 'strict', path: '/api/admin', secure: req.secure };
}

/** :code ผ่าน normalizeLoanCode แล้วต้องอยู่ในรูปแบบที่ถูกต้อง ไม่งั้นตอบ 400 ที่ช่อง code */
function requireLoanCode(req) {
  const result = validateLoanCode(req.params.code);
  if (!result.ok) throw validationError(result.fields);
  return result.value;
}

export function createAdminRouter({ pool, clock, config, sweep, sessions, loginThrottle }) {
  const router = Router();

  router.post('/login', (req, res) => {
    const password = req.body?.password;
    if (typeof password !== 'string' || password === '') {
      throw validationError({ password: FIELD_MESSAGES.password.required });
    }
    loginThrottle.check(req);
    if (!checkPassword(password, config.ADMIN_PASSWORD)) {
      loginThrottle.fail(req);
      throw wrongPassword();
    }
    loginThrottle.reset(req);
    const { token } = sessions.create();
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_TTL_MS });
    res.status(204).end();
  });

  router.use(requireAdmin(sessions));

  router.post('/logout', (req, res) => {
    sessions.destroy(req.adminSession.token);
    res.clearCookie(SESSION_COOKIE, cookieOptions(req));
    res.status(204).end();
  });

  router.get('/session', (req, res) => {
    res.json({ authenticated: true, expiresAt: req.adminSession.expiresAt });
  });

  router.get('/day', async (req, res) => {
    const today = clock.today();
    let date = today;
    if (req.query.date !== undefined) {
      const result = validateDateParam(req.query.date);
      if (!result.ok) throw validationError(result.fields);
      date = result.value;
    }
    await sweep();
    res.json(await listDay(pool, date, today));
  });

  router.get('/loans/:code', async (req, res) => {
    const code = requireLoanCode(req);
    await sweep();
    const loan = await getAdminLoan(pool, code, clock.today());
    if (!loan) throw notFound();
    res.json(loan);
  });

  const actions = {
    pickup: (code, today) => pickupLoan(pool, code, today),
    return: (code, today) => returnLoan(pool, code, today),
    cancel: (code) => cancelLoan(pool, code, 'staff'),
    swap: (code) => swapLoan(pool, code),
  };
  for (const [name, run] of Object.entries(actions)) {
    router.post(`/loans/:code/${name}`, async (req, res) => {
      const code = requireLoanCode(req);
      await sweep();
      const today = clock.today();
      const row = await run(code, today);
      res.json(await describeAdminLoan(pool, row, today));
    });
  }

  // วันปิดทำการ (US4, FR-030): ตรวจด้วย validateClosedDate แล้วจึง sweep() ก่อนดูผลกระทบหรือเพิ่ม
  // การจองที่เลยวันรับไปแล้วจึงถูกยกเลิกด้วยเหตุผล no_show ไม่ใช่ staff (FR-036)
  router.get('/closed-dates', async (req, res) => {
    res.json(await listUpcomingClosedDates(pool, clock.today()));
  });

  function requireClosedDate(req, today) {
    const result = validateClosedDate(req.body, { today });
    if (!result.ok) throw validationError(result.fields);
    return result.value;
  }

  router.post('/closed-dates/preview', async (req, res) => {
    const today = clock.today();
    const { date } = requireClosedDate(req, today);
    await sweep();
    res.json({ date, affected: await previewClosedDate(pool, date, today) });
  });

  router.post('/closed-dates', async (req, res) => {
    const today = clock.today();
    const value = requireClosedDate(req, today);
    await sweep();
    res.status(201).json(await addClosedDate(pool, value, today));
  });

  router.delete('/closed-dates/:date', async (req, res) => {
    const result = validateDateParam(req.params.date);
    if (!result.ok) throw validationError(result.fields);
    if (!(await removeClosedDate(pool, result.value))) throw notFound(NOT_FOUND_MESSAGES.closedDate);
    res.status(204).end();
  });

  // บัญชีนักศึกษา (002 US4, FR-025, FR-026, FR-028): ตรวจ q หรือ :id ก่อน แล้วจึง sweep()
  // ไม่มีคำตอบใดมีรหัสผ่านหรือ hash และรหัสตั้งรหัสผ่านใหม่ส่งกลับเฉพาะในคำตอบของการออกรหัส

  /** :id ของบัญชีเป็นจำนวนเต็ม 1–2147483647 ไม่งั้นตอบ 400 ที่ช่อง id */
  function requireAccountId(req) {
    const result = validateAccountId(req.params.id);
    if (!result.ok) throw validationError(result.fields);
    return result.value;
  }

  /** "ข้อมูลบัญชี": บัญชีพร้อมการยืมที่ยังไม่จบ หรือ 404 "ไม่พบบัญชีนี้" */
  async function describeAccount(account) {
    if (!account) throw notFound(NOT_FOUND_MESSAGES.account);
    return { account, activeLoans: await listActiveAccountLoans(pool, account.id, clock.today()) };
  }

  router.get('/accounts', async (req, res) => {
    const result = validateAccountQuery(req.query.q);
    if (!result.ok) throw validationError(result.fields);
    await sweep();
    res.json(await describeAccount(await findAccount(pool, result.value)));
  });

  router.get('/accounts/:id', async (req, res) => {
    const id = requireAccountId(req);
    await sweep();
    res.json(await describeAccount(await getAccount(pool, id)));
  });

  router.post('/accounts/:id/reset-code', async (req, res) => {
    const id = requireAccountId(req);
    res.status(201).json(await issueResetCode(pool, id));
  });

  // sweep() ก่อนลบ: การจองที่เลยวันรับแล้วจึงเป็น no_show ไม่ใช่ staff และไม่อยู่ใน cancelledLoans
  router.delete('/accounts/:id', async (req, res) => {
    const id = requireAccountId(req);
    await sweep();
    const cancelledIds = await deleteAccount(pool, id);
    res.json({ cancelledLoans: await listLoansByIds(pool, cancelledIds, clock.today()) });
  });

  return router;
}
