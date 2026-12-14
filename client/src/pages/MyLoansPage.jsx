// `#/my-loans` การยืมของฉัน (002 contracts/ui-routes.md `#/my-loans`, US3, FR-019–FR-024, FR-033)
// - ต้องเข้าสู่ระบบ (RequireStudent) และดึง GET /api/me/loans ใหม่ทุกครั้งที่เปิดหน้า แสดงตามลำดับที่ API ส่งมา (FR-020)
// - ยกเลิกได้เฉพาะสถานะ "จองแล้ว" ด้วย 2 แตะ: ปุ่มในรายการแล้วยืนยันใน ConfirmDialog (SC-006)
// - 404 หรือ 409 แสดงข้อความจาก API แล้วดึงรายการใหม่เพื่อให้เห็นสถานะล่าสุด (US3 ข้อ 3)
// ข้อความแจ้งผลวางนอก card จึงใช้เฉพาะ Alert แบบ error และ success (client/tests/contrast.test.js)

import { useEffect, useState } from 'react';

import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import Summary from '../components/Summary.jsx';
import { formatThaiDate } from '../format.js';
import { RequireStudent } from '../session.jsx';
import { useStudentSession } from '../sessionContext.js';

const LINK_CLASS = 'inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4';

function AccountHeader({ account }) {
  return (
    <Card className="flex flex-col gap-3">
      <h1 className="text-2xl font-bold">การยืมของฉัน</h1>
      <Summary
        items={[
          ['ชื่อ', account.fullName],
          ['รหัสนักศึกษา', account.studentId],
          ['อีเมล', account.email],
        ]}
      />
      <a href="#/password" className={`${LINK_CLASS} self-start`}>
        เปลี่ยนรหัสผ่าน
      </a>
    </Card>
  );
}

function LoanItem({ loan, onCancel }) {
  return (
    <li>
      <Card as="article" aria-label={`การยืม ${loan.loanCode}`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-lg font-bold tracking-wider text-primary">{loan.loanCode}</span>
          <StatusBadge status={loan.status} cancelReason={loan.cancelReason} overdue={loan.isOverdue} />
        </div>
        {loan.isOverdue ? (
          <p className="flex items-start gap-1.5 font-semibold text-danger">
            <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
            <span>กรุณานำอุปกรณ์มาคืนที่เจ้าหน้าที่</span>
          </p>
        ) : null}
        <Summary
          items={[
            ['ประเภท', loan.type.name],
            ['รหัสครุภัณฑ์', loan.assetCode],
            ['วันรับ', formatThaiDate(loan.pickupDate)],
            ['วันคืน', formatThaiDate(loan.returnDate)],
          ]}
        />
        {loan.status === 'booked' ? (
          <Button variant="danger" onClick={() => onCancel(loan)}>
            ยกเลิกการจอง
          </Button>
        ) : null}
      </Card>
    </li>
  );
}

function EmptyLoans() {
  return (
    <Card className="flex flex-col items-start gap-2">
      <p className="text-lg font-semibold">ยังไม่มีการยืม</p>
      <a href="#/" className={LINK_CLASS}>
        จองอุปกรณ์
      </a>
    </Card>
  );
}

function MyLoans() {
  const { account } = useStudentSession();
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState({ nonce: null });
  const [target, setTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let ignore = false;
    apiFetch('/api/me/loans').then(
      (loans) => {
        if (!ignore) setResult({ nonce, loans });
      },
      (error) => {
        if (!ignore) setResult({ nonce, error });
      },
    );
    return () => {
      ignore = true;
    };
  }, [nonce]);

  // ระหว่างดึงรายการใหม่ (เช่นหลังยกเลิกไม่สำเร็จ) ให้แสดงรายการเดิมไว้ หน้าจึงไม่กระโดด
  const loading = result.nonce !== nonce;
  const loans = result.loans ?? null;

  function openCancel(loan) {
    setNotice(null);
    setTarget(loan);
  }

  async function confirmCancel() {
    if (!target || cancelling) return;
    setCancelling(true);
    try {
      const updated = await apiFetch(`/api/me/loans/${encodeURIComponent(target.loanCode)}/cancel`, { method: 'POST' });
      setResult((current) => ({
        ...current,
        loans: current.loans?.map((loan) => (loan.loanCode === updated.loanCode ? updated : loan)) ?? null,
      }));
      setNotice({ tone: 'success', message: `ยกเลิกการจอง ${updated.loanCode} แล้ว วันที่จองไว้ว่างให้คนอื่นจองได้ทันที` });
    } catch (err) {
      setNotice({ tone: 'error', message: errorMessage(err) });
      // 404 หรือ 409: การยืมเปลี่ยนไปแล้ว จึงดึงรายการใหม่ให้เห็นสถานะล่าสุด (US3 ข้อ 3)
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) setNonce((n) => n + 1);
    } finally {
      setCancelling(false);
      setTarget(null);
    }
  }

  let content;
  if (loans) {
    content = loans.length === 0 ? (
      <EmptyLoans />
    ) : (
      <ul aria-label="รายการการยืม" aria-busy={loading || undefined} className="flex flex-col gap-3">
        {loans.map((loan) => (
          <LoanItem key={loan.loanCode} loan={loan} onCancel={openCancel} />
        ))}
      </ul>
    );
  } else if (result.error && !loading) {
    content = (
      <Card className="flex flex-col gap-3">
        <Alert>{errorMessage(result.error)}</Alert>
        <Button variant="secondary" onClick={() => setNonce((n) => n + 1)}>
          ลองใหม่
        </Button>
      </Card>
    );
  } else {
    content = (
      <Card>
        <p role="status" className="text-muted">
          กำลังโหลดการยืม…
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <AccountHeader account={account} />
      {notice ? <Alert tone={notice.tone}>{notice.message}</Alert> : null}
      {content}
      <Card className="flex flex-col items-start gap-1">
        <p className="text-muted">
          การยืมที่จองก่อนมีระบบสมาชิกไม่แสดงที่นี่ ดูและยกเลิกได้ที่หน้าตรวจสอบการยืมด้วยรหัสการยืม
        </p>
        <a href="#/check" className={LINK_CLASS}>
          ตรวจสอบการยืมด้วยรหัสการยืม
        </a>
      </Card>

      <ConfirmDialog
        open={target !== null}
        title="ยืนยันการยกเลิกการจอง"
        confirmLabel="ยืนยันยกเลิกการจอง"
        confirmVariant="danger"
        cancelLabel="ไม่ยกเลิก"
        busy={cancelling}
        onConfirm={confirmCancel}
        onCancel={() => setTarget(null)}
      >
        {target ? (
          <p>
            ยกเลิกการจอง <span className="font-mono font-bold">{target.loanCode}</span>? วันที่จองไว้จะว่างให้คนอื่นจองทันที
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

export default function MyLoansPage() {
  return (
    <RequireStudent>
      <MyLoans />
    </RequireStudent>
  );
}
