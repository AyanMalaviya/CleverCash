import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import en from '../../src/i18n/locales/en';
import hi from '../../src/i18n/locales/hi';
import gu from '../../src/i18n/locales/gu';

function flattenKeys(obj: Record<string, unknown>, prefix = '', out = new Set<string>()): Set<string> {
    for (const [key, value] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}.${key}` : key;
        if (typeof value === 'string') {
            out.add(fullKey);
        } else if (value && typeof value === 'object') {
            flattenKeys(value as Record<string, unknown>, fullKey, out);
        }
    }
    return out;
}

function collectSourceFiles(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            collectSourceFiles(fullPath, out);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
            out.push(fullPath);
        }
    }
    return out;
}

describe('i18n locale parity & translation key integrity', () => {
    const enKeys = flattenKeys(en as unknown as Record<string, unknown>);
    const hiKeys = flattenKeys(hi as unknown as Record<string, unknown>);
    const guKeys = flattenKeys(gu as unknown as Record<string, unknown>);

    it('keeps identical key sets across en, hi, and gu locales', () => {
        const missingInHi = [...enKeys].filter((k) => !hiKeys.has(k));
        const missingInGu = [...enKeys].filter((k) => !guKeys.has(k));
        const extraInHi = [...hiKeys].filter((k) => !enKeys.has(k));
        const extraInGu = [...guKeys].filter((k) => !enKeys.has(k));

        expect(missingInHi).toEqual([]);
        expect(missingInGu).toEqual([]);
        expect(extraInHi).toEqual([]);
        expect(extraInGu).toEqual([]);
    });

    it('keeps identical interpolation placeholders across en, hi, and gu locales', () => {
        const getValue = (root: Record<string, unknown>, dotKey: string): string => {
            const val = dotKey.split('.').reduce<unknown>(
                (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
                root
            );
            return typeof val === 'string' ? val : '';
        };
        const extractVars = (str: string) => [...(str.match(/\{\{\w+\}\}/g) || [])].sort().join(',');

        const mismatches: string[] = [];
        for (const key of enKeys) {
            const enVars = extractVars(getValue(en as unknown as Record<string, unknown>, key));
            const hiVars = extractVars(getValue(hi as unknown as Record<string, unknown>, key));
            const guVars = extractVars(getValue(gu as unknown as Record<string, unknown>, key));
            if (enVars !== hiVars || enVars !== guVars) {
                mismatches.push(`${key} (en=${enVars}, hi=${hiVars}, gu=${guVars})`);
            }
        }
        expect(mismatches).toEqual([]);
    });

    it('resolves every t(...) call across src/ in all supported locales', () => {
        const srcRoot = path.resolve(__dirname, '../../src');
        const files = collectSourceFiles(srcRoot);
        const missingUsages: string[] = [];

        const collectStringArgs = (expr: ts.Expression): string[] => {
            if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
                return [expr.text];
            }
            if (ts.isConditionalExpression(expr)) {
                return [...collectStringArgs(expr.whenTrue), ...collectStringArgs(expr.whenFalse)];
            }
            return [];
        };

        for (const file of files) {
            const content = fs.readFileSync(file, 'utf8');
            const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);

            const visit = (node: ts.Node) => {
                if (
                    ts.isCallExpression(node) &&
                    ((ts.isIdentifier(node.expression) && node.expression.text === 't') ||
                        (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 't')) &&
                    node.arguments.length >= 1
                ) {
                    const keys = collectStringArgs(node.arguments[0]);
                    for (const key of keys) {
                        if (!enKeys.has(key) || !hiKeys.has(key) || !guKeys.has(key)) {
                            const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
                            missingUsages.push(
                                `${path.relative(srcRoot, file)}:${pos.line + 1} -> "${key}"`
                            );
                        }
                    }
                }
                ts.forEachChild(node, visit);
            };
            visit(sf);
        }

        expect(missingUsages).toEqual([]);
    });

    it('provides localized transfer tab label under transfer.transferFunds', () => {
        expect(en.transfer.transferFunds).toBe('Transfer');
        expect(hi.transfer.transferFunds).toBe('ट्रांसफर');
        expect(gu.transfer.transferFunds).toBe('ટ્રાન્સફર');
    });
});
