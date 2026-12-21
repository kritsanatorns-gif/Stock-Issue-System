import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import {
  Barcode,
  Boxes,
  Camera,
  CheckSquare,
  PackagePlus,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
} from 'lucide-react'
import { memo, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { getStockReceiveError } from '../../utils/stockReceiveError'
import { isHousekeepingEligible } from '../../utils/housekeeping'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'
import Swal from 'sweetalert2'
import {
  createDepartment,
  createRequisition,
  createStockReceive,
  createSupplier,
  getCategories,
  getDepartments,
  getHrEmployee,
  getProductFavorites,
  getProducts,
  getUnits,
  getVatSetting,
  getSuppliers,
  saveProductFavorite,
  updateSupplier,
  updateSupplierStatus,
} from '../../api/api'
import { getProductImageUrl as getImageUrl } from '../../api/productImageUrl'
import AppTable from '../../components/common/AppTable'
import DateInputField from '../../components/common/DateInputField'
import { useAuthStore } from '../../store/authStore'
import { useInventoryDraftStore } from '../../store/inventoryDraftStore'
import { ColorModeContext } from '../../theme/ColorModeContext'
import {
  normalizeBarcodeInput,
  normalizeDecimalNumberInput,
  normalizeEmployeeNumericId,
  normalizePlainName,
  normalizeWholeNumberInput,
} from '../../utils/inputGuards'
import './InventoryWorkspace.css'

const defaultProductForm = {
  barcode: '',
  bonusQty: '0',
  category: '',
  code: '',
  conversionQty: '1',
  costLot: '',
  imageName: '',
  issueUnit: 'ชิ้น',
  minQty: '10',
  name: '',
  receiveHint: '',
  receiveUnit: 'แพ็ค',
  requestQty: '1',
}

const departmentSearchOptionValue = '__department_search__'
const MAX_ISSUE_ITEMS_PER_REQUEST = 15

const getThailandTodayInputValue = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
  }).formatToParts(new Date())
  const value = (type) => parts.find((part) => part.type === type)?.value ?? ''

  return `${value('year')}-${value('month')}-${value('day')}`
}

const getThailandTimeInputValue = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone: 'Asia/Bangkok',
  }).formatToParts(new Date())
  const value = (type) => parts.find((part) => part.type === type)?.value ?? '00'

  return `${value('hour')}:${value('minute')}`
}

function normalizeDepartmentRow(row) {
  return {
    code: String(row.departmentId ?? row.DepartmentId ?? ''),
    divisionName: String(row.divisionName ?? row.DivisionName ?? '').trim(),
    unitRef: String(row.unitRef ?? row.UnitRef ?? '').trim(),
    id: row.departmentId ?? row.DepartmentId ?? '',
    name: String(row.departmentName ?? row.DepartmentName ?? '').trim(),
    status: Number(row.departmentStatus ?? row.DepartmentStatus ?? 1),
  }
}

function normalizeProductRow(row) {
  const code = row.code ?? row.productId ?? row.ProductId ?? ''
  const name = row.name ?? row.productName ?? row.ProductName ?? code
  const unit = row.unit ?? row.Unit ?? 'ชิ้น'

  return {
    id: code,
    barcode: row.barcode ?? row.Barcode ?? '',
    category: row.categoryName ?? row.CategoryName ?? row.category ?? row.Category ?? 'General',
    code,
    conversionQty: Number(row.conversionQty ?? row.ConversionQty ?? row.convertQty ?? row.ConvertQty ?? 1),
    costLot: row.costLot ?? row.CostLot ?? '',
    currentUnitCost: Number(row.currentUnitCost ?? row.CurrentUnitCost ?? 0),
    imageName: row.imageName ?? row.ImageName ?? '',
    issueUnit: row.issueUnit ?? row.IssueUnit ?? unit,
    minQty: Number(row.minQty ?? row.MinQty ?? 10),
    name,
    receiveHint: row.receiveHint ?? row.ReceiveHint ?? '',
    receiveUnit: row.receiveUnit ?? row.ReceiveUnit ?? unit,
    requestQty: Number(row.requestQty ?? row.RequestQty ?? 1),
    stockQty: Number(row.stockQty ?? row.StockQty ?? 0),
    pendingOpeningQty: Number(row.pendingOpeningQty ?? row.PendingOpeningQty ?? 0),
    status: String(row.status ?? row.Status ?? 'Active').trim(),
  }
}

function isActiveProduct(row) {
  return String(row.status ?? row.Status ?? 'Active').trim().toLowerCase() === 'active'
}

function toPositiveNumber(value) {
  const number = Number(value)

  return Number.isFinite(number) && number >= 0 ? number : 0
}

function normalizeCompareText(value) {
  return String(value ?? '').trim().toLowerCase()
}

function getReceiveStockQty(item) {
  const receiveUnit = item.unit ?? item.receiveUnit ?? ''
  const issueUnit = item.issueUnit ?? ''
  const conversionQty = shouldUseSameUnitConversion(receiveUnit, issueUnit)
    ? 1
    : toPositiveNumber(item.conversionQty)

  return (toPositiveNumber(item.requestQty) * conversionQty) + toPositiveNumber(item.bonusQty)
}

function getIssueAvailableQty(item) {
  return toPositiveNumber(item.stockQty)
}

function shouldUseSameUnitConversion(receiveUnit, issueUnit) {
  return String(receiveUnit ?? '').trim() && String(receiveUnit ?? '').trim() === String(issueUnit ?? '').trim()
}

function getDisplayConversionQty(item) {
  const receiveUnit = item.unit ?? item.receiveUnit ?? ''
  const issueUnit = item.issueUnit ?? ''

  return shouldUseSameUnitConversion(receiveUnit, issueUnit)
    ? 1
    : toPositiveNumber(item.conversionQty)
}

function getConversionHelperText(item) {
  const receiveQty = Number(item.requestQty ?? 0).toLocaleString('th-TH')
  const receiveUnit = item.unit ?? item.receiveUnit ?? ''
  const issueUnit = item.issueUnit ?? ''

  if (shouldUseSameUnitConversion(receiveUnit, issueUnit) && getDisplayConversionQty(item) === 1) {
    return `${receiveQty} ${receiveUnit} = ${receiveQty} ${issueUnit}`
  }

  return `${receiveQty} ${receiveUnit} x ${getDisplayConversionQty(item).toLocaleString('th-TH')}`
}



const pageConfig = {
  issue: {
    actionLabel: 'ส่งคำขอเบิกแทนผู้ใช้',
    documentLabel: 'แผนก / เลขที่เอกสาร',
    emptyText: 'ยังไม่มีรายการเบิก',
    icon: PackageCheck,
    scanPlaceholder: 'สแกนหรือพิมพ์รหัสสินค้า / บาร์โค้ด',
    sideTitle: 'รายการเบิก',
    subtitle: 'เลือกสินค้า ค้นหาตามหมวดหมู่ และตัดสต๊อกตามล็อตราคาจริง',
    title: 'เบิกสินค้าแทนผู้ใช้',
  },
  receive: {
    actionLabel: 'บันทึกรับเข้า',
    documentLabel: 'เลขที่ Invoice',
    emptyText: 'ยังไม่มีรายการรับเข้า',
    icon: Boxes,
    scanPlaceholder: 'สแกนหรือพิมพ์รหัสสินค้า / บาร์โค้ด สำหรับรับเข้า',
    sideTitle: 'รายการนำเข้า',
    subtitle: 'รับสินค้าเข้าสต๊อก แนบรูป ติ๊กเลือกรายการ และกำหนดหน่วยรับเข้า',
    title: 'นำของเข้า',
  },
}

const stockStatusOptions = [
  { label: 'ไม่พร้อมเบิก', value: 'pending-cost' },
  { label: 'พร้อมเบิก', value: 'available' },
  { label: 'ใกล้หมด', value: 'low' },
  { label: 'หมด', value: 'out' },
]

function getStockStatusValue(item) {
  if (item.pendingOpeningQty > 0) return 'pending-cost'
  if (Number(item.stockQty) <= 0) {
    return 'out'
  }

  if (Number(item.stockQty) <= Number(item.minQty)) {
    return 'low'
  }

  return 'available'
}

function InventoryWorkspace({ mode }) {
  const { mode: colorMode } = useContext(ColorModeContext)
  const isDarkMode = colorMode === 'dark'
  const config = pageConfig[mode]
  const navigate = useNavigate()
  const employee = useAuthStore((state) => state.employee)
  const employeeId = employee?.id ?? employee?.employeeId ?? employee?.EmployeeId ?? 0
  const employeeName =
    employee?.employeeName
    ?? employee?.EmployeeName
    ?? employee?.name
    ?? employee?.username
    ?? employee?.Username
    ?? 'ผู้ใช้งาน'
  const [inventoryItems, setInventoryItems] = useState([])
  const [categoryOptions, setCategoryOptions] = useState([])
  const [categorySearchText, setCategorySearchText] = useState('')
  const [unitOptions, setUnitOptions] = useState(['ชิ้น', 'แพ็ค'])
  const [suppliers, setSuppliers] = useState([])
  const [allSuppliers, setAllSuppliers] = useState([])
  const [poInvoiceNo, setPoInvoiceNo] = useState('')
  const [receiveDate, setReceiveDate] = useState(getThailandTodayInputValue)
  const [receiveVatRate, setReceiveVatRate] = useState('7')
  const [receiveSupplierId, setReceiveSupplierId] = useState('')
  const [supplierSearchText, setSupplierSearchText] = useState('')
  const [isSupplierDialogOpen, setIsSupplierDialogOpen] = useState(false)
  const [isSupplierManagementOpen, setIsSupplierManagementOpen] = useState(false)
  const [supplierName, setSupplierName] = useState('')
  const [supplierAccountId, setSupplierAccountId] = useState('')
  const [supplierShortName, setSupplierShortName] = useState('')
  const [supplierAddress, setSupplierAddress] = useState('')
  const [isSavingSupplier, setIsSavingSupplier] = useState(false)
  const [updatingSupplierId, setUpdatingSupplierId] = useState(null)
  const [editingSupplier, setEditingSupplier] = useState(null)
  const [editingSupplierName, setEditingSupplierName] = useState('')
  const [editingSupplierAccountId, setEditingSupplierAccountId] = useState('')
  const [editingSupplierShortName, setEditingSupplierShortName] = useState('')
  const [editingSupplierAddress, setEditingSupplierAddress] = useState('')
  const [favoriteProductCodes, setFavoriteProductCodes] = useState([])
  const [loadError, setLoadError] = useState('')
  const [isProductDialogOpen, setIsProductDialogOpen] = useState(false)
  const [isConfirmSaveOpen, setIsConfirmSaveOpen] = useState(false)
  const [isConfirmNewProductOpen, setIsConfirmNewProductOpen] = useState(false)
  const [pendingNewProductScan, setPendingNewProductScan] = useState('')
  const [matchedProduct, setMatchedProduct] = useState(null)
  const [missingIssueCode, setMissingIssueCode] = useState('')
  const [productForm, setProductForm] = useState(defaultProductForm)
  const [isSavingReceive, setIsSavingReceive] = useState(false)
  const [isProductFormSubmitted, setIsProductFormSubmitted] = useState(false)
  const [duplicateProductCodeAlerted, setDuplicateProductCodeAlerted] = useState('')
  const [receiveDraftItem, setReceiveDraftItem] = useState(null)
  const [departmentCodeText, setDepartmentCodeText] = useState('')
  const [departmentOptions, setDepartmentOptions] = useState([])
  const [pendingDepartmentToCreate, setPendingDepartmentToCreate] = useState('')
  const [requesterEmployeeId, setRequesterEmployeeId] = useState('')
  const [requesterName, setRequesterName] = useState('')
  const [requesterUnitName, setRequesterUnitName] = useState('')
  const [requesterUnitRef, setRequesterUnitRef] = useState('')
  const [departmentSearchText, setDepartmentSearchText] = useState('')
  const [issueDepartment, setIssueDepartment] = useState('')
  const [issueDivision, setIssueDivision] = useState('')
  const [issueDepartmentCode, setIssueDepartmentCode] = useState('')
  const [issueRequestType, setIssueRequestType] = useState('')
  const [isHousekeeping, setIsHousekeeping] = useState(null)
  const isIssueUrgent = issueRequestType === 'urgent'
  const [issueUrgentRemark, setIssueUrgentRemark] = useState('')
  const [issueUrgentTouched, setIssueUrgentTouched] = useState(false)
  const [isDepartmentSelectOpen, setIsDepartmentSelectOpen] = useState(false)
  const [scanText, setScanText] = useState('')
  const [searchText, setSearchText] = useState('')
  const [category, setCategory] = useState('')
  const [stockStatus, setStockStatus] = useState('')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const selectedItems = useInventoryDraftStore((state) => state.selectedItemsByMode[mode] ?? [])
  const updateSelectedItems = useInventoryDraftStore((state) => state.setSelectedItems)
  const setSelectedItems = useCallback(
    (updater) => updateSelectedItems(mode, updater),
    [mode, updateSelectedItems],
  )
  const categories = useMemo(() => {
    const names = [
      ...categoryOptions.map((item) => item.categoryName),
      ...inventoryItems.map((item) => item.category),
      'General',
    ]

    return [...new Set(names.map((name) => String(name ?? '').trim()).filter(Boolean))]
  }, [categoryOptions, inventoryItems])
  const receiveSubtotal = selectedItems.reduce((sum, item) => sum + Math.round(toPositiveNumber(item.unitCost) * 100), 0) / 100
  const validReceiveVat = /^(?:\d{1,3})(?:\.\d{1,2})?$/.test(receiveVatRate)
    && Number(receiveVatRate) <= 100
  const receiveVat = selectedItems.reduce(
    (sum, item) => sum + Math.round(toPositiveNumber(item.unitCost) * Number(receiveVatRate || 0)),
    0,
  ) / 100
  useEffect(() => {
    if (mode !== 'receive' || !receiveDate) return undefined
    let active = true
    getVatSetting(`${receiveDate.slice(0, 7)}-01`)
      .then((setting) => { if (active) setReceiveVatRate(String(setting.vatRate ?? 7)) })
      .catch(() => { if (active) toast.error('โหลดค่า VAT ไม่สำเร็จ กรุณาตรวจสอบอัตรา VAT') })
    return () => { active = false }
  }, [mode, receiveDate])
  const money = (value) => Number(value).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const productFormImageUrl = productForm.imagePreview || getImageUrl(productForm.imageName)
  const productFormConversionQty = shouldUseSameUnitConversion(productForm.receiveUnit, productForm.issueUnit)
    ? 1
    : toPositiveNumber(productForm.conversionQty)
  const productFormStockQty = (toPositiveNumber(productForm.requestQty) * productFormConversionQty) + toPositiveNumber(productForm.bonusQty)
  const existingProductByCode = inventoryItems.find(
    (item) => normalizeCompareText(item.code) === normalizeCompareText(productForm.code),
  )
  const existingProductByBarcode = productForm.barcode.trim()
    ? inventoryItems.find(
      (item) => normalizeCompareText(item.barcode) === normalizeCompareText(productForm.barcode),
    )
    : null
  const existingDuplicateProduct = existingProductByCode || existingProductByBarcode
  const duplicateProductField = existingProductByCode ? 'code' : existingProductByBarcode ? 'barcode' : ''
  const filteredDepartmentOptions = useMemo(() => {
    const keyword = departmentSearchText.trim().toLowerCase()

    if (!keyword) {
      return departmentOptions
    }

    return departmentOptions.filter((department) =>
      `${department.code} ${department.name}`.toLowerCase().includes(keyword),
    )
  }, [departmentOptions, departmentSearchText])

  const divisionOptions = useMemo(
    () => [...new Set(
      departmentOptions
        .map((department) => String(department.divisionName ?? '').trim())
        .filter(Boolean),
    )].sort((left, right) => left.localeCompare(right, 'th')),
    [departmentOptions],
  )

  const loadInventoryItems = useCallback(async () => {
    setLoadError('')

    try {
      const products = await getProducts(
        mode === 'receive' && supplierFilter ? { supplierId: supplierFilter } : {},
      )

      setInventoryItems((products ?? []).filter(isActiveProduct).map(normalizeProductRow))
    } catch {
      setLoadError('โหลดข้อมูลสินค้าไม่สำเร็จ กรุณาตรวจสอบว่า Backend API เปิดอยู่')
      setInventoryItems([])
    }
  }, [mode, supplierFilter])

  const loadDepartments = useCallback(async () => {
    if (mode !== 'issue') {
      return
    }

    try {
      const departments = await getDepartments()

      setDepartmentOptions((departments ?? []).map(normalizeDepartmentRow).filter((department) => department.status === 1))
    } catch {
      setDepartmentOptions([])
    }
  }, [mode])

  const loadCategories = useCallback(async () => {
    try {
      const categoryRows = await getCategories()

      setCategoryOptions(
        (categoryRows ?? [])
          .map((row) => ({
            categoryId: row.categoryId ?? row.CategoryId ?? '',
            categoryName: row.categoryName ?? row.CategoryName ?? '',
            categoryStatus: Number(row.categoryStatus ?? row.CategoryStatus ?? 1),
          }))
          .filter((item) => item.categoryStatus === 1 && item.categoryName),
      )
    } catch {
      setCategoryOptions([])
    }
  }, [mode, supplierFilter])

  const loadUnits = useCallback(async () => {
    try {
      const rows = await getUnits()
      setUnitOptions(
        (rows ?? [])
          .filter((row) => Number(row.unitStatus ?? row.UnitStatus ?? 1) === 1)
          .map((row) => String(row.unitName ?? row.UnitName ?? '').trim())
          .filter(Boolean),
      )
    } catch {
      setUnitOptions(['ชิ้น', 'แพ็ค'])
    }
  }, [])

  const loadSuppliers = useCallback(async () => {
    if (mode !== 'receive') {
      return
    }

    try {
      const rows = await getSuppliers()
      const supplierRows = rows ?? []
      setAllSuppliers(supplierRows)
      setSuppliers(supplierRows.filter((supplier) => Number(supplier.supplierStatus ?? 1) === 1))
    } catch {
      setSuppliers([])
      setAllSuppliers([])
    }
  }, [mode])

  useEffect(() => {
    loadInventoryItems()
  }, [loadInventoryItems])

  useEffect(() => {
    loadCategories()
  }, [loadCategories])

  useEffect(() => {
    loadUnits()
  }, [loadUnits])

  useEffect(() => {
    loadSuppliers()
  }, [loadSuppliers])

  useEffect(() => {
    loadDepartments()
  }, [loadDepartments])

  const selectIssueDepartment = (department) => {
    setDepartmentCodeText(department.code)
    setIssueDepartment(department.name)
    setIssueDivision(department.divisionName ?? '')
    setIssueDepartmentCode(department.code)
  }

  const selectRequesterDepartment = async (departmentName, divisionName = '', unitRef = '') => {
    const normalizedDepartment = String(departmentName ?? '').trim()
    if (!normalizedDepartment) {
      clearIssueDepartment()
      return
    }

    // HR ใช้ Division เป็นแผนก และ Department เป็นฝ่าย ต้องจับคู่สังกัดทั้งหมด
    const normalizedDivision = String(divisionName ?? '').trim()
    const normalizedUnitRef = String(unitRef ?? '').trim()
    const candidates = departmentOptions.filter((item) =>
      (item.code === normalizedDepartment || item.name === normalizedDepartment)
      && (!normalizedDivision || item.divisionName === normalizedDivision))
    const department = candidates.find((item) => normalizedUnitRef && item.unitRef === normalizedUnitRef)
      ?? candidates.find((item) => !item.unitRef)
      ?? candidates[0]

    if (department) {
      setPendingDepartmentToCreate('')
      selectIssueDepartment(department)
      // ใช้ฝ่ายจากข้อมูลพนักงาน HR เป็นหลัก ไม่ให้ข้อมูลแผนกเดิมเขียนทับ
      setIssueDivision(String(divisionName ?? '').trim() || department.divisionName || '')
      return
    }

    await Swal.fire({
      title: 'พบแผนกใหม่',
      text: `ไม่พบแผนก “${normalizedDepartment}” ในระบบ ระบบจะบันทึกแผนกนี้เมื่อส่งคำขอเบิก`,
      icon: 'info',
      confirmButtonText: 'ตกลง',
      customClass: {
        container: 'stock-swal-container',
      },
    })
    setDepartmentCodeText('')
    setIssueDepartmentCode('')
    setIssueDepartment(normalizedDepartment)
    setIssueDivision(String(divisionName ?? '').trim())
    setPendingDepartmentToCreate(normalizedDepartment)
  }

  const savePendingDepartment = async () => {
    if (!pendingDepartmentToCreate) {
      return
    }

    const scannedDepartmentCode = normalizeBarcodeInput(departmentCodeText).trim()
    const existingDepartment = departmentOptions.find(
      (item) => item.name === pendingDepartmentToCreate
        || (scannedDepartmentCode && item.code === scannedDepartmentCode),
    )

    if (existingDepartment) {
      if (existingDepartment.name !== pendingDepartmentToCreate) {
        throw new Error('Department QR code already belongs to another department.')
      }

      setPendingDepartmentToCreate('')
      return
    }

    const createdDepartment = await createDepartment({
      departmentCode: scannedDepartmentCode || pendingDepartmentToCreate,
      departmentName: pendingDepartmentToCreate,
      divisionName: issueDivision || pendingDepartmentToCreate,
      departmentStatus: 1,
    })
    const normalizedCreatedDepartment = normalizeDepartmentRow(createdDepartment)

    setDepartmentOptions((current) => [...current, normalizedCreatedDepartment])
    setPendingDepartmentToCreate('')
    toast.success(`บันทึกแผนก ${pendingDepartmentToCreate} ลงระบบแล้ว`)
  }

  const handleRequesterEmployeeIdBlur = async () => {
    const normalizedEmployeeId = requesterEmployeeId.trim()

    if (!normalizedEmployeeId) {
      return
    }

    try {
      const requester = await getHrEmployee(normalizedEmployeeId)
      setIsHousekeeping(null)
      await selectRequesterDepartment(
        requester.division ?? requester.Division ?? '',
        requester.department ?? requester.Department ?? '',
        requester.unitRef ?? requester.UnitRef ?? '',
      )
      setRequesterName(String(requester.name ?? requester.Name ?? '').trim())
      setRequesterUnitRef(String(requester.unitRef ?? requester.UnitRef ?? '').trim())
      setRequesterUnitName(String(requester.unitName ?? requester.UnitName ?? requester.unitRef ?? requester.UnitRef ?? '').trim())
    } catch {
      setRequesterName('')
      setRequesterUnitName('')
      setRequesterUnitRef('')
      setDepartmentCodeText('')
      setDepartmentSearchText('')
      setIssueDepartment('')
      setIssueDivision('')
      setIssueDepartmentCode('')
      toast.error('ไม่พบข้อมูลพนักงานจากระบบ Login User')
    }
  }

  const clearIssueDepartment = () => {
    setDepartmentCodeText('')
    setDepartmentSearchText('')
    setIssueDepartment('')
    setIssueDivision('')
    setIssueDepartmentCode('')
  }

  const handleDepartmentCodeCheck = () => {
    const code = normalizeBarcodeInput(departmentCodeText).trim()

    if (!code) {
      return
    }

    const department = departmentOptions.find(
      (item) => item.code.toUpperCase() === code.toUpperCase(),
    )

    if (!department) {
      if (pendingDepartmentToCreate) {
        toast.success(`จะบันทึก QR ${code} พร้อมแผนก ${pendingDepartmentToCreate} ตอนส่งคำขอ`)
        return
      }

      setIssueDepartment('')
      setIssueDepartmentCode('')
      toast.error('ไม่พบรหัสแผนกนี้')
      return
    }

    selectIssueDepartment(department)
    toast.success(`เลือกแผนก ${department.name}`)
  }

  const handleDepartmentSelect = (departmentCode) => {
    if (departmentCode === departmentSearchOptionValue) {
      return
    }

    if (!departmentCode) {
      clearIssueDepartment()
      setIsDepartmentSelectOpen(false)
      return
    }

    const department = departmentOptions.find((item) => item.code === departmentCode)

    if (department) {
      selectIssueDepartment(department)
      setDepartmentSearchText('')
      setIsDepartmentSelectOpen(false)
    }
  }

  const handleSelectedItemChange = useCallback((itemId, field, value) => {
    const normalizedQuantity = field === 'requestQty' ? normalizeWholeNumberInput(value) : ''

    const nextValue = field === 'requestQty'
      ? normalizedQuantity
      : field === 'unit'
        ? normalizePlainName(value)
        : value

    setSelectedItems((current) =>
      current.map((item) =>
        item.id === itemId
          ? {
              ...item,
              [field]: nextValue,
            }
          : item,
      ),
    )
  }, [setSelectedItems])

  const createSelectedItem = useCallback((item) => {
    const unit = mode === 'receive' ? item.receiveUnit : item.issueUnit
    const conversionQty = shouldUseSameUnitConversion(item.receiveUnit, item.issueUnit)
      ? 1
      : (item.conversionQty ?? 1)

    return {
      ...item,
      conversionQty,
      costLot: item.costLot ?? '',
      imageName: item.imageName ?? '',
      requestQty: item.requestQty ?? 1,
      bonusQty: item.bonusQty ?? 0,
      unitCost: '',
      unit,
    }
  }, [mode])

  const handleOpenReceiveDialog = useCallback((item) => {
    const existingItem = (useInventoryDraftStore.getState().selectedItemsByMode[mode] ?? []).find((selected) => selected.id === item.id)

    const draftItem = existingItem ? { ...existingItem } : createSelectedItem(item)

    setReceiveDraftItem({
      ...draftItem,
      conversionQty: getDisplayConversionQty(draftItem),
    })
  }, [mode, createSelectedItem])

  const handleReceiveDraftChange = (field, value) => {
    const nextValue = field === 'requestQty' || field === 'bonusQty' || field === 'conversionQty'
      ? normalizeWholeNumberInput(value)
      : field === 'unitCost'
        ? normalizeDecimalNumberInput(value)
        : field === 'unit' || field === 'issueUnit'
          ? normalizePlainName(value)
          : value

    setReceiveDraftItem((current) => {
      if (!current) {
        return current
      }

      const next = {
        ...current,
        [field]: nextValue,
      }

      if (shouldUseSameUnitConversion(next.unit, next.issueUnit)) {
        next.conversionQty = '1'
      }

      return next
    })
  }

  const handleSaveReceiveDraft = () => {
    if (!receiveDraftItem) {
      return
    }

    setSelectedItems((current) => [
      {
        ...receiveDraftItem,
        supplierId: receiveSupplierId ? Number(receiveSupplierId) : null,
      },
      ...current.filter((item) => item.id !== receiveDraftItem.id),
    ])
    setReceiveDraftItem(null)
  }

  const handleRemoveSelectedItem = useCallback((event, itemId) => {
    event.stopPropagation()
    setSelectedItems((current) => current.filter((item) => item.id !== itemId))
  }, [setSelectedItems])

  const selectedTableColumns = useMemo(() => {
    const numberInputSx = {
      '& input': {
        p: '6px 8px',
        textAlign: 'right',
      },
    }
    const textInputSx = {
      '& input': {
        p: '6px 8px',
        textAlign: 'center',
      },
    }

    const baseColumns = [
      { key: 'code', label: 'รหัสสินค้า', width: 150, sortable: false },
      { key: 'name', label: 'ชื่อสินค้า', width: 220, sortable: false },
      { key: 'category', label: 'หมวดหมู่', width: 120, sortable: false },
    ]
    const quantityColumns = [
      {
        key: 'requestQty',
        label: mode === 'receive' ? 'จำนวนรับเข้า' : 'จำนวน',
        width: 110,
        sortable: false,
        render: (row) => {
          const isInvalidQuantity = !String(row.requestQty ?? '').trim() || Number(row.requestQty) <= 0

          return (
            <TextField
              error={isInvalidQuantity}
              fullWidth
              helperText={isInvalidQuantity ? 'กรอกจำนวนมากกว่า 0' : ''}
              size="small"
              type="number"
              value={row.requestQty}
              onChange={(event) => handleSelectedItemChange(row.id, 'requestQty', event.target.value)}
              sx={numberInputSx}
              slotProps={{
                htmlInput: {
                  min: 1,
                  step: 1,
                },
              }}
            />
          )
        },
      },
      {
        key: 'unit',
        label: mode === 'receive' ? 'หน่วยรับเข้า' : 'หน่วยเบิก',
        width: 130,
        sortable: false,
        render: (row) => (
          <TextField
            disabled={mode === 'issue'}
            fullWidth
            size="small"
            value={row.unit}
            onChange={(event) => handleSelectedItemChange(row.id, 'unit', event.target.value)}
            sx={textInputSx}
          />
        ),
      },
    ]

    if (mode === 'receive') {
      return [
        {
          key: 'actions',
          label: 'จัดการ',
          width: 120,
          align: 'center',
          sortable: false,
          render: (row) => (
            <Stack direction="row" justifyContent="center" spacing={0.5}>
              <IconButton size="small" onClick={() => setReceiveDraftItem({ ...row })}>
                <Pencil size={16} />
              </IconButton>
              <IconButton color="error" size="small" onClick={(event) => handleRemoveSelectedItem(event, row.id)}>
                <Trash2 size={16} />
              </IconButton>
            </Stack>
          ),
        },
        {
          key: 'name',
          label: 'ชื่อสินค้า',
          width: 230,
          sortable: false,
        },
        {
          key: 'requestQty',
          label: 'จำนวนรับเข้า',
          width: 120,
          align: 'center',
          sortable: false,
          render: (row) => Number(row.requestQty ?? 0).toLocaleString('th-TH'),
        },
        {
          key: 'receiveUnit',
          label: 'หน่วย',
          width: 90,
          align: 'center',
          sortable: false,
          render: (row) => row.unit || '-',
        },
        {
          key: 'unitCost',
          label: 'ราคาซื้อ',
          width: 120,
          align: 'center',
          sortable: false,
          render: (row) => Number(row.unitCost ?? 0).toLocaleString('th-TH'),
        },
        {
          key: 'stockAddQty',
          label: 'เพิ่มสต๊อก',
          width: 140,
          align: 'center',
          sortable: false,
          value: (row) => getReceiveStockQty(row),
          render: (row) => (
            <Typography sx={{ color: '#0f172a', fontSize: 13, fontWeight: 800 }}>
              {getReceiveStockQty(row).toLocaleString('th-TH')}
            </Typography>
          ),
        },
        { key: 'stockUnit', label: 'หน่วย', width: 90, align: 'center', sortable: false, render: (row) => row.issueUnit || '-' },
        { key: 'code', label: 'รหัสสินค้า', width: 150, sortable: false },
      ]
    }

    return [
      {
        key: 'actions',
        label: 'ลบ',
        width: 70,
        align: 'center',
        searchable: false,
        sortable: false,
        render: (row) => (
          <IconButton
            aria-label={`ลบ ${row.name}`}
            color="error"
            size="small"
            onClick={(event) => handleRemoveSelectedItem(event, row.id)}
          >
            <Trash2 size={17} />
          </IconButton>
        ),
      },
      ...quantityColumns,
      baseColumns[1],
      {
        key: 'availableQty',
        label: 'คงเหลือ',
        width: 110,
        align: 'center',
        sortable: false,
        render: (row) => getIssueAvailableQty(row).toLocaleString('th-TH'),
      },
      { key: 'availableUnit', label: 'หน่วย', width: 90, align: 'center', sortable: false, render: (row) => row.unit || '-' },
      baseColumns[0],
      baseColumns[2],
      {
        key: 'currentUnitCost',
        label: 'ต้นทุน/ชิ้น',
        width: 120,
        align: 'center',
        sortable: false,
        render: (row) => `${Number(row.currentUnitCost ?? 0).toLocaleString('th-TH', {
          maximumFractionDigits: 2,
          minimumFractionDigits: 2,
        })} บาท`,
      },
    ]
  }, [handleRemoveSelectedItem, handleSelectedItemChange, mode])

  useEffect(() => {
    let isMounted = true

    const loadFavorites = async () => {
      if (!employeeId) {
        return
      }

      try {
        const favorites = await getProductFavorites({
          employeeId,
          mode,
        })

        if (isMounted) {
          setFavoriteProductCodes(favorites.map((favorite) => favorite.productCode))
        }
      } catch {
        // Keep local favorites if the API is not ready yet.
      }
    }

    loadFavorites()

    return () => {
      isMounted = false
    }
  }, [employeeId, mode])

  const filteredItems = useMemo(() => {
    const keyword = searchText.trim().toLowerCase()

    return inventoryItems
      .map((item) => ({
        ...item,
        isFavorite: favoriteProductCodes.includes(item.code),
      }))
      .filter((item) => (category ? item.category === category : true))
      .filter((item) => (stockStatus ? getStockStatusValue(item) === stockStatus : true))
      .filter((item) => (favoriteOnly ? item.isFavorite : true))
      .filter((item) =>
        keyword
          ? [item.code, item.name, item.barcode, item.category]
              .some((value) => String(value ?? '').toLowerCase().includes(keyword))
          : true,
      )
      .sort((firstItem, secondItem) => Number(secondItem.isFavorite) - Number(firstItem.isFavorite))
  }, [category, favoriteOnly, favoriteProductCodes, inventoryItems, searchText, stockStatus])

  const canSubmit =
    !isSavingReceive && selectedItems.length > 0
    && (mode !== 'issue' || selectedItems.length <= MAX_ISSUE_ITEMS_PER_REQUEST)
    && selectedItems.every((item) => toPositiveNumber(item.requestQty) > 0)
    && (mode !== 'issue' || issueDepartment.trim())
    && (mode !== 'issue' || requesterEmployeeId.trim())
    && (mode !== 'issue' || requesterName.trim())
    && (mode !== 'issue' || !isIssueUrgent || issueUrgentRemark.trim())
    && (mode !== 'receive' || Boolean(receiveSupplierId))
    && (mode !== 'receive' || (Boolean(receiveDate) && receiveDate <= getThailandTodayInputValue()))
    && (mode === 'issue'
      || selectedItems.every(
        (item) =>
          toPositiveNumber(item.requestQty) > 0
          && toPositiveNumber(item.conversionQty) > 0
          && item.unitCost !== ''
          && item.unitCost !== null
          && item.unitCost !== undefined,
      ))

  const handleToggleItem = useCallback((item) => {
    if (mode !== 'receive' && item.pendingOpeningQty > 0) {
      Swal.fire('ยังเบิกไม่ได้', `สินค้านี้มียอดรอต้นทุน ${item.pendingOpeningQty} ${item.issueUnit} กรุณายืนยันต้นทุนยอดยกมาก่อน`, 'warning')
      return
    }
    if (mode === 'receive') {
      handleOpenReceiveDialog(item)
      return
    }

    const selectedItems = useInventoryDraftStore.getState().selectedItemsByMode[mode] ?? []
    const isAlreadySelected = selectedItems.some((selected) => selected.id === item.id)
    if (!isAlreadySelected && selectedItems.length >= MAX_ISSUE_ITEMS_PER_REQUEST) {
      Swal.fire(
        'ครบจำนวนรายการแล้ว',
        `ใบเบิกหนึ่งใบเลือกได้ไม่เกิน ${MAX_ISSUE_ITEMS_PER_REQUEST} รายการสินค้า`,
        'warning',
      )
      return
    }

    setSelectedItems((current) =>
      {
        if (current.some((selected) => selected.id === item.id)) {
          return current.filter((selected) => selected.id !== item.id)
        }

        return [createSelectedItem(item), ...current]
      },
    )
  }, [mode, handleOpenReceiveDialog, setSelectedItems, createSelectedItem])

  const handleSaveScanQueue = () => {
    const scanCode = normalizeBarcodeInput(scanText).trim()

    if (!scanCode) {
      return
    }

    const matchedItem = inventoryItems.find((item) =>
      [item.code, item.barcode].some(
        (value) => String(value ?? '').toUpperCase() === scanCode.toUpperCase(),
      ),
    )

    if (matchedItem) {
      if (mode === 'receive') {
        handleOpenReceiveDialog(matchedItem)
        setScanText('')
        return
      }

      const isAlreadySelected = selectedItems.some((item) => item.id === matchedItem.id)
      if (!isAlreadySelected && selectedItems.length >= MAX_ISSUE_ITEMS_PER_REQUEST) {
        Swal.fire(
          'ครบจำนวนรายการแล้ว',
          `ใบเบิกหนึ่งใบเลือกได้ไม่เกิน ${MAX_ISSUE_ITEMS_PER_REQUEST} รายการสินค้า`,
          'warning',
        )
        setScanText('')
        return
      }

      setSelectedItems((current) => {
        const existingItem = current.find((item) => item.id === matchedItem.id)

        if (!existingItem) {
          return [createSelectedItem(matchedItem), ...current]
        }

        return current.map((item) =>
          item.id === matchedItem.id
            ? {
                ...item,
                requestQty: toPositiveNumber(item.requestQty) + toPositiveNumber(matchedItem.requestQty || 1),
              }
            : item,
        )
      })
      setMatchedProduct({
        ...matchedItem,
        isFavorite: favoriteProductCodes.includes(matchedItem.code),
      })
    } else if (mode === 'receive') {
      setPendingNewProductScan(scanCode)
    } else {
      setMissingIssueCode(scanCode)
    }

    setScanText('')
  }

  const handleScanKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      handleSaveScanQueue()
    }
  }

  const handleToggleFavorite = useCallback(async (event, item) => {
    event.stopPropagation()

    const productCode = item.code
    const nextIsFavorite = !favoriteProductCodes.includes(productCode)

    setFavoriteProductCodes((current) =>
      nextIsFavorite
        ? [...new Set([productCode, ...current])]
        : current.filter((code) => code !== productCode),
    )

    if (!employeeId) {
      return
    }

    try {
      await saveProductFavorite({
        employeeId,
        isFavorite: nextIsFavorite,
        mode,
        productCode,
      })
    } catch {
      setFavoriteProductCodes((current) =>
        nextIsFavorite
          ? current.filter((code) => code !== productCode)
          : [...new Set([productCode, ...current])],
      )
    }
  }, [favoriteProductCodes, employeeId, mode])

  const productFormErrors = {
    barcode: Boolean(existingProductByBarcode),
    category: !productForm.category.trim(),
    code: !productForm.code.trim() || Boolean(existingProductByCode),
    conversionQty: toPositiveNumber(productForm.conversionQty) <= 0,
    costLot: !productForm.costLot.trim(),
    imageName: !productForm.imageName && !productForm.imageFile,
    issueUnit: !productForm.issueUnit.trim(),
    minQty: productForm.minQty === '' || productForm.minQty === null || productForm.minQty === undefined,
    name: !productForm.name.trim(),
    receiveUnit: !productForm.receiveUnit.trim(),
    requestQty: toPositiveNumber(productForm.requestQty) <= 0,
  }
  const canSaveNewProduct =
    !Object.values(productFormErrors).some(Boolean)
  const canOpenNewProductConfirm =
    canSaveNewProduct || (Boolean(existingDuplicateProduct) && !Object.entries(productFormErrors).some(([field, hasError]) => field !== duplicateProductField && hasError))

  const getProductFieldErrorProps = (field, helperText) => ({
    error:
      (isProductFormSubmitted && productFormErrors[field])
      || (field === duplicateProductField
        && Boolean(existingDuplicateProduct)
        && normalizeCompareText(duplicateProductCodeAlerted) === normalizeCompareText(productForm[field])),
    helperText:
      field === duplicateProductField
        && existingDuplicateProduct
        && normalizeCompareText(duplicateProductCodeAlerted) === normalizeCompareText(productForm[field])
        ? field === 'barcode'
          ? 'บาร์โค้ดนี้มีอยู่แล้วในระบบ'
          : 'รหัสสินค้านี้มีอยู่แล้วในระบบ'
        : isProductFormSubmitted && productFormErrors[field]
        ? field === 'barcode' && existingProductByBarcode
          ? 'บาร์โค้ดนี้มีอยู่แล้วในระบบ'
          : field === 'code' && existingProductByCode
            ? 'รหัสสินค้านี้มีอยู่แล้วในระบบ'
          : 'กรุณากรอกข้อมูลช่องนี้'
        : helperText,
  })

  const handleDuplicateProductCheck = (field, value = productForm[field]) => {
    const nextValue = normalizeBarcodeInput(value)
    const matchedDuplicateProduct = inventoryItems.find(
      (item) => normalizeCompareText(item[field]) === normalizeCompareText(nextValue),
    )

    if (
      nextValue.trim()
      && matchedDuplicateProduct
        && normalizeCompareText(duplicateProductCodeAlerted) !== normalizeCompareText(nextValue)
      ) {
        setDuplicateProductCodeAlerted(nextValue)
        setIsConfirmNewProductOpen(true)
      return true
    }

    if (!matchedDuplicateProduct) {
      setDuplicateProductCodeAlerted('')
    }

    return false
  }

  const handleProductFormChange = (field, value) => {
    const nextValue = field === 'code' || field === 'barcode'
      ? normalizeBarcodeInput(value)
      : field === 'requestQty' || field === 'bonusQty' || field === 'conversionQty' || field === 'minQty'
        ? normalizeWholeNumberInput(value)
        : field === 'costLot'
          ? normalizeDecimalNumberInput(value)
          : field === 'name' || field === 'category' || field === 'receiveUnit' || field === 'issueUnit'
            ? normalizePlainName(value)
            : value

    if (
      (field === 'code' || field === 'barcode')
      && normalizeCompareText(duplicateProductCodeAlerted) !== normalizeCompareText(nextValue)
    ) {
      setDuplicateProductCodeAlerted('')
    }

    setProductForm((current) => {
      const next = {
        ...current,
        [field]: nextValue,
      }

      if (
        (field === 'receiveUnit' || field === 'issueUnit')
        && shouldUseSameUnitConversion(next.receiveUnit, next.issueUnit)
      ) {
        next.conversionQty = '1'
      }

      return next
    })
  }

  const handleOpenNewProduct = (initialValue = '', initialField = '') => {
    const normalizedInitialValue = typeof initialValue === 'string' ? initialValue.trim() : ''

    setProductForm({
      ...defaultProductForm,
      barcode: initialField === 'barcode' ? normalizedInitialValue : '',
      code: initialField === 'code' ? normalizedInitialValue : '',
    })
    setIsProductFormSubmitted(false)
    setDuplicateProductCodeAlerted('')
    setIsProductDialogOpen(true)
  }

  const handleAttachProductImage = async (event) => {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    try {
      if (!productForm.code.trim()) {
        toast.error('กรุณาระบุรหัสสินค้าก่อนอัปโหลดรูป')
        return
      }
      if (!/\.(jpg|jpeg|png|webp)$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
        toast.error('เลือกรูป JPG, PNG หรือ WEBP ขนาดไม่เกิน 5 MB')
        return
      }
      const preview = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      // เก็บไฟล์ในหน่วยความจำ ยังไม่ส่งไปเซิร์ฟเวอร์จนกดบันทึกรับเข้า
      setProductForm((current) => ({ ...current, imageFile: file, imagePreview: preview }))
    } catch {
      toast.error('อ่านรูปไม่สำเร็จ กรุณาเลือกไฟล์ใหม่')
    } finally {
      event.target.value = ''
    }
  }

  const handleSaveNewProduct = async () => {
    if (!canSaveNewProduct) {
      setIsProductFormSubmitted(true)
      return
    }

    if (existingDuplicateProduct) {
      return
    }

    const newItem = {
      id: productForm.code.trim(),
      barcode: productForm.barcode.trim(),
      bonusQty: Number(productForm.bonusQty) || 0,
      category: productForm.category.trim(),
      code: productForm.code.trim(),
      conversionQty: productFormConversionQty || 1,
      costLot: productForm.costLot.trim(),
      imageName: productForm.imageName,
      imageFile: productForm.imageFile,
      imagePreview: productForm.imagePreview,
      isFavorite: false,
      issueUnit: productForm.issueUnit.trim(),
      minQty: Number(productForm.minQty) || 0,
      name: productForm.name.trim(),
      receiveHint:
        productForm.receiveHint.trim() ||
        `1 ${productForm.receiveUnit.trim()} = ${productFormConversionQty || 1} ${productForm.issueUnit.trim()}`,
      receiveUnit: productForm.receiveUnit.trim(),
      requestQty: Number(productForm.requestQty) || 1,
      stockQty: 0,
    }

    setSelectedItems((current) => [
      {
        ...newItem,
        requestQty: toPositiveNumber(newItem.requestQty) || 1,
        unit: newItem.receiveUnit,
        unitCost: newItem.costLot,
      },
      ...current.filter((item) => item.id !== newItem.id),
    ])

    setIsProductDialogOpen(false)
    setIsProductFormSubmitted(false)
    setDuplicateProductCodeAlerted('')
    setSearchText('')
    setCategory('')
    toast.success('เพิ่มเข้ารายการนำเข้าแล้ว กรุณากดบันทึกรับเข้าเพื่อยืนยัน')
  }

  const createTransactionPayload = (documentNo, createdAt) => ({
    createdAt: createdAt.toISOString(),
    // StockHeader.Department เก็บฝ่าย, StockHeader.Division เก็บแผนก
    department: mode === 'issue'
      ? issueDivision.trim()
      : '',
    division: mode === 'issue' ? issueDepartment.trim() : '',
    documentNo,
    poInvoiceNo: mode === 'receive' ? poInvoiceNo.trim() : '',
    vatRate: mode === 'receive' ? Number(receiveVatRate) : null,
    employeeId,
    employeeName,
    supplierId: mode === 'receive' && receiveSupplierId ? Number(receiveSupplierId) : null,
    items: selectedItems.map((item, index) => ({
      barcode: item.barcode ?? '',
      category: String(item.category ?? '').trim() || 'General',
      code: item.code ?? '',
      conversionQty: mode === 'receive' ? getDisplayConversionQty(item) : 1,
      costLot: mode === 'receive' ? String(item.unitCost ?? '') : String(item.costLot ?? ''),
      imageName: item.imageName ?? '',
      lineNo: index + 1,
      minQty: toPositiveNumber(item.minQty),
      productName: item.name ?? '',
      quantity: mode === 'receive' ? getReceiveStockQty(item) : toPositiveNumber(item.requestQty),
      receiveQuantity: mode === 'receive' ? toPositiveNumber(item.requestQty) : null,
      receiveUnit: mode === 'receive' ? (item.unit ?? '') : '',
      supplierId: mode === 'receive' && receiveSupplierId ? Number(receiveSupplierId) : null,
      stockQty: toPositiveNumber(item.stockQty),
      unit: mode === 'receive' ? (item.issueUnit ?? '') : (item.unit ?? ''),
    })),
  })

  const handleSubmitTransaction = async () => {
    if (mode === 'receive' && !validReceiveVat) {
      toast.error('กรุณากรอก VAT ระหว่าง 0 ถึง 100 และทศนิยมไม่เกิน 2 ตำแหน่ง')
      return
    }
    if (mode === 'receive' && receiveDate > getThailandTodayInputValue()) {
      toast.error('วันที่รับเข้าต้องไม่เกินวันนี้')
      return
    }
    if (mode === 'issue' && !issueRequestType) {
      await Swal.fire({
        title: 'กรุณาเลือกประเภทการเบิก',
        text: 'กรุณาเลือกเบิกปกติหรือเบิกด่วนก่อนส่งคำขอ',
        icon: 'warning',
        confirmButtonText: 'ตกลง',
        customClass: { container: 'stock-swal-container' },
      })
      return
    }

    if (!canSubmit) {
      return
    }

    setIsConfirmSaveOpen(false)

    const now = new Date()
    const documentPrefix = mode === 'receive' ? 'RC' : 'IS'
    const documentNo = `${documentPrefix}-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate(),
    ).padStart(2, '0')}-${String(now.getTime()).slice(-5)}`
    const totalQty = selectedItems.reduce(
      (total, item) => total + (mode === 'receive' ? getReceiveStockQty(item) : toPositiveNumber(item.requestQty)),
      0,
    )
    const transactionDate = mode === 'receive'
      ? new Date(`${receiveDate}T${getThailandTimeInputValue()}:00+07:00`)
      : now
    const transactionPayload = {
      ...createTransactionPayload(documentNo, transactionDate),
      status: 'สำเร็จ',
      totalItems: selectedItems.length,
      totalQty,
    }

    if (mode === 'receive') {
      setIsSavingReceive(true)
      try {
        await createStockReceive(transactionPayload, selectedItems.flatMap((item, index) =>
          item.imageFile ? [{ index, file: item.imageFile }] : []))
        setSelectedItems([])
        setPoInvoiceNo('')
        setReceiveDate(getThailandTodayInputValue())
        setReceiveSupplierId('')
        await loadInventoryItems()
        toast.dismiss()
        await Swal.fire({
          title: 'สำเร็จ',
          text: 'บันทึกรับเข้าสำเร็จ',
          icon: 'success',
          customClass: {
            container: 'stock-swal-container',
          },
          confirmButtonText: 'ตกลง',
        })
      } catch (error) {
        await Swal.fire({
          title: 'ไม่สำเร็จ',
          text: `${getStockReceiveError(error)} รายการที่กรอกยังอยู่ในหน้าจอ`,
          icon: 'error',
          customClass: {
            container: 'stock-swal-container',
          },
          confirmButtonText: 'ตกลง',
        })
      } finally {
        setIsSavingReceive(false)
      }

      return
    }

    try {
      const safeRequesterName = requesterName.trim()

      if (!safeRequesterName) {
        toast.error('กรุณากรอกชื่อผู้ขอเบิก')
        return
      }

      await savePendingDepartment()

      const savedRequest = await createRequisition({
        department: issueDivision.trim(),
        division: issueDepartment.trim(),
        employeeId: Number(requesterEmployeeId),
        isUrgent: isIssueUrgent,
        isHousekeeping: isHousekeepingEligible(issueDivision, issueDepartment, requesterUnitRef) && isHousekeeping,
        requesterName: safeRequesterName,
        unitName: requesterUnitName,
        unitRef: requesterUnitRef,
        remark: '',
        urgentRemark: isIssueUrgent ? issueUrgentRemark.trim() : '',
        items: transactionPayload.items.map((item) => ({
          barcode: item.barcode,
          category: item.category,
          code: item.code,
          lineNo: item.lineNo,
          productName: item.productName,
          quantity: item.quantity,
          unit: item.unit,
        })),
      })

      setSelectedItems([])
      setDepartmentCodeText('')
      setIssueDepartment('')
      setIssueDivision('')
      setIssueDepartmentCode('')
      setRequesterName('')
      setRequesterUnitName('')
      setRequesterUnitRef('')
      setRequesterEmployeeId('')
      setPendingDepartmentToCreate('')
      setIssueRequestType('')
      setIsHousekeeping(null)
      setIssueUrgentRemark('')
      setIssueUrgentTouched(false)
      await loadInventoryItems()
      toast.dismiss()
      await Swal.fire({
        title: 'สำเร็จ',
        text: `ส่งคำขอเบิก ${savedRequest.requestNo ?? ''} เรียบร้อยแล้ว`,
        icon: 'success',
        customClass: {
          container: 'stock-swal-container',
        },
        confirmButtonText: 'ตกลง',
      })
      navigate('/approvals')
    } catch {
      await Swal.fire({
        title: 'ไม่สำเร็จ',
        text: 'ส่งคำขอเบิกไม่สำเร็จ กรุณาตรวจสอบ Backend API',
        icon: 'error',
        customClass: {
          container: 'stock-swal-container',
        },
        confirmButtonText: 'ตกลง',
      })
      setSelectedItems([])
      setDepartmentCodeText('')
      setIssueDepartment('')
      setIssueDepartmentCode('')
      navigate(`/history?documentNo=${encodeURIComponent(documentNo)}`)
    }
  }

  const handleCreateSupplier = async () => {
    const normalizedName = normalizePlainName(supplierName)

    if (!normalizedName) {
      toast.error('กรุณาระบุชื่อซัพพลาย')
      return
    }

    setIsSavingSupplier(true)

    try {
      const createdSupplier = await createSupplier({
        supplierName: normalizedName,
        accountId: supplierAccountId.trim(),
        shortName: supplierShortName.trim(),
        accountName: normalizedName,
        address: supplierAddress.trim(),
      })
      await loadSuppliers()
      setSupplierName('')
      setSupplierAccountId('')
      setSupplierShortName('')
      setSupplierAddress('')
      setIsSupplierDialogOpen(false)
      toast.success('เพิ่มซัพพลายสำเร็จ')
    } catch (error) {
      toast.error(error?.response?.data ?? 'เพิ่มซัพพลายไม่สำเร็จ')
    } finally {
      setIsSavingSupplier(false)
    }
  }

  const handleSupplierStatusChange = async (supplier) => {
    const nextStatus = Number(supplier.supplierStatus ?? 1) === 1 ? 0 : 1
    const actionLabel = nextStatus === 0 ? 'ยกเลิกซัพพลาย' : 'เปิดใช้งานซัพพลาย'

    const result = await Swal.fire({
      title: actionLabel,
      text: nextStatus === 0
        ? `ซัพพลาย “${supplier.supplierName}” จะไม่ปรากฏในรายการเลือกตอนรับสินค้าใหม่ แต่ประวัติเดิมจะยังอยู่`
        : `ต้องการเปิดใช้งานซัพพลาย “${supplier.supplierName}” อีกครั้งหรือไม่`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'ยืนยัน',
      cancelButtonText: 'ยกเลิก',
      customClass: { container: 'stock-swal-container' },
    })

    if (!result.isConfirmed) return

    setUpdatingSupplierId(supplier.supplierId)
    try {
      await updateSupplierStatus(supplier.supplierId, nextStatus)
      await loadSuppliers()
      toast.success(nextStatus === 0 ? 'ยกเลิกซัพพลายแล้ว' : 'เปิดใช้งานซัพพลายแล้ว')
    } catch (error) {
      toast.error(error?.response?.data ?? 'บันทึกสถานะซัพพลายไม่สำเร็จ')
    } finally {
      setUpdatingSupplierId(null)
    }
  }

  const handleOpenSupplierEdit = (supplier) => {
    setEditingSupplier(supplier)
    setEditingSupplierName(supplier.accountName || supplier.supplierName || '')
    setEditingSupplierAccountId(supplier.accountId ?? '')
    setEditingSupplierShortName(supplier.shortName ?? '')
    setEditingSupplierAddress(supplier.address ?? '')
  }

  const handleUpdateSupplier = async () => {
    const normalizedName = normalizePlainName(editingSupplierName)
    if (!editingSupplier || !normalizedName) {
      toast.error('กรุณาระบุชื่อซัพพลาย')
      return
    }

    setIsSavingSupplier(true)
    try {
      await updateSupplier(editingSupplier.supplierId, {
        supplierName: normalizedName,
        accountId: editingSupplierAccountId.trim(),
        shortName: editingSupplierShortName.trim(),
        accountName: normalizedName,
        address: editingSupplierAddress.trim(),
      })
      await loadSuppliers()
      setEditingSupplier(null)
      toast.success('แก้ไขซัพพลายสำเร็จ')
    } catch (error) {
      toast.error(error?.response?.data ?? 'แก้ไขซัพพลายไม่สำเร็จ')
    } finally {
      setIsSavingSupplier(false)
    }
  }

  return (
    <>
    <Box className="inventory-workspace">
      <Box className="inventory-workspace__header">
        <Box>
          <Typography className="inventory-workspace__title">
            {config.title}
          </Typography>
          <Typography className="inventory-workspace__subtitle">
            {config.subtitle}
          </Typography>
        </Box>
      </Box>

      {loadError ? <Alert severity="error">{loadError}</Alert> : null}

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Stack spacing={2}>
            <Card className="inventory-workspace__toolbar-card" elevation={0}>
              <CardContent sx={{ p: 2 }}>
                {mode === 'issue' ? (
                  <TextField
                    autoFocus
                    fullWidth
                    placeholder={config.scanPlaceholder}
                    size="small"
                    value={scanText}
                    onChange={(event) => setScanText(normalizeBarcodeInput(event.target.value))}
                    onKeyDown={handleScanKeyDown}
                    slotProps={{
                      input: {
                        startAdornment: (
                          <InputAdornment position="start">
                            <Barcode color="#64748b" size={18} />
                          </InputAdornment>
                        ),
                      },
                    }}
                  />
                ) : (
                  <>
                  <Grid container spacing={1.5}>
                    <Grid size={{ xs: 12, md: 10 }}>
                      <TextField
                        autoFocus
                        fullWidth
                        placeholder={config.scanPlaceholder}
                        size="small"
                        value={scanText}
                        onChange={(event) => setScanText(normalizeBarcodeInput(event.target.value))}
                        onKeyDown={handleScanKeyDown}
                        slotProps={{
                          input: {
                            startAdornment: (
                              <InputAdornment position="start">
                                <Barcode color="#64748b" size={18} />
                              </InputAdornment>
                            ),
                          },
                        }}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 2 }}>
                      <Button
                        fullWidth
                        startIcon={<Plus size={18} />}
                        sx={{ minHeight: 40, fontWeight: 700 }}
                        variant="contained"
                        onClick={handleOpenNewProduct}
                      >
                        เพิ่ม
                      </Button>
                    </Grid>
                  </Grid>
                  </>
                )}
                <Stack
                  className="inventory-workspace__scan-actions"
                  direction="row"
                  spacing={1}
                >
                  <Typography className="inventory-workspace__scan-help">
                    ยิง QR/Barcode แล้วกด Enter ระบบจะแสดงรายละเอียดสินค้าทันที
                  </Typography>
                  <Button
                    disabled={!scanText.trim()}
                    startIcon={<Barcode size={17} />}
                    sx={{ fontWeight: 800, minHeight: 36 }}
                    variant="outlined"
                    onClick={handleSaveScanQueue}
                  >
                    ตรวจสอบสินค้า
                  </Button>
                </Stack>
              </CardContent>
            </Card>

            <Card className="inventory-workspace__toolbar-card" elevation={0}>
              <CardContent sx={{ p: 2 }}>
                <Grid container spacing={1.25} alignItems="center">
                  <Grid size={{ xs: 12, md: 4 }}>
                    <TextField
                      fullWidth
                      placeholder="ค้นหาสินค้า / บาร์โค้ด / รหัสสินค้า"
                      size="small"
                      value={searchText}
                      onChange={(event) => setSearchText(event.target.value)}
                      slotProps={{
                        input: {
                          startAdornment: (
                            <InputAdornment position="start">
                              <Search color="#64748b" size={18} />
                            </InputAdornment>
                          ),
                        },
                      }}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, md: 2 }}>
                    <TextField
                      fullWidth
                      select
                      label="หมวดหมู่"
                      size="small"
                      value={category}
                      onChange={(event) => { setCategory(event.target.value); setCategorySearchText('') }}
                    >
                      <MenuItem value="">ทั้งหมด</MenuItem>
                      <MenuItem disableRipple sx={{ cursor: 'default', py: 0.75 }} onKeyDown={(event) => event.stopPropagation()}>
                        <TextField autoFocus fullWidth placeholder="ค้นหาหมวดหมู่" size="small" value={categorySearchText} onChange={(event) => setCategorySearchText(event.target.value)} onClick={(event) => event.stopPropagation()} />
                      </MenuItem>
                      {categories.filter((item) => item.toLowerCase().includes(categorySearchText.trim().toLowerCase())).map((item) => (
                        <MenuItem key={item} value={item}>
                          {item}
                        </MenuItem>
                      ))}
                    </TextField>
                  </Grid>
                  <Grid size={{ xs: 6, md: 2 }}>
                    <TextField
                      fullWidth
                      select
                      label="สถานะ"
                      size="small"
                      value={stockStatus}
                      onChange={(event) => setStockStatus(event.target.value)}
                    >
                      <MenuItem value="">ทั้งหมด</MenuItem>
                      {stockStatusOptions.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  </Grid>
                  {mode === 'receive' ? (
                    <Grid size={{ xs: 6, md: 2 }}>
                      <TextField
                        fullWidth
                        select
                        label="ซัพพลาย"
                        size="small"
                        value={supplierFilter}
                        onChange={(event) => { setSupplierFilter(event.target.value); setSupplierSearchText('') }}
                      >
                        <MenuItem value="">ทั้งหมด</MenuItem>
                        <MenuItem disableRipple sx={{ cursor: 'default', py: 0.75 }} onKeyDown={(event) => event.stopPropagation()}>
                          <TextField autoFocus fullWidth placeholder="ค้นหาซัพพลาย" size="small" value={supplierSearchText} onChange={(event) => setSupplierSearchText(event.target.value)} onClick={(event) => event.stopPropagation()} />
                        </MenuItem>
                        {suppliers.filter((supplier) => `${supplier.accountId ?? ''} ${supplier.supplierName ?? ''}`.toLowerCase().includes(supplierSearchText.trim().toLowerCase())).map((supplier) => (
                          <MenuItem key={supplier.supplierId} value={String(supplier.supplierId)}>
                            {supplier.supplierName}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>
                  ) : null}
                  <Grid size={{ xs: 6, md: 1.5 }}>
                    <FormControlLabel
                      sx={{ m: 0, minHeight: 40, whiteSpace: 'nowrap' }}
                      control={
                        <Checkbox
                          checked={favoriteOnly}
                          icon={<Star size={18} />}
                          checkedIcon={<Star fill="#f59e0b" size={18} />}
                          onChange={(event) => setFavoriteOnly(event.target.checked)}
                        />
                      }
                      label="โปรด"
                    />
                  </Grid>
                </Grid>
              </CardContent>
            </Card>

            <Box className="inventory-workspace__product-area">
              <Box className="inventory-workspace__product-grid">
                <InventoryProductCards filteredItems={filteredItems} selectedItems={selectedItems} mode={mode} handleToggleItem={handleToggleItem} handleToggleFavorite={handleToggleFavorite} />
              </Box>
            </Box>
          </Stack>
        </Grid>

        <Grid className={`inventory-workspace__side-column${mode === 'receive' ? ' inventory-workspace__side-column--receive' : ''}`} size={{ xs: 12, lg: 5 }}>
          <Stack className="inventory-workspace__side-stack" spacing={2}>
            <Card className="inventory-workspace__panel-card" elevation={0} sx={{ overflow: 'visible' }}>
              <CardContent className="inventory-workspace__side-content" sx={{ p: 2 }}>
                <Stack className="inventory-workspace__side-body" spacing={1.5}>
                  <Stack className="inventory-workspace__selected-header" direction="row">
                    <Typography sx={{ color: '#111827', fontSize: 15, fontWeight: 800 }}>
                      {config.sideTitle}
                    </Typography>
                    <Chip label={mode === 'issue' ? `${selectedItems.length}/${MAX_ISSUE_ITEMS_PER_REQUEST} รายการ` : `${selectedItems.length} รายการ`} size="small" />
                  </Stack>

                  {mode === 'issue' ? (
                    <Box
                      className="inventory-workspace__issue-type-card"
                      sx={{
                        bgcolor: issueRequestType === 'urgent' ? '#fff7ed' : '#f8fafc',
                        border: `1px solid ${issueRequestType === 'urgent' ? '#fed7aa' : '#dbe4f0'}`,
                        borderRadius: 2,
                        p: 1.25,
                      }}
                    >
                      <Typography className="inventory-workspace__issue-type-title" sx={{ color: '#0f172a', fontSize: 14, fontWeight: 900 }}>ประเภทการเบิก *</Typography>
                      <RadioGroup
                        row
                        value={issueRequestType}
                        onChange={(event) => {
                          const nextType = event.target.value
                          setIssueRequestType(nextType)
                          setIssueUrgentTouched(false)
                          if (nextType !== 'urgent') setIssueUrgentRemark('')
                        }}
                      >
                        <FormControlLabel control={<Radio size="small" />} label="เบิกปกติ" value="normal" />
                        <FormControlLabel control={<Radio color="error" size="small" />} label="เบิกด่วน" value="urgent" />
                      </RadioGroup>
                      <Typography sx={{ color: '#64748b', fontSize: 12, mb: isIssueUrgent ? 1 : 0 }}>
                        เลือกเบิกด่วนเฉพาะกรณีที่ต้องการให้จัดของก่อนรายการทั่วไป
                      </Typography>
                      {isHousekeepingEligible(issueDivision, issueDepartment, requesterUnitRef) ? (
                        <Box sx={{ mt: 1 }}>
                          <Typography sx={{ fontWeight: 900 }}>ประเภทงานสำหรับรายงาน *</Typography>
                          <RadioGroup row value={isHousekeeping === null ? '' : isHousekeeping ? 'housekeeping' : 'normal'} onChange={(event) => setIsHousekeeping(event.target.value === 'housekeeping')}>
                            <FormControlLabel control={<Radio size="small" />} label="งานปกติ" value="normal" />
                            <FormControlLabel control={<Radio size="small" />} label="งานบ้าน" value="housekeeping" />
                          </RadioGroup>
                        </Box>
                      ) : null}
                      {isIssueUrgent ? (
                        <TextField
                          error={issueUrgentTouched && !issueUrgentRemark.trim()}
                          fullWidth
                          helperText={issueUrgentTouched && !issueUrgentRemark.trim() ? 'กรุณาระบุเหตุผลเบิกด่วน' : 'เหตุผลนี้จะแสดงในรายการคำขอ'}
                          label="เหตุผลเบิกด่วน *"
                          minRows={2}
                          multiline
                          size="small"
                          value={issueUrgentRemark}
                          onBlur={() => setIssueUrgentTouched(true)}
                          onChange={(event) => setIssueUrgentRemark(event.target.value)}
                        />
                      ) : null}
                    </Box>
                  ) : null}

                  {mode === 'receive' ? (
                    <Grid container spacing={1.25}>
                      <Grid size={{ xs: 12, sm: 3 }}>
                        <TextField
                          fullWidth
                          label={config.documentLabel}
                          size="small"
                          value={poInvoiceNo}
                          onChange={(event) => setPoInvoiceNo(event.target.value)}
                          inputProps={{ maxLength: 100 }}
                          helperText="เลขที่ Invoice สำหรับรายการรับเข้าชุดนี้"
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 4 }}>
                        <TextField
                          fullWidth
                          required
                          select
                          label="ซัพพลายของรายการนำเข้า"
                          size="small"
                          value={receiveSupplierId}
                          onChange={(event) => { setReceiveSupplierId(event.target.value); setSupplierSearchText('') }}
                          helperText="เลือกครั้งเดียว ใช้กับสินค้าทุกรายการในชุดนี้"
                        >
                          <MenuItem value="">เลือกซัพพลาย</MenuItem>
                          <MenuItem disableRipple disableTouchRipple sx={{ cursor: 'default', py: 0.75 }} onKeyDown={(event) => event.stopPropagation()}>
                            <TextField autoFocus fullWidth placeholder="ค้นหารหัสหรือชื่อซัพพลาย" size="small" value={supplierSearchText} onChange={(event) => setSupplierSearchText(event.target.value)} onClick={(event) => event.stopPropagation()} />
                          </MenuItem>
                          {suppliers.filter((supplier) => `${supplier.accountId ?? ''} ${supplier.supplierName ?? ''}`.toLowerCase().includes(supplierSearchText.trim().toLowerCase())).map((supplier) => (
                            <MenuItem key={supplier.supplierId} value={String(supplier.supplierId)}>
                              {supplier.supplierName}
                            </MenuItem>
                          ))}
                        </TextField>
                      </Grid>
                      <Grid size={{ xs: 12, sm: 3 }}>
                        <DateInputField
                          fullWidth
                          required
                          label="วันที่รับเข้า"
                          size="small"
                          value={receiveDate}
                          max={getThailandTodayInputValue()}
                          error={receiveDate > getThailandTodayInputValue()}
                          onChange={setReceiveDate}
                          helperText={receiveDate > getThailandTodayInputValue()
                            ? 'วันที่รับเข้าต้องไม่เกินวันนี้'
                            : 'เลือกวันที่รับเข้าได้ถึงวันนี้'}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 2 }}>
                        <TextField
                          disabled
                          fullWidth
                          label="เวลา"
                          size="small"
                          value={getThailandTimeInputValue()}
                          helperText="บันทึกเวลาปัจจุบัน"
                        />
                      </Grid>
                    </Grid>
                  ) : null}


                  {mode === 'receive' ? (
                    <Stack className="inventory-workspace__receive-summary-list" spacing={1}>
                      {selectedItems.length === 0 ? (
                        <Box className="inventory-workspace__receive-empty">
                          เลือกสินค้าแล้วกรอกข้อมูลรับเข้าใน popup
                        </Box>
                      ) : (
                        selectedItems.map((item) => (
                          <Box className="inventory-workspace__receive-summary-item" key={item.id}>
                            <Stack spacing={0.75}>
                              <Stack alignItems="flex-start" direction="row" justifyContent="space-between" spacing={1}>
                                <Stack alignItems="center" direction="row" spacing={1.25} sx={{ minWidth: 0 }}>
                                  <Box className="inventory-workspace__receive-summary-image">
                                    {item.imagePreview || getImageUrl(item.imageName) ? (
                                      <Box
                                        alt={item.name}
                                        className="inventory-workspace__receive-summary-photo"
                                        component="img"
                                        src={item.imagePreview || getImageUrl(item.imageName)}
                                      />
                                    ) : (
                                      <Camera color="#94a3b8" size={22} />
                                    )}
                                  </Box>
                                  <Box sx={{ minWidth: 0 }}>
                                    <Typography sx={{ color: '#0f172a', fontSize: 13, fontWeight: 900 }}>
                                      {item.name}
                                    </Typography>
                                    <Typography sx={{ color: '#64748b', fontSize: 12 }}>
                                      {item.code}
                                    </Typography>
                                  </Box>
                                </Stack>
                                <Stack direction="row" spacing={0.25}>
                                  <IconButton size="small" onClick={() => setReceiveDraftItem({ ...item })}>
                                    <Pencil size={16} />
                                  </IconButton>
                                  <IconButton color="error" size="small" onClick={(event) => handleRemoveSelectedItem(event, item.id)}>
                                    <Trash2 size={16} />
                                  </IconButton>
                                </Stack>
                              </Stack>

                              <Grid container spacing={1}>
                                <Grid size={{ xs: 12, sm: 6 }}>
                                  <Typography sx={{ color: '#64748b', fontSize: 11 }}>รับเข้า</Typography>
                                  <Typography sx={{ color: '#0f172a', fontSize: 13, fontWeight: 800 }}>
                                    {Number(item.requestQty ?? 0).toLocaleString('th-TH')} {item.unit}
                                  </Typography>
                                </Grid>
                                <Grid size={{ xs: 12, sm: 6 }}>
                                  <Typography sx={{ color: '#64748b', fontSize: 11 }}>เพิ่มสต๊อก</Typography>
                                  <Typography sx={{ color: '#0f172a', fontSize: 13, fontWeight: 800 }}>
                                    {getReceiveStockQty(item).toLocaleString('th-TH')} {item.issueUnit}
                                  </Typography>
                                </Grid>
                                <Grid size={{ xs: 12, sm: 6 }}>
                                  <Typography sx={{ color: '#64748b', fontSize: 11 }}>ราคาซื้อ</Typography>
                                  <Typography sx={{ color: '#0f172a', fontSize: 13, fontWeight: 800 }}>
                                    {Number(item.unitCost ?? 0).toLocaleString('th-TH')}
                                  </Typography>
                                </Grid>
                                <Grid size={{ xs: 12, sm: 6 }}>
                                  <Typography sx={{ color: '#64748b', fontSize: 11 }}>แปลงหน่วย</Typography>
                                  <Typography sx={{ color: '#0f172a', fontSize: 13, fontWeight: 800 }}>
                                    1 {item.unit} = {
                                      getDisplayConversionQty(item).toLocaleString('th-TH')
                                    } {item.issueUnit}
                                  </Typography>
                                </Grid>
                              </Grid>
                            </Stack>
                          </Box>
                        ))
                      )}
                    </Stack>
                  ) : (
                    <SelectedIssueTable
                      columns={selectedTableColumns}
                      initialRowsPerPage={25}
                      maxHeight={420}
                      noDataText={config.emptyText}
                      rowKey="id"
                      rows={selectedItems}
                      rowsPerPageOptions={ISSUE_PAGE_SIZES}
                      showColumnFilters={false}
                    />
                  )}

                  {mode === 'receive' ? null : (
                    <Stack spacing={1.25}>
                      <Grid container spacing={1.25}>
                        <Grid size={{ xs: 12, sm: 5 }}>
                          <TextField
                            fullWidth
                            required
                            helperText="กรอกรหัสแล้วตรวจชื่อจากฐานข้อมูล Login User"
                            label="รหัสพนักงาน"
                            size="small"
                            value={requesterEmployeeId}
                            onBlur={handleRequesterEmployeeIdBlur}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault()
                                handleRequesterEmployeeIdBlur()
                              }
                            }}
                            onChange={(event) => {
                              const nextEmployeeId = normalizeEmployeeNumericId(event.target.value)
                              setRequesterEmployeeId(nextEmployeeId)

                              if (!nextEmployeeId) {
                                setRequesterName('')
                                setRequesterUnitName('')
                                setRequesterUnitRef('')
                                setDepartmentCodeText('')
                                setDepartmentSearchText('')
                                setIssueDepartment('')
                                setIssueDivision('')
                                setIssueDepartmentCode('')
                              }
                            }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 7 }}>
                          <TextField
                            fullWidth
                            required
                            helperText="ตัดช่องว่างเฉพาะต้น–ท้ายก่อนบันทึก"
                            disabled
                            label="ผู้ขอเบิก"
                            size="small"
                            value={requesterName}
                          />
                        </Grid>
                      </Grid>
                      <Grid container spacing={1.25}>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            disabled
                            fullWidth
                            required
                            select
                            label="เลือกแผนก"
                            size="small"
                            value={issueDepartmentCode}
                            onChange={(event) => handleDepartmentSelect(event.target.value)}
                            slotProps={{
                              inputLabel: {
                                shrink: true,
                              },
                              select: {
                                displayEmpty: true,
                                open: isDepartmentSelectOpen,
                                onClose: () => {
                                  setIsDepartmentSelectOpen(false)
                                  setDepartmentSearchText('')
                                },
                                onOpen: () => setIsDepartmentSelectOpen(true),
                                renderValue: (selected) => {
                                  if (!selected) {
                                    return <Box component="span" sx={{ color: '#94a3b8' }}>เลือกแผนก</Box>
                                  }

                                  const department = departmentOptions.find((item) => item.code === selected)
                                  return department?.name ?? selected
                                },
                              },
                            }}
                          >
                            <MenuItem
                              disableRipple
                              value={departmentSearchOptionValue}
                              onClick={(event) => event.stopPropagation()}
                              onKeyDown={(event) => event.stopPropagation()}
                            >
                              <TextField
                                autoFocus
                                fullWidth
                                placeholder="ค้นหาแผนก"
                                size="small"
                                value={departmentSearchText}
                                onChange={(event) => setDepartmentSearchText(event.target.value)}
                                onClick={(event) => event.stopPropagation()}
                                onKeyDown={(event) => event.stopPropagation()}
                                slotProps={{
                                  input: {
                                    startAdornment: (
                                      <InputAdornment position="start">
                                        <Search color="#64748b" size={16} />
                                      </InputAdornment>
                                    ),
                                  },
                                }}
                              />
                            </MenuItem>
                            <MenuItem value="">เลือกแผนก</MenuItem>
                            {filteredDepartmentOptions.length === 0 ? (
                              <MenuItem disabled>ไม่พบแผนก</MenuItem>
                            ) : (
                              filteredDepartmentOptions.map((department) => (
                                <MenuItem key={department.id || department.code} value={department.code}>
                                  {department.name}
                                </MenuItem>
                              ))
                            )}
                          </TextField>
                        </Grid>
                        <Grid size={{ xs: 12, sm: 4 }}>
                          <TextField
                            disabled
                            fullWidth
                            select
                            label="ฝ่าย"
                            size="small"
                            value={issueDivision}
                          >
                            <MenuItem value="">เลือกฝ่าย</MenuItem>
                            {[...new Set([issueDivision, ...divisionOptions].filter(Boolean))].map((division) => (
                              <MenuItem key={division} value={division}>{division}</MenuItem>
                            ))}
                          </TextField>
                        </Grid>
                      </Grid>
                      <TextField
                        disabled
                        fullWidth
                        helperText={requesterUnitRef ? `รหัสหน่วยงาน: ${requesterUnitRef}` : 'ระบบเลือกจากข้อมูลพนักงาน'}
                        label="หน่วยงาน"
                        size="small"
                        value={requesterUnitName}
                        slotProps={{
                          input: {
                            readOnly: true,
                          },
                        }}
                      />
                      <TextField
                        disabled
                        fullWidth
                        required
                        helperText={issueDepartment ? `Code: ${issueDepartmentCode}` : 'ระบบเลือกจากข้อมูลพนักงาน'}
                        label="ชื่อแผนกที่เลือก"
                        size="small"
                        value={issueDepartment}
                        slotProps={{
                          input: {
                            readOnly: true,
                          },
                        }}
                      />
                    </Stack>
                  )}

                  {mode === 'receive' && (
                    <Stack spacing={1}>
                      <TextField
                        label="VAT (%)"
                        type="number"
                        size="small"
                        value={receiveVatRate}
                        onChange={(event) => setReceiveVatRate(event.target.value)}
                        error={!validReceiveVat}
                        helperText={!validReceiveVat ? 'กรอก 0–100 ทศนิยมไม่เกิน 2 ตำแหน่ง' : 'อัตรา VAT สำหรับใบรับเข้านี้'}
                        slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 } }}
                      />
                      <Typography>ราคารวมก่อน VAT: <strong>{money(receiveSubtotal)} บาท</strong></Typography>
                      <Typography>VAT: <strong>{money(receiveVat)} บาท</strong></Typography>
                      <Typography>ราคารวม VAT: <strong>{money(receiveSubtotal + receiveVat)} บาท</strong></Typography>
                    </Stack>
                  )}
                  <Alert severity={mode === 'issue' ? 'info' : 'warning'}>
                    {mode === 'issue'
                      ? 'ต้นทุนของใบเบิกคำนวณจากล็อต FIFO ที่ตัดจริงหลังยืนยันรายการ'
                      : 'กรอกราคาซื้อรวมของแต่ละรายการ ต้นทุน FIFO จะคำนวณจากจำนวนรวมของแถม'}
                  </Alert>

                  <Button
                    disabled={!canSubmit || (mode === 'receive' && !validReceiveVat)}
                    startIcon={<CheckSquare size={18} />}
                    sx={{ minHeight: 44, fontWeight: 800 }}
                    variant="contained"
                    onClick={() => {
                      if (mode === 'issue' && !issueRequestType) {
                        Swal.fire({
                          title: 'กรุณาเลือกประเภทการเบิก',
                          text: 'กรุณาเลือกเบิกปกติหรือเบิกด่วนก่อนส่งคำขอ',
                          icon: 'warning',
                          confirmButtonText: 'ตกลง',
                          customClass: { container: 'stock-swal-container' },
                        })
                        return
                      }

                      if (mode === 'issue' && isHousekeepingEligible(issueDivision, issueDepartment, requesterUnitRef) && isHousekeeping === null) {
                        Swal.fire({ title: 'กรุณาเลือกประเภทงาน', text: 'กรุณาเลือกงานปกติหรืองานบ้านก่อนส่งคำขอ', icon: 'warning', confirmButtonText: 'ตกลง', customClass: { container: 'stock-swal-container' } })
                        return
                      }

                      setIsConfirmSaveOpen(true)
                    }}
                  >
                    {config.actionLabel}
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          </Stack>
        </Grid>
      </Grid>
    </Box>

    <Dialog
      fullWidth
      maxWidth="xs"
      open={Boolean(pendingNewProductScan)}
      onClose={() => setPendingNewProductScan('')}
    >
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', gap: 1 }}>
        <Barcode size={22} />
        ไม่พบสินค้า
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Alert severity="info">
            เลือกชนิดของข้อมูลที่สแกน เพื่อใส่ในช่องที่ถูกต้องก่อนเพิ่มสินค้าใหม่
          </Alert>
          <Typography sx={{ color: '#475569', fontSize: 14 }}>
            ข้อมูลที่สแกน: <strong>{pendingNewProductScan}</strong>
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1, px: 3, pb: 2.5 }}>
        <Button color="inherit" onClick={() => setPendingNewProductScan('')}>ยกเลิก</Button>
        <Button
          variant="outlined"
          onClick={() => {
            const value = pendingNewProductScan
            setPendingNewProductScan('')
            handleOpenNewProduct(value, 'code')
          }}
        >
          เป็นรหัสสินค้า
        </Button>
        <Button
          variant="contained"
          onClick={() => {
            const value = pendingNewProductScan
            setPendingNewProductScan('')
            handleOpenNewProduct(value, 'barcode')
          }}
        >
          เป็นบาร์โค้ด
        </Button>
      </DialogActions>
    </Dialog>

    <Dialog
      fullWidth
      maxWidth="xs"
      open={isConfirmSaveOpen}
      onClose={() => setIsConfirmSaveOpen(false)}
    >
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', gap: 1 }}>
        <CheckSquare size={22} />
        ยืนยันการบันทึก
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Alert severity="info">
            ต้องการ{mode === 'receive' ? 'บันทึกรับเข้าสินค้า' : 'ส่งคำขอเบิกแทนผู้ใช้'}ใช่หรือไม่
          </Alert>
          <Typography sx={{ color: '#475569', fontSize: 14 }}>
            จำนวนรายการทั้งหมด <strong>{selectedItems.length.toLocaleString('th-TH')}</strong> รายการ
          </Typography>
          {mode === 'receive' && <Typography>ราคาซื้อรวม {money(receiveSubtotal)} บาท · VAT {receiveVatRate}% · รวม VAT {money(receiveSubtotal + receiveVat)} บาท</Typography>}
          {mode === 'issue' ? (
            <Stack spacing={0.5}>
              <Typography sx={{ color: '#475569', fontSize: 14 }}>
                ผู้ขอเบิก <strong>{requesterName.trim() || '-'}</strong>
              </Typography>
              {isIssueUrgent ? (
                <Typography sx={{ color: '#dc2626', fontSize: 14, fontWeight: 800 }}>
                  เบิกด่วน: {issueUrgentRemark.trim() || '-'}
                </Typography>
              ) : null}
            </Stack>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button color="inherit" onClick={() => setIsConfirmSaveOpen(false)}>
          ยกเลิก
        </Button>
        <Button disabled={isSavingReceive} startIcon={<CheckSquare size={18} />} variant="contained" onClick={handleSubmitTransaction}>
          ยืนยันบันทึก
        </Button>
      </DialogActions>
    </Dialog>

    <Dialog
      fullWidth
      maxWidth="lg"
      open={Boolean(receiveDraftItem)}
      onClose={() => setReceiveDraftItem(null)}
    >
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', gap: 1 }}>
        <Boxes size={22} />
        รับเข้าสินค้า
      </DialogTitle>
      <DialogContent>
        {receiveDraftItem ? (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Box className="inventory-workspace__scan-product-detail" sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 3, alignItems: { xs: 'center', sm: 'flex-start' } }}>
              <Box sx={{ width: 180, height: 180, flexShrink: 0, bgcolor: '#fff', border: '1px solid #dbe3ef', borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden' }}>
                <Stack alignItems="center" spacing={1} sx={{ color: '#94a3b8' }}>
                  <Camera size={36} />
                  <Typography variant="caption">ไม่มีรูปสินค้า</Typography>
                </Stack>
                {receiveDraftItem.imagePreview || getImageUrl(receiveDraftItem.imageName) ? (
                  <Box
                    key={receiveDraftItem.imagePreview || receiveDraftItem.imageName}
                    component="img"
                    src={receiveDraftItem.imagePreview || getImageUrl(receiveDraftItem.imageName)}
                    alt={receiveDraftItem.name}
                    sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', bgcolor: '#fff', p: 1 }}
                    onError={(event) => { event.currentTarget.style.display = 'none' }}
                  />
                ) : null}
              </Box>
              <Grid container spacing={1.5} sx={{ flex: 1, minWidth: 0, width: '100%' }}>
                <Grid size={{ xs: 12, sm: 4 }}>
                  <Typography className="inventory-workspace__detail-label">รหัสสินค้า</Typography>
                  <Typography className="inventory-workspace__detail-value">{receiveDraftItem.code}</Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 4 }}>
                  <Typography className="inventory-workspace__detail-label">ชื่อสินค้า</Typography>
                  <Typography className="inventory-workspace__detail-value">{receiveDraftItem.name}</Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 4 }}>
                  <Typography className="inventory-workspace__detail-label">หมวดหมู่</Typography>
                  <Typography className="inventory-workspace__detail-value">{receiveDraftItem.category || '-'}</Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 4 }}>
                  <Typography className="inventory-workspace__detail-label">คงเหลือ</Typography>
                  <Typography className="inventory-workspace__detail-value">
                    {receiveDraftItem.stockQty} {receiveDraftItem.issueUnit}
                  </Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 4 }}>
                  <Typography className="inventory-workspace__detail-label">รับเข้าเป็น</Typography>
                  <Typography className="inventory-workspace__detail-value">{receiveDraftItem.unit}</Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 4 }}>
                  <Typography className="inventory-workspace__detail-label">เบิกออกเป็น</Typography>
                  <Typography className="inventory-workspace__detail-value">{receiveDraftItem.issueUnit}</Typography>
                </Grid>
              </Grid>
            </Box>

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 2.4 }}>
                <TextField
                  disabled
                  fullWidth
                  label="รับเข้าเป็น"
                  value={receiveDraftItem.unit}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 2.4 }}>
                <TextField
                  autoFocus
                  error={!String(receiveDraftItem.requestQty ?? '').trim() || toPositiveNumber(receiveDraftItem.requestQty) <= 0}
                  fullWidth
                  helperText={
                    !String(receiveDraftItem.requestQty ?? '').trim() || toPositiveNumber(receiveDraftItem.requestQty) <= 0
                      ? 'กรอกจำนวนรับเข้ามากกว่า 0'
                      : `จำนวนที่รับเข้าจริง เช่น 10 ${receiveDraftItem.unit || 'หน่วย'}`
                  }
                  label="จำนวนรับเข้า"
                  type="number"
                  value={receiveDraftItem.requestQty}
                  onChange={(event) => handleReceiveDraftChange('requestQty', event.target.value)}
                  slotProps={{
                    htmlInput: {
                      min: 1,
                      step: 1,
                    },
                  }}
                />
              </Grid>
              <Grid
                size={{ xs: 12, sm: 0.4 }}
                sx={{
                  alignItems: 'center',
                  display: 'flex',
                  height: 56,
                  justifyContent: 'center',
                }}
              >
                <Typography sx={{ color: '#0f172a', fontSize: 22, fontWeight: 900 }}>
                  =
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 2.4 }}>
                <TextField
                  disabled
                  fullWidth
                  helperText="หน่วยที่พนักงานใช้ตอนเบิก"
                  label="เบิกออกเป็น"
                  value={receiveDraftItem.issueUnit}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4.4 }}>
                <TextField
                  error={
                    !shouldUseSameUnitConversion(receiveDraftItem.unit, receiveDraftItem.issueUnit)
                    && (!String(receiveDraftItem.conversionQty ?? '').trim() || toPositiveNumber(receiveDraftItem.conversionQty) <= 0)
                  }
                  disabled={shouldUseSameUnitConversion(receiveDraftItem.unit, receiveDraftItem.issueUnit)}
                  fullWidth
                  helperText={
                    shouldUseSameUnitConversion(receiveDraftItem.unit, receiveDraftItem.issueUnit)
                      ? 'หน่วยรับเข้าและหน่วยเบิกเหมือนกัน ระบบกำหนด 1 ต่อ 1'
                      : !String(receiveDraftItem.conversionQty ?? '').trim() || toPositiveNumber(receiveDraftItem.conversionQty) <= 0
                        ? 'กรอกจำนวนแปลงมากกว่า 0'
                        : `กรอกจำนวน ${receiveDraftItem.issueUnit || 'หน่วยเบิก'} ต่อ 1 ${receiveDraftItem.unit || 'หน่วยรับเข้า'} เช่น 1 แพ็ค = 100 ชิ้น`
                  }
                  label={
                    shouldUseSameUnitConversion(receiveDraftItem.unit, receiveDraftItem.issueUnit)
                      ? 'จำนวนต่อ 1 หน่วยรับเข้า'
                      : `จำนวน${receiveDraftItem.issueUnit || 'หน่วยเบิก'}ต่อ 1 ${receiveDraftItem.unit || 'หน่วยรับเข้า'}`
                  }
                  type="number"
                  value={getDisplayConversionQty(receiveDraftItem)}
                  onChange={(event) => handleReceiveDraftChange('conversionQty', event.target.value)}
                  slotProps={{
                    htmlInput: {
                      min: 1,
                      step: 1,
                    },
                  }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  helperText={`จำนวนของแถมในหน่วย ${receiveDraftItem.issueUnit || 'เบิกออก'}`}
                  label="ของแถม"
                  type="number"
                  value={receiveDraftItem.bonusQty ?? 0}
                  onChange={(event) => handleReceiveDraftChange('bonusQty', event.target.value)}
                  slotProps={{ htmlInput: { min: 0, step: 1 } }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  disabled
                  fullWidth
                  helperText={`${getConversionHelperText(receiveDraftItem)}${toPositiveNumber(receiveDraftItem.bonusQty) > 0 ? ` + ของแถม ${toPositiveNumber(receiveDraftItem.bonusQty).toLocaleString('th-TH')}` : ''}`}
                  label="รวมรับเข้า (หน่วยเบิกออก)"
                  value={`${getReceiveStockQty(receiveDraftItem).toLocaleString('th-TH')} ${receiveDraftItem.issueUnit}`}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  label="ราคาซื้อครั้งนี้"
                  type="number"
                  value={receiveDraftItem.unitCost ?? ''}
                  onChange={(event) => handleReceiveDraftChange('unitCost', event.target.value)}
                />
              </Grid>
            </Grid>
          </Stack>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button color="inherit" onClick={() => setReceiveDraftItem(null)}>
          ยกเลิก
        </Button>
        <Button
          disabled={
            !receiveDraftItem
            || toPositiveNumber(receiveDraftItem.requestQty) <= 0
            || getDisplayConversionQty(receiveDraftItem) <= 0
            || receiveDraftItem.unitCost === ''
            || receiveDraftItem.unitCost === null
            || receiveDraftItem.unitCost === undefined
          }
          startIcon={<CheckSquare size={18} />}
          variant="contained"
          onClick={handleSaveReceiveDraft}
        >
          ตกลง
        </Button>
      </DialogActions>
    </Dialog>

    <Dialog
      fullWidth
      maxWidth="sm"
      open={Boolean(matchedProduct)}
      onClose={() => setMatchedProduct(null)}
    >
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', gap: 1 }}>
        <Barcode size={22} />
        พบข้อมูลสินค้า
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="success">
            พบสินค้าในระบบและเพิ่มเข้ารายการ{mode === 'receive' ? 'นำเข้า' : 'เบิก'}ให้อัตโนมัติแล้ว
          </Alert>

          <Box className="inventory-workspace__scan-product-detail">
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Typography className="inventory-workspace__detail-label">รหัสสินค้า</Typography>
                <Typography className="inventory-workspace__detail-value">
                  {matchedProduct?.code}
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Typography className="inventory-workspace__detail-label">บาร์โค้ด</Typography>
                <Typography className="inventory-workspace__detail-value">
                  {matchedProduct?.barcode || '-'}
                </Typography>
              </Grid>
              <Grid size={{ xs: 12 }}>
                <Typography className="inventory-workspace__detail-label">ชื่อสินค้า</Typography>
                <Typography className="inventory-workspace__detail-value">
                  {matchedProduct?.name}
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Typography className="inventory-workspace__detail-label">หมวดหมู่</Typography>
                <Chip label={matchedProduct?.category || '-'} size="small" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Typography className="inventory-workspace__detail-label">สถานะสต๊อก</Typography>
                <Chip
                  color={
                    matchedProduct?.stockQty <= 0
                      ? 'error'
                      : matchedProduct?.stockQty <= matchedProduct?.minQty
                        ? 'warning'
                        : 'success'
                  }
                  label={
                    matchedProduct?.stockQty <= 0
                      ? 'ของหมด'
                      : matchedProduct?.stockQty <= matchedProduct?.minQty
                        ? 'ใกล้หมด'
                        : 'พร้อมใช้งาน'
                  }
                  size="small"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Typography className="inventory-workspace__detail-label">คงเหลือ</Typography>
                <Typography className="inventory-workspace__detail-value">
                  {matchedProduct?.stockQty ?? 0} {matchedProduct?.issueUnit}
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Typography className="inventory-workspace__detail-label">ขั้นต่ำ</Typography>
                <Typography className="inventory-workspace__detail-value">
                  {matchedProduct?.minQty ?? 0} {matchedProduct?.issueUnit}
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Typography className="inventory-workspace__detail-label">หน่วยรับเข้า</Typography>
                <Typography className="inventory-workspace__detail-value">
                  {matchedProduct?.receiveUnit || '-'}
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Typography className="inventory-workspace__detail-label">หน่วยเบิก</Typography>
                <Typography className="inventory-workspace__detail-value">
                  {matchedProduct?.issueUnit || '-'}
                </Typography>
              </Grid>
              <Grid size={{ xs: 12 }}>
                <Typography className="inventory-workspace__detail-label">ล็อตราคา / หมายเหตุ</Typography>
                <Typography className="inventory-workspace__detail-value">
                  {matchedProduct?.costLot || matchedProduct?.receiveHint || '-'}
                </Typography>
              </Grid>
            </Grid>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="contained" onClick={() => setMatchedProduct(null)}>
          ตกลง
        </Button>
      </DialogActions>
    </Dialog>

    <Dialog
      fullWidth
      maxWidth="xs"
      open={Boolean(missingIssueCode)}
      onClose={() => setMissingIssueCode('')}
    >
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', gap: 1 }}>
        <Barcode size={22} />
        ไม่พบสินค้า
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Alert severity="error">
            ไม่พบสินค้าในระบบ ไม่สามารถทำรายการเบิกได้
          </Alert>
          <Typography sx={{ color: '#475569', fontSize: 14 }}>
            QR/Barcode ที่ยิง: <strong>{missingIssueCode}</strong>
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="contained" onClick={() => setMissingIssueCode('')}>
          ตกลง
        </Button>
      </DialogActions>
    </Dialog>

    <Dialog
      fullWidth
      maxWidth="md"
      open={isProductDialogOpen}
      onClose={() => {
        setIsProductDialogOpen(false)
        setIsProductFormSubmitted(false)
        setDuplicateProductCodeAlerted('')
      }}
    >
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', gap: 1 }}>
        <PackagePlus size={22} />
        เพิ่มสินค้าใหม่
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="info">
            ระบบจะเพิ่มสินค้าเข้าในรายการนำเข้าด้านขวาก่อน และจะบันทึกลงฐานข้อมูลเมื่อกดบันทึกรับเข้า
          </Alert>

          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <TextField
                autoFocus
                fullWidth
                {...getProductFieldErrorProps('code', 'รหัสที่ใช้ค้นหาและอ้างอิงสินค้า')}
                required
                label="รหัสสินค้า"
                value={productForm.code}
                onChange={(event) => handleProductFormChange('code', event.target.value)}
                onBlur={(event) => handleDuplicateProductCheck('code', event.target.value)}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <TextField
                fullWidth
                {...getProductFieldErrorProps('barcode', 'ใช้ยิงสแกน ถ้าไม่มีให้เว้นว่างได้')}
                label="บาร์โค้ด"
                value={productForm.barcode}
                onChange={(event) => handleProductFormChange('barcode', normalizeBarcodeInput(event.target.value))}
                onBlur={(event) => handleDuplicateProductCheck('barcode', event.target.value)}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <TextField
                fullWidth
                {...getProductFieldErrorProps('category', '')}
                required
                select
                label="ประเภทสินค้า"
                value={productForm.category}
                onChange={(event) => { handleProductFormChange('category', event.target.value); setCategorySearchText('') }}
              >
                <MenuItem disableRipple sx={{ cursor: 'default', py: 0.75 }} onKeyDown={(event) => event.stopPropagation()}>
                  <TextField autoFocus fullWidth placeholder="ค้นหาหมวดหมู่" size="small" value={categorySearchText} onChange={(event) => setCategorySearchText(event.target.value)} onClick={(event) => event.stopPropagation()} />
                </MenuItem>
                {categories.filter((item) => item.toLowerCase().includes(categorySearchText.trim().toLowerCase())).map((item) => (
                  <MenuItem key={item} value={item}>
                    {item}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
          </Grid>

          <Grid container spacing={2}>
            <Grid size={{ xs: 12 }}>
              <TextField
                fullWidth
                {...getProductFieldErrorProps('name', 'ชื่อที่ผู้ใช้งานเห็นตอนค้นหาและเบิกสินค้า')}
                required
                label="ชื่อสินค้า"
                value={productForm.name}
                onChange={(event) => handleProductFormChange('name', event.target.value)}
              />
            </Grid>
          </Grid>

          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 2.4 }}>
              <TextField
                fullWidth
                {...getProductFieldErrorProps('receiveUnit', 'หน่วยตอนซื้อหรือรับของเข้า')}
                required
                label="รับเข้าเป็น"
                select
                value={productForm.receiveUnit}
                onChange={(event) => handleProductFormChange('receiveUnit', event.target.value)}
              >
                {unitOptions.map((unit) => <MenuItem key={unit} value={unit}>{unit}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid size={{ xs: 12, sm: 2.4 }}>
              <TextField
                fullWidth
                {...getProductFieldErrorProps('requestQty', `จำนวนที่รับเข้าจริง เช่น 10 ${productForm.receiveUnit || 'หน่วย'}`)}
                required
                label="จำนวนรับเข้า"
                type="number"
                value={productForm.requestQty}
                onChange={(event) => handleProductFormChange('requestQty', event.target.value)}
              />
            </Grid>
            <Grid
              size={{ xs: 12, sm: 0.4 }}
              sx={{
                alignItems: 'center',
                display: 'flex',
                height: 56,
                justifyContent: 'center',
              }}
            >
              <Typography sx={{ color: '#0f172a', fontSize: 22, fontWeight: 900 }}>
                =
              </Typography>
            </Grid>
            <Grid size={{ xs: 12, sm: 2.4 }}>
              <TextField
                fullWidth
                {...getProductFieldErrorProps('issueUnit', 'หน่วยที่พนักงานใช้ตอนเบิก')}
                required
                label="เบิกออกเป็น"
                select
                value={productForm.issueUnit}
                onChange={(event) => handleProductFormChange('issueUnit', event.target.value)}
              >
                {unitOptions.map((unit) => <MenuItem key={unit} value={unit}>{unit}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid size={{ xs: 12, sm: 4.4 }}>
              <TextField
                disabled={shouldUseSameUnitConversion(productForm.receiveUnit, productForm.issueUnit)}
                fullWidth
                required
                {...getProductFieldErrorProps(
                  'conversionQty',
                  shouldUseSameUnitConversion(productForm.receiveUnit, productForm.issueUnit)
                    ? 'หน่วยรับเข้าและหน่วยเบิกเหมือนกัน ช่องนี้จะถูกปิด และระบบแปลง 1 ต่อ 1 ให้อัตโนมัติ'
                    : `กรอกจำนวน ${productForm.issueUnit || 'หน่วยเบิก'} ต่อ 1 ${productForm.receiveUnit || 'หน่วยรับเข้า'} เช่น 1 แพ็ค = 100 ชิ้น`,
                )}
                label={
                  shouldUseSameUnitConversion(productForm.receiveUnit, productForm.issueUnit)
                    ? 'จำนวนต่อ 1 หน่วยรับเข้า'
                    : `จำนวน${productForm.issueUnit || 'หน่วยเบิก'}ต่อ 1 ${productForm.receiveUnit || 'หน่วยรับเข้า'}`
                }
                type="number"
                value={shouldUseSameUnitConversion(productForm.receiveUnit, productForm.issueUnit) ? 1 : productForm.conversionQty}
                onChange={(event) => handleProductFormChange('conversionQty', event.target.value)}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                fullWidth
                helperText={`กรอกจำนวนของแถมเป็นหน่วย ${productForm.issueUnit || 'เบิกออก'} ระบบจะนำไปรวมในสต๊อก`}
                label="ของแถม"
                type="number"
                value={productForm.bonusQty}
                onChange={(event) => handleProductFormChange('bonusQty', event.target.value)}
                slotProps={{ htmlInput: { min: 0, step: 1 } }}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                disabled
                fullWidth
                helperText={`${getConversionHelperText({
                  issueUnit: productForm.issueUnit,
                  receiveUnit: productForm.receiveUnit,
                  requestQty: productForm.requestQty,
                  unit: productForm.receiveUnit,
                  conversionQty: productFormConversionQty,
                })}${toPositiveNumber(productForm.bonusQty) > 0 ? ` + ของแถม ${toPositiveNumber(productForm.bonusQty).toLocaleString('th-TH')}` : ''}`}
                label="รวมรับเข้า (หน่วยเบิกออก)"
                value={`${productFormStockQty.toLocaleString('th-TH')} ${productForm.issueUnit || ''}`.trim()}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                fullWidth
                {...getProductFieldErrorProps('minQty', `จำนวนคงเหลือขั้นต่ำที่ใช้แจ้งเตือน (${productForm.issueUnit || 'หน่วยเบิก'})`)}
                required
                label="Min Stock"
                type="number"
                value={productForm.minQty}
                onChange={(event) => handleProductFormChange('minQty', event.target.value)}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                fullWidth
                {...getProductFieldErrorProps('costLot', 'ใช้คำนวณต้นทุนและ FIFO')}
                required
                label="ราคาซื้อครั้งนี้"
                value={productForm.costLot}
                onChange={(event) => handleProductFormChange('costLot', event.target.value)}
              />
            </Grid>
          </Grid>

          <Grid container spacing={2}>
            <Grid size={12}>
              <TextField
                fullWidth
                label="หมายเหตุ"
                placeholder="ใส่รายละเอียดเพิ่มเติมได้ตามต้องการ"
                value={productForm.receiveHint}
                onChange={(event) => handleProductFormChange('receiveHint', event.target.value)}
              />
            </Grid>
          </Grid>

          <Stack spacing={1}>
            <Typography sx={{ color: '#111827', fontSize: 14, fontWeight: 800 }}>
              รูปสินค้า
            </Typography>
            <Box
              className="inventory-workspace__dialog-upload-box"
              style={{
                backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc',
                borderColor: isProductFormSubmitted && productFormErrors.imageName
                  ? '#d32f2f'
                  : isDarkMode
                    ? '#334155'
                    : undefined,
                color: isProductFormSubmitted && productFormErrors.imageName
                  ? '#d32f2f'
                  : isDarkMode
                    ? '#94a3b8'
                    : undefined,
              }}
            >
              {productFormImageUrl ? (
                <Box
                  alt="รูปสินค้า"
                  className="inventory-workspace__dialog-photo"
                  component="img"
                  src={productFormImageUrl}
                />
              ) : (
                <Upload color="#64748b" size={24} />
              )}
              <Typography sx={{ fontSize: 13 }}>
                {productFormImageUrl ? 'อัปโหลดรูปสินค้าแล้ว' : 'แนบรูปสินค้าใหม่หลังกรอกข้อมูลสินค้า'}
              </Typography>
            </Box>
            {isProductFormSubmitted && productFormErrors.imageName ? (
              <Typography sx={{ color: '#d32f2f', fontSize: 12, ml: 1.75 }}>
                กรุณาแนบรูปสินค้า
              </Typography>
            ) : null}
            <Button component="label" startIcon={<Upload size={18} />} variant="outlined">
              แนบรูปสินค้า
              <input
                accept="image/*"
                hidden
                type="file"
                onChange={handleAttachProductImage}
              />
            </Button>
          </Stack>

        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button
          color="inherit"
          onClick={() => {
            setIsProductDialogOpen(false)
            setIsProductFormSubmitted(false)
            setDuplicateProductCodeAlerted('')
          }}
        >
          ยกเลิก
        </Button>
        <Button
          startIcon={<CheckSquare size={18} />}
          variant="contained"
          onClick={() => {
            setIsProductFormSubmitted(true)

            if (canOpenNewProductConfirm) {
              setIsConfirmNewProductOpen(true)
            }
          }}
        >
          เพิ่มเข้ารายการนำเข้า
        </Button>
      </DialogActions>
    </Dialog>

    <Dialog
      fullWidth
      maxWidth="xs"
      open={isConfirmNewProductOpen}
      onClose={() => setIsConfirmNewProductOpen(false)}
    >
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', gap: 1 }}>
        <PackagePlus size={22} />
        {existingDuplicateProduct ? 'พบสินค้านี้ในระบบแล้ว' : 'ยืนยันการบันทึก'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Alert severity={existingDuplicateProduct ? 'error' : 'info'}>
            {existingDuplicateProduct
              ? `${duplicateProductField === 'barcode' ? 'บาร์โค้ดนี้' : 'รหัสสินค้านี้'}มีอยู่แล้วในระบบ ไม่สามารถเพิ่มเป็นสินค้าใหม่ซ้ำได้ กรุณาเลือกสินค้านี้จากรายการสินค้าเดิม แล้วกรอกข้อมูลรับเข้าแทน`
              : 'ต้องการเพิ่มสินค้าใหม่เข้าในรายการนำเข้าใช่หรือไม่'}
          </Alert>
          <Typography sx={{ color: '#475569', fontSize: 14 }}>
            รหัสสินค้า <strong>{productForm.code || '-'}</strong>
          </Typography>
          <Typography sx={{ color: '#475569', fontSize: 14 }}>
            ชื่อสินค้า <strong>{existingDuplicateProduct?.name || productForm.name || '-'}</strong>
          </Typography>
          {existingDuplicateProduct ? (
            <Typography sx={{ color: '#475569', fontSize: 14 }}>
              สินค้าที่มีอยู่ <strong>
                รับเข้าเป็น {existingDuplicateProduct.receiveUnit || '-'} / เบิกออกเป็น {existingDuplicateProduct.issueUnit || '-'} / 1 {existingDuplicateProduct.receiveUnit || 'หน่วย'} = {existingDuplicateProduct.conversionQty || 1} {existingDuplicateProduct.issueUnit || 'หน่วย'}
              </strong>
            </Typography>
          ) : null}
          <Typography sx={{ color: existingDuplicateProduct ? '#d32f2f' : '#475569', fontSize: 14 }}>
            ข้อมูลที่กรอก <strong>
              รับเข้าเป็น {productForm.receiveUnit || '-'} / เบิกออกเป็น {productForm.issueUnit || '-'} / 1 {productForm.receiveUnit || 'หน่วย'} = {productFormConversionQty || 1} {productForm.issueUnit || 'หน่วย'}
            </strong>
          </Typography>
          <Typography sx={{ color: '#475569', fontSize: 14 }}>
            จำนวนรับเข้า <strong>{productForm.requestQty || 0} {productForm.receiveUnit || ''}</strong>
          </Typography>
          <Typography sx={{ color: '#475569', fontSize: 14 }}>
            ของแถม <strong>{toPositiveNumber(productForm.bonusQty).toLocaleString('th-TH')} {productForm.issueUnit || ''}</strong>
          </Typography>
          <Typography sx={{ color: '#475569', fontSize: 14 }}>
            รวมรับเข้า <strong>{productFormStockQty.toLocaleString('th-TH')} {productForm.issueUnit || ''}</strong>
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button color="inherit" onClick={() => setIsConfirmNewProductOpen(false)}>
          ยกเลิก
        </Button>
        <Button
          disabled={Boolean(existingDuplicateProduct)}
          startIcon={<CheckSquare size={18} />}
          variant="contained"
          onClick={() => {
            setIsConfirmNewProductOpen(false)
            handleSaveNewProduct()
          }}
        >
          ยืนยันบันทึก
        </Button>
      </DialogActions>
    </Dialog>
    <Dialog
      open={isSupplierDialogOpen}
      fullWidth
      maxWidth="sm"
      onClose={() => !isSavingSupplier && setIsSupplierDialogOpen(false)}
    >
      <DialogTitle>เพิ่มซัพพลาย</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <TextField autoFocus fullWidth label="รหัสซัพพลาย" value={supplierAccountId} onChange={(event) => setSupplierAccountId(event.target.value)} />
          <TextField fullWidth label="ชื่อย่อ" value={supplierShortName} onChange={(event) => setSupplierShortName(event.target.value)} />
          <TextField
            fullWidth
            label="ชื่อซัพพลาย"
            required
            value={supplierName}
            onChange={(event) => setSupplierName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleCreateSupplier()
            }}
          />
          <TextField fullWidth label="ที่อยู่" multiline minRows={2} value={supplierAddress} onChange={(event) => setSupplierAddress(event.target.value)} />
        </Stack>
        <Button
          fullWidth
          variant="outlined"
          sx={{ mt: 2 }}
          disabled={isSavingSupplier}
          onClick={() => setIsSupplierManagementOpen(true)}
        >
          จัดการซัพพลาย / ยกเลิกซัพพลาย
        </Button>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button disabled={isSavingSupplier} onClick={() => setIsSupplierDialogOpen(false)}>ยกเลิก</Button>
        <Button disabled={isSavingSupplier} variant="contained" onClick={handleCreateSupplier}>บันทึก</Button>
      </DialogActions>
    </Dialog>
    <Dialog open={isSupplierManagementOpen} fullWidth maxWidth="sm" onClose={() => !updatingSupplierId && setIsSupplierManagementOpen(false)}>
      <DialogTitle>จัดการซัพพลาย</DialogTitle>
      <DialogContent dividers>
        <Alert severity="info" sx={{ mb: 2 }}>
          ยกเลิกซัพพลายเพื่อไม่ให้เลือกในรายการรับเข้าใหม่ ประวัติการรับเข้าและต้นทุนเดิมจะยังคงอยู่
        </Alert>
        <AppTable
          columns={[
            {
              key: 'accountId',
              label: 'AccountId',
              minWidth: 120,
              value: (supplier) => supplier.accountId || '-',
            },
            {
              key: 'shortName',
              label: 'ShortName',
              minWidth: 150,
              value: (supplier) => supplier.shortName || '-',
            },
            {
              key: 'accountName',
              label: 'AccountName',
              minWidth: 230,
              value: (supplier) => supplier.accountName || supplier.supplierName,
            },
            {
              key: 'address',
              label: 'Address',
              minWidth: 220,
              value: (supplier) => supplier.address || '-',
            },
            {
              key: 'supplierStatus',
              label: 'สถานะ',
              align: 'center',
              minWidth: 120,
              sortValue: (supplier) => Number(supplier.supplierStatus ?? 1),
              value: (supplier) => Number(supplier.supplierStatus ?? 1) === 1 ? 'ใช้งาน' : 'ไม่ใช้งาน',
              render: (supplier) => {
                const active = Number(supplier.supplierStatus ?? 1) === 1
                return <Chip color={active ? 'success' : 'error'} label={active ? 'ใช้งาน' : 'ไม่ใช้งาน'} size="small" />
              },
            },
            {
              key: 'actions',
              label: 'จัดการ',
              align: 'center',
              minWidth: 150,
              searchable: false,
              sortable: false,
              render: (supplier) => {
                const active = Number(supplier.supplierStatus ?? 1) === 1
                return (
                  <Stack direction="row" spacing={0.75} justifyContent="center">
                    <Button
                      color="primary"
                      disabled={updatingSupplierId === supplier.supplierId}
                      onClick={() => handleOpenSupplierEdit(supplier)}
                      size="small"
                      startIcon={<Pencil size={14} />}
                      variant="outlined"
                    >
                      แก้ไข
                    </Button>
                    <Button
                      color={active ? 'error' : 'success'}
                      disabled={updatingSupplierId === supplier.supplierId}
                      onClick={() => handleSupplierStatusChange(supplier)}
                      size="small"
                      variant="outlined"
                    >
                      {active ? 'ยกเลิกซัพพลาย' : 'เปิดใช้งาน'}
                    </Button>
                  </Stack>

                )
              },
            },
          ]}
          defaultSortDirection="asc"
          defaultSortField="supplierName"
          fitToWidth
          maxHeight={360}
          noDataText="ยังไม่มีซัพพลาย"
          rows={allSuppliers}
          rowKey="supplierId"
          showGlobalSearch
          globalSearchPlaceholder="ค้นหาซัพพลาย"
        />
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={() => setIsSupplierManagementOpen(false)}>ปิด</Button>
      </DialogActions>
    </Dialog>
    <Dialog open={Boolean(editingSupplier)} fullWidth maxWidth="sm" onClose={() => !isSavingSupplier && setEditingSupplier(null)}>
      <DialogTitle>แก้ไขซัพพลาย</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <TextField autoFocus fullWidth label="รหัสซัพพลาย" value={editingSupplierAccountId} onChange={(event) => setEditingSupplierAccountId(event.target.value)} />
          <TextField fullWidth label="ชื่อย่อ" value={editingSupplierShortName} onChange={(event) => setEditingSupplierShortName(event.target.value)} />
          <TextField fullWidth label="ชื่อซัพพลาย" required value={editingSupplierName} onChange={(event) => setEditingSupplierName(event.target.value)} />
          <TextField fullWidth label="ที่อยู่" multiline minRows={2} value={editingSupplierAddress} onChange={(event) => setEditingSupplierAddress(event.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button disabled={isSavingSupplier} onClick={() => setEditingSupplier(null)}>ยกเลิก</Button>
        <Button disabled={isSavingSupplier} variant="contained" onClick={handleUpdateSupplier}>บันทึก</Button>
      </DialogActions>
    </Dialog>
    </>
  )
}

export default InventoryWorkspace

// พิมพ์ในฟอร์มไม่ต้องวาดการ์ดสินค้าทั้งหมดซ้ำ
const ISSUE_PAGE_SIZES = [10, 25]
// พิมพ์ข้อมูลผู้เบิกไม่ต้องวาดตารางซ้ำ เมื่อรายการและคอลัมน์ยังเหมือนเดิม
const SelectedIssueTable = memo(AppTable)

const InventoryProductCards = memo(function InventoryProductCards({ filteredItems, selectedItems, mode, handleToggleItem, handleToggleFavorite }) {
  const selectedById = new Map(selectedItems.map((item) => [item.id, item]))
  return filteredItems.map((item) => (
    <InventoryProductCard key={item.id} item={item} mode={mode}
      isSelected={selectedById.has(item.id)}
      selectedItem={mode === 'receive' ? selectedById.get(item.id) : undefined}
      handleToggleItem={handleToggleItem} handleToggleFavorite={handleToggleFavorite} />
  ))
})

const InventoryProductCard = memo(function InventoryProductCard({ item, mode, selectedItem, isSelected, handleToggleItem, handleToggleFavorite }) {
                  const imageUrl = getImageUrl(item.imageName)
                  const isLowStock = item.stockQty <= item.minQty
                  const isOutOfStock = item.stockQty <= 0
                  const isIssueBlocked = mode === 'issue' && item.pendingOpeningQty > 0

                  return (
                    <Card
                      className="inventory-workspace__product-card"
                      key={item.id}
                      elevation={0}
                      onClick={isIssueBlocked ? undefined : () => handleToggleItem(item)}
                      sx={{
                        border: mode === 'issue' && isSelected ? '2px solid #2563eb' : '1px solid #d9e0ea',
                        cursor: isIssueBlocked ? 'default' : 'pointer',
                      }}
                    >
                      <CardContent sx={{ p: 1.25, '&:last-child': { pb: 1.25 } }}>
                        <Stack spacing={0.75}>
                          <Box
                            className={[
                              'inventory-workspace__product-image',
                              mode === 'issue' && isSelected
                                ? 'inventory-workspace__product-image--selected'
                                : 'inventory-workspace__product-image--normal',
                            ].join(' ')}
                          >
                            <IconButton
                              className="inventory-workspace__favorite-button"
                              size="small"
                              onClick={(event) => handleToggleFavorite(event, item)}
                            >
                              <Star
                                color={item.isFavorite ? '#f59e0b' : '#94a3b8'}
                                fill={item.isFavorite ? '#f59e0b' : 'none'}
                                size={18}
                              />
                            </IconButton>
                            {imageUrl ? (
                              <Box
                                alt={item.name}
                                className="inventory-workspace__product-photo"
                                component="img"
                                src={imageUrl}
                              />
                            ) : (
                              <Camera color={isSelected ? '#2563eb' : '#94a3b8'} size={28} />
                            )}
                          </Box>
                          <Stack direction="row" justifyContent="space-between" spacing={1}>
                            <Typography sx={{ fontSize: 13, fontWeight: 800, lineHeight: 1.25 }}>
                              {item.name}
                            </Typography>
                            <Checkbox checked={isSelected} disabled={isIssueBlocked} size="small" />
                          </Stack>
                          <Stack direction="row" flexWrap="wrap" gap={0.75}>
                            <Chip label={item.category} size="small" />
                            {item.isFavorite ? <Chip color="warning" label="โปรด" size="small" /> : null}
                          </Stack>
                          <Stack direction="row">
                            {item.pendingOpeningQty > 0 ? (
                              <Chip color="warning" label="ไม่พร้อมเบิก" size="small" />
                            ) : isOutOfStock ? (
                              <Chip color="error" label="ของหมด" size="small" />
                            ) : isLowStock ? (
                              <Chip color="warning" label="ใกล้หมด" size="small" />
                            ) : (
                              <Chip color="success" label="พร้อมเบิก" size="small" />
                            )}
                          </Stack>
                          {item.pendingOpeningQty > 0 && (
                            <Typography sx={{ color: 'warning.dark', fontSize: 12, lineHeight: 1.4 }}>
                              ยังไม่ระบุต้นทุน
                            </Typography>
                          )}
                          <Typography sx={{ color: '#475569', fontSize: 12, lineHeight: 1.2 }}>
                            {mode === 'receive' && selectedItem
                              ? `รอรับเข้า ${getReceiveStockQty(selectedItem).toLocaleString('th-TH')} ${selectedItem.issueUnit}`
                              : item.pendingOpeningQty > 0
                                ? `ยอดรอต้นทุน ${item.pendingOpeningQty} ${item.issueUnit} | เบิกได้ ${item.stockQty}`
                                : `คงเหลือ ${item.stockQty} ${item.issueUnit} | เตือนใกล้หมด ${item.minQty}`}
                          </Typography>
                          <Button
                            color={mode === 'issue' && isSelected ? 'inherit' : 'primary'}
                            disabled={isIssueBlocked || (mode === 'receive' && isSelected)}
                            fullWidth
                            size="small"
                            startIcon={mode === 'issue' && isSelected ? <CheckSquare size={15} /> : null}
                            variant={mode === 'issue' && isSelected ? 'outlined' : 'contained'}
                            onClick={(event) => {
                              event.stopPropagation()
                              handleToggleItem(item)
                            }}
                          >
                            {isIssueBlocked ? 'ไม่พร้อมเบิก' : mode === 'receive'
                              ? selectedItem
                                ? 'เพิ่มในรายการแล้ว'
                                : 'เลือกสินค้า'
                              : isSelected
                                ? 'เลือกแล้ว'
                                : 'เลือกสินค้า'}
                          </Button>
                        </Stack>
                      </CardContent>
                    </Card>
                  )

})
