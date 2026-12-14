// หน้า 404 ของ path นอก /api ที่ไม่ใช่ไฟล์ใน client/dist เช่น /admin ที่ลืม # (หลักการ V, contracts/ui-routes.md)
// - ข้อความตรงกับหน้า "ไม่พบหน้านี้" และเมนูใน client/src/App.jsx
// - ไม่ประกาศสีเอง meta color-scheme ทำให้เบราว์เซอร์ใช้สีมาตรฐานตามโหมด light/dark ของเครื่อง (หลักการ VI)
//   ส่วน <style> มีแค่ layout: ความกว้าง ระยะห่าง ฟอนต์ชุดเดียวกับ globals.css และลิงก์สูงอย่างน้อย 44px
// - เป็นข้อความคงที่ ไม่ใส่ path ที่ขอมาในหน้า

const NOT_FOUND_PAGE = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>ไม่พบหน้านี้ · ยืมอุปกรณ์ห้องปฏิบัติการ</title>
<style>
body { max-width: 28rem; margin: 0 auto; padding: 1.5rem 1rem; font-family: system-ui, -apple-system, "Segoe UI", "Leelawadee UI", "Noto Sans Thai", Thonburi, Tahoma, sans-serif; line-height: 1.6; }
h1 { font-size: 1.25rem; }
ul { margin: 0; padding-left: 1.25rem; }
a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 600; }
</style>
</head>
<body>
<main>
<h1>ไม่พบหน้านี้</h1>
<p>ที่อยู่ที่เปิดไม่มีในระบบ กรุณาเลือกหน้าที่ต้องการ</p>
<ul>
<li><a href="/#/">จองอุปกรณ์</a></li>
<li><a href="/#/check">ตรวจสอบการยืม</a></li>
<li><a href="/#/admin">เจ้าหน้าที่</a></li>
</ul>
</main>
</body>
</html>
`;

/** ตัวจัดการสุดท้ายก่อน errorHandler: ตอบ 404 เป็นหน้า HTML ภาษาไทย */
export function sendNotFoundPage(req, res) {
  res.status(404).type('html').send(NOT_FOUND_PAGE);
}
