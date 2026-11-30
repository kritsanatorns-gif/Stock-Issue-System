export function getStockReceiveError(error) {
  const status = error?.response?.status
  if (status === 401) return 'ข้อมูลเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่'
  if (status === 403) return 'บัญชีนี้ไม่มีสิทธิ์บันทึกรับเข้า กรุณาติดต่อผู้ดูแลระบบ'
  if (status === 413) return 'ไฟล์แนบมีขนาดเกินที่เซิร์ฟเวอร์รองรับ กรุณาลดขนาดรูป'
  if (!error?.response) return 'ไม่ได้รับคำตอบจากเซิร์ฟเวอร์ กรุณาตรวจการเชื่อมต่อและประวัติรับเข้าก่อนบันทึกซ้ำ'

  const data = error.response.data
  const validation = data && typeof data === 'object' && data.errors
    ? Object.values(data.errors).flat().filter((value) => typeof value === 'string').join('\n') : ''
  const detail = typeof data === 'string' ? data : validation || data?.detail || data?.message || data?.title
  // แสดงข้อผิดพลาดตรวจข้อมูลจาก API; ไม่แสดง HTML ของ IIS หรือ stack trace ของเซิร์ฟเวอร์
  if (status < 500 && typeof detail === 'string' && detail.trim() && !/<[^>]+>/.test(detail)) {
    return `${detail.trim()} (HTTP ${status})`
  }
  return `เซิร์ฟเวอร์บันทึกรับเข้าไม่สำเร็จ (HTTP ${status}) กรุณาแจ้ง IT พร้อมเวลาเกิดเหตุ และตรวจประวัติรับเข้าก่อนบันทึกซ้ำ`
}
