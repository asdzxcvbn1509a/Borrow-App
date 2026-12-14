// `#/reset-password` ตั้งรหัสผ่านใหม่ด้วยรหัสจากเจ้าหน้าที่ (002 contracts/ui-routes.md `#/reset-password`, US4, FR-027)
// โหลดด้วย React.lazy เพราะ validateResetPassword ใช้รายการรหัสผ่านที่ใช้บ่อย (research R5)
// - ไม่ต้องเข้าสู่ระบบ สำเร็จแล้ว session เป็นของบัญชีที่ตั้งรหัสผ่านใหม่ (server ออก cookie ใหม่ให้)
// - 401 INVALID_RESET_CODE ไม่บอกว่าผิดที่อีเมลหรือรหัส จึงแสดงด้วย Alert และคงค่าทุกช่องไว้ให้แก้
// - รหัสผ่านและรหัสจากเจ้าหน้าที่อยู่ใน state ของฟอร์มเท่านั้น และถูกล้างเมื่อสำเร็จ

import { useMemo, useState } from 'react';

import { validateResetPassword } from '../../../shared/accountValidation.js';
import { PASSWORD_RULES_HINT } from '../../../shared/messages.js';
import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import Field from '../components/Field.jsx';
import PasswordField from '../components/PasswordField.jsx';
import { useStudentSession } from '../sessionContext.js';

const EMPTY_FORM = { email: '', resetCode: '', newPassword: '', confirmPassword: '' };
const FIELD_IDS = {
  email: 'reset-email',
  resetCode: 'reset-code',
  newPassword: 'reset-new-password',
  confirmPassword: 'reset-confirm-password',
};
const FIELDS = Object.keys(FIELD_IDS);
const SUCCESS_NOTICE = 'ตั้งรหัสผ่านใหม่แล้ว';
/** หน้าที่ไปหลังตั้งรหัสผ่านใหม่สำเร็จ พร้อม Toast (contracts/ui-routes.md `#/reset-password`) */
const AFTER_RESET = '#/my-loans';

export default function ResetPasswordPage() {
  const { setSession, notify } = useStudentSession();
  const [form, setForm] = useState(EMPTY_FORM);
  const [touched, setTouched] = useState({});
  const [serverFields, setServerFields] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const clientFields = useMemo(() => validateResetPassword(form).fields, [form]);

  // ข้อความจาก server มาก่อน: "ห้ามเหมือนรหัสนักศึกษา" ตรวจได้ที่ server เท่านั้น (research R4)
  function fieldError(name) {
    if (!touched[name]) return undefined;
    return serverFields[name] ?? clientFields[name];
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
    setServerFields({});
    if (focusFirst(clientFields)) return;

    setSubmitting(true);
    setError(null);
    try {
      const session = await apiFetch('/api/auth/reset-password', { method: 'POST', body: form });
      setForm(EMPTY_FORM);
      setSession(session);
      notify(SUCCESS_NOTICE);
      window.location.hash = AFTER_RESET;
    } catch (err) {
      if (err instanceof ApiError && FIELDS.some((name) => err.fields[name])) {
        // 400 เช่น รหัสผ่านใหม่เหมือนรหัสนักศึกษา: แสดงใต้ช่องนั้น
        setServerFields(err.fields);
        focusFirst(err.fields);
      } else {
        // 401 INVALID_RESET_CODE และ 429 (พร้อมเวลาที่ต้องรอ): Alert โดยไม่ชี้ช่องและไม่ล้างค่า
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
        <h1 className="text-2xl font-bold">ตั้งรหัสผ่านใหม่</h1>
        <p className="text-muted">กรอกอีเมลของบัญชีและรหัสที่ได้จากเจ้าหน้าที่ รหัสใช้ได้ครั้งเดียวภายใน 60 นาที</p>
      </div>
      {error ? <Alert>{error}</Alert> : null}
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field
          label="อีเมล"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          {...fieldProps('email')}
        />
        <Field
          label="รหัสตั้งรหัสผ่านใหม่"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          hint="รหัส 8 ตัวที่ได้จากเจ้าหน้าที่ จะพิมพ์ขีดหรือไม่ก็ได้"
          inputClassName="font-mono uppercase"
          {...fieldProps('resetCode')}
        />
        <PasswordField
          label="รหัสผ่านใหม่"
          autoComplete="new-password"
          hint={PASSWORD_RULES_HINT}
          {...fieldProps('newPassword')}
        />
        <PasswordField label="ยืนยันรหัสผ่านใหม่" autoComplete="new-password" {...fieldProps('confirmPassword')} />
        <Button type="submit" busy={submitting}>
          {submitting ? 'กำลังตั้งรหัสผ่านใหม่…' : 'ตั้งรหัสผ่านใหม่'}
        </Button>
      </form>
    </Card>
  );
}
