// `#/login` เข้าสู่ระบบนักศึกษา (002 contracts/ui-routes.md `#/login`, US1 ข้อ 5–8, FR-007–FR-009)
// - ตรวจด้วย validateLogin ของ shared/ ตอนออกจากช่องและตอนกดส่ง (ไม่ใช้กติกา FR-004 และไม่โหลดรายการรหัสผ่าน)
// - สำเร็จแล้วอัปเดต session และไปที่ next ส่วนผู้ที่เข้าสู่ระบบอยู่แล้วไปที่ next ทันที
// - รหัสผ่านอยู่ใน state ของฟอร์มเท่านั้น และถูกล้างเมื่อส่งสำเร็จหรือรหัสผ่านผิด

import { useEffect, useMemo, useRef, useState } from 'react';

import { validateLogin } from '../../../shared/validation.js';
import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import Field from '../components/Field.jsx';
import PasswordField from '../components/PasswordField.jsx';
import { authHref, safeNext, useStudentSession } from '../sessionContext.js';

const EMPTY_FORM = { email: '', password: '' };
const FIELD_IDS = { email: 'login-email', password: 'login-password' };
const LINK_CLASS = 'inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4';

export default function LoginPage({ query }) {
  const { status, setSession } = useStudentSession();
  const next = safeNext(query?.get('next'));
  const expired = query?.get('reason') === 'expired';

  const [form, setForm] = useState(EMPTY_FORM);
  const [touched, setTouched] = useState({});
  const [serverFields, setServerFields] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const passwordRef = useRef(null);

  // เข้าสู่ระบบอยู่แล้ว หรือเพิ่งเข้าสู่ระบบสำเร็จ: ไปที่ next แทนหน้านี้ในประวัติ (กดย้อนกลับแล้วไม่กลับมาที่ฟอร์ม)
  useEffect(() => {
    if (status === 'authenticated') window.location.replace(`#${next}`);
  }, [status, next]);

  const clientFields = useMemo(() => validateLogin(form).fields, [form]);

  function fieldError(name) {
    if (!touched[name]) return undefined;
    return clientFields[name] ?? serverFields[name];
  }

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setServerFields((current) => {
      if (!(name in current)) return current;
      const rest = { ...current };
      delete rest[name];
      return rest;
    });
  }

  function markTouched(name) {
    setTouched((current) => (current[name] ? current : { ...current, [name]: true }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setTouched({ email: true, password: true });
    const invalid = Object.keys(FIELD_IDS).find((name) => clientFields[name]);
    if (invalid) {
      document.getElementById(FIELD_IDS[invalid])?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    setServerFields({});
    try {
      const session = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { email: form.email, password: form.password },
      });
      setForm(EMPTY_FORM);
      setSession(session);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_CREDENTIALS') {
        // คงอีเมลไว้ ล้างรหัสผ่าน แล้วย้าย focus ไปที่ช่องรหัสผ่าน
        setError(err.message);
        setForm((current) => ({ ...current, password: '' }));
        setTouched((current) => ({ ...current, password: false }));
        passwordRef.current?.focus();
      } else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR' && Object.keys(err.fields).length > 0) {
        setServerFields(err.fields);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">เข้าสู่ระบบ</h1>
        <p className="text-muted">เข้าสู่ระบบด้วยอีเมลและรหัสผ่านเพื่อจองอุปกรณ์และดูการยืมของคุณ</p>
      </div>
      {expired ? <Alert tone="info">หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่</Alert> : null}
      {error ? <Alert>{error}</Alert> : null}
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field
          id={FIELD_IDS.email}
          label="อีเมล"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={form.email}
          onChange={(event) => updateField('email', event.target.value)}
          onBlur={() => markTouched('email')}
          error={fieldError('email')}
        />
        <PasswordField
          ref={passwordRef}
          id={FIELD_IDS.password}
          label="รหัสผ่าน"
          autoComplete="current-password"
          value={form.password}
          onChange={(event) => updateField('password', event.target.value)}
          onBlur={() => markTouched('password')}
          error={fieldError('password')}
        />
        <Button type="submit" busy={submitting}>
          {submitting ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}
        </Button>
      </form>
      <div className="flex flex-col items-start gap-1 border-t border-border pt-3">
        <a href={authHref('/register', next)} className={LINK_CLASS}>
          ยังไม่มีบัญชี? สมัครสมาชิก
        </a>
        <button
          type="button"
          aria-expanded={showForgot}
          aria-controls="login-forgot"
          onClick={() => setShowForgot((value) => !value)}
          className={`${LINK_CLASS} rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
        >
          ลืมรหัสผ่าน?
        </button>
        <div id="login-forgot" hidden={!showForgot} className="text-muted">
          <p>ติดต่อเจ้าหน้าที่พร้อมบัตรนักศึกษา เพื่อรับรหัสตั้งรหัสผ่านใหม่</p>
          {/* 002 FR-027: รหัสจากเจ้าหน้าที่ใช้ที่หน้าตั้งรหัสผ่านใหม่ */}
          <a href="#/reset-password" className={LINK_CLASS}>
            มีรหัสจากเจ้าหน้าที่แล้ว
          </a>
        </div>
      </div>
    </Card>
  );
}
