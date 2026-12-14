// `#/password` เปลี่ยนรหัสผ่าน (002 contracts/ui-routes.md `#/password`, US1 ข้อ 11–12, FR-033)
// ต้องเข้าสู่ระบบ (RequireStudent) และโหลดด้วย React.lazy เพราะใช้รายการรหัสผ่านที่ใช้บ่อย (research R5)
// ช่องอีเมลแบบอ่านอย่างเดียวช่วยให้ตัวจัดการรหัสผ่านบันทึกรหัสใหม่ให้บัญชีที่ถูกต้อง

import { useMemo, useState } from 'react';

import { validatePasswordChange } from '../../../shared/accountValidation.js';
import { PASSWORD_RULES_HINT } from '../../../shared/messages.js';
import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import Field from '../components/Field.jsx';
import PasswordField from '../components/PasswordField.jsx';
import { RequireStudent } from '../session.jsx';
import { useStudentSession } from '../sessionContext.js';

const EMPTY_FORM = { currentPassword: '', newPassword: '', confirmPassword: '' };
const FIELD_IDS = {
  currentPassword: 'password-current',
  newPassword: 'password-new',
  confirmPassword: 'password-confirm',
};
const FIELDS = Object.keys(FIELD_IDS);
const SUCCESS_NOTICE = 'เปลี่ยนรหัสผ่านแล้ว เครื่องอื่นที่เข้าสู่ระบบด้วยบัญชีนี้ถูกออกจากระบบแล้ว';
/** หน้าที่ไปหลังเปลี่ยนสำเร็จ พร้อม Toast (002 contracts/ui-routes.md `#/password`) */
const AFTER_CHANGE = '#/my-loans';

function ChangePasswordForm() {
  const { account, setSession, notify } = useStudentSession();
  const [form, setForm] = useState(EMPTY_FORM);
  const [touched, setTouched] = useState({});
  const [serverFields, setServerFields] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const clientFields = useMemo(
    () => validatePasswordChange(form, { studentId: account.studentId, email: account.email }).fields,
    [form, account],
  );

  // ข้อความจาก server มาก่อน: "รหัสผ่านเดิมไม่ถูกต้อง" ต้องยังแสดงหลังล้างช่องนั้น จนกว่าจะพิมพ์ใหม่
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
      const session = await apiFetch('/api/me/password', { method: 'POST', body: form });
      setForm(EMPTY_FORM);
      setSession(session);
      notify(SUCCESS_NOTICE);
      window.location.hash = AFTER_CHANGE;
    } catch (err) {
      if (err instanceof ApiError && FIELDS.some((name) => err.fields[name])) {
        setServerFields(err.fields);
        // รหัสผ่านเดิมไม่ถูก: ล้างช่องนั้นให้กรอกใหม่ (US1 ข้อ 12)
        if (err.fields.currentPassword) setForm((current) => ({ ...current, currentPassword: '' }));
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
        <h1 className="text-2xl font-bold">เปลี่ยนรหัสผ่าน</h1>
        <p className="text-muted">เมื่อเปลี่ยนแล้ว เครื่องอื่นที่เข้าสู่ระบบด้วยบัญชีนี้จะถูกออกจากระบบ</p>
      </div>
      {error ? <Alert>{error}</Alert> : null}
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field
          id="password-account-email"
          label="อีเมลของบัญชี"
          type="email"
          autoComplete="username"
          readOnly
          value={account.email}
        />
        <PasswordField label="รหัสผ่านเดิม" autoComplete="current-password" {...fieldProps('currentPassword')} />
        <PasswordField
          label="รหัสผ่านใหม่"
          autoComplete="new-password"
          hint={PASSWORD_RULES_HINT}
          {...fieldProps('newPassword')}
        />
        <PasswordField label="ยืนยันรหัสผ่านใหม่" autoComplete="new-password" {...fieldProps('confirmPassword')} />
        <Button type="submit" busy={submitting}>
          {submitting ? 'กำลังเปลี่ยนรหัสผ่าน…' : 'เปลี่ยนรหัสผ่าน'}
        </Button>
      </form>
    </Card>
  );
}

export default function ChangePasswordPage() {
  return (
    <RequireStudent>
      <ChangePasswordForm />
    </RequireStudent>
  );
}
