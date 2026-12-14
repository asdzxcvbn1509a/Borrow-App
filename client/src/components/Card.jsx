// card มุมโค้งและเงาเบา (contracts/ui-routes.md "หลักที่ใช้ทุกหน้า")
export default function Card({ as: Tag = 'section', className = '', children, ...props }) {
  return (
    <Tag className={`rounded-2xl bg-surface p-4 shadow-card sm:p-6 ${className}`} {...props}>
      {children}
    </Tag>
  );
}
