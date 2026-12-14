// รายการหัวข้อ–ข้อมูลแบบสองคอลัมน์ ข้อความยาว (เช่นอีเมล) ตัดบรรทัดได้ จึงไม่ล้นจอ 360px

export default function Summary({ items, className = '' }) {
  return (
    <dl className={`grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 ${className}`}>
      {items.map(([term, detail]) => (
        <div key={term} className="contents">
          <dt className="text-muted">{term}</dt>
          <dd className="min-w-0 font-medium wrap-break-word">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}
