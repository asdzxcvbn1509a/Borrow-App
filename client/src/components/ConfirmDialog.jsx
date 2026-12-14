// กล่องยืนยันก่อนทุกการกระทำที่เปลี่ยนข้อมูล (contracts/ui-routes.md "หลักที่ใช้ทุกหน้า")
// ใช้ <dialog> แบบ modal ปิดด้วย Esc ได้ และปิดปุ่มทั้งหมดระหว่างรอผล

import { useEffect, useId, useRef } from 'react';
import Button from './Button.jsx';

export default function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'ยืนยัน',
  cancelLabel = 'ยกเลิก',
  confirmVariant = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const ref = useRef(null);
  const titleRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // showModal โฟกัสปุ่มแรกซึ่งอยู่ท้ายกล่อง ถ้าเนื้อหายาว (เช่นรายการที่กระทบ) กล่องจะเลื่อนลงจนไม่เห็นหัวข้อ
      // จึงโฟกัสหัวข้อแทนและเริ่มที่บนสุด ตามแนวทาง dialog ของ WAI-ARIA APG
      titleRef.current?.focus({ preventScroll: true });
      dialog.scrollTop = 0;
    } else if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleCancel(event) {
    // Esc: ปิดผ่าน onCancel เพื่อให้สถานะของหน้าตรงกัน และไม่ปิดระหว่างรอผล
    event.preventDefault();
    if (!busy) onCancel?.();
  }

  function handleClose() {
    // บางเบราว์เซอร์ปิดเองเมื่อกด Esc ซ้ำ ให้หน้ารับรู้ว่าปิดแล้ว
    if (open && !busy) onCancel?.();
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!busy) onConfirm?.();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onClose={handleClose}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-surface p-0 text-foreground shadow-card"
    >
      {open ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-5">
          <h2 id={titleId} ref={titleRef} tabIndex={-1} className="text-lg font-bold outline-none">
            {title}
          </h2>
          <div className="flex flex-col gap-2 text-base">{children}</div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              {cancelLabel}
            </Button>
            <Button type="submit" variant={confirmVariant} busy={busy}>
              {busy ? 'กำลังดำเนินการ…' : confirmLabel}
            </Button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
