// src/utils/categoryPredictor.ts
import { Category } from '../types/database';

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
        label: 'Entertainment & Subscriptions',
        keywords: [
            'netflix', 'prime video', 'amazon prime', 'hotstar', 'disney', 'disney+',
            'hulu', 'crunchyroll', 'apple tv', 'hbo', 'max', 'ott', 'streaming',
            'youtube', 'yt', 'yt premium', 'youtube premium', 'youtube music',
            'yt subscription', 'yt subscriptions', 'youtube subscription', 'youtube subscriptions',
            'cloud gaming', 'cloud game', 'gaming', 'game', 'games', 'geforce now', 'steam',
            'playstation', 'ps plus', 'psn', 'xbox', 'game pass', 'gamepass', 'xbox game pass',
            'nintendo', 'epic games', 'riot games', 'blizzard', 'battlenet', 'ubisoft',
            'twitch', 'discord', 'discord nitro',
            'spotify', 'apple music', 'amazon music', 'gaana', 'wynk', 'jiosaavn', 'audible', 'podcast',
            'subscription', 'subscriptions', 'sub', 'subs', 'membership', 'patreon',
            'movie', 'movies', 'cinema', 'theatre', 'theater', 'pvr', 'inox', 'cinepolis', 'bookmyshow',
            'film', 'films', 'concert', 'event', 'amusement', 'amusement park', 'standup', 'comedy',
        ],
        categoryKeywords: [
            'entertainment', 'entertainment & subscriptions', 'movies', 'subscriptions',
            'subscription', 'gaming', 'games', 'media', 'streaming',
        ],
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

export function levenshteinDistance(s1: string, s2: string): number {
    const a = s1.toLowerCase();
    const b = s2.toLowerCase();
    const costs: number[] = [];
    for (let i = 0; i <= a.length; i++) {
        let lastValue = i;
        for (let j = 0; j <= b.length; j++) {
            if (i === 0) {
                costs[j] = j;
            } else if (j > 0) {
                let newValue = costs[j - 1];
                if (a.charAt(i - 1) !== b.charAt(j - 1)) {
                    newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
                }
                costs[j - 1] = lastValue;
                lastValue = newValue;
            }
        }
        if (i > 0) costs[b.length] = lastValue;
    }
    return costs[b.length];
}

export function stringSimilarity(s1: string, s2: string): number {
    const longer = s1.length > s2.length ? s1 : s2;
    const shorter = s1.length > s2.length ? s2 : s1;
    if (longer.length === 0) return 1.0;
    const dist = levenshteinDistance(longer, shorter);
    return (longer.length - dist) / longer.length;
}

export interface DomainKnowledgeItem {
    domain: string;
    canonicalCategory: string;
    categoryAliases: string[];
    entities: string[];
}

export const WORLD_KNOWLEDGE_DOMAINS: DomainKnowledgeItem[] = [
    {
        domain: 'HEALTH_MEDICAL',
        canonicalCategory: 'Health & Medical',
        categoryAliases: ['health & medical', 'health', 'medical', 'pharmacy', 'medicine', 'healthcare', 'doctor', 'clinic', 'hospital', 'personal care'],
        entities: [
            'tata 1mg', '1mg', 'apollo pharmacy', 'apollo', 'pharmeasy', 'netmeds', 'medplus',
            'practo', 'doctor', 'clinic', 'hospital', 'medicine', 'medicines', 'tablets',
            'paracetamol', 'crocin', 'diagnostic', 'diagnostics', 'lab test', 'blood test',
            'health checkup', 'dentist', 'dental', 'optician', 'lenskart', 'spectacles',
            'syrup', 'prescription', 'pharma', 'dermatologist', 'physiotherapy',
        ],
    },
    {
        domain: 'FITNESS_WELLNESS',
        canonicalCategory: 'Fitness & Wellness',
        categoryAliases: ['fitness & wellness', 'fitness', 'wellness', 'gym', 'sports', 'supplements', 'health & medical', 'health', 'personal care'],
        entities: [
            'muscleblaze', 'mb', 'whey protein', 'whey', 'protein powder', 'protein', 'creatine',
            'bcaa', 'pre-workout', 'preworkout', 'myprotein', 'optimum nutrition', 'on whey',
            'asitis', 'as-it-is', 'gnc', 'cult fit', 'cult.fit', 'cult', "gold's gym", 'gym',
            'decathlon', 'dumbbells', 'workout', 'supplements', 'sports', 'badminton',
            'swimming', 'yoga', 'pilates', 'crossfit', 'fitness band', 'treadmill',
        ],
    },
    {
        domain: 'ENTERTAINMENT',
        canonicalCategory: 'Entertainment',
        categoryAliases: ['entertainment', 'entertainment & subscriptions', 'movies', 'subscriptions', 'gaming', 'games', 'media', 'streaming'],
        entities: [
            'entertainment', 'youtube premium', 'youtube music', 'yt premium', 'yt subscription',
            'youtube subscriptions', 'youtube subscription', 'youtube', 'yt', 'netflix', 'prime video',
            'amazon prime', 'hotstar', 'disney+', 'disney', 'hulu', 'sony liv', 'sonyliv', 'zee5',
            'apple tv', 'spotify', 'apple music', 'amazon music', 'cloud gaming', 'geforce now',
            'steam', 'playstation', 'ps plus', 'psn', 'ps5', 'xbox game pass', 'game pass', 'gamepass',
            'xbox', 'nintendo', 'epic games', 'riot games', 'twitch', 'discord nitro', 'discord',
            'movie', 'movies', 'cinema', 'theatre', 'theater', 'pvr', 'inox', 'cinepolis', 'bookmyshow',
            'concert', 'event', 'amusement park', 'standup comedy', 'standup', 'audible', 'podcast',
            'patreon', 'subscriptions', 'subscription', 'gaming', 'games',
        ],
    },
    {
        domain: 'FOOD_DINING',
        canonicalCategory: 'Food & Dining',
        categoryAliases: ['food & dining', 'food', 'dining', 'restaurant', 'cafe', 'takeaway', 'fast food', 'groceries'],
        entities: [
            'zomato', 'swiggy', 'eatclub', 'mcdonalds', 'mcd', 'kfc', 'dominos', 'pizza hut',
            'burger king', 'subway', 'starbucks', 'cafe coffee day', 'ccd', 'haldiram',
            'bikanervala', 'barbeque nation', 'restaurant', 'cafe', 'dinner', 'lunch',
            'breakfast', 'snacks', 'biryani', 'pizza', 'burger', 'coffee', 'tea', 'chai', 'food',
        ],
    },
    {
        domain: 'GROCERIES',
        canonicalCategory: 'Groceries',
        categoryAliases: ['groceries', 'grocery', 'supermarket', 'food & dining', 'daily needs', 'shopping'],
        entities: [
            'blinkit', 'zepto', 'instamart', 'bigbasket', 'bbnow', 'dmart', 'supermarket',
            'grocery', 'groceries', 'milk', 'bread', 'eggs', 'vegetables', 'fruits',
            'provisions', 'ration', 'spices', 'dal', 'rice', 'oil',
        ],
    },
    {
        domain: 'TRANSPORTATION',
        canonicalCategory: 'Transportation',
        categoryAliases: ['transportation', 'fuel', 'travel', 'commute', 'transit', 'vehicle', 'auto', 'cab'],
        entities: [
            'uber', 'ola', 'rapido', 'petrol', 'fuel', 'diesel', 'cng', 'shell', 'indianoil',
            'indian oil', 'bpcl', 'hpcl', 'metro', 'irctc', 'train', 'bus', 'auto', 'cab',
            'taxi', 'flight', 'indigo', 'air india', 'toll', 'fastag', 'parking',
        ],
    },
    {
        domain: 'SHOPPING',
        canonicalCategory: 'Shopping',
        categoryAliases: ['shopping', 'clothing', 'electronics', 'fashion', 'lifestyle', 'beauty', 'personal care'],
        entities: [
            'amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'purplle', 'zara',
            'h&m', 'uniqlo', 'trends', 'westside', 'pantaloons', 'shoes', 'clothes',
            'clothing', 'electronics', 'gadgets', 'cosmetics', 'makeup', 'skincare',
        ],
    },
    {
        domain: 'BILLS_UTILITIES',
        canonicalCategory: 'Bills & Utilities',
        categoryAliases: ['bills & utilities', 'utilities', 'bills', 'recharge', 'electricity', 'mobile', 'internet'],
        entities: [
            'jio', 'airtel', 'vi', 'vodafone', 'bsnl', 'electricity', 'power', 'bescom',
            'water', 'gas', 'cylinder', 'indane', 'bharat gas', 'hp gas', 'wifi',
            'broadband', 'act fibernet', 'airtel fiber', 'dth', 'tata play', 'maintenance',
        ],
    },
    {
        domain: 'SALARY_INCOME',
        canonicalCategory: 'Salary',
        categoryAliases: ['salary', 'income', 'earnings', 'deposits', 'freelance', 'investments'],
        entities: [
            'salary', 'paycheck', 'bonus', 'freelance', 'stipend', 'cashback', 'dividend',
            'interest', 'refund', 'deposit', 'credit', 'credited', 'inflow',
        ],
    },
];

export interface ResolvedDomainCategory {
    domain: string;
    canonicalCategory: string;
    matchedEntity: string | null;
    matchedCategory: Category | null;
    confidence: number;
}

const QUERY_STOPWORDS = new Set([
    'past', 'last', 'this', 'that', 'total', 'all', 'time', 'days', 'day', 'date',
    'month', 'months', 'week', 'weeks', 'year', 'years', 'spend', 'spent', 'spending',
    'expense', 'expenses', 'cost', 'costs', 'money', 'much', 'show', 'list', 'give',
    'from', 'with', 'about', 'over', 'into', 'what', 'where', 'when', 'which', 'here',
    'there', 'some', 'more', 'less', 'than', 'tell', 'display', 'check', 'every',
    'recent', 'highest', 'lowest', 'biggest', 'cheapest', 'smallest', 'most', 'least',
]);

export function resolveDomainAndCategory(
    inputQuery: string,
    categories: Category[]
): ResolvedDomainCategory {
    if (!inputQuery || !inputQuery.trim()) {
        return {
            domain: 'GENERAL',
            canonicalCategory: 'Expenses',
            matchedEntity: null,
            matchedCategory: null,
            confidence: 0,
        };
    }

    const q = inputQuery.toLowerCase().trim();
    const tokens = q.split(/[\s,./\\#@!?;:'"()+-]+/).filter((t) => t.length > 1);

    const isGeneralExpensesQuery =
        /\b(?:total|all|overall|my)?\s*(?:expenses?|spending|spent|outflows?|costs?)\b/i.test(q) &&
        !categories.some((c) => new RegExp(`\\b${c.name.toLowerCase().replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i').test(q));

    let bestDomain: DomainKnowledgeItem | null = null;
    let bestMatchEntity: string | null = null;
    let bestScore = 0;

    // STEP 1: Exact whole-word / phrase match (Highest Priority)
    for (const d of WORLD_KNOWLEDGE_DOMAINS) {
        for (const entity of d.entities) {
            const isMatch = entity.length <= 3
                ? new RegExp(`\\b${entity}\\b`, 'i').test(q)
                : q.includes(entity);

            if (isMatch) {
                const score = 1.0 + (entity.length / 20);
                if (score > bestScore) {
                    bestScore = score;
                    bestDomain = d;
                    bestMatchEntity = entity;
                }
            }
        }
    }

    // STEP 2: Fuzzy typo tolerance matching
    if (bestScore === 0 && !isGeneralExpensesQuery) {
        for (const d of WORLD_KNOWLEDGE_DOMAINS) {
            for (const token of tokens) {
                if (token.length < 5 || QUERY_STOPWORDS.has(token)) continue;
                for (const entity of d.entities) {
                    const entityWords = entity.split(' ');
                    for (const ew of entityWords) {
                        if (ew.length < 5 || QUERY_STOPWORDS.has(ew)) continue;
                        const sim = stringSimilarity(token, ew);
                        if (sim >= 0.8 && sim > bestScore) {
                            bestScore = sim;
                            bestDomain = d;
                            bestMatchEntity = entity;
                        }
                    }
                }
            }
        }
    }

    // STEP 3: Map domain to user's actual SQLite categories table
    let matchedCategory: Category | null = null;
    if (bestDomain && categories && categories.length > 0) {
        for (const alias of bestDomain.categoryAliases) {
            const found = categories.find((c) => {
                const cName = c.name.toLowerCase();
                return cName === alias || cName.includes(alias) || alias.includes(cName);
            });
            if (found) {
                matchedCategory = found;
                break;
            }
        }
    }

    // Direct category name in query or category typo if not found
    if (!matchedCategory && categories && categories.length > 0) {
        for (const cat of categories) {
            const cName = cat.name.toLowerCase();
            if (new RegExp(`\\b${cName}\\b`, 'i').test(q)) {
                matchedCategory = cat;
                break;
            }
            if (!isGeneralExpensesQuery) {
                for (const token of tokens) {
                    if (token.length >= 5 && !QUERY_STOPWORDS.has(token) && stringSimilarity(token, cName) >= 0.8) {
                        matchedCategory = cat;
                        break;
                    }
                }
            }
            if (matchedCategory) break;
        }
    }

    if (isGeneralExpensesQuery && bestScore < 1.0 && !matchedCategory) {
        return {
            domain: 'GENERAL',
            canonicalCategory: 'Expenses',
            matchedEntity: null,
            matchedCategory: null,
            confidence: 0,
        };
    }

    return {
        domain: bestDomain?.domain || 'GENERAL',
        canonicalCategory: bestDomain?.canonicalCategory || 'Expenses',
        matchedEntity: bestMatchEntity,
        matchedCategory,
        confidence: bestScore,
    };
}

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

/**
 * Predicts the best matching category for a transaction title/merchant name
 * using world knowledge brand resolution, typo tolerance, and live SQLite category mapping.
 */
export const predictCategoryForTitle = (
    title: string,
    categories: Category[]
): Category | null => {
    if (!title || !title.trim() || !categories || categories.length === 0) return null;
    const cleanTitle = title.trim().toLowerCase();

    // 1. Direct name match with an existing category
    const directMatch = categories.find((c) => c.name.toLowerCase() === cleanTitle);
    if (directMatch) return directMatch;

    // 2. Direct sub-word or containment match with category name
    const wordMatch = categories.find((c) => {
        const cName = c.name.toLowerCase();
        if (cleanTitle.includes(cName) || cName.includes(cleanTitle)) return true;
        const pattern = new RegExp(`\\b${cName.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i');
        return pattern.test(cleanTitle);
    });
    if (wordMatch) return wordMatch;

    // 3. World Knowledge Brand & Domain Resolution (Tata 1mg, MuscleBlaze, Decathlon, etc.)
    const resolved = resolveDomainAndCategory(cleanTitle, categories);
    if (resolved.matchedCategory) {
        return resolved.matchedCategory;
    }

    // 4. Semantic Concept fallback
    const concept = findMatchingConcept(cleanTitle);
    if (concept) {
        for (const catKw of concept.categoryKeywords) {
            const found = categories.find((c) => {
                const cName = c.name.toLowerCase();
                return cName === catKw || cName.includes(catKw) || catKw.includes(cName);
            });
            if (found) return found;
        }
    }

    return null;
};

