import { addReportCanvas, clampReportTableCells, installReportPrinting } from '../../utils/reportPagination'
﻿import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  Stack,
  Typography,
} from '@mui/material'
import { ClipboardList, FileDown, Printer, RefreshCw, Zap } from 'lucide-react'
import JsBarcode from 'jsbarcode'
import dayjs from 'dayjs'
import { useCallback, useEffect, useState } from 'react'
import { getRequisitions } from '../../api/api'
import AppTable from '../../components/common/AppTable'
import { getRequisitionItemQuantities, getRequisitionStatusLabel, isPartiallyAllowedRequisition } from '../../utils/requisitionStatus'
import DateInputField from '../../components/common/DateInputField'
import { useRequestAuthStore } from '../../store/requestAuthStore'
import { formatDisplayDateTime, getElapsedDuration, getThailandDateParts } from '../../utils/dateUtils'

// ใช้รหัสผู้ขอเบิกของใบรายการ ไม่ใช้รหัสเจ้าหน้าที่ที่กดพิมพ์
function formatSlipEmployeeId(row) {
  const value = String(row.employeeId ?? row.EmployeeId ?? '').trim()
  if (!value || /^0+$/.test(value)) return '-'
  return /^\d+$/.test(value) ? value.padStart(4, '0') : value
}

function normalizeRequisition(row) {
  const items = (row.items ?? row.Items ?? []).map((item, index) => {
    const { quantity, fulfilledQty, deniedQty, backlogQty } = getRequisitionItemQuantities(item, row.statusId ?? row.StatusId)

    return {
      availableQty: Number(item.availableQty ?? item.AvailableQty ?? 0),
      backlogQty,
      barcode: item.barcode ?? item.Barcode ?? '',
      category: item.category ?? item.Category ?? '',
      code: item.code ?? item.Code ?? '',
      deniedQty,
      denyRemark: item.denyRemark ?? item.DenyRemark ?? '',
      detailId: item.detailId ?? item.DetailId ?? index + 1,
      fulfilledQty,
      lineNo: item.lineNo ?? item.LineNo ?? index + 1,
      productName: item.productName ?? item.ProductName ?? '',
      quantity,
      remark: item.remark ?? item.Remark ?? '',
      unit: item.unit ?? item.Unit ?? '',
    }
  })
  const requestedQty = items.reduce((sum, item) => sum + item.quantity, 0)
  // StockHeader.Department เก็บฝ่าย, StockHeader.Division เก็บแผนก
  const department = row.division ?? row.Division ?? ''
  const division = row.department ?? row.Department ?? ''
  const unitRef = row.unitRef ?? row.UnitRef ?? ''
  const unitName = row.unitName ?? row.UnitName ?? ''

  return {
    approvedAt: row.approvedAt ?? row.ApprovedAt ?? null,
    backlogReason: row.backlogReason ?? row.BacklogReason ?? '',
    denialReason: row.denialReason ?? row.DenialReason ?? '',
    createdAt: row.createdAt ?? row.CreatedAt ?? '',
    department,
    division,
    unitRef,
    unitName,
    employeeId: Number(row.employeeId ?? row.EmployeeId ?? 0),
    employeeName: row.employeeName ?? row.EmployeeName ?? '',
    headerId: row.headerId ?? row.HeaderId ?? '',
    isUrgent: Boolean(row.isUrgent ?? row.IsUrgent ?? false),
    isHousekeeping: Boolean(row.isHousekeeping ?? row.IsHousekeeping ?? false),
    items,
    remark: row.remark ?? row.Remark ?? '',
    requestNo: row.requestNo ?? row.RequestNo ?? '',
    status: row.status ?? row.Status ?? '',
    statusId: Number(row.statusId ?? row.StatusId ?? 0),
    totalItems: Number(row.totalItems ?? row.TotalItems ?? items.length),
    totalQty: requestedQty || Number(row.totalQty ?? row.TotalQty ?? 0),
    urgentRemark: row.urgentRemark ?? row.UrgentRemark ?? '',
    userRemark: row.userRemark ?? row.UserRemark ?? '',
  }
}

function getRequestSlipRemark(row) {
  return (row.userRemark || row.urgentRemark || '').trim()
}

function getHistorySlipRows(row) {
  const rows = (row.items ?? row.Items ?? []).map((item) => {
    const quantities = getRequisitionItemQuantities(item, row.statusId ?? row.StatusId)
    const denyReason = String(item.denyRemark ?? item.DenyRemark ?? '').trim()
    const denialNote = quantities.deniedQty > 0
      ? (denyReason ? 'ไม่อนุมัติเพราะ : ' + denyReason : 'ไม่อนุมัติ')
      : ''
    return {
      ...quantities,
      requestedQty: quantities.quantity,
      category: item.category ?? item.Category ?? '',
      productName: item.productName ?? item.ProductName ?? '',
      unit: item.unit ?? item.Unit ?? '',
      remark: [
        denialNote,
        item.remark ?? item.Remark ?? '' ? 'หมายเหตุรายการ: ' + (item.remark ?? item.Remark ?? '') : '',
      ].filter(Boolean).join('\n'),
    }
  }).filter((item) => item.requestedQty > 0)
  return { rows }
}

function getSlipModeConfig() {
  return {
    isPaidSlip: false,
    noteHeader: 'หมายเหตุ',
    qtyHeader: 'จำนวน',
    showBacklog: false,
    stampFallback: '',
  }
}

function getSlipRowsForMode(rows, isBacklogDocument = false) {
  return rows
    .map((item) => ({
      ...item,
      displayQty: Number(item.requestedQty || 0),
      displayRemark: item.remark,
    }))
}

export function buildPrintableRowWithBacklog(row) {
  return row
}

const REQUEST_STATUS_META = {
  10: { background: '#f5f3ff', border: '#ddd6fe', chip: '#7c3aed', label: 'รออนุมัติ' },
  6: {
    background: 'linear-gradient(135deg, #eff6ff 0%, #ffffff 100%)',
    border: '#bfdbfe',
    chip: '#2563eb',
    label: 'รอจัดของ',
  },
  7: {
    background: 'linear-gradient(135deg, #f0fdf4 0%, #ffffff 100%)',
    border: '#bbf7d0',
    chip: '#15803d',
    label: 'ได้ของครบ',
  },
  8: {
    background: 'linear-gradient(135deg, #fff7ed 0%, #ffffff 100%)',
    border: '#fed7aa',
    chip: '#ea580c',
    label: 'ค้าง',
  },
  9: {
    background: 'linear-gradient(135deg, #fef2f2 0%, #ffffff 100%)',
    border: '#fecaca',
    chip: '#dc2626',
    label: 'ไม่อนุมัติ',
  },
}

function getRequestStatusMeta(row) {
  if (isPartiallyAllowedRequisition(row)) {
    return { background: '#ecfeff', border: '#a5f3fc', chip: '#0e7490', label: getRequisitionStatusLabel(row) }
  }
  return REQUEST_STATUS_META[row.statusId] ?? {
    background: 'linear-gradient(135deg, #f8fafc 0%, #ffffff 100%)',
    border: '#cbd5e1',
    chip: '#64748b',
    label: row.status || 'รอจัดของ',
  }
}

function getRequestSlipStamp(row) {
  return [
    (row.isUrgent ?? row.IsUrgent) ? 'ด่วน' : '',
    (row.isHousekeeping ?? row.IsHousekeeping) ? 'งานบ้าน' : '',
    getRequisitionStatusLabel(row),
  ].filter(Boolean).join(' / ')
}

function getRequestSlipStampColor(slipStamp) {
  return (slipStamp.includes('ได้ของครบ') || slipStamp.includes('จ่ายครบตามที่อนุญาต')) && !slipStamp.includes('ค้าง') && !slipStamp.includes('ด่วน')
    ? '#15803d'
    : '#dc2626'
}

function createRequestBarcodeDataUrl(requestNo) {
  const value = String(requestNo ?? '').trim()

  if (!value) return ''

  const canvas = document.createElement('canvas')
  JsBarcode(canvas, value, {
    displayValue: false,
    height: 28,
    margin: 0,
    width: 1.4,
  })

  return canvas.toDataURL('image/png')
}

function printHistorySlipOld(row) {
  const requestRemark = getRequestSlipRemark(row)
  const items = (row.items ?? []).map((item) => ({
    barcode: item.barcode ?? item.Barcode ?? '-',
    category: item.category ?? item.Category ?? '-',
    productId: item.code ?? item.Code ?? '-',
    productName: item.productName ?? item.ProductName ?? '-',
    quantity: Number(item.quantity ?? item.Quantity ?? 0),
    unit: item.unit ?? item.Unit ?? '',
  }))
  const printedAt = formatDisplayDateTime(new Date())
  const rows = items.map((item, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${item.productId}</td>
      <td>${item.barcode}</td>
      <td>${item.productName}</td>
      <td>${item.category}</td>
      <td>${item.quantity.toLocaleString('th-TH')}</td>
      <td>${item.unit}</td>
    </tr>
  `).join('')
  const totalQty = items.reduce((sum, item) => sum + item.quantity, 0)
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
          <div class="status">${row.status || 'รอ HR จัดของ'}</div>
        </div>
        <div class="grid">
          <div><div class="label">เลขที่คำขอ</div><div class="value">${row.requestNo || '-'}</div></div>
          <div><div class="label">วันที่พิมพ์</div><div class="value">${printedAt}</div></div>
          <div><div class="label">ผู้ขอเบิก</div><div class="value">${row.employeeName || '-'}</div></div>
          <div><div class="label">ฝ่าย</div><div class="value">${row.division || '-'}</div></div>
          <div><div class="label">แผนก</div><div class="value">${row.department || '-'}</div></div>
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
              <th>หน่วย</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="remark">
          <div class="label">หมายเหตุ</div>
          <div>${requestRemark || '-'}</div>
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

function printHistorySlipLegacy(row) {
  if (!row) {
    return
  }

  const requestRemark = getRequestSlipRemark(row)
  const escapeHtml = (value) =>
    String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;')

  const {
    day: requestDay,
    month: requestMonth,
    time: requestTime,
    year: requestYear,
  } = getThailandDateParts(row.createdAt)
  const { rows: slipRows } = getHistorySlipRows(row)
  const modeConfig = getSlipModeConfig()
  const isBacklogDocument = Number(row.statusId ?? row.StatusId ?? 0) === 8
    || String(row.status ?? row.Status ?? '').includes('ค้าง')
  const documentTitle = row.isHousekeeping ?? row.IsHousekeeping ? 'ใบเบิกงานบ้าน' : 'ใบเบิกของ'
  const displayRows = getSlipRowsForMode(slipRows, isBacklogDocument)
  const showBacklogColumns = isBacklogDocument
  const fixedRowCount = 15

  if (displayRows.length === 0) {
    window.alert('ไม่มีรายการสำหรับพิมพ์ใบนี้')
    return
  }

  const slipStamp = getRequestSlipStamp(row) || modeConfig.stampFallback
  const slipStampColor = getRequestSlipStampColor(slipStamp)
  const barcodeImage = createRequestBarcodeDataUrl(row.requestNo)
  const rowsHtml = displayRows
    .map(
      (item, index) => `
        <tr>
          <td class="center">${index + 1}</td>
          <td style="text-align: left;">${escapeHtml(item.category)}</td>
          <td style="text-align: left;">${escapeHtml(item.productName)}</td>
          <td style="text-align: right;">${item.displayQty.toLocaleString('th-TH')}</td>
          ${showBacklogColumns ? `<td style="text-align: right;">${item.backlogQty.toLocaleString('th-TH')}</td>` : ''}
          <td class="center">${escapeHtml(item.unit)}</td>
          <td class="remark-cell">${escapeHtml(item.remark || '')}</td>
        </tr>
      `,
    )
    .join('')
    + Array.from({ length: Math.max(0, fixedRowCount - displayRows.length) }, (_, index) => `
      <tr>
        <td class="center">${displayRows.length + index + 1}</td>
        <td></td><td></td><td></td>${showBacklogColumns ? '<td></td>' : ''}<td></td><td></td>
      </tr>
    `).join('')
  const printWindow = window.open('', '_blank', 'width=900,height=900')

  if (!printWindow) {
    return
  }

  printWindow.document.write(`
    <!doctype html>
    <html lang="th">
      <head>
        <meta charset="utf-8" />
        <title>${documentTitle}</title>
        <style>
          @page { size: A4 portrait; margin: 5mm; }
          * { box-sizing: border-box; }
          body { background: #fff; color: #000; font-family: Tahoma, Arial, sans-serif; font-size: 15px; margin: 0; }
          .sheet { border: 2px solid #111; display: flex; flex-direction: column; justify-content: center; min-height: 287mm; padding: 3mm 1mm; position: relative; width: 100%; }
          .urgent-stamp {
            border: 2px solid ${slipStampColor};
            color: ${slipStampColor};
            display: ${slipStamp ? 'inline-flex' : 'none'};
            font-size: 16px;
            max-width: 60%;
            font-weight: 900;
            left: 5mm;
            letter-spacing: 1px;
            line-height: 1.35;
            padding: 6px 14px;
            position: absolute;
            top: 5mm;
          }
          .document-no { position: absolute; right: 5mm; text-align: right; top: 5mm; }
          .document-barcode { display: block; height: 28px; margin: 9px 0 0 auto; width: 145px; }
          .title { font-size: 28px; font-weight: 900; line-height: 1.1; margin-top: 20px; text-align: center; }
          .subtitle { margin-bottom: 4px; text-align: center; }
          .line { border-bottom: 1px solid #111; display: inline-block; min-height: 17px; padding: 0 5px 1px; vertical-align: bottom; }
          .line-xs { min-width: 36px; }
          .line-sm { min-width: 62px; }
          .line-md { min-width: 88px; }
          .line-lg { min-width: 260px; }
          .line-xl { min-width: 270px; }
          .top-section { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr) 310px; margin-top: 4px; }
          .field-row { margin-bottom: 4px; white-space: nowrap; }
          .approval-box { border: 1px solid #111; display: grid; grid-template-columns: 1fr 1fr; }
          .approval-cell { min-height: 96px; padding: 3px 6px; text-align: center; }
          .approval-cell + .approval-cell { border-left: 1px solid #111; }
          .approval-title { border-bottom: 1px solid #111; font-size: 11px; font-weight: 700; margin: -3px -6px 38px; padding: 3px 2px; white-space: nowrap; }
          .approval-sign-line { border-bottom: 1px solid #111; margin: 0 auto 9px; width: 82%; }
          .approval-date-line { font-size: 11px; line-height: 1; white-space: nowrap; }
          table { border-collapse: collapse; margin-top: 8px; page-break-inside: auto; width: 100%; }
          thead { display: table-header-group; }
          tr { page-break-after: auto; page-break-inside: avoid; }
th, td { border: 1px solid #111; font-size: 10px; height: 40px; padding: 3px 4px; text-align: center; vertical-align: middle; overflow-wrap: anywhere; word-break: break-word; }
          th { font-size: 11px; font-weight: 800; text-align: center; }
          .center { text-align: center; }
          .remark-cell { text-align: left; white-space: pre-line; }
          .receive-section { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr) 310px; margin-top: 8px; padding-top: 8px; }
          .receiver-fields { padding-top: 8px; }
          .receiver-fields .field-row { margin-bottom: 10px; }
          .receiver-fields .field-row:last-child { margin-bottom: 0; }
          .remark-extra-line { margin-left: 0; margin-top: 6px; }
          .remark-extra-line .remark-line { max-width: 365px; width: 365px; }
          .bottom-sign-box { border: 1px solid #111; display: grid; grid-template-columns: 1fr 1fr; min-height: 90px; }
          .bottom-sign-box .approval-sign-line { margin-bottom: 9px; }
          .bottom-sign-cell { padding: 0 8px 6px; text-align: center; }
          .bottom-sign-cell + .bottom-sign-cell { border-left: 1px solid #111; }
          .bottom-sign-title { align-items: center; border-bottom: 1px solid #111; box-sizing: border-box; display: flex; font-size: 11px; font-weight: 700; height: 22px; justify-content: center; margin: 0 -8px 38px; padding: 4px 2px; white-space: nowrap; }
          .remark-line { display: inline-block; margin-left: 6px; max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; width: 300px; }
          .print-value { font-weight: 700; }
          @media print {
            body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .sheet { border: 2px solid #111; }
          }
        </style>
      </head>
      <body>
        <main class="sheet">
          <div class="urgent-stamp">${escapeHtml(slipStamp)}</div>
          <div class="document-no">เลขที่เอกสาร <span class="line line-md">${escapeHtml(row.requestNo || '')}</span>${barcodeImage ? `<img class="document-barcode" src="${barcodeImage}" alt="${escapeHtml(row.requestNo)}" />` : ''}</div>
          <div class="title">${documentTitle}</div>
          <div class="subtitle">แผนกธุรการ ฝ่ายทรัพยากรบุคคล</div>

          <section class="top-section">
            <div>
              <div class="field-row">
                วันที่ส่งใบเบิก
                <span class="line line-xs print-value">${escapeHtml(requestDay)}</span>
                /
                <span class="line line-xs print-value">${escapeHtml(requestMonth)}</span>
                /
                <span class="line line-sm print-value">${escapeHtml(requestYear)}</span>
                เวลา
                <span class="line line-sm print-value">${escapeHtml(requestTime)}</span>
                น.
              </div>
              <div class="field-row">ชื่อ-สกุล ผู้ขอเบิก <span class="line line-xl print-value">${escapeHtml(row.employeeName || '')}</span> รหัสพนักงาน <span class="request-employee-id">${escapeHtml(formatSlipEmployeeId(row))}</span></div>
              <div class="field-row">
                ฝ่าย
                <span class="line line-md print-value">${escapeHtml(row.division || '')}</span>
                แผนก
                <span class="line line-md print-value">${escapeHtml(row.department || '')}</span>
                หน่วย
                <span class="line line-md print-value">${escapeHtml(row.unitName || row.unitRef || '')}</span>
              </div>
            </div>

            <div class="approval-box">
              <div class="approval-cell">
                <div class="approval-title">ผู้อนุมัติ (ผจก. แผนก)</div>
                <div class="approval-sign-line"></div>
                <div class="approval-date-line">____ / ____ / ____</div>
              </div>
              <div class="approval-cell">
                <div class="approval-title">ผู้อนุมัติ (รอง/ผจก.ฝ่าย)</div>
                <div class="approval-sign-line"></div>
                <div class="approval-date-line">____ / ____ / ____</div>
              </div>
            </div>
          </section>

          <table>
            <thead>
              <tr>
                <th style="width: 48px;">ลำดับ</th>
                <th style="width: 124px;">หมวด</th>
                <th style="width: 155px;">รายการ</th>
                <th style="width: 56px;">จำนวน</th>
                ${showBacklogColumns ? '<th style="width: 58px;">ค้าง</th>' : ''}
                <th style="width: 60px;">หน่วยนับ</th>
                <th style="width: ${showBacklogColumns ? 165 : 190}px;">หมายเหตุ</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>

          <section class="receive-section">
            <div class="receiver-fields">
              <div class="field-row">
                วันที่รับของ
                <span class="line line-xs"></span>
                /
                <span class="line line-xs"></span>
                /
                <span class="line line-sm"></span>
                เวลา
                <span class="line line-sm"></span>
                น.
              </div>
              <div class="field-row">ชื่อ-สกุล ผู้รับของ <span class="line line-lg"></span></div>
              <div class="field-row">หมายเหตุ <span class="line remark-line">${escapeHtml(requestRemark)}</span></div>
              <div class="remark-extra-line"><span class="line remark-line"></span></div>
            </div>

            <div class="bottom-sign-box">
              <div class="bottom-sign-cell">
                <div class="bottom-sign-title">ผู้รับของ</div>
                <div class="approval-sign-line"></div>
                <div class="approval-date-line">____ / ____ / ____</div>
              </div>
              <div class="bottom-sign-cell">
                <div class="bottom-sign-title">ผู้จ่าย (เจ้าหน้าที่ธุรการ)</div>
                <div class="approval-sign-line"></div>
                <div class="approval-date-line">____ / ____ / ____</div>
              </div>
            </div>
          </section>
        </main>
        <script>window.onload = () => { window.print() }</script>
      </body>
    </html>
  `)
  installReportPrinting(printWindow)
  printWindow.document.close()
}

// Use real borders for each rendered line; canvas does not support underline offsets.
function drawUnitNameLines(root) {
  const doc = root.ownerDocument || root
  root.querySelectorAll('.request-pdf-unit-rule').forEach((line) => line.remove())
  root.querySelectorAll('.request-pdf-organization').forEach((organization) => {
    const name = organization.querySelector('.request-pdf-unit-name')
    const reference = organization.querySelector('.request-pdf-org-field .request-pdf-line')
    if (!name || !reference) return
    const range = doc.createRange()
    range.selectNodeContents(name)
    const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0)
    if (!rects.length) return
    const origin = organization.getBoundingClientRect()
    const referenceBottom = reference.getBoundingClientRect().bottom
    const firstTop = rects[0].top
    const lines = []
    rects.forEach((rect) => {
      const existing = lines.find((line) => Math.abs(line.top - rect.top) < 2)
      if (existing) { existing.left = Math.min(existing.left, rect.left); existing.right = Math.max(existing.right, rect.right) }
      else lines.push({ top: rect.top, left: rect.left, right: rect.right })
    })
    lines.forEach((rect) => {
      const line = doc.createElement('span')
      line.className = 'request-pdf-unit-rule'
      line.style.cssText = `position:absolute;pointer-events:none;border-bottom:1px solid #111;height:0;left:${rect.left - origin.left}px;top:${referenceBottom - origin.top - 1 + rect.top - firstTop}px;width:${rect.right - rect.left}px;`
      organization.appendChild(line)
    })
  })
}

function buildRequestPdfHtml(row) {
  const requestRemark = getRequestSlipRemark(row)
  const escapeHtml = (value) =>
    String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;')

  const {
    day: requestDay,
    month: requestMonth,
    time: requestTime,
    year: requestYear,
  } = getThailandDateParts(row.createdAt)
  const { rows: slipRows } = getHistorySlipRows(row)
  const modeConfig = getSlipModeConfig()
  const isBacklogDocument = Number(row.statusId ?? row.StatusId ?? 0)
    === 8 || String(row.status ?? row.Status ?? '').includes('ค้าง')
  const documentTitle = row.isHousekeeping ?? row.IsHousekeeping ? 'ใบเบิกงานบ้าน' : 'ใบเบิกของ'
  const displayRows = getSlipRowsForMode(slipRows, isBacklogDocument)
  const showBacklogColumns = isBacklogDocument

  if (displayRows.length === 0) {
    return ''
  }

  const slipStamp = getRequestSlipStamp(row) || modeConfig.stampFallback
  const slipStampColor = getRequestSlipStampColor(slipStamp)
  const unitName = String(row.unitName || row.unitRef || '')
  const barcodeImage = createRequestBarcodeDataUrl(row.requestNo)
  const rowsHtml = displayRows
    .map(
      (item, index) => `
        <tr>
          <td class="center">${index + 1}</td>
          <td style="text-align: left;">${escapeHtml(item.category)}</td>
          <td style="text-align: left;">${escapeHtml(item.productName)}</td>
          <td style="text-align: right;">${item.displayQty.toLocaleString('th-TH')}</td>
          ${showBacklogColumns ? `<td style="text-align: right;">${item.backlogQty.toLocaleString('th-TH')}</td>` : ''}
          <td class="center">${escapeHtml(item.unit)}</td>
          <td class="request-pdf-remark-cell">${escapeHtml(item.remark || '')}</td>
        </tr>
      `,
    )
    .join('')
+ Array.from({ length: Math.max(0, 15 - displayRows.length) }, (_, index) => `
      <tr>
        <td class="center">${displayRows.length + index + 1}</td>
        <td></td><td></td><td></td>${showBacklogColumns ? '<td></td>' : ''}<td></td><td></td>
      </tr>
    `).join('')

  return `
    <style>
      .request-pdf-sheet {
        background: #fff;
        border: 2px solid #111;
        box-sizing: border-box;
        color: #000;
        display: flex;
        flex-direction: column;
        margin: 0 auto;
        font-family: Tahoma, Arial, sans-serif;
        font-size: 15px;
        justify-content: center;
        min-height: 1138px;
        padding: 11px 4px;
        position: relative;
        width: 794px;
      }
      .request-pdf-urgent {
        border: 2px solid ${slipStampColor};
        color: ${slipStampColor};
        display: ${slipStamp ? 'inline-flex' : 'none'};
        font-size: 16px;
        max-width: 60%;
        font-weight: 900;
        left: 22px;
        letter-spacing: 1px;
        line-height: 1.35;
        padding: 6px 14px;
        position: absolute;
        top: 19px;
      }
      .request-pdf-docno { position: absolute; right: 19px; text-align: right; top: 19px; }
      .request-pdf-barcode { display: block; height: 28px; margin: 9px 0 0 auto; width: 145px; }
      .request-pdf-title { font-size: 28px; font-weight: 900; line-height: 1.1; margin-top: 20px; text-align: center; }
      .request-pdf-subtitle { margin-bottom: 4px; text-align: center; }
      .request-pdf-line {
        border-bottom: 1px solid #111;
        display: inline-block;
        min-height: 17px;
        padding: 0 5px 1px;
        vertical-align: bottom;
      }
        .request-pdf-line01 {
        border-bottom: 1px solid #111;
        display: inline-block;
        min-height: 10px;
        padding: 0 5px 1px;
        vertical-align: bottom;
      }
      .request-pdf-xs { min-width: 36px; }
      .request-pdf-sm { min-width: 62px; }
      .request-pdf-md { min-width: 88px; }
      .request-pdf-lg { min-width: 260px; }
      .request-pdf-xl { min-width: 270px; }
      .request-pdf-requester { display: flex; align-items: baseline; gap: 4px; font-size: 12px; }
      .request-pdf-requester .request-pdf-xl { flex: 1; min-width: 0; white-space: normal; overflow-wrap: anywhere; }
      .request-employee-id { border-bottom: 1px solid #111; padding: 0 4px; font-weight: 700; }
      .request-pdf-top { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr) 310px; margin-top: 4px; }
      .request-pdf-row { margin-bottom: 4px; white-space: nowrap; }
      .request-pdf-organization { display: block; font-size: 13px; line-height: 24px; white-space: normal; overflow-wrap: anywhere; }
      .request-pdf-organization .request-pdf-value { font-size: 13px; }
      .request-pdf-organization .request-pdf-org-field { white-space: nowrap; }
      .request-pdf-organization .request-pdf-org-field .request-pdf-line { min-width: 60px; }
      .request-pdf-organization .request-pdf-unit { display: inline; white-space: normal; }
      .request-pdf-organization { position: relative; }
      .request-pdf-organization .request-pdf-unit-name { overflow-wrap: anywhere; text-decoration: none; }
      .request-pdf-approval { border: 1px solid #111; display: grid; grid-template-columns: 1fr 1fr; }
      .request-pdf-approval-cell { min-height: 96px; padding: 3px 6px; text-align: center; }
      .request-pdf-approval-cell + .request-pdf-approval-cell { border-left: 1px solid #111; }
      .request-pdf-approval-title { border-bottom: 1px solid #111; font-size: 11px; font-weight: 700; margin: -3px -6px 38px; padding: 3px 2px; white-space: nowrap; }
      .request-pdf-sign-line { border-bottom: 1px solid #111; margin: 0 auto 9px; width: 82%; }
      .request-pdf-date-line { font-size: 11px; line-height: 1; white-space: nowrap; }
      .request-pdf-table { border-collapse: collapse; margin-top: 8px; width: 100%; }
      .request-pdf-table th,
.request-pdf-table td { border: 1px solid #111; font-size: 10px; height: 40px; padding: 3px 4px; text-align: center; vertical-align: middle; overflow-wrap: anywhere; word-break: break-word; }
      .request-pdf-table th { font-size: 11px; font-weight: 800; text-align: center; }
      .request-pdf-table .request-pdf-remark-cell { text-align: left; white-space: pre-line; }
      .center { text-align: center; }
      .request-pdf-receive { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr) 310px; margin-top: 8px; padding-top: 8px; }
      .request-pdf-receiver-fields { padding-top: 8px; }
      .request-pdf-receiver-fields .request-pdf-row { margin-bottom: 10px; }
      .request-pdf-receiver-fields .request-pdf-row:last-child { margin-bottom: 0; }
      .request-pdf-remark-extra { margin-left: 0; margin-top: 6px; }
      .request-pdf-remark-extra .request-pdf-remark { max-width: 365px; width: 365px; }
      .request-pdf-bottom-box { border: 1px solid #111; display: grid; grid-template-columns: 1fr 1fr; min-height: 90px; }
      .request-pdf-bottom-box .request-pdf-sign-line { margin-bottom: 9px; }
      .request-pdf-bottom-cell { padding: 0 8px 6px; text-align: center; }
      .request-pdf-bottom-cell + .request-pdf-bottom-cell { border-left: 1px solid #111; }
      .request-pdf-bottom-title { align-items: center; border-bottom: 1px solid #111; box-sizing: border-box; display: flex; font-size: 11px; font-weight: 700; height: 22px; justify-content: center; margin: 0 -8px 38px; padding: 4px 2px; white-space: nowrap; }
      .request-pdf-remark { display: inline-block; margin-left: 6px; max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; width: 300px; }
      .request-pdf-value { font-weight: 700; }
    </style>
    <main class="request-pdf-sheet">
      <div class="request-pdf-urgent">${escapeHtml(slipStamp)}</div>
      <div class="request-pdf-docno">เลขที่เอกสาร <span class="request-pdf-line request-pdf-md">${escapeHtml(row.requestNo || '')}</span>${barcodeImage ? `<img class="request-pdf-barcode" src="${barcodeImage}" alt="${escapeHtml(row.requestNo)}" />` : ''}</div>
      <div class="request-pdf-title">${documentTitle}</div>
      <div class="request-pdf-subtitle">แผนกธุรการ ฝ่ายทรัพยากรบุคคล</div>

      <section class="request-pdf-top">
        <div>
          <div class="request-pdf-row">
            วันที่ส่งใบเบิก
            <span class="request-pdf-line request-pdf-xs request-pdf-value">${escapeHtml(requestDay)}</span>
            /
            <span class="request-pdf-line request-pdf-xs request-pdf-value">${escapeHtml(requestMonth)}</span>
            /
            <span class="request-pdf-line request-pdf-sm request-pdf-value">${escapeHtml(requestYear)}</span>
            เวลา
            <span class="request-pdf-line request-pdf-sm request-pdf-value">${escapeHtml(requestTime)}</span>
            น.
          </div>
          <div class="request-pdf-row request-pdf-requester">ชื่อ-สกุล ผู้ขอเบิก <span class="request-pdf-line request-pdf-xl request-pdf-value">${escapeHtml(row.employeeName || '')}</span> รหัสพนักงาน <span class="request-employee-id">${escapeHtml(formatSlipEmployeeId(row))}</span></div>
          <div class="request-pdf-row request-pdf-organization">
            <span class="request-pdf-org-field">ฝ่าย <span class="request-pdf-line request-pdf-md request-pdf-value">${escapeHtml(row.division || '')}</span></span>
            <span class="request-pdf-org-field">แผนก <span class="request-pdf-line request-pdf-md request-pdf-value">${escapeHtml(row.department || '')}</span></span>
            <span class="request-pdf-unit">หน่วย <span class="request-pdf-unit-name request-pdf-value">${escapeHtml(unitName)}</span></span>
          </div>
        </div>

        <div class="request-pdf-approval">
          <div class="request-pdf-approval-cell">
            <div class="request-pdf-approval-title">ผู้อนุมัติ (ผจก. แผนก)</div>
            <div class="request-pdf-sign-line"></div>
            <div class="request-pdf-date-line">____ / ____ / ____</div>
          </div>
          <div class="request-pdf-approval-cell">
            <div class="request-pdf-approval-title">ผู้อนุมัติ (รอง/ผจก.ฝ่าย)</div>
            <div class="request-pdf-sign-line"></div>
            <div class="request-pdf-date-line">____ / ____ / ____</div>
          </div>
        </div>
      </section>

      <table class="request-pdf-table">
        <thead>
          <tr>
            <th style="width: 48px;">ลำดับ</th>
            <th style="width: 124px;">หมวด</th>
            <th style="width: 155px;">รายการ</th>
            <th style="width: 56px;">จำนวน</th>
            ${showBacklogColumns ? '<th style="width: 58px;">ค้าง</th>' : ''}
            <th style="width: 60px;">หน่วยนับ</th>
            <th style="width: ${showBacklogColumns ? 165 : 190}px;">หมายเหตุ</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <section class="request-pdf-receive">
        <div class="request-pdf-receiver-fields">
          <div class="request-pdf-row">
            วันที่รับของ
            <span class="request-pdf-line request-pdf-xs"></span>
            /
            <span class="request-pdf-line request-pdf-xs"></span>
            /
            <span class="request-pdf-line request-pdf-sm"></span>
            เวลา
            <span class="request-pdf-line request-pdf-sm"></span>
            น.
          </div>
          <div class="request-pdf-row">ชื่อ-สกุล ผู้รับของ <span class="request-pdf-line request-pdf-lg"></span></div>
          <div class="request-pdf-row">หมายเหตุ <span class="request-pdf-line request-pdf-remark">${escapeHtml(requestRemark)}</span></div>
          <div class="request-pdf-remark-extra"><span class="request-pdf-line request-pdf-remark"></span></div>
        </div>
        <div class="request-pdf-bottom-box">
          <div class="request-pdf-bottom-cell">
            <div class="request-pdf-bottom-title">ผู้รับของ</div>
            <div class="request-pdf-sign-line"></div>
            <div class="request-pdf-date-line">____ / ____ / ____</div>
          </div>
          <div class="request-pdf-bottom-cell">
            <div class="request-pdf-bottom-title">ผู้จ่าย (เจ้าหน้าที่ธุรการ)</div>
            <div class="request-pdf-sign-line"></div>
            <div class="request-pdf-date-line">____ / ____ / ____</div>
          </div>
        </div>
      </section>
    </main>
  `
}

export function printHistorySlip(row) {
  if (!row) return

  const html = buildRequestPdfHtml(row)
  if (!html) {
    window.alert('ไม่มีรายการสำหรับพิมพ์ใบนี้')
    return
  }

  const printWindow = window.open('', '_blank', 'width=900,height=900')
  if (!printWindow) return

  printWindow.document.write(`
    <!doctype html>
    <html lang="th">
      <head>
        <meta charset="utf-8" />
        <title>${row.isHousekeeping ?? row.IsHousekeeping ? 'ใบเบิกงานบ้าน' : 'ใบเบิกของ'}</title>
        <style>
          @page { size: A4 portrait; margin: 0; }
          body { margin: 0; }
        </style>
      </head>
      <body>
        ${html}
        <script>window.onload = async () => { await document.fonts.ready; (${drawUnitNameLines.toString()})(document); window.print() }</script>
      </body>
    </html>
  `)
  installReportPrinting(printWindow)
  printWindow.document.close()
}

export async function downloadHistorySlipPdf(row) {
  if (!row) {
    return
  }

  const html = buildRequestPdfHtml(row)

  if (!html) {
    window.alert('ไม่มีรายการสำหรับดาวน์โหลด PDF ใบนี้')
    return
  }

  const [{ jsPDF }, html2canvasModule] = await Promise.all([
    import('jspdf'),
    import('html2canvas'),
  ])
  const html2canvas = html2canvasModule.default
  const container = document.createElement('div')

  container.style.background = '#ffffff'
  container.style.left = '-10000px'
  container.style.position = 'fixed'
  container.style.top = '0'
  container.style.width = '794px'
  container.innerHTML = html
  document.body.appendChild(container)

  try {
    const requestSheet = container.querySelector('.request-pdf-sheet')
    clampReportTableCells(requestSheet)
    await document.fonts.ready
    drawUnitNameLines(requestSheet)
    const canvas = await html2canvas(requestSheet, {
      backgroundColor: '#ffffff',
      scale: 2,
      useCORS: true,
    })
    const pdf = new jsPDF('p', 'mm', 'a4')
    pdf.setDisplayMode('100%')
    const sheet = container.querySelector('.request-pdf-sheet')
    const header = container.querySelector('.request-pdf-top')
    const repeatHeaderHeight = Math.ceil((header.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top)
      * canvas.width / sheet.getBoundingClientRect().width)
    addReportCanvas(pdf, canvas, { landscape: false, repeatHeaderHeight })

    pdf.save(`${row.requestNo || 'request-slip'}.pdf`)
  } finally {
    document.body.removeChild(container)
  }
}

function RequestHistoryPage() {
  const employee = useRequestAuthStore((state) => state.employee)
  const [rows, setRows] = useState([])
  const [loadError, setLoadError] = useState('')
  const [selectedRow, setSelectedRow] = useState(null)
  const [remarkRow, setRemarkRow] = useState(null)
  const [endDate, setEndDate] = useState(() => dayjs().format('YYYY-MM-DD'))
  const [startDate, setStartDate] = useState(() => dayjs().subtract(1, 'month').format('YYYY-MM-DD'))
  const department = employee?.department ?? ''
  const unitRef = employee?.unitRef ?? employee?.UnitRef ?? ''

  const loadRows = useCallback(async () => {
    setLoadError('')

    try {
      const data = await getRequisitions({ department, unitRef })
      const normalizedRows = (data ?? []).map(normalizeRequisition)

      setRows(normalizedRows.filter((row) => department && row.department === department && (!unitRef || row.unitRef === unitRef)))
    } catch {
      setLoadError('โหลดประวัติคำขอเบิกไม่สำเร็จ กรุณาตรวจสอบ Backend API')
      setRows([])
    }
  }, [department, unitRef])

  useEffect(() => {
    loadRows()
  }, [loadRows])

  const dateError = !startDate || !endDate
    ? 'กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด'
    : endDate < startDate ? 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น' : ''
  const filteredRows = dateError ? [] : rows.filter((row) => {
    if (!row.createdAt) return false
    const parts = getThailandDateParts(row.createdAt)
    const date = `${Number(parts.year) - 543}-${parts.month}-${parts.day}`
    return date >= startDate && date <= endDate
  })
  const getStatusCount = (statusId) => filteredRows.filter((row) => row.statusId === statusId).length

  const requestStatusStyle = (row) => {
    const meta = getRequestStatusMeta(row)

    return { backgroundColor: meta.chip, color: '#fff', label: meta.label }
  }

  const requestStatusCards = [
    {
      background: 'linear-gradient(135deg, #eff6ff 0%, #ffffff 100%)',
      border: '#bfdbfe',
      count: filteredRows.length,
      label: 'ทั้งหมด',
    },
    {
      ...REQUEST_STATUS_META[10],
      count: getStatusCount(10),
    },
    {
      ...REQUEST_STATUS_META[6],
      count: getStatusCount(6),
    },
    {
      ...REQUEST_STATUS_META[8],
      count: getStatusCount(8),
    },
    {
      ...REQUEST_STATUS_META[7],
      count: getStatusCount(7),
    },
    {
      ...REQUEST_STATUS_META[9],
      count: getStatusCount(9),
    },
  ]

  const columns = [
    {
      key: 'createdAt',
      label: 'วันที่ขอเบิก',
      width: 170,
      value: (row) => formatDisplayDateTime(row.createdAt),
      sortValue: (row) => Number(row.headerId ?? 0),
    },
    { key: 'requestNo', label: 'เลขที่คำขอ', width: 150 },
    { key: 'employeeName', label: 'ผู้ขอเบิก', width: 160, align: 'center', wrap: true },
    { key: 'department', label: 'แผนก', width: 120, align: 'center' },
    { key: 'unitName', label: 'หน่วยงาน', width: 160, align: 'center' },
    {
      key: 'isUrgent',
      label: 'เบิกด่วน',
      width: 100,
      align: 'center',
      value: (row) => (row.isUrgent ? 'เบิกด่วน' : ''),
      render: (row) => (
        row.isUrgent ? (
          <Chip color="error" icon={<Zap size={14} />} label="ด่วน" size="small" sx={{ fontWeight: 900 }} />
        ) : (
          <Typography sx={{ color: '#94a3b8', fontSize: 13 }}>-</Typography>
        )
      ),
    },
    {
      key: 'status',
      label: 'สถานะ',
      width: 220,
      minWidth: 220,
      value: (row) => getRequestStatusMeta(row).label,
      render: (row) => {
        const statusStyle = requestStatusStyle(row)
        const hasBacklogAndPartial = Number(row.statusId) === 8 && isPartiallyAllowedRequisition(row)

        if (hasBacklogAndPartial) {
          return (
            <Box sx={{ display: 'flex', justifyContent: 'center', width: '100%' }}>
              <Stack alignItems="center" direction="row" spacing={0.5}>
                <Chip label="ค้าง" size="small" sx={{ bgcolor: '#f97316', color: '#fff', fontWeight: 800 }} />
                <Chip label="เบิกได้บางส่วน" size="small" sx={{ bgcolor: '#0e7490', color: '#fff', fontWeight: 800 }} />
              </Stack>
            </Box>
          )
        }

        return (
          <Chip
            label={statusStyle.label}
            size="small"
            sx={{
              backgroundColor: statusStyle.backgroundColor,
              height: 'auto',
              maxWidth: '100%',
              '& .MuiChip-label': { whiteSpace: 'nowrap', py: 0.5 },
              color: statusStyle.color,
              fontWeight: 800,
            }}
          />
        )
      },
    },
    {
      key: 'waitingDuration',
      label: 'ระยะเวลารอ',
      width: 125,
      align: 'center',
      value: (row) => ([6, 8].includes(row.statusId) && row.approvedAt ? getElapsedDuration(row.approvedAt).label : '-'),
      sortValue: (row) => {
        if (![6, 8].includes(row.statusId) || !row.approvedAt) return -1

        const elapsed = getElapsedDuration(row.approvedAt)
        return elapsed.days * 24 + elapsed.hours
      },
      render: (row) => ([6, 8].includes(row.statusId) && row.approvedAt ? getElapsedDuration(row.approvedAt).label : '-'),
    },
    { key: 'totalItems', label: 'จำนวนรายการ', width: 130, align: 'center' },
    { key: 'totalQty', label: 'จำนวนรวม', width: 130, align: 'center' },
    {
      key: 'remark',
      label: 'หมายเหตุ',
      width: 150,
      value: (row) => row.remark || '',
      render: (row) =>
        row.remark ? (
          <Button size="small" variant="outlined" onClick={() => setRemarkRow(row)}>
            ดูหมายเหตุ
          </Button>
        ) : (
          <Typography sx={{ color: '#94a3b8', fontSize: 13 }}>-</Typography>
        ),
    },
    {
      key: 'actions',
      label: 'รายการ',
      width: 120,
      searchable: false,
      sortable: false,
      render: (row) => (
          <Button size="small" variant="outlined" onClick={() => setSelectedRow(row)}>
            ดูรายการ
          </Button>
      ),
    },
  ]

  const detailColumns = [
    { key: 'lineNo', label: 'ลำดับ', width: 70 },
    { key: 'code', label: 'รหัสสินค้า', width: 210 },
    { key: 'productName', label: 'ชื่อสินค้า', width: 260, align: 'left', wrap: true },
    { key: 'category', label: 'หมวดหมู่', width: 130 },
    { key: 'quantity', label: 'จำนวนที่ขอ', width: 100, align: 'center' },
    { key: 'fulfilledQty', label: 'จ่ายแล้ว', width: 90, align: 'center' },
    { key: 'backlogQty', label: 'ยังค้าง', width: 90, align: 'center' },
    { key: 'unit', label: 'หน่วย', width: 90, align: 'center' },
    { key: 'denyRemark', label: 'เหตุผลที่ไม่อนุมัติ', width: 220, wrap: true },
  ]

  return (
    <Box>
      <Stack alignItems="flex-start" direction="row" justifyContent="space-between" sx={{ mb: 2, width: '100%' }}>
        <Box>
          <Typography sx={{ fontSize: 24, fontWeight: 900 }}>ประวัติการขอเบิกในแผนก</Typography>
          <Typography sx={{ color: '#64748b', fontSize: 14 }}>
            ดูคำขอเบิกสินค้าและสถานะรายการของทุกคนในแผนกเดียวกัน
          </Typography>
        </Box>
        <Box sx={{ ml: 'auto' }}>
          <Button startIcon={<RefreshCw size={18} />} variant="outlined" onClick={loadRows}>
            รีเฟรช
          </Button>
        </Box>
      </Stack>

      {loadError ? <Alert severity="error" sx={{ mb: 2 }}>{loadError}</Alert> : null}
      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography sx={{ fontWeight: 800, mb: 1.5 }}>ช่วงวันที่ขอเบิก (เริ่มต้นแสดงย้อนหลัง 1 เดือน)</Typography>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <DateInputField label="วันที่เริ่มต้น" size="small" value={startDate} onChange={setStartDate} max={endDate || undefined} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <DateInputField label="วันที่สิ้นสุด" size="small" value={endDate} onChange={setEndDate} min={startDate || undefined} />
            </Grid>
          </Grid>
          {dateError ? <Alert severity="warning" sx={{ mt: 1.5 }}>{dateError}</Alert> : null}
        </CardContent>
      </Card>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        {requestStatusCards.map((card) => (
          <Grid key={card.label} size={{ xs: 12, md: 2 }}>
            <Card sx={{ border: `1px solid ${card.border}`, background: card.background }}>
              <CardContent>
                <Typography sx={{ color: '#475569', fontSize: 13, fontWeight: 800 }}>{card.label}</Typography>
                <Typography sx={{ fontSize: 28, fontWeight: 900 }}>{card.count.toLocaleString('th-TH')}</Typography>
                <Typography sx={{ color: '#64748b', fontSize: 12 }}>จำนวนคำขอ</Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      <Card>
        <CardContent>
          <AppTable
            columns={columns}
            defaultSortField="createdAt"
            defaultSortDirection="desc"
            prioritySortValue={(row) => {
              const statusId = Number(row.statusId)
              const statusPriority = { 10: 4, 6: 3, 8: 2, 9: 0, 7: 0 }[statusId] ?? 0
              const urgentPriority = row.isUrgent && [10, 6, 8].includes(statusId) ? 5 : 0
              return urgentPriority + statusPriority
            }}
            fitToWidth
            maxHeight="calc(100vh - 390px)"
            noDataText="ยังไม่มีประวัติคำขอเบิก"
            rows={filteredRows}
            showGlobalSearch
          />
        </CardContent>
      </Card>

      <Dialog
        fullWidth
        maxWidth="xl"
        open={Boolean(selectedRow)}
        PaperProps={{ sx: { maxWidth: '1440px', width: '96vw' } }}
        onClose={() => setSelectedRow(null)}
      >
        <DialogTitle sx={{ alignItems: 'center', display: 'flex', gap: 1 }}>
          <ClipboardList size={22} />
          รายละเอียดคำขอเบิก
        </DialogTitle>
        <DialogContent>
          {selectedRow ? (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, md: 'auto' }}>
                  <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>เลขที่คำขอ</Typography>
                  <Typography sx={{ fontWeight: 900 }}>{selectedRow.requestNo || '-'}</Typography>
                </Grid>
                <Grid size={{ xs: 12, md: 'auto' }}>
                  <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>วันที่ขอเบิก</Typography>
                  <Typography sx={{ fontWeight: 900 }}>{formatDisplayDateTime(selectedRow.createdAt)}</Typography>
                </Grid>
                <Grid size={{ xs: 12, md: 'grow' }} sx={{ pl: { md: 3 } }}>
                  <Grid container columnSpacing={2} rowSpacing={1}>
                    <Grid size={{ xs: 4, sm: 2 }}>
                      <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>ฝ่าย</Typography>
                      <Typography sx={{ fontWeight: 900 }}>{selectedRow.division || '-'}</Typography>
                    </Grid>
                    <Grid size={{ xs: 4, sm: 2 }}>
                      <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>แผนก</Typography>
                      <Typography sx={{ fontWeight: 900 }}>{selectedRow.department || '-'}</Typography>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 8 }}>
                      <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>หน่วยงาน</Typography>
                      <Typography sx={{ fontWeight: 900, overflowWrap: 'anywhere' }}>
                        {selectedRow.unitName || selectedRow.unitRef || '-'}
                      </Typography>
                    </Grid>
                  </Grid>
                </Grid>
                <Grid size={{ xs: 12, md: 'auto' }}>
                  <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>สถานะ</Typography>
                  <Chip
                    label={getRequestStatusMeta(selectedRow).label}
                    size="small"
                    sx={{
                      backgroundColor: getRequestStatusMeta(selectedRow).chip,
                      height: 'auto',
                      '& .MuiChip-label': { whiteSpace: 'normal', py: 0.5 },
                      color: '#fff',
                      fontWeight: 800,
                    }}
                  />
                </Grid>
              </Grid>
              {selectedRow.isUrgent ? (
                <Alert severity="warning">
                  <Typography sx={{ fontWeight: 900 }}>เบิกด่วน</Typography>
                  <Typography sx={{ fontSize: 13 }}>
                    {selectedRow.urgentRemark || 'ไม่ระบุเหตุผล'}
                  </Typography>
                </Alert>
              ) : null}
              {selectedRow.isHousekeeping ? <Alert severity="info">ประเภทงาน: งานบ้าน</Alert> : null}
              {selectedRow.remark ? <Alert severity="info">{selectedRow.remark}</Alert> : null}
              {selectedRow.statusId === 8 || selectedRow.backlogReason ? (
                <Alert severity="warning">เหตุผลที่ยังไม่จ่าย: {selectedRow.backlogReason || 'ยังไม่ได้ระบุเหตุผล'}</Alert>
              ) : null}
              {selectedRow.statusId === 9 && selectedRow.denialReason ? (
                <Alert severity="error">เหตุผลที่ไม่อนุมัติทั้งคำขอ: {selectedRow.denialReason}</Alert>
              ) : null}
              <AppTable
                columns={selectedRow.statusId === 9 && selectedRow.denialReason && selectedRow.items.every((item) => item.denyRemark === selectedRow.denialReason)
                  ? detailColumns.filter((column) => column.key !== 'denyRemark')
                  : detailColumns}
                getRowSx={(item) => {
                  const denied = selectedRow.statusId === 9 || Number(item.deniedQty) > 0
                  const pending = Number(item.backlogQty) > 0
                  const background = denied ? '#fef2f2' : pending ? '#fff7ed' : '#f0fdf4'
                  const hover = denied ? '#fee2e2' : pending ? '#ffedd5' : '#dcfce7'
                  return {
                    backgroundColor: background,
                    '&.MuiTableRow-hover:hover': { backgroundColor: hover },
                  }
                }}
                fitToWidth
                maxHeight={360}
                noDataText="ไม่มีรายการสินค้า"
                rows={(selectedRow.items ?? []).map((item) => ({
                  category: item.category ?? item.Category ?? '',
                  code: item.code ?? item.Code ?? '',
                  detailId: item.detailId ?? item.DetailId ?? '',
                  lineNo: item.lineNo ?? item.LineNo ?? '',
                  productName: item.productName ?? item.ProductName ?? '',
                  quantity: item.quantity ?? item.Quantity ?? '',
                  fulfilledQty: item.fulfilledQty ?? item.FulfilledQty ?? 0,
                  deniedQty: item.deniedQty ?? item.DeniedQty ?? 0,
                  denyRemark: item.denyRemark ?? item.DenyRemark ?? '',
                  backlogQty: item.backlogQty ?? item.BacklogQty ?? 0,
                  unit: item.unit ?? item.Unit ?? '',
                }))}
                rowKey="detailId"
                showGlobalSearch={false}
              />
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          {selectedRow?.statusId !== 8 ? (
            <>
              <Button
                startIcon={<Printer size={18} />}
                variant="outlined"
                onClick={() => printHistorySlip(selectedRow)}
              >
                พิมพ์ใบคำขอ
              </Button>
              <Button
                startIcon={<FileDown size={18} />}
                variant="outlined"
                onClick={() => downloadHistorySlipPdf(buildPrintableRowWithBacklog(selectedRow, rows))}
              >
                ดาวน์โหลด PDF
              </Button>
            </>
          ) : null}
          <Button variant="contained" onClick={() => setSelectedRow(null)}>
            ปิด
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog fullWidth maxWidth="sm" open={Boolean(remarkRow)} onClose={() => setRemarkRow(null)}>
        <DialogTitle>หมายเหตุ</DialogTitle>
        <DialogContent>
          {remarkRow ? (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <Box>
                <Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 800 }}>เลขที่คำขอ</Typography>
                <Typography sx={{ fontWeight: 900 }}>{remarkRow.requestNo || '-'}</Typography>
              </Box>
              <Box
                sx={{
                  bgcolor: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: 1.5,
                  color: '#0f172a',
                  lineHeight: 1.8,
                  minHeight: 120,
                  p: 2,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {remarkRow.remark}
              </Box>
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="contained" onClick={() => setRemarkRow(null)}>
            ปิด
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

export default RequestHistoryPage
