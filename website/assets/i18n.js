// website/assets/i18n.js
// Multilingual dictionary and SEO-enhanced content for CleverCash Website
// Supporting English (en), हिन्दी / Hindi (hi), and ગુજરાતી / Gujarati (gu)

const WEBSITE_TRANSLATIONS = {
  en: {
    meta_title: "CleverCash — All-in-One Personal Finance & Offline Expense Tracker | Free Splitwise Alternative",
    meta_desc: "CleverCash is India's premier all-in-one private personal finance manager, offline expense tracker, and free group bill splitter. 100% offline with zero ads, unlimited bill splits, 1-tap UPI payments, and native Hindi & Gujarati support.",
    
    // Navigation
    nav_brand_sub: "Personal Finance & Expense Tracker",
    nav_features: "Features",
    nav_cleversplit: "CleverSplit™",
    nav_screenshots: "Screenshots",
    nav_security: "Security",
    nav_faq: "FAQ",
    nav_download_apk: "Download APK",
    mobile_lang_select: "Choose Language / ભાષા પસંદ કરો / भाषा चुनें",
    
    // Hero
    hero_badge: "🔥 100% Free Splitwise Alternative & Offline Expense Tracker",
    hero_title_1: "Master Your Money.",
    hero_title_2: "Split Bills With Friends.",
    hero_title_3: "All In One Private App.",
    hero_subtitle: "The zero-ad personal finance manager with true offline ledger, category budgets, and CleverSplit™—a free, unlimited group bill splitter with 1-tap UPI settlements. No bank account linking. Native Hindi & Gujarati support. Zero data sold.",
    hero_cta_download: "Download Android APK",
    hero_cta_cleversplit: "Launch CleverSplit Web",
    hero_badge_free: "100% Free Forever",
    hero_badge_noads: "Zero Ads & Zero Telemetry",
    hero_badge_upi: "1-Tap UPI Settlements",
    hero_badge_offline: "Works 100% Offline",
    hero_badge_multilingual: "English, हिन्दी & ગુજરાતી",

    // Trust Stats Bar
    stat_1_val: "₹0 Cost",
    stat_1_lbl: "100% Free Splitwise Alternative",
    stat_2_val: "Unlimited",
    stat_2_lbl: "No 3-per-day expense restrictions",
    stat_3_val: "Zero Bank Logins",
    stat_3_lbl: "100% Offline & Private on device",
    stat_4_val: "3 Languages",
    stat_4_lbl: "Native English, हिन्दी & ગુજરાતી",

    // Filter Buttons
    filter_all: "All Features",
    filter_finance: "Personal Finance",
    filter_split: "CleverSplit (Bill Split)",
    filter_privacy: "Privacy & Security",
    filter_indian: "Made for India (UPI & Languages)",

    // India & Language Highlight
    indian_banner_badge: "🇮🇳 TAILOR-MADE FOR INDIA",
    indian_banner_title: "Natively Available in English, हिन्दी, and ગુજરાતી",
    indian_banner_desc: "CleverCash is designed with Indian users at its heart. Track your daily personal 'kharcha', manage IOU udhar, and split flatmate rent with 1-tap UPI payments (PhonePe, Google Pay, Paytm, BHIM) and Indian numbering system (Lakhs & Crores) in your own native tongue.",
    indian_banner_f1: "1-Tap Direct UPI Payments",
    indian_banner_f2: "Indian Currency (₹) & Lakhs/Crores",
    indian_banner_f3: "Gujarati & Hindi Localized",
    indian_banner_f4: "Zero Bank Access Required",

    // CleverSplit vs Splitwise
    cleversplit_title: "Why Users Are Switching from Splitwise to CleverSplit™",
    cleversplit_subtitle: "No daily 3-expense limits. No ads. No paid paywalls. Free smart debt simplification and 1-tap UPI settlements in India.",
    table_header_feature: "Core Feature",
    table_header_splitwise: "Splitwise (Free Tier)",
    table_header_cleversplit: "CleverSplit (by CleverCash)",
    row_limits_name: "Daily Expense Entries",
    row_limits_splitwise: "Strict 3 expenses / day",
    row_limits_cleversplit: "Unlimited 100% Free",
    row_ads_name: "In-App Advertisements",
    row_ads_splitwise: "Intrusive full-screen banner ads",
    row_ads_cleversplit: "Zero Ads Forever",
    row_simplify_name: "Smart Debt Simplification",
    row_simplify_splitwise: "Locked behind Pro ($39.99/year)",
    row_simplify_cleversplit: "100% Free Built-in",
    row_handshake_name: "Settlement Verification",
    row_handshake_splitwise: "1-Way (Accidental clearance risk)",
    row_handshake_cleversplit: "Two-Way Mutual Handshake",
    row_upi_name: "Direct UPI Settlements",
    row_upi_splitwise: "Clunky / Not integrated natively",
    row_upi_cleversplit: "1-Tap PhonePe, GPay, Paytm",
    row_lang_name: "Indian Regional Languages",
    row_lang_splitwise: "English only",
    row_lang_cleversplit: "English, हिन्दी & ગુજરાતી",

    // Security
    security_badge: "100% PRIVACY BY DESIGN",
    security_title: "Your Money. Your Device. Zero Corporate Snooping.",
    security_subtitle: "CleverCash does not require your bank login, net banking passwords, or SMS access. All transactions stay offline on your device with optional encrypted Google Drive backup.",
    security_f1_title: "100% Local SQLite Database",
    security_f1_desc: "Your records live solely in your phone's private sandbox storage. No cloud server can read your finances.",
    security_f2_title: "Encrypted Google Drive Backup",
    security_f2_desc: "Automated or 1-tap manual backups encrypted with your secret password, stored exclusively in your own Google Drive.",
    security_f3_title: "Biometric & PIN Lock",
    security_f3_desc: "Keep nosy roommates or family from peeking into your personal finances with fingerprint, Face ID, or PIN.",
    security_f4_title: "Zero Ads or Data Brokering",
    security_f4_desc: "CleverCash will never sell your purchase habits or financial profile to advertisers, banks, or lenders.",

    // FAQ Section
    faq_title: "Frequently Asked Questions",
    faq_subtitle: "Everything you need to know about CleverCash, CleverSplit, UPI integration, and our multilingual Indian support.",
    faq_q1: "Can CleverCash replace both Splitwise and my daily personal expense tracker?",
    faq_a1: "Yes! Most users previously had to install two separate apps: one for daily personal expenses and another to split bills with roommates or friends. CleverCash unifies both into a single, private app: an offline multi-account personal ledger with category budgets, combined with CleverSplit—a completely free, unlimited group bill splitter with mutual 2-way handshake confirmation and 1-tap UPI payments.",
    faq_q2: "Is CleverCash available in Gujarati and Hindi?",
    faq_a2: "Yes! CleverCash features full native localization in Hindi (हिन्दी) and Gujarati (ગુજરાતી) alongside English. You can switch languages anytime in the app settings or on this website with a single tap. All menus, transaction screens, debt settlements, and FAQ guides are translated.",
    faq_q3: "How is CleverSplit a free alternative to Splitwise in India?",
    faq_a3: "Splitwise heavily restricts free users to only 3 expenses per day, shows ads, and charges hefty subscriptions for debt simplification. CleverSplit is completely free with unlimited group expenses, free debt simplification, receipt uploads, and direct 1-tap UPI payments via PhonePe, Google Pay, and Paytm.",
    faq_q4: "Can I use CleverCash completely offline without internet?",
    faq_a4: "Yes! All personal income, expenses, accounts, budgets, and loan tracking work 100% offline on your device with instant response times and zero lag. Internet is only required when syncing shared groups or creating an encrypted cloud backup to your personal Google Drive.",
    faq_q5: "Does CleverCash require linking my bank account or sharing OTPs?",
    faq_a5: "No. CleverCash never asks for bank logins, net banking passwords, or SMS OTP access. Your personal spending data is stored safely on your phone and never sold to advertisers.",

    // CTA & Footer
    install_title: "Take Control of Your Finances Today",
    install_subtitle: "Join thousands of smart individuals, students, flatmates, and families across India saving money, splitting bills, and managing debts with complete privacy.",
    install_btn_apk: "Download Android APK (Free)",
    install_btn_web: "Open CleverSplit Web App",
    footer_text: "© 2026 CleverCash. Built with passion for privacy, transparency, and Indian personal finance.",
    footer_privacy: "Privacy Policy",
    footer_terms: "Terms of Service"
  },

  hi: {
    meta_title: "CleverCash — संपूर्ण पर्सनल फाइनेंस और ऑफ़लाइन खर्च ट्रैकर | मुफ़्त Splitwise विकल्प",
    meta_desc: "CleverCash भारत का नंबर 1 निजी पर्सनल फाइनेंस मैनेजर, ऑफ़लाइन खर्च ट्रैकर और मुफ़्त ग्रुप बिल स्प्लिट ऐप है। 100% ऑफ़लाइन, बिना किसी विज्ञापन के, असीमित बिल स्प्लिट, 1-टैप UPI भुगतान, और सम्पूर्ण हिन्दी व गुजराती भाषा में उपलब्ध।",
    
    // Navigation
    nav_brand_sub: "पर्सनल फाइनेंस और खर्च ट्रैकर",
    nav_features: "फीचर्स",
    nav_cleversplit: "CleverSplit™",
    nav_screenshots: "स्क्रीनशॉट्स",
    nav_security: "सुरक्षा और गोपनीयता",
    nav_faq: "सवाल-जवाब",
    nav_download_apk: "APK डाउनलोड करें",
    mobile_lang_select: "भाषा चुनें / Choose Language / ભાષા પસંદ કરો",
    
    // Hero
    hero_badge: "🔥 100% मुफ़्त Splitwise विकल्प और ऑफ़लाइन खर्च ट्रैकर",
    hero_title_1: "अपना खर्च नियंत्रित करें।",
    hero_title_2: "दोस्तों संग बिल बांटें।",
    hero_title_3: "100% निजी और ऑफ़लाइन।",
    hero_subtitle: "बिना किसी विज्ञापन का पर्सनल फाइनेंस ऐप — 100% ऑफ़लाइन लेजर, श्रेणी बजट, और CleverSplit™ — 1-टैप UPI भुगतान के साथ असीमित बिल स्प्लिट। कोई बैंक खाता लिंक करने की आवश्यकता नहीं। सम्पूर्ण हिन्दी व गुजराती सपोर्ट। शून्य डेटा ट्रैकिंग।",
    hero_cta_download: "Android APK डाउनलोड करें",
    hero_cta_cleversplit: "CleverSplit वेब शुरू करें",
    hero_badge_free: "हमेशा 100% मुफ़्त",
    hero_badge_noads: "शून्य विज्ञापन, शून्य ट्रैकिंग",
    hero_badge_upi: "1-टैप UPI भुगतान",
    hero_badge_offline: "100% ऑफ़लाइन काम करता है",
    hero_badge_multilingual: "हिन्दी, ગુજરાતી और English",

    // Trust Stats Bar
    stat_1_val: "₹0 शुल्क",
    stat_1_lbl: "100% मुफ़्त Splitwise विकल्प",
    stat_2_val: "असीमित",
    stat_2_lbl: "प्रतिदिन 3 खर्च की कोई सीमा नहीं",
    stat_3_val: "कोई बैंक लॉगिन नहीं",
    stat_3_lbl: "फोन में सुरक्षित और 100% ऑफ़लाइन",
    stat_4_val: "3 भाषाएं",
    stat_4_lbl: "हिन्दी, ગુજરાતી और English सपोर्ट",

    // Filter Buttons
    filter_all: "सभी फीचर्स",
    filter_finance: "पर्सनल फाइनेंस",
    filter_split: "CleverSplit (बिल स्प्लिट)",
    filter_privacy: "सुरक्षा और गोपनीयता",
    filter_indian: "भारतीय भाषाएं और UPI",

    // India & Language Highlight
    indian_banner_badge: "🇮🇳 खास भारत के लिए निर्मित",
    indian_banner_title: "अपनी मातृभाषा हिन्दी और गुजराती में उपयोग करें",
    indian_banner_desc: "अपने दैनिक घरखर्च, उधारी और दोस्तों के साथ बिलों का हिसाब अपनी भाषा में रखें। CleverCash हिन्दी और गुजराती का संपूर्ण समर्थन करता है, साथ ही भारतीय संख्या प्रणाली (लाख और करोड़) और PhonePe, Google Pay, Paytm, BHIM द्वारा 1-टैप सीधा UPI भुगतान प्रदान करता है।",
    indian_banner_f1: "1-टैप सीधा UPI भुगतान",
    indian_banner_f2: "भारतीय रुपया (₹) और लाख/करोड़",
    indian_banner_f3: "सम्पूर्ण हिन्दी और गुजराती सपोर्ट",
    indian_banner_f4: "बैंक लॉगिन की कोई आवश्यकता नहीं",

    // CleverSplit vs Splitwise
    cleversplit_title: "लोग Splitwise छोड़कर CleverSplit™ क्यों अपना रहे हैं?",
    cleversplit_subtitle: "प्रतिदिन 3 खर्च की कोई सीमा नहीं। कोई विज्ञापन नहीं। मुफ़्त डेब्ट सिम्प्लिफिकेशन और 1-टैप UPI भुगतान।",
    table_header_feature: "प्रमुख सुविधा",
    table_header_splitwise: "Splitwise (फ़्री प्लान)",
    table_header_cleversplit: "CleverSplit (CleverCash द्वारा)",
    row_limits_name: "दैनिक खर्च प्रविष्टियां",
    row_limits_splitwise: "प्रतिदिन केवल 3 खर्च (कड़ा प्रतिबंध)",
    row_limits_cleversplit: "असीमित 100% मुफ़्त",
    row_ads_name: "विज्ञापन (Ads)",
    row_ads_splitwise: "परेशान करने वाले फुल-स्क्रीन विज्ञापन",
    row_ads_cleversplit: "हमेशा शून्य विज्ञापन (Zero Ads)",
    row_simplify_name: "स्मार्ट ऋण सरलीकरण (Debt Simplification)",
    row_simplify_splitwise: "Pro सब्सक्रिप्शन में बंद ($39.99/वर्ष)",
    row_simplify_cleversplit: "100% मुफ़्त शामिल",
    row_handshake_name: "भुगतान सत्यापन (Settlement)",
    row_handshake_splitwise: "एकतरफा (गलत मार्किंग का भारी जोखिम)",
    row_handshake_cleversplit: "दो-तरफा पारस्परिक हैंडशेक पुष्टि",
    row_upi_name: "सीधा UPI भुगतान (PhonePe, GPay)",
    row_upi_splitwise: "कठिन / ऐप में सीधा सपोर्ट नहीं",
    row_upi_cleversplit: "1-टैप सीधा UPI सेटलमेंट",
    row_lang_name: "भारतीय क्षेत्रीय भाषाएं",
    row_lang_splitwise: "केवल अंग्रेजी",
    row_lang_cleversplit: "हिन्दी, ગુજરાતી और English",

    // Security
    security_badge: "100% गोपनीयता की गारंटी",
    security_title: "आपका पैसा। आपका फोन। शून्य डेटा ट्रैकिंग।",
    security_subtitle: "CleverCash आपके बैंक लॉगिन, नेट बैंकिंग पासवर्ड या एसएमएस एक्सेस की मांग कभी नहीं करता। आपका पूरा डेटा आपके फोन पर स्थानीय रूप से सुरक्षित रहता है।",
    security_f1_title: "100% लोकल SQLite डेटाबेस",
    security_f1_desc: "आपका रिकॉर्ड केवल आपके फोन में रहता है। कोई भी बाहरी सर्वर आपके वित्तीय डेटा को नहीं पढ़ सकता।",
    security_f2_title: "एन्क्रिप्टेड गूगल ड्राइव बैकअप",
    security_f2_desc: "आपके गुप्त पासवर्ड से एन्क्रिप्टेड स्वचालित या 1-टैप बैकअप, जो केवल आपके अपने गूगल ड्राइव में सुरक्षित रहता है।",
    security_f3_title: "पिन और बायोमेट्रिक ऐप लॉक",
    security_f3_desc: "फिंगरप्रिंट, फेस आईडी या 4-अंकों के पिन से अपने खर्चों और बचत को पूरी तरह सुरक्षित रखें।",
    security_f4_title: "शून्य विज्ञापनदाता या डेटा बिक्री",
    security_f4_desc: "CleverCash आपकी खरीदारी की आदतें या वित्तीय जानकारी कभी किसी विज्ञापनदाता या बैंक को नहीं बेचता।",

    // FAQ Section
    faq_title: "अक्सर पूछे जाने वाले सवाल (FAQ)",
    faq_subtitle: "CleverCash, CleverSplit, UPI भुगतान और हमारी बहुभाषी भारतीय सुविधाओं से जुड़े सभी सवालों के जवाब।",
    faq_q1: "क्या CleverCash मेरे दैनिक खर्च ट्रैकर और Splitwise दोनों की जगह ले सकता है?",
    faq_a1: "हाँ, बिल्कुल! पहले उपयोगकर्ताओं को दो अलग-अलग ऐप रखने पड़ते थे: एक दैनिक व्यक्तिगत खर्चों के लिए और दूसरा रूममेट्स या दोस्तों के साथ बिल बांटने के लिए। CleverCash दोनों को एक ही सुरक्षित ऐप में जोड़ता है: श्रेणी बजट के साथ एक ऑफ़लाइन लेजर और CleverSplit — दो-तरफा हैंडशेक और 1-टैप UPI भुगतान के साथ 100% मुफ़्त ग्रुप बिल स्प्लिट।",
    faq_q2: "क्या CleverCash हिंदी और गुजराती में उपलब्ध है?",
    faq_a2: "हाँ! CleverCash अंग्रेजी के साथ-साथ हिन्दी और गुजराती (ગુજરાતી) में पूरी तरह उपलब्ध है। आप ऐप सेटिंग्स में या इस वेबसाइट पर किसी भी समय एक टैप में भाषा बदल सकते हैं। सभी मेनू, ट्रांजैक्शन स्क्रीन, हिसाब-किताब और गाइड आपकी भाषा में उपलब्ध हैं।",
    faq_q3: "CleverSplit भारत में Splitwise का सबसे अच्छा मुफ़्त विकल्प कैसे है?",
    faq_a3: "Splitwise फ़्री उपयोगकर्ताओं को प्रतिदिन केवल 3 खर्च तक सीमित करता है, विज्ञापन दिखाता है, और डेब्ट सिम्प्लिफिकेशन के लिए भारी शुल्क लेता है। CleverSplit असीमित खर्च प्रविष्टियों, मुफ़्त ऋण सरलीकरण, रसीद अपलोड और PhonePe, Google Pay, Paytm के माध्यम से 1-टैप UPI भुगतान के साथ 100% मुफ़्त है।",
    faq_q4: "क्या मैं बिना इंटरनेट के पूरी तरह ऑफ़लाइन CleverCash का उपयोग कर सकता हूँ?",
    faq_a4: "हाँ! आपकी सभी व्यक्तिगत आय, खर्च, खाते, बजट और उधारी (IOU) ट्रैकिंग बिना इंटरनेट के आपके डिवाइस पर 100% ऑफ़लाइन काम करती है। इंटरनेट की आवश्यकता केवल ग्रुप सिंक करने या गूगल ड्राइव पर क्लाउड बैकअप लेने के समय ही होती है।",
    faq_q5: "क्या CleverCash को मेरे बैंक खाते को लिंक करने या OTP साझा करने की आवश्यकता है?",
    faq_a5: "नहीं। CleverCash कभी भी बैंक लॉगिन, नेट बैंकिंग पासवर्ड या एसएमएस ओटीपी नहीं मांगता। आपका व्यक्तिगत खर्च डेटा आपके फोन पर सुरक्षित रहता है और कभी किसी को नहीं बेचा जाता।",

    // CTA & Footer
    install_title: "आज ही अपने पैसों का सही नियंत्रण पाएं",
    install_subtitle: "भारत भर के हजारों समझदार युवा, छात्र, रूममेट्स और परिवार CleverCash के साथ पैसे बचा रहे हैं और 100% गोपनीयता के साथ हिसाब रख रहे हैं।",
    install_btn_apk: "Android APK डाउनलोड करें (मुफ़्त)",
    install_btn_web: "CleverSplit वेब ऐप खोलें",
    footer_text: "© 2026 CleverCash. गोपनीयता, पारदर्शिता और भारतीय व्यक्तिगत वित्त के लिए समर्पित।",
    footer_privacy: "गोपनीयता नीति (Privacy)",
    footer_terms: "सेवा की शर्तें (Terms)"
  },

  gu: {
    meta_title: "CleverCash — સંપૂર્ણ પર્સનલ ફાઇનાન્સ અને ઓફલાઇન ખર્ચ ટ્રેકર | મફત Splitwise વિકલ્પ",
    meta_desc: "CleverCash ભારતનું અગ્રણી પ્રાઇવેટ પર્સનલ ફાઇનાન્સ મેનેજર, ઓફલાઇન ખર્ચ ટ્રેકર અને મફત ગ્રુપ બિલ સ્પ્લિટિંગ એપ છે. 100% ઓફલાઇન, કોઈપણ જાહેરાત વગર, અમર્યાદિત બિલ સ્પ્લિટ્સ, 1-ટેપ UPI પેમેન્ટ્સ અને સંપૂર્ણ ગુજરાતી તથા હિન્દી સપોર્ટ.",
    
    // Navigation
    nav_brand_sub: "પર્સનલ ફાઇનાન્સ અને ખર્ચ ટ્રેકર",
    nav_features: "ફીચર્સ",
    nav_cleversplit: "CleverSplit™",
    nav_screenshots: "સ્ક્રીનશોટ્સ",
    nav_security: "સુરક્ષા અને પ્રાઇવસી",
    nav_faq: "પ્રશ્નોત્તરી (FAQ)",
    nav_download_apk: "APK ડાઉનલોડ કરો",
    mobile_lang_select: "ભાષા પસંદ કરો / Choose Language / भाषा चुनें",
    
    // Hero
    hero_badge: "🔥 100% મફત Splitwise વિકલ્પ અને ઓફલાઇન ખર્ચ ટ્રેકર",
    hero_title_1: "તમારો ખર્ચ મેનેજ કરો.",
    hero_title_2: "મિત્રો સાથે બિલ વહેંચો.",
    hero_title_3: "100% પ્રાઇવેટ અને ઓફલાઇન.",
    hero_subtitle: "કોઈપણ જાહેરાત વિના પર્સનલ ફાઇનાન્સ એપ્લિકેશન — 100% ઓફલાઇન લેજર, કેટેગરી બજેટ, અને CleverSplit™ — 1-ટેપ UPI પેમેન્ટ સાથે અમર્યાદિત બિલ સ્પ્લિટિંગ. બેંક એકાઉન્ટ લિંક કરવાની કોઈ જરૂર નથી. સંપૂર્ણ ગુજરાતી અને હિન્દી સપોર્ટ. સંપૂર્ણ સુરક્ષિત.",
    hero_cta_download: "Android APK ડાઉનલોડ કરો",
    hero_cta_cleversplit: "CleverSplit વેબ શરૂ કરો",
    hero_badge_free: "હંમેશા 100% મફત",
    hero_badge_noads: "ઝીરો જાહેરાત, ઝીરો ટ્રેકિંગ",
    hero_badge_upi: "1-ટેપ UPI પેમેન્ટ્સ",
    hero_badge_offline: "100% ઓફલાઇન કાર્યરત",
    hero_badge_multilingual: "ગુજરાતી, हिन्दी અને English",

    // Trust Stats Bar
    stat_1_val: "₹0 ખર્ચ",
    stat_1_lbl: "100% મફત Splitwise વિકલ્પ",
    stat_2_val: "અમર્યાદિત",
    stat_2_lbl: "રોજના 3 ખર્ચની કોઈ મર્યાદા નહીં",
    stat_3_val: "કોઈ બેંક લૉગિન નહીં",
    stat_3_lbl: "ફોનમાં 100% ઓફલાઇન અને સુરક્ષિત",
    stat_4_val: "3 ભાષાઓ",
    stat_4_lbl: "ગુજરાતી, हिन्दी અને English સપોર્ટ",

    // Filter Buttons
    filter_all: "બધા ફીચર્સ",
    filter_finance: "પર્સનલ ફાઇનાન્સ",
    filter_split: "CleverSplit (બિલ સ્પ્લિટ)",
    filter_privacy: "સુરક્ષા અને ગોપનીયતા",
    filter_indian: "ભારતીય ભાષાઓ અને UPI",

    // India & Language Highlight
    indian_banner_badge: "🇮🇳 ખાસ ગુજરાત અને ભારત માટે",
    indian_banner_title: "તમારી પોતાની માતૃભાષા ગુજરાતી અને હિન્દીમાં ઉપલબ્ધ",
    indian_banner_desc: "તમારા રોજના ઘરખર્ચ, ઉધારી અને મિત્રો સાથેના બિલનો હિસાબ સરળતાથી પોતાની માતૃભાષામાં રાખો. CleverCash ગુજરાતી અને હિન્દીનું સંપૂર્ણ સમર્થન કરે છે, સાથે ભારતીય સંખ્યા પદ્ધતિ (લાખ અને કરોડ) અને PhonePe, Google Pay, Paytm દ્વારા 1-ટેપ ડાયરેક્ટ UPI પેમેન્ટ સુવિધા આપે છે.",
    indian_banner_f1: "1-ટેપ ડાયરેક્ટ UPI પેમેન્ટ",
    indian_banner_f2: "ભારતીય રૂપિયો (₹) અને લાખ/કરોડ",
    indian_banner_f3: "સંપૂર્ણ ગુજરાતી અને હિન્દી સપોર્ટ",
    indian_banner_f4: "બેંક ખાતું જોડવાની કોઈ જરૂર નથી",

    // CleverSplit vs Splitwise
    cleversplit_title: "લોકો Splitwise છોડીને CleverSplit™ શા માટે અપનાવી રહ્યા છે?",
    cleversplit_subtitle: "રોજના માત્ર 3 ખર્ચની કોઈ મર્યાદા નહીં. કોઈ જાહેરાતો નહીં. ફ્રી સ્માર્ટ ડેટ સિમ્પલીફિકેશન અને 1-ટેપ UPI પેમેન્ટ્સ.",
    table_header_feature: "મુખ્ય સુવિધા",
    table_header_splitwise: "Splitwise (ફ્રી પ્લાન)",
    table_header_cleversplit: "CleverSplit (CleverCash દ્વારા)",
    row_limits_name: "દૈનિક ખર્ચ એન્ટ્રીઝ",
    row_limits_splitwise: "રોજના માત્ર 3 ખર્ચ (સખત મર્યાદા)",
    row_limits_cleversplit: "અમર્યાદિત 100% મફત",
    row_ads_name: "જાહેરાતો (Ads)",
    row_ads_splitwise: "હેરાન કરતી ફુલ-સ્ક્રીન જાહેરાતો",
    row_ads_cleversplit: "હંમેશા ઝીરો જાહેરાત (Zero Ads)",
    row_simplify_name: "સ્માર્ટ ડેટ સિમ્પલીફિકેશન",
    row_simplify_splitwise: "Pro સબ્સ્ક્રિપ્શનમાં બંધ ($39.99/વર્ષ)",
    row_simplify_cleversplit: "100% મફત સામેલ",
    row_handshake_name: "ચુકવણી ચકાસણી (Settlement)",
    row_handshake_splitwise: "એકતરફી (ખોટી એન્ટ્રીનું જોખમ)",
    row_handshake_cleversplit: "પરસ્પર 2-વે હેન્ડશેક કન્ફર્મેશન",
    row_upi_name: "ડાયરેક્ટ UPI પેમેન્ટ્સ (PhonePe, GPay)",
    row_upi_splitwise: "અટપટું / ડાયરેક્ટ સપોર્ટ નથી",
    row_upi_cleversplit: "1-ટેપ ડાયરેક્ટ UPI સેટલમેન્ટ",
    row_lang_name: "ભારતીય પ્રાદેશિક ભાષાઓ",
    row_lang_splitwise: "માત્ર અંગ્રેજી",
    row_lang_cleversplit: "ગુજરાતી, हिन्दी અને English",

    // Security
    security_badge: "100% પ્રાઇવેસીની ખાતરી",
    security_title: "તમારા પૈસા. તમારો ફોન. ઝીરો ડેટા ટ્રેકિંગ.",
    security_subtitle: "CleverCash તમારા બેંક લૉગિન, નેટ બેંકિંગ પાસવર્ડ અથવા SMS એક્સેસ ક્યારેય માંગતું નથી. તમારો તમામ ડેટા તમારા ફોનમાં જ સુરક્ષિત રહે છે.",
    security_f1_title: "100% લોકલ SQLite ડેટાબેઝ",
    security_f1_desc: "તમારો હિસાબ ફક્ત તમારા ફોનમાં જ રહે છે. કોઈ પણ બાહ્ય સર્વર તમારા નાણાકીય ડેટાને જોઈ શકતું નથી.",
    security_f2_title: "એન્ક્રિપ્ટેડ ગૂગલ ડ્રાઇવ બેકઅપ",
    security_f2_desc: "તમારા ગુપ્ત પાસવર્ડ સાથે એન્ક્રિપ્ટેડ ઓટોમેટિક અથવા 1-ટેપ બેકઅપ, જે ફક્ત તમારા પોતાના ગૂગલ ડ્રાઇવમાં જ રહે છે.",
    security_f3_title: "પિન અને બાયોમેટ્રિક એપ લૉક",
    security_f3_desc: "ફિંગરપ્રિન્ટ, ફેસ આઈડી અથવા 4-અંકના પિન વડે તમારા ઘરખર્ચ અને બચતને સંપૂર્ણ સુરક્ષિત રાખો.",
    security_f4_title: "કોઈપણ જાહેરાતકર્તા કે ડેટા વેચાણ નહીં",
    security_f4_desc: "CleverCash તમારી ખરીદીની આદતો કે નાણાકીય વિગતો ક્યારેય કોઈ પણ બેંક કે જાહેરાતકર્તાને વેચતું નથી.",

    // FAQ Section
    faq_title: "વારંવાર પૂછાતા પ્રશ્નો (FAQ)",
    faq_subtitle: "CleverCash, CleverSplit, UPI પેમેન્ટ્સ અને અમારી બહુભાષી ભારતીય સુવિધાઓ વિશેની તમામ માહિતી.",
    faq_q1: "શું CleverCash મારા રોજીંદા ખર્ચ ટ્રેકર અને Splitwise બંનેનું સ્થાન લઈ શકે છે?",
    faq_a1: "હા, ચોક્કસ! અગાઉ વપરાશકર્તાઓએ બે અલગ એપ્સ રાખવી પડતી હતી: એક રોજીંદા વ્યક્તિગત ખર્ચ માટે અને બીજી મિત્રો કે રૂમમેટ્સ સાથે બિલ વહેંચવા માટે. CleverCash બંનેને એક જ સુરક્ષિત એપમાં જોડે છે: કેટેગરી બજેટ સાથેનું ઓફલાઇન લેજર અને CleverSplit — 2-વે હેન્ડશેક અને 1-ટેપ UPI સાથે 100% મફત ગ્રુપ બિલ સ્પ્લિટિંગ.",
    faq_q2: "શું CleverCash ગુજરાતી અને હિન્દીમાં ઉપલબ્ધ છે?",
    faq_a2: "હા! CleverCash અંગ્રેજી ઉપરાંત ગુજરાતી અને હિન્દી (हिन्दी) બંને ભાષાઓમાં સંપૂર્ણ ઉપલબ્ધ છે. તમે એપ સેટિંગ્સમાં અથવા આ વેબસાઇટ પર કોઈપણ સમયે માત્ર એક જ ક્લિકમાં ભાષા બદલી શકો છો. તમામ મેનૂ, ટ્રાન્ઝેક્શન સ્ક્રીન અને માર્ગદર્શિકા તમારી પોતાની ભાષામાં છે.",
    faq_q3: "CleverSplit ભારતમાં Splitwise નો શ્રેષ્ઠ મફત વિકલ્પ કેવી રીતે છે?",
    faq_a3: "Splitwise મફત વપરાશકર્તાઓને રોજના માત્ર 3 ખર્ચ સુધી મર્યાદિત કરે છે, જાહેરાતો બતાવે છે અને ડેટ સિમ્પલીફિકેશન માટે ભારે ફી લે છે. જ્યારે CleverSplit અમર્યાદિત ગ્રુપ ખર્ચ, મફત ડેટ સિમ્પલીફિકેશન, રસીદ અપલોડ અને PhonePe, Google Pay, Paytm દ્વારા 1-ટેપ ડાયરેક્ટ UPI સાથે 100% મફત છે.",
    faq_q4: "શું હું ઇન્ટરનેટ વિના સંપૂર્ણ ઓફલાઇન CleverCash વાપરી શકું?",
    faq_a4: "હા! તમારી તમામ વ્યક્તિગત આવક, ખર્ચ, ખાતાઓ, બજેટ અને ઉધારી (IOU) ટ્રેકિંગ ઇન્ટરનેટ વગર તમારા ડિવાઇસ પર 100% ઓફલાઇન કામ કરે છે. ઇન્ટરનેટની જરૂર માત્ર ગ્રુપ સિંક કરવા અથવા ગૂગલ ડ્રાઇવ પર ક્લાઉડ બેકઅપ લેતી વખતે જ પડે છે.",
    faq_q5: "શું CleverCash માં બેંક ખાતું જોડવું પડે છે કે OTP આપવો પડે છે?",
    faq_a5: "ના. CleverCash ક્યારેય બેંક લૉગિન, નેટ બેંકિંગ પાસવર્ડ અથવા SMS OTP માંગતું નથી. તમારો અંગત ખર્ચ ડેટા તમારા ફોનમાં જ સુરક્ષિત રહે છે અને કોઈને વેચવામાં આવતો નથી.",

    // CTA & Footer
    install_title: "આજે જ તમારા નાણાં પર સંપૂર્ણ નિયંત્રણ મેળવો",
    install_subtitle: "સમગ્ર ભારતના હજારો સ્માર્ટ યુવાનો, વિદ્યાર્થીઓ, રૂમમેટ્સ અને પરિવારો CleverCash સાથે પૈસા બચાવી રહ્યા છે અને 100% ગોપનીયતા સાથે હિસાબ રાખી રહ્યા છે.",
    install_btn_apk: "Android APK ડાઉનલોડ કરો (મફત)",
    install_btn_web: "CleverSplit વેબ એપ ખોલો",
    footer_text: "© 2026 CleverCash. ગોપનીયતા, પારદર્શિતા અને ભારતીય પર્સનલ ફાઇનાન્સ માટે ખાસ સમર્પિત.",
    footer_privacy: "ગોપનીયતા નીતિ (Privacy)",
    footer_terms: "સેવાની શરતો (Terms)"
  }
};

// Language Engine Implementation
let currentWebsiteLang = 'en';

function getInitialLanguage() {
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const langParam = urlParams.get('lang');
    if (langParam && (langParam === 'hi' || langParam === 'gu' || langParam === 'en')) {
      return langParam;
    }
    const saved = localStorage.getItem('clevercash_lang');
    if (saved && (saved === 'hi' || saved === 'gu' || saved === 'en')) {
      return saved;
    }
    // Check browser language
    const navLang = (navigator.language || navigator.userLanguage || '').toLowerCase();
    if (navLang.startsWith('gu')) return 'gu';
    if (navLang.startsWith('hi')) return 'hi';
  } catch (e) {}
  return 'en';
}

function setWebsiteLanguage(lang) {
  if (!WEBSITE_TRANSLATIONS[lang]) lang = 'en';
  currentWebsiteLang = lang;
  try {
    localStorage.setItem('clevercash_lang', lang);
  } catch (e) {}

  // Update HTML lang attribute
  document.documentElement.setAttribute('lang', lang);

  // Update URL param without page reload
  try {
    const url = new URL(window.location.href);
    if (lang === 'en') {
      url.searchParams.delete('lang');
    } else {
      url.searchParams.set('lang', lang);
    }
    window.history.replaceState({}, '', url.toString());
  } catch (e) {}

  // Update UI Elements with data-i18n
  const dict = WEBSITE_TRANSLATIONS[lang] || WEBSITE_TRANSLATIONS.en;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) {
      el.textContent = dict[key];
    }
  });

  // Update HTML content elements with data-i18n-html
  document.querySelectorAll('[data-i18n-html]').forEach(el => {
    const key = el.getAttribute('data-i18n-html');
    if (dict[key]) {
      el.innerHTML = dict[key];
    }
  });

  // Update page title & meta description
  if (dict.meta_title) document.title = dict.meta_title;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc && dict.meta_desc) metaDesc.setAttribute('content', dict.meta_desc);

  // Update Language dropdown buttons
  updateLangButtonUI(lang);
}

function updateLangButtonUI(lang) {
  const labelMap = { en: 'EN', hi: 'हिन्दी', gu: 'ગુજરાતી' };
  const currentLabelEl = document.getElementById('current-lang-label');
  if (currentLabelEl) {
    currentLabelEl.textContent = labelMap[lang] || 'EN';
  }

  // Highlight active mobile pills
  ['en', 'hi', 'gu'].forEach(l => {
    const mobBtn = document.getElementById('mob-lang-' + l);
    if (mobBtn) {
      if (l === lang) {
        mobBtn.className = 'py-2 px-2.5 rounded-lg text-xs font-bold text-center border transition flex items-center justify-center gap-1 bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-600/30';
      } else {
        mobBtn.className = 'py-2 px-2.5 rounded-lg text-xs font-bold text-center border transition flex items-center justify-center gap-1 bg-white/[0.05] text-gray-400 hover:text-white border-white/[0.08]';
      }
    }
  });

  // Close dropdown if open
  const dropdown = document.getElementById('lang-dropdown-menu');
  if (dropdown) dropdown.classList.add('hidden');
}

function toggleLangMenu(e) {
  if (e) e.stopPropagation();
  const dropdown = document.getElementById('lang-dropdown-menu');
  if (dropdown) {
    dropdown.classList.toggle('hidden');
  }
}

// Close dropdown on outside click
document.addEventListener('click', function(e) {
  const container = document.getElementById('lang-switcher-container');
  const dropdown = document.getElementById('lang-dropdown-menu');
  if (container && dropdown && !container.contains(e.target)) {
    dropdown.classList.add('hidden');
  }
});

// Auto initialize on DOM ready
document.addEventListener('DOMContentLoaded', function() {
  const initLang = getInitialLanguage();
  setWebsiteLanguage(initLang);
});

