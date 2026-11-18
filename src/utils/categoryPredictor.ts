// src/utils/categoryPredictor.ts
import type { Category } from '../types/database';

export interface SemanticConcept {
    id: string;
    label: string;
    keywords: string[];
    categoryKeywords: string[];
    defaultType: 'EXPENSE' | 'INCOME' | 'ANY';
}

export const SEMANTIC_CONCEPTS: SemanticConcept[] = [
    {
        id: 'groceries_marts',
        label: 'Groceries, Marts & Essentials',
        keywords: [
            'blinkit', 'zepto', 'instamart', 'swiggy instamart', 'bigbasket', 'bbnow', 'bb daily',
            'dmart', 'd-mart', 'dmart ready', 'reliance smart', 'smart bazaar', 'reliance fresh',
            'smart point', 'spencers', "spencer's", 'more supermarket', 'more retail', 'nature basket',
            "nature's basket", 'star bazaar', 'spar hypermarket', 'spar', 'ratnadeep', 'modern bazaar',
            'lulu hypermarket', 'vishal mega mart', 'easyday', 'heritage fresh', 'foodworld', 'nilgiris',
            'metro cash & carry', 'lots wholesale', 'supermarket', 'hypermarket', 'kirana', 'provisions',
            'ration', 'general store', 'apna bazaar', 'sabzi mandi', 'mandi', 'country delight',
            'milkbasket', 'otipy', 'licious', 'fresh to home', 'freshtohome', 'meatigo',
            'amul', 'mother dairy', 'nandini', 'vijaya', 'aavin', 'verka', 'saras', 'doodh', 'dudh',
            'milk', 'curd', 'dahi', 'paneer', 'butter', 'cheese', 'ghee', 'amul ghee', 'gowardhan',
            'bread', 'brown bread', 'pav', 'eggs', 'anda', 'atta', 'aashirvaad', 'chakki atta',
            'maida', 'suji', 'rava', 'besan', 'rice', 'chawal', 'basmati', 'daal', 'dal', 'toor dal',
            'moong dal', 'chana dal', 'urad dal', 'rajma', 'chole', 'sugar', 'cheeni', 'jaggery',
            'gud', 'tata salt', 'salt', 'namak', 'spices', 'masala', 'haldi', 'mirchi', 'dhaniya',
            'garam masala', 'mdh', 'everest', 'catch masala', 'badshah masala', 'cooking oil', 'mustard oil',
            'sunflower oil', 'fortune oil', 'saffola', 'dhara', 'gemini oil', 'soyabean oil', 'chai patti',
            'red label', 'taj mahal tea', 'tata tea', 'wagh bakri', 'bru', 'nescafe', 'biscuits', 'parle-g',
            'parle g', 'good day', 'marie gold', 'oreo', 'bourbon', 'maggi', 'yippee', 'noodles',
            'ketchup', 'kissan', 'vegetables', 'veggies', 'sabzi', 'aloo', 'pyaz', 'tamatar', 'onion',
            'potato', 'tomato', 'fruits', 'phal', 'apple', 'banana', 'mango', 'kela', 'seb', 'groceries',
            'grocery', 'daily needs',
        ],
        categoryKeywords: ['groceries', 'grocery', 'supermarket', 'mart', 'daily needs', 'ration', 'supplies'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'food_dining',
        label: 'Food, Restaurants & Cafes',
        keywords: [
            'zomato', 'swiggy', 'swiggy dining', 'swiggy dineout', 'dineout', 'eatclub', 'magicpin',
            'eazydiner', 'mcdonalds', "mcdonald's", 'mcd', 'kfc', 'dominos', "domino's", 'dominos pizza',
            'pizza hut', 'burger king', 'subway', 'taco bell', 'wendys', 'popeyes', 'wow momo', 'wow! momo',
            'wow china', 'tibbs frankie', 'goli vada pav', 'jumboking', 'the belgian waffle co',
            'belgian waffle', 'haldiram', 'haldirams', "haldiram's", 'bikanervala', 'bikaner sweets',
            'mithai', 'chappan bhog', 'karachi bakery', 'ananda bhavan', 'a2b', 'adyar ananda bhavan',
            'saravana bhavan', 'sagar ratna', 'murugan idli shop', 'vidyarthi bhavan', 'rameshwaram cafe',
            'the rameshwaram cafe', 'ctr shri sagar', 'dindigul thalappakatti', 'paradise biryani',
            'bawarchi', 'meghana foods', 'empire restaurant', 'theobroma', 'mio amore', 'monginis',
            'warmoven', 'bakingo', 'winni', 'naturals ice cream', 'gianis', "giani's", 'keventers',
            'nirulas', 'baskin robbins', 'cream stone', 'havmor', 'vadilal', 'kwality walls', 'polar bear',
            'starbucks', 'cafe coffee day', 'ccd', 'blue tokai', 'third wave coffee', 'third wave',
            'costa coffee', 'barista', 'tim hortons', 'roastery coffee house', 'sleepy owl', 'araku coffee',
            'chaayos', 'chai point', 'tea post', 'mba chai wala', 'chai sutta bar', 'box8', 'mojo pizza',
            'ovenstory', 'behrouz biryani', 'behrouz', 'faasos', 'freshmenu', 'biryani by kilo',
            'rebel foods', 'barbeque nation', 'bbq nation', 'absolute barbecues', 'mainland china',
            'punjab grill', 'social', 'toit', 'byg brewski', 'the irish house', 'smoke house deli',
            'biryani', 'pizza', 'burger', 'thali', 'dosa', 'masala dosa', 'idli', 'vada', 'sambar',
            'uttapam', 'poha', 'paratha', 'aloo paratha', 'paneer butter masala', 'dal makhani', 'naan',
            'roti', 'roll', 'shawarma', 'momos', 'fried rice', 'manchurian', 'pasta', 'sandwich',
            'kachori', 'samosa', 'jalebi', 'vada pav', 'misal pav', 'pav bhaji', 'chole bhature',
            'chaat', 'pani puri', 'golgappa', 'sev puri', 'bhel puri', 'dahi puri', 'lassi', 'falooda',
            'lunch', 'dinner', 'breakfast', 'nashta', 'meals', 'takeaway', 'dhaba', 'mess', 'canteen',
            'tiffin', 'restaurant', 'cafe', 'dining', 'food',
        ],
        categoryKeywords: ['food', 'food & dining', 'dining', 'restaurant', 'restaurants', 'cafe', 'fast food', 'takeaway'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'shopping_fashion_electronics',
        label: 'Shopping, Fashion & Electronics',
        keywords: [
            'amazon', 'amazon.in', 'flipkart', 'myntra', 'ajio', 'meesho', 'tata neu', 'tata cliq',
            'snapdeal', 'shopsy', 'paytm mall', 'zudio', 'westside', 'pantaloons', 'trends',
            'reliance trends', 'max fashion', 'max', 'shoppers stop', 'lifestyle', 'lifestyle stores',
            'v-mart', 'vmart', 'brand factory', 'bazaar kolkata', 'city kart', 'fabindia', 'manyavar',
            'mohey', 'peter england', 'allen solly', 'louis philippe', 'van heusen', 'raymond',
            'park avenue', 'colorplus', 'blackberrys', 'w for woman', 'aurelia', 'biba', 'global desi',
            'soch', 'libas', 'zara', 'h&m', 'uniqlo', 'marks & spencer', 'm&s', "levi's", 'levis',
            'flying machine', 'spykar', 'mufti', 'killer jeans', 'pepe jeans', 'wrangler', 'us polo',
            'uspa', 'tommy hilfiger', 'calvin klein', 'jack & jones', 'vero moda', 'only', 'forever 21',
            'snitch', 'bewakoof', 'souled store', 'the souled store', 'bonkers corner', 'rare rabbit',
            'bata', 'metro shoes', 'mochi', "khadim's", 'khadims', 'liberty', 'paragon', 'relaxo',
            'sparx', 'campus', 'campus shoes', 'red chief', 'woodland', 'puma', 'nike', 'adidas',
            'reebok', 'skechers', 'asics', 'crocs', 'birkenstock', 'tanishq', 'kalyan jewellers',
            'malabar gold', 'joyalukkas', 'mia by tanishq', 'caratlane', 'bluestone', 'giva', 'candere',
            'titan', 'fastrack', 'sonata', 'casio', 'g-shock', 'fossil', 'timex', 'lenskart',
            'titan eyeplus', 'specsmakers', 'ray-ban', 'croma', 'reliance digital', 'vijay sales',
            'poorvika', 'sangeetha mobiles', 'girias', 'bajaj electronics', 'apple store', 'imagine store',
            'iphone', 'macbook', 'ipad', 'airpods', 'samsung', 'oneplus', 'xiaomi', 'redmi', 'realme',
            'vivo', 'oppo', 'motorola', 'nothing phone', 'poco', 'boat', 'noise', 'fire-boltt',
            'boult audio', 'zebronics', 'portronics', 'dyson', 'clothes', 'clothing', 'shirt', 'tshirt',
            'jeans', 'saree', 'kurti', 'shoes', 'footwear', 'electronics', 'gadgets', 'shopping',
        ],
        categoryKeywords: ['shopping', 'clothing', 'clothes', 'apparel', 'fashion', 'electronics', 'lifestyle', 'gadgets', 'shoes'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'transport_fuel_travel',
        label: 'Transport, Cabs, Fuel & Travel',
        keywords: [
            'uber', 'ola', 'rapido', 'namma yatri', 'blusmart', 'indrive', 'auto', 'rickshaw', 'cab',
            'taxi', 'petrol', 'diesel', 'cng', 'fuel', 'petrol pump', 'indianoil', 'indian oil', 'iocl',
            'hpcl', 'hindustan petroleum', 'bpcl', 'bharat petroleum', 'shell', 'shell petrol', 'jio-bp',
            'jio bp', 'nayara', 'speed petrol', 'power petrol', 'xp95', 'xp100', 'hp pay', 'irctc',
            'indian railways', 'train ticket', 'uts', 'uts app', 'metro', 'dmrc', 'delhi metro',
            'mumbai metro', 'namma metro', 'bangalore metro', 'maha metro', 'chennai metro', 'kolkata metro',
            'hyderabad metro', 'kochi metro', 'fastag', 'fastag recharge', 'nhai', 'toll', 'toll plaza',
            'parking', 'parking fee', 'redbus', 'abhibus', 'msrtc', 'ksrtc', 'tsrtc', 'apsrtc', 'upsrtc',
            'gsrtc', 'chalo app', 'bmtc', 'best bus', 'dtc bus', 'makemytrip', 'goibibo', 'cleartrip',
            'easemytrip', 'yatra', 'ixigo', 'indigo', 'air india', 'spicejet', 'akasa air', 'vistara',
            'flight ticket', 'airport', 'zoomcar', 'revv', 'commute', 'travel', 'transport',
        ],
        categoryKeywords: ['transport', 'transportation', 'travel', 'commute', 'transit', 'vehicle', 'fuel', 'petrol', 'auto', 'cab'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'bills_utilities',
        label: 'Bills, Recharges & Utilities',
        keywords: [
            'jio', 'jio recharge', 'jio prepaid', 'jio postpaid', 'airtel', 'airtel recharge',
            'airtel thanks', 'vi', 'vodafone idea', 'vi recharge', 'bsnl', 'bsnl recharge', 'mobile recharge',
            'phone recharge', 'data pack', 'jiofiber', 'jio airfiber', 'airtel xstream', 'act fibernet',
            'tata play fiber', 'hathway broadband', 'excitel', 'bsnl ftth', 'wifi bill', 'broadband bill',
            'internet bill', 'electricity bill', 'bijli bill', 'bescom', 'tata power', 'adani electricity',
            'msedcl', 'mahavitaran', 'bses', 'bses rajdhani', 'bses yamuna', 'tneb', 'tangedco', 'uppcl',
            'pspcl', 'dhbvn', 'torrent power', 'cesc', 'tsspdcl', 'kseb', 'power bill', 'lpg', 'gas cylinder',
            'cylinder booking', 'indane', 'indane gas', 'bharat gas', 'hp gas', 'igl', 'indraprastha gas',
            'mgl', 'mahanagar gas', 'adani total gas', 'gujarat gas', 'piped gas', 'png bill', 'tata play',
            'tata sky', 'airtel digital tv', 'dish tv', 'sun direct', 'd2h', 'videocon d2h', 'cable tv',
            'mygate', 'nobrokerhood', 'apnacomplex', 'adda', 'society maintenance', 'water bill', 'jal board',
            'property tax', 'house tax', 'municipal tax', 'utility bill', 'bills',
        ],
        categoryKeywords: ['utilities', 'bills & utilities', 'utility', 'bills', 'recharge', 'electricity', 'mobile', 'internet', 'gas'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'personal_care_grooming',
        label: 'Personal Care, Grooming & Beauty',
        keywords: [
            'nykaa', 'purplle', 'tira', 'mamaearth', 'sugar cosmetics', 'plum goodness', 'minimalist',
            'be minimalist', 'dot & key', 'mcaffeine', 'the derma co', 'derma co', 'foxtale', 'aqualogica',
            'pilgrim', 'forest essentials', 'kama ayurveda', 'khadi natural', 'biotique', 'lotus herbals',
            'himalaya', 'lakme', 'maybelline', "l'oreal", 'loreal', 'nivea', "pond's", 'ponds', 'vaseline',
            'dove', 'tresemme', 'sunsilk', 'head & shoulders', 'clinic plus', 'parachute', 'dettol',
            'fogg', 'wild stone', 'beardo', 'bombay shaving company', 'the man company', 'ustraa',
            'gillette', 'razor', 'shampoo', 'soap', 'facewash', 'sunscreen', 'moisturizer', 'serum',
            'lipstick', 'makeup', 'perfume', 'deodorant', 'urban company salon', 'uc salon', 'naturals salon',
            'green trends', 'enrich salon', 'lakme salon', 'jawed habib', 'toni & guy', 'geetanjali salon',
            'looks salon', 'ylg salon', 'truefitt & hill', 'haircut', 'hair cut', 'barber', 'salon',
            'parlour', 'parlor', 'spa', 'massage', 'facial', 'shave', 'beard trim', 'waxing', 'grooming',
        ],
        categoryKeywords: ['personal care & lifestyle', 'personal care', 'lifestyle', 'beauty', 'grooming', 'salon', 'spa', 'skincare'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'health_medical',
        label: 'Health, Medical & Pharmacy',
        keywords: [
            'tata 1mg', '1mg', 'apollo pharmacy', 'apollo', 'pharmeasy', 'netmeds', 'medplus',
            'truemeds', 'flipkart health', 'wellness forever', 'chemist', 'pharmacy', 'medical store',
            'dawa', 'medicine', 'medicines', 'tablets', 'capsules', 'syrup', 'paracetamol', 'crocin',
            'dolo 650', 'combiflam', 'azithromycin', 'cough syrup', 'bandaid', 'thermometer', 'apollo hospitals',
            'fortis', 'max hospital', 'max healthcare', 'manipal hospital', 'narayana health', 'medanta',
            'aster dm', 'care hospitals', 'cloudnine', 'practo', 'pristyn care', 'doctor consultation',
            'clinic', 'opd', 'hospital bill', 'dentist', 'clove dental', 'tooth extraction', 'dr lal pathlabs',
            'lal pathlabs', 'srl diagnostics', 'agilus diagnostics', 'metropolis', 'thyrocare', 'vijaya diagnostic',
            'blood test', 'cbc test', 'xray', 'mri', 'ct scan', 'ultrasound', 'lab test', 'health checkup',
        ],
        categoryKeywords: ['health', 'health & medical', 'medical', 'medicine', 'pharmacy', 'healthcare', 'doctor', 'clinic', 'hospital'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'fitness_wellness',
        label: 'Fitness, Gym & Sports',
        keywords: [
            'cult.fit', 'cult fit', 'cult', "gold's gym", 'golds gym', 'anytime fitness', 'snap fitness',
            'talwalkars', 'gym', 'gym membership', 'fitness studio', 'yoga', 'yoga class', 'pilates',
            'swimming', 'decathlon', 'puma sports', 'nike sports', 'adidas sports', 'cosco', 'yonex',
            'dumbbells', 'treadmill', 'yoga mat', 'cricket bat', 'football', 'badminton racket',
            'muscleblaze', 'mb', 'myprotein', 'optimum nutrition', 'on whey', 'gnc', 'as-it-is', 'asitis',
            'avvatar', 'fast&up', 'kapiva', 'hk vitals', 'healthkart', 'whey protein', 'whey', 'protein powder',
            'creatine', 'bcaa', 'pre-workout', 'peanut butter', 'workout', 'fitness',
        ],
        categoryKeywords: ['fitness & wellness', 'fitness', 'wellness', 'gym', 'sports', 'supplements', 'workout'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'entertainment_streaming',
        label: 'Entertainment, OTT & Movies',
        keywords: [
            'netflix', 'amazon prime', 'prime video', 'hotstar', 'disney hotstar', 'disney+ hotstar',
            'jiocinema', 'sonyliv', 'sony liv', 'zee5', 'apple tv', 'youtube premium', 'youtube music',
            'yt premium', 'discovery+', 'lionsgate play', 'sun nxt', 'aha', 'hoichoi', 'kuku fm',
            'pocket fm', 'audible', 'storytel', 'spotify', 'apple music', 'jiosaavn', 'gaana', 'wynk music',
            'amazon music', 'bookmyshow', 'bms', 'pvr', 'inox', 'pvr inox', 'cinepolis', 'moviemax',
            'carnival cinemas', 'miraj cinemas', 'paytm movies', 'insider.in', 'district by zomato',
            'movie ticket', 'cinema ticket', 'concert', 'standup comedy', 'steam', 'playstation', 'ps plus',
            'psn', 'ps5', 'xbox game pass', 'gamepass', 'xbox', 'nintendo', 'epic games', 'riot games',
            'valorant', 'bgmi', 'pubg', 'free fire', 'google play code', 'google play recharge', 'discord nitro',
        ],
        categoryKeywords: ['entertainment', 'entertainment & subscriptions', 'movies', 'subscriptions', 'gaming', 'games', 'media', 'streaming'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'education_learning',
        label: 'Education, Courses & Books',
        keywords: [
            'coursera', 'udemy', 'edx', 'linkedin learning', 'unacademy', 'physics wallah', 'pw',
            "byju's", 'byjus', 'vedantu', 'allen', 'allen career institute', 'aakash', 'aakash institute',
            'resonance', 'fiitjee', 'next ias', 'drishti ias', 'khan academy', 'duolingo', 'upgrad',
            'simplilearn', 'scaler', 'great learning', 'crossword', 'crossword bookstore', 'sapna book house',
            'oxford bookstore', 'classmate', 'camlin', 'doms', 'faber-castell', 'reynolds', 'parker pen',
            'notebook', 'pen', 'stationery', 'books', 'textbook', 'school fees', 'college fees', 'tuition',
            'tuition fees', 'coaching fees', 'exam fees', 'upsc fees', 'jee fees', 'neet fees',
        ],
        categoryKeywords: ['education & learning', 'education', 'learning', 'courses', 'books', 'studies', 'school', 'college', 'tuition'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'home_rent_housing',
        label: 'Home, Rent & Maintenance',
        keywords: [
            'house rent', 'flat rent', 'room rent', 'pg rent', 'rent', 'landlord', 'brokerage',
            'security deposit', 'society maintenance', 'urban company', 'urbancompany', 'uc', 'nobroker',
            'housejoy', 'mr right', 'carpenter', 'plumber', 'electrician', 'painter', 'pest control',
            'deep cleaning', 'sofa cleaning', 'ac service', 'ac repair', 'ikea', 'pepperfry', 'urban ladder',
            'home centre', 'nilkamal', 'sleepwell', 'wakefit', 'the sleep company', 'duroflex', 'kurlon',
            'bombay dyeing', 'spaces', "d'decor", 'asian paints', 'berger paints', 'nerolac', 'jaquar',
        ],
        categoryKeywords: ['home & rent', 'home', 'rent', 'housing', 'maintenance', 'apartment', 'flat'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'investments_finance',
        label: 'Investments, Mutual Funds & Stocks',
        keywords: [
            'zerodha', 'kite zerodha', 'groww', 'angel one', 'angel broking', 'upstox', 'dhan',
            'icici direct', 'hdfc sky', 'kotak securities', 'motilal oswal', 'sharekhan', '5paisa',
            'smallcase', 'indmoney', 'kuvera', 'et money', 'coin by zerodha', 'sip', 'mutual fund',
            'nippon india', 'sbi mutual fund', 'hdfc mutual fund', 'parag parikh', 'ppfas', 'mirae asset',
            'axis mutual fund', 'coindcx', 'wazirx', 'digital gold', 'sovereign gold bond', 'sgb',
            'fixed deposit', 'fd', 'recurring deposit', 'rd', 'ppf', 'nps', 'shares', 'stocks',
            'lic', 'lic premium', 'hdfc life', 'icici prudential life', 'max life', 'sbi life',
            'star health', 'care health', 'niva bupa', 'policybazaar', 'acko', 'digit insurance',
        ],
        categoryKeywords: ['investments', 'investment', 'stocks', 'mutual funds', 'crypto', 'gold', 'savings', 'shares'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'gifts_donations',
        label: 'Gifts & Donations',
        keywords: [
            'ferns n petals', 'fnp', 'floweraura', 'igp', 'indian gifts portal', 'winni', 'cadbury gifting',
            'archies', 'gift', 'gift card', 'birthday gift', 'anniversary gift', 'wedding gift', 'rakhi',
            'diwali gift', 'flowers', 'bouquet', 'donation', 'charity', 'temple donation', 'mandir',
            'tirupati', 'shirdi', 'gurudwara', 'church', 'ngo', 'pm cares', 'akshaya patra', 'giveindia',
        ],
        categoryKeywords: ['gifts & donations', 'gifts', 'gifting', 'donations', 'charity', 'donation', 'gift'],
        defaultType: 'EXPENSE',
    },
    {
        id: 'salary_income',
        label: 'Salary, Earnings & Cashbacks',
        keywords: [
            'salary', 'paycheck', 'stipend', 'bonus', 'annual bonus', 'incentive', 'freelance',
            'client payment', 'consulting fee', 'dividend', 'interest credited', 'cashback',
            'google pay cashback', 'paytm cashback', 'phonepe cashback', 'cred cashback', 'refund',
            'credit', 'credited', 'inflow', 'reimbursement',
        ],
        categoryKeywords: ['income & allowance', 'salary', 'income', 'allowance', 'earnings', 'deposits', 'freelance'],
        defaultType: 'INCOME',
    },
    {
        id: 'miscellaneous',
        label: 'Services & Miscellaneous',
        keywords: [
            'xerox', 'photocopy', 'printout', 'cyber cafe', 'courier', 'bluedart', 'dtdc', 'delhivery',
            'india post', 'speed post', 'porter', 'dunzo courier', 'laundry', 'dhobi', 'ironing',
            'dry clean', 'tumbledry', 'pet care', 'vet', 'heads up for tails', 'huft', 'pedigree',
            'whiskas', 'stationery', 'miscellaneous', 'misc', 'general',
        ],
        categoryKeywords: ['miscellaneous', 'other', 'general', 'misc', 'courier', 'laundry', 'services'],
        defaultType: 'EXPENSE',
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
        domain: 'GROCERIES',
        canonicalCategory: 'Groceries',
        categoryAliases: ['groceries', 'grocery', 'supermarket', 'mart', 'daily needs', 'ration', 'supplies', 'food & dining', 'food'],
        entities: [
            // Quick commerce & delivery
            'swiggy instamart', 'instamart', 'blinkit', 'zepto', 'bigbasket', 'bbnow', 'bb daily',
            'bb instant', 'dunzo daily', 'dunzo', 'jiomart', 'flipkart minutes', 'flipkart grocery',
            'amazon fresh', 'amazon pantry', 'country delight', 'milkbasket', 'otipy', 'licious',
            'fresh to home', 'freshtohome', 'meatigo', 'fipola', 'supr daily',
            // Marts, Supermarkets & Hypermarkets
            'reliance smart bazaar', 'smart bazaar', 'reliance smart', 'reliance fresh', 'smart point',
            'dmart ready', 'd-mart', 'dmart', 'nature basket', "nature's basket", 'spencers', "spencer's",
            'more supermarket', 'more retail', 'star bazaar', 'spar hypermarket', 'spar', 'ratnadeep',
            'modern bazaar', 'lulu hypermarket', 'vishal mega mart', 'easyday', 'heritage fresh',
            'foodworld', 'le marche', 'nilgiris', 'metro cash & carry', 'lots wholesale', 'hypercity',
            'apna bazaar', 'supermarket', 'hypermarket', 'kirana store', 'kirana', 'provisions',
            'ration store', 'ration', 'general store', 'sabzi mandi', 'mandi',
            // Dairy & Staples
            'amul ghee', 'amul milk', 'amul butter', 'amul cheese', 'amul dahi', 'amul paneer', 'amul',
            'mother dairy', 'nandini milk', 'nandini', 'vijaya milk', 'aavin', 'verka', 'saras milk',
            'doodh', 'dudh', 'milk', 'curd', 'dahi', 'paneer', 'butter', 'cheese', 'ghee', 'gowardhan ghee',
            'gowardhan', 'brown bread', 'bread', 'pav', 'eggs', 'anda', 'aashirvaad atta', 'chakki atta',
            'atta', 'maida', 'suji', 'rava', 'besan', 'basmati rice', 'chawal', 'rice', 'toor dal',
            'moong dal', 'chana dal', 'urad dal', 'rajma', 'chole', 'daal', 'dal', 'cheeni', 'sugar',
            'jaggery', 'gud', 'tata salt', 'salt', 'namak', 'mdh masala', 'mdh', 'everest masala',
            'everest', 'catch masala', 'badshah masala', 'garam masala', 'haldi', 'mirchi powder',
            'dhaniya powder', 'spices', 'masala', 'fortune oil', 'saffola oil', 'saffola', 'dhara oil',
            'gemini oil', 'mustard oil', 'sunflower oil', 'cooking oil', 'oil', 'red label tea',
            'taj mahal tea', 'tata tea', 'wagh bakri tea', 'wagh bakri', 'chai patti', 'tea leaves',
            'bru coffee', 'nescafe coffee', 'parle-g', 'parle g', 'good day biscuit', 'marie gold',
            'oreo biscuit', 'bourbon biscuit', 'biscuits', 'maggi noodles', 'maggi', 'yippee noodles',
            'kissan ketchup', 'ketchup', 'sauce',
            // Fresh produce
            'vegetables', 'veggies', 'sabzi', 'aloo', 'pyaz', 'tamatar', 'onion', 'potato', 'tomato',
            'fruits', 'phal', 'apple', 'banana', 'mango', 'kela', 'seb', 'groceries', 'grocery',
        ],
    },
    {
        domain: 'FOOD_DINING',
        canonicalCategory: 'Food',
        categoryAliases: ['food', 'food & dining', 'dining', 'restaurant', 'restaurants', 'cafe', 'takeaway', 'fast food'],
        entities: [
            // Delivery platforms
            'zomato', 'swiggy dining', 'swiggy dineout', 'swiggy', 'eatclub', 'magicpin', 'eazydiner', 'dotpe',
            // Fast food & QSR chains
            "mcdonald's", 'mcdonalds', 'mcd', 'kfc', "domino's pizza", "domino's", 'dominos',
            'pizza hut', 'burger king', 'subway', 'taco bell', 'wendys', "popeye's", 'popeyes',
            'wow! momo', 'wow momo', 'wow! china', 'wow china', 'tibbs frankie', 'goli vada pav',
            'jumboking', 'the belgian waffle co', 'belgian waffle',
            // Sweets & Regional chains
            'haldirams', "haldiram's", 'haldiram', 'bikanervala', 'bikaner sweets', 'mithai',
            'chappan bhog', 'karachi bakery', 'adyar ananda bhavan', 'ananda bhavan', 'a2b',
            'saravana bhavan', 'sagar ratna', 'murugan idli shop', 'vidyarthi bhavan', 'rameshwaram cafe',
            'the rameshwaram cafe', 'ctr shri sagar', 'dindigul thalappakatti', 'paradise biryani',
            'bawarchi biryani', 'bawarchi', 'meghana foods', 'empire restaurant',
            // Bakeries & Ice Cream
            'theobroma', 'mio amore', 'monginis', 'warmoven', 'bakingo', 'winni', 'naturals ice cream',
            'natural ice cream', "giani's", 'gianis', 'keventers', 'nirulas', "nirula's", 'baskin robbins',
            'cream stone', 'havmor ice cream', 'havmor', 'vadilal', 'kwality walls', 'polar bear ice cream',
            'corner house ice cream',
            // Coffee & Cafes
            'starbucks', 'cafe coffee day', 'ccd', 'blue tokai coffee', 'blue tokai', 'third wave coffee',
            'third wave', 'costa coffee', 'barista cafe', 'barista', 'tim hortons', 'roastery coffee house',
            'sleepy owl', 'araku coffee', 'chaayos', 'chai point', 'tea post', 'mba chai wala', 'chai sutta bar',
            // Cloud Kitchens
            'behrouz biryani', 'behrouz', 'biryani by kilo', 'box8', 'mojo pizza', 'ovenstory pizza',
            'ovenstory', 'faasos', 'freshmenu', 'rebel foods', 'lunchbox', 'the good bowl',
            // Buffets, Pubs & Casual Dining
            'barbeque nation', 'bbq nation', 'absolute barbecues', 'mainland china', 'punjab grill',
            'social offline', 'social', 'toit brewery', 'toit', 'byg brewski', 'the irish house',
            'smoke house deli', "chili's", "nando's",
            // Everyday Dishes & Snacks
            'hyderabadi biryani', 'chicken biryani', 'mutton biryani', 'veg biryani', 'biryani',
            'masala dosa', 'plain dosa', 'dosa', 'idli sambar', 'idli', 'vada sambar', 'medu vada',
            'vada', 'uttapam', 'poha', 'aloo paratha', 'paneer paratha', 'paratha', 'paneer butter masala',
            'dal makhani', 'butter chicken', 'naan', 'tandoori roti', 'roti', 'kathi roll', 'roll',
            'shawarma', 'momos', 'fried rice', 'hakka noodles', 'noodles', 'manchurian', 'pasta',
            'sandwich', 'samosa', 'kachori', 'jalebi', 'vada pav', 'misal pav', 'pav bhaji',
            'chole bhature', 'bhature', 'pani puri', 'golgappa', 'sev puri', 'bhel puri', 'dahi puri',
            'chaat', 'lassi', 'falooda', 'thali', 'pizza', 'burger', 'lunch', 'dinner', 'breakfast',
            'nashta', 'dhaba', 'mess', 'canteen', 'tiffin service', 'tiffin', 'restaurant', 'cafe',
            'dining', 'food',
        ],
    },
    {
        domain: 'SHOPPING',
        canonicalCategory: 'Shopping',
        categoryAliases: ['shopping', 'clothing', 'clothes', 'apparel', 'fashion', 'electronics', 'lifestyle', 'gadgets', 'shoes', 'footwear'],
        entities: [
            // E-Commerce
            'amazon.in', 'amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'tata neu', 'tata cliq luxury',
            'tata cliq', 'snapdeal', 'shopsy', 'paytm mall',
            // Department Stores & Value Fashion
            'reliance trends', 'trends', 'zudio', 'westside', 'pantaloons', 'max fashion', 'max',
            'shoppers stop', 'lifestyle stores', 'lifestyle', 'v-mart', 'vmart', 'vishal mega mart',
            'brand factory', 'bazaar kolkata', 'city kart',
            // Apparel Brands
            'fabindia', 'manyavar', 'mohey', 'peter england', 'allen solly', 'louis philippe',
            'van heusen', 'raymond', 'park avenue', 'colorplus', 'blackberrys', 'w for woman',
            'aurelia', 'biba', 'global desi', 'soch', 'libas', 'zara', 'h&m', 'uniqlo',
            'marks & spencer', 'm&s', "levi's", 'levis', 'flying machine', 'spykar', 'mufti',
            'killer jeans', 'pepe jeans', 'wrangler', 'us polo assn', 'us polo', 'uspa',
            'tommy hilfiger', 'calvin klein', 'jack & jones', 'vero moda', 'only', 'forever 21',
            'snitch', 'the souled store', 'souled store', 'bewakoof', 'bonkers corner', 'rare rabbit',
            // Footwear
            'metro shoes', 'bata', 'mochi', "khadim's", 'khadims', 'liberty shoes', 'liberty',
            'paragon', 'relaxo', 'sparx', 'campus shoes', 'campus', 'red chief', 'woodland',
            'puma', 'nike', 'adidas', 'reebok', 'skechers', 'asics', 'crocs', 'birkenstock',
            'inc.5', 'clarks',
            // Jewellery & Watches
            'tanishq', 'kalyan jewellers', 'malabar gold', 'joyalukkas', 'mia by tanishq', 'caratlane',
            'bluestone', 'giva', 'candere', 'senco gold', 'tbz', 'pc jeweller', 'gold jewellery',
            'silver jewellery', 'titan watches', 'titan', 'fastrack', 'sonata', 'casio', 'g-shock',
            'fossil', 'timex', 'lenskart', 'titan eyeplus', 'specsmakers', 'ray-ban', 'sunglasses',
            'spectacles', 'chashma', 'vip luggage', 'skybags', 'american tourister', 'safari luggage',
            'wildcraft', 'mokobara', 'samsonite', 'lavie', 'caprese', 'baggit',
            // Electronics Retail & Brands
            'croma', 'reliance digital', 'vijay sales', 'poorvika mobiles', 'poorvika', 'sangeetha mobiles',
            'pai international', 'girias', 'bajaj electronics', 'kohinoor', 'apple store', 'imagine store',
            'iphone', 'macbook', 'ipad', 'airpods', 'samsung galaxy', 'samsung', 'oneplus', 'xiaomi',
            'redmi', 'mi store', 'realme', 'vivo', 'oppo', 'motorola', 'nothing phone', 'poco',
            'hp laptop', 'dell laptop', 'lenovo', 'asus', 'acer', 'sony', 'lg electronics', 'boat lifestyle',
            'boat', 'noise smartwatch', 'noise', 'fire-boltt', 'boult audio', 'zebronics', 'portronics',
            'dyson', 'clothes', 'clothing', 'shirt', 'tshirt', 'jeans', 'trousers', 'kurti', 'kurta',
            'saree', 'suit', 'dress', 'jacket', 'hoodie', 'shoes', 'sandals', 'sneakers', 'chappal',
            'electronics', 'gadgets', 'smartwatch', 'earphones', 'headphones', 'power bank', 'charger',
            'laptop', 'mobile', 'tablet', 'television', 'tv', 'shopping',
        ],
    },
    {
        domain: 'TRANSPORTATION',
        canonicalCategory: 'Transport',
        categoryAliases: ['transport', 'transportation', 'travel', 'commute', 'transit', 'vehicle', 'fuel', 'petrol', 'auto', 'cab'],
        entities: [
            // Cabs & Autos
            'namma yatri', 'blusmart', 'indrive', 'uber auto', 'uber cab', 'uber', 'ola auto', 'ola cab',
            'ola', 'rapido auto', 'rapido bike', 'rapido', 'auto rickshaw', 'rickshaw', 'auto fare',
            'cab fare', 'taxi fare', 'kaali peeli', 'meter auto', 'cab', 'taxi',
            // Fuel & Gas stations
            'hindustan petroleum', 'bharat petroleum', 'indian oil', 'indianoil', 'iocl', 'hpcl',
            'bpcl', 'shell petrol pump', 'shell', 'jio-bp', 'jio bp', 'nayara energy', 'nayara',
            'essar petrol', 'speed petrol', 'power petrol', 'xp95 petrol', 'xp95', 'xp100', 'hp pay',
            'smartdrive', 'petrol pump', 'petrol', 'diesel', 'cng gas', 'cng', 'fuel',
            // Railways & Metros
            'indian railways', 'irctc ticket', 'irctc', 'train ticket', 'uts app', 'uts', 'dmrc metro',
            'delhi metro', 'mumbai metro', 'namma metro', 'bangalore metro', 'maha metro', 'chennai metro',
            'cmrl', 'kolkata metro', 'hyderabad metro', 'kochi metro', 'metro recharge', 'metro card',
            'metro',
            // Tolls & Highways
            'fastag recharge', 'fastag', 'nhai toll', 'nhai', 'toll plaza', 'toll tax', 'toll',
            'parking fee', 'valet parking', 'parking',
            // Buses & Flights
            'redbus', 'abhibus', 'msrtc', 'ksrtc', 'tsrtc', 'apsrtc', 'upsrtc', 'gsrtc', 'hrtc',
            'rsrtc', 'chalo app', 'bmtc bus', 'best bus', 'dtc bus', 'bus ticket', 'makemytrip flights',
            'makemytrip', 'goibibo', 'cleartrip', 'easemytrip', 'yatra', 'ixigo', 'indigo airlines',
            'indigo', 'air india express', 'air india', 'spicejet', 'akasa air', 'vistara',
            'flight ticket', 'airport', 'zoomcar', 'revv', 'commute', 'travel', 'transport',
        ],
    },
    {
        domain: 'UTILITIES',
        canonicalCategory: 'Utilities',
        categoryAliases: ['utilities', 'bills & utilities', 'utility', 'bills', 'recharge', 'electricity', 'mobile', 'internet', 'broadband', 'gas', 'water'],
        entities: [
            // Telecom & Mobile
            'jio recharge', 'jio prepaid', 'jio postpaid', 'jio', 'airtel recharge', 'airtel thanks',
            'airtel postpaid', 'airtel', 'vodafone idea', 'vi recharge', 'vi postpaid', 'vi',
            'bsnl recharge', 'bsnl', 'mtnl', 'mobile recharge', 'phone recharge', 'data pack',
            // Broadband & Fiber
            'jio airfiber', 'jiofiber', 'airtel xstream fiber', 'airtel xstream', 'act fibernet',
            'tata play fiber', 'hathway broadband', 'you broadband', 'excitel broadband', 'excitel',
            'bsnl ftth', 'spectra broadband', 'wifi bill', 'broadband bill', 'internet bill',
            // Electricity DISCOMs
            'electricity bill', 'bijli bill', 'bescom electricity', 'bescom', 'tata power',
            'adani electricity', 'mahavitaran', 'msedcl', 'bses rajdhani', 'bses yamuna', 'bses',
            'tangedco', 'tneb', 'wbsedcl', 'uppcl', 'pspcl', 'dhbvn', 'uhbvn', 'torrent power',
            'cesc', 'tsspdcl', 'tsnpdcl', 'apcpdcl', 'kseb', 'power bill',
            // Gas & LPG Cylinders
            'indane gas', 'indane', 'bharat gas', 'hp gas', 'gas cylinder booking', 'cylinder booking',
            'lpg cylinder', 'lpg', 'indraprastha gas', 'igl', 'mahanagar gas', 'mgl', 'adani total gas',
            'gujarat gas', 'gail gas', 'piped natural gas', 'piped gas', 'png bill',
            // DTH & Cable
            'tata play recharge', 'tata play', 'tata sky', 'airtel digital tv', 'dish tv recharge',
            'dish tv', 'sun direct', 'videocon d2h', 'd2h', 'hathway dth', 'cable tv',
            // Housing & Municipal
            'mygate maintenance', 'mygate', 'nobrokerhood', 'apnacomplex', 'adda society',
            'society maintenance', 'water bill', 'jal board', 'property tax', 'house tax',
            'municipal tax', 'utility bill', 'bills',
        ],
    },
    {
        domain: 'PERSONAL_CARE',
        canonicalCategory: 'Personal Care & Lifestyle',
        categoryAliases: ['personal care & lifestyle', 'personal care', 'lifestyle', 'beauty', 'grooming', 'salon', 'spa', 'skincare'],
        entities: [
            // Beauty & Skincare Brands
            'tira beauty', 'tira', 'nykaa beauty', 'nykaa', 'purplle', 'mamaearth', 'sugar cosmetics',
            'plum goodness', 'be minimalist', 'minimalist', 'dot & key', 'mcaffeine', 'the derma co',
            'derma co', 'foxtale', 'aqualogica', 'pilgrim beauty', 'pilgrim', 'forest essentials',
            'kama ayurveda', 'khadi natural', 'biotique', 'lotus herbals', 'himalaya personal care',
            'lakme cosmetics', 'lakme', 'maybelline', "l'oreal paris", "l'oreal", 'loreal', 'colorbar',
            'faces canada', 'nivea', "pond's", 'ponds', 'vaseline', 'dove soap', 'dove', 'tresemme',
            'sunsilk', 'head & shoulders', 'clinic plus', 'parachute coconut oil', 'parachute',
            'bajaj almond drops', 'dettol soap', 'dettol', 'lifebuoy', 'savlon', 'fiama', 'cinthol',
            'wild stone', 'fogg perfume', 'fogg', 'axe deodorant', 'axe', 'denver deodorant',
            'denver', 'park avenue grooming', 'beardo', 'bombay shaving company', 'the man company',
            'ustraa', 'gillette mach 3', 'gillette razor', 'gillette', 'shaving cream', 'shampoo',
            'soap', 'facewash', 'sunscreen', 'moisturizer', 'serum', 'lipstick', 'makeup', 'kajal',
            'deodorant', 'perfume',
            // Salons & Spas
            'urban company salon', 'uc salon', 'naturals salon', 'green trends salon', 'green trends',
            'enrich salon', 'lakme salon', 'jawed habib hair', 'jawed habib', 'toni & guy',
            'geetanjali salon', 'looks salon', 'ylg salon', 'truefitt & hill', 'haircut', 'hair cut',
            'barber shop', 'barber', 'beauty parlour', 'parlour', 'parlor', 'salon', 'spa massage',
            'spa', 'massage', 'facial', 'shave', 'beard trim', 'waxing', 'threading', 'manicure',
            'pedicure', 'grooming',
        ],
    },
    {
        domain: 'HEALTH_MEDICAL',
        canonicalCategory: 'Health',
        categoryAliases: ['health', 'health & medical', 'medical', 'medicine', 'pharmacy', 'healthcare', 'doctor', 'clinic', 'hospital'],
        entities: [
            // Online & Retail Pharmacies
            'tata 1mg', '1mg', 'apollo pharmacy', 'apollo', 'pharmeasy', 'netmeds', 'medplus pharmacy',
            'medplus', 'truemeds', 'flipkart health+', 'flipkart health', 'wellness forever', 'chemist',
            'pharmacy', 'medical store', 'dawakhana', 'dawa',
            // Medicines & Common Drugs
            'dolo 650', 'paracetamol', 'crocin', 'combiflam', 'azithromycin', 'cough syrup', 'bandaid',
            'thermometer', 'inhaler', 'tablets', 'capsules', 'syrup', 'medicines', 'medicine',
            // Hospitals & Consultation
            'apollo hospitals', 'fortis hospital', 'fortis', 'max healthcare', 'max hospital',
            'manipal hospital', 'narayana health', 'medanta hospital', 'medanta', 'aster dm healthcare',
            'aster dm', 'care hospitals', 'rainbow children hospital', 'cloudnine hospital',
            'motherhood hospital', 'practo consultation', 'practo', 'pristyn care', 'clove dental',
            'doctor consultation', 'doctor fees', 'clinic fees', 'clinic', 'opd fees', 'hospital bill',
            'dentist', 'tooth extraction', 'root canal', 'spectacles',
            // Diagnostics & Pathology
            'dr lal pathlabs', 'lal pathlabs', 'srl diagnostics', 'agilus diagnostics', 'metropolis healthcare',
            'metropolis', 'thyrocare', 'suburban diagnostics', 'vijaya diagnostic', 'pathkind labs',
            'redcliffe labs', 'blood test', 'cbc test', 'lipid profile', 'thyroid test', 'x-ray',
            'xray', 'mri scan', 'ct scan', 'ultrasound', 'ecg', 'lab test', 'health checkup',
        ],
    },
    {
        domain: 'FITNESS_WELLNESS',
        canonicalCategory: 'Fitness & Wellness',
        categoryAliases: ['fitness & wellness', 'fitness', 'wellness', 'gym', 'sports', 'supplements', 'workout'],
        entities: [
            // Gyms & Studios
            'cult.fit', 'cult fit', 'cult gym', 'cult', "gold's gym", 'golds gym', 'anytime fitness',
            'snap fitness', 'talwalkars', 'gym membership', 'gym fees', 'gym', 'fitness studio',
            'yoga class', 'yoga', 'pilates studio', 'pilates', 'swimming pool', 'badminton court',
            // Sports Retail
            'decathlon sports', 'decathlon', 'puma sports', 'nike sports', 'adidas sports', 'cosco',
            'yonex racket', 'yonex', 'nivia', 'li-ning', 'dumbbells', 'treadmill', 'yoga mat',
            'resistance bands', 'cricket bat', 'football', 'badminton racket', 'shuttlecock', 'bicycle',
            // Supplements
            'muscleblaze whey', 'muscleblaze', 'mb whey', 'myprotein whey', 'myprotein', 'optimum nutrition on',
            'optimum nutrition', 'on whey protein', 'on whey', 'gnc protein', 'gnc', 'as-it-is nutrition',
            'as-it-is', 'asitis', 'avvatar whey', 'avvatar', 'fast&up', 'kapiva', 'hk vitals',
            'healthkart', 'whey protein isolate', 'whey protein', 'whey', 'protein powder', 'creatine monohydrate',
            'creatine', 'bcaa', 'pre-workout', 'peanut butter', 'fish oil capsules', 'multivitamin',
            'workout', 'fitness',
        ],
    },
    {
        domain: 'ENTERTAINMENT',
        canonicalCategory: 'Entertainment',
        categoryAliases: ['entertainment', 'entertainment & subscriptions', 'movies', 'subscriptions', 'gaming', 'games', 'media', 'streaming', 'ott'],
        entities: [
            // OTT & Video
            'disney+ hotstar', 'disney hotstar', 'hotstar', 'netflix subscription', 'netflix',
            'prime video', 'amazon prime video', 'amazon prime', 'jiocinema premium', 'jiocinema',
            'sony liv', 'sonyliv', 'zee5 subscription', 'zee5', 'apple tv+', 'apple tv',
            'youtube premium', 'youtube music', 'yt premium', 'discovery+', 'lionsgate play',
            'sun nxt', 'aha video', 'aha', 'hoichoi', 'manoramamax', 'stage app', 'chaupal',
            'altbalaji', 'kuku fm', 'pocket fm', 'audible audiobooks', 'audible', 'storytel',
            // Music
            'spotify premium', 'spotify', 'apple music', 'jiosaavn pro', 'jiosaavn', 'gaana plus',
            'gaana', 'wynk music', 'amazon music', 'hungama music',
            // Cinema & Events
            'bookmyshow ticket', 'bookmyshow', 'bms', 'pvr inox', 'pvr cinemas', 'pvr', 'inox movies',
            'inox', 'cinepolis cinema', 'cinepolis', 'moviemax', 'carnival cinemas', 'miraj cinemas',
            'mukta a2', 'paytm movies', 'insider.in', 'district by zomato', 'movie ticket', 'cinema ticket',
            'concert ticket', 'standup comedy ticket', 'amusement park',
            // Gaming
            'steam games', 'steam', 'playstation plus', 'playstation network', 'playstation', 'ps plus',
            'psn', 'ps5 game', 'xbox game pass', 'game pass', 'gamepass', 'xbox', 'nintendo switch',
            'nintendo', 'epic games store', 'epic games', 'riot games', 'valorant points', 'valorant',
            'bgmi uc', 'bgmi', 'pubg', 'free fire diamonds', 'free fire', 'google play recharge code',
            'google play recharge', 'google play code', 'discord nitro', 'twitch sub', 'gaming', 'games',
        ],
    },
    {
        domain: 'EDUCATION_LEARNING',
        canonicalCategory: 'Education & Learning',
        categoryAliases: ['education & learning', 'education', 'learning', 'courses', 'books', 'studies', 'school', 'college', 'tuition'],
        entities: [
            // EdTech & Online Learning
            'coursera course', 'coursera', 'udemy course', 'udemy', 'edx', 'linkedin learning',
            'unacademy plus', 'unacademy', 'physics wallah pw', 'physics wallah', 'pw course',
            'pw', "byju's", 'byjus', 'vedantu', 'allen career institute', 'allen test series',
            'allen', 'aakash institute', 'aakash', 'resonance', 'fiitjee', 'next ias', 'drishti ias',
            'khan academy', 'duolingo plus', 'duolingo', 'upgrad', 'simplilearn', 'scaler academy',
            'scaler', 'great learning',
            // Books & Stationery
            'crossword bookstore', 'crossword', 'sapna book house', 'oxford bookstore', 'amazon books',
            'classmate notebook', 'classmate', 'camlin stationary', 'camlin', 'doms stationary',
            'doms', 'faber-castell', 'reynolds pen', 'parker pen', 'notebooks', 'notebook', 'pens',
            'pen', 'stationery', 'textbooks', 'books',
            // Fees & Examinations
            'school fees', 'college fees', 'tuition fees', 'tuition', 'coaching fees', 'coaching',
            'upsc exam fees', 'jee exam fees', 'neet exam fees', 'gate exam fees', 'cat exam fees',
            'exam fees', 'hostel fees', 'library fees',
        ],
    },
    {
        domain: 'HOME_RENT',
        canonicalCategory: 'Home & Rent',
        categoryAliases: ['home & rent', 'home', 'rent', 'housing', 'maintenance', 'apartment', 'flat'],
        entities: [
            // Rent & Housing
            'house rent', 'flat rent', 'room rent', 'pg rent', 'rent payment', 'rent', 'landlord payment',
            'landlord', 'flat deposit', 'security deposit', 'brokerage fees', 'brokerage',
            // Home Services
            'urban company cleaning', 'urban company repair', 'urban company', 'urbancompany', 'uc home',
            'nobroker home services', 'nobroker', 'housejoy', 'mr right', 'carpenter work', 'carpenter',
            'plumber work', 'plumber', 'electrician work', 'electrician', 'painter work', 'painter',
            'pest control service', 'pest control', 'sofa cleaning', 'deep cleaning', 'ac service',
            'ac repair', 'car wash at home', 'car wash',
            // Furniture & Decor
            'ikea furniture', 'ikea', 'pepperfry furniture', 'pepperfry', 'urban ladder', 'home centre',
            'nilkamal furniture', 'nilkamal', 'sleepwell mattress', 'sleepwell', 'wakefit mattress',
            'wakefit', 'the sleep company', 'duroflex mattress', 'duroflex', 'kurlon mattress',
            'kurlon', 'bombay dyeing', 'spaces bedsheet', "d'decor", 'asian paints', 'berger paints',
            'nerolac paints', 'jaquar fittings', 'hindware', 'cera sanitaryware', 'havells fan',
            'atomberg fan',
        ],
    },
    {
        domain: 'INVESTMENTS',
        canonicalCategory: 'Investments',
        categoryAliases: ['investments', 'investment', 'stocks', 'mutual funds', 'crypto', 'gold', 'savings', 'shares'],
        entities: [
            // Brokers & Investment Platforms
            'kite zerodha', 'zerodha coin', 'zerodha', 'groww mutual fund', 'groww stocks', 'groww',
            'angel one', 'angel broking', 'upstox pro', 'upstox', 'dhan app', 'dhan', 'icici direct',
            'hdfc sky', 'kotak securities', 'motilal oswal', 'sharekhan', '5paisa', 'smallcase',
            'indmoney', 'kuvera', 'et money',
            // Mutual Funds & Fixed Assets
            'mutual fund sip', 'sip investment', 'sip', 'nippon india mutual fund', 'sbi mutual fund',
            'hdfc mutual fund', 'parag parikh flexi cap', 'parag parikh', 'ppfas', 'mirae asset mutual fund',
            'mirae asset', 'axis mutual fund', 'icici prudential mutual fund', 'tata mutual fund',
            'mutual fund', 'coindcx crypto', 'coindcx', 'wazirx crypto', 'wazirx', 'digital gold',
            'sovereign gold bond', 'sgb', 'gold coin', 'fixed deposit fd', 'fixed deposit', 'fd deposit',
            'fd', 'recurring deposit rd', 'recurring deposit', 'rd deposit', 'rd', 'ppf deposit',
            'ppf', 'nps contribution', 'nps', 'stocks purchase', 'shares purchase', 'shares', 'stocks',
            // Insurance Premiums
            'lic premium payment', 'lic premium', 'lic of india', 'lic', 'hdfc life insurance',
            'hdfc life', 'icici prudential life', 'max life insurance', 'max life', 'sbi life insurance',
            'sbi life', 'star health insurance', 'star health', 'care health insurance', 'care health',
            'niva bupa health insurance', 'niva bupa', 'policybazaar', 'acko insurance', 'acko',
            'digit insurance', 'term insurance premium', 'health insurance premium', 'bike insurance',
            'car insurance', 'insurance premium',
        ],
    },
    {
        domain: 'GIFTS_DONATIONS',
        canonicalCategory: 'Gifts & Donations',
        categoryAliases: ['gifts & donations', 'gifts', 'gifting', 'donations', 'charity', 'donation', 'gift'],
        entities: [
            'ferns n petals fnp', 'ferns n petals', 'fnp flowers', 'fnp', 'floweraura flowers',
            'floweraura', 'indian gifts portal', 'igp.com', 'igp', 'winni cakes & gifts', 'winni',
            'cadbury gifting', 'archies gallery', 'archies', 'birthday gift', 'anniversary gift',
            'wedding gift', 'rakhi gift', 'diwali gift', 'gift card', 'gift voucher', 'gift hamper',
            'gift', 'flowers bouquet', 'bouquet', 'temple donation', 'mandir daan', 'tirupati trust',
            'tirupati', 'shirdi saibaba trust', 'shirdi', 'gurudwara donation', 'church donation',
            'pm cares fund', 'pm cares', 'cm relief fund', 'akshaya patra foundation', 'akshaya patra',
            'giveindia', 'milaap fundraiser', 'milaap', 'ketto fundraiser', 'ketto', 'charity donation',
            'charity', 'donation',
        ],
    },
    {
        domain: 'SALARY_INCOME',
        canonicalCategory: 'Income & Allowance',
        categoryAliases: ['income & allowance', 'salary', 'income', 'allowance', 'earnings', 'deposits', 'freelance'],
        entities: [
            'monthly salary', 'salary credited', 'salary', 'stipend credited', 'stipend',
            'annual bonus', 'performance bonus', 'bonus credited', 'bonus', 'sales incentive',
            'incentive', 'freelance payment', 'freelance', 'client payment', 'consulting fees',
            'dividend credited', 'dividend', 'interest credited', 'savings interest', 'cashback credited',
            'google pay cashback', 'paytm cashback', 'phonepe cashback', 'cred cashback', 'cashback',
            'flipkart refund', 'amazon refund', 'irctc refund', 'refund credited', 'refund',
            'reimbursement credited', 'reimbursement', 'allowance credited', 'allowance', 'credit',
            'credited', 'inflow',
        ],
    },
    {
        domain: 'MISCELLANEOUS',
        canonicalCategory: 'Miscellaneous',
        categoryAliases: ['miscellaneous', 'other', 'general', 'misc', 'courier', 'laundry', 'services'],
        entities: [
            'xerox photocopy', 'xerox', 'photocopy', 'printout', 'cyber cafe', 'blue dart courier',
            'bluedart', 'dtdc courier', 'dtdc', 'delhivery courier', 'delhivery', 'india post speed post',
            'speed post', 'india post', 'porter tempo', 'porter', 'dunzo courier', 'laundry service',
            'laundry', 'dry cleaning', 'dry clean', 'ironing clothes', 'dhobi', 'tumbledry laundry',
            'tumbledry', 'vet clinic', 'veterinary doctor', 'heads up for tails', 'huft',
            'dog food pedigree', 'pedigree', 'cat food whiskas', 'whiskas', 'pet care', 'miscellaneous',
            'misc', 'general',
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
    'paid', 'payment', 'transfer', 'sent', 'bill', 'order', 'txn', 'upi', 'vpa',
]);

/**
 * Strips common transaction and payment noise prefixes/suffixes.
 * Examples:
 *   "Paid to Zepto" -> "zepto"
 *   "UPI/Swiggy/123456" -> "swiggy"
 *   "Payment to DMart Ready" -> "dmart ready"
 *   "Swiggy Order #8921" -> "swiggy"
 */
export const cleanTransactionMerchantTitle = (raw: string): string => {
    if (!raw) return '';
    let s = raw.toLowerCase().trim();

    // 1. Strip common payment prefixes
    s = s.replace(/^(?:paid\s+to|payment\s+to|transfer\s+to|transferred\s+to|sent\s+to|bill\s+for|order\s+at|txn\s+to|paying\s+to)\s+/i, '');
    s = s.replace(/^(?:upi[-:\s/]+|vpa[-:\s/]+|pos[-:\s/]+|neft[-:\s/]+|imps[-:\s/]+|rtgs[-:\s/]+)\s*/i, '');

    // 2. Strip trailing reference numbers / order IDs / UPI hashes
    s = s.replace(/(?:[#/-]\s*(?:ref|txn|order|id|upi)?\s*[0-9a-z_-]{4,}.*)$/i, '');
    s = s.replace(/\s*#\d+.*$/i, '');

    // 3. Remove excess punctuation but keep spaces
    s = s.replace(/[^\w\s&.-]/g, ' ').replace(/\s+/g, ' ').trim();

    return s;
};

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

    const raw = inputQuery.toLowerCase().trim();
    const cleaned = cleanTransactionMerchantTitle(inputQuery);
    const candidates = Array.from(new Set([cleaned, raw])).filter(Boolean);

    const tokens = cleaned.split(/[\s,./\\#@!?;:'"()+-]+/).filter((t) => t.length > 1);

    const isGeneralExpensesQuery =
        /\b(?:total|all|overall|my)?\s*(?:expenses?|spending|spent|outflows?|costs?)\b/i.test(raw) &&
        !categories.some((c) => new RegExp(`\\b${c.name.toLowerCase().replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i').test(raw));

    let bestDomain: DomainKnowledgeItem | null = null;
    let bestMatchEntity: string | null = null;
    let bestScore = 0;

    // STEP 1: Exact whole-word / phrase match (Longest entity first for specificity)
    for (const d of WORLD_KNOWLEDGE_DOMAINS) {
        for (const entity of d.entities) {
            for (const q of candidates) {
                const isMatch = entity.length <= 3
                    ? new RegExp(`\\b${entity.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i').test(q)
                    : q.includes(entity);

                if (isMatch) {
                    // Give extra weight to longer specific entities
                    const score = 1.0 + (entity.length / 15);
                    if (score > bestScore) {
                        bestScore = score;
                        bestDomain = d;
                        bestMatchEntity = entity;
                    }
                }
            }
        }
    }

    // STEP 2: Fuzzy typo tolerance matching for words >= 5 letters
    if (bestScore === 0 && !isGeneralExpensesQuery) {
        for (const d of WORLD_KNOWLEDGE_DOMAINS) {
            for (const token of tokens) {
                if (token.length < 5 || QUERY_STOPWORDS.has(token)) continue;
                for (const entity of d.entities) {
                    const entityWords = entity.split(' ');
                    for (const ew of entityWords) {
                        if (ew.length < 5 || QUERY_STOPWORDS.has(ew)) continue;
                        const sim = stringSimilarity(token, ew);
                        if (sim >= 0.82 && sim > bestScore) {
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

    // STEP 4: Direct category name in query or category typo if not found
    if (!matchedCategory && categories && categories.length > 0) {
        for (const cat of categories) {
            const cName = cat.name.toLowerCase();
            for (const q of candidates) {
                if (new RegExp(`\\b${cName.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i').test(q)) {
                    matchedCategory = cat;
                    break;
                }
                if (!isGeneralExpensesQuery) {
                    for (const token of tokens) {
                        if (token.length >= 5 && !QUERY_STOPWORDS.has(token) && stringSimilarity(token, cName) >= 0.82) {
                            matchedCategory = cat;
                            break;
                        }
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
    const rawTitle = title.trim().toLowerCase();
    const cleanTitle = cleanTransactionMerchantTitle(title);

    // 1. Direct name match with an existing category
    const directMatch = categories.find((c) => {
        const cName = c.name.toLowerCase();
        return cName === rawTitle || cName === cleanTitle;
    });
    if (directMatch) return directMatch;

    // 2. Direct sub-word or containment match with category name
    const wordMatch = categories.find((c) => {
        const cName = c.name.toLowerCase();
        if (cleanTitle.includes(cName) || cName.includes(cleanTitle)) return true;
        const pattern = new RegExp(`\\b${cName.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&')}\\b`, 'i');
        return pattern.test(cleanTitle) || pattern.test(rawTitle);
    });
    if (wordMatch) return wordMatch;

    // 3. World Knowledge Brand, Mart & Item Resolution (Blinkit, DMart, Swiggy, Zudio, Tata 1mg, etc.)
    const resolved = resolveDomainAndCategory(cleanTitle || rawTitle, categories);
    if (resolved.matchedCategory) {
        return resolved.matchedCategory;
    }

    // 4. Semantic Concept fallback
    const concept = findMatchingConcept(cleanTitle || rawTitle);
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
