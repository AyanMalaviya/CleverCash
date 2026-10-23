// src/services/StatementExportService.ts
import { cacheDirectory, documentDirectory, writeAsStringAsync, EncodingType } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { Account, Transaction, Category } from '../types/database';

export type StatementType = 'ACCOUNT_STATEMENT' | 'PARTY_IOU' | 'EXPENSE_SHEET' | 'BALANCE_SHEET';
export type ExportFormat = 'PDF' | 'XLSX';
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
            return { startDate: start, endDate: end, label: `Year ${year}` };
        }
        case 'LAST_YEAR': {
            const start = new Date(year - 1, 0, 1, 0, 0, 0);
            const end = new Date(year - 1, 11, 31, 23, 59, 59);
            return { startDate: start, endDate: end, label: `Year ${year - 1}` };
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
            return { startDate: start, endDate: end, label: 'All Time' };
        }
    }
};

const formatCurr = (amount: number, symbol = 'INR'): string => {
    const val = Math.abs(amount).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    return `${symbol} ${val}`;
};

const safeShare = async (fileUri: string, mimeType: string, title: string) => {
    if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
            mimeType,
            dialogTitle: title,
            UTI: mimeType === 'application/pdf' ? 'com.adobe.pdf' : 'org.openxmlformats.spreadsheetml.sheet',
        });
    } else {
        throw new Error('Sharing is not available on this device');
    }
};

// ── Generic Excel Exporter ──────────────────────────────────────────────

const exportExcelWorkbook = async (
    fileName: string,
    sheetName: string,
    aoaData: (string | number)[][]
): Promise<string> => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoaData);

    // Auto-fit column widths
    const colWidths = aoaData.reduce<number[]>((acc, row) => {
        row.forEach((cell, idx) => {
            const len = cell ? String(cell).length : 10;
            acc[idx] = Math.max(acc[idx] || 10, Math.min(len + 3, 40));
        });
        return acc;
    }, []);
    ws['!cols'] = colWidths.map(w => ({ wch: w }));

    XLSX.utils.book_append_sheet(wb, ws, sheetName.substring(0, 31));
    const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });

    const baseDir = cacheDirectory || documentDirectory || '';
    const cleanBase = baseDir.endsWith('/') ? baseDir : `${baseDir}/`;
    const fileUri = `${cleanBase}${fileName}_${Date.now()}.xlsx`;
    await writeAsStringAsync(fileUri, base64, { encoding: EncodingType.Base64 });

    await safeShare(
        fileUri,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        `Export ${sheetName}`
    );
    return fileUri;
};

// ── Generic PDF Exporter with Pagination ────────────────────────────────

interface PdfTableColumn {
    header: string;
    width: number;
    align?: 'left' | 'right' | 'center';
}

const exportPdfDocument = async (
    fileName: string,
    title: string,
    subtitle: string,
    metadataRows: string[],
    summaryBoxes: { label: string; value: string }[],
    columns: PdfTableColumn[],
    rows: (string | number)[][]
): Promise<string> => {
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const PAGE_WIDTH = 595.28;
    const PAGE_HEIGHT = 841.89;
    const MARGIN = 36;
    const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

    let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let currentY = PAGE_HEIGHT - MARGIN;

    // Helper to draw text safely
    const drawText = (
        text: string,
        x: number,
        y: number,
        size = 9,
        isBold = false,
        color = rgb(0.15, 0.15, 0.2)
    ) => {
        const clean = text.replace(/[^\x20-\x7E]/g, ' ');
        page.drawText(clean, {
            x,
            y,
            size,
            font: isBold ? fontBold : font,
            color,
        });
    };

    // Header Title
    drawText('CLEVERCASH', MARGIN, currentY, 16, true, rgb(0.25, 0.35, 0.85));
    currentY -= 16;
    drawText(title.toUpperCase(), MARGIN, currentY, 13, true, rgb(0.1, 0.1, 0.2));
    currentY -= 14;
    drawText(subtitle, MARGIN, currentY, 9, false, rgb(0.4, 0.4, 0.5));
    currentY -= 14;

    // Metadata lines
    metadataRows.forEach(line => {
        drawText(line, MARGIN, currentY, 8.5, false, rgb(0.3, 0.3, 0.4));
        currentY -= 11;
    });
    currentY -= 6;

    // Summary Cards (horizontal row)
    if (summaryBoxes.length > 0) {
        const boxWidth = (CONTENT_WIDTH - (summaryBoxes.length - 1) * 8) / summaryBoxes.length;
        const boxHeight = 36;

        summaryBoxes.forEach((box, i) => {
            const boxX = MARGIN + i * (boxWidth + 8);
            page.drawRectangle({
                x: boxX,
                y: currentY - boxHeight,
                width: boxWidth,
                height: boxHeight,
                color: rgb(0.96, 0.97, 1.0),
                borderColor: rgb(0.82, 0.86, 0.96),
                borderWidth: 1,
            });

            drawText(box.label.toUpperCase(), boxX + 8, currentY - 14, 7.5, true, rgb(0.35, 0.4, 0.6));
            drawText(box.value, boxX + 8, currentY - 28, 10, true, rgb(0.1, 0.15, 0.35));
        });
        currentY -= boxHeight + 14;
    }

    // Table Header function
    const drawTableHeader = () => {
        page.drawRectangle({
            x: MARGIN,
            y: currentY - 18,
            width: CONTENT_WIDTH,
            height: 18,
            color: rgb(0.24, 0.32, 0.72),
        });

        let curX = MARGIN;
        columns.forEach(col => {
            const textX = curX + 6;
            drawText(col.header.toUpperCase(), textX, currentY - 13, 7.5, true, rgb(1, 1, 1));
            curX += col.width;
        });
        currentY -= 18;
    };

    drawTableHeader();

    // Table Rows
    const ROW_HEIGHT = 16;
    rows.forEach((row, rowIndex) => {
        // Pagination check
        if (currentY - ROW_HEIGHT < MARGIN + 20) {
            drawText(
                `Page ${pdfDoc.getPageCount()}`,
                PAGE_WIDTH - MARGIN - 40,
                MARGIN - 15,
                7.5,
                false,
                rgb(0.5, 0.5, 0.6)
            );

            page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
            currentY = PAGE_HEIGHT - MARGIN;
            drawTableHeader();
        }

        // Alternating row background
        if (rowIndex % 2 === 1) {
            page.drawRectangle({
                x: MARGIN,
                y: currentY - ROW_HEIGHT,
                width: CONTENT_WIDTH,
                height: ROW_HEIGHT,
                color: rgb(0.97, 0.98, 0.99),
            });
        }

        // Thin bottom border
        page.drawLine({
            start: { x: MARGIN, y: currentY - ROW_HEIGHT },
            end: { x: MARGIN + CONTENT_WIDTH, y: currentY - ROW_HEIGHT },
            thickness: 0.5,
            color: rgb(0.9, 0.92, 0.95),
        });

        let curX = MARGIN;
        columns.forEach((col, colIdx) => {
            const rawVal = row[colIdx] !== undefined && row[colIdx] !== null ? String(row[colIdx]) : '';
            const maxChars = Math.max(4, Math.floor(col.width / 5.2));
            const truncated = rawVal.length > maxChars ? `${rawVal.substring(0, maxChars - 2)}..` : rawVal;

            let textX = curX + 6;
            if (col.align === 'right') {
                const textWidth = truncated.length * 4.8;
                textX = Math.max(curX + 6, curX + col.width - textWidth - 6);
            }

            drawText(truncated, textX, currentY - 12, 7.5, false, rgb(0.2, 0.2, 0.25));
            curX += col.width;
        });

        currentY -= ROW_HEIGHT;
    });

    drawText(
        `Page ${pdfDoc.getPageCount()}`,
        PAGE_WIDTH - MARGIN - 40,
        MARGIN - 15,
        7.5,
        false,
        rgb(0.5, 0.5, 0.6)
    );

    const base64 = await pdfDoc.saveAsBase64({ dataUri: false });
    const baseDir = cacheDirectory || documentDirectory || '';
    const cleanBase = baseDir.endsWith('/') ? baseDir : `${baseDir}/`;
    const fileUri = `${cleanBase}${fileName}_${Date.now()}.pdf`;
    await writeAsStringAsync(fileUri, base64, { encoding: EncodingType.Base64 });

    await safeShare(fileUri, 'application/pdf', `Export ${title}`);
    return fileUri;
};

// ── EXPORT 1: ACCOUNT STATEMENT (BANK / CASH PASSBOOK) ──────────────────

export const exportAccountStatement = async (params: {
    account: Account;
    transactions: Transaction[];
    allAccountTransactions: Transaction[];
    accounts: Account[];
    categories: Category[];
    periodLabel: string;
    startDateStr: string;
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
        isAllTime,
        format,
        currencySymbol = 'INR',
    } = params;

    const accMap = new Map<number, Account>();
    accounts.forEach(a => accMap.set(a.id, a));

    const catMap = new Map<number, Category>();
    categories.forEach(c => catMap.set(c.id, c));

    // Calculate opening balance at startDateStr
    let futureNetChange = 0;
    if (!isAllTime) {
        allAccountTransactions.forEach(tx => {
            if (tx.date >= startDateStr) {
                if (tx.type === 'INCOME' && tx.account_id === account.id) {
                    futureNetChange += tx.amount;
                } else if (tx.type === 'EXPENSE' && tx.account_id === account.id) {
                    futureNetChange -= tx.amount;
                } else if (tx.type === 'TRANSFER') {
                    if (tx.account_id === account.id) futureNetChange -= tx.amount;
                    if (tx.to_account_id === account.id) futureNetChange += tx.amount;
                }
            }
        });
    }

    const openingBalance = isAllTime ? 0 : account.balance - futureNetChange;

    // Sort transactions within period chronologically
    const sortedTxs = [...transactions].sort((a, b) => a.date.localeCompare(b.date));

    let runningBalance = openingBalance;
    let totalCredits = 0;
    let totalDebits = 0;

    const ledgerRows: {
        date: string;
        description: string;
        category: string;
        debit: string;
        credit: string;
        balance: string;
    }[] = [];

    sortedTxs.forEach(tx => {
        let debitAmt = 0;
        let creditAmt = 0;
        let desc = tx.title;

        const cat = tx.category_id ? catMap.get(tx.category_id) : null;
        const categoryName = cat ? cat.name : (tx.type === 'TRANSFER' ? 'Transfer' : '-');

        if (tx.type === 'INCOME' && tx.account_id === account.id) {
            creditAmt = tx.amount;
            totalCredits += tx.amount;
            runningBalance += tx.amount;
        } else if (tx.type === 'EXPENSE' && tx.account_id === account.id) {
            debitAmt = tx.amount;
            totalDebits += tx.amount;
            runningBalance -= tx.amount;
        } else if (tx.type === 'TRANSFER') {
            if (tx.account_id === account.id) {
                // Outgoing transfer (Debit)
                debitAmt = tx.amount;
                totalDebits += tx.amount;
                runningBalance -= tx.amount;
                const toAcc = tx.to_account_id ? accMap.get(tx.to_account_id) : null;
                desc = `Transfer to ${toAcc?.name || 'Account'}`;
            } else if (tx.to_account_id === account.id) {
                // Incoming transfer (Credit)
                creditAmt = tx.amount;
                totalCredits += tx.amount;
                runningBalance += tx.amount;
                const fromAcc = accMap.get(tx.account_id);
                desc = `Transfer from ${fromAcc?.name || 'Account'}`;
            }
        }

        ledgerRows.push({
            date: tx.date.substring(0, 10),
            description: desc,
            category: categoryName,
            debit: debitAmt > 0 ? formatCurr(debitAmt, currencySymbol) : '-',
            credit: creditAmt > 0 ? formatCurr(creditAmt, currencySymbol) : '-',
            balance: formatCurr(runningBalance, currencySymbol),
        });
    });

    const sanitizedAccName = account.name.replace(/[^a-zA-Z0-9]/g, '_');

    if (format === 'XLSX') {
        const aoa: (string | number)[][] = [
            ['CLEVERCASH - ACCOUNT STATEMENT'],
            ['Account Name:', account.name],
            ['Account Type:', account.type],
            ['Statement Period:', periodLabel],
            ['Opening Balance:', formatCurr(openingBalance, currencySymbol)],
            ['Total Deposits / Credits:', formatCurr(totalCredits, currencySymbol)],
            ['Total Withdrawals / Debits:', formatCurr(totalDebits, currencySymbol)],
            ['Closing Balance:', formatCurr(runningBalance, currencySymbol)],
            ['Generated On:', new Date().toLocaleString()],
            [],
            ['Date', 'Description', 'Category', 'Debit (Withdrawal)', 'Credit (Deposit)', 'Balance'],
        ];

        aoa.push([startDateStr.substring(0, 10), 'OPENING BALANCE', '-', '-', '-', formatCurr(openingBalance, currencySymbol)]);

        ledgerRows.forEach(r => {
            aoa.push([r.date, r.description, r.category, r.debit, r.credit, r.balance]);
        });

        aoa.push([]);
        aoa.push(['TOTALS', '', '', formatCurr(totalDebits, currencySymbol), formatCurr(totalCredits, currencySymbol), formatCurr(runningBalance, currencySymbol)]);

        return exportExcelWorkbook(`Account_Statement_${sanitizedAccName}`, account.name, aoa);
    } else {
        const columns: PdfTableColumn[] = [
            { header: 'Date', width: 70 },
            { header: 'Description', width: 145 },
            { header: 'Category', width: 75 },
            { header: 'Debit (Dr)', width: 75, align: 'right' },
            { header: 'Credit (Cr)', width: 75, align: 'right' },
            { header: 'Balance', width: 75, align: 'right' },
        ];

        const pdfRows: (string | number)[][] = [
            [startDateStr.substring(0, 10), 'OPENING BALANCE', '-', '-', '-', formatCurr(openingBalance, currencySymbol)],
            ...ledgerRows.map(r => [r.date, r.description, r.category, r.debit, r.credit, r.balance]),
        ];

        return exportPdfDocument(
            `Account_Statement_${sanitizedAccName}`,
            `Account Statement - ${account.name}`,
            `Type: ${account.type} | Period: ${periodLabel}`,
            [
                `Account: ${account.name} (${account.type})`,
                `Opening Balance: ${formatCurr(openingBalance, currencySymbol)}`,
                `Closing Balance: ${formatCurr(runningBalance, currencySymbol)}`,
                `Generated On: ${new Date().toLocaleString()}`,
            ],
            [
                { label: 'Opening Bal', value: formatCurr(openingBalance, currencySymbol) },
                { label: 'Total Inflow', value: formatCurr(totalCredits, currencySymbol) },
                { label: 'Total Outflow', value: formatCurr(totalDebits, currencySymbol) },
                { label: 'Closing Bal', value: formatCurr(runningBalance, currencySymbol) },
            ],
            columns,
            pdfRows
        );
    }
};

// ── EXPORT 2: PARTY / IOU LEDGER STATEMENT ──────────────────────────────

export const exportPartyIouStatement = async (params: {
    partyAccount: Account;
    transactions: Transaction[];
    periodLabel: string;
    format: ExportFormat;
    currencySymbol?: string;
}): Promise<string> => {
    const { partyAccount, transactions, periodLabel, format, currencySymbol = 'INR' } = params;

    const sortedTxs = [...transactions].sort((a, b) => a.date.localeCompare(b.date));

    let totalLent = 0;
    let totalBorrowed = 0;
    let totalPocketMoney = 0;
    let runningBalance = 0;

    const ledgerRows: {
        date: string;
        description: string;
        lent: string;
        borrowed: string;
        balance: string;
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
        } else if (isExpenseOnIou) {
            borrowedAmt = tx.amount;
            totalBorrowed += tx.amount;
            runningBalance -= tx.amount;
        } else if (isSettlement) {
            borrowedAmt = tx.amount;
            runningBalance -= tx.amount;
            labelSuffix = ' (Settlement)';
        } else if (isPocketMoney) {
            borrowedAmt = tx.amount;
            totalPocketMoney += tx.amount;
            labelSuffix = ' (Pocket Money)';
        }

        ledgerRows.push({
            date: tx.date.substring(0, 10),
            description: tx.title + labelSuffix,
            lent: lentAmt > 0 ? formatCurr(lentAmt, currencySymbol) : '-',
            borrowed: borrowedAmt > 0 ? formatCurr(borrowedAmt, currencySymbol) : '-',
            balance: `${runningBalance >= 0 ? '+' : ''}${formatCurr(runningBalance, currencySymbol)}`,
        });
    });

    const netStatus =
        partyAccount.balance > 0
            ? `${partyAccount.name} owes you ${formatCurr(partyAccount.balance, currencySymbol)}`
            : partyAccount.balance < 0
            ? `You owe ${partyAccount.name} ${formatCurr(Math.abs(partyAccount.balance), currencySymbol)}`
            : 'All Settled Up (0.00)';

    const sanitizedPartyName = partyAccount.name.replace(/[^a-zA-Z0-9]/g, '_');

    if (format === 'XLSX') {
        const aoa: (string | number)[][] = [
            ['CLEVERCASH - PARTY STATEMENT / IOU LEDGER'],
            ['Party Name:', partyAccount.name],
            ['Period:', periodLabel],
            ['Current Net Balance:', netStatus],
            ['Total Lent (You Paid):', formatCurr(totalLent, currencySymbol)],
            ['Total Borrowed / Paid:', formatCurr(totalBorrowed, currencySymbol)],
            ...(totalPocketMoney > 0 ? [['Total Pocket Money / Allowance:', formatCurr(totalPocketMoney, currencySymbol)]] : []),
            ['Generated On:', new Date().toLocaleString()],
            [],
            ['Date', 'Description', 'Lent (Debit)', 'Borrowed / Paid (Credit)', 'Running Balance'],
        ];

        ledgerRows.forEach(r => {
            aoa.push([r.date, r.description, r.lent, r.borrowed, r.balance]);
        });

        aoa.push([]);
        aoa.push(['TOTALS', '', formatCurr(totalLent, currencySymbol), formatCurr(totalBorrowed, currencySymbol), formatCurr(partyAccount.balance, currencySymbol)]);

        return exportExcelWorkbook(`IOU_Statement_${sanitizedPartyName}`, partyAccount.name, aoa);
    } else {
        const columns: PdfTableColumn[] = [
            { header: 'Date', width: 75 },
            { header: 'Description', width: 170 },
            { header: 'Lent (Dr)', width: 90, align: 'right' },
            { header: 'Borrowed (Cr)', width: 90, align: 'right' },
            { header: 'Balance', width: 90, align: 'right' },
        ];

        const pdfRows = ledgerRows.map(r => [r.date, r.description, r.lent, r.borrowed, r.balance]);

        const summaryBoxes = [
            { label: 'Total Lent', value: formatCurr(totalLent, currencySymbol) },
            { label: 'Total Borrowed', value: formatCurr(totalBorrowed, currencySymbol) },
            ...(totalPocketMoney > 0 ? [{ label: 'Pocket Money', value: formatCurr(totalPocketMoney, currencySymbol) }] : []),
            { label: 'Net Balance', value: formatCurr(partyAccount.balance, currencySymbol) },
        ];

        return exportPdfDocument(
            `IOU_Statement_${sanitizedPartyName}`,
            `Party Statement - ${partyAccount.name}`,
            `Period: ${periodLabel} | Status: ${netStatus}`,
            [
                `Party Name: ${partyAccount.name}`,
                `Generated On: ${new Date().toLocaleString()}`,
                `Total Transactions: ${ledgerRows.length}`,
            ],
            summaryBoxes,
            columns,
            pdfRows
        );
    }
};

// ── EXPORT 3: INCOME & EXPENSE STATEMENT ────────────────────────────────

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
        currencySymbol = 'INR',
    } = params;

    const accMap = new Map<number, Account>();
    accounts.forEach(a => accMap.set(a.id, a));

    const catMap = new Map<number, Category>();
    categories.forEach(c => catMap.set(c.id, c));

    const sortedTxs = [...transactions].sort((a, b) => a.date.localeCompare(b.date));

    let totalIncome = 0;
    let totalExpense = 0;
    let totalTransfers = 0;

    const tableRows = sortedTxs.map(tx => {
        const acc = accMap.get(tx.account_id);
        const toAcc = tx.to_account_id ? accMap.get(tx.to_account_id) : null;
        const cat = tx.category_id ? catMap.get(tx.category_id) : null;

        let accountStr = acc ? acc.name : 'Unknown';
        if (tx.type === 'TRANSFER' && toAcc) {
            accountStr = `${acc?.name || ''} -> ${toAcc.name}`;
        }

        if (tx.type === 'INCOME') totalIncome += tx.amount;
        else if (tx.type === 'EXPENSE') totalExpense += tx.amount;
        else if (tx.type === 'TRANSFER') totalTransfers += tx.amount;

        return {
            date: tx.date.substring(0, 10),
            title: tx.title,
            type: tx.type,
            category: cat ? cat.name : '-',
            account: accountStr,
            amount: formatCurr(tx.amount, currencySymbol),
        };
    });

    const netSavings = totalIncome - totalExpense;

    if (format === 'XLSX') {
        const aoa: (string | number)[][] = [
            ['CLEVERCASH - INCOME & EXPENSE STATEMENT'],
            ['Scope / Account:', accountFilterName],
            ['Period:', periodLabel],
            ['Total Income:', formatCurr(totalIncome, currencySymbol)],
            ['Total Expenses:', formatCurr(totalExpense, currencySymbol)],
            ['Net Savings:', formatCurr(netSavings, currencySymbol)],
            ['Total Transfers:', formatCurr(totalTransfers, currencySymbol)],
            ['Generated On:', new Date().toLocaleString()],
            [],
            ['Date', 'Title', 'Type', 'Category', 'Account', 'Amount'],
        ];

        tableRows.forEach(r => {
            aoa.push([r.date, r.title, r.type, r.category, r.account, r.amount]);
        });

        aoa.push([]);
        aoa.push(['TOTAL INCOME', '', '', '', '', formatCurr(totalIncome, currencySymbol)]);
        aoa.push(['TOTAL EXPENSE', '', '', '', '', formatCurr(totalExpense, currencySymbol)]);
        aoa.push(['NET SAVINGS', '', '', '', '', formatCurr(netSavings, currencySymbol)]);

        return exportExcelWorkbook('Income_Expense_Statement', 'Statement', aoa);
    } else {
        const columns: PdfTableColumn[] = [
            { header: 'Date', width: 70 },
            { header: 'Title', width: 135 },
            { header: 'Type', width: 65 },
            { header: 'Category', width: 85 },
            { header: 'Account', width: 80 },
            { header: 'Amount', width: 80, align: 'right' },
        ];

        const pdfRows = tableRows.map(r => [r.date, r.title, r.type, r.category, r.account, r.amount]);

        return exportPdfDocument(
            'Income_Expense_Statement',
            'Income & Expense Statement',
            `Scope: ${accountFilterName} | Period: ${periodLabel}`,
            [
                `Scope: ${accountFilterName}`,
                `Generated On: ${new Date().toLocaleString()}`,
                `Total Records: ${tableRows.length}`,
            ],
            [
                { label: 'Total Income', value: formatCurr(totalIncome, currencySymbol) },
                { label: 'Total Expense', value: formatCurr(totalExpense, currencySymbol) },
                { label: 'Net Savings', value: formatCurr(netSavings, currencySymbol) },
            ],
            columns,
            pdfRows
        );
    }
};

// ── EXPORT 4: BALANCE SHEET / FINANCIAL POSITION ────────────────────────

export const exportBalanceSheetStatement = async (params: {
    accounts: Account[];
    format: ExportFormat;
    currencySymbol?: string;
}): Promise<string> => {
    const { accounts, format, currencySymbol = 'INR' } = params;

    const assets: { name: string; type: string; balance: number }[] = [];
    const liabilities: { name: string; type: string; balance: number }[] = [];

    let totalAssets = 0;
    let totalLiabilities = 0;

    accounts.forEach(a => {
        if (a.type === 'CASH' || a.type === 'BANK') {
            if (a.balance >= 0) {
                assets.push({ name: a.name, type: a.type, balance: a.balance });
                totalAssets += a.balance;
            } else {
                liabilities.push({ name: `${a.name} (Overdraft)`, type: a.type, balance: Math.abs(a.balance) });
                totalLiabilities += Math.abs(a.balance);
            }
        } else if (a.type === 'CREDIT') {
            liabilities.push({ name: a.name, type: 'Credit Card', balance: Math.abs(a.balance) });
            totalLiabilities += Math.abs(a.balance);
        } else if (a.type === 'IOU') {
            if (a.balance > 0) {
                assets.push({ name: `${a.name} (Owed to you)`, type: 'IOU Receivable', balance: a.balance });
                totalAssets += a.balance;
            } else if (a.balance < 0) {
                liabilities.push({ name: `${a.name} (You owe)`, type: 'IOU Payable', balance: Math.abs(a.balance) });
                totalLiabilities += Math.abs(a.balance);
            }
        }
    });

    const netWorth = totalAssets - totalLiabilities;
    const asOfDateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

    if (format === 'XLSX') {
        const aoa: (string | number)[][] = [
            ['CLEVERCASH - BALANCE SHEET & NET WORTH STATEMENT'],
            ['As of Date:', asOfDateStr],
            ['Total Assets:', formatCurr(totalAssets, currencySymbol)],
            ['Total Liabilities:', formatCurr(totalLiabilities, currencySymbol)],
            ['Net Worth:', formatCurr(netWorth, currencySymbol)],
            ['Generated On:', new Date().toLocaleString()],
            [],
            ['ASSETS (What You Own)', '', ''],
            ['Account / Party Name', 'Type', 'Amount'],
        ];

        assets.forEach(item => {
            aoa.push([item.name, item.type, formatCurr(item.balance, currencySymbol)]);
        });
        aoa.push(['TOTAL ASSETS', '', formatCurr(totalAssets, currencySymbol)]);
        aoa.push([]);

        aoa.push(['LIABILITIES & DEBTS (What You Owe)', '', '']);
        aoa.push(['Account / Party Name', 'Type', 'Amount']);
        liabilities.forEach(item => {
            aoa.push([item.name, item.type, formatCurr(item.balance, currencySymbol)]);
        });
        aoa.push(['TOTAL LIABILITIES', '', formatCurr(totalLiabilities, currencySymbol)]);
        aoa.push([]);

        aoa.push(['NET WORTH (Assets - Liabilities)', '', formatCurr(netWorth, currencySymbol)]);

        return exportExcelWorkbook('Balance_Sheet_Statement', 'Balance Sheet', aoa);
    } else {
        const columns: PdfTableColumn[] = [
            { header: 'Classification', width: 95 },
            { header: 'Account / Entity Name', width: 230 },
            { header: 'Category / Type', width: 100 },
            { header: 'Amount', width: 90, align: 'right' },
        ];

        const pdfRows: (string | number)[][] = [];

        assets.forEach(item => {
            pdfRows.push(['ASSET', item.name, item.type, formatCurr(item.balance, currencySymbol)]);
        });

        liabilities.forEach(item => {
            pdfRows.push(['LIABILITY', item.name, item.type, formatCurr(item.balance, currencySymbol)]);
        });

        return exportPdfDocument(
            'Balance_Sheet_Statement',
            'Balance Sheet & Net Worth Statement',
            `As of ${asOfDateStr}`,
            [
                `Statement: Balance Sheet`,
                `As of: ${asOfDateStr}`,
                `Generated On: ${new Date().toLocaleString()}`,
            ],
            [
                { label: 'Total Assets', value: formatCurr(totalAssets, currencySymbol) },
                { label: 'Total Liabilities', value: formatCurr(totalLiabilities, currencySymbol) },
                { label: 'Net Worth', value: formatCurr(netWorth, currencySymbol) },
            ],
            columns,
            pdfRows
        );
    }
};
