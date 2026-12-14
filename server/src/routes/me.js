// route ของนักศึกษาที่เข้าสู่ระบบแล้วภายใต้ /api/me (002 contracts/rest-api.md "Endpoint ของนักศึกษา")
// ทุก route ต้องมี session ที่ใช้ได้ ไม่งั้นได้ 401 LOGIN_REQUIRED ก่อนตรวจข้อมูลอื่น

import { Router } from 'express';

import { validatePasswordChange } from '../../../shared/accountValidation.js';
import { FIELD_MESSAGES } from '../../../shared/messages.js';
import { validateLoanCode } from '../../../shared/validation.js';
import { validationError } from '../errors.js';
import { requireStudent, setStudentCookie, toSessionResponse } from '../middleware/studentAuth.js';
import { changePassword } from '../services/accounts.js';
import { cancelLoan, listAccountLoans, toAccountLoan } from '../services/loans.js';

export function createMeRouter({ pool, clock, sweep, passwords, passwordChangeThrottle }) {
  const router = Router();
  router.use(requireStudent(pool));

  /**
   * เปลี่ยนรหัสผ่าน (FR-033, US1 ข้อ 11–12): ข้อมูลผิดได้ 400 ที่ไม่นับ
   * รหัสผ่านเดิมผิดได้ 400 ที่ช่อง currentPassword และนับต่อบัญชี (research R3)
   */
  router.post('/password', async (req, res) => {
    const { student } = req;
    const result = validatePasswordChange(req.body, { studentId: student.studentId, email: student.email });
    if (!result.ok) throw validationError(result.fields);
    passwordChangeThrottle.check(req);
    const outcome = await changePassword(pool, student.id, result.value, { passwords });
    if (outcome.wrongCurrentPassword) {
      passwordChangeThrottle.fail(req);
      throw validationError({ currentPassword: FIELD_MESSAGES.currentPassword.wrong });
    }
    setStudentCookie(res, req, outcome.token);
    res.json(toSessionResponse({ ...student, expiresAt: outcome.expiresAt }));
  });

  /** การยืมทุกรายการของบัญชี หลังยกเลิกการจองที่ไม่มีคนมารับ (FR-019, FR-020, 001 FR-036) */
  router.get('/loans', async (req, res) => {
    const today = clock.today();
    await sweep();
    res.json(await listAccountLoans(pool, req.student.id, today));
  });

  /**
   * ยกเลิกการจองของบัญชีนี้โดยไม่ต้องใช้รหัสการยืมที่จำไว้ (FR-021, FR-022)
   * ไม่ใช้ codeThrottle ของ 001 เพราะต้องเข้าสู่ระบบก่อน และรหัสที่ไม่มีกับรหัสของคนอื่นได้ 404 เหมือนกัน (research R8)
   */
  router.post('/loans/:code/cancel', async (req, res) => {
    const result = validateLoanCode(req.params.code);
    if (!result.ok) throw validationError(result.fields);
    const today = clock.today();
    await sweep();
    const loan = await cancelLoan(pool, result.value, 'student', { accountId: req.student.id });
    res.json(toAccountLoan(loan, today));
  });

  return router;
}
