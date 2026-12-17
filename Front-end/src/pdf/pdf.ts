// Xuất PDF thật bằng thư viện pdfmake (chữ chọn / tìm được, font Roboto đủ dấu tiếng Việt). Thư viện chỉ tải khi bấm xuất.
import type { Content, ContextPageSize, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces'
import { BRAND } from '../constants/brand'
import { dateTime } from '../utils/format'

export const C = { brand: '#6d28d9', ink: '#0f172a', text: '#334155', muted: '#64748b', line: '#cbd5e1', soft: '#f1f5f9', tint: '#f5f3ff', red: '#b91c1c', green: '#047857', amber: '#b45309' }

const LOGO = `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="11" fill="${C.brand}"/><g fill="#ffffff"><rect x="11" y="10" width="4.8" height="20" rx="2.4"/><rect x="11" y="10" width="18" height="4.8" rx="2.4"/><rect x="11" y="17.6" width="11" height="4.8" rx="2.4"/><rect x="11" y="25.2" width="18" height="4.8" rx="2.4"/></g><circle cx="27.4" cy="20" r="2.7" fill="#fb923c"/></svg>`

export interface PdfDoc { title: string; file: string; code?: string; subtitle?: string; content: Content[]; /** Dòng cảnh báo in ở chân mọi trang (bản nội bộ) */ stamp?: string; landscape?: boolean }

export const vnd = (value: number | null | undefined) => (value == null ? '—' : `${value < 0 ? '−' : ''}${Math.abs(Math.round(value)).toLocaleString('vi-VN')}`)

export const heading = (text: string): Content => ({ text, style: 'h2' })
export const para = (label: string, text?: string | null): Content[] => (text?.trim() ? [{ text: [{ text: `${label}: `, bold: true, color: C.ink }, text.trim()], margin: [0, 2, 0, 2] }] : [])

/** Hai cột thông tin (khách hàng | sự kiện…) */
export const columns = (...cols: { title: string; lines: (string | undefined | null)[] }[]): Content => ({
  columns: cols.map((c) => ({ stack: [{ text: c.title.toUpperCase(), style: 'label' }, ...c.lines.filter(Boolean).map((line, i) => ({ text: line as string, bold: i === 0, color: i === 0 ? C.ink : C.text, margin: [0, 1, 0, 1] as [number, number, number, number] }))] })),
  columnGap: 24, margin: [0, 0, 0, 12],
})

/** Bảng có hàng tiêu đề lặp lại ở mỗi trang; cột trong `right` căn phải */
export function table(head: string[], widths: (string | number)[], rows: TableCell[][], right: number[] = []): Content {
  const align = (cell: TableCell, i: number): TableCell => {
    const base = typeof cell === 'object' && cell !== null && !Array.isArray(cell) ? cell : { text: String(cell ?? '') }
    return right.includes(i) ? ({ alignment: 'right', ...base } as TableCell) : (base as TableCell)
  }
  return {
    table: { headerRows: 1, dontBreakRows: true, widths, body: [head.map((text, i) => ({ text, style: 'th', alignment: right.includes(i) ? 'right' : 'left' })), ...rows.map((row) => row.map(align))] },
    layout: { hLineWidth: (i: number) => (i === 1 ? 1 : 0.5), vLineWidth: () => 0, hLineColor: (i: number) => (i === 1 ? C.brand : C.line), paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 5, paddingRight: () => 5 },
    margin: [0, 4, 0, 10],
  }
}

/** Hàng ô số liệu lớn */
export const stats = (items: { label: string; value: string; color?: string }[]): Content => ({
  table: { widths: items.map(() => '*'), body: [items.map((s) => ({ stack: [{ text: s.label, fontSize: 7.5, color: C.muted }, { text: s.value, fontSize: 12.5, bold: true, color: s.color ?? C.ink, margin: [0, 2, 0, 0] }], fillColor: C.soft, margin: [4, 4, 4, 4] }))] },
  layout: { hLineWidth: () => 0, vLineWidth: () => 3, vLineColor: () => '#ffffff' }, margin: [0, 4, 0, 10],
})

/** Khối tổng tiền căn phải */
export const totals = (rows: { label: string; value: string; strong?: boolean }[]): Content => ({
  columns: [{ text: '', width: '*' }, {
    width: 250, table: { widths: ['*', 'auto'], body: rows.map((r) => [{ text: r.label, bold: r.strong, color: r.strong ? C.ink : C.muted, fontSize: r.strong ? 11 : 9 }, { text: r.value, alignment: 'right', bold: r.strong, color: r.strong ? C.brand : C.ink, fontSize: r.strong ? 12 : 9 }]) },
    layout: { hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === node.table.body.length - 1 ? 1 : 0), vLineWidth: () => 0, hLineColor: () => C.line, paddingTop: () => 2.5, paddingBottom: () => 2.5 },
  }], margin: [0, 2, 0, 12],
})

/** Chỗ ký tên cuối văn bản */
export const signatures = (...people: { role: string; name?: string }[]): Content => ({
  columns: people.map((p) => ({ stack: [{ text: p.role, bold: true, color: C.ink, alignment: 'center' }, { text: '(Ký, ghi rõ họ tên)', fontSize: 8, color: C.muted, alignment: 'center' }, { text: p.name ?? '', alignment: 'center', margin: [0, 46, 0, 0], bold: true }] })),
  margin: [0, 18, 0, 0], unbreakable: true,
})

function definition(doc: PdfDoc): TDocumentDefinitions {
  const made = dateTime(new Date().toISOString())
  return {
    info: { title: doc.title, author: BRAND.legalName, creator: BRAND.name },
    pageSize: 'A4', pageOrientation: doc.landscape ? 'landscape' : 'portrait', pageMargins: [36, 36, 36, 48],
    defaultStyle: { font: 'Roboto', fontSize: 9, color: C.text, lineHeight: 1.15 },
    styles: {
      h2: { fontSize: 11.5, bold: true, color: C.brand, margin: [0, 10, 0, 4] },
      label: { fontSize: 7.5, bold: true, color: C.muted, margin: [0, 0, 0, 2] },
      th: { fontSize: 8, bold: true, color: C.muted },
    },
    content: [
      { columns: [
        { svg: LOGO, width: 34 },
        { stack: [{ text: BRAND.name, fontSize: 15, bold: true, color: C.ink }, { text: BRAND.legalName, fontSize: 8, color: C.muted }, { text: `${BRAND.address} · ${BRAND.hotline} · ${BRAND.email}`, fontSize: 8, color: C.muted }], margin: [8, 0, 0, 0] },
        { width: 210, stack: [{ text: doc.title.toUpperCase(), fontSize: 11, bold: true, color: C.brand, alignment: 'right' }, ...(doc.code ? [{ text: doc.code, fontSize: 11, bold: true, color: C.ink, alignment: 'right' as const }] : []), ...(doc.subtitle ? [{ text: doc.subtitle, fontSize: 8, color: C.muted, alignment: 'right' as const }] : [])] },
      ] },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: doc.landscape ? 770 : 523, y2: 0, lineWidth: 1.5, lineColor: C.brand }], margin: [0, 8, 0, 12] },
      ...doc.content,
    ],
    footer: (page: number, pages: number, _size?: ContextPageSize) => ({ columns: [{ text: doc.stamp ?? `${BRAND.name} · ${BRAND.tagline}`, color: doc.stamp ? C.red : C.muted, bold: !!doc.stamp, width: '*' }, { text: `In lúc ${made} · Trang ${page}/${pages}`, color: C.muted, alignment: 'right', width: 'auto' }], fontSize: 7.5, margin: [36, 16, 36, 0] }),
  }
}

/** Tạo tệp PDF và tải về máy */
export async function exportPdf(doc: PdfDoc) {
  const [{ default: pdfMake }, { default: vfs }] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')])
  pdfMake.addVirtualFileSystem(vfs)
  const blob = await pdfMake.createPdf(definition(doc)).getBlob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${doc.file.replace(/[\\/:*?"<>|\s]+/g, '-')}.pdf`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
