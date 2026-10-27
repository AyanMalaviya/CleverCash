// src/services/CleverQueryService.ts
import { openDatabase } from '../database/db';
import { parseTxDate, getAiGeneratedTransactions, getAccounts, getCategories, getRecycleBinItems } from '../database/services';
import { formatTxDate } from '../utils/dateUtils';
import { Category, Transaction, Account } from '../types/database';
import { HELP_FAQ_SECTIONS, FaqQuestion } from '../data/helpFaqData';

export type QueryTier = 'TIER_1_SQL' | 'TIER_2_SEMANTIC' | 'TIER_3_LOCAL_SLM' | 'UNKNOWN';

export type QueryIntent =
    | 'EXTREME_TRANSACTION' // highest, lowest, biggest, most expensive, cheapest
    | 'LAST_OCCURRENCE'     // when did I..., last time I..., date of...
    | 'AGGREGATE_SUM'       // how much did I spend, total for..., my expenses on...
    | 'AGGREGATE_COUNT'     // how many times did I..., count of...
    | 'LIST_TRANSACTIONS'   // show me, list all, find transactions over/under...
    | 'SUMMARY'             // summary of..., how am I doing...
    | 'FAQ_GUIDANCE'        // app guides, FAQs, definitions, tutorials
    | 'ADVISORY'            // tips, advice (Tier 3)
    | 'DRAFT_TRANSACTION'   // AI parsed transaction for user verification
    | 'DRAFT_DELETE_TRANSACTION' // AI found matching transaction for delete confirmation
    | 'DRAFT_UPDATE_TRANSACTION' // AI found matching transaction for update confirmation
    | 'MANAGE_AI_TRANSACTIONS' // AI transactions cleanup/review
    | 'UNKNOWN';

export interface DraftTransactionData {
    amount: number;
    type: 'INCOME' | 'EXPENSE';
    title: string;
    accountId: number;
    accountName: string;
    categoryId: number | null;
    categoryName?: string;
    categoryIcon?: string;
    categoryColor?: string;
    date: string;
}

export interface DraftDeleteData {
    transactionId: number;
    title: string;
    amount: number;
    type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
    accountName?: string;
    categoryName?: string;
    date: string;
}

export interface DraftUpdateData {
    transactionId: number;
    currentTitle: string;
    newTitle?: string;
    currentAmount: number;
    newAmount: number;
    accountName?: string;
    categoryName?: string;
    date: string;
}

export interface TransactionWithMeta {
    id: number;
    amount: number;
    type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
    account_id: number;
    to_account_id?: number | null;
    category_id?: number;
    title: string;
    notes?: string;
    image_uri?: string | null;
    date: string;
    category_name?: string;
    category_icon?: string;
    category_color?: string;
    account_name?: string;
    is_ai_generated?: number;
}

export interface CleverQueryResult {
    query: string;
    intent: QueryIntent;
    tier: QueryTier;
    executionTimeMs: number;
    answerText: string;
    transactions: TransactionWithMeta[];
    faqItem?: FaqQuestion;
    draftTransaction?: DraftTransactionData;
    draftDelete?: DraftDeleteData;
    draftUpdate?: DraftUpdateData;
    aiTransactionsList?: Transaction[];
    stats?: {
        totalAmount?: number;
        count?: number;
        averageAmount?: number;
        dateRangeLabel?: string;
        categoryOrConcept?: string;
    };
    suggestedFollowUps?: string[];
    isIncompletePrompt?: boolean;
    isClarificationNeeded?: boolean;
    suggestGemmaDownload?: boolean;
    rewriteSuggestions?: string[];
    aiModelName?: string;
    isFallbackWithoutAi?: boolean;
}

export interface ChatHistoryItem {
    sender: 'user' | 'ai';
    text: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// TIER 2: SEMANTIC CONCEPT & SYNONYM DICTIONARY
// ─────────────────────────────────────────────────────────────────────────────
export interface SemanticConcept {
    id: string;
    label: string;
    keywords: string[];
    categoryKeywords: string[];
    defaultType: 'EXPENSE' | 'INCOME' | 'ANY';
}

export const SEMANTIC_CONCEPTS: SemanticConcept[] = [
    {
        id: 'haircut',
        label: 'Haircut & Grooming',
        keywords: [
            'haircut', 'hair cut', 'hair', 'salon', 'barber', 'parlour', 'parlor',
            'grooming', 'spa', 'shave', 'trim', 'facial', 'massage', 'hairdresser',
            'toni & guy', 'javed habib', 'enrich', 'geetanjali', 'naturals', 'beardo',
        ],
        categoryKeywords: ['personal care', 'beauty', 'health & personal care'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'fuel',
        label: 'Fuel & Petrol',
        keywords: [
            'fuel', 'petrol', 'diesel', 'cng', 'gas', 'shell', 'hpcl', 'bpcl', 'ioc',
            'indianoil', 'petrol pump', 'gas station', 'refuel', 'hindustan petroleum',
            'bharat petroleum', 'indian oil', 'speed petrol', 'power petrol',
        ],
        categoryKeywords: ['transportation', 'vehicle', 'fuel', 'automobile', 'transport'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'food_dining',
        label: 'Food & Dining',
        keywords: [
            'food', 'dining', 'restaurant', 'cafe', 'swiggy', 'zomato', 'eats',
            'lunch', 'dinner', 'breakfast', 'meal', 'pizza', 'burger', 'biryani',
            'mcdonalds', 'kfc', 'dominos', 'subway', 'haldiram', 'starbucks', 'dosa',
            'chai', 'tea', 'snack', 'eating out', 'takeaway', 'bakery', 'sweets',
        ],
        categoryKeywords: ['food & dining', 'food', 'restaurants', 'dining'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'groceries',
        label: 'Groceries & Essentials',
        keywords: [
            'groceries', 'grocery', 'supermarket', 'blinkit', 'zepto', 'instamart',
            'bigbasket', 'dmart', 'spencers', 'nature basket', 'milk', 'vegetables',
            'veggies', 'fruits', 'kirana', 'provisions', 'ration', 'daily needs',
        ],
        categoryKeywords: ['groceries', 'food & dining', 'supplies'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'coffee_tea',
        label: 'Coffee & Cafes',
        keywords: [
            'coffee', 'tea', 'chai', 'starbucks', 'blue tokai', 'third wave',
            'ccd', 'cafe coffee day', 'costa', 'espresso', 'latte', 'cappuccino',
            'chai point', 'chaayos',
        ],
        categoryKeywords: ['food & dining', 'coffee'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'commute_travel',
        label: 'Cab & Commute',
        keywords: [
            'cab', 'taxi', 'uber', 'ola', 'rapido', 'auto', 'rickshaw', 'metro',
            'bus', 'train', 'flight', 'irctc', 'makemytrip', 'indigo', 'air india',
            'toll', 'fastag', 'commute', 'travel', 'parking',
        ],
        categoryKeywords: ['transportation', 'travel', 'commute'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'shopping',
        label: 'Shopping & E-Commerce',
        keywords: [
            'shopping', 'amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'zara',
            'h&m', 'uniqlo', 'clothes', 'shoes', 'electronics', 'croma', 'reliance digital',
            'apparel', 'fashion', 'mall', 'purchase',
        ],
        categoryKeywords: ['shopping', 'clothing', 'electronics'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'entertainment',
        label: 'Movies & Entertainment',
        keywords: [
            'movie', 'movies', 'cinema', 'pvr', 'inox', 'cinepolis', 'bookmyshow',
            'netflix', 'prime video', 'hotstar', 'spotify', 'youtube', 'gaming',
            'steam', 'playstation', 'concert', 'event', 'amusement',
        ],
        categoryKeywords: ['entertainment', 'movies', 'subscriptions'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'bills_utilities',
        label: 'Bills & Utilities',
        keywords: [
            'electricity', 'water', 'wifi', 'broadband', 'internet', 'mobile recharge',
            'recharge', 'jio', 'airtel', 'vi', 'bill', 'bescom', 'tneb', 'piped gas',
            'cylinder', 'lpg', 'dth', 'tata sky', 'dish tv',
        ],
        categoryKeywords: ['bills & utilities', 'utilities', 'bills'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'health_medical',
        label: 'Health & Medical',
        keywords: [
            'doctor', 'hospital', 'clinic', 'pharmacy', 'medicine', 'apollo',
            'medplus', '1mg', 'pharmeasy', 'netmeds', 'dentist', 'health',
            'consultation', 'lab test', 'diagnostic', 'meds',
        ],
        categoryKeywords: ['health & personal care', 'medical', 'health'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'gym_fitness',
        label: 'Gym & Fitness',
        keywords: [
            'gym', 'fitness', 'cult', 'cultfit', 'workout', 'yoga', 'trainer',
            'protein', 'supplements', 'crossfit', 'sports',
        ],
        categoryKeywords: ['fitness & wellness', 'health', 'fitness'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'rent_housing',
        label: 'Rent & Housing',
        keywords: [
            'rent', 'landlord', 'maintenance', 'society', 'apartment', 'flat',
            'house rent', 'pg rent', 'room rent',
        ],
        categoryKeywords: ['housing', 'home & rent', 'rent'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'salary_income',
        label: 'Salary & Income',
        keywords: [
            'salary', 'stipend', 'income', 'paycheck', 'bonus', 'freelance',
            'dividend', 'interest', 'cashback', 'refund', 'credit', 'earning',
        ],
        categoryKeywords: ['salary', 'income', 'deposits'],
        defaultType: 'INCOME',
    },
];

// ─────────────────────────────────────────────────────────────────────────────
// TIER 1: DETERMINISTIC DATE RANGE PARSER
// ─────────────────────────────────────────────────────────────────────────────
export interface ParsedDateRange {
    startDate: Date;
    endDate: Date;
    label: string;
}

export const parseNaturalDateRange = (query: string): ParsedDateRange | null => {
    const q = query.toLowerCase();
    const now = new Date();

    // 1. "past X days" / "last X days" / "in past X days" / "in 3 days"
    const pastDaysMatch = q.match(/(?:past|last|in the past|in past|in)\s+(\d+)\s+days?/i);
    if (pastDaysMatch) {
        const days = parseInt(pastDaysMatch[1], 10);
        if (days > 0) {
            const start = new Date(now);
            start.setDate(now.getDate() - days);
            start.setHours(0, 0, 0, 0);
            return {
                startDate: start,
                endDate: now,
                label: `Past ${days} days`,
            };
        }
    }

    // 2. "past X weeks" / "last X weeks"
    const pastWeeksMatch = q.match(/(?:past|last|in)\s+(\d+)\s+weeks?/i);
    if (pastWeeksMatch) {
        const weeks = parseInt(pastWeeksMatch[1], 10);
        if (weeks > 0) {
            const start = new Date(now);
            start.setDate(now.getDate() - (weeks * 7));
            start.setHours(0, 0, 0, 0);
            return {
                startDate: start,
                endDate: now,
                label: `Past ${weeks} weeks`,
            };
        }
    }

    // 3. "past X months" / "last X months"
    const pastMonthsMatch = q.match(/(?:past|last|in)\s+(\d+)\s+months?/i);
    if (pastMonthsMatch) {
        const months = parseInt(pastMonthsMatch[1], 10);
        if (months > 0) {
            const start = new Date(now);
            start.setMonth(now.getMonth() - months);
            start.setHours(0, 0, 0, 0);
            return {
                startDate: start,
                endDate: now,
                label: `Past ${months} months`,
            };
        }
    }

    // 4. "today"
    if (/\btoday\b/i.test(q)) {
        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        return {
            startDate: start,
            endDate: now,
            label: 'Today',
        };
    }

    // 5. "yesterday"
    if (/\byesterday\b/i.test(q)) {
        const start = new Date(now);
        start.setDate(now.getDate() - 1);
        start.setHours(0, 0, 0, 0);

        const end = new Date(now);
        end.setDate(now.getDate() - 1);
        end.setHours(23, 59, 59, 999);

        return {
            startDate: start,
            endDate: end,
            label: 'Yesterday',
        };
    }

    // 6. "this week" / "past week" / "last week"
    if (/\b(this week|current week)\b/i.test(q)) {
        const start = new Date(now);
        const dayOfWeek = start.getDay(); // 0 is Sunday
        const diff = start.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1); // Monday start
        start.setDate(diff);
        start.setHours(0, 0, 0, 0);
        return {
            startDate: start,
            endDate: now,
            label: 'This week',
        };
    }
    if (/\b(last week|past week)\b/i.test(q)) {
        const start = new Date(now);
        start.setDate(now.getDate() - 7);
        start.setHours(0, 0, 0, 0);
        return {
            startDate: start,
            endDate: now,
            label: 'Last 7 days',
        };
    }

    // 7. "this month" / "current month"
    if (/\b(this month|current month)\b/i.test(q)) {
        const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        return {
            startDate: start,
            endDate: now,
            label: 'This month',
        };
    }

    // 8. "last month" / "past month"
    if (/\b(last month|past month)\b/i.test(q)) {
        const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
        const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        return {
            startDate: start,
            endDate: end,
            label: 'Last month',
        };
    }

    // 9. Specific Month Names
    const monthNames = [
        { name: 'january', short: 'jan', index: 0 },
        { name: 'february', short: 'feb', index: 1 },
        { name: 'march', short: 'mar', index: 2 },
        { name: 'april', short: 'apr', index: 3 },
        { name: 'may', short: 'may', index: 4 },
        { name: 'june', short: 'jun', index: 5 },
        { name: 'july', short: 'jul', index: 6 },
        { name: 'august', short: 'aug', index: 7 },
        { name: 'september', short: 'sep', index: 8 },
        { name: 'october', short: 'oct', index: 9 },
        { name: 'november', short: 'nov', index: 10 },
        { name: 'december', short: 'dec', index: 11 },
    ];

    for (const m of monthNames) {
        const reg = new RegExp(`\\b(in|during|for)?\\s*(${m.name}|${m.short})\\b`, 'i');
        if (reg.test(q)) {
            let year = now.getFullYear();
            if (m.index > now.getMonth()) {
                year -= 1; // Prior year if month is in the future
            }
            const start = new Date(year, m.index, 1, 0, 0, 0, 0);
            const end = new Date(year, m.index + 1, 0, 23, 59, 59, 999);
            return {
                startDate: start,
                endDate: end,
                label: `In ${m.name.charAt(0).toUpperCase() + m.name.slice(1)} ${year}`,
            };
        }
    }

    // 10. "this year" / "current year"
    if (/\b(this year|current year)\b/i.test(q)) {
        const start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
        return {
            startDate: start,
            endDate: now,
            label: 'This year',
        };
    }

    return null;
};

// ─────────────────────────────────────────────────────────────────────────────
// TIER 2: SEMANTIC CONCEPT MATCHER
// ─────────────────────────────────────────────────────────────────────────────
export const findMatchingConcept = (query: string): SemanticConcept | null => {
    const q = query.toLowerCase();

    // Check exact or substring matches in keywords
    for (const concept of SEMANTIC_CONCEPTS) {
        for (const kw of concept.keywords) {
            const pattern = new RegExp(`\\b${kw.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i');
            if (pattern.test(q)) {
                return concept;
            }
        }
    }

    // Check category keywords
    for (const concept of SEMANTIC_CONCEPTS) {
        for (const catKw of concept.categoryKeywords) {
            const pattern = new RegExp(`\\b${catKw.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i');
            if (pattern.test(q)) {
                return concept;
            }
        }
    }

    return null;
};

// ─────────────────────────────────────────────────────────────────────────────
// FAQ GUIDANCE & HELP SEARCH ENGINE
// ─────────────────────────────────────────────────────────────────────────────
export interface FaqMatch {
    faq: FaqQuestion;
    sectionTitle: string;
    score: number;
}

const STOP_WORDS = new Set([
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'in', 'on', 'at', 'to', 'for', 'from', 'by', 'with', 'about', 'against',
    'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
    'of', 'off', 'over', 'under', 'again', 'further', 'then', 'once', 'here',
    'there', 'when', 'where', 'why', 'how', 'all', 'any', 'both', 'each',
    'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only',
    'own', 'same', 'so', 'than', 'too', 'very', 's', 't', 'can', 'will',
    'just', 'don', 'should', 'now', 'i', 'my', 'me', 'we', 'our', 'you', 'your',
    'days', 'day', 'week', 'weeks', 'month', 'months', 'year', 'years', 'today', 'yesterday', 'tomorrow',
    'show', 'list', 'find', 'get', 'tell', 'check', 'give', 'last', 'past', 'recent', 'latest',
    'expense', 'expenses', 'spent', 'spend', 'payment', 'payments', 'cost', 'costs', 'money',
    'transaction', 'transactions', 'record', 'records', 'entry', 'entries', 'total', 'much', 'many'
]);

export const findMatchingFaq = (query: string): FaqMatch | null => {
    if (!query || !query.trim()) return null;
    const clean = query.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();

    // Guard: Actionable financial queries seeking transactions/spending/expenses should never match an FAQ
    // unless explicit guidance or help triggers are present.
    const isExplicitHelp = /\b(what is|what are|what does|how to|how do|how does|how can|where is|why is|explain|guide|tutorial|help|faq|difference between|how works?)\b/i.test(clean);
    const hasFinancialSearchIntent = /\b(show|list|spent|spending|how much|total|expenses?|income|transactions?|costs?)\b/i.test(clean);
    const hasDomainSpecificKeyword = /\b(iou|net worth|backup|drive|split|cleversplit|app lock|pin|biometric|budget limit)\b/i.test(clean);

    if (hasFinancialSearchIntent && !isExplicitHelp && !hasDomainSpecificKeyword) {
        return null;
    }

    const tokens = clean.split(/\s+/).filter(t => t.length > 2 && !STOP_WORDS.has(t));
    if (tokens.length === 0) return null;

    let bestMatch: FaqMatch | null = null;
    let highestScore = 0;

    for (const section of HELP_FAQ_SECTIONS) {
        for (const faq of section.questions) {
            let score = 0;
            const qLower = faq.question.toLowerCase();
            const sLower = faq.summary.toLowerCase();

            // Direct phrase match
            if (qLower.includes(clean) || clean.includes(qLower)) {
                score += 80;
            }

            // Keyword token matching
            for (const token of tokens) {
                if (qLower.includes(token)) {
                    score += 15;
                }
                if (sLower.includes(token)) {
                    score += 6;
                }
                // Check in step titles
                for (const step of faq.steps) {
                    if (step.title.toLowerCase().includes(token)) {
                        score += 5;
                    }
                    if (step.summary.toLowerCase().includes(token)) {
                        score += 2;
                    }
                }
            }

            // Keyword domain boosts
            if (clean.includes('iou') && faq.id.includes('iou')) score += 60;
            if ((clean.includes('net worth') || clean.includes('liquid')) && faq.id.includes('net-worth')) score += 60;
            if ((clean.includes('backup') || clean.includes('drive')) && faq.id.includes('backup')) score += 60;
            if ((clean.includes('split') || clean.includes('group')) && (faq.id.includes('split') || faq.id.includes('group'))) score += 60;
            if ((clean.includes('lock') || clean.includes('pin') || clean.includes('biometric')) && faq.id.includes('lock')) score += 60;
            if ((clean.includes('budget') || clean.includes('limit')) && faq.id.includes('budget')) score += 60;
            if ((clean.includes('schedule') || clean.includes('recurring')) && faq.id.includes('schedule')) score += 60;
            if ((clean.includes('transfer') && (clean.includes('expense') || clean.includes('internal'))) && faq.id.includes('transfer')) score += 60;
            if ((clean.includes('export') || clean.includes('statement') || clean.includes('excel') || clean.includes('pdf')) && (faq.id.includes('export') || faq.question.toLowerCase().includes('export') || faq.summary.toLowerCase().includes('statement'))) score += 60;
            if ((clean.includes('delete') && clean.includes('account')) && faq.id.includes('delete')) score += 60;

            if (score > highestScore) {
                highestScore = score;
                bestMatch = { faq, sectionTitle: section.title, score };
            }
        }
    }

    if (bestMatch && highestScore >= 45) {
        return bestMatch;
    }
    return null;
};

export const formatFaqAnswer = (faq: FaqQuestion, sectionTitle: string): string => {
    const lines: string[] = [];
    lines.push(`💡 **${faq.question}**\n`);
    lines.push(faq.summary);

    if (faq.steps && faq.steps.length > 0) {
        lines.push(`\n**Walkthrough & Steps:**`);
        faq.steps.forEach((step, idx) => {
            lines.push(`\n**${idx + 1}. ${step.title}**`);
            lines.push(step.summary);
            if (step.detailedWalkthrough && step.detailedWalkthrough.length > 0) {
                step.detailedWalkthrough.slice(0, 2).forEach(w => lines.push(`• ${w}`));
            }
            if (step.tip) {
                lines.push(`💡 *Tip: ${step.tip}*`);
            }
            if (step.example) {
                lines.push(`📌 *Example: ${step.example}*`);
            }
        });
    }

    if (faq.additionalNotes && faq.additionalNotes.length > 0) {
        lines.push(`\n**Note:**\n${faq.additionalNotes.join('\n')}`);
    }

    lines.push(`\n*Want more guides? Visit **Settings > Help Center**.*`);
    return lines.join('\n');
};

// ─────────────────────────────────────────────────────────────────────────────
// TIER 3 ARCHITECTURE STUB / INTERFACE
// ─────────────────────────────────────────────────────────────────────────────
export interface Tier3LocalSLMProvider {
    readonly isAvailable: boolean;
    readonly isDownloaded: boolean;
    readonly modelName?: string;
    downloadModel(onProgress?: (percent: number) => void): Promise<boolean>;
    generateAdvice(query: string, contextJson: string): Promise<string>;
}

let activeTier3Provider: Tier3LocalSLMProvider | null = null;

export const registerTier3SLMProvider = (provider: Tier3LocalSLMProvider) => {
    activeTier3Provider = provider;
};

export const getTier3SLMProvider = (): Tier3LocalSLMProvider | null => {
    return activeTier3Provider;
};

/**
 * Predicts the best matching category for a transaction title/merchant name
 * using direct name matching, word matching, and the Tier 2 Semantic Concept Taxonomy.
 * Returns the matching Category object from user's available categories.
 */
export const predictCategoryForTitle = (
    title: string,
    categories: Category[]
): Category | null => {
    if (!title || !title.trim() || !categories || categories.length === 0) return null;
    const cleanTitle = title.trim().toLowerCase();

    // 1. Direct name match with an existing category
    const directMatch = categories.find(c => c.name.toLowerCase() === cleanTitle);
    if (directMatch) return directMatch;

    // 2. Direct sub-word or containment match with category name
    const wordMatch = categories.find(c => {
        const cName = c.name.toLowerCase();
        if (cleanTitle.includes(cName) || cName.includes(cleanTitle)) return true;
        const pattern = new RegExp(`\\b${cName.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i');
        return pattern.test(cleanTitle);
    });
    if (wordMatch) return wordMatch;

    // 3. Find matching semantic concept from Tier 2 taxonomy
    const concept = findMatchingConcept(cleanTitle);
    if (concept) {
        // Match concept's categoryKeywords against actual available categories
        for (const catKw of concept.categoryKeywords) {
            const found = categories.find(c => {
                const cName = c.name.toLowerCase();
                return cName === catKw || cName.includes(catKw) || catKw.includes(cName);
            });
            if (found) return found;
        }
    }

    // 4. Fallback: match any concept where keywords appear in the title tokens
    const tokens = cleanTitle.split(/[\s,.-]+/).filter(t => t.length > 2);
    for (const token of tokens) {
        const tokenConcept = findMatchingConcept(token);
        if (tokenConcept) {
            for (const catKw of tokenConcept.categoryKeywords) {
                const found = categories.find(c => {
                    const cName = c.name.toLowerCase();
                    return cName === catKw || cName.includes(catKw) || catKw.includes(cName);
                });
                if (found) return found;
            }
        }
    }

    return null;
};

/**
 * Parses user input to identify transaction creation requests.
 * Extracts amount, type, cleaned title, best matching non-IOU account,
 * auto-categorized category, and date.
 */
export const parseTransactionDraft = (
    query: string,
    categories: Category[],
    accounts: Account[]
): DraftTransactionData | null => {
    if (!query || !query.trim()) return null;
    const clean = query.trim();
    const qLower = clean.toLowerCase();

    // 1. Guard: Ignore if this is clearly an informational question, search, query, or conversational feedback
    if (
        clean.includes('?') ||
        /^(?:tell me|can you(?: please)? tell me|could you(?: please)? tell me|please tell me|tell|ask|check|how much|how many|when did|when was|what did|what is|what are|what was|what were|why did|why is|why are|did i|have i|how do|how does|where did|where is|can you|could you|would you|show me|show|list all|list|find|search|lookup|look up|get|calculate|give me|display|audit|summary|overview|compare|versus|vs|explain|highest|lowest|cheapest|most expensive|maximum|minimum|last|latest|recent)\b/i.test(clean) ||
        /\b(how much|how many|did i spend|money (?:i )?spent|my spending|spending on|expenses? on|total spent|total expenses|total income|when did i|when was)\b/i.test(clean)
    ) {
        return null;
    }

    // 2. Strip time durations (e.g. "last 2 weeks", "past 3 days", "5 months", "1 year") so numbers in dates are never mistaken for amounts
    const cleanWithoutTime = clean
        .replace(/\b(?:last|past|next|in|for|every|each)?\s*\d+\s*(?:days?|weeks?|months?|years?|hrs?|hours?|mins?|minutes?|times?|txs?|transactions?|entries?|records?)\b/gi, ' ')
        .replace(/\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?\b/gi, ' ')
        .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/gi, ' ')
        .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, ' ');

    // 3. Must contain a numeric monetary amount
    const amountRegex = /(?:₹|rs\.?|inr|\$)?\s*(\b\d+(?:,\d+)*(?:\.\d+)?\b)\s*(?:₹|rs\.?|inr|\$|bucks)?/i;
    const amountMatch = cleanWithoutTime.match(amountRegex);
    if (!amountMatch) return null;

    const rawAmount = parseFloat(amountMatch[1].replace(/,/g, ''));
    if (isNaN(rawAmount) || rawAmount <= 0) return null;

    // 4. Must satisfy intent to record a transaction:
    // a) Starts with an explicit action verb (e.g. "spent 250 on pizza", "paid 500 for petrol", "salary credited 45000")
    // b) Has an explicit currency symbol/word attached (e.g. "₹500 for groceries", "pizza 250rs", "$15 lunch")
    // c) Is a concise direct entry (at most 4 words, e.g. "coffee 150", "uber 320")
    const hasActionVerb = /^(?:spent|spend|paid|pay|bought|buy|purchased|purchase|add\s+expense|add\s+income|add|record|got|received|credited|salary)\b/i.test(clean);
    const hasExplicitCurrency = /(?:₹|rs\.?|inr|\$|bucks)/i.test(amountMatch[0]);
    const wordCount = clean.split(/\s+/).filter(Boolean).length;
    const isShortDirectEntry = wordCount <= 4;

    if (!hasActionVerb && !hasExplicitCurrency && !isShortDirectEntry) {
        return null;
    }

    // 5. Determine Transaction Type
    const isIncome = /\b(salary|credited|income|received|got|earned|bonus|refund|freelance|cashback|dividend|pension|stipend)\b/i.test(clean);
    const type: 'INCOME' | 'EXPENSE' = isIncome ? 'INCOME' : 'EXPENSE';

    // 6. Extract Clean Title / Merchant
    let titleCandidate = cleanWithoutTime
        .replace(amountMatch[0], ' ')
        .replace(/\b(spent|spend|paid|pay|bought|buy|purchased|purchase|add\s+expense|add\s+income|add|record|got|received|credited|salary|via|using|from|for|on|at|to|in|rs\.?|inr|bucks)\b/gi, ' ')
        .replace(/[^\w\s&'-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!titleCandidate) {
        titleCandidate = isIncome ? 'Salary / Income' : 'Expense';
    } else {
        titleCandidate = titleCandidate
            .split(' ')
            .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ');
    }

    // 7. Account Resolution (Pick mentioned account or fallback to primary non-IOU account)
    const regularAccounts = accounts.filter(a => a.type !== 'IOU');
    let targetAccount = regularAccounts.find(a => 
        qLower.includes(a.name.toLowerCase())
    );
    if (!targetAccount) {
        targetAccount = regularAccounts.find(a => a.name.toLowerCase().includes('cash'))
            || regularAccounts.find(a => a.type === 'CASH' || a.type === 'BANK')
            || regularAccounts[0];
    }

    const accountId = targetAccount ? targetAccount.id : 1;
    const accountName = targetAccount ? targetAccount.name : 'Primary Account';

    // 8. Predict Category via Semantic Taxonomy
    const predictedCategory = predictCategoryForTitle(titleCandidate, categories);

    // 9. Date Resolution
    let txDate = new Date();
    if (/\byesterday\b/i.test(clean)) {
        txDate.setDate(txDate.getDate() - 1);
    }

    return {
        amount: rawAmount,
        type,
        title: titleCandidate,
        accountId,
        accountName,
        categoryId: predictedCategory ? predictedCategory.id : null,
        categoryName: predictedCategory ? predictedCategory.name : undefined,
        categoryIcon: predictedCategory ? (predictedCategory.icon || undefined) : undefined,
        categoryColor: predictedCategory ? (predictedCategory.color || undefined) : undefined,
        date: txDate.toISOString(),
    };
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN DISPATCHER: EXECUTE NATURAL LANGUAGE QUERY (INTERNAL)
// ─────────────────────────────────────────────────────────────────────────────
const executeCleverQueryInternal = async (
    userQuery: string,
    currencySymbol: string = '₹',
    history?: ChatHistoryItem[]
): Promise<CleverQueryResult> => {
    const startTime = Date.now();
    const cleanQuery = (userQuery || '').trim();
    // Normalize typos and common misspellings for accurate keyword & concept parsing
    const normalizedQuery = cleanQuery
        .replace(/\bepxense\b/gi, 'expense')
        .replace(/\bexpence\b/gi, 'expense')
        .replace(/\bspnd\b/gi, 'spend')
        .replace(/\bpertol\b/gi, 'petrol');
    const qLower = normalizedQuery.toLowerCase();

    if (!cleanQuery) {
        return {
            query: userQuery,
            intent: 'UNKNOWN',
            tier: 'UNKNOWN',
            executionTimeMs: 0,
            answerText: 'Please ask a question, e.g. "Highest expense in past 3 days" or "When did I go for a haircut?".',
            transactions: [],
        };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CONVERSATIONAL FEEDBACK, CORRECTIONS & NEGATIONS
    // Handles: "but i never asked for all income transactions", "i didn't ask for that",
    // "why did you show income", "that's wrong", "not what i asked", etc.
    // ─────────────────────────────────────────────────────────────────────────
    const isConversationalFeedback =
        /\b(never asked|didn't ask|did not ask|not what i (?:asked|wanted|meant|said)|never said|didn't say|did not say|why did you|why are you|who asked|that is (?:wrong|incorrect)|that's (?:wrong|incorrect)|you're wrong|you got it wrong|no not that|no, not that|stop showing|don't show|do not show|i never wanted|i didn't want|i never meant|never told you|didn't tell you)\b/i.test(qLower);

    if (isConversationalFeedback) {
        // 1. Check if user provided an actionable follow-up in the same sentence:
        // e.g. "never asked for income, show me food spending this month"
        const compoundMatch = cleanQuery.match(
            /^(?:but\s+)?(?:i\s+)?(?:never asked|didn't ask|did not ask|not what i (?:asked|wanted|meant|said)|never said|didn't say|did not say|why did you show|why are you showing|stop showing|don't show|that's wrong|that is wrong)[^.,;!?]*(?:[,;.]|\binstead\b|\bnow\b|\bplease\b)\s*(.+)$/i
        );

        if (compoundMatch && compoundMatch[1]) {
            const followUpQuery = compoundMatch[1].trim();
            if (followUpQuery.length >= 3 && !/\b(never asked|didn't ask|why did you)\b/i.test(followUpQuery)) {
                try {
                    const subResult = await executeCleverQuery(followUpQuery, currencySymbol, history);
                    if (subResult && subResult.intent !== 'UNKNOWN') {
                        return {
                            ...subResult,
                            query: userQuery,
                            answerText: `🤝 **Understood, my apologies!** Let's look up that instead:\n\n${subResult.answerText}`,
                        };
                    }
                } catch { /* proceed to direct feedback answer */ }
            }
        }

        // 2. Identify the subject mentioned (e.g. "all income transactions" from "but i never asked for all income transactions")
        const targetMatch = cleanQuery.match(
            /(?:never asked (?:for|to see)|didn't ask (?:for|to see)|not what i (?:asked|wanted|meant|said)|did not ask (?:for|to see)|never said|didn't say|did not say|why did you show(?: me)?|why are you showing(?: me)?|stop showing(?: me)?|don't show(?: me)?|who asked for|i never wanted(?: to see)?|i didn't want(?: to see)?)\s+(.*)/i
        );
        let mentionedSubject = targetMatch ? targetMatch[1].replace(/[?.!]+$/, '').trim() : '';

        // 3. Fallback to conversation history if subject wasn't explicitly stated
        const lastAiMsg = history && history.length > 0
            ? [...history].reverse().find((m) => m.sender === 'ai')
            : undefined;

        if (!mentionedSubject && lastAiMsg) {
            if (/income|deposits?|salary|credits?/i.test(lastAiMsg.text)) {
                mentionedSubject = 'all income records';
            } else if (/expense|spent|purchases?/i.test(lastAiMsg.text)) {
                mentionedSubject = 'expenses';
            } else if (/draft.*entry/i.test(lastAiMsg.text)) {
                mentionedSubject = 'drafting a transaction';
            }
        }

        const subjectNote = mentionedSubject ? ` regarding **${mentionedSubject}**` : '';

        // If local Tier 3 model (Gemma) is active, let it generate advice if available
        if (activeTier3Provider && activeTier3Provider.isDownloaded) {
            try {
                const answer = await activeTier3Provider.generateAdvice(cleanQuery, JSON.stringify({ currencySymbol }));
                return {
                    query: userQuery,
                    intent: 'ADVISORY',
                    tier: 'TIER_3_LOCAL_SLM',
                    executionTimeMs: Date.now() - startTime,
                    answerText: answer,
                    transactions: [],
                    suggestedFollowUps: [
                        'Food spending this month',
                        'Highest expense in past 3 days',
                        'When was my last petrol expense',
                        'Total spent this week',
                    ],
                };
            } catch { /* fallback to semantic response */ }
        }

        return {
            query: userQuery,
            intent: 'ADVISORY',
            tier: 'TIER_2_SEMANTIC',
            executionTimeMs: Date.now() - startTime,
            answerText: `🤝 **Got it, and my apologies for the confusion!**\n\nI misunderstood your earlier request and pulled up data${subjectNote} based on a keyword match rather than what you actually wanted.\n\nLet's get right to what you need. Here are a few things I can pull up for you:\n• 📊 **Analyze Expenses:** *"How much did I spend on food this month?"*\n• ⚡ **Recent Entries:** *"Highest expense in past 3 days"* or *"When did I fill petrol?"*\n• ✍️ **Log a Transaction:** *"Spent 250 on pizza"* or *"Salary credited 45000"*\n• 🧹 **AI Ledger:** *"Show transactions added by AI"*\n\nWhat would you like to check instead?`,
            transactions: [],
            suggestedFollowUps: [
                'Food spending this month',
                'Highest expense in past 3 days',
                'When was my last petrol expense',
                'Total spent this week',
            ],
        };
    }

    // Check for Tier 3 Advisory Questions, Comparative Breakdowns & Spending Velocity
    if (/\b(how to save|tips? to save|financial advice|should i invest|plan my budget|advise me|50\/30\/20|cut expenses|spend less|compare|versus|vs|how is my spending|how am i doing|burn rate|runway|can i afford)\b/i.test(qLower)) {
        if (activeTier3Provider && activeTier3Provider.isDownloaded) {
            try {
                const answer = await activeTier3Provider.generateAdvice(cleanQuery, JSON.stringify({ currencySymbol }));
                return {
                    query: userQuery,
                    intent: 'ADVISORY',
                    tier: 'TIER_3_LOCAL_SLM',
                    executionTimeMs: Date.now() - startTime,
                    answerText: answer,
                    transactions: [],
                };
            } catch { /* fallback */ }
        }

        return {
            query: userQuery,
            intent: 'ADVISORY',
            tier: 'TIER_3_LOCAL_SLM',
            executionTimeMs: Date.now() - startTime,
            answerText: `💡 **Generative financial advice & budget architecture requires the on-device CleverAI Engine.**\n\nCleverCash is currently running in basic keyword mode without an AI model installed. To unlock 50/30/20 budget plans, comparative spending analysis, and burn rate audits, tap below to install **CleverAI Core** (Fast & Accurate) or **CleverAI Max** (Deep Financial Reasoning).\n\n👉 **In basic mode, try searching for exact figures:**\n• *"How much did I spend on food this month?"*\n• *"Highest expense in past 3 days"*\n• *"When did I fill petrol?"*`,
            transactions: [],
            suggestGemmaDownload: true,
            rewriteSuggestions: [
                'Highest expense in past 3 days',
                'Total spent on food this month',
                'When was my last salary credited?',
            ],
            suggestedFollowUps: [
                'Highest expense in past 3 days',
                'When did I go for a haircut?',
                'How much did I spend on food this month?',
            ],
        };
    }

    // Check for Greetings / Introduction
    if (/^(hi|hello|hey|help|who are you|what can you do|about you|help me)\b/i.test(qLower.trim())) {
        return {
            query: userQuery,
            intent: 'FAQ_GUIDANCE',
            tier: 'TIER_2_SEMANTIC',
            executionTimeMs: Date.now() - startTime,
            answerText: `👋 **Hello! I'm your private, offline AI Assistant for CleverCash.**\n\nI run 100% locally on your phone — no cloud processing, no data tracking, zero latency.\n\nHere is how I can assist you:\n\n📊 **Spending & Transaction Insights**\n• *"How much did I spend on food this month?"*\n• *"Highest expense in the past 3 days"*\n• *"When did I last pay for petrol?"*\n• *"List expenses above ₹2,000"*\n\n💡 **App Guidance & Financial FAQs**\n• *"What is an IOU?"*\n• *"How does Google Drive auto-backup work?"*\n• *"How do I split bills in CleverSplit?"*\n• *"What is Liquid Net Worth?"*\n• *"How to enable App Lock with biometrics?"*\n\nTap any suggested question below or type what you need!`,
            transactions: [],
            suggestedFollowUps: [
                'Highest expense past 3 days',
                'What is an IOU?',
                'How does Google Drive backup work?',
                'Food spending this month',
            ],
        };
    }

    // Check for Help FAQs & App Guidance queries
    const isAppGuidanceQuery = /\b(what is|what are|what does|how to|how do|how does|how can|where is|why is|explain|guide|tutorial|difference between|iou|backup|restore|split|cleversplit|net worth|app lock|biometric|budget|recurring|schedule|statement|export)\b/i.test(qLower);
    const isTransactionAggregateQuery = /\b(highest|lowest|cheapest|maximum|most expensive|how much did i spend|total spent|how much have i spent|last salary|when did i fill petrol|my expense)\b/i.test(qLower);

    if (isAppGuidanceQuery && !isTransactionAggregateQuery) {
        const faqMatch = findMatchingFaq(cleanQuery);
        if (faqMatch) {
            return {
                query: userQuery,
                intent: 'FAQ_GUIDANCE',
                tier: 'TIER_2_SEMANTIC',
                executionTimeMs: Date.now() - startTime,
                answerText: formatFaqAnswer(faqMatch.faq, faqMatch.sectionTitle),
                transactions: [],
                faqItem: faqMatch.faq,
                suggestedFollowUps: [
                    'What is Liquid Net Worth?',
                    'How does Google Drive auto-backup work?',
                    'Highest expense past 3 days',
                    'How does CleverSplit work?',
                ],
            };
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // AI TRANSACTION MANAGEMENT & CLEANUP ("remove transactions added by ai", "undo last ai entry")
    // ─────────────────────────────────────────────────────────────────────────
    const isAiManagementQuery =
        /\b(remove|delete|undo|clear|revert|show|list)\b.*\b(ai|added\s+by\s+ai|added\s+with\s+ai|ai\s+entries|ai\s+transactions)\b/i.test(qLower) ||
        /\b(ai\s+entries|ai\s+transactions)\b/i.test(qLower);

    if (isAiManagementQuery) {
        try {
            const aiTxs = await getAiGeneratedTransactions(20);
            const timeElapsed = Date.now() - startTime;
            if (aiTxs.length === 0) {
                return {
                    query: userQuery,
                    intent: 'MANAGE_AI_TRANSACTIONS',
                    tier: 'TIER_1_SQL',
                    executionTimeMs: timeElapsed,
                    answerText: `No transactions tagged as **Added with AI ✨** were found in your ledger.`,
                    transactions: [],
                    aiTransactionsList: [],
                    suggestedFollowUps: [
                        'Spent 250 on pizza',
                        'Salary credited 45000',
                        'Total expenses this month',
                    ],
                };
            }

            return {
                query: userQuery,
                intent: 'MANAGE_AI_TRANSACTIONS',
                tier: 'TIER_1_SQL',
                executionTimeMs: timeElapsed,
                answerText: `Found **${aiTxs.length}** transaction(s) tagged as **Added with AI ✨**. You can review and delete them individually or remove all of them below to revert your ledger:`,
                transactions: [],
                aiTransactionsList: aiTxs,
                suggestedFollowUps: [
                    'Show all expenses this month',
                    'Highest expense in past 3 days',
                ],
            };
        } catch (e: any) {
            console.warn('[CleverQuery] AI management error:', e);
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // AI TRANSACTION DRAFTING & AUTO-CATEGORIZATION ("spent 250 on pizza", "salary credited 45000")
    // ─────────────────────────────────────────────────────────────────────────
    try {
        const [allAccounts, allCategories] = await Promise.all([
            getAccounts(),
            getCategories(),
        ]);
        const draft = parseTransactionDraft(userQuery, allCategories, allAccounts);
        if (draft) {
            const timeElapsed = Date.now() - startTime;
            const formattedAmt = `${currencySymbol}${draft.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            const catLabel = draft.categoryName ? `**${draft.categoryName}**` : 'Uncategorized';
            const actionVerb = draft.type === 'INCOME' ? 'income' : 'expense';

            return {
                query: userQuery,
                intent: 'DRAFT_TRANSACTION',
                tier: 'TIER_2_SEMANTIC',
                executionTimeMs: timeElapsed,
                answerText: `I've prepared a draft ${actionVerb} entry for **${draft.title}** (${formattedAmt}) auto-categorized under ${catLabel}. Please verify and confirm to add it to your ledger:`,
                transactions: [],
                draftTransaction: draft,
                suggestedFollowUps: [
                    'Show transactions added by AI',
                    'Total expenses this month',
                ],
            };
        }
    } catch (e: any) {
        console.warn('[CleverQuery] Draft parse error:', e);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // DRAFT TRANSACTION DELETION ("delete transaction #12", "delete last petrol expense", "remove 250 rs entry")
    // ─────────────────────────────────────────────────────────────────────────
    const isDeleteIntent =
        !isAiManagementQuery &&
        /\b(delete|remove|trash|erase)\b/i.test(qLower) &&
        /\b(transaction|expense|entry|transfer|record|payment|rs\.?|₹|\$|\d+|last|recent|petrol|fuel|coffee|food|groceries|dinner|uber|swiggy|zomato|pizza)\b/i.test(qLower);

    if (isDeleteIntent) {
        try {
            const db = await openDatabase();
            let matchTx: TransactionWithMeta | null = null;

            // Check for explicit ID (e.g. "transaction #12", "entry 5")
            const idMatch = userQuery.match(/(?:transaction|entry)\s*#?(\d+)/i);
            if (idMatch) {
                const txId = parseInt(idMatch[1], 10);
                matchTx = await db.getFirstAsync<TransactionWithMeta>(
                    `SELECT t.*, a.name as account_name, c.name as category_name
                     FROM transactions t
                     LEFT JOIN accounts a ON t.account_id = a.id
                     LEFT JOIN categories c ON t.category_id = c.id
                     WHERE t.id = ?`,
                    [txId]
                );
            }

            // Check for explicit amount (e.g. "delete expense of 250", "remove 500 entry")
            if (!matchTx) {
                const amtMatch = userQuery.match(/(?:of\s+|for\s+|₹|\$|rs\.?\s*)(\d+(?:\.\d+)?)/i);
                if (amtMatch) {
                    const amt = parseFloat(amtMatch[1]);
                    matchTx = await db.getFirstAsync<TransactionWithMeta>(
                        `SELECT t.*, a.name as account_name, c.name as category_name
                         FROM transactions t
                         LEFT JOIN accounts a ON t.account_id = a.id
                         LEFT JOIN categories c ON t.category_id = c.id
                         WHERE ABS(t.amount - ?) < 0.01
                         ORDER BY t.date DESC, t.id DESC LIMIT 1`,
                        [amt]
                    );
                }
            }

            // Check for keyword/concept match (e.g. "delete last petrol", "remove coffee expense")
            if (!matchTx) {
                const keywords = ['petrol', 'fuel', 'coffee', 'groceries', 'dinner', 'rent', 'shopping', 'pizza', 'uber', 'electricity', 'recharge', 'food', 'tea', 'milk'];
                for (const kw of keywords) {
                    if (qLower.includes(kw)) {
                        matchTx = await db.getFirstAsync<TransactionWithMeta>(
                            `SELECT t.*, a.name as account_name, c.name as category_name
                             FROM transactions t
                             LEFT JOIN accounts a ON t.account_id = a.id
                             LEFT JOIN categories c ON t.category_id = c.id
                             WHERE LOWER(t.title) LIKE ? OR LOWER(c.name) LIKE ?
                             ORDER BY t.date DESC, t.id DESC LIMIT 1`,
                            [`%${kw}%`, `%${kw}%`]
                        );
                        if (matchTx) break;
                    }
                }
            }

            // Fallback: "delete last transaction" / "delete last expense"
            if (!matchTx && /\b(last|latest|recent)\b/i.test(qLower)) {
                matchTx = await db.getFirstAsync<TransactionWithMeta>(
                    `SELECT t.*, a.name as account_name, c.name as category_name
                     FROM transactions t
                     LEFT JOIN accounts a ON t.account_id = a.id
                     LEFT JOIN categories c ON t.category_id = c.id
                     ORDER BY t.date DESC, t.id DESC LIMIT 1`
                );
            }

            const timeElapsed = Date.now() - startTime;
            if (matchTx) {
                return {
                    query: userQuery,
                    intent: 'DRAFT_DELETE_TRANSACTION',
                    tier: 'TIER_1_SQL',
                    executionTimeMs: timeElapsed,
                    answerText: `Found transaction **"${matchTx.title}"** (${currencySymbol}${matchTx.amount.toFixed(2)}). As a safety guardrail, the AI will not delete entries without your confirmation. Please review and confirm moving it to the Recycle Bin (preserved for 7 days):`,
                    transactions: [],
                    draftDelete: {
                        transactionId: matchTx.id,
                        title: matchTx.title,
                        amount: matchTx.amount,
                        type: matchTx.type,
                        accountName: matchTx.account_name,
                        categoryName: matchTx.category_name,
                        date: matchTx.date,
                    },
                    suggestedFollowUps: [
                        'View Recycle Bin',
                        'Show recent transactions',
                    ],
                };
            }
        } catch (delErr) {
            console.warn('[CleverQuery] Delete match error:', delErr);
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // DRAFT TRANSACTION UPDATE ("change amount of last petrol expense to 300", "update transaction 5 amount to 500")
    // ─────────────────────────────────────────────────────────────────────────
    const isUpdateIntent =
        /\b(update|change|edit|modify)\b/i.test(qLower) &&
        /\b(amount|cost|price|to\s+(?:₹|\$|rs\.?\s*)?\d+)\b/i.test(qLower);

    if (isUpdateIntent) {
        try {
            const newAmtMatch = userQuery.match(/to\s+(?:₹|\$|rs\.?\s*)?(\d+(?:\.\d+)?)/i);
            if (newAmtMatch) {
                const newAmount = parseFloat(newAmtMatch[1]);
                const db = await openDatabase();
                let matchTx: TransactionWithMeta | null = null;

                const idMatch = userQuery.match(/(?:transaction|entry)\s*#?(\d+)/i);
                if (idMatch) {
                    const txId = parseInt(idMatch[1], 10);
                    matchTx = await db.getFirstAsync<TransactionWithMeta>(
                        `SELECT t.*, a.name as account_name, c.name as category_name
                         FROM transactions t
                         LEFT JOIN accounts a ON t.account_id = a.id
                         LEFT JOIN categories c ON t.category_id = c.id
                         WHERE t.id = ?`,
                        [txId]
                    );
                }

                if (!matchTx) {
                    const keywords = ['petrol', 'fuel', 'coffee', 'groceries', 'dinner', 'rent', 'shopping', 'pizza', 'uber', 'electricity', 'recharge', 'food'];
                    for (const kw of keywords) {
                        if (qLower.includes(kw)) {
                            matchTx = await db.getFirstAsync<TransactionWithMeta>(
                                `SELECT t.*, a.name as account_name, c.name as category_name
                                 FROM transactions t
                                 LEFT JOIN accounts a ON t.account_id = a.id
                                 LEFT JOIN categories c ON t.category_id = c.id
                                 WHERE LOWER(t.title) LIKE ? OR LOWER(c.name) LIKE ?
                                 ORDER BY t.date DESC, t.id DESC LIMIT 1`,
                                [`%${kw}%`, `%${kw}%`]
                            );
                            if (matchTx) break;
                        }
                    }
                }

                if (!matchTx && /\b(last|latest|recent)\b/i.test(qLower)) {
                    matchTx = await db.getFirstAsync<TransactionWithMeta>(
                        `SELECT t.*, a.name as account_name, c.name as category_name
                         FROM transactions t
                         LEFT JOIN accounts a ON t.account_id = a.id
                         LEFT JOIN categories c ON t.category_id = c.id
                         ORDER BY t.date DESC, t.id DESC LIMIT 1`
                    );
                }

                if (matchTx) {
                    const timeElapsed = Date.now() - startTime;
                    return {
                        query: userQuery,
                        intent: 'DRAFT_UPDATE_TRANSACTION',
                        tier: 'TIER_1_SQL',
                        executionTimeMs: timeElapsed,
                        answerText: `Found transaction **"${matchTx.title}"**. Please confirm updating the amount from **${currencySymbol}${matchTx.amount.toFixed(2)}** to **${currencySymbol}${newAmount.toFixed(2)}**:`,
                        transactions: [],
                        draftUpdate: {
                            transactionId: matchTx.id,
                            currentTitle: matchTx.title,
                            currentAmount: matchTx.amount,
                            newAmount: newAmount,
                            accountName: matchTx.account_name,
                            categoryName: matchTx.category_name,
                            date: matchTx.date,
                        },
                        suggestedFollowUps: [
                            'Show recent transactions',
                            'Total expenses this month',
                        ],
                    };
                }
            }
        } catch (updErr) {
            console.warn('[CleverQuery] Update match error:', updErr);
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // RECYCLE BIN STATUS QUERY ("what is in recycle bin", "show trash", "recycle bin items")
    // ─────────────────────────────────────────────────────────────────────────
    if (/\b(recycle\s+bin|trash|deleted\s+items|deleted\s+transactions)\b/i.test(qLower)) {
        try {
            const binned = await getRecycleBinItems();
            const timeElapsed = Date.now() - startTime;
            if (binned.length === 0) {
                return {
                    query: userQuery,
                    intent: 'LIST_TRANSACTIONS',
                    tier: 'TIER_1_SQL',
                    executionTimeMs: timeElapsed,
                    answerText: `Your **Recycle Bin is empty**. When you delete transactions, they are safely preserved for 7 days before permanent removal.`,
                    transactions: [],
                    suggestedFollowUps: ['Show recent transactions', 'Show expenses this month'],
                };
            }
            const totalBinned = binned.reduce((s, i) => s + i.amount, 0);
            return {
                query: userQuery,
                intent: 'LIST_TRANSACTIONS',
                tier: 'TIER_1_SQL',
                executionTimeMs: timeElapsed,
                answerText: `Found **${binned.length}** item(s) in your **Recycle Bin** totaling **${currencySymbol}${totalBinned.toFixed(2)}**. Items are preserved for 7 days and can be restored anytime from Settings > Recycle Bin or the side drawer.`,
                transactions: [],
                suggestedFollowUps: ['Show recent transactions', 'Show expenses this month'],
            };
        } catch (binErr) {
            console.warn('[CleverQuery] Recycle bin query error:', binErr);
        }
    }

    const dateRange = parseNaturalDateRange(qLower);
    const concept = findMatchingConcept(qLower);

    // Identify Intent
    let intent: QueryIntent = 'UNKNOWN';
    let isExtreme = false;
    let extremeMode: 'HIGHEST' | 'LOWEST' = 'HIGHEST';

    const isExplicitIncomeAggregate =
        !isConversationalFeedback &&
        (/\b(total (income|earnings?|salary|deposits?|credits?)|how much (income|salary|did i earn|have i earned|was credited)|what is my (income|salary)|my (income|salary)|all income|show income|list income|income this month|income this year|all earnings?)\b/i.test(qLower) ||
        qLower === 'income' ||
        qLower === 'salary' ||
        qLower === 'earnings' ||
        qLower === 'my income' ||
        qLower === 'total income');

    const isShowExpensesWithFilter =
        !isConversationalFeedback &&
        /\b(show|list|tell|display|find|get)\b.*\b(expenses?|spending|spent|purchases?|outflows?|costs?|transactions?)\b/i.test(qLower) &&
        (Boolean(dateRange) || Boolean(concept));

    if (/\b(highest|biggest|most expensive|maximum|max|largest)\b/i.test(qLower)) {
        intent = 'EXTREME_TRANSACTION';
        isExtreme = true;
        extremeMode = 'HIGHEST';
    } else if (/\b(lowest|cheapest|least|minimum|min|smallest)\b/i.test(qLower)) {
        intent = 'EXTREME_TRANSACTION';
        isExtreme = true;
        extremeMode = 'LOWEST';
    } else if (
        /\b(when did i|when was the last|when was my last|last time i|when did we|last haircut|last salary|when was|when did)\b/i.test(qLower) ||
        (/\b(last|latest|recent|most recent)\b/i.test(qLower) &&
         !/\b(?:last|past)\s+(?:\d+\s+)?(?:days?|weeks?|months?|years?)\b/i.test(qLower))
    ) {
        intent = 'LAST_OCCURRENCE';
    } else if (
        isExplicitIncomeAggregate ||
        isShowExpensesWithFilter ||
        (!isConversationalFeedback &&
            /\b(how much (?:money )?(?:did i|have i|i)?\s*(?:spend|spent|pay|paid)|total (?:spent|expenses?|money|income|outflows?)|total on|my spending on|how much on|how much in|spending on|expenses? on)\b/i.test(qLower))
    ) {
        intent = 'AGGREGATE_SUM';
    } else if (/\b(how many times|how often|number of times|count of)\b/i.test(qLower)) {
        intent = 'AGGREGATE_COUNT';
    } else if (/\b(summary|overview|status)\b/i.test(qLower)) {
        intent = 'SUMMARY';
    } else if (/\b(show|list|find|get)\b/i.test(qLower) || /\b(above|over|more than|greater than|below|under)\s+\d+/i.test(qLower)) {
        intent = 'LIST_TRANSACTIONS';
    } else if (concept) {
        // If concept like haircut or petrol is asked directly, default to sum for income, last for expense
        intent = concept.defaultType === 'INCOME' ? 'AGGREGATE_SUM' : 'LAST_OCCURRENCE';
    } else if (dateRange) {
        intent = 'AGGREGATE_SUM';
    }

    const tier: QueryTier = concept ? 'TIER_2_SEMANTIC' : 'TIER_1_SQL';

    // Incomplete / Vague prompt detection (e.g. "how much", "spent", "show", "where", "lowest", "what")
    const queryTokens = cleanQuery.split(/\s+/).filter(Boolean);
    const isVagueSingleWord = queryTokens.length === 1 && !concept && !dateRange;
    const isVagueActionPhrase = /^(how much|how many|spent|spending|show me|tell me|where is|what is|find|check|expenses?|income|money)$/i.test(cleanQuery);

    if (isVagueSingleWord || isVagueActionPhrase) {
        if (activeTier3Provider && activeTier3Provider.isDownloaded) {
            try {
                const answer = await activeTier3Provider.generateAdvice(cleanQuery, JSON.stringify({ currencySymbol }));
                return {
                    query: userQuery,
                    intent: 'ADVISORY',
                    tier: 'TIER_3_LOCAL_SLM',
                    executionTimeMs: Date.now() - startTime,
                    answerText: answer,
                    transactions: [],
                    suggestedFollowUps: [
                        `How much did I spend on food this month?`,
                        `Highest expense in past 3 days`,
                        `Total spent this week`,
                    ],
                };
            } catch { /* fallback */ }
        }

        return {
            query: userQuery,
            intent: 'UNKNOWN',
            tier: 'UNKNOWN',
            executionTimeMs: Date.now() - startTime,
            answerText: `🤔 **Your prompt is too ambiguous for basic keyword search.**\n\nBecause no on-device AI model is installed, CleverCash requires specific keywords.\n\n👉 **Option 1: Search with specific terms:**\nAdd a category and timeframe (e.g., *"Food spending this month"* or *"Highest expense in past 3 days"*).\n\n⚡ **Option 2: Install CleverAI Engine below:**\nGet **CleverAI Core** or **CleverAI Max** for full natural language comprehension, typo tolerance, and deep insights offline!`,
            transactions: [],
            isIncompletePrompt: true,
            suggestGemmaDownload: true,
            rewriteSuggestions: [
                'Food spending this month',
                'Highest expense in past 3 days',
                'When did I fill petrol?',
                'Total spent this week',
            ],
            suggestedFollowUps: [
                'Highest expense past 3 days',
                'Food spending this month',
                'What is an IOU?',
            ],
        };
    }

    try {
        const db = await openDatabase();

        // ─────────────────────────────────────────────────────────────────────
        // 1. INTENT: EXTREME_TRANSACTION ("highest expense in past 3 days")
        // ─────────────────────────────────────────────────────────────────────
        if (intent === 'EXTREME_TRANSACTION' && isExtreme) {
            let whereClauses: string[] = [];
            let params: any[] = [];

            // Determine transaction type
            const isIncomeQuery = /\b(income|earned|earnings|deposit|received)\b/i.test(qLower);
            whereClauses.push("t.type = ?");
            params.push(isIncomeQuery ? 'INCOME' : 'EXPENSE');

            // Apply Date Range
            if (dateRange) {
                whereClauses.push("t.date >= ? AND t.date <= ?");
                params.push(dateRange.startDate.toISOString(), dateRange.endDate.toISOString());
            }

            // Apply Semantic Concept or Custom Keyword if provided
            if (concept) {
                const kwConditions = concept.keywords.map(() => "(LOWER(t.title) LIKE ? OR LOWER(t.notes) LIKE ?)").join(' OR ');
                const catConditions = concept.categoryKeywords.map(() => "LOWER(c.name) LIKE ?").join(' OR ');

                whereClauses.push(`((${kwConditions}) OR (${catConditions}))`);
                concept.keywords.forEach(kw => {
                    params.push(`%${kw}%`, `%${kw}%`);
                });
                concept.categoryKeywords.forEach(ck => {
                    params.push(`%${ck}%`);
                });
            }

            const querySql = `
                SELECT t.id, t.amount, t.type, t.account_id, t.category_id, t.title, t.notes, t.date,
                       c.name as category_name, c.icon as category_icon, c.color as category_color,
                       a.name as account_name
                FROM transactions t
                LEFT JOIN categories c ON t.category_id = c.id
                LEFT JOIN accounts a ON t.account_id = a.id
                WHERE ${whereClauses.join(' AND ')}
                ORDER BY t.amount ${extremeMode === 'HIGHEST' ? 'DESC' : 'ASC'}, t.date DESC
                LIMIT 1;
            `;

            const rows = await db.getAllAsync<TransactionWithMeta>(querySql, params);
            const timeElapsed = Date.now() - startTime;

            if (rows.length === 0) {
                const dateMsg = dateRange ? ` in the ${dateRange.label.toLowerCase()}` : '';
                const conceptMsg = concept ? ` for ${concept.label}` : '';
                return {
                    query: userQuery,
                    intent,
                    tier,
                    executionTimeMs: timeElapsed,
                    answerText: `No ${isIncomeQuery ? 'income' : 'expense'} transactions found${dateMsg}${conceptMsg}.`,
                    transactions: [],
                    suggestedFollowUps: [
                        'Show all expenses this month',
                        'When did I go for a haircut?',
                    ],
                };
            }

            const topTx = rows[0];
            const dateStr = formatTxDate(topTx.date);
            const amtStr = `${currencySymbol}${topTx.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            const dateContext = dateRange ? `in the ${dateRange.label.toLowerCase()}` : 'overall';
            const accContext = topTx.account_name ? ` via ${topTx.account_name}` : '';

            const answer = `Your ${extremeMode.toLowerCase()} ${topTx.type.toLowerCase()} ${dateContext} was ${amtStr} for "${topTx.title}" on ${dateStr}${accContext}.`;

            return {
                query: userQuery,
                intent,
                tier,
                executionTimeMs: timeElapsed,
                answerText: answer,
                transactions: rows,
                stats: {
                    totalAmount: topTx.amount,
                    count: 1,
                    dateRangeLabel: dateRange?.label,
                    categoryOrConcept: topTx.category_name || concept?.label,
                },
                suggestedFollowUps: [
                    'How much did I spend this month?',
                    'When was my last salary credited?',
                ],
            };
        }

        // ─────────────────────────────────────────────────────────────────────
        // 2. INTENT: LAST_OCCURRENCE ("when did I go for a haircut?")
        // ─────────────────────────────────────────────────────────────────────
        if (intent === 'LAST_OCCURRENCE') {
            let whereClauses: string[] = [];
            let params: any[] = [];

            if (concept) {
                const kwConditions = concept.keywords.map(() => "(LOWER(t.title) LIKE ? OR LOWER(t.notes) LIKE ?)").join(' OR ');
                const catConditions = concept.categoryKeywords.map(() => "LOWER(c.name) LIKE ?").join(' OR ');
                whereClauses.push(`((${kwConditions}) OR (${catConditions}))`);
                concept.keywords.forEach(kw => {
                    params.push(`%${kw}%`, `%${kw}%`);
                });
                concept.categoryKeywords.forEach(ck => {
                    params.push(`%${ck}%`);
                });
            } else {
                // Extract possible entity/word from query
                const cleanWords = qLower
                    .replace(/\b(when|did|i|go|for|a|an|the|was|my|last|latest|recent|most|time|pay|get|bought|buy|we|expense|expenses|epxense|expence)\b/gi, '')
                    .trim();
                const word = cleanWords || qLower;
                whereClauses.push("(LOWER(t.title) LIKE ? OR LOWER(t.notes) LIKE ? OR LOWER(c.name) LIKE ?)");
                params.push(`%${word}%`, `%${word}%`, `%${word}%`);
            }

            const querySql = `
                SELECT t.id, t.amount, t.type, t.account_id, t.category_id, t.title, t.notes, t.date,
                       c.name as category_name, c.icon as category_icon, c.color as category_color,
                       a.name as account_name
                FROM transactions t
                LEFT JOIN categories c ON t.category_id = c.id
                LEFT JOIN accounts a ON t.account_id = a.id
                WHERE ${whereClauses.join(' AND ')}
                ORDER BY t.date DESC, t.id DESC
                LIMIT 1;
            `;

            const rows = await db.getAllAsync<TransactionWithMeta>(querySql, params);
            const timeElapsed = Date.now() - startTime;

            if (rows.length === 0) {
                return {
                    query: userQuery,
                    intent,
                    tier,
                    executionTimeMs: timeElapsed,
                    answerText: `No transactions found matching "${concept ? concept.keywords[0] : userQuery}".`,
                    transactions: [],
                    suggestedFollowUps: [
                        'Highest expense in past 3 days',
                        'Total spent on food this month',
                    ],
                };
            }

            const latest = rows[0];
            const latestDate = parseTxDate(latest.date);
            const now = new Date();
            const diffDays = Math.floor((now.getTime() - latestDate.getTime()) / (1000 * 60 * 60 * 24));

            let relativeTime = '';
            if (diffDays === 0) relativeTime = ' (Today)';
            else if (diffDays === 1) relativeTime = ' (Yesterday)';
            else if (diffDays > 1) relativeTime = ` (${diffDays} days ago)`;

            const dateStr = formatTxDate(latest.date);
            const amtStr = `${currencySymbol}${latest.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            const accContext = latest.account_name ? ` using ${latest.account_name}` : '';

            const isInc = latest.type === 'INCOME';
            const answer = isInc
                ? `You last received **"${latest.title}"** on **${dateStr}${relativeTime}** for **${amtStr}**${accContext}.`
                : `Your last recorded payment for **"${latest.title}"** was **${amtStr}** on **${dateStr}${relativeTime}**${accContext}.`;

            return {
                query: userQuery,
                intent,
                tier,
                executionTimeMs: timeElapsed,
                answerText: answer,
                transactions: [latest],
                stats: {
                    totalAmount: latest.amount,
                    count: 1,
                    categoryOrConcept: concept?.label || latest.category_name,
                },
                suggestedFollowUps: [
                    `How much did I spend on ${concept?.keywords[0] || 'this'}?`,
                    'Highest expense in past 3 days',
                ],
            };
        }

        // ─────────────────────────────────────────────────────────────────────
        // 3. INTENT: AGGREGATE_SUM / AGGREGATE_COUNT ("how much on food this month", "total income")
        // ─────────────────────────────────────────────────────────────────────
        if (intent === 'AGGREGATE_SUM' || intent === 'AGGREGATE_COUNT' || intent === 'SUMMARY') {
            let whereClauses: string[] = [];
            let params: any[] = [];

            // Default to expenses unless income mentioned
            const isIncome = /\b(income|earned|earnings?|salary|stipend|paycheck|deposits?|credited|cashback|refund)\b/i.test(qLower);
            whereClauses.push("t.type = ?");
            params.push(isIncome ? 'INCOME' : 'EXPENSE');

            // Apply Date Range
            const isAllTimeExplicit = /\b(all time|ever|overall|total|all income|lifetime)\b/i.test(qLower);
            const effectiveDateRange = dateRange || (isAllTimeExplicit ? null : {
                startDate: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
                endDate: new Date(),
                label: 'This month',
            });

            if (effectiveDateRange) {
                whereClauses.push("t.date >= ? AND t.date <= ?");
                params.push(effectiveDateRange.startDate.toISOString(), effectiveDateRange.endDate.toISOString());
            }

            // Apply Semantic Concept (only if not generic income concept)
            if (concept && concept.id !== 'salary_income') {
                const kwConditions = concept.keywords.map(() => "(LOWER(t.title) LIKE ? OR LOWER(t.notes) LIKE ?)").join(' OR ');
                const catConditions = concept.categoryKeywords.map(() => "LOWER(c.name) LIKE ?").join(' OR ');
                whereClauses.push(`((${kwConditions}) OR (${catConditions}))`);
                concept.keywords.forEach(kw => {
                    params.push(`%${kw}%`, `%${kw}%`);
                });
                concept.categoryKeywords.forEach(ck => {
                    params.push(`%${ck}%`);
                });
            } else if (!concept) {
                // Fallback for custom categories or merchants (e.g. "spent on starbucks", "on gym")
                const subjectMatch = qLower.match(/(?:spent on|spending on|paid for|spent for|on|for)\s+([a-z0-9&'-]+)/i);
                const targetWord = subjectMatch ? subjectMatch[1].trim() : null;
                const isStopWord = targetWord && /^(?:the|a|an|this|that|last|past|my|all|me|in|it|them|us|any)$/i.test(targetWord);

                if (targetWord && !isStopWord && !effectiveDateRange?.label.toLowerCase().includes(targetWord)) {
                    whereClauses.push("(LOWER(t.title) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(t.notes) LIKE ?)");
                    params.push(`%${targetWord}%`, `%${targetWord}%`, `%${targetWord}%`);
                }
            }

            const aggregateSql = `
                SELECT COUNT(t.id) as tx_count,
                       COALESCE(SUM(t.amount), 0) as total_amount,
                       COALESCE(AVG(t.amount), 0) as avg_amount
                FROM transactions t
                LEFT JOIN categories c ON t.category_id = c.id
                WHERE ${whereClauses.join(' AND ')};
            `;

            interface AggregateRow {
                tx_count: number;
                total_amount: number;
                avg_amount: number;
            }

            const aggResult = await db.getAllAsync<AggregateRow>(aggregateSql, params);
            const agg = aggResult[0] || { tx_count: 0, total_amount: 0, avg_amount: 0 };

            // Fetch transactions for context (up to 15)
            const listSql = `
                SELECT t.id, t.amount, t.type, t.account_id, t.category_id, t.title, t.notes, t.date,
                       c.name as category_name, c.icon as category_icon, c.color as category_color,
                       a.name as account_name
                FROM transactions t
                LEFT JOIN categories c ON t.category_id = c.id
                LEFT JOIN accounts a ON t.account_id = a.id
                WHERE ${whereClauses.join(' AND ')}
                ORDER BY t.date DESC, t.amount DESC
                LIMIT 15;
            `;

            const rows = await db.getAllAsync<TransactionWithMeta>(listSql, params);
            const timeElapsed = Date.now() - startTime;

            if (agg.tx_count === 0) {
                const targetText = concept ? ` on ${concept.label}` : (isIncome ? ' in income' : '');
                const timeText = effectiveDateRange ? ` in ${effectiveDateRange.label.toLowerCase()}` : '';
                return {
                    query: userQuery,
                    intent,
                    tier,
                    executionTimeMs: timeElapsed,
                    answerText: `No transactions found${targetText}${timeText}.`,
                    transactions: [],
                    suggestedFollowUps: [
                        'Highest expense in past 3 days',
                        'When did I go for a haircut?',
                    ],
                };
            }

            const totalFormatted = `${currencySymbol}${agg.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            const avgFormatted = `${currencySymbol}${agg.avg_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            const conceptText = concept && concept.id !== 'salary_income' ? ` on ${concept.label}` : '';
            const timeRangeText = effectiveDateRange ? effectiveDateRange.label.toLowerCase() : 'all recorded entries';

            let answer = '';
            if (isIncome) {
                if (agg.tx_count === 1) {
                    answer = `You received a total of **${totalFormatted}** in income for ${timeRangeText} across 1 recorded deposit.`;
                } else {
                    answer = `You received a total of **${totalFormatted}** in income across **${agg.tx_count} deposits** for ${timeRangeText}, averaging **${avgFormatted}** per credit.`;
                }
            } else {
                if (intent === 'AGGREGATE_COUNT') {
                    answer = `You had **${agg.tx_count}** expense transactions${conceptText} in ${timeRangeText}, totaling **${totalFormatted}**.`;
                } else {
                    if (agg.tx_count === 1) {
                        answer = `You spent a total of **${totalFormatted}**${conceptText} in ${timeRangeText} across 1 transaction.`;
                    } else {
                        answer = `You spent a total of **${totalFormatted}**${conceptText} across **${agg.tx_count} transactions** in ${timeRangeText}, averaging **${avgFormatted}** per transaction.`;
                    }
                }
            }

            return {
                query: userQuery,
                intent,
                tier,
                executionTimeMs: timeElapsed,
                answerText: answer,
                transactions: rows,
                stats: {
                    totalAmount: agg.total_amount,
                    count: agg.tx_count,
                    averageAmount: agg.avg_amount,
                    dateRangeLabel: effectiveDateRange?.label || 'All Time',
                    categoryOrConcept: isIncome ? 'Income & Earnings' : concept?.label,
                },
                suggestedFollowUps: isIncome ? [
                    'Show expenses this month',
                    'What is my liquid balance?',
                    'Highest expense in past 3 days',
                ] : [
                    'Highest expense in past 3 days',
                    'Total income this month',
                ],
            };
        }

        // ─────────────────────────────────────────────────────────────────────
        // 4. FALLBACK / GENERAL LIST TRANSACTIONS
        // ─────────────────────────────────────────────────────────────────────
        let whereClauses: string[] = ['1=1'];
        let params: any[] = [];

        // Check for income in fallback
        const isIncomeFallback = /\b(income|earned|earnings?|salary|deposits?|credits?)\b/i.test(qLower);
        if (isIncomeFallback) {
            whereClauses.push("t.type = 'INCOME'");
        }

        // Check for min amount: "above 5000" / "over 2000"
        const minAmountMatch = qLower.match(/(?:above|over|more than|greater than)\s+(\d+)/i);
        if (minAmountMatch) {
            const minAmt = parseFloat(minAmountMatch[1]);
            whereClauses.push("t.amount >= ?");
            params.push(minAmt);
        }

        // Check for max amount: "under 500" / "below 1000"
        const maxAmountMatch = qLower.match(/(?:under|below|less than)\s+(\d+)/i);
        if (maxAmountMatch) {
            const maxAmt = parseFloat(maxAmountMatch[1]);
            whereClauses.push("t.amount <= ?");
            params.push(maxAmt);
        }

        if (dateRange) {
            whereClauses.push("t.date >= ? AND t.date <= ?");
            params.push(dateRange.startDate.toISOString(), dateRange.endDate.toISOString());
        }

        if (concept) {
            const kwConditions = concept.keywords.map(() => "(LOWER(t.title) LIKE ? OR LOWER(t.notes) LIKE ?)").join(' OR ');
            const catConditions = concept.categoryKeywords.map(() => "LOWER(c.name) LIKE ?").join(' OR ');
            whereClauses.push(`((${kwConditions}) OR (${catConditions}))`);
            concept.keywords.forEach(kw => {
                params.push(`%${kw}%`, `%${kw}%`);
            });
            concept.categoryKeywords.forEach(ck => {
                params.push(`%${ck}%`);
            });
        }

        const fallbackSql = `
            SELECT t.id, t.amount, t.type, t.account_id, t.category_id, t.title, t.notes, t.date,
                   c.name as category_name, c.icon as category_icon, c.color as category_color,
                   a.name as account_name
            FROM transactions t
            LEFT JOIN categories c ON t.category_id = c.id
            LEFT JOIN accounts a ON t.account_id = a.id
            WHERE ${whereClauses.join(' AND ')}
            ORDER BY t.date DESC, t.id DESC
            LIMIT 15;
        `;

        const rows = await db.getAllAsync<TransactionWithMeta>(fallbackSql, params);
        const timeElapsed = Date.now() - startTime;

        if (rows.length === 0) {
            // If on-device model is downloaded, use local SLM reasoning to synthesize helpful guidance
            if (activeTier3Provider && activeTier3Provider.isDownloaded) {
                try {
                    const answer = await activeTier3Provider.generateAdvice(cleanQuery, JSON.stringify({ currencySymbol }));
                    return {
                        query: userQuery,
                        intent: 'ADVISORY',
                        tier: 'TIER_3_LOCAL_SLM',
                        executionTimeMs: timeElapsed,
                        answerText: answer,
                        transactions: [],
                        suggestedFollowUps: [
                            'Highest expense in past 3 days',
                            'Food spending this month',
                            'What is an IOU?',
                        ],
                    };
                } catch { /* fallback */ }
            }

            const targetDesc = concept ? ` for **${concept.label}**` : '';
            const dateDesc = dateRange ? ` in **${dateRange.label.toLowerCase()}**` : '';
            return {
                query: userQuery,
                intent: 'LIST_TRANSACTIONS',
                tier: concept ? 'TIER_2_SEMANTIC' : 'TIER_1_SQL',
                executionTimeMs: timeElapsed,
                answerText: `🔍 **No matching transactions found${targetDesc}${dateDesc}.**\n\nThere are no recorded transactions matching those criteria in your ledger.`,
                transactions: [],
                suggestedFollowUps: [
                    'Highest expense in past 3 days',
                    'Total expenses this month',
                ],
            };
        }

        const totalSum = rows.reduce((acc, curr) => acc + curr.amount, 0);
        const totalFormatted = `${currencySymbol}${totalSum.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

        const typeLabel = isIncomeFallback ? 'income' : 'matching';
        const answerText = rows.length === 1
            ? `Found 1 ${typeLabel} transaction totaling **${totalFormatted}**:`
            : `Found ${rows.length} ${typeLabel} transactions totaling **${totalFormatted}**:`;

        return {
            query: userQuery,
            intent: 'LIST_TRANSACTIONS',
            tier: concept ? 'TIER_2_SEMANTIC' : 'TIER_1_SQL',
            executionTimeMs: timeElapsed,
            answerText,
            transactions: rows,
            stats: {
                totalAmount: totalSum,
                count: rows.length,
            },
            suggestedFollowUps: [
                'Highest expense in past 3 days',
                'When did I go for a haircut?',
            ],
        };
    } catch (e: any) {
        console.warn('CleverQuery error:', e);
        return {
            query: userQuery,
            intent: 'UNKNOWN',
            tier: 'UNKNOWN',
            executionTimeMs: Date.now() - startTime,
            answerText: `Could not process query: ${e.message || 'Unknown database error'}`,
            transactions: [],
        };
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC DISPATCHER: ENRICHED WITH ON-DEVICE CLEVERAI ENGINE OR BASIC FALLBACK
// ─────────────────────────────────────────────────────────────────────────────
export const executeCleverQuery = async (
    userQuery: string,
    currencySymbol: string = '₹',
    history?: ChatHistoryItem[]
): Promise<CleverQueryResult> => {
    const rawResult = await executeCleverQueryInternal(userQuery, currencySymbol, history);

    const isAiInstalled = Boolean(activeTier3Provider && activeTier3Provider.isDownloaded);
    const aiModelName = activeTier3Provider?.modelName || 'CleverAI Core';

    if (isAiInstalled) {
        let answer = rawResult.answerText;
        // Prepend AI engine signature if it's an analytical or informational response without an existing icon
        if (
            !answer.startsWith('⚡') &&
            !answer.startsWith('💡') &&
            !answer.startsWith('🧠') &&
            !answer.startsWith('🤝') &&
            !answer.startsWith('👋') &&
            !answer.startsWith('⚖️') &&
            !rawResult.draftTransaction &&
            !rawResult.draftDelete &&
            !rawResult.draftUpdate &&
            !rawResult.aiTransactionsList
        ) {
            answer = `⚡ **${aiModelName} Financial Intelligence:**\n\n${answer}`;
        }

        return {
            ...rawResult,
            tier: 'TIER_3_LOCAL_SLM',
            aiModelName,
            isFallbackWithoutAi: false,
            suggestGemmaDownload: false,
            answerText: answer,
        };
    } else {
        // Basic offline rule mode without an on-device AI model:
        // Set isFallbackWithoutAi = true and suggestGemmaDownload = true so UI informs the user,
        // and appends a clear disclaimer to manage expectations regarding accuracy.
        let answer = rawResult.answerText;
        if (
            !rawResult.draftTransaction &&
            !rawResult.draftDelete &&
            !rawResult.draftUpdate &&
            !rawResult.aiTransactionsList &&
            rawResult.intent !== 'FAQ_GUIDANCE' &&
            !answer.includes('Basic Rule Mode') &&
            !answer.includes('CleverAI Engine below')
        ) {
            answer = `${answer}\n\n> ⚠️ *Processed in Basic Rule Mode without an on-device AI model. Accuracy may be limited.*`;
        }

        return {
            ...rawResult,
            tier: rawResult.tier === 'TIER_3_LOCAL_SLM' ? 'TIER_2_SEMANTIC' : rawResult.tier,
            aiModelName: undefined,
            isFallbackWithoutAi: true,
            suggestGemmaDownload: true,
            answerText: answer,
        };
    }
};
