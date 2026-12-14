// `#/register` สมัครสมาชิก (002 contracts/ui-routes.md `#/register`, US1 ข้อ 1–4, FR-001–FR-006)
// โหลดด้วย React.lazy เพราะ validateRegistration ใช้รายการรหัสผ่านที่ใช้บ่อย ซึ่งไม่ควรอยู่ใน bundle หลัก (research R5)
// รหัสผ่านอยู่ใน state ของฟอร์มเท่านั้น และถูกล้างเมื่อสมัครสำเร็จ

import { useEffect, useMemo, useState } from 'react';

import { validateRegistration } from '../../../shared/accountValidation.js';
import { PASSWORD_RULES_HINT } from '../../../shared/messages.js';
import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import Field from '../components/Field.jsx';
import PasswordField from '../components/PasswordField.jsx';
import { authHref, safeNext, useStudentSession } from '../sessionContext.js';

const EMPTY_FORM = { fullName: '', studentId: '', email: '', password: '', confirmPassword: '' };
const FIELD_IDS = {
  fullName: 'register-full-name',
  studentId: 'register-student-id',
  email: 'register-email',
  password: 'register-password',
  confirmPassword: 'register-confirm-password',
};
const FIELDS = Object.keys(FIELD_IDS);
const LINK_CLASS = 'inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4';

export default function RegisterPage({ query }) {
  const { status, setSession } = useStudentSession();
  const next = safeNext(query?.get('next'));

  const [form, setForm] = useState(EMPTY_FORM);
  const [touched, setTouched] = useState({});
  const [serverFields, setServerFields] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // สมัครสำเร็จหรือเข้าสู่ระบบอยู่แล้ว: ไปที่ next แทนหน้านี้ในประวัติ
  useEffect(() => {
    if (status === 'authenticated') window.location.replace(`#${next}`);
  }, [status, next]);

  const clientFields = useMemo(() => validateRegistration(form).fields, [form]);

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

  function focusFirst(fields) {
    const name = FIELDS.find((field) => fields[field]);
    if (name) document.getElementById(FIELD_IDS[name])?.focus();
    return Boolean(name);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setTouched(Object.fromEntries(FIELDS.map((name) => [name, true])));
    if (focusFirst(clientFields)) return;

    setSubmitting(true);
    setError(null);
    setServerFields({});
    try {
      const session = await apiFetch('/api/auth/register', { method: 'POST', body: form });
      setForm(EMPTY_FORM);
      setSession(session);
    } catch (err) {
      if (err instanceof ApiError && FIELDS.some((name) => err.fields[name])) {
        // 409 ACCOUNT_EXISTS และ 400 แสดงข้อความที่ช่องที่เกี่ยวข้อง (US1 ข้อ 2–4)
        setServerFields(err.fields);
        focusFirst(err.fields);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const fieldProps = (name) => ({
    id: FIELD_IDS[name],
    value: form[name],
    onChange: (event) => updateField(name, event.target.value),
    onBlur: () => markTouched(name),
    error: fieldError(name),
  });

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">สมัครสมาชิก</h1>
        <p className="text-muted">สมัครด้วยรหัสนักศึกษาและอีเมลของคุณ แล้วจองอุปกรณ์ได้โดยไม่ต้องกรอกข้อมูลซ้ำ</p>
      </div>
      {error ? <Alert>{error}</Alert> : null}
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field label="ชื่อ-นามสกุล" autoComplete="name" {...fieldProps('fullName')} />
        <Field
          label="รหัสนักศึกษา"
          inputMode="numeric"
          autoComplete="off"
          hint="ตัวเลข 8–13 หลัก"
          {...fieldProps('studentId')}
        />
        <Field
          label="อีเมล"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          {...fieldProps('email')}
        />
        <PasswordField label="รหัสผ่าน" autoComplete="new-password" hint={PASSWORD_RULES_HINT} {...fieldProps('password')} />
        <PasswordField label="ยืนยันรหัสผ่าน" autoComplete="new-password" {...fieldProps('confirmPassword')} />
        <Button type="submit" busy={submitting}>
          {submitting ? 'กำลังสมัคร…' : 'สมัครสมาชิก'}
        </Button>
      </form>
      <div className="border-t border-border pt-3">
        <a href={authHref('/login', next)} className={LINK_CLASS}>
          มีบัญชีแล้ว? เข้าสู่ระบบ
        </a>
      </div>
    </Card>
  );
}
