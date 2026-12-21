import { installReportPrinting } from '../../utils/reportPagination'
﻿import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Divider,
  FormControlLabel,
  Grid,
  InputAdornment,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { Camera, CheckCircle2, PackageCheck, Search, Send, Trash2 } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import Swal from 'sweetalert2'
import { createRequisition, getProducts, getRequisitions } from '../../api/api'
import { getProductImageUrl as getImageUrl } from '../../api/productImageUrl'
import { useRequestAuthStore } from '../../store/requestAuthStore'
import { formatDisplayDateTime } from '../../utils/dateUtils'
import { normalizeWholeNumberInput } from '../../utils/inputGuards'
import { isHousekeepingEligible } from '../../utils/housekeeping'
import { printHistorySlip } from './RequestHistoryPage'

function normalizeProduct(row) {
  const productId = row.productId ?? row.ProductId ?? row.code ?? row.Code ?? ''
  const issueUnit = row.issueUnit ?? row.IssueUnit ?? row.unit ?? row.Unit ?? 'ชิ้น'

  return {
    barcode: row.barcode ?? row.Barcode ?? '',
    category: row.categoryName ?? row.CategoryName ?? row.category ?? row.Category ?? 'General',
    id: productId,
    imageName: row.imageName ?? row.ImageName ?? '',
    issueUnit,
    productId,
    productName: row.productName ?? row.ProductName ?? row.name ?? row.Name ?? productId,
    status: String(row.status ?? row.Status ?? 'Active').trim(),
    stockQty: Number(row.stockQty ?? row.StockQty ?? 0),
    pendingOpeningQty: Number(row.pendingOpeningQty ?? row.PendingOpeningQty ?? 0),
  }
}



function getStockStatus(product) {
  if (product.pendingOpeningQty > 0) return { color: 'warning', label: 'ไม่พร้อมเบิก' }
  if (product.stockQty <= 0) {
    return { color: 'error', label: 'ของหมด' }
  }

  if (product.stockQty <= 10) {
    return { color: 'warning', label: 'ใกล้หมด' }
  }

  return { color: 'success', label: 'พร้อมเบิก' }
}

function getStockStatusValue(product) {
  if (product.pendingOpeningQty > 0) return 'pending-cost'
  if (product.stockQty <= 0) {
    return 'out'
  }

  if (product.stockQty <= 10) {
    return 'low'
  }

  return 'ready'
}

const stockStatusOptions = [
  { label: 'ไม่พร้อมเบิก', value: 'pending-cost' },
  { label: 'พร้อมเบิก', value: 'ready' },
  { label: 'ใกล้หมด', value: 'low' },
  { label: 'ของหมด', value: 'out' },
]

const MAX_ITEMS_PER_REQUEST = 15

function printRequestSlipOld({ department, items, remark, requesterName, requestNo = 'รอเลขคำขอ' }) {
  const printedAt = formatDisplayDateTime(new Date())
  const rows = items.map((item, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${item.productId}</td>
      <td>${item.barcode || '-'}</td>
      <td>${item.productName}</td>
      <td>${item.category}</td>
      <td>${Number(item.quantity).toLocaleString('th-TH')}</td>
      <td>-</td>
      <td>${item.issueUnit}</td>
    </tr>
  `).join('')
  const totalQty = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
  const printWindow = window.open('', '_blank', 'width=1000,height=800')

  if (!printWindow) {
    return
  }

  printWindow.document.write(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>ใบคำขอเบิกสินค้า</title>
        <style>
          body { color: #0f172a; font-family: Tahoma, Arial, sans-serif; margin: 32px; }
          h1 { font-size: 24px; margin: 0 0 4px; }
          .muted { color: #64748b; font-size: 12px; }
          .status { border: 1px solid #94a3b8; border-radius: 999px; display: inline-block; font-size: 12px; padding: 4px 14px; }
          .head { align-items: flex-start; display: flex; justify-content: space-between; margin-bottom: 24px; }
          .grid { display: grid; gap: 16px; grid-template-columns: repeat(4, 1fr); margin: 18px 0; }
          .label { color: #64748b; font-size: 11px; font-weight: 700; }
          .value { font-size: 14px; font-weight: 700; margin-top: 3px; }
          table { border-collapse: collapse; font-size: 12px; width: 100%; }
          th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: center; }
          th { background: #f8fafc; }
          td:nth-child(4) { text-align: left; }
          .remark { border: 1px solid #cbd5e1; border-radius: 8px; margin-top: 18px; min-height: 56px; padding: 10px; }
          .signatures { display: grid; gap: 36px; grid-template-columns: repeat(2, 1fr); margin-top: 56px; }
          .line { border-top: 1px solid #334155; padding-top: 8px; text-align: center; }
          @media print { button { display: none; } body { margin: 18mm; } }
        </style>
      </head>
      <body>
        <div class="head">
          <div>
            <h1>ใบคำขอเบิกสินค้า</h1>
            <div class="muted">ระบบการเบิกสินค้าสำนักงาน</div>
          </div>
          <div class="status">รอ HR จัดของ</div>
        </div>
        <div class="grid">
          <div><div class="label">เลขที่คำขอ</div><div class="value">${requestNo}</div></div>
          <div><div class="label">วันที่พิมพ์</div><div class="value">${printedAt}</div></div>
          <div><div class="label">ผู้ขอเบิก</div><div class="value">${requesterName}</div></div>
          <div><div class="label">แผนก</div><div class="value">${department}</div></div>
          <div><div class="label">จำนวนรายการ</div><div class="value">${items.length} รายการ</div></div>
          <div><div class="label">จำนวนรวม</div><div class="value">${totalQty.toLocaleString('th-TH')} ชิ้น/หน่วย</div></div>
        </div>
        <table>
          <thead>
            <tr>
              <th>ลำดับ</th>
              <th>รหัสสินค้า</th>
              <th>Barcode</th>
              <th>ชื่อสินค้า</th>
              <th>หมวดหมู่</th>
              <th>จำนวน</th>
              <th>ค้าง</th>
              <th>หน่วย</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="remark">
          <div class="label">หมายเหตุ</div>
          <div>${remark || '-'}</div>
        </div>
        <div class="signatures">
          <div class="line">ผู้ขอเบิก / แผนก</div>
          <div class="line">ผู้จ่ายสินค้า / HR</div>
        </div>
        <script>window.onload = () => { window.print() }</script>
      </body>
    </html>
  `)
  installReportPrinting(printWindow)
  printWindow.document.close()
}

function normalizeBacklogRequest(row) {
  const items = (row.items ?? row.Items ?? []).map((item, index) => {
    const quantity = Number(item.quantity ?? item.Quantity ?? 0)
    const fulfilledQty = Number(item.fulfilledQty ?? item.FulfilledQty ?? 0)
    const backlogQty = Number(item.backlogQty ?? item.BacklogQty ?? Math.max(0, quantity - fulfilledQty))

    return {
      backlogQty,
      category: item.category ?? item.Category ?? '',
      code: item.code ?? item.Code ?? '',
      detailId: item.detailId ?? item.DetailId ?? index + 1,
      fulfilledQty,
      productName: item.productName ?? item.ProductName ?? '',
      quantity,
      unit: item.unit ?? item.Unit ?? '',
    }
  })

  return {
    // StockHeader.Division เก็บแผนก
    department: row.division ?? row.Division ?? '',
    employeeId: Number(row.employeeId ?? row.EmployeeId ?? 0),
    headerId: Number(row.headerId ?? row.HeaderId ?? 0),
    items,
    requestNo: row.requestNo ?? row.RequestNo ?? '',
    statusId: Number(row.statusId ?? row.StatusId ?? 0),
  }
}

function buildCarryOverBacklogItems(rows, { currentHeaderId = 0, department = '', employeeId = 0 } = {}) {
  const normalizedDepartment = String(department ?? '').trim().toLowerCase()
  const normalizedEmployeeId = Number(employeeId || 0)

  return (rows ?? [])
    .map(normalizeBacklogRequest)
    .filter((row) => row.headerId !== Number(currentHeaderId || 0))
    .filter((row) => row.statusId === 8)
    .filter((row) => {
      if (normalizedEmployeeId && row.employeeId) {
        return row.employeeId === normalizedEmployeeId
      }

      return normalizedDepartment && String(row.department ?? '').trim().toLowerCase() === normalizedDepartment
    })
    .flatMap((row) =>
      row.items
        .filter((item) => Number(item.backlogQty) > 0)
        .map((item) => ({
          category: item.category,
          isCarryOverBacklog: true,
          issueUnit: item.unit,
          productName: item.productName,
          quantity: Number(item.backlogQty),
          remark: `ค้างจาก ${row.requestNo || 'ใบเดิม'}`,
          sourceRequestNo: row.requestNo,
        })),
    )
}

async function getCarryOverBacklogItems({ currentHeaderId, department, employeeId }) {
  try {
    const rows = await getRequisitions({ status: 'pending' })

    return buildCarryOverBacklogItems(rows, { currentHeaderId, department, employeeId })
  } catch {
    return []
  }
}

function printRequestSlip({ employeeId, department, division = '', isUrgent = false, isHousekeeping = false, items, remark, requesterName, requestNo = '', unitRef = '', unitName = '' }) {
  printHistorySlip({
    department, division, isUrgent, isHousekeeping, requestNo,
    createdAt: new Date(),
    employeeId,
    employeeName: requesterName,
    userRemark: remark,
    statusId: 10,
    unitRef,
    unitName,
    items: items.map((item) => ({ ...item, unit: item.issueUnit ?? item.unit ?? '' })),
  })
}

function getEmployeeValue(employee, keys, fallback = '') {
  for (const key of keys) {
    if (employee?.[key] !== undefined && employee?.[key] !== null && employee?.[key] !== '') {
      return employee[key]
    }
  }

  return fallback
}

function RequestPage() {
  const employee = useRequestAuthStore((state) => state.employee)
  const isAuthenticated = useRequestAuthStore((state) => state.isAuthenticated)
  const expiresAt = useRequestAuthStore((state) => state.expiresAt)
  const [products, setProducts] = useState([])
  const [selectedItems, setSelectedItems] = useState([])
  const submittingRef = useRef(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [requestType, setRequestType] = useState('')
  const [isHousekeeping, setIsHousekeeping] = useState(null)
  const isUrgent = requestType === 'urgent'
  const [urgentRemark, setUrgentRemark] = useState('')
  const [urgentTouched, setUrgentTouched] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [loadError, setLoadError] = useState('')
  const employeeId = Number(getEmployeeValue(employee, ['id', 'employeeId', 'EmployeeId'], 0))
  const requesterName = getEmployeeValue(employee, ['employeeName', 'EmployeeName', 'name', 'username', 'Username'], 'ผู้ใช้งาน')
  const department = getEmployeeValue(employee, ['department', 'Department', 'employeeDepartment', 'EmployeeDepartment'], 'HR')
  const division = getEmployeeValue(employee, ['division', 'Division'], '')
  const unitRef = getEmployeeValue(employee, ['unitRef', 'UnitRef'], '')
  const unitName = getEmployeeValue(employee, ['unitName', 'UnitName'], '')
  const canChooseHousekeeping = isHousekeepingEligible(division, department, unitRef)
  const isSessionActive = isAuthenticated && expiresAt && expiresAt > Date.now()
  
  useEffect(() => {
    async function loadProducts() {
      try {
        const rows = await getProducts()

        setProducts(
          (rows ?? [])
            .filter((row) => String(row.status ?? row.Status ?? 'Active').trim().toLowerCase() === 'active')
            .map(normalizeProduct),
        )
      } catch {
        setLoadError('โหลดข้อมูลสินค้าไม่สำเร็จ กรุณาตรวจสอบว่า Backend API เปิดอยู่')
      }
    }

    loadProducts()
  }, [])

  const filteredProducts = useMemo(() => {
    const keyword = searchText.trim().toLowerCase()

    return products.filter((item) =>
      (!keyword || `${item.productId} ${item.barcode} ${item.productName}`.toLowerCase().includes(keyword))
      && (!categoryFilter || item.category === categoryFilter)
      && (!statusFilter || getStockStatusValue(item) === statusFilter),
    )
  }, [categoryFilter, products, searchText, statusFilter])

  const categories = useMemo(
    () => Array.from(new Set(products.map((item) => item.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'th')),
    [products],
  )

  // จำนวนที่พิมพ์เปลี่ยนบ่อย แต่รายชื่อสินค้าที่เลือกยังเหมือนเดิม
  const selectedProductIdsKey = JSON.stringify(selectedItems.map((item) => item.productId))
  const selectedProductIds = useMemo(() => new Set(JSON.parse(selectedProductIdsKey)), [selectedProductIdsKey])

  const handleToggleItem = useCallback((product) => {
    if (product.pendingOpeningQty > 0) {
      Swal.fire('ยังเบิกไม่ได้', `สินค้านี้มียอดรอต้นทุน ${product.pendingOpeningQty} ${product.issueUnit} กรุณาให้เจ้าหน้าที่คลังยืนยันต้นทุนก่อน`, 'warning')
      return
    }
    if (!selectedProductIds.has(product.productId) && selectedProductIds.size >= MAX_ITEMS_PER_REQUEST) {
      Swal.fire('ครบจำนวนรายการแล้ว', `ใบเบิกหนึ่งใบเลือกได้ไม่เกิน ${MAX_ITEMS_PER_REQUEST} รายการสินค้า`, 'warning')
      return
    }
    setSelectedItems((current) => {
      if (current.some((item) => item.productId === product.productId)) {
        return current.filter((item) => item.productId !== product.productId)
      }

      return [
        ...current,
        {
          ...product,
          quantity: 1,
        },
      ]
    })
  }, [selectedProductIds])

  if (!isSessionActive) {
    return <Navigate to="/request-login" replace />
  }

  const handleAddItem = (product) => {
    if (product.pendingOpeningQty > 0) {
      Swal.fire('ยังเบิกไม่ได้', `สินค้านี้มียอดรอต้นทุน ${product.pendingOpeningQty} ${product.issueUnit} กรุณาให้เจ้าหน้าที่คลังยืนยันต้นทุนก่อน`, 'warning')
      return
    }
    if (!selectedItems.some((item) => item.productId === product.productId) && selectedItems.length >= MAX_ITEMS_PER_REQUEST) {
      Swal.fire('ครบจำนวนรายการแล้ว', `ใบเบิกหนึ่งใบเลือกได้ไม่เกิน ${MAX_ITEMS_PER_REQUEST} รายการสินค้า`, 'warning')
      return
    }
    setSelectedItems((current) => {
      if (current.some((item) => item.productId === product.productId)) {
        return current
      }

      return [
        ...current,
        {
          ...product,
          quantity: 1,
        },
      ]
    })
  }



  const handleQtyChange = (productId, value) => {
    const quantity = normalizeWholeNumberInput(value)

    setSelectedItems((current) =>
      current.map((item) =>
        item.productId === productId
          ? {
              ...item,
              quantity,
            }
          : item,
      ),
    )
  }

  const handleRemoveItem = (productId) => {
    setSelectedItems((current) => current.filter((item) => item.productId !== productId))
  }

  const hasInvalidRequestQuantity = selectedItems.some(
    (item) => !String(item.quantity ?? '').trim() || Number(item.quantity) <= 0,
  )

  const handleSubmit = async () => {
    if (submittingRef.current) return
    if (selectedItems.length === 0) {
      Swal.fire('ยังไม่มีสินค้า', 'กรุณาเลือกสินค้าอย่างน้อย 1 รายการ', 'warning')
      return
    }

    const invalidItem = selectedItems.find((item) => Number(item.quantity) <= 0)

    if (invalidItem) {
      Swal.fire('จำนวนไม่ถูกต้อง', `กรุณาตรวจสอบจำนวนของ ${invalidItem.productName}`, 'warning')
      return
    }

    if (!requestType) {
      Swal.fire('กรุณาเลือกประเภทการเบิก', 'กรุณาเลือกเบิกปกติหรือเบิกด่วนก่อนส่งคำขอ', 'warning')
      return
    }

    if (canChooseHousekeeping && isHousekeeping === null) {
      Swal.fire('กรุณาเลือกประเภทงาน', 'กรุณาเลือกงานปกติหรืองานบ้านก่อนส่งคำขอ', 'warning')
      return
    }

    if (isUrgent && !urgentRemark.trim()) {
      setUrgentTouched(true)
      Swal.fire('กรุณาระบุเหตุผลเบิกด่วน', 'ถ้าเลือกเบิกด่วน ต้องใส่เหตุผลเพื่อให้ HR จัดลำดับงานได้ถูกต้อง', 'warning')
      return
    }

    submittingRef.current = true
    setIsSubmitting(true)
    try {
    const result = await Swal.fire({
      cancelButtonText: 'ยกเลิก',
      confirmButtonText: 'ส่งคำขอ',
      icon: 'question',
      showCancelButton: true,
      text: 'ระบบจะส่งคำขอให้ HR อนุมัติ ยังไม่ตัดสต๊อกทันที',
      title: 'ยืนยันส่งคำขอเบิก',
    })

    if (!result.isConfirmed) {
      return
    }

    try {
      const submittedItems = selectedItems.map((item) => ({ ...item }))
      const savedRequest = await createRequisition({
        // StockHeader.Department เก็บฝ่าย, StockHeader.Division เก็บแผนก
        department: division,
        division: department,
        unitRef,
        unitName,
        employeeId,
        isUrgent,
        isHousekeeping: canChooseHousekeeping && isHousekeeping,
        requesterName,
        remark: '',
        urgentRemark: isUrgent ? urgentRemark.trim() : '',
        items: submittedItems.map((item, index) => ({
          barcode: item.barcode,
          category: item.category,
          code: item.productId,
          lineNo: index + 1,
          productName: item.productName,
          quantity: Number(item.quantity),
          unit: item.issueUnit,
        })),
      })

      setSelectedItems([])
      setRequestType('')
      setUrgentRemark('')
      setUrgentTouched(false)
      const printResult = await Swal.fire({
        cancelButtonText: 'ไม่พิมพ์',
        confirmButtonText: 'พิมพ์ใบคำขอ',
        icon: 'success',
        showCancelButton: true,
        text: 'ส่งคำขอเบิกให้ HR แล้ว สามารถพิมพ์ใบคำขอไปแนบให้ HR จัดของได้',
        title: 'สำเร็จ',
      })

      if (printResult.isConfirmed) {
        printRequestSlip({
            employeeId,
          isHousekeeping: canChooseHousekeeping && isHousekeeping,
          department,
          division,
          isUrgent,
          items: submittedItems,
          remark: isUrgent ? urgentRemark.trim() : '',
          requesterName,
          requestNo: savedRequest?.requestNo ?? savedRequest?.RequestNo ?? 'รอเลขคำขอ',
          unitRef,
          unitName,
        })

        // โหลดหน้าใหม่เพื่อให้ตัวเลขและสถานะที่หน้าประวัติคำขออัปเดตทันที
        window.location.assign('/request/history')
      }
    } catch (error) {
      Swal.fire('ไม่สำเร็จ', error?.response?.data ?? 'ส่งคำขอเบิกไม่สำเร็จ', 'error')
    }
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <Box sx={{ bgcolor: '#f5f7fb', minHeight: '100vh', p: 3 }}>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
        <Box>
          <Typography sx={{ fontSize: 24, fontWeight: 900 }}>คำขอเบิกสินค้า</Typography>
          <Typography sx={{ color: '#64748b', fontSize: 14 }}>
            เลือกสินค้าแล้วส่งคำขอให้ HR อนุมัติ
          </Typography>
        </Box>
        <Button
          color="inherit"
          sx={{ display: 'none' }}
          onClick={() => {
          }}
        >
          ออกจากระบบ
        </Button>
      </Stack>

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 3 }}>
              <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>ฝ่าย</Typography>
              <Typography sx={{ fontWeight: 900 }}>{division || '-'}</Typography>
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>แผนก</Typography>
              <Typography sx={{ fontWeight: 900 }}>{department}</Typography>
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>หน่วยงาน</Typography>
              <Typography sx={{ fontWeight: 900 }}>{unitName || unitRef || '-'}</Typography>
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>ผู้ขอเบิก</Typography>
              <Typography sx={{ fontWeight: 900 }}>{requesterName}</Typography>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {loadError ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {loadError}
        </Alert>
      ) : null}

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Card>
            <CardContent>
              <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
                <Search size={20} />
                <Typography sx={{ fontWeight: 900 }}>เลือกสินค้า</Typography>
              </Stack>
              <Grid container spacing={1.5} sx={{ mb: 2 }}>
                <Grid size={{ xs: 12, md: 5 }}>
                  <TextField
                    fullWidth
                    placeholder="ค้นหาสินค้า / บาร์โค้ด / รหัสสินค้า"
                    size="small"
                    value={searchText}
                    onChange={(event) => setSearchText(event.target.value)}
                    InputProps={{
                      startAdornment: (
                        <InputAdornment position="start">
                          <Search size={18} />
                        </InputAdornment>
                      ),
                    }}
                  />
                </Grid>
                <Grid size={{ xs: 12, md: 3.5 }}>
                  <TextField
                    fullWidth
                    select
                    label="หมวดหมู่"
                    size="small"
                    value={categoryFilter}
                    onChange={(event) => setCategoryFilter(event.target.value)}
                  >
                    <MenuItem value="">ทั้งหมด</MenuItem>
                    {categories.map((item) => (
                      <MenuItem key={item} value={item}>
                        {item}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
                <Grid size={{ xs: 12, md: 3.5 }}>
                  <TextField
                    fullWidth
                    select
                    label="สถานะ"
                    size="small"
                    value={statusFilter}
                    onChange={(event) => setStatusFilter(event.target.value)}
                  >
                    <MenuItem value="">ทั้งหมด</MenuItem>
                    {stockStatusOptions.map((option) => (
                      <MenuItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
              </Grid>
              <RequestProductGrid products={filteredProducts} selectedProductIds={selectedProductIds} onToggleItem={handleToggleItem} />
            </CardContent>
          </Card>
        </Grid>
        <Grid
          size={{ xs: 12, lg: 5 }}
          sx={{
            alignSelf: { lg: 'flex-start' },
            position: { lg: 'sticky' },
            top: { lg: 92 },
          }}
        >
          <Card
            sx={{
              maxHeight: { lg: 'calc(100vh - 100px)' },
              overflowY: { lg: 'auto' },
            }}
          >
            <CardContent>
              <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
                <Stack direction="row" spacing={1}>
                  <PackageCheck size={20} />
                  <Typography sx={{ fontWeight: 900 }}>รายการที่ขอเบิก</Typography>
                </Stack>
                <Chip label={`${selectedItems.length}/${MAX_ITEMS_PER_REQUEST} รายการ`} size="small" />
              </Stack>
              <Stack divider={<Divider />} spacing={1.5}>
                <Box
                  sx={{
                    bgcolor: requestType === 'urgent' ? '#fff7ed' : '#f8fafc',
                    border: `1px solid ${requestType === 'urgent' ? '#fed7aa' : '#dbe4f0'}`,
                    borderRadius: 2,
                    p: 1.5,
                  }}
                >
                  <Typography sx={{ fontWeight: 900 }}>ประเภทการเบิก *</Typography>
                  <RadioGroup
                    row
                    value={requestType}
                    onChange={(event) => {
                      const nextType = event.target.value
                      setRequestType(nextType)
                      setUrgentTouched(false)
                      if (nextType !== 'urgent') setUrgentRemark('')
                    }}
                  >
                    <FormControlLabel control={<Radio />} label="เบิกปกติ" value="normal" />
                    <FormControlLabel control={<Radio color="error" />} label="เบิกด่วน" value="urgent" />
                  </RadioGroup>
                  <Typography sx={{ color: '#64748b', fontSize: 12, mb: isUrgent ? 1 : 0 }}>
                    เลือกเบิกด่วนเฉพาะกรณีที่ต้องการให้ HR จัดของก่อนรายการทั่วไป
                  </Typography>
                  {canChooseHousekeeping ? (
                    <Box sx={{ mt: 1 }}>
                      <Typography sx={{ fontWeight: 900 }}>ประเภทงานสำหรับรายงาน *</Typography>
                      <RadioGroup row value={isHousekeeping === null ? '' : isHousekeeping ? 'housekeeping' : 'normal'} onChange={(event) => setIsHousekeeping(event.target.value === 'housekeeping')}>
                        <FormControlLabel control={<Radio />} label="งานปกติ" value="normal" />
                        <FormControlLabel control={<Radio />} label="งานบ้าน" value="housekeeping" />
                      </RadioGroup>
                    </Box>
                  ) : null}
                  {isUrgent ? (
                    <TextField
                      error={urgentTouched && !urgentRemark.trim()}
                      fullWidth
                      helperText={urgentTouched && !urgentRemark.trim() ? 'กรุณาระบุเหตุผลเบิกด่วน' : 'เหตุผลนี้จะแสดงให้ HR เห็นในรายการขอเบิก'}
                      label="เหตุผลเบิกด่วน *"
                      multiline
                      minRows={2}
                      value={urgentRemark}
                      onBlur={() => setUrgentTouched(true)}
                      onChange={(event) => setUrgentRemark(event.target.value)}
                    />
                  ) : null}
                </Box>
                {selectedItems.map((item) => (
                  <Box key={item.productId}>
                    <Stack direction="row" justifyContent="space-between" spacing={1}>
                      <Box>
                        <Typography sx={{ fontWeight: 900 }}>{item.productName}</Typography>
                        <Typography sx={{ color: '#64748b', fontSize: 13 }}>{item.productId}</Typography>
                      </Box>
                      <Button
                        color="error"
                        size="small"
                        startIcon={<Trash2 size={16} />}
                        onClick={() => handleRemoveItem(item.productId)}
                      >
                        ลบ
                      </Button>
                    </Stack>
                    <Grid container spacing={1.5} sx={{ mt: 1 }}>
                      <Grid size={{ xs: 7 }}>
                        <TextField
                          error={!String(item.quantity ?? '').trim() || Number(item.quantity) <= 0}
                          fullWidth
                          helperText={!String(item.quantity ?? '').trim() || Number(item.quantity) <= 0 ? 'กรอกจำนวนมากกว่า 0' : ''}
                          label="จำนวนที่ขอเบิก"
                          size="small"
                          type="number"
                          value={item.quantity}
                          onChange={(event) => handleQtyChange(item.productId, event.target.value)}
                          slotProps={{
                            htmlInput: {
                              min: 1,
                              step: 1,
                            },
                          }}
                        />
                      </Grid>
                      <Grid size={{ xs: 5 }}>
                        <TextField disabled fullWidth label="หน่วย" size="small" value={item.issueUnit} />
                      </Grid>
                    </Grid>
                    <Typography sx={{ color: '#64748b', fontSize: 12, mt: 0.75 }}>
                      คงเหลือ {item.stockQty.toLocaleString('th-TH')} {item.issueUnit}
                    </Typography>
                  </Box>
                ))}
                {selectedItems.length === 0 ? (
                  <Alert severity="info">ยังไม่มีรายการ กรุณาเลือกสินค้าจากตารางด้านซ้าย</Alert>
                ) : null}
              </Stack>
              <Button
                disabled={isSubmitting || selectedItems.length === 0 || hasInvalidRequestQuantity}
                fullWidth
                size="large"
                startIcon={<Send size={18} />}
                sx={{ mt: 2 }}
                variant="contained"
                onClick={handleSubmit}
              >
                ส่งคำขอเบิก
              </Button>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  )
}

export default RequestPage


// ไม่วาดการ์ดสินค้าทั้งหมดซ้ำเมื่อพิมพ์เหตุผลเบิกด่วนหรือแก้ข้อมูลแบบฟอร์ม
const RequestProductGrid = memo(function RequestProductGrid({ products, selectedProductIds, onToggleItem }) {
  return (products.length > 0 ? (
                <Box
                  sx={{
                    display: 'grid',
                    gap: 1.5,
                    gridTemplateColumns: {
                      xs: 'repeat(auto-fill, minmax(190px, 1fr))',
                      md: 'repeat(auto-fill, minmax(210px, 1fr))',
                    },
                    maxHeight: 'calc(100vh - 360px)',
                    overflowY: 'auto',
                    pr: 0.5,
                  }}
                >
                  {products.map((product) => {
                    const imageUrl = getImageUrl(product.imageName)
                    const isSelected = selectedProductIds.has(product.productId)
                    const stockStatus = getStockStatus(product)
                    const isIssueBlocked = product.pendingOpeningQty > 0

                    return (
                      <Card
                        key={product.productId}
                        variant="outlined"
                        sx={{
                          borderColor: isSelected ? '#2563eb' : '#d8e3f0',
                          boxShadow: isSelected ? '0 0 0 1px #2563eb' : '0 8px 22px rgba(15, 23, 42, 0.04)',
                          cursor: isIssueBlocked ? 'default' : 'pointer',
                          height: '100%',
                          overflow: 'hidden',
                          transition: 'border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease',
                          '&:hover': {
                            borderColor: isSelected ? '#2563eb' : '#93c5fd',
                            boxShadow: '0 12px 28px rgba(37, 99, 235, 0.12)',
                            transform: 'translateY(-1px)',
                          },
                        }}
                        onClick={isIssueBlocked ? undefined : () => onToggleItem(product)}
                      >
                        <CardContent sx={{ p: 1.25, '&:last-child': { pb: 1.25 } }}>
                          <Box
                            sx={{
                              alignItems: 'center',
                              bgcolor: '#eef4fb',
                              borderRadius: 1.5,
                              display: 'flex',
                              height: 132,
                              justifyContent: 'center',
                              mb: 1.25,
                              overflow: 'hidden',
                            }}
                          >
                            {imageUrl ? (
                              <Box
                                alt={product.productName}
                                component="img"
                                src={imageUrl}
                                sx={{
                                  height: '100%',
                                  objectFit: 'cover',
                                  width: '100%',
                                }}
                              />
                            ) : (
                              <Camera color="#94a3b8" size={30} />
                            )}
                          </Box>

                          <Stack
                            alignItems="flex-start"
                            direction="row"
                            justifyContent="space-between"
                            sx={{
                              gap: 1,
                              minHeight: 38,
                            }}
                          >
                            <Typography
                              title={product.productName}
                              sx={{
                                fontSize: 14,
                                fontWeight: 900,
                                lineHeight: 1.35,
                              }}
                            >
                              {product.productName}
                            </Typography>
                            <Checkbox
                              disabled={isIssueBlocked}
                              checked={isSelected}
                              onClick={(event) => {
                                event.stopPropagation()
                                onToggleItem(product)
                              }}
                              size="small"
                              sx={{
                                mt: -0.5,
                                p: 0.25,
                              }}
                              tabIndex={-1}
                            />
                          </Stack>
                          <Stack alignItems="flex-start" gap={0.75} sx={{ mb: 1 }}>
                            <Chip label={product.category} size="small" />
                            <Chip color={stockStatus.color} label={stockStatus.label} size="small" />
                          </Stack>

                          <Typography sx={{ color: '#334155', fontSize: 12, mb: 1.25 }}>
                            {product.pendingOpeningQty > 0 ? `ยอดรอต้นทุน ${product.pendingOpeningQty} ${product.issueUnit} | เบิกได้ ` : 'คงเหลือ '}{product.stockQty.toLocaleString('th-TH')} {product.issueUnit}
                          </Typography>

                          <Button
                            disabled={isIssueBlocked}
                            fullWidth
                            size="small"
                            startIcon={isSelected ? <CheckCircle2 size={16} /> : null}
                            sx={{ mt: 0.5 }}
                            variant={isSelected ? 'outlined' : 'contained'}
                            onClick={(event) => {
                              event.stopPropagation()
                              onToggleItem(product)
                            }}
                          >
                            {isIssueBlocked ? 'ไม่พร้อมเบิก' : isSelected ? 'เลือกแล้ว' : 'เลือกสินค้า'}
                          </Button>
                        </CardContent>
                      </Card>
                    )
                  })}
                </Box>
              ) : (
                <Alert severity="info">ไม่พบสินค้า</Alert>
              )
  )
})
