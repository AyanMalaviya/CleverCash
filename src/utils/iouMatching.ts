// src/utils/iouMatching.ts
import { Account } from '../types/database';

/**
 * Collapses whitespace, trims, and lowercases a person/account name for safe matching.
 */
export const normalizeIouLookupName = (raw: string | null | undefined): string =>
    String(raw || '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();

/**
 * Strips common IOU label suffixes like "(IOU)", "[IOU]", "- IOU", or trailing "IOU"
 * so "Sam (IOU)" canonically matches "Sam".
 */
export const stripIouSuffix = (raw: string | null | undefined): string =>
    normalizeIouLookupName(raw)
        .replace(/\s*[\(\[]\s*iou\s*[\)\]]\s*$/i, '')
        .replace(/\s*[-–—]\s*iou\s*$/i, '')
        .replace(/\s+iou\s*$/i, '')
        .trim();

/**
 * Returns the unique existing IOU account matching `personName` by exact normalized name
 * or (when unambiguous) by stripped IOU label suffix. Never auto-merges ambiguous matches.
 */
export const findExactIouAccountMatch = (
    personName: string,
    iouAccounts: Account[]
): Account | null => {
    const targetNorm = normalizeIouLookupName(personName);
    if (!targetNorm || !iouAccounts.length) return null;

    const exactMatches = iouAccounts.filter(
        (acc) => acc.type === 'IOU' && normalizeIouLookupName(acc.name) === targetNorm
    );
    if (exactMatches.length === 1) return exactMatches[0];
    if (exactMatches.length > 1) return exactMatches[0];

    const targetStripped = stripIouSuffix(personName);
    if (!targetStripped) return null;

    const strippedMatches = iouAccounts.filter(
        (acc) => acc.type === 'IOU' && stripIouSuffix(acc.name) === targetStripped
    );
    return strippedMatches.length === 1 ? strippedMatches[0] : null;
};

/**
 * Returns existing IOU accounts ranked by name similarity so the UI can suggest
 * likely matches (e.g. "Sam Patel" when importing "Sam") without silent auto-merging.
 */
export const getRankedIouSuggestions = (
    personName: string,
    iouAccounts: Account[]
): Account[] => {
    const targetNorm = normalizeIouLookupName(personName);
    const targetStripped = stripIouSuffix(personName);
    if (!targetStripped || !iouAccounts.length) return [];

    const targetFirstToken = targetStripped.split(' ')[0] || '';
    const scored: { acc: Account; score: number }[] = [];

    for (const acc of iouAccounts) {
        if (acc.type !== 'IOU') continue;
        const accNorm = normalizeIouLookupName(acc.name);
        const accStripped = stripIouSuffix(acc.name);
        const accFirstToken = accStripped.split(' ')[0] || '';

        let score = 0;
        if (accNorm === targetNorm) {
            score = 100;
        } else if (accStripped === targetStripped) {
            score = 90;
        } else if (
            targetFirstToken.length >= 2 &&
            accFirstToken === targetFirstToken
        ) {
            score = 70;
        } else if (
            targetStripped.length >= 3 &&
            (accStripped.includes(targetStripped) || targetStripped.includes(accStripped))
        ) {
            score = 50;
        }

        if (score > 0) {
            scored.push({ acc, score });
        }
    }

    scored.sort((a, b) => b.score - a.score || a.acc.name.localeCompare(b.acc.name));
    return scored.map((s) => s.acc);
};

/**
 * Verifies a transaction note belongs strictly to `groupName` (preventing substring
 * collisions like "Synced from Group: Goa" matching "Synced from Group: Goa Trip").
 */
export const isExactGroupSyncNote = (
    notes: string | null | undefined,
    groupName: string
): boolean => {
    if (!notes || !groupName) return false;
    const prefix = `Synced from Group: ${groupName}`;
    if (!notes.startsWith(prefix)) {
        const idx = notes.indexOf(prefix);
        if (idx === -1) return false;
        const before = notes[idx - 1];
        if (before !== '\n' && before !== ' ') return false;
        const after = notes[idx + prefix.length];
        if (after === undefined || after === '\n') return true;
        return notes.slice(idx + prefix.length).trimStart().startsWith('[');
    }
    const rest = notes.slice(prefix.length);
    if (rest.length === 0 || rest.startsWith('\n')) return true;
    return rest.trimStart().startsWith('[');
};
