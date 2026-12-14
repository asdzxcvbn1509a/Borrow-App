// `#/admin/closed-dates` วันปิดทำการ (US4) ตาม contracts/ui-routes.md (FR-030)
// - รายการวันปิดที่ยังไม่ผ่าน พร้อมปุ่มลบที่ผ่าน ConfirmDialog
// - ฟอร์มเพิ่ม: เลือกวันด้วย DateSelect (ปีนี้ถึงปีหน้า) ตรวจด้วย validateClosedDate แล้วเรียก preview
//   ก่อนเปิด ConfirmDialog ที่แสดงรายการที่กระทบ เมื่อยืนยันจึงเพิ่มจริง แล้วแสดงรายการที่กระทบพร้อมสถานะล่าสุด
// - รายการที่กระทบแสดงข้อมูลผู้ยืมแบบเดียวกับหน้ารายวัน (FR-022) รวมรหัสนักศึกษา
// - ได้ 401 ระหว่างใช้งานกลับไปที่ฟอร์มรหัสผ่าน
// - 002: มีลิงก์ "บัญชีนักศึกษา" ไป `#/admin/accounts` (002 contracts/ui-routes.md, FR-025)

import { useEffect, useState } from 'react';

import { isValidISODate, todayInBangkok } from '../../../shared/dates.js';
import { ERROR_MESSAGES } from '../../../shared/messages.js';
import { validateClosedDate } from '../../../shared/validation.js';
import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DateSelect from '../components/DateSelect.jsx';
import Field from '../components/Field.jsx';
import Icon from '../components/Icon.jsx';
import RequireAdmin from '../components/RequireAdmin.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import Toast from '../components/Toast.jsx';
import { formatThaiDate } from '../format.js';

const EMPTY_FORM = { date: '', note: '' };

function AffectedList({ loans }) {
  return (
    <ul className="flex flex-col gap-2">
      {loans.map((loan) => (
        <li key={loan.loanCode} className="flex flex-col gap-1 rounded-xl border border-border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono font-bold tracking-wider text-primary">{loan.loanCode}</span>
            <StatusBadge status={loan.status} cancelReason={loan.cancelReason} overdue={loan.isOverdue} />
          </div>
          <span className="font-semibold wrap-break-word">{loan.fullName}</span>
          <span className="text-muted">รหัสนักศึกษา {loan.studentId}</span>
          <span className="break-all text-muted">{loan.email}</span>
          <span className="text-muted">
            {loan.type.name} · {loan.assetCode}
          </span>
          <span className="text-muted">
            {formatThaiDate(loan.pickupDate)} ถึง {formatThaiDate(loan.returnDate)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function AddConfirmation({ date, note, affected }) {
  return (
    <>
      <p>
        เพิ่ม <span className="font-bold">{formatThaiDate(date)}</span> เป็นวันปิดทำการ
        {note ? <span className="text-muted"> ({note})</span> : null}
      </p>
      {affected.length === 0 ? (
        <p className="text-muted">ไม่มีการยืมที่วันรับหรือวันคืนตรงวันนี้</p>
      ) : (
        <>
          <p className="font-semibold text-danger">มี {affected.length} รายการที่วันรับหรือวันคืนตรงวันนี้</p>
          <AffectedList loans={affected} />
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            <li>การจองที่ยังไม่รับของจะถูกยกเลิกทันทีด้วยเหตุผล &quot;เจ้าหน้าที่ยกเลิก&quot;</li>
            <li>ของที่รับไปแล้วต้องรับคืนก่อนวันปิด ไม่งั้นจะนับว่าเกินกำหนดคืน</li>
            <li>ระบบไม่ส่งอีเมล กรุณาแจ้งผู้ยืมเอง</li>
          </ul>
        </>
      )}
    </>
  );
}

function ClosedDatesView({ onUnauthorized }) {
  const [nonce, setNonce] = useState(0);
  const [loaded, setLoaded] = useState({ nonce: -1 });

  const [form, setForm] = useState(EMPTY_FORM);
  const [touched, setTouched] = useState(false);
  const [serverFields, setServerFields] = useState({});
  const [previewing, setPreviewing] = useState(false);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiFetch('/api/admin/closed-dates'), apiFetch('/api/calendar')]).then(
      ([list, calendar]) => {
        if (!cancelled) setLoaded({ nonce, list, today: calendar.today });
      },
      (error) => {
        if (cancelled) return;
        if (error.status === 401) onUnauthorized();
        else setLoaded({ nonce, error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [nonce, onUnauthorized]);

  // หลังเพิ่มหรือลบให้แสดงรายการเดิมระหว่างโหลดใหม่
  const data = loaded.nonce === -1 ? null : loaded;
  const today = data?.today ?? null;
  const thisYear = Number((today ?? todayInBangkok()).slice(0, 4));
  const clientFields = today ? validateClosedDate(form, { today }).fields : {};
  const fieldError = (name) => (touched ? (clientFields[name] ?? serverFields[name]) : serverFields[name]);

  function updateForm(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setServerFields((current) => ({ ...current, [name]: undefined }));
  }

  function showError(err) {
    if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
      setServerFields(err.fields);
      setTouched(true);
    } else if (err instanceof ApiError && err.code === 'ALREADY_CLOSED') {
      setServerFields({ date: err.message });
      setTouched(true);
    } else {
      setFeedback({ tone: 'error', message: errorMessage(err) });
    }
  }

  async function submitAdd(event) {
    event.preventDefault();
    if (!today || previewing) return;
    setTouched(true);
    const checked = validateClosedDate(form, { today });
    if (!checked.ok) return;
    // รายการที่โหลดไว้มีวันปิดตั้งแต่วันนี้ทั้งหมด จึงบอกได้ทันทีว่าวันนี้ปิดอยู่แล้ว ไม่ต้องดูผลกระทบ
    if (data?.list?.some((item) => item.date === checked.value.date)) {
      setServerFields({ date: ERROR_MESSAGES.ALREADY_CLOSED });
      return;
    }
    setPreviewing(true);
    setFeedback(null);
    try {
      const preview = await apiFetch('/api/admin/closed-dates/preview', {
        method: 'POST',
        body: { date: checked.value.date },
      });
      setPending({ kind: 'add', date: checked.value.date, note: checked.value.note, affected: preview.affected });
    } catch (err) {
      if (err.status === 401) {
        onUnauthorized();
        return;
      }
      showError(err);
    }
    setPreviewing(false);
  }

  async function confirmPending() {
    setBusy(true);
    try {
      if (pending.kind === 'add') {
        const added = await apiFetch('/api/admin/closed-dates', {
          method: 'POST',
          body: { date: pending.date, note: pending.note },
        });
        setResult(added);
        setForm(EMPTY_FORM);
        setTouched(false);
        setFeedback({ tone: 'success', message: `เพิ่ม ${formatThaiDate(added.date)} เป็นวันปิดทำการแล้ว` });
      } else {
        await apiFetch(`/api/admin/closed-dates/${pending.date}`, { method: 'DELETE' });
        setFeedback({ tone: 'success', message: `ลบวันปิด ${formatThaiDate(pending.date)} แล้ว` });
      }
    } catch (err) {
      if (err.status === 401) {
        onUnauthorized();
        return;
      }
      showError(err);
    }
    setBusy(false);
    setPending(null);
    setNonce((n) => n + 1);
  }

  const addHasBooked = pending?.kind === 'add' && pending.affected.some((loan) => loan.status === 'booked');

  let list;
  if (!data) {
    list = (
      <p role="status" className="text-muted">
        กำลังโหลดวันปิดทำการ…
      </p>
    );
  } else if (data.error) {
    list = (
      <div className="flex flex-col gap-3">
        <Alert>{errorMessage(data.error)}</Alert>
        <Button variant="secondary" onClick={() => setNonce((n) => n + 1)}>
          ลองใหม่
        </Button>
      </div>
    );
  } else if (data.list.length === 0) {
    list = <p className="rounded-xl bg-muted/10 p-3 text-muted">ยังไม่มีวันปิดทำการที่จะถึง</p>;
  } else {
    list = (
      <ul className="flex flex-col divide-y divide-border">
        {data.list.map((item) => (
          <li key={item.date} className="flex items-center justify-between gap-3 py-2">
            <div className="flex min-w-0 flex-col">
              <span className="font-semibold">
                {formatThaiDate(item.date)}
                {item.date === today ? ' (วันนี้)' : ''}
              </span>
              {item.note ? <span className="text-sm text-muted wrap-break-word">{item.note}</span> : null}
            </div>
            <Button
              variant="secondary"
              aria-label={`ลบวันปิด ${formatThaiDate(item.date)}`}
              onClick={() => {
                setFeedback(null);
                setPending({ kind: 'remove', date: item.date, note: item.note });
              }}
            >
              <Icon name="trash" />
              ลบ
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <nav aria-label="หน้าของเจ้าหน้าที่" className="flex flex-wrap items-center gap-x-1">
            <a
              href="#/admin"
              className="inline-flex min-h-11 items-center gap-1 rounded-xl pr-3 font-semibold text-primary hover:bg-primary/10"
            >
              <Icon name="back" />
              รายการยืมและคืน
            </a>
            <a
              href="#/admin/accounts"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold text-primary hover:bg-primary/10"
            >
              <Icon name="user" />
              บัญชีนักศึกษา
            </a>
          </nav>
          <h1 className="text-xl font-bold">วันปิดทำการ</h1>
          <p className="text-muted">วันปิดไม่นับเป็นวันทำการ และนักศึกษาเลือกเป็นวันรับหรือวันคืนไม่ได้</p>
        </div>
        <form noValidate onSubmit={submitAdd} className="flex flex-col gap-3">
          <DateSelect
            id="closed-date"
            label="วันที่ปิด"
            fromYear={thisYear}
            toYear={thisYear + 1}
            hint={isValidISODate(form.date) ? formatThaiDate(form.date) : undefined}
            value={form.date}
            error={fieldError('date')}
            onChange={(value) => updateForm('date', value)}
          />
          <Field
            id="closed-note"
            label="หมายเหตุ (ไม่บังคับ)"
            hint="ไม่เกิน 100 ตัวอักษร เช่น ปิดปรับปรุงห้อง"
            autoComplete="off"
            value={form.note}
            error={fieldError('note')}
            onChange={(event) => updateForm('note', event.target.value)}
          />
          <Button type="submit" busy={previewing} disabled={!today}>
            <Icon name="plus" />
            {previewing ? 'กำลังตรวจรายการที่กระทบ…' : 'เพิ่มวันปิด'}
          </Button>
        </form>
      </Card>

      {result ? (
        <Card aria-labelledby="closed-date-result" className="flex flex-col gap-3">
          <h2 id="closed-date-result" className="text-lg font-bold">
            เพิ่ม {formatThaiDate(result.date)} แล้ว
          </h2>
          {result.affected.length === 0 ? (
            <p className="text-muted">ไม่มีการยืมที่กระทบ</p>
          ) : (
            <>
              <p>รายการที่กระทบพร้อมสถานะล่าสุด ระบบไม่ส่งอีเมล กรุณาแจ้งผู้ยืมเอง</p>
              <AffectedList loans={result.affected} />
            </>
          )}
          <Button variant="secondary" onClick={() => setResult(null)}>
            ปิด
          </Button>
        </Card>
      ) : null}

      <Card aria-labelledby="closed-date-list" className="flex flex-col gap-3">
        <h2 id="closed-date-list" className="text-lg font-bold">
          วันปิดที่กำหนดไว้
        </h2>
        {list}
      </Card>

      {feedback ? (
        <Toast tone={feedback.tone} onClose={() => setFeedback(null)}>
          {feedback.message}
        </Toast>
      ) : null}

      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === 'remove' ? 'ยืนยันการลบวันปิด' : 'ยืนยันการเพิ่มวันปิด'}
        confirmLabel={pending?.kind === 'remove' ? 'ยืนยันลบ' : 'ยืนยันเพิ่มวันปิด'}
        confirmVariant={pending?.kind === 'remove' || addHasBooked ? 'danger' : 'primary'}
        cancelLabel="ปิด"
        busy={busy}
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      >
        {pending?.kind === 'add' ? <AddConfirmation {...pending} /> : null}
        {pending?.kind === 'remove' ? (
          <p>
            ลบ <span className="font-bold">{formatThaiDate(pending.date)}</span> ออกจากวันปิดทำการใช่ไหม
            วันนั้นจะกลับมาเป็นวันทำการ และนักศึกษาเลือกเป็นวันรับหรือวันคืนได้
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

export default function AdminClosedDatesPage() {
  return <RequireAdmin>{({ onUnauthorized }) => <ClosedDatesView onUnauthorized={onUnauthorized} />}</RequireAdmin>;
}
