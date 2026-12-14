// ฟอร์มรหัสผ่านเจ้าหน้าที่ของ `#/admin` (contracts/ui-routes.md, research R9, FR-020, FR-021)
// รหัสผ่านอยู่ใน state ของฟอร์มระหว่างส่งเท่านั้น ไม่เก็บในที่เก็บของเบราว์เซอร์ (Web Storage) หรือที่ใดในเบราว์เซอร์
// (ข้อกำหนดด้านความปลอดภัยใน constitution) หลังเข้าสู่ระบบ server ตั้ง cookie แบบ HttpOnly เอง

import { useState } from 'react';

import { FIELD_MESSAGES } from '../../../shared/messages.js';
import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import Field from '../components/Field.jsx';

export default function AdminLoginPage({ notice = null, onLoggedIn }) {
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    if (password === '') {
      setFieldError(FIELD_MESSAGES.password.required);
      return;
    }
    setSubmitting(true);
    setFieldError(null);
    setError(null);
    try {
      await apiFetch('/api/admin/login', { method: 'POST', body: { password } });
      setPassword('');
      onLoggedIn();
    } catch (err) {
      setPassword('');
      if (err instanceof ApiError && err.fields.password) setFieldError(err.fields.password);
      else setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <Card className="mx-auto flex w-full max-w-md flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">เข้าสู่ระบบเจ้าหน้าที่</h1>
        <p className="text-muted">กรอกรหัสผ่านเจ้าหน้าที่เพื่อดูและจัดการรายการยืมคืน</p>
      </div>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {error ? <Alert>{error}</Alert> : null}
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field
          id="admin-password"
          label="รหัสผ่าน"
          type="password"
          autoComplete="off"
          value={password}
          error={fieldError}
          onChange={(event) => {
            setPassword(event.target.value);
            setFieldError(null);
          }}
        />
        <Button type="submit" busy={submitting}>
          {submitting ? 'กำลังตรวจสอบ…' : 'เข้าสู่ระบบ'}
        </Button>
      </form>
    </Card>
  );
}
