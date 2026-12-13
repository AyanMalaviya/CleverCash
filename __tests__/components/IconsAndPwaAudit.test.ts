import fs from 'fs';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '../..');

function walkFiles(dir: string, exts: string[]): string[] {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...walkFiles(full, exts));
        } else if (exts.some((ext) => entry.name.endsWith(ext))) {
            results.push(full);
        }
    }
    return results;
}

describe('Icon & PWA Regression Checks', () => {
    it('every static MaterialCommunityIcons and Paper icon prop across src/ exists in MaterialCommunityIcons.json', () => {
        const glyphPath = path.join(
            REPO_ROOT,
            'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json'
        );
        const glyphMap = JSON.parse(fs.readFileSync(glyphPath, 'utf8')) as Record<string, number>;
        const validMci = new Set(Object.keys(glyphMap));

        const srcFiles = walkFiles(path.join(REPO_ROOT, 'src'), ['.ts', '.tsx']);
        const invalid: string[] = [];

        const tagRe = /<(MaterialCommunityIcons|NativeTabs\.Trigger\.VectorIcon|IconButton|FAB|Button|Chip|List\.Icon|Avatar\.Icon|TextInput\.Icon)\b([\s\S]*?)>/g;
        for (const file of srcFiles) {
            const content = fs.readFileSync(file, 'utf8');
            let m: RegExpExecArray | null;
            while ((m = tagRe.exec(content)) !== null) {
                const tag = m[1];
                const attrs = m[2];
                const prop = tag === 'MaterialCommunityIcons' || tag === 'NativeTabs.Trigger.VectorIcon' ? 'name' : 'icon';
                const nm = attrs.match(new RegExp(`\\b${prop}\\s*=\\s*['"]([a-z0-9-]+)['"]`));
                if (nm && !validMci.has(nm[1])) {
                    const line = content.slice(0, m.index).split(/\r?\n/).length;
                    invalid.push(`${path.relative(REPO_ROOT, file)}:${line} <${tag} ${prop}="${nm[1]}">`);
                }
            }
        }

        expect(invalid).toEqual([]);
    });

    it('every <AppIcon3D name="..."> across src/ resolves cleanly to a registered BASE_ICONS key', () => {
        const appIconPath = path.join(REPO_ROOT, 'src/components/AppIcon3D.tsx');
        const appIconSrc = fs.readFileSync(appIconPath, 'utf8');
        const baseBlock = appIconSrc.match(/const BASE_ICONS[^=]*=\s*\{([\s\S]*?)\};/)?.[1] || '';
        const validKeys = new Set(
            [...baseBlock.matchAll(/^\s*['"]?([a-zA-Z0-9_-]+)['"]?\s*:/gm)].map((m) => m[1])
        );

        expect(validKeys.size).toBeGreaterThan(20);

        const srcFiles = walkFiles(path.join(REPO_ROOT, 'src'), ['.ts', '.tsx']);
        const invalid: string[] = [];
        const tagRe = /<AppIcon3D\b([\s\S]*?)>/g;

        for (const file of srcFiles) {
            const content = fs.readFileSync(file, 'utf8');
            let m: RegExpExecArray | null;
            while ((m = tagRe.exec(content)) !== null) {
                const attrs = m[1];
                const nm = attrs.match(/\bname\s*=\s*['"]([a-zA-Z0-9_-]+)['"]/);
                if (nm && !validKeys.has(nm[1])) {
                    const line = content.slice(0, m.index).split(/\r?\n/).length;
                    invalid.push(`${path.relative(REPO_ROOT, file)}:${line} name="${nm[1]}"`);
                }
            }
        }

        expect(invalid).toEqual([]);
    });

    it('Expenses and list tabs across CleverSplit, RecycleBin, ManageSchedules, IouAccounts, and PersonLedger render icons', () => {
        const checks = [
            { file: 'src/components/LocalSplitGroupDetailView.tsx', pattern: /name="receipt"[\s\S]{0,450}Expenses \(/ },
            { file: 'src/screens/GroupsScreen.tsx', pattern: /name="receipt-text-outline"[\s\S]{0,450}groups\.expenses/ },
            { file: 'src/screens/AnalyticsScreen.tsx', pattern: /name="arrow-up-circle-outline"[\s\S]{0,450}Expenses \(/ },
            { file: 'src/screens/RecycleBinScreen.tsx', pattern: /name=\{chipIcon\}[\s\S]{0,450}\{label\}/ },
            { file: 'src/screens/ManageSchedulesScreen.tsx', pattern: /calendar-clock[\s\S]{0,350}Upcoming/ },
            { file: 'src/screens/IouAccountsScreen.tsx', pattern: /format-list-bulleted[\s\S]{0,350}All \(/ },
            { file: 'src/screens/PersonLedgerScreen.tsx', pattern: /format-list-bulleted[\s\S]{0,350}All \(/ },
        ];

        for (const { file, pattern } of checks) {
            const normalized = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8').replace(/\s+/g, ' ');
            expect(`${file}: ${normalized}`).toMatch(pattern);
        }
    });

    it('website PWA and landing pages do not contain known Font Awesome 6.5.1 Pro-only invisible icons and Expenses tabs include fa-receipt', () => {
        const webFiles = walkFiles(path.join(REPO_ROOT, 'website'), ['.html', '.js']);
        const proOnlyIcons = ['fa-sparkles', 'fa-arrow-down-left', 'fa-arrow-up-right'];
        const hits: string[] = [];

        for (const file of webFiles) {
            const content = fs.readFileSync(file, 'utf8');
            for (const proClass of proOnlyIcons) {
                // Ensure we match exact class token (not e.g. fa-arrow-up-right-from-square which is Free!)
                const re = new RegExp(`${proClass}(?![a-z0-9-])`, 'g');
                if (re.test(content)) {
                    hits.push(`${path.relative(REPO_ROOT, file)}: contains Pro-only ${proClass}`);
                }
            }
        }
        expect(hits).toEqual([]);

        const splitHtml = fs.readFileSync(path.join(REPO_ROOT, 'website/split/index.html'), 'utf8');
        expect(splitHtml).toMatch(/id="offline-tab-btn-expenses"[\s\S]{0,260}fa-receipt/);
        expect(splitHtml).toMatch(/id="tab-btn-expenses"[\s\S]{0,260}fa-receipt/);
        expect(splitHtml).toContain('ANDROID_MCI_TO_FA');

        // Ensure JS tab switchers keep min-w-0 so flex tabs never clip icons on narrow mobile viewports
        const groupTabFn = splitHtml.match(/window\.switchGroupTab\s*=\s*function[\s\S]{0,700};/)?.[0] || '';
        expect(groupTabFn).toContain('flex-1 min-w-0 py-2 px-1.5');
        const offlineTabFn = splitHtml.match(/window\.switchOfflineDetailTab\s*=\s*function[\s\S]{0,1600};/)?.[0] || '';
        expect(offlineTabFn).toContain('flex-1 min-w-0 py-2 px-2');

        // Ensure every static <i> Font Awesome tag in website/ has a valid style prefix
        const missingPrefix: string[] = [];
        for (const file of webFiles) {
            const content = fs.readFileSync(file, 'utf8');
            const matches = content.matchAll(/<i\s+[^>]*class=["']([^"']*\bfa-[^"']*)["']/g);
            for (const m of matches) {
                const cls = m[1];
                if (!cls.includes('${') && !/\bfa-(solid|regular|brands|classic|duotone|thin|light)\b/.test(cls)) {
                    missingPrefix.push(`${path.relative(REPO_ROOT, file)}: "${cls}"`);
                }
            }
        }
        expect(missingPrefix).toEqual([]);
    });

    it('CleverSplit AddExpenseModal built-in category pills render <CategoryIcon>', () => {
        const detailSrc = fs.readFileSync(
            path.join(REPO_ROOT, 'src/components/LocalSplitGroupDetailView.tsx'),
            'utf8'
        );
        const startIdx = detailSrc.indexOf('/* Built-in Categories */');
        const endIdx = detailSrc.indexOf("/* User's Personal Categories", startIdx);
        expect(startIdx).toBeGreaterThan(-1);
        expect(endIdx).toBeGreaterThan(startIdx);
        const builtInBlock = detailSrc.slice(startIdx, endIdx);
        expect(builtInBlock).toContain('<CategoryIcon');
        expect(builtInBlock).toContain('getCategoryMeta(cat)');
    });
});
