// `#/check` และ `#/check/XXXX-XXXX` ตรวจสอบการยืม (US3) ตาม contracts/ui-routes.md
// - รับรหัสการยืมทั้งแบบมีและไม่มีขีด รหัสใน URL ถูกเติมในช่องและค้นทันที
// - แสดงรายละเอียดพร้อมป้ายสถานะโดยไม่มีอีเมล (FR-016) และยกเลิกได้เฉพาะสถานะจองแล้ว (FR-017, FR-018)
// - 404 แสดง "ไม่พบการยืมนี้" และ 429 แสดงเวลาที่ต้องรอ (FR-019)

import { useEffect, useState } from 'react';

import { validateLoanCode } from '../../../shared/validation.js';
import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import Field from '../components/Field.jsx';
import Icon from '../components/Icon.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import Summary from '../components/Summary.jsx';
import { formatLoanCode, formatThaiDate } from '../format.js';

/** คำแนะนำตามสถานะ */
const STATUS_HINTS = {
  booked: 'มารับอุปกรณ์ที่ห้องปฏิบัติการในวันรับ ถ้าไม่มารับภายในวันรับ การจองจะถูกยกเลิกอัตโนมัติ',
  picked_up: 'รับอุปกรณ์ไปแล้ว กรุณานำมาคืนเจ้าหน้าที่ภายในวันคืน',
  returned: 'คืนอุปกรณ์เรียบร้อยแล้ว',
  cancelled: 'การยืมนี้ถูกยกเลิกแล้ว ถ้ายังต้องการอุปกรณ์ กรุณาจองใหม่',
};

function LoanView({ loan, onCancel }) {
  return (
    <Card aria-labelledby="check-result" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 id="check-result" className="text-lg font-bold">
            รายละเอียดการยืม
          </h2>
          <span className="font-mono text-2xl font-bold tracking-widest text-primary">{loan.loanCode}</span>
        </div>
        <StatusBadge status={loan.status} cancelReason={loan.cancelReason} />
      </div>
      <p className="text-muted">{STATUS_HINTS[loan.status]}</p>
      <Summary
        items={[
          ['ประเภท', loan.type.name],
          ['รหัสครุภัณฑ์', loan.assetCode],
          ['วันรับ', formatThaiDate(loan.pickupDate)],
          ['วันคืน', formatThaiDate(loan.returnDate)],
          ['จำนวน', `${loan.businessDays} วันทำการ`],
          ['ผู้ยืม', loan.fullName],
          ['รหัสนักศึกษา', loan.studentIdMasked],
        ]}
      />
      {loan.status === 'booked' ? (
        <Button variant="danger" onClick={onCancel}>
          ยกเลิกการยืม
        </Button>
      ) : null}
    </Card>
  );
}

export default function CheckPage({ params }) {
  // App ใส่ key ตาม path หน้านี้จึงเริ่มใหม่ทุกครั้งที่รหัสใน URL เปลี่ยน
  const urlCode = params?.[0] ?? '';
  const urlCheck = validateLoanCode(urlCode);
  const lookupCode = urlCode && urlCheck.ok ? urlCheck.value : null;

  const [input, setInput] = useState(urlCode);
  const [fieldError, setFieldError] = useState(urlCode && !urlCheck.ok ? urlCheck.fields.code : null);
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState({ key: null });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState(null);

  const key = lookupCode ? `${lookupCode}|${nonce}` : null;
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    const [code] = key.split('|');
    apiFetch(`/api/loans/${code}`).then(
      (data) => {
        if (!cancelled) setResult({ key, data });
      },
      (error) => {
        if (!cancelled) setResult({ key, error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key]);

  // ระหว่างโหลดใหม่ของรหัสเดิม (เช่นหลังยกเลิก) ให้แสดงผลเดิมไว้
  const current = key && result.key?.split('|')[0] === lookupCode ? result : null;
  const loading = key !== null && result.key !== key;
  const serverFieldError = current?.error instanceof ApiError ? current.error.fields.code : undefined;

  function submit(event) {
    event.preventDefault();
    const checked = validateLoanCode(input);
    if (!checked.ok) {
      setFieldError(checked.fields.code);
      return;
    }
    const target = `#/check/${formatLoanCode(checked.value)}`;
    if (window.location.hash === target) {
      setNotice(null);
      setNonce((n) => n + 1);
    } else {
      window.location.hash = target;
    }
  }

  async function confirmCancel() {
    setCancelling(true);
    try {
      const updated = await apiFetch(`/api/loans/${lookupCode}/cancel`, { method: 'POST' });
      setResult({ key, data: updated });
      setNotice({ tone: 'success', message: `ยกเลิกการยืม ${updated.loanCode} แล้ว อุปกรณ์ว่างให้คนอื่นจองได้ทันที` });
    } catch (err) {
      setNotice({ tone: 'error', message: errorMessage(err) });
      // 409 INVALID_STATE: สถานะเปลี่ยนไปก่อนแล้ว จึงโหลดสถานะล่าสุดมาแสดง
      if (err instanceof ApiError && err.details.status) setNonce((n) => n + 1);
    }
    setCancelling(false);
    setConfirmOpen(false);
  }

  let content = null;
  if (current?.data) {
    content = (
      <LoanView
        loan={current.data}
        onCancel={() => {
          setNotice(null);
          setConfirmOpen(true);
        }}
      />
    );
  } else if (current?.error && !serverFieldError) {
    const retryable = !(current.error instanceof ApiError) || current.error.status === 0 || current.error.status >= 500;
    content = (
      <Card className="flex flex-col gap-3">
        <Alert>
          <p>{errorMessage(current.error)}</p>
          {current.error.status === 404 ? <p>ตรวจรหัสอีกครั้ง หรือติดต่อเจ้าหน้าที่ถ้าลืมรหัสการยืม</p> : null}
        </Alert>
        {retryable ? (
          <Button variant="secondary" onClick={() => setNonce((n) => n + 1)}>
            ลองใหม่
          </Button>
        ) : null}
      </Card>
    );
  } else if (loading) {
    content = (
      <Card>
        <p role="status" className="text-muted">
          กำลังค้นหา…
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold">ตรวจสอบการยืม</h1>
          <p className="text-muted">กรอกรหัสการยืม 8 ตัวที่ได้ตอนจอง เพื่อดูสถานะหรือยกเลิกการจอง</p>
        </div>
        <form noValidate onSubmit={submit} className="flex flex-col gap-3">
          <Field
            id="check-code"
            label="รหัสการยืม"
            placeholder="เช่น K7QX-3MPA"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            inputClassName="font-mono tracking-wider"
            value={input}
            error={fieldError ?? serverFieldError}
            onChange={(event) => {
              setInput(event.target.value);
              setFieldError(null);
            }}
          />
          <Button type="submit" busy={loading && !current}>
            <Icon name="search" />
            ตรวจสอบ
          </Button>
        </form>
      </Card>

      {notice ? <Alert tone={notice.tone}>{notice.message}</Alert> : null}
      {content}

      <ConfirmDialog
        open={confirmOpen}
        title="ยืนยันการยกเลิกการยืม"
        confirmLabel="ยืนยันยกเลิกการยืม"
        confirmVariant="danger"
        cancelLabel="ไม่ยกเลิก"
        busy={cancelling}
        onConfirm={confirmCancel}
        onCancel={() => setConfirmOpen(false)}
      >
        {current?.data ? (
          <>
            <p>
              ยกเลิกการยืมรหัส <span className="font-mono font-bold">{current.data.loanCode}</span> ใช่ไหม
            </p>
            <p className="text-muted">
              เมื่อยกเลิกแล้วจะกลับมาใช้รหัสนี้ไม่ได้ และอุปกรณ์จะว่างให้คนอื่นจองทันที ถ้ายังต้องการอุปกรณ์ต้องจองใหม่
            </p>
          </>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
