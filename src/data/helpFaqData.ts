// src/data/helpFaqData.ts
import { FAQ_TRANSLATIONS_HI, FAQ_TRANSLATIONS_GU } from './helpFaqTranslations';

export interface DetailedStep {
    id: string;
    stepNumber: number;
    title: string;
    summary: string;
    detailedWalkthrough?: string[];
    note?: string;
    tip?: string;
    example?: string;
}

export interface FaqQuestion {
    id: string;
    question: string;
    summary: string;
    badge?: string;
    steps: DetailedStep[];
    additionalNotes?: string[];
}

export interface FaqSection {
    id: string;
    title: string;
    icon: string; // MaterialCommunityIcons name
    color: string;
    description: string;
    questions: FaqQuestion[];
}

export const HELP_FAQ_SECTIONS: FaqSection[] = [
    {
        id: 'definitions',
        title: 'Key Terms & Financial Definitions',
        icon: 'book-open-page-variant',
        color: '#0284c7',
        description: 'Plain-English definitions for core financial terms like IOU, Liquid Net Worth, Transfers, and Assets.',
        questions: [
            {
                id: 'def-iou',
                question: 'What is an IOU (I Owe You)?',
                summary: 'An informal acknowledgment of debt between two people, meaning "I Owe You".',
                badge: 'Essential',
                steps: [
                    {
                        id: 'def-iou-1',
                        stepNumber: 1,
                        title: 'Origins & Literal Meaning',
                        summary: 'IOU stands for the phonetic pronunciation of the English phrase "I Owe You".',
                        detailedWalkthrough: [
                            'An IOU is an informal agreement acknowledging that one party has borrowed money or goods from another.',
                            'Unlike a formal bank loan or legal contract, an IOU tracks peer-to-peer trust, such as lending money to a friend for lunch or splitting a bill.',
                            'In CleverCash, each person you lend to or borrow from gets their own dedicated IOU ledger.'
                        ],
                        example: "If you pay ₹1,500 for Rahul's dinner or movie ticket, you create an IOU account for Rahul with a +₹1,500 balance.",
                        tip: 'IOU accounts are completely private on your device; they do not notify or interact with credit bureaus.'
                    },
                    {
                        id: 'def-iou-2',
                        stepNumber: 2,
                        title: 'Positive Balance vs Negative Balance',
                        summary: 'A positive balance (+₹) is an asset (they owe you); a negative balance (-₹) is a liability (you owe them).',
                        detailedWalkthrough: [
                            "Positive Balance (+₹): Money you lent or paid on someone else's behalf. It is an asset that belongs to you and will be returned.",
                            'Negative Balance (-₹): Money you borrowed or someone else covered for you. It is a debt or liability you must repay.',
                            'Zero Balance (₹0): The debt is completely settled; neither party owes anything.'
                        ],
                        tip: 'You can settle any IOU in 1-tap using UPI or record cash settlements.'
                    }
                ],
                additionalNotes: [
                    'IOU tracking prevents awkward money conversations among friends and family by maintaining a clear, transparent record.'
                ]
            },
            {
                id: 'def-liquid-net-worth',
                question: 'What is Liquid Net Worth?',
                summary: 'The total value of your readily accessible cash and bank funds minus your immediate debts.',
                badge: 'Wealth',
                steps: [
                    {
                        id: 'def-liquid-net-worth-1',
                        stepNumber: 1,
                        title: 'Why "Liquid" Net Worth?',
                        summary: 'Liquid funds can be immediately spent or withdrawn, unlike illiquid real estate or locked pensions.',
                        detailedWalkthrough: [
                            'Traditional Net Worth counts physical property, real estate, and vehicles, which cannot be quickly spent during emergencies.',
                            'Liquid Net Worth counts only money you can spend today: bank accounts, physical cash, plus money friends owe you.',
                            'It gives you a 100% honest, real-time snapshot of your actual spending power and financial safety cushion.'
                        ]
                    },
                    {
                        id: 'def-liquid-net-worth-2',
                        stepNumber: 2,
                        title: 'The Calculation Formula',
                        summary: 'Total Liquid Assets MINUS Total Current Liabilities.',
                        detailedWalkthrough: [
                            '(+) Bank Account balances (Checking & Savings)',
                            '(+) Physical Cash in wallet and home emergency funds',
                            '(+) Money Owed to You by friends (Positive IOU balances)',
                            '(-) Outstanding Credit Card dues (Negative credit balances)',
                            '(-) Debts You Owe to others (Negative IOU balances)'
                        ],
                        example: 'If you have ₹40,000 in bank, ₹5,000 in cash, a friend owes you ₹10,000, and you owe ₹15,000 on a credit card, your Liquid Net Worth is ₹40,000.',
                        note: 'CleverCash recalculates this value instantly with every transaction you add.'
                    }
                ]
            },
            {
                id: 'def-expense-vs-transfer',
                question: 'What is the difference between an Expense and an Internal Transfer?',
                summary: 'An expense permanently leaves your financial pool, while a transfer merely moves money between your own accounts.',
                badge: 'Ledger',
                steps: [
                    {
                        id: 'def-expense-vs-transfer-1',
                        stepNumber: 1,
                        title: 'Expense: Money Leaves Your Ecosystem',
                        summary: 'Money spent on groceries, fuel, shopping, bills, or dining out.',
                        detailedWalkthrough: [
                            'Expenses reduce your bank/cash balance and permanently decrease your overall Net Worth.',
                            'Expenses are categorized (e.g. Food, Transport, Utilities) and count toward your monthly Category Budgets.'
                        ]
                    },
                    {
                        id: 'def-expense-vs-transfer-2',
                        stepNumber: 2,
                        title: 'Transfer: Money Stays in Your Hands',
                        summary: 'Moving funds from one account to another without altering your net worth.',
                        detailedWalkthrough: [
                            'ATM Cash Withdrawal: Transfer From Bank -> To Cash Wallet.',
                            'Paying Credit Card Bill: Transfer From Bank -> To Credit Card Account.',
                            'Transfers do NOT consume your expense budgets because no money left your total wealth.'
                        ],
                        note: 'Logging an ATM withdrawal as an "Expense" is a common beginner mistake that artificially inflates your spending reports!'
                    }
                ]
            },
            {
                id: 'def-cleversplit',
                question: 'What is CleverSplit (Bill Splitting & UPI Settlement)?',
                summary: 'An integrated collaborative expense manager to share bills with roommates, travel groups, and friends.',
                badge: 'Groups',
                steps: [
                    {
                        id: 'def-cleversplit-1',
                        stepNumber: 1,
                        title: 'Collaborative Group Bill Splitting',
                        summary: 'Multiple friends pool expenses during a trip or shared apartment living.',
                        detailedWalkthrough: [
                            'Create a group (e.g. "Manali Trip" or "Flat 302") and invite members with a simple 6-character code.',
                            'Any member can log an expense (e.g. dinner, groceries, cab, hotel).',
                            'CleverSplit automatically divides the bill and computes the simplest debt settlement matrix.'
                        ]
                    },
                    {
                        id: 'def-cleversplit-2',
                        stepNumber: 2,
                        title: '1-Tap UPI Settlement',
                        summary: 'Pay friends directly through Google Pay, PhonePe, or Paytm with pre-filled amounts.',
                        detailedWalkthrough: [
                            'Each member links their personal UPI ID (e.g. yourname@okhdfcbank).',
                            'When settling balances, tapping "Pay via UPI" opens your payment app with the exact amount and receiver pre-filled.',
                            'CleverCash records the settlement instantly once confirmed.'
                        ],
                        tip: 'You can also send a polite settlement reminder with payment links directly via WhatsApp.'
                    }
                ]
            },
            {
                id: 'def-assets-liabilities',
                question: 'What are Assets vs Liabilities in Personal Finance?',
                summary: 'Assets are what you own and put money in your pocket; Liabilities are what you owe to others.',
                badge: 'Accounting',
                steps: [
                    {
                        id: 'def-assets-liabilities-1',
                        stepNumber: 1,
                        title: 'Assets (What You Own)',
                        summary: 'Financial holdings and receivables that have positive monetary value.',
                        detailedWalkthrough: [
                            'Bank accounts (Savings and Checking deposits).',
                            'Physical cash in your wallet or safe.',
                            'Receivables: money you lent to friends or colleagues (Positive IOU balances).'
                        ]
                    },
                    {
                        id: 'def-assets-liabilities-2',
                        stepNumber: 2,
                        title: 'Liabilities (What You Owe)',
                        summary: 'Debts and legal obligations that must be paid back.',
                        detailedWalkthrough: [
                            'Credit card balances (revolving credit that accumulates interest if unpaid).',
                            'Borrowings: money you took from friends or family (Negative IOU balances).',
                            'Unpaid invoices or loans.'
                        ],
                        tip: 'Healthy personal finance focuses on growing liquid assets while keeping revolving liabilities at zero.'
                    }
                ]
            },
            {
                id: 'def-local-first',
                question: 'What does "Local-First & Zero-Telemetry" mean?',
                summary: 'Your financial data is stored 100% privately on your device, with zero ads and zero tracking.',
                badge: 'Privacy',
                steps: [
                    {
                        id: 'def-local-first-1',
                        stepNumber: 1,
                        title: 'On-Device Private Database',
                        summary: "All financial records are stored strictly in your phone's sandboxed SQLite database.",
                        detailedWalkthrough: [
                            'CleverCash does not operate central servers that read, monetize, or profile your personal financial records.',
                            'The app is 100% operational offline without internet.',
                            'There are zero third-party advertising SDKs or data brokers embedded.'
                        ]
                    },
                    {
                        id: 'def-local-first-2',
                        stepNumber: 2,
                        title: 'Encrypted Cloud Backups',
                        summary: 'Backups to Google Drive are encrypted client-side using your personal password.',
                        detailedWalkthrough: [
                            'When backing up, the database is encrypted with AES-256 before leaving your phone.',
                            'Only you possess the decryption password; neither Google nor CleverCash can inspect your data.'
                        ]
                    }
                ]
            },
            {
                id: 'def-scheduled-payments',
                question: 'What is a Recurring / Scheduled Payment?',
                summary: 'An automated rule that executes or reminds you of recurring bills on a set schedule.',
                badge: 'Automation',
                steps: [
                    {
                        id: 'def-scheduled-payments-1',
                        stepNumber: 1,
                        title: 'Automating Repetitive Finances',
                        summary: 'Perfect for monthly rent, salaries, mutual fund SIPs, OTT subscriptions, and utilities.',
                        detailedWalkthrough: [
                            'Set up a recurring rule to repeat daily, weekly, monthly, or yearly.',
                            'Eliminates the hassle of manually re-entering identical bills each month.'
                        ]
                    },
                    {
                        id: 'def-scheduled-payments-2',
                        stepNumber: 2,
                        title: 'Auto-Execute vs Reminder Only',
                        summary: 'Choose between silent ledger posting or receiving an on-device confirmation reminder.',
                        detailedWalkthrough: [
                            'Auto-Execute ON: The transaction is posted automatically to your accounts when the due date arrives.',
                            'Auto-Execute OFF: CleverCash sends a notification reminder, letting you verify or skip.'
                        ],
                        tip: 'Use Auto-Execute for fixed recurring items like Netflix or SIP, and Reminder Only for variable bills like electricity or credit cards.'
                    }
                ]
            }
        ]
    },
    {
        id: 'iou',
        title: 'IOU & Peer Debts (Lending & Borrowing)',
        icon: 'account-cash',
        color: '#8b5cf6',
        description: 'Track money lent to or borrowed from friends, family, and colleagues.',
        questions: [
            {
                id: 'iou-concept',
                question: 'What is an IOU Account and how does balance work?',
                summary: 'An IOU account represents an individual person. The positive or negative balance clearly indicates who owes whom.',
                badge: 'Core Concept',
                steps: [
                    {
                        id: 'iou-concept-1',
                        stepNumber: 1,
                        title: 'Positive Balance (+₹) = They Owe You',
                        summary: 'A positive balance means you lent money or paid on their behalf. This is an asset in your net worth.',
                        detailedWalkthrough: [
                            'Whenever you lend money from your Bank or Cash to this person, their IOU balance increases positively.',
                            'Whenever you pay for their expenses (like a dinner bill or ticket), their balance increases.',
                            'Your total Liquid Net Worth treats this positive balance as an asset (money that belongs to you and will be returned).'
                        ],
                        example: 'If Rahul has a balance of +₹1,500, it means Rahul owes you ₹1,500.',
                        tip: 'You can tap on an IOU account on the Dashboard to see the exact breakdown of all loans and settlements.'
                    },
                    {
                        id: 'iou-concept-2',
                        stepNumber: 2,
                        title: 'Negative Balance (-₹) = You Owe Them',
                        summary: 'A negative balance means you borrowed money or they paid for you. This is a liability.',
                        detailedWalkthrough: [
                            'Whenever you borrow money into your Bank or Cash from this person, their IOU balance turns negative.',
                            'Whenever a friend pays for your expense using "They paid for me", their balance becomes negative.',
                            'Your total Liquid Net Worth subtracts this liability so you always see your true financial standing.'
                        ],
                        example: 'If Priya has a balance of -₹800, it means you owe Priya ₹800.',
                        note: 'CleverCash highlights negative IOU balances in red or orange so you never forget outstanding debts.'
                    },
                    {
                        id: 'iou-concept-3',
                        stepNumber: 3,
                        title: 'Zero Balance (₹0) = Fully Settled',
                        summary: 'When debts are paid back completely, the balance returns to ₹0.00.',
                        detailedWalkthrough: [
                            'You do not need to delete an IOU account when settled.',
                            'Keeping the account allows you to retain transaction history and quickly reuse it for future shared expenses.'
                        ]
                    }
                ],
                additionalNotes: [
                    'IOU accounts are completely local and private to your device. The other person does not need to install the app.'
                ]
            },
            {
                id: 'iou-create',
                question: 'How to add a new IOU Account for a person?',
                summary: 'Create a dedicated account for each person you lend money to or borrow money from.',
                badge: 'Getting Started',
                steps: [
                    {
                        id: 'iou-create-1',
                        stepNumber: 1,
                        title: 'Navigate to Accounts Screen',
                        summary: 'Tap the "Accounts" icon in the bottom navigation bar, or select "Manage Accounts" from Settings.',
                        detailedWalkthrough: [
                            'Go to the Accounts tab.',
                            'Tap the floating "+" or "Add Account" button at the bottom right.'
                        ]
                    },
                    {
                        id: 'iou-create-2',
                        stepNumber: 2,
                        title: 'Choose Account Type as IOU',
                        summary: 'Select "IOU" from the Account Type selector.',
                        detailedWalkthrough: [
                            'Tap the "IOU" pill in the account type options.',
                            'Enter the person\'s name (e.g. "Amit Sharma", "Roommate - David").'
                        ],
                        tip: 'Use descriptive names if you have multiple friends with similar names.'
                    },
                    {
                        id: 'iou-create-3',
                        stepNumber: 3,
                        title: 'Set Starting Balance (Default ₹0)',
                        summary: 'Leave as ₹0 unless they already owe you money or you already owe them.',
                        detailedWalkthrough: [
                            'If starting fresh, keep the starting balance at ₹0.',
                            'If they already owe you ₹500 before using the app, enter 500 as positive starting balance.',
                            'If you already owe them ₹500, enter -500 as negative starting balance.'
                        ],
                        note: 'Starting balance is only editable when creating the account or from the account edit dialog.'
                    }
                ]
            },
            {
                id: 'iou-lend',
                question: 'How to Lend Money to someone?',
                summary: 'Record giving cash or transferring money from your bank to a friend so it tracks as money they owe you.',
                badge: 'Lending',
                steps: [
                    {
                        id: 'iou-lend-1',
                        stepNumber: 1,
                        title: 'Tap "Transfer" on Dashboard',
                        summary: 'Lending money is recorded as a Transfer from your asset account to their IOU account.',
                        detailedWalkthrough: [
                            'Open Dashboard.',
                            'Tap "Transfer" in the account header bar, or tap "+" and choose Transfer.'
                        ]
                    },
                    {
                        id: 'iou-lend-2',
                        stepNumber: 2,
                        title: 'Set "From" Account to your Bank or Cash',
                        summary: 'Select where the money left from (e.g., HDFC Bank via UPI, or Cash from wallet).',
                        detailedWalkthrough: [
                            'In the "From Account" dropdown, choose the account you paid from.',
                            'This correctly reduces your liquid bank/cash balance.'
                        ]
                    },
                    {
                        id: 'iou-lend-3',
                        stepNumber: 3,
                        title: 'Set "To" Account to the Person\'s IOU Account',
                        summary: 'Select the friend\'s IOU account as the recipient.',
                        detailedWalkthrough: [
                            'In the "To Account" dropdown, pick the person (e.g. "Rahul").',
                            'Enter the lent amount (e.g., ₹2,000).',
                            'Add a note if desired (e.g. "Lent for concert tickets").',
                            'Tap "Save Transfer".'
                        ],
                        example: 'Your HDFC Bank is debited ₹2,000, and Rahul\'s IOU balance becomes +₹2,000 (Rahul owes you ₹2,000).',
                        note: 'Because this is recorded as a Transfer rather than an Expense, it will NOT count against your monthly spending budget!'
                    }
                ]
            },
            {
                id: 'iou-borrow',
                question: 'How to Borrow Money from someone?',
                summary: 'Record receiving cash or bank transfer from a friend that you need to repay later.',
                badge: 'Borrowing',
                steps: [
                    {
                        id: 'iou-borrow-1',
                        stepNumber: 1,
                        title: 'Tap "Transfer" on Dashboard',
                        summary: 'Borrowing money is recorded as a Transfer from their IOU account into your Bank or Cash.',
                        detailedWalkthrough: [
                            'Open Dashboard.',
                            'Tap "Transfer" in the account header bar, or tap "+" and choose Transfer.'
                        ]
                    },
                    {
                        id: 'iou-borrow-2',
                        stepNumber: 2,
                        title: 'Set "From" Account to the Person\'s IOU Account',
                        summary: 'Select the friend who lent you the money as the source.',
                        detailedWalkthrough: [
                            'In the "From Account" dropdown, select the person (e.g. "Priya").',
                            'This reduces their balance into negative territory, marking that you owe them.'
                        ]
                    },
                    {
                        id: 'iou-borrow-3',
                        stepNumber: 3,
                        title: 'Set "To" Account to your Bank or Cash',
                        summary: 'Select where the received funds entered (e.g. your Bank account).',
                        detailedWalkthrough: [
                            'In the "To Account" dropdown, choose your Bank or Cash account.',
                            'Enter the borrowed amount (e.g. ₹5,000).',
                            'Tap "Save Transfer".'
                        ],
                        example: 'Your Bank balance increases by ₹5,000, and Priya\'s IOU balance becomes -₹5,000 (You owe Priya ₹5,000).',
                        tip: 'Transfers do not count as Income, keeping your true monthly earnings accurate.'
                    }
                ]
            },
            {
                id: 'iou-payback',
                question: 'How to Pay Back money you borrowed (Settling your debt)?',
                summary: 'Record when you repay a friend to bring your debt back to zero.',
                badge: 'Settlement',
                steps: [
                    {
                        id: 'iou-payback-1',
                        stepNumber: 1,
                        title: 'Verify the Amount Owed',
                        summary: 'Check the person\'s account card. It will show a negative balance (e.g. -₹1,000).',
                        detailedWalkthrough: [
                            'On Dashboard or Accounts screen, locate the friend\'s IOU account.',
                            'Note down the amount you owe them.'
                        ]
                    },
                    {
                        id: 'iou-payback-2',
                        stepNumber: 2,
                        title: 'Initiate a Transfer to the IOU Account',
                        summary: 'Transfer funds from your Bank/Cash back to their IOU account.',
                        detailedWalkthrough: [
                            'Tap "Transfer" on the Dashboard.',
                            'Set "From Account" = Your Bank or Cash account.',
                            'Set "To Account" = The Friend\'s IOU Account.',
                            'Enter the repayment amount.',
                            'Add a note (e.g. "Repaid borrowed amount via GPay").',
                            'Tap "Save Transfer".'
                        ],
                        example: 'If Priya had -₹1,000 and you transfer ₹1,000 from Bank to Priya, her IOU balance becomes ₹0.00 (Fully Settled!).',
                        tip: 'You can make partial repayments (e.g. transfer ₹400 now, remaining debt becomes -₹600).'
                    }
                ]
            },
            {
                id: 'iou-receive-payback',
                question: 'How to record when a friend pays you back?',
                summary: 'Record receiving repayment for money you previously lent to a friend.',
                badge: 'Settlement',
                steps: [
                    {
                        id: 'iou-receive-payback-1',
                        stepNumber: 1,
                        title: 'Initiate a Transfer from the IOU Account',
                        summary: 'Transfer funds from their IOU account into your Bank or Cash account.',
                        detailedWalkthrough: [
                            'Tap "Transfer" on the Dashboard.',
                            'Set "From Account" = The Friend\'s IOU Account (who is paying you back).',
                            'Set "To Account" = Your Bank or Cash account (where you received the money).',
                            'Enter the amount received.',
                            'Tap "Save Transfer".'
                        ],
                        example: 'If Rahul owed you +₹1,500 and transfers ₹1,500 to your Bank, transferring from Rahul to Bank adds ₹1,500 to Bank and reduces Rahul\'s balance to ₹0.00.',
                        note: 'This moves the asset from an IOU receivable into your liquid cash/bank balance without double-counting income.'
                    }
                ]
            },
            {
                id: 'iou-they-paid-for-me',
                question: 'How does "They paid for me" work (Category Expense + IOU)?',
                summary: 'Record expenses where a friend paid the bill on your behalf, tracking both the expense category and your debt to them.',
                badge: 'Expense Split',
                steps: [
                    {
                        id: 'iou-they-paid-for-me-1',
                        stepNumber: 1,
                        title: 'Tap "+" to Add a New Expense',
                        summary: 'Start adding an expense just like any normal transaction.',
                        detailedWalkthrough: [
                            'Tap "+" on Dashboard.',
                            'Select "Expense" tab at top.',
                            'Enter the amount of your share (e.g. ₹600).'
                        ]
                    },
                    {
                        id: 'iou-they-paid-for-me-2',
                        stepNumber: 2,
                        title: 'Select Category and the Friend\'s IOU Account',
                        summary: 'Choose the true category (e.g., Food & Dining) and select the person who paid for you.',
                        detailedWalkthrough: [
                            'Choose the expense category (e.g., Dining, Movies, Groceries).',
                            'In the Account dropdown or "They paid for me" toggle, select the Friend\'s IOU Account.',
                            'Add a title like "Dinner at Olive Garden (paid by Rohit)".'
                        ]
                    },
                    {
                        id: 'iou-they-paid-for-me-3',
                        stepNumber: 3,
                        title: 'Save Transaction & Inspect Analysis',
                        summary: 'CleverCash records the expense in your spending reports and updates the IOU debt.',
                        detailedWalkthrough: [
                            'In Analytics, this ₹600 appears under Food & Dining spending.',
                            'In Accounts, Rohit\'s IOU balance reflects -₹600 (You owe Rohit ₹600).',
                            'On the Dashboard ledger, the transaction displays both the category logo and the handshake IOU badge.'
                        ],
                        tip: 'When you later pay back Rohit via Transfer, your Food & Dining expense is NOT duplicated!'
                    }
                ]
            }
        ]
    },
    {
        id: 'accounts',
        title: 'Accounts & Balance Management',
        icon: 'wallet-outline',
        color: '#3b82f6',
        description: 'Managing Bank, Cash, Credit Cards, starting balances, and account reordering.',
        questions: [
            {
                id: 'accounts-types',
                question: 'What account types are supported and what are their purposes?',
                summary: 'CleverCash supports Bank, Cash, Credit Card, and IOU account types with distinct behaviors.',
                badge: 'Overview',
                steps: [
                    {
                        id: 'accounts-types-1',
                        stepNumber: 1,
                        title: 'Bank Accounts (Savings, Checking, Salary)',
                        summary: 'Liquid bank balances where income is deposited and bills are paid.',
                        detailedWalkthrough: [
                            'Track individual bank accounts (e.g., HDFC, SBI, Chase).',
                            'Positive balance represents your available money.',
                            'Included in Liquid Net Worth.'
                        ]
                    },
                    {
                        id: 'accounts-types-2',
                        stepNumber: 2,
                        title: 'Cash Accounts (Wallet, Physical Currency)',
                        summary: 'Track physical cash in your wallet, drawer, or travel envelope.',
                        detailedWalkthrough: [
                            'ATM cash withdrawals are recorded as a Transfer: Bank → Cash.',
                            'Cash expenses directly deduct from this account.'
                        ]
                    },
                    {
                        id: 'accounts-types-3',
                        stepNumber: 3,
                        title: 'Credit Card Accounts',
                        summary: 'Track revolving credit limits and credit card expenses.',
                        detailedWalkthrough: [
                            'Expenses paid via credit card reduce the card balance into negative.',
                            'A negative balance of -₹12,000 represents your current outstanding statement due.',
                            'Paying your credit card bill is recorded as a Transfer: Bank → Credit Card (restoring the balance to ₹0).'
                        ],
                        tip: 'Credit card debts are subtracted when calculating Liquid Net Worth.'
                    },
                    {
                        id: 'accounts-types-4',
                        stepNumber: 4,
                        title: 'IOU Accounts',
                        summary: 'Peer-to-peer lending and borrowing records for individuals.',
                        detailedWalkthrough: [
                            'Positive = They owe you. Negative = You owe them.'
                        ]
                    }
                ]
            },
            {
                id: 'accounts-reorder',
                question: 'How to prioritize and reorder accounts on the Dashboard?',
                summary: 'Arrange accounts in whatever order matters most to you using intuitive drag-and-drop handles.',
                badge: 'Customization',
                steps: [
                    {
                        id: 'accounts-reorder-1',
                        stepNumber: 1,
                        title: 'Open Manage Accounts Screen',
                        summary: 'Navigate to Accounts tab or Settings → Manage Accounts.',
                        detailedWalkthrough: [
                            'You will see your list of accounts displayed in cards with a drag grip handle on the left.'
                        ]
                    },
                    {
                        id: 'accounts-reorder-2',
                        stepNumber: 2,
                        title: 'Press & Drag the Grip Handle',
                        summary: 'Long press and drag any account card up or down.',
                        detailedWalkthrough: [
                            'Drag your primary bank account to the very top so it appears first in transaction forms.',
                            'Release your finger; the new order is automatically saved.'
                        ]
                    }
                ]
            },
            {
                id: 'accounts-delete-data',
                question: 'How to delete an account or delete account data with rollback?',
                summary: 'Safe data deletion options with rollback for connected transfers and confirmation validation.',
                badge: 'Data Safety',
                steps: [
                    {
                        id: 'accounts-delete-data-1',
                        stepNumber: 1,
                        title: 'Single Account Options (Edit Dialog)',
                        summary: 'Tap any account card to edit its name, type, balance, or delete it.',
                        detailedWalkthrough: [
                            'Tap the account card.',
                            'You can choose "Delete or Clear Account Data".',
                            'Choose between completely deleting the account or resetting balance to ₹0 while clearing transactions.'
                        ]
                    },
                    {
                        id: 'accounts-delete-data-2',
                        stepNumber: 2,
                        title: 'Delete Account Data Feature (Bulk or Single)',
                        summary: 'Accessible from Manage Accounts header or Settings → Danger Zone.',
                        detailedWalkthrough: [
                            'Tap "Delete Account Data".',
                            'Select the specific account(s) you wish to clean up.',
                            'The dialog calculates all affected transactions and external transfers with a clear transaction count icon.',
                            'Toggle "Rollback Connected Accounts" to restore transferred funds to other accounts.',
                            'Type "confirm" to validate and permanently delete.'
                        ],
                        note: 'Typing "confirm" prevents accidental data loss.'
                    }
                ]
            },
            {
                id: 'accounts-fix-balances',
                question: 'Where is Fix Balances & History and when should I use it?',
                summary: 'Located at the end of the Navigation Drawer financial tools for rare manual balance reconciliation.',
                badge: 'Maintenance',
                steps: [
                    {
                        id: 'accounts-fix-balances-1',
                        stepNumber: 1,
                        title: 'Open from the Navigation Drawer',
                        summary: 'Open the top-right Drawer and scroll to the bottom of Financial Data.',
                        detailedWalkthrough: [
                            'Daily items (Accounts, Budgets, Scheduled Payments, IOU & Peer Debts, Categories, Activity) appear first.',
                            'Export Statements, Recycle Bin, and "Fix Balances & History" appear at the bottom so everyday navigation stays clean.',
                            'Use Fix Balances only if you want to inspect historical adjustment entries or resolve a missing balance gap.'
                        ]
                    }
                ]
            }
        ]
    },
    {
        id: 'transactions',
        title: 'Transactions & Expense Tracking',
        icon: 'credit-card-plus-outline',
        color: '#10b981',
        description: 'Adding income/expense, category tagging, transfers, and ledger navigation.',
        questions: [
            {
                id: 'tx-add',
                question: 'How to add an Income or Expense transaction?',
                summary: 'Quickly log daily spending or incoming salary/freelance revenue.',
                badge: 'Basics',
                steps: [
                    {
                        id: 'tx-add-1',
                        stepNumber: 1,
                        title: 'Tap "+" for Focused Add Transaction & Transfer',
                        summary: 'Opens Quick Add focused equally on Add Expense and Transfer Funds, plus Add Income and Record IOU.',
                        detailedWalkthrough: [
                            'Tap the floating "+" button on Dashboard to choose between Add Expense, Transfer Funds, Add Income, or Record IOU.',
                            'Use the compact QR + UPI icon pill in the header whenever you want to launch Pay via UPI or scan a UPI QR code.',
                            'Inside Add Transaction, switch seamlessly between Expense, Income, and Transfer at the top.'
                        ]
                    },
                    {
                        id: 'tx-add-2',
                        stepNumber: 2,
                        title: 'Enter Title & Select Category',
                        summary: 'Type what you bought and pick the matching category.',
                        detailedWalkthrough: [
                            'Enter a title like "Coffee with friends" or "Supermarket run".',
                            'Tap any category icon to assign it from your custom categories, or leave empty.'
                        ],
                        tip: 'Categories help power your visual analytics and spending breakdowns.'
                    },
                    {
                        id: 'tx-add-3',
                        stepNumber: 3,
                        title: 'Select Account, Date & Time',
                        summary: 'Choose the payment account and adjust date if logging an earlier transaction.',
                        detailedWalkthrough: [
                            'Pick which Bank, Cash, or Credit Card was used.',
                            'By default, current date/time in your selected timezone is filled.',
                            'Tap the date/time chip if you want to backdate the entry.',
                            'Tap "Save Transaction".'
                        ]
                    }
                ]
            },
            {
                id: 'tx-transfer',
                question: 'How to transfer money between accounts (ATM, UPI, Credit Card)?',
                summary: 'Move funds between your own accounts without distorting monthly expense metrics.',
                badge: 'Transfers',
                steps: [
                    {
                        id: 'tx-transfer-1',
                        stepNumber: 1,
                        title: 'Open Transfer Funds at Equal Priority',
                        summary: 'Access Transfer Funds directly alongside Add Expense from "+" or inside Add Transaction.',
                        detailedWalkthrough: [
                            'Tap "+" -> "Transfer Funds", or pick "Transfer" in the Expense | Income | Transfer bar.',
                            'Set "From Account" (e.g. Bank Account) and "To Account" (e.g. Cash Wallet, or Credit Card to pay your bill).',
                            'Enter the amount and save.'
                        ],
                        example: 'ATM Withdrawal: Transfer from HDFC Bank to Cash Wallet. Your Bank drops by ₹5,000, Cash increases by ₹5,000.',
                        note: 'Transfers are strictly internal asset movements and are excluded from expense analytics.'
                    }
                ]
            },
            {
                id: 'tx-upi-qr',
                question: 'How to Scan a QR Code or Pay via UPI from Add Transaction?',
                summary: 'Use the compact QR + UPI icon button in Quick Add or Add Transaction to open the full Pay via UPI sheet.',
                badge: 'QR & UPI',
                steps: [
                    {
                        id: 'tx-upi-qr-1',
                        stepNumber: 1,
                        title: 'Tap the Combined QR + UPI Icon',
                        summary: 'Located compactly in the Quick Add header and Add Transaction top bar.',
                        detailedWalkthrough: [
                            'Tap the compact QR + UPI logo button to open the Pay via UPI sheet without cluttering Add Transaction.',
                            'Tap "Scan Any UPI QR Code" at the top of Pay via UPI, pick a recent payee, or type any UPI ID/amount.',
                            'Select Paid From Account & Category, launch GPay / PhonePe / Paytm / BHIM, and confirm to record the expense automatically when returning to CleverCash.'
                        ],
                        tip: 'Scanning a merchant QR pre-fills payee name, VPA, and amount automatically.'
                    }
                ]
            },
            {
                id: 'tx-subtext-mode',
                question: 'What is Transaction Balance Subtext in Settings?',
                summary: 'Customize the subtext displayed under each transaction on the Dashboard ledger.',
                badge: 'Settings',
                steps: [
                    {
                        id: 'tx-subtext-1',
                        stepNumber: 1,
                        title: 'Available Modes',
                        summary: 'Go to Settings → Transaction Balance Subtext to choose your preferred display.',
                        detailedWalkthrough: [
                            'Affected Account (Default): Shows the account\'s balance right after this transaction occurred (e.g. "HDFC: ₹12,500").',
                            'Liquid Net Worth: Shows your overall liquid net worth after this transaction (e.g. "Total: ₹45,200").',
                            'Type Total: Shows the total balance for this account type (e.g. "Bank Total: ₹28,000").'
                        ]
                    }
                ]
            }
        ]
    },
    {
        id: 'analytics',
        title: 'Analytics, Budgets & Net Worth',
        icon: 'chart-donut',
        color: '#f59e0b',
        description: 'Visual category spending charts, custom timeframe filters, and debt analysis.',
        questions: [
            {
                id: 'analytics-filtering',
                question: 'How to analyze spending over custom timeframes (e.g. 7, 30, 90, 365 days)?',
                summary: 'Filter your analytics by any custom day count or presets.',
                badge: 'Timeframes',
                steps: [
                    {
                        id: 'analytics-filtering-1',
                        stepNumber: 1,
                        title: 'Open Analytics Screen',
                        summary: 'Tap the Analytics tab in the bottom bar.',
                        detailedWalkthrough: [
                            'Tap the quick filter pills (Last 7 Days, Last 30 Days, 90 Days, This Year, All Time).',
                            'Or tap the custom days input box and type any number (e.g. "14" or "45") to instantly render charts strictly for that period.'
                        ],
                        tip: 'All category charts, income vs expense breakdowns, and average daily spend update in real-time.'
                    }
                ]
            },
            {
                id: 'analytics-net-worth',
                question: 'How is Liquid Net Worth calculated in CleverCash?',
                summary: 'Understand the exact formula used to compute your total financial position.',
                badge: 'Formula',
                steps: [
                    {
                        id: 'analytics-net-worth-1',
                        stepNumber: 1,
                        title: 'Net Worth Calculation Formula',
                        summary: 'Liquid Assets minus Current Liabilities.',
                        detailedWalkthrough: [
                            '(+) All Bank Account balances',
                            '(+) All Cash Wallet balances',
                            '(+) Money Owed to You (Positive IOU balances)',
                            '(-) Outstanding Credit Card dues (Negative credit balances)',
                            '(-) Money You Owe to Others (Negative IOU balances)'
                        ],
                        note: 'This gives you a 100% accurate snapshot of your actual liquid wealth at any given moment.'
                    }
                ]
            }
        ]
    },
    {
        id: 'backup',
        title: 'Backups, Cloud Sync & Data Security',
        icon: 'cloud-sync',
        color: '#06b6d4',
        description: 'Google Drive auto-backups, retention policies, encrypted local exports, and restore warnings.',
        questions: [
            {
                id: 'backup-auto',
                question: 'How does Google Drive Auto-Backup work?',
                summary: 'Keep your financial data backed up automatically in your personal Google Drive.',
                badge: 'Auto-Backup',
                steps: [
                    {
                        id: 'backup-auto-1',
                        stepNumber: 1,
                        title: 'Connect Google Drive Account',
                        summary: 'Go to Settings → Backup & Restore Options → Link your Google Drive account.',
                        detailedWalkthrough: [
                            'Tap "Connect Google Drive".',
                            'Sign in securely with your Google account.',
                            'CleverCash only requests access to its own app data folder on your Drive.'
                        ]
                    },
                    {
                        id: 'backup-auto-2',
                        stepNumber: 2,
                        title: 'Enable Auto-Backup & Set Encryption Key',
                        summary: 'Turn on the Auto-Backup toggle and choose your secure password.',
                        detailedWalkthrough: [
                            'Choose frequency (1 to 7 days, e.g. every 1 day or every 3 days).',
                            'Enter your personal encryption password (minimum 4 characters).',
                            'Your database is encrypted locally with AES-256 before upload.'
                        ],
                        note: 'CleverCash cannot decrypt your backup without this password. Be sure to remember it!'
                    },
                    {
                        id: 'backup-auto-3',
                        stepNumber: 3,
                        title: 'Automatic Retention Policy Cleanup',
                        summary: 'CleverCash automatically cleans up backups older than your retention period.',
                        detailedWalkthrough: [
                            'Choose retention days (default 7 days).',
                            'Older backups beyond the retention period are pruned automatically.',
                            'Safety Rule: The system ALWAYS preserves at least the 2 most recent backups regardless of age so you never lose your data.'
                        ],
                        tip: 'You can tap "Back Up Now" at any time in Settings to trigger an immediate encrypted cloud backup.'
                    }
                ]
            },
            {
                id: 'backup-restore',
                question: 'How to Restore from Google Drive or Local File (with Data Safety Warning)?',
                summary: 'Restore your database from an encrypted cloud or local .enc backup file.',
                badge: 'Restore',
                steps: [
                    {
                        id: 'backup-restore-1',
                        stepNumber: 1,
                        title: 'Select Backup Source',
                        summary: 'Settings → Restore from Google Drive, or Restore Local File.',
                        detailedWalkthrough: [
                            'For Google Drive: The app fetches your available backups and lets you pick the desired timestamp.',
                            'For Local File: Pick a previously exported .enc file from your device files.'
                        ]
                    },
                    {
                        id: 'backup-restore-2',
                        stepNumber: 2,
                        title: 'Data Replacement Safety Warning',
                        summary: 'If existing accounts or transactions exist on your device, CleverCash displays an explicit warning.',
                        detailedWalkthrough: [
                            'Warning Banner: "Existing data was found on this device. Restoring this backup will replace current accounts and transactions, and you will lose access if you continue."',
                            'Confirmation Prompt: If data exists, an Alert will require you to tap "Replace & Restore" before overwriting.',
                            'If the app database is completely empty (e.g. fresh install on a new phone), it restores directly without warning prompts.'
                        ],
                        note: 'Always export a manual local backup first if you want to keep a snapshot of current data before restoring.'
                    },
                    {
                        id: 'backup-restore-3',
                        stepNumber: 3,
                        title: 'Enter Decryption Password & Load',
                        summary: 'Enter the password used during export to decrypt and initialize the database.',
                        detailedWalkthrough: [
                            'Type the password and tap Decrypt.',
                            'The database is reloaded, and all your accounts, transactions, and categories are restored instantly.'
                        ]
                    }
                ]
            }
        ]
    },
    {
        id: 'security',
        title: 'App Lock, Themes & Preferences',
        icon: 'shield-lock-outline',
        color: '#6366f1',
        description: 'Biometric lock, 6-digit fallback PIN, Dark/Light theme mode, and timezone configuration.',
        questions: [
            {
                id: 'security-lock',
                question: 'How to enable App Lock with Biometrics & PIN?',
                summary: 'Protect your financial privacy with Face ID, fingerprint, or a 6-digit security PIN.',
                badge: 'Security',
                steps: [
                    {
                        id: 'security-lock-1',
                        stepNumber: 1,
                        title: 'Toggle App Lock in Settings',
                        summary: 'Go to Settings → Security section.',
                        detailedWalkthrough: [
                            'Turn on the "App Lock" switch.',
                            'Set a secure 6-digit fallback PIN and confirm it.',
                            'Once enabled, biometric authentication (Fingerprint or Face ID) will be used automatically when opening the app, with the 6-digit PIN as fallback.'
                        ]
                    },
                    {
                        id: 'security-lock-2',
                        stepNumber: 2,
                        title: 'Changing your App PIN',
                        summary: 'Tap "Change PIN" under the App Lock row in Settings.',
                        detailedWalkthrough: [
                            'Enter your current 6-digit PIN for verification.',
                            'Enter and confirm your new 6-digit PIN.'
                        ]
                    }
                ]
            },
            {
                id: 'security-theme',
                question: 'How to switch between Light Theme, Dark Theme, and System Default?',
                summary: 'Customize the visual style for daylight or comfortable night-time viewing.',
                badge: 'Appearance',
                steps: [
                    {
                        id: 'security-theme-1',
                        stepNumber: 1,
                        title: 'Select App Theme',
                        summary: 'Go to Settings → App Preferences → App Theme.',
                        detailedWalkthrough: [
                            'Light Theme: Crisp white backgrounds, elevated cards, high contrast.',
                            'Dark Theme: Deep dark slate backgrounds, gentle accents, low eye strain.',
                            'System Default: Automatically matches your phone\'s OS setting.'
                        ]
                    }
                ]
            },
            {
                id: 'security-timezone',
                question: 'How to change the App Timezone?',
                summary: 'Ensure transaction timestamps and date filters match your geographical location.',
                badge: 'Localization',
                steps: [
                    {
                        id: 'security-timezone-1',
                        stepNumber: 1,
                        title: 'Open Timezone Settings',
                        summary: 'Settings → App Preferences → Timezone.',
                        detailedWalkthrough: [
                            'Choose from supported timezones (e.g. India Standard Time UTC+05:30, US Eastern, US Pacific, UTC, etc.).',
                            'Transactions and date-time filters will format according to your chosen timezone.'
                        ]
                    }
                ]
            }
        ]
    },
    {
        id: 'split-groups',
        title: 'Split Groups & Shared Expenses',
        icon: 'account-group-outline',
        color: '#ec4899',
        description: 'Collaborative bill splitting and balance tracking for trips, roommates, and events.',
        questions: [
            {
                id: 'split-groups-overview',
                question: 'How does the Split Groups feature work?',
                summary: 'Split Groups allow you and your friends to pool expenses together, calculate shared debts, and settle payments in real time.',
                badge: 'Getting Started',
                steps: [
                    {
                        id: 'split-groups-1',
                        stepNumber: 1,
                        title: 'Sign in with Google',
                        summary: 'Split Groups use Google authentication to link you with your friends securely.',
                        detailedWalkthrough: [
                            'Open the Groups tab in the bottom bar.',
                            'Tap "Sign in with Google" to connect your account.',
                            'Your personal CleverCash transactions remain 100% offline and private. Only groups you create or join sync to the cloud.'
                        ]
                    },
                    {
                        id: 'split-groups-2',
                        stepNumber: 2,
                        title: 'Create or Join a Group',
                        summary: 'Start a group for a trip or room, or join one with a 6-character code.',
                        detailedWalkthrough: [
                            'Tap "New Group", enter a name (e.g., "Goa Trip" or "Flat 402"), pick an emoji, and create.',
                            'To join someone else\'s group, tap "Join Group" and enter the 6-character invite code.',
                            'Share the invite code with other members by tapping the Info (ℹ️) button in group details.'
                        ],
                        tip: 'You can copy or share the invite code directly via WhatsApp or any messaging app.'
                    },
                    {
                        id: 'split-groups-3',
                        stepNumber: 3,
                        title: 'Add Expenses & Split',
                        summary: 'Log what you paid for, choose an icon category, and pick who shares the bill.',
                        detailedWalkthrough: [
                            'Open your group and tap the "+" button.',
                            'Enter what it was for (e.g. Dinner, Groceries) and the total amount.',
                            'Select which group members are included in this expense split.',
                            'CleverCash divides the cost equally and calculates who owes what.'
                        ],
                        example: 'If you pay ₹1,200 for dinner among 4 members, each owes ₹300, and your net credit increases by ₹900.'
                    },
                    {
                        id: 'split-groups-4',
                        stepNumber: 4,
                        title: 'Settling Group Splits',
                        summary: 'Mark splits as paid when someone sends you their share.',
                        detailedWalkthrough: [
                            'In the group expenses list, each split shows who has paid.',
                            'As the payer, simply tap on any unpaid split chip to mark it as settled (✓).',
                            'The group balances update immediately across everyone\'s phones.'
                        ]
                    }
                ],
                additionalNotes: [
                    'Group creators can delete the group when all expenses are cleared.',
                    'Non-creator members can leave a group from the group info sheet.'
                ]
            }
        ]
    },
    {
        id: 'budgets',
        title: 'Category Budgets & Spending Limits',
        icon: 'wallet-travel',
        color: '#0284c7',
        description: 'Set weekly, monthly, and yearly budgets for categories to stay within your spending targets.',
        questions: [
            {
                id: 'budgets-overview',
                question: 'How do category budgets work in CleverCash?',
                summary: 'Category budgets allow you to set maximum spending limits for any category on a weekly, monthly (default), or yearly basis.',
                badge: 'Budgeting',
                steps: [
                    {
                        id: 'budgets-overview-1',
                        stepNumber: 1,
                        title: 'Select Your Budget Period',
                        summary: 'Choose between Monthly (default), Weekly, or Yearly cycles.',
                        detailedWalkthrough: [
                            'Open the Drawer Navigation and tap on "Category Budgets" under FINANCIAL DATA.',
                            'Switch between the Weekly, Monthly, and Yearly tabs at the top.',
                            'Monthly is the default cycle, resetting automatically on the 1st of each month.',
                            'Weekly resets on Monday 00:00, and Yearly resets on January 1st.'
                        ],
                        tip: 'You can set different limits for the same category across multiple periods (e.g. ₹1,000 weekly and ₹4,000 monthly).'
                    },
                    {
                        id: 'budgets-overview-2',
                        stepNumber: 2,
                        title: 'Add a Category Budget',
                        summary: 'Pick a category and assign your maximum spending limit.',
                        detailedWalkthrough: [
                            'Tap the "+ New Budget" floating button or "Add Budget".',
                            'Select the category (e.g. Food, Groceries, Shopping, Transport).',
                            'Enter your target budget limit in Rupees (use the quick presets like ₹1k, ₹2k, ₹5k, ₹10k for convenience).',
                            'Tap "Save Budget" to activate tracking immediately.'
                        ]
                    },
                    {
                        id: 'budgets-overview-3',
                        stepNumber: 3,
                        title: 'Understand Status Colors & Warnings',
                        summary: 'Progress bars dynamically change color to warn you before you overspend.',
                        detailedWalkthrough: [
                            '🟢 Green (On Track): Less than 75% of the allocated budget has been spent.',
                            '🟡 Amber (Caution): Between 75% and 99% used. You are approaching your target limit.',
                            '🔴 Red (Over Budget): 100% or more spent. CleverCash alerts you with the exact amount exceeded.'
                        ],
                        example: 'If your Food budget is ₹5,000 and you have spent ₹4,200 (84%), the bar turns amber with "Caution • ₹800 left".'
                    },
                    {
                        id: 'budgets-overview-4',
                        stepNumber: 4,
                        title: 'Budget Bars on the Analytics Screen',
                        summary: 'See your real-time budget progress directly on top of the Analytics screen.',
                        detailedWalkthrough: [
                            'Go to the Analytics tab from the bottom navigation.',
                            'The Budget Progress widget is prominently placed right below the date filters.',
                            'It displays your overall spent vs limit, plus individual category progress bars.',
                            'Tap "Manage ›" to jump straight into the Manage Budgets screen.'
                        ]
                    }
                ],
                additionalNotes: [
                    'Budgets apply only to EXPENSE transactions (income and transfers do not consume your budget).',
                    'Deleting a budget removes the spending target but does NOT delete your logged transactions.'
                ]
            }
        ]
    }
,
    {
        "id": "schedules",
        "title": "Recurring & Scheduled Payments",
        "icon": "calendar-clock",
        "color": "#10b981",
        "description": "Automate recurring rent, salary, SIP investments, and utility bills with smart due-date reminders.",
        "questions": [
            {
                "id": "schedules-create",
                "question": "How to create an automated recurring payment or bill?",
                "summary": "Schedule future expenses, income, or transfers to repeat daily, weekly, monthly, or yearly.",
                "badge": "Automation",
                "steps": [
                    {
                        "id": "schedules-create-1",
                        "stepNumber": 1,
                        "title": "Open Scheduled Payments Screen",
                        "summary": "Navigate via the navigation drawer or the floating \"+\" action button.",
                        "detailedWalkthrough": [
                            "Open the left Drawer and tap \"Scheduled Payments\" under FINANCIAL DATA.",
                            "Alternatively, tap the floating \"+\" button on the Dashboard and choose \"Schedule Payment\"."
                        ]
                    },
                    {
                        "id": "schedules-create-2",
                        "stepNumber": 2,
                        "title": "Select Transaction Type & Details",
                        "summary": "Fill in title, amount, category, and paying account.",
                        "detailedWalkthrough": [
                            "Choose Expense (e.g. Rent, Subscriptions), Income (e.g. Salary, Freelance retainer), or Transfer (e.g. Monthly Savings).",
                            "Enter a descriptive title, amount, category, and source/destination account."
                        ]
                    },
                    {
                        "id": "schedules-create-3",
                        "stepNumber": 3,
                        "title": "Set Frequency & Schedule Date",
                        "summary": "Choose how often the transaction repeats and the start date.",
                        "detailedWalkthrough": [
                            "Daily: Repeats every single day.",
                            "Weekly: Repeats every 7 days on the selected weekday.",
                            "Monthly: Repeats on the same calendar day every month (default).",
                            "Yearly: Repeats once per year on the anniversary date."
                        ]
                    },
                    {
                        "id": "schedules-create-4",
                        "stepNumber": 4,
                        "title": "Auto-Execute vs Reminder Only",
                        "summary": "Decide whether CleverCash should record the transaction automatically or prompt you first.",
                        "detailedWalkthrough": [
                            "Toggle \"Auto-Execute\" ON: The transaction is automatically posted to your ledger when the due date arrives.",
                            "Leave \"Auto-Execute\" OFF: CleverCash sends you a notification reminder, letting you manually confirm or skip."
                        ],
                        "tip": "Scheduled transfers work great for automated monthly savings from Bank to Cash or Investment accounts."
                    }
                ]
            },
            {
                "id": "schedules-execution",
                "question": "How do scheduled transactions execute and send alerts?",
                "summary": "CleverCash runs automated on-device checks and notifies you on the due date.",
                "badge": "Execution",
                "steps": [
                    {
                        "id": "schedules-execution-1",
                        "stepNumber": 1,
                        "title": "Due Date Notification",
                        "summary": "You receive an on-device alert when a recurring bill is due.",
                        "detailedWalkthrough": [
                            "A notification appears on your phone alerting you of the scheduled transaction amount and details.",
                            "If auto-execution is disabled, tapping the notification opens the schedule to confirm."
                        ]
                    },
                    {
                        "id": "schedules-execution-2",
                        "stepNumber": 2,
                        "title": "Automatic Ledger Recording",
                        "summary": "Auto-executed items update balances seamlessly.",
                        "detailedWalkthrough": [
                            "The transaction is inserted into your active transaction history.",
                            "Account balances and category budget limits are recalculated automatically."
                        ]
                    },
                    {
                        "id": "schedules-execution-3",
                        "stepNumber": 3,
                        "title": "Managing Active Schedules",
                        "summary": "Edit, pause, or delete any schedule from the Scheduled Payments list.",
                        "detailedWalkthrough": [
                            "Tap any active schedule in \"Scheduled Payments\".",
                            "You can change the amount, adjust the next due date, or delete the recurring schedule entirely."
                        ]
                    }
                ]
            },
            {
                id: 'accounts-modes',
                question: 'What is Single Account Mode vs Multi Account Mode?',
                summary: 'Single Account Mode shows a unified total balance, while Multi Account Mode breaks down Bank, Cash, and Credit accounts.',
                badge: 'Overview Modes',
                steps: [
                    {
                        id: 'accounts-modes-1',
                        stepNumber: 1,
                        title: 'Single Account Mode (Simplified Net View)',
                        summary: 'Ideal for users who want to log transactions without worrying about which bank or wallet was used.',
                        detailedWalkthrough: [
                            'The Dashboard displays your unified Net Balance prominently at the top.',
                            'All transactions directly impact this single balance.',
                            'Account dropdown selectors in transaction forms are streamlined for maximum speed.'
                        ],
                        tip: 'Best for students or anyone who manages one primary balance and wants rapid logging.'
                    },
                    {
                        id: 'accounts-modes-2',
                        stepNumber: 2,
                        title: 'Multi Account Mode (Full Fintech Ledger)',
                        summary: 'Separates Bank balances, physical Cash in wallet, and revolving Credit Cards.',
                        detailedWalkthrough: [
                            'Gives you individual account cards with custom icons and balance totals.',
                            'Enables Fund Transfers between accounts (e.g. Bank to Cash ATM withdrawal, or paying Credit Card bill from Bank).',
                            'Dashboard allows switching between All Accounts, Bank, or Cash views with custom drag-and-drop reordering.'
                        ]
                    },
                    {
                        id: 'accounts-modes-3',
                        stepNumber: 3,
                        title: 'How to Switch Modes',
                        summary: 'Toggle between Single and Multi Account modes anytime without losing data.',
                        detailedWalkthrough: [
                            'Go to Settings > Appearance & Display, or tap the balance view toggle directly on the Dashboard header.',
                            'Switching modes does NOT delete or alter any existing transactions or account records.'
                        ]
                    }
                ]
            },
            {
                id: 'backup-custom-freq',
                question: 'How to set custom backup frequency in days and cloud retention policy?',
                summary: 'Set custom intervals in days for automatic backups and configure automatic cleanup of old cloud copies.',
                badge: 'Cloud Sync',
                steps: [
                    {
                        id: 'backup-custom-freq-1',
                        stepNumber: 1,
                        title: 'Open Backup Frequency Dialog',
                        summary: 'Go to Settings > Backup & Cloud Sync > "Backup Frequency".',
                        detailedWalkthrough: [
                            'Tap on the "Backup Frequency" row under GOOGLE DRIVE AUTO-BACKUP.',
                            'Choose quick presets (Every Day, Every Week, Every Month) or enter a custom day interval in the text input (e.g. 3, 5, 14 days).',
                            'Tap "Save" to apply your custom schedule immediately.'
                        ]
                    },
                    {
                        id: 'backup-custom-freq-2',
                        stepNumber: 2,
                        title: 'Set Cloud Retention Policy',
                        summary: 'Automatically delete older backups to save Google Drive storage.',
                        detailedWalkthrough: [
                            'Tap "Cloud Retention Policy" under GOOGLE DRIVE AUTO-BACKUP.',
                            'Enter the retention days (e.g. 7 days, 30 days).',
                            'CleverCash automatically purges older backups while always preserving at least the 2 newest versions for safety.'
                        ]
                    },
                    {
                        id: 'backup-custom-freq-3',
                        stepNumber: 3,
                        title: 'Backup After Transactions Toggle',
                        summary: 'Silently sync to Google Drive after each new transaction.',
                        detailedWalkthrough: [
                            'Turn on "Backup After Transactions" in Backup Settings.',
                            'Every time you log a transaction or transfer, CleverCash silently triggers a cloud backup in the background.'
                        ]
                    }
                ]
            },
            {
                id: 'split-upi-settle',
                question: 'How to settle group balances with 1-tap UPI payments in CleverSplit?',
                summary: 'Pay friends directly via GPay, PhonePe, or Paytm using integrated UPI links and QR codes.',
                badge: 'UPI Settlement',
                steps: [
                    {
                        id: 'split-upi-settle-1',
                        stepNumber: 1,
                        title: 'Set Up Your Primary UPI ID',
                        summary: 'Link your UPI ID in your personal profile so friends can pay you.',
                        detailedWalkthrough: [
                            'Open Settings and tap "+ Add UPI" on your user profile card.',
                            'Enter your UPI VPA (e.g., yourname@okhdfcbank or phone@paytm).',
                            'Your UPI ID automatically syncs to your group memberships so friends see a "Pay via UPI" button next to your name.'
                        ]
                    },
                    {
                        id: 'split-upi-settle-2',
                        stepNumber: 2,
                        title: 'Pay Debts via 1-Tap UPI',
                        summary: 'Directly launch your payment apps with amount and receiver prefilled.',
                        detailedWalkthrough: [
                            'Open the group settlement breakdown or tap "Settle Balance".',
                            'Tap the purple "Pay via UPI" button next to any member you owe.',
                            'CleverCash invokes standard UPI payment intents—choose Google Pay, PhonePe, Paytm, or BHIM to complete the transfer.'
                        ]
                    },
                    {
                        id: 'split-upi-settle-3',
                        stepNumber: 3,
                        title: 'Record Settlement & Send Reminders',
                        summary: 'Mark balances as settled or remind friends to pay their share.',
                        detailedWalkthrough: [
                            'Once paid, tap "Settle (Cash)" or "Record Received" to balance the ledger.',
                            'For friends who owe you, tap "Remind to Settle" to send a polite reminder message with payment details via WhatsApp or SMS.'
                        ]
                    }
                ]
            }
        ]
    },
    {
        "id": "notifications",
        "title": "Notifications & Smart Alerts",
        "icon": "bell-ring-outline",
        "color": "#f59e0b",
        "description": "Configure daily evening spending reminders, 80% & 100% budget alerts, and device previews.",
        "questions": [
            {
                "id": "notifications-types",
                "question": "What notification alerts does CleverCash provide?",
                "summary": "Stay mindful of daily spending and avoid budget overruns with intelligent on-device notifications.",
                "badge": "Alerts",
                "steps": [
                    {
                        "id": "notifications-types-1",
                        "stepNumber": 1,
                        "title": "Daily Evening Expense Reminder",
                        "summary": "Prompts you every evening to log any unrecorded cash or card purchases.",
                        "detailedWalkthrough": [
                            "Sends a gentle notification at your configured time (default 8:00 PM).",
                            "Tapping the notification opens CleverCash directly to the Quick Log screen.",
                            "Helps you never forget small daily cash payments."
                        ]
                    },
                    {
                        "id": "notifications-types-2",
                        "stepNumber": 2,
                        "title": "80% Budget Caution Alert",
                        "summary": "Warns you when spending in any category hits 80% of your allocated budget.",
                        "detailedWalkthrough": [
                            "Monitors your weekly, monthly, and yearly budgets in real time.",
                            "Sends an alert so you can pace your discretionary spending before reaching your limit."
                        ]
                    },
                    {
                        "id": "notifications-types-3",
                        "stepNumber": 3,
                        "title": "100% Budget Exceeded Alert",
                        "summary": "Urgent alert when a transaction causes you to breach 100% of your category limit.",
                        "detailedWalkthrough": [
                            "Highlights the exact amount over budget.",
                            "Helps prevent runaway expenses across Food, Shopping, or Entertainment."
                        ]
                    },
                    {
                        "id": "notifications-types-4",
                        "stepNumber": 4,
                        "title": "Scheduled Payment Due Alerts",
                        "summary": "Alerts you before or when recurring bills and subscriptions execute.",
                        "detailedWalkthrough": [
                            "Ensures you are aware of upcoming debits and maintain sufficient bank balances."
                        ]
                    }
                ]
            },
            {
                "id": "notifications-settings",
                "question": "How to configure reminder times or silence notifications?",
                "summary": "Customize your payday schedule, budget warnings, and payment reminders.",
                "badge": "Preferences",
                "steps": [
                    {
                        "id": "notifications-settings-1",
                        "stepNumber": 1,
                        "title": "Open Notification Settings",
                        "summary": "Navigate to Settings > Notifications & Alerts.",
                        "detailedWalkthrough": [
                            "From the Dashboard, open the Drawer and tap Settings.",
                            "Select \"Notifications & Alerts\"."
                        ]
                    },
                    {
                        "id": "notifications-settings-2",
                        "stepNumber": 2,
                        "title": "Customize Payday & Reminder Times",
                        "summary": "Configure your monthly salary payday date, time, and label.",
                        "detailedWalkthrough": [
                            "Tap \"Customize\" on the Salary Reminder card to pick your preferred date and time.",
                            "Changes apply immediately without needing an app restart."
                        ]
                    },
                    {
                        "id": "notifications-settings-3",
                        "stepNumber": 3,
                        "title": "Manage Scheduled & Budget Alerts + Test Notification",
                        "summary": "Toggle Budget Alerts, Quick Log shortcuts, or tap Test Notification to verify alerts.",
                        "detailedWalkthrough": [
                            "Use the switches in Notification Settings to turn individual alert types on or off.",
                            "Tap \"Test Notification\" to verify device notifications and see an unread alert appear in Activity -> Notifications.",
                            "Ensure CleverCash has notification permission enabled in your Android Settings."
                        ]
                    }
                ]
            },
            {
                "id": "notifications-inbox",
                "question": "How does the Notifications tab with Red Dot & Action Buttons in Activity work?",
                "summary": "All due bills, payday reminders, budget warnings, and group settlement alerts are tracked inside Activity -> Notifications with instant action and clear controls.",
                "badge": "Inbox",
                "steps": [
                    {
                        "id": "notifications-inbox-1",
                        "stepNumber": 1,
                        "title": "Spot Unread Alerts via Red Badge",
                        "summary": "A red badge shows unread count on the Activity tab and on the Notifications tab inside ActivityScreen.",
                        "detailedWalkthrough": [
                            "Open Activity from the bottom tab bar and tap \"Notifications\" at the top.",
                            "Unread items display a red indicator dot until you act on them or mark them read."
                        ]
                    },
                    {
                        "id": "notifications-inbox-2",
                        "stepNumber": 2,
                        "title": "Use Built-In Action & Clear Buttons",
                        "summary": "Act on alerts without searching through menus.",
                        "detailedWalkthrough": [
                            "Due Payments: Tap \"Pay Now\" to record the bill or \"Snooze 1h\" to delay it by one hour.",
                            "Payday / Budgets / Groups: Tap \"Log Salary\", \"View Budgets\", or \"Open Group\" directly from the alert card.",
                            "Clearing: Use \"Mark Read\", \"Mark All Read\", per-card \"Clear\", or the header \"Clear\" button (Clear Read Only or Clear All)."
                        ]
                    }
                ]
            }
        ]
    },
    {
        "id": "currency",
        "title": "Currencies & Number Formats",
        "icon": "cash-multiple",
        "color": "#6366f1",
        "description": "Customize currency symbols, switch between Indian (Lakhs/Crores) and International systems, and set decimals.",
        "questions": [
            {
                "id": "currency-symbol",
                "question": "How to change your primary currency symbol?",
                "summary": "Set your primary currency symbol to INR ₹, USD $, EUR €, GBP £, JPY ¥, or any custom currency.",
                "badge": "Currency",
                "steps": [
                    {
                        "id": "currency-symbol-1",
                        "stepNumber": 1,
                        "title": "Open Currency Settings",
                        "summary": "Go to Settings > Currency & Formats.",
                        "detailedWalkthrough": [
                            "Tap \"Currency & Formats\" from the Settings menu.",
                            "Browse the list of global currencies (INR, USD, EUR, GBP, JPY, CAD, AUD, and more)."
                        ]
                    },
                    {
                        "id": "currency-symbol-2",
                        "stepNumber": 2,
                        "title": "Select or Enter Custom Currency",
                        "summary": "Pick a preset or type your custom currency code/symbol.",
                        "detailedWalkthrough": [
                            "Tap any preset currency to select it.",
                            "Or use the \"Custom Symbol\" field to enter your own local currency symbol."
                        ]
                    },
                    {
                        "id": "currency-symbol-3",
                        "stepNumber": 3,
                        "title": "Instant System-Wide Update",
                        "summary": "All balances, transaction sheets, charts, and budget widgets update immediately.",
                        "detailedWalkthrough": [
                            "Existing numbers are preserved; only the displayed currency symbol changes."
                        ]
                    }
                ]
            },
            {
                "id": "currency-number-system",
                "question": "How to switch between Indian (Lakhs/Crores) and Western numeral formatting?",
                "summary": "Choose how large numbers are grouped and formatted across the entire application.",
                "badge": "Formatting",
                "steps": [
                    {
                        "id": "currency-number-system-1",
                        "stepNumber": 1,
                        "title": "Indian Numeral System (Lakhs & Crores)",
                        "summary": "Groups numbers as 1,00,000 (1 Lakh) and 1,00,00,000 (1 Crore).",
                        "detailedWalkthrough": [
                            "Ideal for Indian financial tracking and tax filing.",
                            "Applies the traditional two-digit grouping format after thousands."
                        ]
                    },
                    {
                        "id": "currency-number-system-2",
                        "stepNumber": 2,
                        "title": "Western Numeral System (Millions & Billions)",
                        "summary": "Groups numbers in standard three-digit thousands: 100,000 and 1,000,000.",
                        "detailedWalkthrough": [
                            "Standard international standard for US Dollar, Euro, British Pound, and global currencies."
                        ]
                    },
                    {
                        "id": "currency-number-system-3",
                        "stepNumber": 3,
                        "title": "Decimal Precision (0 vs 2 Decimals)",
                        "summary": "Toggle between standard financial decimals (₹1,500.50) or rounded whole numbers (₹1,500).",
                        "detailedWalkthrough": [
                            "2 Decimals: Shows exact paise or cents for bank precision.",
                            "0 Decimals: Rounds displayed amounts for a cleaner, compact interface."
                        ]
                    }
                ]
            }
        ]
    },
    {
        "id": "receipts",
        "title": "Receipts & Bill Attachments",
        "icon": "receipt-text-outline",
        "color": "#ec4899",
        "description": "Attach physical bills, invoices, and photo receipts to transactions with 100% private on-device storage.",
        "questions": [
            {
                "id": "receipts-attach",
                "question": "How to attach a receipt photo to an expense?",
                "summary": "Capture paper bills or pick invoice images from your photo gallery when logging transactions.",
                "badge": "Receipts",
                "steps": [
                    {
                        "id": "receipts-attach-1",
                        "stepNumber": 1,
                        "title": "Tap Receipt Button in Transaction Form",
                        "summary": "When logging or editing any expense, tap the \"Attach Receipt\" or camera icon.",
                        "detailedWalkthrough": [
                            "Open the Log Transaction sheet.",
                            "Scroll to the bottom and tap \"Attach Receipt\" or the camera icon."
                        ]
                    },
                    {
                        "id": "receipts-attach-2",
                        "stepNumber": 2,
                        "title": "Snap Photo or Pick from Gallery",
                        "summary": "Take a clear photo of the paper bill or choose a screenshot invoice.",
                        "detailedWalkthrough": [
                            "Choose \"Take Photo\" to capture a receipt at a restaurant, grocery store, or fuel station.",
                            "Or choose \"Choose from Gallery\" to upload a PDF screenshot or digital invoice."
                        ]
                    },
                    {
                        "id": "receipts-attach-3",
                        "stepNumber": 3,
                        "title": "Save Transaction",
                        "summary": "The thumbnail attaches immediately; tap \"Save\" to link it permanently.",
                        "detailedWalkthrough": [
                            "A thumbnail preview of the receipt appears on the transaction form.",
                            "Tap \"Save Transaction\" to store both the expense and the image locally."
                        ],
                        "tip": "Attaching receipts is invaluable for tax deductions, business expense claims, and warranty tracking."
                    }
                ]
            },
            {
                "id": "receipts-storage-privacy",
                "question": "Where are receipt images stored and are they private?",
                "summary": "Receipt photos are kept strictly in your device private application storage.",
                "badge": "Privacy",
                "steps": [
                    {
                        "id": "receipts-storage-privacy-1",
                        "stepNumber": 1,
                        "title": "Isolated Local Sandbox",
                        "summary": "Receipt images are stored within CleverCash's private sandbox on your phone.",
                        "detailedWalkthrough": [
                            "They are never uploaded to public photo streams, ad networks, or external AI servers.",
                            "Other apps on your phone cannot access these receipt images without system permission."
                        ]
                    },
                    {
                        "id": "receipts-storage-privacy-2",
                        "stepNumber": 2,
                        "title": "Full-Screen Pinch-to-Zoom Viewer",
                        "summary": "Inspect attached bills in high definition anytime.",
                        "detailedWalkthrough": [
                            "Tap any transaction in your dashboard history to open the detail sheet.",
                            "Tap the receipt thumbnail to open the full-screen viewer with zoom and pan."
                        ]
                    },
                    {
                        "id": "receipts-storage-privacy-3",
                        "stepNumber": 3,
                        "title": "Automatic Deletion Cleanup",
                        "summary": "Deleting a transaction cleans up its attached receipt file automatically.",
                        "detailedWalkthrough": [
                            "When you delete a transaction, its receipt image file is deleted from your phone storage to save disk space."
                        ]
                    }
                ]
            }
        ]
    },
    {
        "id": "privacy-terms",
        "title": "Privacy Policy & Terms of Service",
        "icon": "shield-account-outline",
        "color": "#14b8a6",
        "description": "Official Privacy Policy, zero-telemetry commitments, data ownership rights, and terms of service.",
        "questions": [
            {
                "id": "privacy-policy-faq",
                "question": "What is CleverCash's Privacy Policy?",
                "summary": "CleverCash is built on a 100% on-device, zero-telemetry philosophy. Your financial data is solely yours.",
                "badge": "Privacy Policy",
                "steps": [
                    {
                        "id": "privacy-policy-faq-1",
                        "stepNumber": 1,
                        "title": "100% Local-First Data Storage",
                        "summary": "All records live in a private SQLite database on your device.",
                        "detailedWalkthrough": [
                            "Your accounts, transactions, receipts, categories, notes, and budgets are kept exclusively on your phone.",
                            "We do not operate central servers that read, store, or profile your personal financial records."
                        ]
                    },
                    {
                        "id": "privacy-policy-faq-2",
                        "stepNumber": 2,
                        "title": "Zero Ad Tracking & Zero Data Selling",
                        "summary": "We never sell, rent, monetize, or inspect your financial behavior.",
                        "detailedWalkthrough": [
                            "There are no advertising SDKs, behavioral profiling trackers, or ad-targeting pixels embedded in CleverCash.",
                            "We never share or license your financial history with third-party data brokers."
                        ]
                    },
                    {
                        "id": "privacy-policy-faq-3",
                        "stepNumber": 3,
                        "title": "Google Drive Encryption",
                        "summary": "Private app storage with client-side master password encryption.",
                        "detailedWalkthrough": [
                            "Cloud backups use restricted Google AppData storage (drive.appdata).",
                            "When you set a backup password, your database is encrypted with AES-256 before leaving your phone."
                        ]
                    },
                    {
                        "id": "privacy-policy-faq-4",
                        "stepNumber": 4,
                        "title": "Hardware Enclave Security",
                        "summary": "Biometric authentication runs strictly on your device.",
                        "detailedWalkthrough": [
                            "Fingerprints and Face ID are processed directly by your phone's hardware Secure Enclave.",
                            "The app never sees or stores your biometric templates."
                        ]
                    }
                ]
            },
            {
                "id": "terms-service-faq",
                "question": "What are CleverCash's Terms of Service & Financial Disclaimer?",
                "summary": "CleverCash is an offline personal budgeting tool and debt calculator, not an accredited financial advisor.",
                "badge": "Terms of Service",
                "steps": [
                    {
                        "id": "terms-service-faq-1",
                        "stepNumber": 1,
                        "title": "Personal Finance Tool Disclaimer",
                        "summary": "CleverCash is an organizational productivity tool for personal expense tracking.",
                        "detailedWalkthrough": [
                            "It does not provide certified banking, tax, investment, or legal advisory services.",
                            "All budget targets and analytics are computed strictly from user-entered figures."
                        ]
                    },
                    {
                        "id": "terms-service-faq-2",
                        "stepNumber": 2,
                        "title": "UPI Settlements & Third-Party Apps",
                        "summary": "CleverCash generates standard UPI payment links to launch your external payment apps.",
                        "detailedWalkthrough": [
                            "When you tap \"Pay via UPI\", CleverCash opens your installed payment apps (Google Pay, PhonePe, Paytm, BHIM).",
                            "CleverCash does not process payments, handle credit card numbers, or hold custody of funds."
                        ]
                    },
                    {
                        "id": "terms-service-faq-3",
                        "stepNumber": 3,
                        "title": "User Data Ownership & Responsibility",
                        "summary": "You are responsible for securing your device and maintaining backups.",
                        "detailedWalkthrough": [
                            "Because data is local-first, if your phone is lost or reset without an active backup, CleverCash cannot recover records.",
                            "Always keep Google Drive auto-backup enabled or export periodic local JSON backups."
                        ]
                    }
                ]
            },
            {
                "id": "data-rights-faq",
                "question": "How to export your data or perform a full factory wipe?",
                "summary": "Export your data anytime or perform a complete, irreversible wipe of all records.",
                "badge": "Data Rights",
                "steps": [
                    {
                        "id": "data-rights-faq-1",
                        "stepNumber": 1,
                        "title": "Export JSON Data",
                        "summary": "Export complete, unencrypted or encrypted JSON backups anytime.",
                        "detailedWalkthrough": [
                            "Go to Settings > Backup & Cloud Sync > \"Export Backup (JSON)\".",
                            "Save the file to your device storage, email it to yourself, or keep it in a safe folder."
                        ]
                    },
                    {
                        "id": "data-rights-faq-2",
                        "stepNumber": 2,
                        "title": "Delete Individual Accounts with Rollback",
                        "summary": "Purge transactions for specific accounts with balance recalculation.",
                        "detailedWalkthrough": [
                            "Go to Manage Accounts > Delete Account Data.",
                            "Pick specific accounts and choose whether to rollback connected transfers."
                        ]
                    },
                    {
                        "id": "data-rights-faq-3",
                        "stepNumber": 3,
                        "title": "Full Factory Wipe",
                        "summary": "Erase all app data and reset the SQLite database in 1 step.",
                        "detailedWalkthrough": [
                            "Go to Settings > Backup & Cloud Sync > \"Erase All App Data\".",
                            "Type \"RESET\" to confirm. All transactions, accounts, and budgets are permanently erased."
                        ]
                    }
                ]
            }
        ]
    }
];


export const getLocalizedFaqSections = (lang: string): FaqSection[] => {
    if (lang === 'en') return HELP_FAQ_SECTIONS;
    const trMap = lang === 'hi' ? FAQ_TRANSLATIONS_HI : lang === 'gu' ? FAQ_TRANSLATIONS_GU : null;
    if (!trMap) return HELP_FAQ_SECTIONS;

    return HELP_FAQ_SECTIONS.map((sec) => {
        const secTr = trMap[sec.id];
        return {
            ...sec,
            title: secTr?.title || sec.title,
            description: secTr?.description || sec.description,
            questions: sec.questions.map((q) => {
                const qTr = trMap[q.id];
                return {
                    ...q,
                    question: qTr?.question || q.question,
                    summary: qTr?.summary || q.summary,
                    badge: qTr?.badge || q.badge,
                    additionalNotes: qTr?.additionalNotes || q.additionalNotes,
                    steps: q.steps.map((st) => {
                        const stTr = trMap[st.id];
                        return {
                            ...st,
                            title: stTr?.title || st.title,
                            summary: stTr?.summary || st.summary,
                            detailedWalkthrough: stTr?.detailedWalkthrough || st.detailedWalkthrough,
                            example: stTr?.example || st.example,
                            tip: stTr?.tip || st.tip,
                            note: stTr?.note || st.note,
                        };
                    }),
                };
            }),
        };
    });
};
