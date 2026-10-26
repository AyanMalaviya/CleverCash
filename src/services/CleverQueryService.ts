// src/services/CleverQueryService.ts
import { openDatabase } from '../database/db';
import { parseTxDate } from '../database/services';
import { formatTxDate } from '../utils/dateUtils';
import { Category } from '../types/database';

export type QueryTier = 'TIER_1_SQL' | 'TIER_2_SEMANTIC' | 'TIER_3_LOCAL_SLM' | 'UNKNOWN';

export type QueryIntent =
    | 'EXTREME_TRANSACTION' // highest, lowest, biggest, most expensive, cheapest
    | 'LAST_OCCURRENCE'     // when did I..., last time I..., date of...
    | 'AGGREGATE_SUM'       // how much did I spend, total for..., my expenses on...
    | 'AGGREGATE_COUNT'     // how many times did I..., count of...
    | 'LIST_TRANSACTIONS'   // show me, list all, find transactions over/under...
    | 'SUMMARY'             // summary of..., how am I doing...
    | 'ADVISORY'            // tips, advice (Tier 3)
    | 'UNKNOWN';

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
}

export interface CleverQueryResult {
    query: string;
    intent: QueryIntent;
    tier: QueryTier;
    executionTimeMs: number;
    answerText: string;
    transactions: TransactionWithMeta[];
    stats?: {
        totalAmount?: number;
        count?: number;
        averageAmount?: number;
        dateRangeLabel?: string;
        categoryOrConcept?: string;
    };
    suggestedFollowUps?: string[];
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
// TIER 3 ARCHITECTURE STUB / INTERFACE
// ─────────────────────────────────────────────────────────────────────────────
export interface Tier3LocalSLMProvider {
    readonly isAvailable: boolean;
    readonly isDownloaded: boolean;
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

// ─────────────────────────────────────────────────────────────────────────────
// MAIN DISPATCHER: EXECUTE NATURAL LANGUAGE QUERY
// ─────────────────────────────────────────────────────────────────────────────
export const executeCleverQuery = async (
    userQuery: string,
    currencySymbol: string = '₹'
): Promise<CleverQueryResult> => {
    const startTime = Date.now();
    const cleanQuery = (userQuery || '').trim();
    const qLower = cleanQuery.toLowerCase();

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

    // Check for Tier 3 Advisory Questions (saving tips, investment advice)
    if (/\b(how to save|tips? to save|financial advice|should i invest|plan my budget|advise me)\b/i.test(qLower)) {
        if (activeTier3Provider && activeTier3Provider.isDownloaded) {
            try {
                const answer = await activeTier3Provider.generateAdvice(cleanQuery, '{}');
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
            answerText: '💡 Generative financial advice and custom savings plans will be powered by our optional Local SLM AI pack (Tier 3). For now, you can ask any query about your actual spending, dates, categories, and highest/lowest transactions!',
            transactions: [],
            suggestedFollowUps: [
                'Highest expense in past 3 days',
                'When did I go for a haircut?',
                'How much did I spend on food this month?',
            ],
        };
    }

    const dateRange = parseNaturalDateRange(qLower);
    const concept = findMatchingConcept(qLower);

    // Identify Intent
    let intent: QueryIntent = 'UNKNOWN';
    let isExtreme = false;
    let extremeMode: 'HIGHEST' | 'LOWEST' = 'HIGHEST';

    if (/\b(highest|biggest|most expensive|maximum|max|largest)\b/i.test(qLower)) {
        intent = 'EXTREME_TRANSACTION';
        isExtreme = true;
        extremeMode = 'HIGHEST';
    } else if (/\b(lowest|cheapest|least|minimum|min|smallest)\b/i.test(qLower)) {
        intent = 'EXTREME_TRANSACTION';
        isExtreme = true;
        extremeMode = 'LOWEST';
    } else if (/\b(when did i|when was the last|when was my last|last time i|when did we|last haircut|last salary|when was|when did)\b/i.test(qLower)) {
        intent = 'LAST_OCCURRENCE';
    } else if (/\b(how much did i (spend|pay)|how much have i spent|total (spent|expenses?|money)|total on|my spending on|how much on)\b/i.test(qLower)) {
        intent = 'AGGREGATE_SUM';
    } else if (/\b(how many times|how often|number of times|count of)\b/i.test(qLower)) {
        intent = 'AGGREGATE_COUNT';
    } else if (/\b(summary|overview|status)\b/i.test(qLower)) {
        intent = 'SUMMARY';
    } else if (/\b(show|list|find|get)\b/i.test(qLower) || /\b(above|over|more than|greater than|below|under)\s+\d+/i.test(qLower)) {
        intent = 'LIST_TRANSACTIONS';
    } else if (concept) {
        // If concept like haircut or petrol is asked directly (e.g. "haircut" or "petrol")
        intent = 'LAST_OCCURRENCE';
    } else if (dateRange) {
        intent = 'AGGREGATE_SUM';
    }

    const tier: QueryTier = concept ? 'TIER_2_SEMANTIC' : 'TIER_1_SQL';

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
                    .replace(/\b(when|did|i|go|for|a|an|the|was|my|last|time|pay|get|bought|buy|we)\b/gi, '')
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
                LIMIT 5;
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

            const answer = `You last paid for "${latest.title}" on ${dateStr}${relativeTime} for ${amtStr}${accContext}.`;

            return {
                query: userQuery,
                intent,
                tier,
                executionTimeMs: timeElapsed,
                answerText: answer,
                transactions: rows,
                stats: {
                    totalAmount: latest.amount,
                    count: rows.length,
                    categoryOrConcept: concept?.label || latest.category_name,
                },
                suggestedFollowUps: [
                    `How much did I spend on ${concept?.keywords[0] || 'this'}?`,
                    'Highest expense in past 3 days',
                ],
            };
        }

        // ─────────────────────────────────────────────────────────────────────
        // 3. INTENT: AGGREGATE_SUM / AGGREGATE_COUNT ("how much on food this month")
        // ─────────────────────────────────────────────────────────────────────
        if (intent === 'AGGREGATE_SUM' || intent === 'AGGREGATE_COUNT' || intent === 'SUMMARY') {
            let whereClauses: string[] = [];
            let params: any[] = [];

            // Default to expenses unless income mentioned
            const isIncome = /\b(income|earned|salary|cashback|refund)\b/i.test(qLower);
            whereClauses.push("t.type = ?");
            params.push(isIncome ? 'INCOME' : 'EXPENSE');

            // Apply Date Range
            const effectiveDateRange = dateRange || {
                startDate: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
                endDate: new Date(),
                label: 'This month',
            };

            whereClauses.push("t.date >= ? AND t.date <= ?");
            params.push(effectiveDateRange.startDate.toISOString(), effectiveDateRange.endDate.toISOString());

            // Apply Semantic Concept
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

            // Fetch top 5 transactions for context
            const listSql = `
                SELECT t.id, t.amount, t.type, t.account_id, t.category_id, t.title, t.notes, t.date,
                       c.name as category_name, c.icon as category_icon, c.color as category_color,
                       a.name as account_name
                FROM transactions t
                LEFT JOIN categories c ON t.category_id = c.id
                LEFT JOIN accounts a ON t.account_id = a.id
                WHERE ${whereClauses.join(' AND ')}
                ORDER BY t.date DESC, t.amount DESC
                LIMIT 5;
            `;

            const rows = await db.getAllAsync<TransactionWithMeta>(listSql, params);
            const timeElapsed = Date.now() - startTime;

            if (agg.tx_count === 0) {
                const targetText = concept ? ` on ${concept.label}` : '';
                return {
                    query: userQuery,
                    intent,
                    tier,
                    executionTimeMs: timeElapsed,
                    answerText: `No transactions found${targetText} in ${effectiveDateRange.label.toLowerCase()}.`,
                    transactions: [],
                    suggestedFollowUps: [
                        'Highest expense in past 3 days',
                        'When did I go for a haircut?',
                    ],
                };
            }

            const totalFormatted = `${currencySymbol}${agg.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            const avgFormatted = `${currencySymbol}${agg.avg_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            const conceptText = concept ? ` on ${concept.label}` : '';

            let answer = '';
            if (intent === 'AGGREGATE_COUNT') {
                answer = `You had ${agg.tx_count} ${isIncome ? 'income' : 'expense'} transactions${conceptText} in ${effectiveDateRange.label.toLowerCase()}, totaling ${totalFormatted}.`;
            } else {
                answer = `You spent a total of ${totalFormatted}${conceptText} across ${agg.tx_count} transactions in ${effectiveDateRange.label.toLowerCase()} (average ${avgFormatted} per transaction).`;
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
                    dateRangeLabel: effectiveDateRange.label,
                    categoryOrConcept: concept?.label,
                },
                suggestedFollowUps: [
                    'Highest expense in past 3 days',
                    'When did I go for a haircut?',
                ],
            };
        }

        // ─────────────────────────────────────────────────────────────────────
        // 4. FALLBACK / GENERAL LIST TRANSACTIONS
        // ─────────────────────────────────────────────────────────────────────
        let whereClauses: string[] = ['1=1'];
        let params: any[] = [];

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
            whereClauses.push(`(${kwConditions})`);
            concept.keywords.forEach(kw => {
                params.push(`%${kw}%`, `%${kw}%`);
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
            LIMIT 10;
        `;

        const rows = await db.getAllAsync<TransactionWithMeta>(fallbackSql, params);
        const timeElapsed = Date.now() - startTime;

        if (rows.length === 0) {
            return {
                query: userQuery,
                intent: 'LIST_TRANSACTIONS',
                tier: 'TIER_1_SQL',
                executionTimeMs: timeElapsed,
                answerText: `No transactions matched your query "${userQuery}". Try asking about specific categories, dates, or amounts.`,
                transactions: [],
                suggestedFollowUps: [
                    'Highest expense in past 3 days',
                    'When did I go for a haircut?',
                    'Total spent on food this month',
                ],
            };
        }

        const totalSum = rows.reduce((acc, curr) => acc + curr.amount, 0);
        const totalFormatted = `${currencySymbol}${totalSum.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

        return {
            query: userQuery,
            intent: 'LIST_TRANSACTIONS',
            tier: concept ? 'TIER_2_SEMANTIC' : 'TIER_1_SQL',
            executionTimeMs: timeElapsed,
            answerText: `Found ${rows.length} matching transactions totaling ${totalFormatted}:`,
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

/**
 * Predicts the best matching category for a transaction title/merchant name
 * using the Tier 2 Semantic Concept Taxonomy.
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

    // 2. Find matching semantic concept from Tier 2 taxonomy
    const concept = findMatchingConcept(cleanTitle);
    if (!concept) return null;

    // 3. Match concept's categoryKeywords against actual available categories
    for (const catKw of concept.categoryKeywords) {
        const found = categories.find(c => {
            const cName = c.name.toLowerCase();
            return cName === catKw || cName.includes(catKw) || catKw.includes(cName);
        });
        if (found) return found;
    }

    return null;
};
