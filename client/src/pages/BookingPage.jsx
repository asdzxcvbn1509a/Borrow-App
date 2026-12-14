// `#/` จองอุปกรณ์ (US1) ตาม contracts/ui-routes.md และส่วนที่เปลี่ยนใน 002 contracts/ui-routes.md `#/`
// ขั้น 1–3: เลือกประเภท → เลือกวันรับและวันคืน → ดูจำนวนว่าง ใช้ได้โดยไม่ต้องเข้าสู่ระบบ (FR-006, FR-007, 002 FR-014)
// สิ่งที่เลือกอยู่ใน query ของ URL (type, pickup, return) หลังเข้าสู่ระบบหรือสมัครจึงกลับมาที่การจองเดิม (002 US2 ข้อ 1–2)
// ขั้นยืนยัน: ผู้ยืมคือบัญชีที่เข้าสู่ระบบ (แสดงเป็นข้อความ) → ConfirmDialog → รหัสการยืม หรือข้อความผิดพลาด
// (FR-010–FR-015, FR-038, 002 FR-013, FR-015, FR-018)

import { useEffect, useMemo, useRef, useState } from 'react';

import { MAX_BUSINESS_DAYS, nthBusinessDay } from '../../../shared/dates.js';
import { validateAvailabilityQuery, validateBooking } from '../../../shared/validation.js';
import { ApiError, apiFetch, errorMessage, newRequestId } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DayPicker from '../components/DayPicker.jsx';
import Icon from '../components/Icon.jsx';
import Summary from '../components/Summary.jsx';
import { formatThaiDate } from '../format.js';
import { authHref, currentHashPath, useStudentSession } from '../sessionContext.js';

/** ใช้แทน requestId จริงตอนตรวจข้อมูลในหน้าเว็บเท่านั้น (requestId จริงสร้างตอนส่ง) */
const CHECK_ONLY_REQUEST_ID = '00000000-0000-4000-8000-000000000000';
const NO_SELECTION = { typeId: null, pickupDate: null, returnDate: null };
/** ลิงก์ที่หน้าตาเหมือน Button: พื้นที่กดอย่างน้อย 44×44px และสีเดียวกับ VARIANTS ใน Button.jsx */
const LINK_BUTTON_BASE =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-base font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';
const LINK_BUTTON = {
  primary: `${LINK_BUTTON_BASE} bg-primary text-surface hover:opacity-95`,
  secondary: `${LINK_BUTTON_BASE} border border-border bg-surface text-foreground hover:bg-primary/10`,
};

/** path ของหน้าจองพร้อมสิ่งที่เลือก เช่น "/?type=1&pickup=2026-12-14&return=2026-12-16" */
function bookingPath({ typeId, pickupDate, returnDate }) {
  const params = new URLSearchParams();
  if (typeId) params.set('type', String(typeId));
  if (pickupDate) params.set('pickup', pickupDate);
  if (returnDate) params.set('return', returnDate);
  const query = params.toString();
  return query ? `/?${query}` : '/';
}

/**
 * สิ่งที่เลือกจาก query ของ URL ตอนเปิดหน้า (002 US2 ข้อ 2)
 * ประเภทต้องมีอยู่ และวันต้องผ่าน validateAvailabilityQuery ส่วนค่าที่ไม่ผ่านถูกละทิ้งโดยไม่แสดงข้อผิดพลาด
 */
function selectionFromQuery(query, types, calendar) {
  if (!query) return NO_SELECTION;
  const rawType = query.get('type');
  const pickup = query.get('pickup');
  const ret = query.get('return');
  const type = types.find((item) => String(item.id) === rawType);
  const { fields } = validateAvailabilityQuery(
    { typeId: rawType, pickupDate: pickup, returnDate: ret },
    { today: calendar.today, closedDates: calendar.closedDates },
  );
  const pickupDate = fields.pickupDate ? null : pickup;
  const returnDate = pickupDate && !fields.returnDate ? ret : null;
  return { typeId: type?.id ?? null, pickupDate, returnDate };
}

/** เขียนสิ่งที่เลือกลง URL โดยไม่เพิ่มประวัติของเบราว์เซอร์และไม่ทำให้หน้าเริ่มใหม่ (ไม่เกิด hashchange) */
function replaceBookingUrl(selection) {
  const current = currentHashPath();
  // เขียนเฉพาะเมื่อยังอยู่หน้าจอง ไม่ทับ URL ของหน้าที่กำลังจะไป
  if (current !== '/' && !current.startsWith('/?')) return;
  const path = bookingPath(selection);
  if (current !== path) window.history.replaceState(window.history.state, '', `#${path}`);
}

function SuccessView({ loan, onBookAnother }) {
  const codeRef = useRef(null);
  const [copyStatus, setCopyStatus] = useState('');

  async function copyCode() {
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(loan.loanCode);
      setCopyStatus('คัดลอกรหัสแล้ว');
    } catch {
      // หน้าที่เปิดผ่าน http://<IP เครื่อง> ใช้ clipboard ไม่ได้ จึงเลือกข้อความให้แทน
      const range = document.createRange();
      range.selectNodeContents(codeRef.current);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      let copied;
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      setCopyStatus(copied ? 'คัดลอกรหัสแล้ว' : 'เลือกรหัสไว้แล้ว กดค้างที่รหัสเพื่อคัดลอก');
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center gap-2 text-success">
        <Icon name="check" className="size-6" />
        <h1 className="text-xl font-bold">จองสำเร็จ</h1>
      </div>
      <div className="flex flex-col items-center gap-2 rounded-xl bg-primary/10 p-4 text-center">
        <p className="text-sm text-primary">รหัสการยืม</p>
        <p ref={codeRef} className="font-mono text-3xl font-bold tracking-widest break-all text-primary select-all sm:text-4xl">
          {loan.loanCode}
        </p>
        <Button variant="secondary" onClick={copyCode}>
          <Icon name="copy" />
          คัดลอกรหัส
        </Button>
        <p aria-live="polite" className="min-h-6 text-sm text-primary">
          {copyStatus}
        </p>
      </div>
      {/* 002 FR-018: การยืมของบัญชีดูและยกเลิกได้ที่หน้า "การยืมของฉัน" จึงไม่ต้องจดรหัสไว้เอง */}
      <div className="flex flex-col items-start gap-1">
        <p className="font-semibold">
          ดูการยืมนี้และยกเลิกได้ที่หน้า "การยืมของฉัน" และแจ้งรหัสนี้กับเจ้าหน้าที่ตอนรับอุปกรณ์
        </p>
        <a href="#/my-loans" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          ไปที่การยืมของฉัน
        </a>
      </div>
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
      <div className="flex flex-col gap-2">
        <Button onClick={onBookAnother}>จองประเภทอื่นช่วงเดียวกัน</Button>
        <a
          href={`#/check/${loan.loanCode}`}
          className="inline-flex min-h-11 items-center justify-center rounded-xl px-4 font-semibold text-primary underline underline-offset-4"
        >
          ตรวจสอบการยืม
        </a>
      </div>
    </Card>
  );
}

function SubmitErrorAlert({ error }) {
  return (
    <Alert>
      <p className="font-semibold">{error.message}</p>
      {error.detail ? <p>{error.detail}</p> : null}
      {error.list?.map((message) => (
        <p key={message}>{message}</p>
      ))}
    </Alert>
  );
}

/**
 * ขั้นยืนยันตามสถานะ session (002 contracts/ui-routes.md `#/` "ขั้นยืนยัน")
 * authenticated: ผู้ยืมจากบัญชีเป็นข้อความ และปุ่มยืนยันการจอง, anonymous: ลิงก์เข้าสู่ระบบและสมัครสมาชิกที่กลับมาที่การจองนี้,
 * error: แจ้งว่าตรวจสอบไม่สำเร็จพร้อมปุ่มลองใหม่ และ loading: สถานะกำลังตรวจสอบ
 */
function ConfirmStep({ session, next, submitError, submitting, onConfirm }) {
  const { status, account, refresh } = session;

  if (status === 'authenticated') {
    return (
      <Card className="flex flex-col gap-4">
        <h2 className="text-lg font-bold">3. ยืนยันการจอง</h2>
        <div className="flex flex-col gap-2">
          <Summary
            items={[
              ['ผู้ยืม', account.fullName],
              ['รหัสนักศึกษา', account.studentId],
              ['อีเมล', account.email],
            ]}
          />
          <p className="text-sm text-muted">ข้อมูลผู้ยืมมาจากบัญชีที่เข้าสู่ระบบอยู่</p>
        </div>
        {submitError ? <SubmitErrorAlert error={submitError} /> : null}
        <Button onClick={onConfirm} busy={submitting}>
          ยืนยันการจอง
        </Button>
      </Card>
    );
  }

  if (status === 'anonymous') {
    return (
      <Card className="flex flex-col gap-4">
        <h2 className="text-lg font-bold">3. เข้าสู่ระบบเพื่อจอง</h2>
        <p className="text-muted">ต้องเข้าสู่ระบบก่อนยืนยันการจอง ประเภทและวันที่เลือกไว้จะยังอยู่เมื่อกลับมา</p>
        <div className="flex flex-col gap-2">
          <a href={authHref('/login', next)} className={LINK_BUTTON.primary}>
            เข้าสู่ระบบ
          </a>
          <a href={authHref('/register', next)} className={LINK_BUTTON.secondary}>
            สมัครสมาชิก
          </a>
        </div>
      </Card>
    );
  }

  if (status === 'error') {
    return (
      <Card className="flex flex-col gap-3">
        <Alert>ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ</Alert>
        <Button variant="secondary" onClick={refresh}>
          ลองใหม่
        </Button>
      </Card>
    );
  }

  return (
    <Card>
      <p role="status" className="text-muted">
        กำลังตรวจสอบการเข้าสู่ระบบ…
      </p>
    </Card>
  );
}

export default function BookingPage({ query }) {
  const session = useStudentSession();
  // query ของ URL ตอนเปิดหน้าใช้ครั้งเดียว หลังจากนั้นหน้าเขียน URL เองด้วย history.replaceState
  const [initialQuery] = useState(query);

  // ข้อมูลตั้งต้น: ประเภทอุปกรณ์และปฏิทิน (วันนี้ วันรับช้าสุด วันปิด)
  const [setupNonce, setSetupNonce] = useState(0);
  const [setup, setSetup] = useState({ nonce: -1 });

  const [typeId, setTypeId] = useState(null);
  const [pickupDate, setPickupDate] = useState(null);
  const [returnDate, setReturnDate] = useState(null);

  const [availabilityNonce, setAvailabilityNonce] = useState(0);
  const [availabilityResult, setAvailabilityResult] = useState({ key: null });

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);
  const [prefilled, setPrefilled] = useState(false);
  const requestRef = useRef({ key: null, id: null });

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiFetch('/api/equipment-types'), apiFetch('/api/calendar')]).then(
      ([types, calendar]) => {
        if (cancelled) return;
        setSetup({ nonce: setupNonce, types, calendar });
        const restored = selectionFromQuery(initialQuery, types, calendar);
        setTypeId(restored.typeId);
        setPickupDate(restored.pickupDate);
        setReturnDate(restored.returnDate);
      },
      (error) => {
        if (!cancelled) setSetup({ nonce: setupNonce, error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [setupNonce, initialQuery]);

  // เขียนสิ่งที่เลือกลง URL ทุกครั้งที่เปลี่ยน (หลังอ่านค่าตั้งต้นจาก URL แล้ว)
  const ready = Boolean(setup.types);
  useEffect(() => {
    if (ready) replaceBookingUrl({ typeId, pickupDate, returnDate });
  }, [ready, typeId, pickupDate, returnDate]);

  const availabilityKey =
    typeId && pickupDate && returnDate ? `${typeId}|${pickupDate}|${returnDate}|${availabilityNonce}` : null;

  useEffect(() => {
    if (!availabilityKey) return undefined;
    let cancelled = false;
    const [id, pickup, ret] = availabilityKey.split('|');
    const params = new URLSearchParams({ typeId: id, pickupDate: pickup, returnDate: ret });
    apiFetch(`/api/availability?${params}`).then(
      (data) => {
        if (!cancelled) setAvailabilityResult({ key: availabilityKey, data });
      },
      (error) => {
        if (!cancelled) setAvailabilityResult({ key: availabilityKey, error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [availabilityKey]);

  const calendar = setup.calendar;
  const closedDates = useMemo(() => calendar?.closedDates ?? [], [calendar]);
  const today = calendar?.today;
  const selectedType = setup.types?.find((type) => type.id === typeId) ?? null;
  const latestReturn = pickupDate ? (nthBusinessDay(pickupDate, MAX_BUSINESS_DAYS, closedDates) ?? pickupDate) : null;

  const availability = availabilityKey && availabilityResult.key === availabilityKey ? availabilityResult : null;
  const availabilityLoading = Boolean(availabilityKey) && !availability;

  // การจองไม่มีข้อมูลส่วนตัวแล้ว validateBooking จึงตรวจเฉพาะประเภทและวัน (002 FR-015)
  const clientFields = useMemo(() => {
    if (!today) return {};
    return validateBooking(
      { requestId: CHECK_ONLY_REQUEST_ID, typeId, pickupDate, returnDate },
      { today, closedDates },
    ).fields;
  }, [today, closedDates, typeId, pickupDate, returnDate]);

  function chooseType(id) {
    setTypeId(id);
    setSubmitError(null);
  }

  function choosePickup(date) {
    setPickupDate(date);
    const last = nthBusinessDay(date, MAX_BUSINESS_DAYS, closedDates) ?? date;
    if (returnDate && (returnDate < date || returnDate > last)) setReturnDate(null);
    setSubmitError(null);
  }

  function chooseReturn(date) {
    setReturnDate(date);
    setSubmitError(null);
  }

  function openConfirm() {
    if (Object.keys(clientFields).length > 0) {
      setSubmitError({ message: 'กรุณาเลือกประเภท วันรับ และวันคืนให้ถูกต้องก่อน' });
      return;
    }
    setSubmitError(null);
    setConfirmOpen(true);
  }

  async function confirmBooking() {
    // ส่งเฉพาะประเภทและวัน ส่วนชื่อ รหัสนักศึกษา และอีเมลมาจากบัญชีที่ server (002 FR-015)
    const details = { typeId, pickupDate, returnDate };
    // รายละเอียดเดิมที่ส่งซ้ำใช้ requestId เดิม (FR-015) ส่วนการจองใหม่ใช้ requestId ใหม่
    const key = JSON.stringify(details);
    if (requestRef.current.key !== key) requestRef.current = { key, id: newRequestId() };

    setSubmitting(true);
    setSubmitError(null);
    try {
      const loan = await apiFetch('/api/loans', { method: 'POST', body: { requestId: requestRef.current.id, ...details } });
      requestRef.current = { key: null, id: null };
      setConfirmOpen(false);
      setResult(loan);
      window.scrollTo(0, 0);
    } catch (err) {
      setConfirmOpen(false);
      if (err instanceof ApiError && err.code === 'LOGIN_REQUIRED') {
        // session หมดระหว่างยืนยัน: provider พาไปหน้าเข้าสู่ระบบแล้ว โดย next คือ URL การจองนี้ (002 US2 ข้อ 8)
        return;
      }
      if (err instanceof ApiError && err.code === 'NO_AVAILABILITY') {
        const { available, total } = err.details;
        setAvailabilityResult({ key: availabilityKey, data: { ...availability?.data, available, total } });
        setSubmitError({ message: err.message, detail: `ว่างล่าสุด ${available} จาก ${total} ชิ้น กรุณาเลือกวันใหม่` });
      } else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
        setSubmitError({ message: err.message, list: Object.values(err.fields) });
      } else {
        setSubmitError({ message: errorMessage(err) });
      }
    } finally {
      setSubmitting(false);
    }
  }

  function bookAnother() {
    // เก็บวันไว้ให้เลือกประเภทใหม่ (FR-038, 002 US2 ข้อ 9) การจองครั้งถัดไปจะได้ requestId ใหม่
    setResult(null);
    setTypeId(null);
    setPrefilled(true);
    setSubmitError(null);
    setAvailabilityNonce((n) => n + 1);
    window.scrollTo(0, 0);
  }

  if (result) return <SuccessView loan={result} onBookAnother={bookAnother} />;

  if (setup.nonce !== setupNonce) {
    return (
      <Card>
        <p role="status" className="text-muted">
          กำลังโหลดข้อมูลอุปกรณ์…
        </p>
      </Card>
    );
  }

  if (setup.error) {
    return (
      <Card className="flex flex-col gap-3">
        <Alert>{errorMessage(setup.error)}</Alert>
        <Button variant="secondary" onClick={() => setSetupNonce((n) => n + 1)}>
          ลองใหม่
        </Button>
      </Card>
    );
  }

  const canBook = Boolean(availability?.data && availability.data.available > 0);
  const account = session.account;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold">จองอุปกรณ์</h1>
        <p className="text-muted">เลือกประเภท วันรับ และวันคืน แล้วยืนยันการจองด้วยบัญชีนักศึกษา</p>
      </div>

      <Card>
        <h2 className="mb-3 text-lg font-bold">1. เลือกประเภทอุปกรณ์</h2>
        {/* อยู่ใน card เพราะ text-primary บน bg-primary/10 ผ่าน 4.5:1 เฉพาะบนพื้น surface (client/tests/contrast.test.js) */}
        {prefilled ? (
          <p className="mb-3 rounded-xl bg-primary/10 p-3 text-primary">
            วันรับและวันคืนถูกเลือกไว้จากการจองก่อนหน้า เลือกประเภทอุปกรณ์ที่ต้องการเพิ่มได้เลย
          </p>
        ) : null}
        {setup.types.length === 0 ? (
          <p className="text-muted">ยังไม่มีอุปกรณ์ให้จอง</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {setup.types.map((type) => {
              const selected = type.id === typeId;
              return (
                <button
                  key={type.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => chooseType(type.id)}
                  className={`flex min-h-11 flex-col items-start gap-1 rounded-xl border p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${selected ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-surface text-foreground hover:bg-primary/10'}`}
                >
                  <span className="font-semibold">{type.name}</span>
                  <span className={`text-sm ${selected ? 'text-primary' : 'text-muted'}`}>ทั้งหมด {type.total} ชิ้น</span>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {selectedType ? (
        <Card className="flex flex-col gap-5">
          <h2 className="text-lg font-bold">2. เลือกวันรับและวันคืน</h2>
          <DayPicker
            label="วันรับ"
            from={today}
            to={calendar.maxPickupDate}
            closedDates={closedDates}
            value={pickupDate}
            onChange={choosePickup}
            today={today}
          />
          {pickupDate ? (
            <DayPicker
              label={`วันคืน (ยืมได้ไม่เกิน ${MAX_BUSINESS_DAYS} วันทำการ)`}
              from={pickupDate}
              to={latestReturn}
              closedDates={closedDates}
              value={returnDate}
              onChange={chooseReturn}
              today={today}
            />
          ) : null}

          {availabilityLoading ? (
            <p role="status" className="text-muted">
              กำลังตรวจจำนวนอุปกรณ์ว่าง…
            </p>
          ) : null}
          {availability?.error ? (
            <Alert>
              <p className="font-semibold">{errorMessage(availability.error)}</p>
              {Object.values(availability.error.fields ?? {}).map((message) => (
                <p key={message}>{message}</p>
              ))}
            </Alert>
          ) : null}
          {availability?.data ? (
            availability.data.available > 0 ? (
              <p role="status" className="rounded-xl bg-primary/10 p-3 font-semibold text-primary">
                ว่าง {availability.data.available} จาก {availability.data.total} ชิ้น · {availability.data.businessDays} วันทำการ
              </p>
            ) : (
              <p role="status" className="rounded-xl bg-danger/10 p-3 font-semibold text-danger">
                เต็มในช่วงนี้ กรุณาเลือกวันอื่น
              </p>
            )
          ) : null}
        </Card>
      ) : null}

      {submitError && !canBook ? <SubmitErrorAlert error={submitError} /> : null}

      {selectedType && canBook ? (
        <ConfirmStep
          session={session}
          next={bookingPath({ typeId, pickupDate, returnDate })}
          submitError={submitError}
          submitting={submitting}
          onConfirm={openConfirm}
        />
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="ยืนยันการจอง"
        confirmLabel="ยืนยันการจอง"
        cancelLabel="กลับไปแก้ไข"
        busy={submitting}
        onConfirm={confirmBooking}
        onCancel={() => setConfirmOpen(false)}
      >
        <Summary
          items={[
            ['ประเภท', selectedType?.name ?? ''],
            ['วันรับ', formatThaiDate(pickupDate)],
            ['วันคืน', formatThaiDate(returnDate)],
            ['จำนวน', availability?.data ? `${availability.data.businessDays} วันทำการ` : ''],
            ['ผู้ยืม', account?.fullName ?? ''],
            ['รหัสนักศึกษา', account?.studentId ?? ''],
            ['อีเมล', account?.email ?? ''],
          ]}
        />
        <p className="text-sm text-muted">ระบบจะเลือกอุปกรณ์ชิ้นที่ว่างครบทุกวันให้</p>
      </ConfirmDialog>
    </div>
  );
}
