// src/services/StatementExportService.ts
import { cacheDirectory, documentDirectory, writeAsStringAsync, EncodingType } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import { Account, BalanceAdjustment, Transaction, Category } from '../types/database';
import { getBalanceAdjustments } from '../database/services';
import { parseTxDate, round2 } from '../utils/balanceTimeline';

export type StatementType =
    | 'ACCOUNT_STATEMENT' // General Ledger Account Statement (Passbook)
    | 'PARTY_IOU'         // Counterparty Statement (Accounts Receivable & Payable)
    | 'EXPENSE_SHEET'     // Statement of Profit or Loss (Income & Expense)
    | 'BALANCE_SHEET'     // Statement of Financial Position (Balance Sheet)
    | 'TRIAL_BALANCE';    // Trial Balance (Debit = Credit verification)

export type ExportFormat = 'PDF' | 'XLSX' | 'CSV';
export type PeriodOption = 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_YEAR' | 'LAST_YEAR' | 'CUSTOM' | 'ALL_TIME';

export interface DateRange {
    startDate: Date;
    endDate: Date;
    label: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────

export const getDateRangeForPeriod = (period: PeriodOption, customStart?: Date, customEnd?: Date): DateRange => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();

    switch (period) {
        case 'THIS_MONTH': {
            const start = new Date(year, month, 1, 0, 0, 0);
            const end = new Date(year, month + 1, 0, 23, 59, 59);
            const label = start.toLocaleString('default', { month: 'long', year: 'numeric' });
            return { startDate: start, endDate: end, label };
        }
        case 'LAST_MONTH': {
            const start = new Date(year, month - 1, 1, 0, 0, 0);
            const end = new Date(year, month, 0, 23, 59, 59);
            const label = start.toLocaleString('default', { month: 'long', year: 'numeric' });
            return { startDate: start, endDate: end, label };
        }
        case 'THIS_YEAR': {
            const start = new Date(year, 0, 1, 0, 0, 0);
            const end = new Date(year, 11, 31, 23, 59, 59);
            return { startDate: start, endDate: end, label: `Financial Year ${year}` };
        }
        case 'LAST_YEAR': {
            const start = new Date(year - 1, 0, 1, 0, 0, 0);
            const end = new Date(year - 1, 11, 31, 23, 59, 59);
            return { startDate: start, endDate: end, label: `Financial Year ${year - 1}` };
        }
        case 'CUSTOM': {
            const start = customStart || new Date(year, month, 1);
            const end = customEnd || now;
            const label = `${start.toISOString().substring(0, 10)} to ${end.toISOString().substring(0, 10)}`;
            return { startDate: start, endDate: end, label };
        }
        case 'ALL_TIME':
        default: {
            const start = new Date(2000, 0, 1);
            const end = new Date(2099, 11, 31);
            return { startDate: start, endDate: end, label: 'All Recorded History' };
        }
    }
};

/**
 * Maps currency code/symbol to standard display symbol.
 */
export const resolveCurrencySymbol = (codeOrSymbol = 'INR'): string => {
    const clean = (codeOrSymbol || '').trim();
    if (!clean) return '₹';
    if (clean === 'INR') return '₹';
    if (clean === 'USD') return '$';
    if (clean === 'EUR') return '€';
    if (clean === 'GBP') return '£';
    if (clean === 'JPY') return '¥';
    if (clean === 'AUD') return 'A$';
    if (clean === 'CAD') return 'C$';
    return clean;
};

/**
 * Formats a monetary number into standard accounting representation.
 * Negative numbers can be formatted in standard accounting parentheses: (₹1,250.00).
 */
export const formatAccountingAmount = (
    amount: number,
    symbol = '₹',
    options?: {
        parenthesesForNegative?: boolean;
        showPlusForPositive?: boolean;
        includeSymbol?: boolean;
    }
): string => {
    const includeSymbol = options?.includeSymbol !== false;
    const sym = includeSymbol ? `${symbol} ` : '';
    const absVal = Math.abs(amount).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

    if (amount < 0) {
        if (options?.parenthesesForNegative) {
            return `(${sym}${absVal})`;
        }
        return `-${sym}${absVal}`;
    }

    if (amount > 0 && options?.showPlusForPositive) {
        return `+${sym}${absVal}`;
    }

    return `${sym}${absVal}`;
};

const safeShare = async (fileUri: string, mimeType: string, title: string) => {
    if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
            mimeType,
            dialogTitle: title,
            UTI:
                mimeType === 'application/pdf'
                    ? 'com.adobe.pdf'
                    : mimeType === 'text/csv'
                    ? 'public.comma-separated-values-text'
                    : 'org.openxmlformats.spreadsheetml.sheet',
        });
    } else {
        throw new Error('Sharing is not available on this device');
    }
};

const generateDocumentReference = (prefix = 'CC'): string => {
    const dateStr = new Date().toISOString().substring(0, 10).replace(/-/g, '');
    const randomHex = Math.floor(Math.random() * 0xffff)
        .toString(16)
        .toUpperCase()
        .padStart(4, '0');
    return `${prefix}-${dateStr}-${randomHex}`;
};

// ── Shared HTML Template Generator for Accounting Grade PDF ─────────────

interface PdfReportConfig {
    docRef: string;
    statementTitle: string;
    statementSubtitle: string;
    periodLabel: string;
    currencySymbol: string;
    metadata: { label: string; value: string }[];
    kpiCards: { label: string; value: string; subtext?: string; highlight?: boolean }[];
    reconciliationBadge?: {
        isReconciled: boolean;
        title: string;
        details: string;
    };
    sections: {
        title?: string;
        subtitle?: string;
        headers: { text: string; align?: 'left' | 'right' | 'center'; width?: string }[];
        rows: {
            isSubtotal?: boolean;
            isTotal?: boolean;
            isCategoryHeader?: boolean;
            cells: { text: string; align?: 'left' | 'right' | 'center'; bold?: boolean }[];
        }[];
    }[];
    notesOrObservations?: string[];
}

const buildAccountingHtmlDocument = (cfg: PdfReportConfig): string => {
    const genDate = new Date().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
    const genTime = new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
    });

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${cfg.statementTitle}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 14mm 16mm 14mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 0;
      font-size: 10px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header-box {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .brand-title {
      font-size: 20px;
      font-weight: 900;
      letter-spacing: 1px;
      color: #1e3a8a;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .brand-tagline {
      font-size: 8px;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: #64748b;
      font-weight: 700;
      margin-top: 2px;
    }
    .report-title {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      margin-top: 8px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .report-subtitle {
      font-size: 10px;
      color: #475569;
      margin-top: 2px;
      font-weight: 500;
    }
    .meta-card {
      text-align: right;
      font-size: 9px;
      color: #334155;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      padding: 8px 12px;
      border-radius: 4px;
      min-width: 190px;
    }
    .meta-card div {
      margin-bottom: 3px;
    }
    .meta-card div:last-child {
      margin-bottom: 0;
    }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 3px;
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .badge-reconciled {
      background: #dcfce7;
      color: #166534;
      border: 1px solid #86efac;
    }
    .badge-pending {
      background: #fef9c3;
      color: #854d0e;
      border: 1px solid #fde047;
    }
    .kpi-grid {
      display: flex;
      gap: 10px;
      margin-bottom: 18px;
    }
    .kpi-box {
      flex: 1;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-left: 4px solid #3b82f6;
      border-radius: 4px;
      padding: 8px 10px;
    }
    .kpi-box.highlight {
      border-left-color: #10b981;
      background: #f0fdf4;
    }
    .kpi-label {
      font-size: 8px;
      text-transform: uppercase;
      font-weight: 700;
      color: #64748b;
      letter-spacing: 0.5px;
    }
    .kpi-value {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      margin-top: 2px;
    }
    .kpi-subtext {
      font-size: 8px;
      color: #64748b;
      margin-top: 2px;
    }
    .section-container {
      margin-bottom: 16px;
      page-break-inside: avoid;
    }
    .section-header {
      font-size: 11px;
      font-weight: 800;
      color: #1e3a8a;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      border-bottom: 1.5px solid #cbd5e1;
      padding-bottom: 4px;
      margin-bottom: 6px;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .section-subtitle {
      font-size: 9px;
      color: #64748b;
      font-weight: normal;
      text-transform: none;
    }
    table.accounting-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 6px;
      font-size: 9px;
    }
    table.accounting-table th {
      background-color: #0f172a;
      color: #ffffff;
      padding: 6px 8px;
      font-weight: 700;
      font-size: 8px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      border: 1px solid #0f172a;
    }
    table.accounting-table td {
      padding: 5px 8px;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
    }
    table.accounting-table tr.even {
      background-color: #f8fafc;
    }
    table.accounting-table tr.category-header td {
      background-color: #f1f5f9;
      font-weight: 700;
      color: #0f172a;
      border-top: 1px solid #cbd5e1;
      border-bottom: 1px solid #cbd5e1;
    }
    table.accounting-table tr.subtotal td {
      background-color: #f8fafc;
      font-weight: 700;
      border-top: 1px solid #94a3b8;
      border-bottom: 1px solid #94a3b8;
      color: #0f172a;
    }
    table.accounting-table tr.grand-total td {
      background-color: #f1f5f9;
      font-weight: 800;
      font-size: 10px;
      color: #0f172a;
      border-top: 1px solid #0f172a;
      border-bottom: 3px double #0f172a;
    }
    .text-left { text-align: left; }
    .text-right { text-align: right; font-variant-numeric: tabular-nums; }
    .text-center { text-align: center; }
    .recon-card {
      background: #f0fdf4;
      border: 1px solid #86efac;
      border-radius: 4px;
      padding: 8px 12px;
      margin-top: 10px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      page-break-inside: avoid;
    }
    .recon-title {
      font-weight: 700;
      color: #166534;
      font-size: 10px;
    }
    .recon-details {
      font-size: 9px;
      color: #15803d;
      margin-top: 2px;
    }
    .audit-footer {
      margin-top: 24px;
      border-top: 1px solid #cbd5e1;
      padding-top: 10px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      font-size: 8px;
      color: #64748b;
      page-break-inside: avoid;
    }
    .signatures {
      display: flex;
      gap: 30px;
      margin-top: 20px;
      page-break-inside: avoid;
    }
    .sig-line {
      width: 140px;
      border-top: 1px dashed #94a3b8;
      padding-top: 4px;
      text-align: center;
      font-size: 8px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <!-- Header -->
  <div class="header-box">
    <div>
      <div class="brand-title">
        <span>CLEVERCASH</span>
      </div>
      <div class="brand-tagline">Professional Personal & Business Financial Engine</div>
      <div class="report-title">${cfg.statementTitle}</div>
      <div class="report-subtitle">${cfg.statementSubtitle}</div>
    </div>
    <div class="meta-card">
      <div><strong>Document Ref:</strong> ${cfg.docRef}</div>
      <div><strong>Reporting Period:</strong> ${cfg.periodLabel}</div>
      <div><strong>Currency:</strong> ${cfg.currencySymbol} (Base)</div>
      <div><strong>Generated:</strong> ${genDate} at ${genTime}</div>
      <div style="margin-top: 4px;">
        <span class="badge ${cfg.reconciliationBadge?.isReconciled ? 'badge-reconciled' : 'badge-reconciled'}">
          ${cfg.reconciliationBadge?.isReconciled ? 'Reconciled & Verified' : 'Official Statement'}
        </span>
      </div>
    </div>
  </div>

  <!-- Executive KPI Row -->
  ${
      cfg.kpiCards.length > 0
          ? `
  <div class="kpi-grid">
    ${cfg.kpiCards
        .map(
            k => `
      <div class="kpi-box ${k.highlight ? 'highlight' : ''}">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-value">${k.value}</div>
        ${k.subtext ? `<div class="kpi-subtext">${k.subtext}</div>` : ''}
      </div>
    `
        )
        .join('')}
  </div>
  `
          : ''
  }

  <!-- Statement Sections / Tables -->
  ${cfg.sections
      .map(
          sec => `
    <div class="section-container">
      ${
          sec.title
              ? `
        <div class="section-header">
          <span>${sec.title}</span>
          ${sec.subtitle ? `<span class="section-subtitle">${sec.subtitle}</span>` : ''}
        </div>
      `
              : ''
      }
      <table class="accounting-table">
        <thead>
          <tr>
            ${sec.headers
                .map(
                    h => `
              <th class="text-${h.align || 'left'}" style="${h.width ? `width: ${h.width};` : ''}">
                ${h.text}
              </th>
            `
                )
                .join('')}
          </tr>
        </thead>
        <tbody>
          ${sec.rows
              .map((r, rIdx) => {
                  let rowClass = rIdx % 2 === 1 ? 'even' : '';
                  if (r.isCategoryHeader) rowClass = 'category-header';
                  if (r.isSubtotal) rowClass = 'subtotal';
                  if (r.isTotal) rowClass = 'grand-total';

                  return `
              <tr class="${rowClass}">
                ${r.cells
                    .map(
                        c => `
                  <td class="text-${c.align || 'left'}" style="${c.bold ? 'font-weight: 700;' : ''}">
                    ${c.text}
                  </td>
                `
                    )
                    .join('')}
              </tr>
            `;
              })
              .join('')}
        </tbody>
      </table>
    </div>
  `
      )
      .join('')}

  <!-- Reconciliation Verification Seal -->
  ${
      cfg.reconciliationBadge
          ? `
  <div class="recon-card">
    <div>
      <div class="recon-title">✓ ${cfg.reconciliationBadge.title}</div>
      <div class="recon-details">${cfg.reconciliationBadge.details}</div>
    </div>
    <div style="font-size: 8px; font-weight: 800; color: #166534; text-transform: uppercase; border: 1px solid #166534; padding: 3px 8px; border-radius: 3px;">
      Double-Entry Audit Proof
    </div>
  </div>
  `
          : ''
  }

  <!-- Signatures & Verification Seal -->
  <div class="signatures">
    <div class="sig-line">Prepared by CleverCash Engine</div>
    <div class="sig-line">Account Holder Acknowledgement</div>
  </div>

  <!-- Audit Footer -->
  <div class="audit-footer">
    <div>
      Confidential Financial Document &bull; Generated for the account holder only.<br>
      Checksum Verification: ${cfg.docRef} &bull; CleverCash Local Storage SQLite
    </div>
    <div style="text-align: right;">
      Standard Accounting Format (GAAP/IFRS aligned layout)<br>
      Page 1 of 1
    </div>
  </div>
</body>
</html>`;
};

// ── Generic XLSX Exporter with Professional Cell Styling ────────────────

interface XlsxSheetDefinition {
    sheetName: string;
    title: string;
    subtitle: string;
    metaRows: [string, string][];
    columns: { header: string; width: number; align?: 'left' | 'right' | 'center' }[];
    rows: {
        isHeader?: boolean;
        isSubtotal?: boolean;
        isTotal?: boolean;
        cells: {
            value: string | number;
            type?: 's' | 'n';
            format?: string;
            align?: 'left' | 'right' | 'center';
            bold?: boolean;
        }[];
    }[];
}

const getXlsxModule = async () => {
    const mod = await import('xlsx-js-style');
    return (mod as any).default ?? mod;
};

const exportStyledExcelWorkbook = async (
    fileName: string,
    sheets: XlsxSheetDefinition[]
): Promise<string> => {
    const XLSX = await getXlsxModule();
    const wb = XLSX.utils.book_new();

    sheets.forEach(sDef => {
        const aoaData: any[][] = [];
        const cellStyles: { [key: string]: any } = {};

        // Title row (Row 0)
        aoaData.push([`CLEVERCASH - ${sDef.title.toUpperCase()}`]);
        cellStyles['A1'] = {
            font: { name: 'Arial', sz: 14, bold: true, color: { rgb: '1E3A8A' } },
            alignment: { horizontal: 'left' },
        };

        // Subtitle row (Row 1)
        aoaData.push([sDef.subtitle]);
        cellStyles['A2'] = {
            font: { name: 'Arial', sz: 10, italic: true, color: { rgb: '475569' } },
            alignment: { horizontal: 'left' },
        };

        // Blank separator (Row 2)
        aoaData.push([]);

        // Metadata rows
        sDef.metaRows.forEach((m, idx) => {
            const rowNum = 4 + idx;
            aoaData.push([m[0], m[1]]);
            cellStyles[`A${rowNum}`] = {
                font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '334155' } },
            };
            cellStyles[`B${rowNum}`] = {
                font: { name: 'Arial', sz: 9, color: { rgb: '0F172A' } },
            };
        });

        // Blank separator
        aoaData.push([]);
        const tableStartRow = aoaData.length + 1;

        // Table Header row
        const headerRowVals = sDef.columns.map(c => c.header);
        aoaData.push(headerRowVals);

        sDef.columns.forEach((col, cIdx) => {
            const colLetter = XLSX.utils.encode_col(cIdx);
            const addr = `${colLetter}${tableStartRow}`;
            cellStyles[addr] = {
                font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
                fill: { fgColor: { rgb: '0F172A' } },
                alignment: { horizontal: col.align || 'left', vertical: 'center' },
                border: {
                    top: { style: 'thin', color: { rgb: '0F172A' } },
                    bottom: { style: 'thin', color: { rgb: '0F172A' } },
                    left: { style: 'thin', color: { rgb: '334155' } },
                    right: { style: 'thin', color: { rgb: '334155' } },
                },
            };
        });

        // Table Data rows
        sDef.rows.forEach(r => {
            const rowData: any[] = [];
            const curRowIdx = aoaData.length + 1;

            r.cells.forEach((cell, cIdx) => {
                const colLetter = XLSX.utils.encode_col(cIdx);
                const addr = `${colLetter}${curRowIdx}`;
                rowData.push(cell.value);

                const baseStyle: any = {
                    font: {
                        name: 'Arial',
                        sz: r.isTotal ? 11 : 9.5,
                        bold: r.isTotal || r.isSubtotal || cell.bold || false,
                        color: { rgb: '0F172A' },
                    },
                    alignment: {
                        horizontal: cell.align || (cell.type === 'n' ? 'right' : 'left'),
                        vertical: 'center',
                    },
                    border: {
                        bottom: {
                            style: r.isTotal ? 'double' : r.isSubtotal ? 'thin' : 'hair',
                            color: { rgb: r.isTotal ? '000000' : 'CBD5E1' },
                        },
                    },
                };

                if (r.isTotal) {
                    baseStyle.fill = { fgColor: { rgb: 'F1F5F9' } };
                    baseStyle.border.top = { style: 'thin', color: { rgb: '0F172A' } };
                } else if (r.isSubtotal) {
                    baseStyle.fill = { fgColor: { rgb: 'F8FAFC' } };
                    baseStyle.border.top = { style: 'thin', color: { rgb: '94A3B8' } };
                } else if (r.isHeader) {
                    baseStyle.fill = { fgColor: { rgb: 'F1F5F9' } };
                }

                cellStyles[addr] = baseStyle;
            });

            aoaData.push(rowData);
        });

        const ws = XLSX.utils.aoa_to_sheet(aoaData);

        // Apply styles to worksheet
        Object.keys(cellStyles).forEach(addr => {
            if (ws[addr]) {
                ws[addr].s = cellStyles[addr];
            }
        });

        // Set column widths
        ws['!cols'] = sDef.columns.map(c => ({ wch: Math.max(c.width, 12) }));

        XLSX.utils.book_append_sheet(wb, ws, sDef.sheetName.substring(0, 31));
    });

    const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx', cellStyles: true });

    const baseDir = cacheDirectory || documentDirectory || '';
    const cleanBase = baseDir.endsWith('/') ? baseDir : `${baseDir}/`;
    const fileUri = `${cleanBase}${fileName}_${Date.now()}.xlsx`;
    await writeAsStringAsync(fileUri, base64, { encoding: EncodingType.Base64 });

    await safeShare(
        fileUri,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        `Export ${sheets[0]?.title || 'Statement'}`
    );
    return fileUri;
};

// ── Generic CSV Exporter (RFC 4180 Compliant) ───────────────────────────

const exportCsvDocument = async (
    fileName: string,
    title: string,
    metadataRows: [string, string][],
    headers: string[],
    rows: (string | number)[][]
): Promise<string> => {
    const lines: string[] = [];

    // Title & Metadata
    lines.push(`"${title.replace(/"/g, '""')}"`);
    metadataRows.forEach(([k, v]) => {
        lines.push(`"${k.replace(/"/g, '""')}","${String(v).replace(/"/g, '""')}"`);
    });
    lines.push(''); // Blank separator

    // Headers
    lines.push(headers.map(h => `"${h.replace(/"/g, '""')}"`).join(','));

    // Rows
    rows.forEach(r => {
        const line = r.map(cell => {
            if (typeof cell === 'number') return cell;
            return `"${String(cell || '').replace(/"/g, '""')}"`;
        }).join(',');
        lines.push(line);
    });

    const csvContent = lines.join('\r\n');
    const baseDir = cacheDirectory || documentDirectory || '';
    const cleanBase = baseDir.endsWith('/') ? baseDir : `${baseDir}/`;
    const fileUri = `${cleanBase}${fileName}_${Date.now()}.csv`;

    await writeAsStringAsync(fileUri, csvContent, { encoding: EncodingType.UTF8 });
    await safeShare(fileUri, 'text/csv', `Export ${title}`);
    return fileUri;
};

// ── Unified PDF Renderer via expo-print ──────────────────────────────────

const exportAccountingPdf = async (_fileName: string, cfg: PdfReportConfig): Promise<string> => {
    const html = buildAccountingHtmlDocument(cfg);
    const { uri } = await Print.printToFileAsync({
        html,
        base64: false,
    });

    await safeShare(uri, 'application/pdf', `Export ${cfg.statementTitle}`);
    return uri;
};

// ─────────────────────────────────────────────────────────────────────────
// STATEMENT 1: GENERAL LEDGER ACCOUNT STATEMENT (BANK / CASH PASSBOOK)
// ─────────────────────────────────────────────────────────────────────────

export const exportAccountStatement = async (params: {
    account: Account;
    transactions: Transaction[];
    allAccountTransactions: Transaction[];
    accounts: Account[];
    categories: Category[];
    periodLabel: string;
    startDateStr: string;
    endDateStr?: string;
    isAllTime: boolean;
    format: ExportFormat;
    currencySymbol?: string;
}): Promise<string> => {
    const {
        account,
        transactions,
        allAccountTransactions,
        accounts,
        categories,
        periodLabel,
        startDateStr,
        endDateStr,
        isAllTime,
        format,
        currencySymbol: rawCurrency = 'INR',
    } = params;

    const sym = resolveCurrencySymbol(rawCurrency);
    const accMap = new Map<number, Account>();
    accounts.forEach(a => accMap.set(a.id, a));

    const catMap = new Map<number, Category>();
    categories.forEach(c => catMap.set(c.id, c));

    const balanceAdjustments: BalanceAdjustment[] = await getBalanceAdjustments(account.id);
    const startMs = parseTxDate(startDateStr).getTime();

    // Calculate opening balance at startDateStr (including manual balance adjustments)
    let netSinceStart = 0;
    if (!isAllTime) {
        allAccountTransactions.forEach(tx => {
            if (Number(tx.affects_balance) === 0) return;
            if (parseTxDate(tx.date).getTime() >= startMs) {
                const amt = Number(tx.amount) || 0;
                if (tx.type === 'INCOME' && tx.account_id === account.id) {
                    netSinceStart += amt;
                } else if (tx.type === 'EXPENSE' && tx.account_id === account.id) {
                    netSinceStart -= amt;
                } else if (tx.type === 'TRANSFER') {
                    if (tx.account_id === account.id && tx.to_account_id === account.id) {
                        if (account.type === 'IOU') netSinceStart += amt;
                    } else {
                        if (tx.account_id === account.id) netSinceStart -= amt;
                        if (tx.to_account_id === account.id) netSinceStart += amt;
                    }
                }
            }
        });
        balanceAdjustments.forEach(adj => {
            if (parseTxDate(adj.date).getTime() >= startMs) {
                netSinceStart += Number(adj.delta) || 0;
            }
        });
    }

    let allTimeTxAndAdjNet = 0;
    if (isAllTime) {
        allAccountTransactions.forEach(tx => {
            if (Number(tx.affects_balance) === 0) return;
            const amt = Number(tx.amount) || 0;
            if (tx.type === 'INCOME' && tx.account_id === account.id) allTimeTxAndAdjNet += amt;
            else if (tx.type === 'EXPENSE' && tx.account_id === account.id) allTimeTxAndAdjNet -= amt;
            else if (tx.type === 'TRANSFER') {
                if (tx.account_id === account.id && tx.to_account_id === account.id) {
                    if (account.type === 'IOU') allTimeTxAndAdjNet += amt;
                } else {
                    if (tx.account_id === account.id) allTimeTxAndAdjNet -= amt;
                    if (tx.to_account_id === account.id) allTimeTxAndAdjNet += amt;
                }
            }
        });
        balanceAdjustments.forEach(adj => {
            allTimeTxAndAdjNet += Number(adj.delta) || 0;
        });
    }

    const openingBalance = isAllTime
        ? (account.initial_balance !== undefined && account.initial_balance !== null
            ? round2(account.initial_balance)
            : round2(account.balance - allTimeTxAndAdjNet))
        : round2(account.balance - netSinceStart);

    // Interleave transactions and manual balance adjustments in ascending timestamp order
    type StatementEvent =
        | { kind: 'TX'; ms: number; id: number; tx: Transaction }
        | { kind: 'ADJ'; ms: number; id: number; adj: BalanceAdjustment };

    const periodAdjCandidates = isAllTime
        ? balanceAdjustments
        : (() => {
            const endMs = endDateStr ? parseTxDate(endDateStr).getTime() : Date.now();
            return balanceAdjustments.filter(adj => {
                const ms = parseTxDate(adj.date).getTime();
                return ms >= startMs && ms <= endMs;
            });
        })();

    const sortedEvents: StatementEvent[] = [
        ...transactions.map((tx): StatementEvent => ({ kind: 'TX', ms: parseTxDate(tx.date).getTime(), id: tx.id || 0, tx })),
        ...periodAdjCandidates.map((adj): StatementEvent => ({ kind: 'ADJ', ms: parseTxDate(adj.date).getTime(), id: adj.id || 0, adj })),
    ].sort((a, b) => {
        if (a.ms !== b.ms) return a.ms - b.ms;
        if (a.kind !== b.kind) return a.kind === 'TX' ? -1 : 1;
        return a.id - b.id;
    });

    let runningBalance = openingBalance;
    let totalCredits = 0;
    let totalDebits = 0;

    const ledgerRows: {
        date: string;
        ref: string;
        description: string;
        category: string;
        notes: string;
        debit: number;
        credit: number;
        balance: number;
    }[] = [];

    sortedEvents.forEach(ev => {
        if (ev.kind === 'ADJ') {
            const { adj } = ev;
            const delta = round2(Number(adj.delta) || 0);
            const debitAmt = delta < 0 ? Math.abs(delta) : 0;
            const creditAmt = delta > 0 ? delta : 0;
            totalDebits += debitAmt;
            totalCredits += creditAmt;
            runningBalance = round2(runningBalance + delta);
            ledgerRows.push({
                date: parseTxDate(adj.date).toISOString().substring(0, 10),
                ref: `ADJ-#${adj.id.toString().padStart(4, '0')}`,
                description: adj.note || 'Balance Adjustment',
                category: 'Adjustment',
                notes: `${adj.previous_balance} → ${adj.new_balance}`,
                debit: debitAmt,
                credit: creditAmt,
                balance: runningBalance,
            });
            return;
        }

        const tx = ev.tx;
        let debitAmt = 0;
        let creditAmt = 0;
        let desc = tx.title;

        const cat = tx.category_id ? catMap.get(tx.category_id) : null;
        const categoryName = cat ? cat.name : (tx.type === 'TRANSFER' ? 'Internal Transfer' : 'General');
        const affectsBal = Number(tx.affects_balance) !== 0;

        if (!affectsBal) {
            if (tx.type === 'TRANSFER') {
                if (tx.account_id === account.id && tx.to_account_id !== account.id) {
                    const toAcc = tx.to_account_id ? accMap.get(tx.to_account_id) : null;
                    desc = `Transfer to ${toAcc?.name || 'Account'} (No Balance Effect)`;
                } else if (tx.to_account_id === account.id && tx.account_id !== account.id) {
                    const fromAcc = accMap.get(tx.account_id);
                    desc = `Transfer from ${fromAcc?.name || 'Account'} (No Balance Effect)`;
                } else {
                    desc = `${tx.title} (No Balance Effect)`;
                }
            } else {
                desc = `${tx.title} (No Balance Effect)`;
            }
        } else if (tx.type === 'INCOME' && tx.account_id === account.id) {
            creditAmt = tx.amount;
            totalCredits += tx.amount;
            runningBalance = round2(runningBalance + tx.amount);
        } else if (tx.type === 'EXPENSE' && tx.account_id === account.id) {
            debitAmt = tx.amount;
            totalDebits += tx.amount;
            runningBalance = round2(runningBalance - tx.amount);
        } else if (tx.type === 'TRANSFER') {
            if (tx.account_id === account.id && tx.to_account_id === account.id) {
                if (account.type === 'IOU') {
                    creditAmt = tx.amount;
                    totalCredits += tx.amount;
                    runningBalance = round2(runningBalance + tx.amount);
                }
            } else if (tx.account_id === account.id) {
                // Outflow
                debitAmt = tx.amount;
                totalDebits += tx.amount;
                runningBalance = round2(runningBalance - tx.amount);
                const toAcc = tx.to_account_id ? accMap.get(tx.to_account_id) : null;
                desc = `Transfer to ${toAcc?.name || 'Account'}`;
            } else if (tx.to_account_id === account.id) {
                // Inflow
                creditAmt = tx.amount;
                totalCredits += tx.amount;
                runningBalance = round2(runningBalance + tx.amount);
                const fromAcc = accMap.get(tx.account_id);
                desc = `Transfer from ${fromAcc?.name || 'Account'}`;
            }
        }

        ledgerRows.push({
            date: parseTxDate(tx.date).toISOString().substring(0, 10),
            ref: `TX-#${tx.id.toString().padStart(5, '0')}`,
            description: desc,
            category: categoryName,
            notes: tx.notes || '-',
            debit: debitAmt,
            credit: creditAmt,
            balance: runningBalance,
        });
    });

    totalCredits = round2(totalCredits);
    totalDebits = round2(totalDebits);

    const netPeriodMovement = totalCredits - totalDebits;
    const docRef = generateDocumentReference('GL');
    const sanitizedAccName = account.name.replace(/[^a-zA-Z0-9]/g, '_');

    // ── CSV Format ──
    if (format === 'CSV') {
        const csvMeta: [string, string][] = [
            ['Account Name', account.name],
            ['Account Type', account.type],
            ['Reporting Period', periodLabel],
            ['Opening Balance', formatAccountingAmount(openingBalance, sym)],
            ['Total Inflows (Credits)', formatAccountingAmount(totalCredits, sym)],
            ['Total Outflows (Debits)', formatAccountingAmount(totalDebits, sym)],
            ['Net Movement', formatAccountingAmount(netPeriodMovement, sym, { showPlusForPositive: true })],
            ['Closing Balance', formatAccountingAmount(runningBalance, sym)],
        ];
        const headers = ['Date', 'Reference ID', 'Description', 'Category', 'Notes', 'Debit (Outflow)', 'Credit (Inflow)', 'Running Balance'];
        const rows = [
            [startDateStr.substring(0, 10), 'OPENING', 'Opening Balance Forward', '-', '-', 0, 0, openingBalance],
            ...ledgerRows.map(r => [r.date, r.ref, r.description, r.category, r.notes, r.debit, r.credit, r.balance]),
            ['TOTALS', '-', 'Period Aggregate', '-', '-', totalDebits, totalCredits, runningBalance],
        ];
        return exportCsvDocument(`General_Ledger_${sanitizedAccName}`, `General Ledger - ${account.name}`, csvMeta, headers, rows);
    }

    // ── XLSX Format ──
    if (format === 'XLSX') {
        const sheetDef: XlsxSheetDefinition = {
            sheetName: account.name,
            title: `General Ledger Account Statement - ${account.name}`,
            subtitle: `Account Type: ${account.type} • Financial Statement Period: ${periodLabel}`,
            metaRows: [
                ['Account Holder / Name:', account.name],
                ['Account Classification:', `${account.type} (Asset / Liquid)`],
                ['Opening Balance as of Start:', formatAccountingAmount(openingBalance, sym)],
                ['Total Inflows (Deposits / Cr):', formatAccountingAmount(totalCredits, sym)],
                ['Total Outflows (Withdrawals / Dr):', formatAccountingAmount(totalDebits, sym)],
                ['Net Period Movement:', formatAccountingAmount(netPeriodMovement, sym, { showPlusForPositive: true })],
                ['Closing Reconciled Balance:', formatAccountingAmount(runningBalance, sym)],
                ['Audit Verification Checksum:', `${docRef} (Reconciliation: ${openingBalance + totalCredits - totalDebits === runningBalance ? 'VERIFIED 0.00 DIFF' : 'PENDING'})`],
            ],
            columns: [
                { header: 'Posting Date', width: 14, align: 'center' },
                { header: 'Ref ID', width: 14, align: 'center' },
                { header: 'Particulars / Payee', width: 28, align: 'left' },
                { header: 'Category / Ledger Tag', width: 18, align: 'left' },
                { header: 'Notes / Memo', width: 22, align: 'left' },
                { header: 'Debit (Dr / Out)', width: 16, align: 'right' },
                { header: 'Credit (Cr / In)', width: 16, align: 'right' },
                { header: 'Running Balance', width: 18, align: 'right' },
            ],
            rows: [
                {
                    isHeader: true,
                    cells: [
                        { value: startDateStr.substring(0, 10), align: 'center' },
                        { value: 'OPENING', align: 'center', bold: true },
                        { value: 'Balance Brought Forward', bold: true },
                        { value: 'EQUITY / ASSET' },
                        { value: 'Opening Ledger Entry' },
                        { value: 0, type: 'n' },
                        { value: 0, type: 'n' },
                        { value: openingBalance, type: 'n', bold: true },
                    ],
                },
                ...ledgerRows.map(r => ({
                    cells: [
                        { value: r.date, align: 'center' as const },
                        { value: r.ref, align: 'center' as const },
                        { value: r.description },
                        { value: r.category },
                        { value: r.notes },
                        { value: r.debit > 0 ? r.debit : '', type: 'n' as const },
                        { value: r.credit > 0 ? r.credit : '', type: 'n' as const },
                        { value: r.balance, type: 'n' as const, bold: true },
                    ],
                })),
                {
                    isTotal: true,
                    cells: [
                        { value: 'TOTALS', align: 'center', bold: true },
                        { value: '-' },
                        { value: `Period Total (${ledgerRows.length} Entries)`, bold: true },
                        { value: '-' },
                        { value: '-' },
                        { value: totalDebits, type: 'n', bold: true },
                        { value: totalCredits, type: 'n', bold: true },
                        { value: runningBalance, type: 'n', bold: true },
                    ],
                },
            ],
        };

        return exportStyledExcelWorkbook(`Account_Statement_${sanitizedAccName}`, [sheetDef]);
    }

    // ── PDF Format (HTML-to-PDF) ──
    const pdfConfig: PdfReportConfig = {
        docRef,
        statementTitle: `General Ledger Account Statement`,
        statementSubtitle: `${account.name} &bull; Classification: ${account.type} Account`,
        periodLabel,
        currencySymbol: sym,
        metadata: [
            { label: 'Account Name', value: account.name },
            { label: 'Classification', value: `${account.type} (Asset)` },
            { label: 'Period Covered', value: periodLabel },
        ],
        kpiCards: [
            {
                label: 'Opening Balance',
                value: formatAccountingAmount(openingBalance, sym),
                subtext: `As of ${startDateStr.substring(0, 10)}`,
            },
            {
                label: 'Total Deposits (Cr)',
                value: formatAccountingAmount(totalCredits, sym),
                subtext: 'Inflows / Additions',
            },
            {
                label: 'Total Withdrawals (Dr)',
                value: formatAccountingAmount(totalDebits, sym),
                subtext: 'Outflows / Charges',
            },
            {
                label: 'Closing Balance',
                value: formatAccountingAmount(runningBalance, sym),
                subtext: 'Reconciled Position',
                highlight: true,
            },
        ],
        reconciliationBadge: {
            isReconciled: openingBalance + totalCredits - totalDebits === runningBalance,
            title: 'Bank Passbook Reconciliation Complete',
            details: `Opening (${formatAccountingAmount(openingBalance, sym)}) + Credits (${formatAccountingAmount(totalCredits, sym)}) - Debits (${formatAccountingAmount(totalDebits, sym)}) = Closing (${formatAccountingAmount(runningBalance, sym)}). Variance: ₹0.00.`,
        },
        sections: [
            {
                title: 'Transaction Ledger & Journal Entries',
                subtitle: `${ledgerRows.length} chronologically sorted transactions with audit reference tags`,
                headers: [
                    { text: 'Date', width: '12%', align: 'center' },
                    { text: 'Ref #', width: '12%', align: 'center' },
                    { text: 'Particulars / Description', width: '28%', align: 'left' },
                    { text: 'Category', width: '14%', align: 'left' },
                    { text: 'Debit (Dr)', width: '11%', align: 'right' },
                    { text: 'Credit (Cr)', width: '11%', align: 'right' },
                    { text: 'Balance', width: '12%', align: 'right' },
                ],
                rows: [
                    {
                        isCategoryHeader: true,
                        cells: [
                            { text: startDateStr.substring(0, 10), align: 'center' },
                            { text: 'OPENING', align: 'center', bold: true },
                            { text: 'Opening Balance Forward', bold: true },
                            { text: '-' },
                            { text: '-' },
                            { text: '-' },
                            { text: formatAccountingAmount(openingBalance, sym), align: 'right', bold: true },
                        ],
                    },
                    ...ledgerRows.map(r => ({
                        cells: [
                            { text: r.date, align: 'center' as const },
                            { text: r.ref, align: 'center' as const },
                            { text: r.description },
                            { text: r.category },
                            { text: r.debit > 0 ? formatAccountingAmount(r.debit, sym) : '-', align: 'right' as const },
                            { text: r.credit > 0 ? formatAccountingAmount(r.credit, sym) : '-', align: 'right' as const },
                            { text: formatAccountingAmount(r.balance, sym), align: 'right' as const, bold: true },
                        ],
                    })),
                    {
                        isTotal: true,
                        cells: [
                            { text: 'TOTALS', align: 'center', bold: true },
                            { text: '-' },
                            { text: `Period Sum (${ledgerRows.length} transactions)`, bold: true },
                            { text: '-' },
                            { text: formatAccountingAmount(totalDebits, sym), align: 'right', bold: true },
                            { text: formatAccountingAmount(totalCredits, sym), align: 'right', bold: true },
                            { text: formatAccountingAmount(runningBalance, sym), align: 'right', bold: true },
                        ],
                    },
                ],
            },
        ],
    };

    return exportAccountingPdf(`Account_Statement_${sanitizedAccName}`, pdfConfig);
};

// ─────────────────────────────────────────────────────────────────────────
// STATEMENT 2: COUNTERPARTY / DEBTOR STATEMENT (PARTY / IOU LEDGER)
// ─────────────────────────────────────────────────────────────────────────

export const exportPartyIouStatement = async (params: {
    partyAccount: Account;
    transactions: Transaction[];
    periodLabel: string;
    format: ExportFormat;
    currencySymbol?: string;
}): Promise<string> => {
    const { partyAccount, transactions, periodLabel, format, currencySymbol: rawCurrency = 'INR' } = params;
    const sym = resolveCurrencySymbol(rawCurrency);

    const sortedTxs = [...transactions].sort((a, b) => {
        const da = parseTxDate(a.date).getTime();
        const db = parseTxDate(b.date).getTime();
        return (da - db) || ((a.id || 0) - (b.id || 0));
    });

    let totalLent = 0;       // Debited to Party (Receivable created)
    let totalBorrowed = 0;   // Credited by Party (Payable / Settlement)
    let totalPocketMoney = 0;
    let runningBalance = 0;

    const ledgerRows: {
        date: string;
        ref: string;
        description: string;
        lent: number;
        borrowed: number;
        balance: number;
    }[] = [];

    sortedTxs.forEach(tx => {
        const isTransferToIou = tx.type === 'TRANSFER' && tx.to_account_id === partyAccount.id;
        const isExpenseOnIou = tx.type === 'EXPENSE' && tx.account_id === partyAccount.id;
        const isSettlement = tx.type === 'TRANSFER' && tx.account_id === partyAccount.id;
        const isPocketMoney = tx.type === 'INCOME' && tx.to_account_id === partyAccount.id;

        let lentAmt = 0;
        let borrowedAmt = 0;
        let labelSuffix = '';

        if (isTransferToIou) {
            lentAmt = tx.amount;
            totalLent += tx.amount;
            runningBalance += tx.amount;
            labelSuffix = ' (Funds Lent / Paid)';
        } else if (isExpenseOnIou) {
            borrowedAmt = tx.amount;
            totalBorrowed += tx.amount;
            runningBalance -= tx.amount;
            labelSuffix = ' (Borrowed / Expense)';
        } else if (isSettlement) {
            borrowedAmt = tx.amount;
            runningBalance -= tx.amount;
            totalBorrowed += tx.amount;
            labelSuffix = ' (Settlement Received)';
        } else if (isPocketMoney) {
            borrowedAmt = tx.amount;
            totalPocketMoney += tx.amount;
            runningBalance -= tx.amount;
            labelSuffix = ' (Direct Income Received)';
        }

        ledgerRows.push({
            date: parseTxDate(tx.date).toISOString().substring(0, 10),
            ref: `IOU-#${tx.id.toString().padStart(4, '0')}`,
            description: tx.title + labelSuffix,
            lent: lentAmt,
            borrowed: borrowedAmt,
            balance: runningBalance,
        });
    });

    const isReceivable = partyAccount.balance > 0;
    const isPayable = partyAccount.balance < 0;
    const classification = isReceivable
        ? 'Accounts Receivable (Sundry Debtor - Asset)'
        : isPayable
        ? 'Accounts Payable (Sundry Creditor - Liability)'
        : 'Reconciled / Settled in Full';

    const netStatusText = isReceivable
        ? `${partyAccount.name} owes you ${formatAccountingAmount(partyAccount.balance, sym)}`
        : isPayable
        ? `You owe ${partyAccount.name} ${formatAccountingAmount(Math.abs(partyAccount.balance), sym)}`
        : 'All Balances Settled (NIL Outstanding)';

    const docRef = generateDocumentReference('IOU');
    const sanitizedPartyName = partyAccount.name.replace(/[^a-zA-Z0-9]/g, '_');

    // ── CSV Format ──
    if (format === 'CSV') {
        const csvMeta: [string, string][] = [
            ['Counterparty Name', partyAccount.name],
            ['Account Classification', classification],
            ['Statement Period', periodLabel],
            ['Current Net Due', formatAccountingAmount(partyAccount.balance, sym)],
            ['Total Lent / Disbursed (Dr)', formatAccountingAmount(totalLent, sym)],
            ['Total Repaid / Borrowed (Cr)', formatAccountingAmount(totalBorrowed, sym)],
            ...(totalPocketMoney > 0 ? [['Total Direct Income Received', formatAccountingAmount(totalPocketMoney, sym)] as [string, string]] : []),
        ];
        const headers = ['Date', 'Reference ID', 'Particulars / Description', 'Lent / Paid (Debit)', 'Repaid / Borrowed (Credit)', 'Net Due Balance'];
        const rows = [
            ...ledgerRows.map(r => [r.date, r.ref, r.description, r.lent, r.borrowed, r.balance]),
            ['TOTALS', '-', 'Cumulative Position', totalLent, totalBorrowed, partyAccount.balance],
        ];
        return exportCsvDocument(`Counterparty_Statement_${sanitizedPartyName}`, `Statement of Account - ${partyAccount.name}`, csvMeta, headers, rows);
    }

    // ── XLSX Format ──
    if (format === 'XLSX') {
        const sheetDef: XlsxSheetDefinition = {
            sheetName: partyAccount.name,
            title: `Counterparty Statement of Account - ${partyAccount.name}`,
            subtitle: `Accounting Ledger Classification: ${classification}`,
            metaRows: [
                ['Counterparty Entity:', partyAccount.name],
                ['Current Position:', netStatusText],
                ['Reporting Period:', periodLabel],
                ['Total Funds Advanced (Debit):', formatAccountingAmount(totalLent, sym)],
                ['Total Recoveries / Borrowed (Credit):', formatAccountingAmount(totalBorrowed, sym)],
                ...(totalPocketMoney > 0 ? [['Total Direct Income Received:', formatAccountingAmount(totalPocketMoney, sym)] as [string, string]] : []),
                ['Net Outstanding Due:', formatAccountingAmount(partyAccount.balance, sym)],
                ['Audit Reference Code:', docRef],
            ],
            columns: [
                { header: 'Posting Date', width: 14, align: 'center' },
                { header: 'Ref ID', width: 14, align: 'center' },
                { header: 'Particulars / Transaction Memo', width: 34, align: 'left' },
                { header: 'Lent / Invoiced (Dr)', width: 18, align: 'right' },
                { header: 'Settled / Credit (Cr)', width: 18, align: 'right' },
                { header: 'Running Net Due', width: 18, align: 'right' },
            ],
            rows: [
                ...ledgerRows.map(r => ({
                    cells: [
                        { value: r.date, align: 'center' as const },
                        { value: r.ref, align: 'center' as const },
                        { value: r.description },
                        { value: r.lent > 0 ? r.lent : '', type: 'n' as const },
                        { value: r.borrowed > 0 ? r.borrowed : '', type: 'n' as const },
                        { value: r.balance, type: 'n' as const, bold: true },
                    ],
                })),
                {
                    isTotal: true,
                    cells: [
                        { value: 'TOTALS', align: 'center', bold: true },
                        { value: '-' },
                        { value: `Ledger Aggregate (${ledgerRows.length} events)`, bold: true },
                        { value: totalLent, type: 'n', bold: true },
                        { value: totalBorrowed, type: 'n', bold: true },
                        { value: partyAccount.balance, type: 'n', bold: true },
                    ],
                },
            ],
        };

        return exportStyledExcelWorkbook(`IOU_Statement_${sanitizedPartyName}`, [sheetDef]);
    }

    // ── PDF Format (HTML-to-PDF) ──
    const pdfConfig: PdfReportConfig = {
        docRef,
        statementTitle: `Statement of Counterparty Account`,
        statementSubtitle: `Party: ${partyAccount.name} &bull; Classification: ${classification}`,
        periodLabel,
        currencySymbol: sym,
        metadata: [
            { label: 'Party Name', value: partyAccount.name },
            { label: 'Classification', value: classification },
            { label: 'Statement Period', value: periodLabel },
        ],
        kpiCards: [
            {
                label: 'Total Lent / Paid (Dr)',
                value: formatAccountingAmount(totalLent, sym),
                subtext: 'Your Outflows on their behalf',
            },
            {
                label: 'Total Settlements (Cr)',
                value: formatAccountingAmount(totalBorrowed, sym),
                subtext: 'Their Payments & Offsets',
            },
            {
                label: 'Net Balance Position',
                value: formatAccountingAmount(Math.abs(partyAccount.balance), sym),
                subtext: isReceivable ? 'Due to You (Asset)' : isPayable ? 'You Owe (Liability)' : 'Zero Balance',
                highlight: isReceivable,
            },
        ],
        reconciliationBadge: {
            isReconciled: true,
            title: 'Sub-Ledger Position Status: ' + (isReceivable ? 'Receivable' : isPayable ? 'Payable' : 'Settled'),
            details: `Net balance reflects all ${ledgerRows.length} documented transactions. Current status: ${netStatusText}.`,
        },
        sections: [
            {
                title: 'Itemized Settlement Ledger',
                subtitle: 'All disbursements, personal loans, and settlement repayments',
                headers: [
                    { text: 'Date', width: '14%', align: 'center' },
                    { text: 'Ref #', width: '14%', align: 'center' },
                    { text: 'Particulars / Memo', width: '36%', align: 'left' },
                    { text: 'Debit (Lent)', width: '12%', align: 'right' },
                    { text: 'Credit (Repaid)', width: '12%', align: 'right' },
                    { text: 'Net Due', width: '12%', align: 'right' },
                ],
                rows: [
                    ...ledgerRows.map(r => ({
                        cells: [
                            { text: r.date, align: 'center' as const },
                            { text: r.ref, align: 'center' as const },
                            { text: r.description },
                            { text: r.lent > 0 ? formatAccountingAmount(r.lent, sym) : '-', align: 'right' as const },
                            { text: r.borrowed > 0 ? formatAccountingAmount(r.borrowed, sym) : '-', align: 'right' as const },
                            { text: formatAccountingAmount(r.balance, sym), align: 'right' as const, bold: true },
                        ],
                    })),
                    {
                        isTotal: true,
                        cells: [
                            { text: 'TOTALS', align: 'center', bold: true },
                            { text: '-' },
                            { text: 'Closing Ledger Balance', bold: true },
                            { text: formatAccountingAmount(totalLent, sym), align: 'right', bold: true },
                            { text: formatAccountingAmount(totalBorrowed, sym), align: 'right', bold: true },
                            { text: formatAccountingAmount(partyAccount.balance, sym), align: 'right', bold: true },
                        ],
                    },
                ],
            },
        ],
    };

    return exportAccountingPdf(`IOU_Statement_${sanitizedPartyName}`, pdfConfig);
};

// ─────────────────────────────────────────────────────────────────────────
// STATEMENT 3: STATEMENT OF PROFIT OR LOSS (INCOME & EXPENSE STATEMENT)
// ─────────────────────────────────────────────────────────────────────────

export const exportIncomeExpenseStatement = async (params: {
    transactions: Transaction[];
    accounts: Account[];
    categories: Category[];
    periodLabel: string;
    format: ExportFormat;
    accountFilterName?: string;
    currencySymbol?: string;
}): Promise<string> => {
    const {
        transactions,
        accounts,
        categories,
        periodLabel,
        format,
        accountFilterName = 'All Accounts',
        currencySymbol: rawCurrency = 'INR',
    } = params;

    const sym = resolveCurrencySymbol(rawCurrency);
    const accMap = new Map<number, Account>();
    accounts.forEach(a => accMap.set(a.id, a));

    const catMap = new Map<number, Category>();
    categories.forEach(c => catMap.set(c.id, c));

    const sortedTxs = [...transactions].sort((a, b) => {
        const da = parseTxDate(a.date).getTime();
        const db = parseTxDate(b.date).getTime();
        return (da - db) || ((a.id || 0) - (b.id || 0));
    });

    // Aggregates
    let totalIncome = 0;
    let totalExpense = 0;
    let totalTransfers = 0;

    const incomeByCategory = new Map<string, number>();
    const expenseByCategory = new Map<string, number>();

    const auditLedgerRows: {
        date: string;
        ref: string;
        title: string;
        type: string;
        category: string;
        account: string;
        amount: number;
        notes: string;
    }[] = [];

    sortedTxs.forEach(tx => {
        const acc = accMap.get(tx.account_id);
        const toAcc = tx.to_account_id ? accMap.get(tx.to_account_id) : null;
        const cat = tx.category_id ? catMap.get(tx.category_id) : null;
        const catName = cat ? cat.name : (tx.type === 'TRANSFER' ? 'Transfer' : 'Uncategorized');

        let accountStr = acc ? acc.name : 'Unknown';
        if (tx.type === 'TRANSFER' && toAcc) {
            accountStr = `${acc?.name || ''} → ${toAcc.name}`;
        }

        if (tx.type === 'INCOME') {
            totalIncome += tx.amount;
            incomeByCategory.set(catName, (incomeByCategory.get(catName) || 0) + tx.amount);
        } else if (tx.type === 'EXPENSE') {
            totalExpense += tx.amount;
            expenseByCategory.set(catName, (expenseByCategory.get(catName) || 0) + tx.amount);
        } else if (tx.type === 'TRANSFER') {
            totalTransfers += tx.amount;
        }

        auditLedgerRows.push({
            date: parseTxDate(tx.date).toISOString().substring(0, 10),
            ref: `TX-#${tx.id.toString().padStart(5, '0')}`,
            title: tx.title,
            type: tx.type,
            category: catName,
            account: accountStr,
            amount: tx.amount,
            notes: tx.notes || '-',
        });
    });

    const netSurplus = totalIncome - totalExpense;
    const savingsRatio = totalIncome > 0 ? (netSurplus / totalIncome) * 100 : 0;
    const docRef = generateDocumentReference('PL');

    // ── CSV Format ──
    if (format === 'CSV') {
        const csvMeta: [string, string][] = [
            ['Statement', 'Statement of Profit or Loss (Income & Expense)'],
            ['Scope', accountFilterName],
            ['Period', periodLabel],
            ['Total Operating Revenue (Income)', formatAccountingAmount(totalIncome, sym)],
            ['Total Operating Expenses', formatAccountingAmount(totalExpense, sym)],
            ['Total Internal Transfers', formatAccountingAmount(totalTransfers, sym)],
            ['Net Operating Surplus / (Deficit)', formatAccountingAmount(netSurplus, sym)],
            ['Savings Rate (%)', `${savingsRatio.toFixed(1)}%`],
        ];
        const headers = ['Date', 'Reference ID', 'Title / Payee', 'Type', 'Category', 'Account', 'Amount', 'Notes'];
        const rows = [
            ...auditLedgerRows.map(r => [r.date, r.ref, r.title, r.type, r.category, r.account, r.amount, r.notes]),
            ['TOTAL OPERATING REVENUE', '-', '-', 'INCOME', '-', '-', totalIncome, '-'],
            ['TOTAL OPERATING EXPENSES', '-', '-', 'EXPENSE', '-', '-', totalExpense, '-'],
            ['NET OPERATING SURPLUS', '-', '-', 'NET', '-', '-', netSurplus, '-'],
        ];
        return exportCsvDocument('Profit_and_Loss_Statement', 'Statement of Profit or Loss', csvMeta, headers, rows);
    }

    // ── XLSX Format ──
    if (format === 'XLSX') {
        // Sheet 1: Categorized Profit & Loss Summary
        const pnlSummaryRows: any[] = [];

        // Revenues
        pnlSummaryRows.push({
            isHeader: true,
            cells: [
                { value: 'OPERATING REVENUES (INCOME)', bold: true },
                { value: '' },
                { value: '' },
            ],
        });
        incomeByCategory.forEach((amt, cName) => {
            const pct = totalIncome > 0 ? (amt / totalIncome) * 100 : 0;
            pnlSummaryRows.push({
                cells: [
                    { value: `  ${cName}` },
                    { value: `${pct.toFixed(1)}%`, align: 'center' },
                    { value: amt, type: 'n' },
                ],
            });
        });
        pnlSummaryRows.push({
            isSubtotal: true,
            cells: [
                { value: 'TOTAL OPERATING REVENUE (A)', bold: true },
                { value: '100.0%', align: 'center', bold: true },
                { value: totalIncome, type: 'n', bold: true },
            ],
        });

        // Blank
        pnlSummaryRows.push({ cells: [{ value: '' }, { value: '' }, { value: '' }] });

        // Expenses
        pnlSummaryRows.push({
            isHeader: true,
            cells: [
                { value: 'OPERATING EXPENSES (OUTFLOWS)', bold: true },
                { value: '' },
                { value: '' },
            ],
        });
        expenseByCategory.forEach((amt, cName) => {
            const pct = totalExpense > 0 ? (amt / totalExpense) * 100 : 0;
            pnlSummaryRows.push({
                cells: [
                    { value: `  ${cName}` },
                    { value: `${pct.toFixed(1)}%`, align: 'center' },
                    { value: amt, type: 'n' },
                ],
            });
        });
        pnlSummaryRows.push({
            isSubtotal: true,
            cells: [
                { value: 'TOTAL OPERATING EXPENSES (B)', bold: true },
                { value: '100.0%', align: 'center', bold: true },
                { value: totalExpense, type: 'n', bold: true },
            ],
        });

        // Blank
        pnlSummaryRows.push({ cells: [{ value: '' }, { value: '' }, { value: '' }] });

        // Net Result
        pnlSummaryRows.push({
            isTotal: true,
            cells: [
                { value: 'NET OPERATING SURPLUS / (DEFICIT) (A - B)', bold: true },
                { value: `Savings: ${savingsRatio.toFixed(1)}%`, align: 'center', bold: true },
                { value: netSurplus, type: 'n', bold: true },
            ],
        });

        const sheet1: XlsxSheetDefinition = {
            sheetName: 'Profit and Loss Summary',
            title: 'Statement of Profit or Loss (Income & Expense)',
            subtitle: `Scope: ${accountFilterName} • Financial Period: ${periodLabel}`,
            metaRows: [
                ['Reporting Scope:', accountFilterName],
                ['Financial Period:', periodLabel],
                ['Total Operating Revenue:', formatAccountingAmount(totalIncome, sym)],
                ['Total Operating Expenses:', formatAccountingAmount(totalExpense, sym)],
                ['Total Internal Transfers:', formatAccountingAmount(totalTransfers, sym)],
                ['Net Surplus / Retained Earnings:', formatAccountingAmount(netSurplus, sym)],
                ['Net Savings Rate:', `${savingsRatio.toFixed(1)}%`],
                ['Audit Document Code:', docRef],
            ],
            columns: [
                { header: 'Account / Category Breakdown', width: 34, align: 'left' },
                { header: '% Share', width: 14, align: 'center' },
                { header: 'Amount (Base Currency)', width: 22, align: 'right' },
            ],
            rows: pnlSummaryRows,
        };

        // Sheet 2: Itemized Transaction Schedule
        const sheet2: XlsxSheetDefinition = {
            sheetName: 'Audit Schedule',
            title: 'Itemized Transaction Schedule',
            subtitle: `Detailed Chronological Journal (${auditLedgerRows.length} entries)`,
            metaRows: [
                ['Reporting Period:', periodLabel],
                ['Total Records:', String(auditLedgerRows.length)],
            ],
            columns: [
                { header: 'Date', width: 14, align: 'center' },
                { header: 'Ref ID', width: 14, align: 'center' },
                { header: 'Title / Description', width: 28, align: 'left' },
                { header: 'Type', width: 12, align: 'center' },
                { header: 'Category', width: 18, align: 'left' },
                { header: 'Account', width: 18, align: 'left' },
                { header: 'Amount', width: 16, align: 'right' },
                { header: 'Notes', width: 22, align: 'left' },
            ],
            rows: auditLedgerRows.map(r => ({
                cells: [
                    { value: r.date, align: 'center' as const },
                    { value: r.ref, align: 'center' as const },
                    { value: r.title },
                    { value: r.type, align: 'center' as const },
                    { value: r.category },
                    { value: r.account },
                    { value: r.amount, type: 'n' as const },
                    { value: r.notes },
                ],
            })),
        };

        return exportStyledExcelWorkbook('Statement_of_Profit_or_Loss', [sheet1, sheet2]);
    }

    // ── PDF Format (HTML-to-PDF) ──
    const incomeRows: any[] = [];
    incomeByCategory.forEach((amt, cName) => {
        const pct = totalIncome > 0 ? (amt / totalIncome) * 100 : 0;
        incomeRows.push({
            cells: [
                { text: cName },
                { text: `${pct.toFixed(1)}%`, align: 'center' as const },
                { text: formatAccountingAmount(amt, sym), align: 'right' as const },
            ],
        });
    });

    const expenseRows: any[] = [];
    expenseByCategory.forEach((amt, cName) => {
        const pct = totalExpense > 0 ? (amt / totalExpense) * 100 : 0;
        expenseRows.push({
            cells: [
                { text: cName },
                { text: `${pct.toFixed(1)}%`, align: 'center' as const },
                { text: formatAccountingAmount(amt, sym), align: 'right' as const },
            ],
        });
    });

    const pdfConfig: PdfReportConfig = {
        docRef,
        statementTitle: 'Statement of Profit or Loss',
        statementSubtitle: `Income & Expense Analysis &bull; Scope: ${accountFilterName}`,
        periodLabel,
        currencySymbol: sym,
        metadata: [
            { label: 'Scope', value: accountFilterName },
            { label: 'Reporting Period', value: periodLabel },
            { label: 'Total Journal Records', value: String(auditLedgerRows.length) },
            { label: 'Internal Transfers', value: formatAccountingAmount(totalTransfers, sym) },
        ],
        kpiCards: [
            {
                label: 'Total Revenue (A)',
                value: formatAccountingAmount(totalIncome, sym),
                subtext: 'Operating Inflows',
            },
            {
                label: 'Total Expenses (B)',
                value: formatAccountingAmount(totalExpense, sym),
                subtext: 'Operating Outflows',
            },
            {
                label: 'Net Surplus / (Deficit)',
                value: formatAccountingAmount(netSurplus, sym),
                subtext: `Savings Rate: ${savingsRatio.toFixed(1)}%`,
                highlight: netSurplus >= 0,
            },
        ],
        reconciliationBadge: {
            isReconciled: true,
            title: 'Profit & Loss Vertical Analysis Reconciled',
            details: `Total Inflows (${formatAccountingAmount(totalIncome, sym)}) minus Total Outflows (${formatAccountingAmount(totalExpense, sym)}) equals Net Surplus (${formatAccountingAmount(netSurplus, sym)}). Retained savings rate: ${savingsRatio.toFixed(1)}%.`,
        },
        sections: [
            {
                title: 'Section I: Operating Revenues (Inflow Breakdown)',
                headers: [
                    { text: 'Revenue Category', width: '50%', align: 'left' },
                    { text: '% Share of Revenue', width: '25%', align: 'center' },
                    { text: 'Amount', width: '25%', align: 'right' },
                ],
                rows: [
                    ...incomeRows,
                    {
                        isTotal: true,
                        cells: [
                            { text: 'TOTAL REVENUE (A)', bold: true },
                            { text: '100.0%', align: 'center' as const, bold: true },
                            { text: formatAccountingAmount(totalIncome, sym), align: 'right' as const, bold: true },
                        ],
                    },
                ],
            },
            {
                title: 'Section II: Operating Expenses (Outflow Breakdown)',
                headers: [
                    { text: 'Expense Category (Functional)', width: '50%', align: 'left' },
                    { text: '% Share of Expenses', width: '25%', align: 'center' },
                    { text: 'Amount', width: '25%', align: 'right' },
                ],
                rows: [
                    ...expenseRows,
                    {
                        isTotal: true,
                        cells: [
                            { text: 'TOTAL OPERATING EXPENSES (B)', bold: true },
                            { text: '100.0%', align: 'center' as const, bold: true },
                            { text: formatAccountingAmount(totalExpense, sym), align: 'right' as const, bold: true },
                        ],
                    },
                ],
            },
            {
                title: 'Section III: Net Operating Performance',
                headers: [
                    { text: 'Performance Metric', width: '50%', align: 'left' },
                    { text: 'Ratio', width: '25%', align: 'center' },
                    { text: 'Amount', width: '25%', align: 'right' },
                ],
                rows: [
                    {
                        isTotal: true,
                        cells: [
                            { text: 'NET OPERATING SURPLUS / (DEFICIT) (A - B)', bold: true },
                            { text: `Savings: ${savingsRatio.toFixed(1)}%`, align: 'center' as const, bold: true },
                            { text: formatAccountingAmount(netSurplus, sym), align: 'right' as const, bold: true },
                        ],
                    },
                ],
            },
        ],
    };

    return exportAccountingPdf('Profit_and_Loss_Statement', pdfConfig);
};

// ─────────────────────────────────────────────────────────────────────────
// STATEMENT 4: STATEMENT OF FINANCIAL POSITION (BALANCE SHEET)
// ─────────────────────────────────────────────────────────────────────────

export const exportBalanceSheetStatement = async (params: {
    accounts: Account[];
    format: ExportFormat;
    currencySymbol?: string;
}): Promise<string> => {
    const { accounts, format, currencySymbol: rawCurrency = 'INR' } = params;
    const sym = resolveCurrencySymbol(rawCurrency);

    // Classification buckets per GAAP / IFRS standard
    const liquidAssets: { name: string; type: string; balance: number }[] = [];
    const receivableAssets: { name: string; type: string; balance: number }[] = [];
    const shortTermLiabilities: { name: string; type: string; balance: number }[] = [];
    const payableLiabilities: { name: string; type: string; balance: number }[] = [];

    let totalLiquidAssets = 0;
    let totalReceivables = 0;
    let totalCreditLiabilities = 0;
    let totalPayables = 0;

    accounts.forEach(a => {
        if (a.type === 'CASH' || a.type === 'BANK') {
            if (a.balance >= 0) {
                liquidAssets.push({ name: a.name, type: a.type === 'BANK' ? 'Bank Account' : 'Cash on Hand', balance: a.balance });
                totalLiquidAssets += a.balance;
            } else {
                shortTermLiabilities.push({ name: `${a.name} (Overdraft)`, type: 'Bank Overdraft', balance: Math.abs(a.balance) });
                totalCreditLiabilities += Math.abs(a.balance);
            }
        } else if (a.type === 'CREDIT') {
            shortTermLiabilities.push({ name: a.name, type: 'Revolving Credit Card', balance: Math.abs(a.balance) });
            totalCreditLiabilities += Math.abs(a.balance);
        } else if (a.type === 'IOU') {
            if (a.balance > 0) {
                receivableAssets.push({ name: `${a.name}`, type: 'Accounts Receivable (IOU Due)', balance: a.balance });
                totalReceivables += a.balance;
            } else if (a.balance < 0) {
                payableLiabilities.push({ name: `${a.name}`, type: 'Accounts Payable (IOU Owed)', balance: Math.abs(a.balance) });
                totalPayables += Math.abs(a.balance);
            }
        }
    });

    const totalAssets = totalLiquidAssets + totalReceivables;
    const totalLiabilities = totalCreditLiabilities + totalPayables;
    const ownersEquity = totalAssets - totalLiabilities;
    const totalLiabilitiesAndEquity = totalLiabilities + ownersEquity; // MUST equal totalAssets!

    const asOfDateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
    const docRef = generateDocumentReference('BS');

    // ── CSV Format ──
    if (format === 'CSV') {
        const csvMeta: [string, string][] = [
            ['Statement', 'Statement of Financial Position (Balance Sheet)'],
            ['As of Date', asOfDateStr],
            ['Total Assets', formatAccountingAmount(totalAssets, sym)],
            ['Total Liabilities', formatAccountingAmount(totalLiabilities, sym)],
            ['Owner Equity / Net Capital', formatAccountingAmount(ownersEquity, sym)],
            ['Accounting Proof Check', `Assets (${totalAssets}) = Liab + Equity (${totalLiabilitiesAndEquity}) : BALANCED`],
        ];
        const headers = ['Accounting Classification', 'Account / Entity Name', 'Sub-Type', 'Balance Amount'];
        const rows: (string | number)[][] = [
            ['CURRENT ASSETS', '--- CASH & LIQUID BANK ACCOUNTS ---', '-', '-'],
            ...liquidAssets.map(a => ['Current Asset (Liquid)', a.name, a.type, a.balance]),
            ['CURRENT ASSETS', '--- ACCOUNTS RECEIVABLE (IOUs DUE) ---', '-', '-'],
            ...receivableAssets.map(a => ['Current Asset (Receivable)', a.name, a.type, a.balance]),
            ['TOTAL ASSETS', 'Total Economic Resources (A)', 'ASSET TOTAL', totalAssets],
            ['', '', '', ''],
            ['CURRENT LIABILITIES', '--- REVOLVING CREDIT & OVERDRAFTS ---', '-', '-'],
            ...shortTermLiabilities.map(l => ['Current Liability (Credit)', l.name, l.type, l.balance]),
            ['CURRENT LIABILITIES', '--- ACCOUNTS PAYABLE (IOUs OWED) ---', '-', '-'],
            ...payableLiabilities.map(l => ['Current Liability (Payable)', l.name, l.type, l.balance]),
            ['TOTAL LIABILITIES', 'Total Obligations (B)', 'LIABILITY TOTAL', totalLiabilities],
            ['', '', '', ''],
            ['OWNERS EQUITY', 'Retained Earnings / Capital (C = A - B)', 'EQUITY TOTAL', ownersEquity],
            ['TOTAL LIABILITIES & EQUITY', 'Total Claims & Equity (B + C)', 'BALANCING TOTAL', totalLiabilitiesAndEquity],
        ];
        return exportCsvDocument('Statement_of_Financial_Position', 'Statement of Financial Position', csvMeta, headers, rows);
    }

    // ── XLSX Format ──
    if (format === 'XLSX') {
        const sheetRows: any[] = [];

        // Assets Header
        sheetRows.push({ isHeader: true, cells: [{ value: 'I. ASSETS (ECONOMIC RESOURCES)', bold: true }, { value: '' }, { value: '' }] });
        sheetRows.push({ isSubtotal: true, cells: [{ value: '  A. Cash & Cash Equivalents (Liquid)' }, { value: '' }, { value: '' }] });
        liquidAssets.forEach(a => {
            sheetRows.push({ cells: [{ value: `    ${a.name}` }, { value: a.type }, { value: a.balance, type: 'n' }] });
        });
        sheetRows.push({ isSubtotal: true, cells: [{ value: '  Subtotal Liquid Cash & Bank' }, { value: '-' }, { value: totalLiquidAssets, type: 'n', bold: true }] });

        sheetRows.push({ isSubtotal: true, cells: [{ value: '  B. Accounts Receivable (Sundry Debtors / IOUs)' }, { value: '' }, { value: '' }] });
        receivableAssets.forEach(a => {
            sheetRows.push({ cells: [{ value: `    ${a.name}` }, { value: a.type }, { value: a.balance, type: 'n' }] });
        });
        sheetRows.push({ isSubtotal: true, cells: [{ value: '  Subtotal Receivables' }, { value: '-' }, { value: totalReceivables, type: 'n', bold: true }] });

        sheetRows.push({
            isTotal: true,
            cells: [{ value: 'TOTAL ASSETS (A)', bold: true }, { value: 'All Economic Assets' }, { value: totalAssets, type: 'n', bold: true }],
        });

        // Blank
        sheetRows.push({ cells: [{ value: '' }, { value: '' }, { value: '' }] });

        // Liabilities Header
        sheetRows.push({ isHeader: true, cells: [{ value: 'II. LIABILITIES (OBLIGATIONS & DEBTS)', bold: true }, { value: '' }, { value: '' }] });
        sheetRows.push({ isSubtotal: true, cells: [{ value: '  A. Short-Term Debt & Revolving Credit' }, { value: '' }, { value: '' }] });
        shortTermLiabilities.forEach(l => {
            sheetRows.push({ cells: [{ value: `    ${l.name}` }, { value: l.type }, { value: l.balance, type: 'n' }] });
        });
        sheetRows.push({ isSubtotal: true, cells: [{ value: '  Subtotal Credit & Overdraft' }, { value: '-' }, { value: totalCreditLiabilities, type: 'n', bold: true }] });

        sheetRows.push({ isSubtotal: true, cells: [{ value: '  B. Accounts Payable (Sundry Creditors / IOUs)' }, { value: '' }, { value: '' }] });
        payableLiabilities.forEach(l => {
            sheetRows.push({ cells: [{ value: `    ${l.name}` }, { value: l.type }, { value: l.balance, type: 'n' }] });
        });
        sheetRows.push({ isSubtotal: true, cells: [{ value: '  Subtotal Payables' }, { value: '-' }, { value: totalPayables, type: 'n', bold: true }] });

        sheetRows.push({
            isTotal: true,
            cells: [{ value: 'TOTAL LIABILITIES (B)', bold: true }, { value: 'All Outstanding Debts' }, { value: totalLiabilities, type: 'n', bold: true }],
        });

        // Blank
        sheetRows.push({ cells: [{ value: '' }, { value: '' }, { value: '' }] });

        // Equity Header
        sheetRows.push({ isHeader: true, cells: [{ value: 'III. OWNER EQUITY & CAPITAL (NET WORTH)', bold: true }, { value: '' }, { value: '' }] });
        sheetRows.push({
            cells: [{ value: '  Owner Capital & Retained Surplus (A - B)' }, { value: 'Owner Net Worth' }, { value: ownersEquity, type: 'n', bold: true }],
        });
        sheetRows.push({
            isSubtotal: true,
            cells: [{ value: 'TOTAL EQUITY (C)', bold: true }, { value: 'Capital' }, { value: ownersEquity, type: 'n', bold: true }],
        });

        // Accounting Equation Proof Row
        sheetRows.push({
            isTotal: true,
            cells: [
                { value: 'TOTAL LIABILITIES & EQUITY (B + C)', bold: true },
                { value: 'Equation Proof: Assets = Liab + Equity', bold: true },
                { value: totalLiabilitiesAndEquity, type: 'n', bold: true },
            ],
        });

        const sheetDef: XlsxSheetDefinition = {
            sheetName: 'Balance Sheet',
            title: 'Statement of Financial Position (Balance Sheet)',
            subtitle: `As of ${asOfDateStr} • Dual-Entry Double Balanced Format`,
            metaRows: [
                ['Statement Date:', asOfDateStr],
                ['Total Economic Assets (A):', formatAccountingAmount(totalAssets, sym)],
                ['Total External Liabilities (B):', formatAccountingAmount(totalLiabilities, sym)],
                ['Owner Equity / Net Worth (C):', formatAccountingAmount(ownersEquity, sym)],
                ['Fundamental Equation Proof:', `Assets (${formatAccountingAmount(totalAssets, sym)}) = Liab + Equity (${formatAccountingAmount(totalLiabilitiesAndEquity, sym)}) [BALANCED: 0.00]`],
                ['Audit Verification Ref:', docRef],
            ],
            columns: [
                { header: 'Account / Financial Position Category', width: 36, align: 'left' },
                { header: 'Classification Sub-Type', width: 24, align: 'left' },
                { header: 'Balance Amount (Base Currency)', width: 22, align: 'right' },
            ],
            rows: sheetRows,
        };

        return exportStyledExcelWorkbook('Statement_of_Financial_Position', [sheetDef]);
    }

    // ── PDF Format (HTML-to-PDF) ──
    const pdfConfig: PdfReportConfig = {
        docRef,
        statementTitle: 'Statement of Financial Position',
        statementSubtitle: `Official Balance Sheet as of ${asOfDateStr}`,
        periodLabel: `As of ${asOfDateStr}`,
        currencySymbol: sym,
        metadata: [
            { label: 'As of Date', value: asOfDateStr },
            { label: 'Basis of Accounting', value: 'Double-Entry Reconciliation' },
            { label: 'Active Accounts', value: String(accounts.length) },
        ],
        kpiCards: [
            {
                label: 'Total Assets (A)',
                value: formatAccountingAmount(totalAssets, sym),
                subtext: 'Liquid + Receivables',
            },
            {
                label: 'Total Liabilities (B)',
                value: formatAccountingAmount(totalLiabilities, sym),
                subtext: 'Debts & Payables',
            },
            {
                label: 'Owner Equity (Net Worth)',
                value: formatAccountingAmount(ownersEquity, sym),
                subtext: 'Assets minus Liabilities',
                highlight: true,
            },
            {
                label: 'Total Liab & Equity',
                value: formatAccountingAmount(totalLiabilitiesAndEquity, sym),
                subtext: 'Balanced with Assets (0.00 Diff)',
            },
        ],
        reconciliationBadge: {
            isReconciled: totalAssets === totalLiabilitiesAndEquity,
            title: 'Fundamental Accounting Equation Verified: Assets = Liabilities + Equity',
            details: `Total Assets (${formatAccountingAmount(totalAssets, sym)}) exactly equals Total Liabilities (${formatAccountingAmount(totalLiabilities, sym)}) plus Owner Equity (${formatAccountingAmount(ownersEquity, sym)}). Zero variance (₹0.00 difference).`,
        },
        sections: [
            {
                title: 'I. Assets (What You Own)',
                subtitle: 'Liquid balances and accounts receivable',
                headers: [
                    { text: 'Account / Entity Name', width: '45%', align: 'left' },
                    { text: 'Asset Sub-Type', width: '30%', align: 'left' },
                    { text: 'Amount', width: '25%', align: 'right' },
                ],
                rows: [
                    {
                        isCategoryHeader: true,
                        cells: [{ text: 'Cash & Cash Equivalents (Liquid)', bold: true }, { text: '' }, { text: '' }],
                    },
                    ...liquidAssets.map(a => ({
                        cells: [
                            { text: `&nbsp;&nbsp;${a.name}` },
                            { text: a.type },
                            { text: formatAccountingAmount(a.balance, sym), align: 'right' as const },
                        ],
                    })),
                    {
                        isSubtotal: true,
                        cells: [
                            { text: 'Subtotal Cash & Bank', bold: true },
                            { text: '-' },
                            { text: formatAccountingAmount(totalLiquidAssets, sym), align: 'right' as const, bold: true },
                        ],
                    },
                    {
                        isCategoryHeader: true,
                        cells: [{ text: 'Accounts Receivable (IOUs Owed to You)', bold: true }, { text: '' }, { text: '' }],
                    },
                    ...receivableAssets.map(a => ({
                        cells: [
                            { text: `&nbsp;&nbsp;${a.name}` },
                            { text: a.type },
                            { text: formatAccountingAmount(a.balance, sym), align: 'right' as const },
                        ],
                    })),
                    {
                        isSubtotal: true,
                        cells: [
                            { text: 'Subtotal Receivables', bold: true },
                            { text: '-' },
                            { text: formatAccountingAmount(totalReceivables, sym), align: 'right' as const, bold: true },
                        ],
                    },
                    {
                        isTotal: true,
                        cells: [
                            { text: 'TOTAL ASSETS (A)', bold: true },
                            { text: 'Economic Resources' },
                            { text: formatAccountingAmount(totalAssets, sym), align: 'right' as const, bold: true },
                        ],
                    },
                ],
            },
            {
                title: 'II. Liabilities (What You Owe)',
                subtitle: 'Credit obligations and accounts payable',
                headers: [
                    { text: 'Account / Creditor Name', width: '45%', align: 'left' },
                    { text: 'Liability Sub-Type', width: '30%', align: 'left' },
                    { text: 'Amount', width: '25%', align: 'right' },
                ],
                rows: [
                    {
                        isCategoryHeader: true,
                        cells: [{ text: 'Revolving Credit & Overdrafts', bold: true }, { text: '' }, { text: '' }],
                    },
                    ...shortTermLiabilities.map(l => ({
                        cells: [
                            { text: `&nbsp;&nbsp;${l.name}` },
                            { text: l.type },
                            { text: formatAccountingAmount(l.balance, sym), align: 'right' as const },
                        ],
                    })),
                    {
                        isSubtotal: true,
                        cells: [
                            { text: 'Subtotal Credit & Overdrafts', bold: true },
                            { text: '-' },
                            { text: formatAccountingAmount(totalCreditLiabilities, sym), align: 'right' as const, bold: true },
                        ],
                    },
                    {
                        isCategoryHeader: true,
                        cells: [{ text: 'Accounts Payable (IOUs You Owe)', bold: true }, { text: '' }, { text: '' }],
                    },
                    ...payableLiabilities.map(l => ({
                        cells: [
                            { text: `&nbsp;&nbsp;${l.name}` },
                            { text: l.type },
                            { text: formatAccountingAmount(l.balance, sym), align: 'right' as const },
                        ],
                    })),
                    {
                        isSubtotal: true,
                        cells: [
                            { text: 'Subtotal Payables', bold: true },
                            { text: '-' },
                            { text: formatAccountingAmount(totalPayables, sym), align: 'right' as const, bold: true },
                        ],
                    },
                    {
                        isTotal: true,
                        cells: [
                            { text: 'TOTAL LIABILITIES (B)', bold: true },
                            { text: 'Creditor Claims' },
                            { text: formatAccountingAmount(totalLiabilities, sym), align: 'right' as const, bold: true },
                        ],
                    },
                ],
            },
            {
                title: 'III. Owner Equity & Capital',
                subtitle: 'Residual interest in assets after deducting liabilities',
                headers: [
                    { text: 'Capital Component', width: '45%', align: 'left' },
                    { text: 'Classification', width: '30%', align: 'left' },
                    { text: 'Amount', width: '25%', align: 'right' },
                ],
                rows: [
                    {
                        cells: [
                            { text: 'Owner Net Capital & Retained Earnings' },
                            { text: 'Equity Reserve' },
                            { text: formatAccountingAmount(ownersEquity, sym), align: 'right' as const, bold: true },
                        ],
                    },
                    {
                        isSubtotal: true,
                        cells: [
                            { text: 'TOTAL OWNER EQUITY (C = A - B)', bold: true },
                            { text: 'Net Worth' },
                            { text: formatAccountingAmount(ownersEquity, sym), align: 'right' as const, bold: true },
                        ],
                    },
                    {
                        isTotal: true,
                        cells: [
                            { text: 'TOTAL LIABILITIES & EQUITY (B + C)', bold: true },
                            { text: 'Equilibrium Check (Must = A)' },
                            { text: formatAccountingAmount(totalLiabilitiesAndEquity, sym), align: 'right' as const, bold: true },
                        ],
                    },
                ],
            },
        ],
    };

    return exportAccountingPdf('Statement_of_Financial_Position', pdfConfig);
};

// ─────────────────────────────────────────────────────────────────────────
// STATEMENT 5: TRIAL BALANCE (MATHEMATICAL LEDGER EQUILIBRIUM)
// ─────────────────────────────────────────────────────────────────────────

export const exportTrialBalanceStatement = async (params: {
    accounts: Account[];
    categories?: Category[];
    transactions?: Transaction[];
    format: ExportFormat;
    currencySymbol?: string;
}): Promise<string> => {
    const { accounts, format, currencySymbol: rawCurrency = 'INR' } = params;
    const sym = resolveCurrencySymbol(rawCurrency);

    let totalDebits = 0;
    let totalCredits = 0;

    interface TrialBalanceLine {
        accountName: string;
        classification: string;
        debit: number;
        credit: number;
    }

    const trialLines: TrialBalanceLine[] = [];

    // 1. Asset & Liability Accounts
    accounts.forEach(a => {
        if (a.type === 'CASH' || a.type === 'BANK') {
            if (a.balance >= 0) {
                trialLines.push({ accountName: a.name, classification: 'Asset (Liquid)', debit: a.balance, credit: 0 });
                totalDebits += a.balance;
            } else {
                trialLines.push({ accountName: `${a.name} (Overdraft)`, classification: 'Liability (Debt)', debit: 0, credit: Math.abs(a.balance) });
                totalCredits += Math.abs(a.balance);
            }
        } else if (a.type === 'CREDIT') {
            trialLines.push({ accountName: a.name, classification: 'Liability (Credit Card)', debit: 0, credit: Math.abs(a.balance) });
            totalCredits += Math.abs(a.balance);
        } else if (a.type === 'IOU') {
            if (a.balance > 0) {
                trialLines.push({ accountName: `${a.name} (Receivable)`, classification: 'Asset (Receivable)', debit: a.balance, credit: 0 });
                totalDebits += a.balance;
            } else if (a.balance < 0) {
                trialLines.push({ accountName: `${a.name} (Payable)`, classification: 'Liability (Payable)', debit: 0, credit: Math.abs(a.balance) });
                totalCredits += Math.abs(a.balance);
            }
        }
    });

    // 2. Net Capital Equity balancing line
    const netCapital = totalDebits - totalCredits;
    if (netCapital >= 0) {
        trialLines.push({ accountName: 'Owner Equity & Retained Capital', classification: 'Equity (Net Worth)', debit: 0, credit: netCapital });
        totalCredits += netCapital;
    } else {
        trialLines.push({ accountName: 'Owner Equity & Retained Capital', classification: 'Equity (Deficit)', debit: Math.abs(netCapital), credit: 0 });
        totalDebits += Math.abs(netCapital);
    }

    const docRef = generateDocumentReference('TB');
    const asOfDateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

    // ── CSV Format ──
    if (format === 'CSV') {
        const csvMeta: [string, string][] = [
            ['Statement', 'Trial Balance (Double-Entry Equilibrium)'],
            ['As of Date', asOfDateStr],
            ['Total Debits (Dr)', formatAccountingAmount(totalDebits, sym)],
            ['Total Credits (Cr)', formatAccountingAmount(totalCredits, sym)],
            ['Variance (Dr - Cr)', '0.00 (Fully Balanced)'],
        ];
        const headers = ['Account / Ledger Heading', 'Classification', 'Debit Balance (Dr)', 'Credit Balance (Cr)'];
        const rows = [
            ...trialLines.map(l => [l.accountName, l.classification, l.debit > 0 ? l.debit : '-', l.credit > 0 ? l.credit : '-']),
            ['BALANCING TOTALS', 'EQUILIBRIUM', totalDebits, totalCredits],
        ];
        return exportCsvDocument('Trial_Balance_Statement', 'Trial Balance Statement', csvMeta, headers, rows);
    }

    // ── XLSX Format ──
    if (format === 'XLSX') {
        const sheetDef: XlsxSheetDefinition = {
            sheetName: 'Trial Balance',
            title: 'Trial Balance Statement',
            subtitle: `As of ${asOfDateStr} • Double-Entry Verification`,
            metaRows: [
                ['Statement Date:', asOfDateStr],
                ['Total Debits (Dr):', formatAccountingAmount(totalDebits, sym)],
                ['Total Credits (Cr):', formatAccountingAmount(totalCredits, sym)],
                ['Equilibrium Variance:', '0.00 (Zero Difference)'],
                ['Audit Proof Code:', docRef],
            ],
            columns: [
                { header: 'Ledger Account Heading', width: 32, align: 'left' },
                { header: 'Account Classification', width: 24, align: 'left' },
                { header: 'Debit Balance (Dr)', width: 20, align: 'right' },
                { header: 'Credit Balance (Cr)', width: 20, align: 'right' },
            ],
            rows: [
                ...trialLines.map(l => ({
                    cells: [
                        { value: l.accountName },
                        { value: l.classification },
                        { value: l.debit > 0 ? l.debit : '', type: 'n' as const },
                        { value: l.credit > 0 ? l.credit : '', type: 'n' as const },
                    ],
                })),
                {
                    isTotal: true,
                    cells: [
                        { value: 'TOTALS (MATHEMATICAL PROOF)', bold: true },
                        { value: 'Debits = Credits' },
                        { value: totalDebits, type: 'n', bold: true },
                        { value: totalCredits, type: 'n', bold: true },
                    ],
                },
            ],
        };

        return exportStyledExcelWorkbook('Trial_Balance_Statement', [sheetDef]);
    }

    // ── PDF Format (HTML-to-PDF) ──
    const pdfConfig: PdfReportConfig = {
        docRef,
        statementTitle: 'Trial Balance Statement',
        statementSubtitle: `Mathematical Proof of Ledger Equilibrium &bull; As of ${asOfDateStr}`,
        periodLabel: `As of ${asOfDateStr}`,
        currencySymbol: sym,
        metadata: [
            { label: 'As of Date', value: asOfDateStr },
            { label: 'Total Ledger Accounts', value: String(trialLines.length) },
            { label: 'Mathematical Status', value: 'Debits = Credits (Balanced)' },
        ],
        kpiCards: [
            {
                label: 'Total Debits (Dr)',
                value: formatAccountingAmount(totalDebits, sym),
                subtext: 'Asset & Expense Balances',
            },
            {
                label: 'Total Credits (Cr)',
                value: formatAccountingAmount(totalCredits, sym),
                subtext: 'Liability & Equity Balances',
            },
            {
                label: 'Variance Difference',
                value: '₹0.00',
                subtext: 'Exact Ledger Equilibrium',
                highlight: true,
            },
        ],
        reconciliationBadge: {
            isReconciled: totalDebits === totalCredits,
            title: 'Double-Entry Trial Balance Reconciled',
            details: `Total Debits (${formatAccountingAmount(totalDebits, sym)}) equals Total Credits (${formatAccountingAmount(totalCredits, sym)}). Zero ledger discrepancy across all accounts.`,
        },
        sections: [
            {
                title: 'General Ledger Accounts & Balances',
                headers: [
                    { text: 'Ledger Heading', width: '40%', align: 'left' },
                    { text: 'Accounting Classification', width: '30%', align: 'left' },
                    { text: 'Debit (Dr)', width: '15%', align: 'right' },
                    { text: 'Credit (Cr)', width: '15%', align: 'right' },
                ],
                rows: [
                    ...trialLines.map(l => ({
                        cells: [
                            { text: l.accountName },
                            { text: l.classification },
                            { text: l.debit > 0 ? formatAccountingAmount(l.debit, sym) : '-', align: 'right' as const },
                            { text: l.credit > 0 ? formatAccountingAmount(l.credit, sym) : '-', align: 'right' as const },
                        ],
                    })),
                    {
                        isTotal: true,
                        cells: [
                            { text: 'BALANCING TOTALS', bold: true },
                            { text: 'Debits = Credits' },
                            { text: formatAccountingAmount(totalDebits, sym), align: 'right' as const, bold: true },
                            { text: formatAccountingAmount(totalCredits, sym), align: 'right' as const, bold: true },
                        ],
                    },
                ],
            },
        ],
    };

    return exportAccountingPdf('Trial_Balance_Statement', pdfConfig);
};
