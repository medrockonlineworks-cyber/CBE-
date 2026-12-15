import { SmsMessage, SmsType, SmsAccount } from '../types/sms';
import { Transaction } from '../types';
import { calculateCbeFee } from '../lib/cbeTariff';
import { ALL_NEW_REGISTERED_ENTRIES } from '../lib/additionalAccountsData';
import { getCanonicalCbeRegisteredAccounts } from '../lib/cbeAccountRegistrySync';
import { generateCbeTxId } from '../lib/mockData';
import { PushNotificationService } from './pushNotificationService';

const STORAGE_MESSAGES_KEY = 'bank_sms_messages_v6';
const STORAGE_ACCOUNTS_KEY = 'bank_sms_accounts_v6';
const STORAGE_ACTIVE_ACC_KEY = 'bank_sms_active_account';
const PENDING_RECEIVER_SMS_NOTIFS_KEY = 'cbe_pending_receiver_sms_notifs_v1';

export interface AccountTimeMeta {
  account: SmsAccount;
  latestTimestamp: string | null;
  timeLabel: string;
  isNow: boolean;
  nowRole?: 'sender' | 'receiver' | null;
  groupKey: 'recent' | 'yesterday' | 'last_week' | 'last_month' | 'older';
  groupTitle: string;
  unreadCount: number;
}

export interface AccountGroupSection {
  key: 'recent' | 'yesterday' | 'last_week' | 'last_month' | 'older';
  title: string;
  accounts: AccountTimeMeta[];
}

export function maskAccountNumber(acc: string): string {
  const clean = (acc || '').replace(/\s+/g, '');
  if (clean.length <= 5) return clean;
  const first = clean.slice(0, 1);
  const last = clean.slice(-4);
  const middleLength = Math.max(4, clean.length - 5);
  // Default to 9 asterisks as shown in standard CBE alerts (e.g. 1*********4747)
  const stars = '*'.repeat(middleLength >= 8 ? middleLength : 9);
  return `${first}${stars}${last}`;
}

export const DEFAULT_FEEDBACK_URL = 'https://forms.gle/kGNGQpG3mQCCk3iD6';

/**
 * Formats message timestamp header according to user specifications:
 * - If today: "Today • [time]"
 * - If yesterday: "Yesterday • [time]"
 * - After yesterday (within 2-7 days): "Sunday • [time]" or other days (e.g. "Wednesday • [time]")
 * - After 7 days: Months name like "This year, April 14 • [time]" or "This year, August 21 • [time]"
 * - More than 12 months: "Last year, April 14 • [time]"
 */
export function formatSmsThreadTime(timestamp: string): string {
  try {
    const date = new Date(timestamp);
    if (isNaN(date.getTime())) return 'Today • 12:54 PM';

    const now = new Date();

    // Calculate calendar day difference by comparing midnight local dates
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const diffDays = Math.round((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));

    const timeStr = date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });

    const monthName = date.toLocaleDateString('en-US', { month: 'long' });
    const day = date.getDate();

    const monthDiff = (now.getFullYear() - date.getFullYear()) * 12 + (now.getMonth() - date.getMonth());
    const yearDiff = now.getFullYear() - date.getFullYear();

    if (diffDays <= 0) {
      // If it is today say today
      return `Today • ${timeStr}`;
    } else if (diffDays === 1) {
      // If it is yesterday say yesterday
      return `Yesterday • ${timeStr}`;
    } else if (diffDays > 1 && diffDays <= 7) {
      // After yesterday write if it is Sunday say Sunday or other days
      const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
      return `${weekday} • ${timeStr}`;
    } else if (monthDiff >= 12 || yearDiff > 1) {
      // If the message is more than 12 month say last year
      return `Last year, ${monthName} ${day} • ${timeStr}`;
    } else if (yearDiff === 1) {
      return `Last year, ${monthName} ${day} • ${timeStr}`;
    } else {
      // After 7 days say months name like April or other months (This year)
      return `This year, ${monthName} ${day} • ${timeStr}`;
    }
  } catch {
    return 'Today • 12:54 PM';
  }
}

/**
 * Formats time for below the message bubble, matching Screenshot 1:
 * e.g. "12:54 PM • Ethio telecom"
 */
export function formatBubbleTime(timestamp: string): string {
  try {
    const date = new Date(timestamp);
    if (isNaN(date.getTime())) return '12:54 PM • Ethio telecom';
    const timeStr = date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    return `${timeStr} • Ethio telecom`;
  } catch {
    return '12:54 PM • Ethio telecom';
  }
}

/**
 * Formats the exact official CBE debit alert text matching authentic CBE SMS notifications.
 * Matching Screenshot 2:
 * "Dear Leykun Jemaneh Ylma A debit transaction of ETB 1000.0. has occurred on your account 1*********4747. Service charge of ETB 10.00 and VAT(15%) of ETB1.50 and Disaster Recovery(5%) of 0.50 with total of ETB1012.00 .Your current balance is ETB1,755.47. Thanks for Banking with CBE.
 * https://mreciept.cbe.com.et/v2-hfHCxGw3DOVOH4eFL6dD for feedback:
 * https://forms.gle/kGNGQpG3mQCCk3iD6"
 */
export function formatCbeDebitMessage(params: {
  senderName: string;
  amount: number;
  senderAccountNumber: string;
  serviceCharge: number;
  vat: number;
  disasterRecovery: number;
  totalDebited: number;
  balance?: number;
  receiptUrl: string;
  feedbackUrl?: string;
}): string {
  const cleanSenderName = params.senderName.replace(/\s*\(Admin\)/i, '').replace(/\s*\(\d{4}\)/, '').trim() || 'Leykun Jemaneh Ylma';
  // Format amount with trailing dot as in screenshot: "ETB 1000.0. has occurred" or "ETB 200.0. has occurred"
  const formattedAmt = params.amount % 1 === 0 
    ? `${params.amount.toFixed(1)}.` 
    : `${params.amount.toFixed(2)}.`;
  const maskedSenderAcc = maskAccountNumber(params.senderAccountNumber);
  const formattedSc = Number(params.serviceCharge || 0).toFixed(2);
  const formattedVat = Number(params.vat || 0).toFixed(2);
  const formattedDr = Number(params.disasterRecovery || 0).toFixed(2);
  const formattedTotal = Number(params.totalDebited || params.amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const formattedBal = params.balance !== undefined
    ? Number(params.balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';
  const fbUrl = params.feedbackUrl || DEFAULT_FEEDBACK_URL;

  return `Dear ${cleanSenderName} A debit transaction of ETB ${formattedAmt} has occurred on your account ${maskedSenderAcc}. Service charge of ETB ${formattedSc} and VAT(15%) of ETB${formattedVat} and Disaster Recovery(5%) of ${formattedDr} with total of ETB${formattedTotal} .Your current balance is ETB${formattedBal}. Thanks for Banking with CBE.\n${params.receiptUrl} for feedback:\n${fbUrl}`;
}

/**
 * Formats the exact official CBE credit alert text matching authentic CBE SMS notifications.
 * Matching Screenshot 1:
 * "Dear Leykun Jemaneh Ylma You have received ETB 50.00 from account 1*********8925 (Kasahun Yematawork Lema) to your account 1*********4747. Your current balance is ETB1805.47. Thanks for Banking with CBE.
 * https://mreciept.cbe.com.et/v2-hfHCxGwmcij7q3ExbiWb for feedback:
 * https://forms.gle/kGNGQpG3mQCCk3iD6"
 */
export function formatCbeCreditMessage(params: {
  receiverName: string;
  amount: number;
  senderAccountNumber: string;
  senderName: string;
  receiverAccountNumber: string;
  balance?: number;
  receiptUrl: string;
  feedbackUrl?: string;
}): string {
  const cleanReceiverName = params.receiverName.replace(/\s*\(Admin\)/i, '').replace(/\s*\(\d{4}\)/, '').trim() || 'Leykun Jemaneh Ylma';
  const cleanSenderName = params.senderName.replace(/\s*\(Admin\)/i, '').replace(/\s*\(\d{4}\)/, '').trim() || 'Kasahun Yematawork Lema';
  const formattedAmt = Number(params.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const maskedSenderAcc = maskAccountNumber(params.senderAccountNumber);
  const maskedReceiverAcc = maskAccountNumber(params.receiverAccountNumber);
  const formattedBal = params.balance !== undefined
    ? Number(params.balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '1,805.47';
  const fbUrl = params.feedbackUrl || DEFAULT_FEEDBACK_URL;

  return `Dear ${cleanReceiverName} You have received ETB ${formattedAmt} from account ${maskedSenderAcc} (${cleanSenderName}) to your account ${maskedReceiverAcc}. Your current balance is ETB${formattedBal}. Thanks for Banking with CBE.\n${params.receiptUrl} for feedback:\n${fbUrl}`;
}

function generateReceiptUrl(refId?: string): string {
  if (refId && refId.startsWith('v2-')) {
    return `https://mbreceipt.cbe.com.et/${refId}`;
  }
  if (refId) {
    const cleanRef = refId.replace(/[^a-zA-Z0-9]/g, '');
    return `https://mbreceipt.cbe.com.et/v2-hfHCxG${cleanRef}`;
  }
  return `https://mbreceipt.cbe.com.et/v2-hfHCxGw3DOVOH4eFL6dD`;
}

// Helper to generate ISO dates relative to current execution time
function getRelativeDate(daysAgo: number, hours: number, minutes: number, yearOffset: number = 0, monthOverride?: number): string {
  const d = new Date();
  if (yearOffset !== 0) {
    d.setFullYear(d.getFullYear() - yearOffset);
  }
  if (monthOverride !== undefined) {
    d.setMonth(monthOverride);
  }
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

const INITIAL_DEMO_ACCOUNTS: SmsAccount[] = [
  {
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    bankName: 'Commercial Bank of Ethiopia',
    balance: 18450.50,
    lastUpdated: getRelativeDate(0, 12, 54), // Today at 12:54 PM (Recent / Now)
  },
  {
    accountNumber: '1000246810121',
    accountName: 'Selamawit Tekle Haile',
    bankName: 'Commercial Bank of Ethiopia',
    balance: 52450.0,
    lastUpdated: getRelativeDate(1, 16, 20), // Yesterday at 4:20 PM
  },
  {
    accountNumber: '1000482918925',
    accountName: 'Kasahun Yematawork Lema',
    bankName: 'Commercial Bank of Ethiopia',
    balance: 8760.0,
    lastUpdated: getRelativeDate(4, 11, 30), // 4 days ago (Last week)
  },
  {
    accountNumber: '1000284758657',
    accountName: 'Dawit Haile',
    bankName: 'Commercial Bank of Ethiopia',
    balance: 25440.0,
    lastUpdated: getRelativeDate(18, 10, 15), // 18 days ago (Last month)
  },
];

export const CBE_NEW_YEAR_2019_MESSAGE = 'ውድ ደንበኛችን እንኳን ለ2019 ዓ.ም. የዘመን መለወጫ በዓል አደረሰዎ! በዓሉ የሰላም እና የደስታ እንዲሆንልዎ እንመኛለን! መስፈንጠሪያውን በመጫን ካርድዎን ያግኙ፡፡ የኢትዮጵያ ንግድ ባንክ፣ ሁሌም የሚተማመኑበት ባንክ:: https://combanketh.et/holidays';

const INITIAL_DEMO_MESSAGES: SmsMessage[] = [
  // Official CBE 2019 Ethiopian New Year holiday message broadcast to all users
  {
    id: 'sms-cbe-holiday-2019',
    transactionId: 'CBE-HOLIDAY-2019',
    accountNumber: 'ALL',
    accountName: 'All CBE Customers',
    forAllUsers: true,
    role: 'receiver',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: 'All Customers',
    type: 'INFO',
    amount: 0,
    serviceCharge: 0,
    vat: 0,
    disasterRecovery: 0,
    totalDebited: 0,
    balance: 0,
    message: CBE_NEW_YEAR_2019_MESSAGE,
    receiptUrl: 'https://combanketh.et/holidays',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(0, 8, 0), // Today at 8:00 AM (New Year morning)
    read: true,
  },
  // Authentic CBE messages matching IMG_1139
  {
    id: 'sms-cbe-img1139-1',
    transactionId: 'FT26245M0NV1',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'sender',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000284758657',
    type: 'DEBIT',
    amount: 4000.0,
    serviceCharge: 10.0,
    vat: 1.5,
    disasterRecovery: 0.5,
    totalDebited: 4012.0,
    balance: 648.61,
    message: `A debit transaction of ETB 4,000.00 has occurred on your account 1*********4747. Service charge of ETB 10.00 and VAT(15%) of ETB 1.50 and Disaster Recovery(5%) of 0.50 with total of ETB 4,012.00. Your current balance is ETB 648.61. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxNVNr4EmpMilwtPL for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreciept.cbe.com.et/v2-hfHCxNVNr4EmpMilwtPL',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(0, 11, 40),
    read: true,
  },
  {
    id: 'sms-cbe-img1139-2',
    transactionId: 'FT26245M0NW2',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'receiver',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000419524747',
    type: 'CREDIT',
    amount: 10000.0,
    balance: 10648.61,
    message: `Dear Leykun Jemaneh Yilma You have received ETB 10,000.00 from account 1*********4715 (Ejere Lema Mekonen) to your account 1*********4747. Your current balance is ETB 10,648.61. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxNW09Avo4u6Mf19I for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreciept.cbe.com.et/v2-hfHCxNW09Avo4u6Mf19I',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(0, 13, 15),
    read: true,
  },
  {
    id: 'sms-cbe-img1139-3',
    transactionId: 'FT26245M0TR3',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'sender',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000419529874',
    type: 'DEBIT',
    amount: 5000.0,
    serviceCharge: 10.0,
    vat: 1.5,
    disasterRecovery: 0.5,
    totalDebited: 5012.0,
    balance: 5636.61,
    message: `Dear Leykun Jemaneh Yilma You have successfully transferred ETB 5,000.00 to account 1*********9874 (Abubeker Abdullahi) from your account 1*********4747. Service charge of ETB 10.00 and VAT(15%) of ETB 1.50 and Disaster Recovery(5%) of 0.50 with total of ETB 5,012.00. Your current balance is ETB 5,636.61. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxNW09Avo4u6Mf19J for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreciept.cbe.com.et/v2-hfHCxNW09Avo4u6Mf19J',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(0, 14, 38),
    read: true,
  },
  {
    id: 'sms-cbe-seed-1',
    transactionId: 'FT25104MK01',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'sender',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000284758657',
    type: 'DEBIT',
    amount: 1000.0,
    serviceCharge: 10.0,
    vat: 1.5,
    disasterRecovery: 0.5,
    totalDebited: 1012.0,
    balance: 1755.47,
    message: `Dear Leykun Jemaneh Ylma A debit transaction of ETB 1000.0. has occurred on your account 1*********4747. Service charge of ETB 10.00 and VAT(15%) of ETB1.50 and Disaster Recovery(5%) of 0.50 with total of ETB1012.00 .Your current balance is ETB1,755.47. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxGw3DOVOH4eFL6dD for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreceipt.cbe.com.et/v2-hfHCxGw3DOVOH4eFL6dD',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(0, 14, 30, 1, 3), // > 12 months ago (April last year)
    read: true,
  },
  {
    id: 'sms-cbe-seed-2',
    transactionId: 'FT26245M0JG4',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'receiver',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000419524747',
    type: 'CREDIT',
    amount: 50.0,
    balance: 1805.47,
    message: `Dear Leykun Jemaneh Ylma You have received ETB 50.00 from account 1*********8925 (Kasahun Yematawork Lema) to your account 1*********4747. Your current balance is ETB1,805.47. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxGwmcij7q3ExbiWb for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreceipt.cbe.com.et/v2-hfHCxGwmcij7q3ExbiWb',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(14, 18, 51), // > 7 days ago (This year, month name)
    read: true,
  },
  {
    id: 'sms-cbe-seed-3',
    transactionId: 'FT26245M0JG5',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'receiver',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000419524747',
    type: 'CREDIT',
    amount: 100.0,
    balance: 318.54,
    message: `Dear Mr Leykun your Account 1*********4747 has been credited with ETB 100. Your Current Balance is ETB 318.54. Thank you for Banking with CBE! for Reciept\nhttps://apps.cbe.com.et:100/BranchReceipt/FT26245M0JG4&19524747`,
    receiptUrl: 'https://apps.cbe.com.et:100/BranchReceipt/FT26245M0JG4&19524747',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(3, 15, 45), // 3 days ago (Weekday name, e.g. Wednesday)
    read: true,
  },
  {
    id: 'sms-cbe-seed-4',
    transactionId: 'FT263212VK04',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'sender',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000284758657',
    type: 'DEBIT',
    amount: 200.0,
    serviceCharge: 10.0,
    vat: 1.5,
    disasterRecovery: 0.5,
    totalDebited: 212.0,
    balance: 318.54,
    message: `Dear Leykun Jemaneh Ylma A debit transaction of ETB 200.0. has occurred on your account 1*********4747. Service charge of ETB 10.00 and VAT(15%) of ETB1.50 and Disaster Recovery(5%) of 0.50 with total of ETB212.00 .Your current balance is ETB318.54. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxGw3DOVOH4eFL6dD for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreceipt.cbe.com.et/v2-hfHCxGw3DOVOH4eFL6dD',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(1, 16, 20), // 1 day ago (Yesterday)
    read: true,
  },
  {
    id: 'sms-cbe-seed-5',
    transactionId: 'FT263213VK05',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'sender',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000419524747',
    type: 'DEBIT',
    amount: 0,
    serviceCharge: 0,
    vat: 0,
    disasterRecovery: 0,
    totalDebited: 0,
    balance: 318.54,
    message: `EKSIIPOO FI FEESTIVAALA CBE ADEY 2019\n*************\nGiddugala Konveenshinii Addis Internaashinaaliitti Hagayya 23, 2018 irraa eegalee hanga Qaammee 5tti Eksipoo fi Feestivaala qophaa'e irratti hirmaadhaa!\nBittaa fi gurgurtaa ayyaanaaf raawwattan hundaaf, kaffaltii keessan karaa filannoowwan dijitaalaa Baankii Daldalaa Itoophiyaatiin salphaatti xumuraa!\n\nBaankii Daldalaa Itoophiyaa\nBaankii Yoomiyyuu Itti Of Abdatan!`,
    timestamp: getRelativeDate(0, 8, 41), // Today morning at 8:41 AM
    read: true,
  },
  {
    id: 'sms-cbe-seed-6',
    transactionId: 'FT263214VK06',
    accountNumber: '1000419524747',
    accountName: 'Leykun Jemaneh Ylma',
    role: 'sender',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000284758657',
    type: 'DEBIT',
    amount: 20.0,
    serviceCharge: 0.0,
    vat: 0.0,
    disasterRecovery: 0.0,
    totalDebited: 20.0,
    balance: 18450.50,
    message: `Dear Leykun Jemaneh Ylma A debit transaction of ETB 20.0. has occurred on your account 1*********4747. Service charge of ETB 0.00 and VAT(15%) of 0.0 and Disaster Recovery(5%) of 0.00 with total of ETB20.00 .Your current balance is ETB18,450.50. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxGKNY8V0W9qoyCPX for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreceipt.cbe.com.et/v2-hfHCxGKNY8V0W9qoyCPX',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(0, 12, 54), // Today at 12:54 PM (Recent / Now)
    read: false,
  },
  // Seed message for Selamawit Tekle Haile (1000246810121) - Yesterday (with unread alert matching screenshot pink dot)
  {
    id: 'sms-cbe-seed-selamawit-1',
    transactionId: 'FT263200SL01',
    accountNumber: '1000246810121',
    accountName: 'Selamawit Tekle Haile',
    role: 'receiver',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000246810121',
    type: 'CREDIT',
    amount: 450.0,
    balance: 4850.0,
    message: `Dear Selamawit Tekle Haile You have received ETB 450.00 from account 1*********4747 (Leykun Jemaneh Ylma) to your account 1*********0121. Your current balance is ETB4,850.00. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxGselam2026 for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreceipt.cbe.com.et/v2-hfHCxGselam2026',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(1, 16, 20), // Yesterday at 4:20 PM
    read: false, // Unread alert pink dot
  },
  // Seed message for Kasahun Yematawork Lema (1000482918925) - Last week (4 days ago)
  {
    id: 'sms-cbe-seed-kasahun-1',
    transactionId: 'FT263150KS02',
    accountNumber: '1000482918925',
    accountName: 'Kasahun Yematawork Lema',
    role: 'receiver',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000482918925',
    type: 'CREDIT',
    amount: 1200.0,
    balance: 12450.0,
    message: `Dear Kasahun Yematawork Lema You have received ETB 1200.00 from account 1*********4747 (Leykun Jemaneh Ylma) to your account 1*********8925. Your current balance is ETB12,450.00. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxGkasahun2026 for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreceipt.cbe.com.et/v2-hfHCxGkasahun2026',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(4, 11, 30), // 4 days ago (Last week)
    read: true,
  },
  // Seed message for Dawit Haile (1000284758657) - Last month (18 days ago)
  {
    id: 'sms-cbe-seed-dawit-1',
    transactionId: 'FT263020DW03',
    accountNumber: '1000284758657',
    accountName: 'Dawit Haile',
    role: 'receiver',
    bankName: 'CBE',
    sender: 'CBE',
    recipient: '1000284758657',
    type: 'CREDIT',
    amount: 2500.0,
    balance: 25440.0,
    message: `Dear Dawit Haile You have received ETB 2500.00 from account 1*********4747 (Leykun Jemaneh Ylma) to your account 1*********8657. Your current balance is ETB25,440.00. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxGdawit2026 for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    receiptUrl: 'https://mbreceipt.cbe.com.et/v2-hfHCxGdawit2026',
    feedbackUrl: DEFAULT_FEEDBACK_URL,
    timestamp: getRelativeDate(18, 10, 15), // 18 days ago (Last month)
    read: true,
  },
];

let _cachedSmsAccounts: SmsAccount[] | null = null;
let _cachedSmsAccountsAt = 0;

if (typeof window !== 'undefined') {
  const invalidateSmsAccountCache = () => {
    _cachedSmsAccounts = null;
    _cachedSmsAccountsAt = 0;
  };
  window.addEventListener('cbe_accounts_updated', invalidateSmsAccountCache);
  window.addEventListener('tana_data_updated', invalidateSmsAccountCache);
  window.addEventListener('cbe_crossapp_synced', invalidateSmsAccountCache);
  window.addEventListener('sms-accounts-updated', invalidateSmsAccountCache);
  window.addEventListener('storage', invalidateSmsAccountCache);
}

export class SmsService {
  static invalidateCache(): void {
    _cachedSmsAccounts = null;
    _cachedSmsAccountsAt = 0;
  }

  /**
   * Retrieves registered message accounts.
   */
  static getAccounts(): SmsAccount[] {
    try {
      if (typeof window === 'undefined') return INITIAL_DEMO_ACCOUNTS;
      const now = Date.now();
      if (_cachedSmsAccounts && now - _cachedSmsAccountsAt < 1500) {
        return _cachedSmsAccounts;
      }

      const raw = localStorage.getItem(STORAGE_ACCOUNTS_KEY);
      if (raw === null) {
        _cachedSmsAccounts = [...INITIAL_DEMO_ACCOUNTS];
        _cachedSmsAccountsAt = now;
        try {
          localStorage.setItem(STORAGE_ACCOUNTS_KEY, JSON.stringify(_cachedSmsAccounts));
        } catch {}
        return _cachedSmsAccounts;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return INITIAL_DEMO_ACCOUNTS;
      const list: SmsAccount[] = parsed.filter((a): a is SmsAccount => Boolean(a && typeof a === 'object'));

      const byCleanAcc = new Map<string, SmsAccount>();
      for (const a of list) {
        const clean = String(a.accountNumber || '').replace(/\D/g, '');
        if (clean && !byCleanAcc.has(clean)) {
          byCleanAcc.set(clean, a);
        }
      }

      let modified = false;
      for (const e of ALL_NEW_REGISTERED_ENTRIES) {
        const clean = String(e.accountNumber || '').replace(/\D/g, '');
        if (!clean) continue;
        const existing = byCleanAcc.get(clean);
        if (!existing) {
          const item: SmsAccount = {
            accountNumber: e.accountNumber,
            accountName: e.name,
            bankName: e.bankName,
            balance: e.balance,
            lastUpdated: new Date().toISOString()
          };
          list.push(item);
          byCleanAcc.set(clean, item);
          modified = true;
        } else if (existing.balance > 50000) {
          existing.balance = e.balance;
          modified = true;
        }
      }

      // Always register and synchronize ALL CBE accounts (tana_users, tana_accounts, tana_custom_directory_accounts) in O(N)
      try {
        const canonicalCbe = getCanonicalCbeRegisteredAccounts();
        for (const cbeAcc of canonicalCbe) {
          const clean = cbeAcc.accountNumber;
          if (!clean) continue;
          const target = byCleanAcc.get(clean);
          if (target) {
            if (target.balance !== cbeAcc.balance) {
              target.balance = cbeAcc.balance;
              modified = true;
            }
            if (cbeAcc.accountName && target.accountName !== cbeAcc.accountName) {
              target.accountName = cbeAcc.accountName;
              modified = true;
            }
          } else {
            const item: SmsAccount = {
              accountNumber: clean,
              accountName: cbeAcc.accountName,
              bankName: cbeAcc.bankName || 'Commercial Bank of Ethiopia',
              balance: cbeAcc.balance,
              lastUpdated: new Date().toISOString(),
            };
            list.push(item);
            byCleanAcc.set(clean, item);
            modified = true;
          }
        }
      } catch {}

      _cachedSmsAccounts = list;
      _cachedSmsAccountsAt = now;
      if (modified) {
        this.saveAccounts(list, false);
      }
      return list;
    } catch {
      return INITIAL_DEMO_ACCOUNTS;
    }
  }

  static syncBalance(accountNumber: string, newBalance: number): void {
    const clean = (accountNumber || '').replace(/\D/g, '');
    if (!clean) return;
    const accounts = this.getAccounts();
    const targetIdx = accounts.findIndex(a => String(a.accountNumber || '').replace(/\D/g, '') === clean);
    if (targetIdx !== -1) {
      accounts[targetIdx].balance = newBalance;
      accounts[targetIdx].lastUpdated = new Date().toISOString();
      this.saveAccounts(accounts);
    }
  }

  /**
   * Saves accounts list to local storage.
   */
  private static saveAccounts(accounts: SmsAccount[], notify: boolean = true): void {
    _cachedSmsAccounts = accounts;
    _cachedSmsAccountsAt = Date.now();
    try {
      if (typeof window === 'undefined') return;
      localStorage.setItem(STORAGE_ACCOUNTS_KEY, JSON.stringify(accounts));
      if (notify) {
        window.dispatchEvent(new CustomEvent('sms-accounts-updated'));
      }
    } catch (err) {
      console.error('[SmsService] Failed to save accounts:', err);
    }
  }

  /**
   * Batch ensures multiple accounts exist in the registry in a single operation without event floods.
   */
  static ensureAccountsBatch(entries: Array<{ accountNumber: string; accountName?: string; balance?: number }>): void {
    try {
      const accounts = this.getAccounts();
      const byCleanAcc = new Map<string, SmsAccount>();
      for (const a of accounts) {
        const clean = String(a.accountNumber || '').replace(/\D/g, '');
        if (clean && !byCleanAcc.has(clean)) byCleanAcc.set(clean, a);
      }
      let modified = false;

      for (const e of entries) {
        const cleanNum = String(e.accountNumber || '').replace(/\D/g, '');
        if (!cleanNum) continue;

        const existing = byCleanAcc.get(cleanNum);
        if (existing) {
          if (e.accountName && existing.accountName !== e.accountName) {
            existing.accountName = e.accountName;
            modified = true;
          }
          if (e.balance !== undefined && existing.balance !== e.balance) {
            existing.balance = e.balance;
            modified = true;
          }
        } else {
          const item: SmsAccount = {
            accountNumber: cleanNum,
            accountName: e.accountName || 'CBE Account Holder',
            bankName: 'Commercial Bank of Ethiopia',
            balance: e.balance ?? 1000.0,
            lastUpdated: new Date().toISOString(),
          };
          accounts.push(item);
          byCleanAcc.set(cleanNum, item);
          modified = true;
        }
      }

      if (modified) {
        this.saveAccounts(accounts, false);
      }
    } catch (err) {
      console.error('[SmsService] Error in ensureAccountsBatch:', err);
    }
  }

  /**
   * Ensures an account exists in the accounts registry.
   * Creates it automatically if not found.
   */
  static ensureAccount(accountNumber: string, accountName?: string, balance?: number): SmsAccount {
    const cleanNum = String(accountNumber || '').replace(/\D/g, '');
    const accounts = this.getAccounts();
    const existing = accounts.find(a => String(a.accountNumber || '').replace(/\D/g, '') === cleanNum);

    if (existing) {
      let changed = false;
      if (accountName && existing.accountName !== accountName) {
        existing.accountName = accountName;
        changed = true;
      }
      if (balance !== undefined && existing.balance !== balance) {
        existing.balance = balance;
        changed = true;
      }
      if (changed) {
        existing.lastUpdated = new Date().toISOString();
        this.saveAccounts(accounts, true);
      }
      return existing;
    }

    const newAcc: SmsAccount = {
      accountNumber: cleanNum || '1000419524747',
      accountName: accountName || 'CBE Account Holder',
      bankName: 'Commercial Bank of Ethiopia',
      balance: balance ?? 1000.0,
      lastUpdated: new Date().toISOString(),
    };

    accounts.push(newAcc);
    this.saveAccounts(accounts, true);
    return newAcc;
  }

  /**
   * Gets the currently selected active account number.
   * Defaults to '1000419524747'.
   */
  static getActiveAccountNumber(): string {
    try {
      if (typeof window === 'undefined') return '1000419524747';
      const active = localStorage.getItem(STORAGE_ACTIVE_ACC_KEY);
      if (active) return active;
      const accounts = this.getAccounts();
      const defaultAcc = accounts[0]?.accountNumber || '1000419524747';
      localStorage.setItem(STORAGE_ACTIVE_ACC_KEY, defaultAcc);
      return defaultAcc;
    } catch {
      return '1000419524747';
    }
  }

  /**
   * Sets the active account number and fires an event.
   */
  static setActiveAccountNumber(accountNumber: string): void {
    try {
      if (typeof window === 'undefined') return;
      const current = localStorage.getItem(STORAGE_ACTIVE_ACC_KEY);
      if (current === accountNumber) return; // Prevent unnecessary change cycles
      localStorage.setItem(STORAGE_ACTIVE_ACC_KEY, accountNumber);
      window.dispatchEvent(new CustomEvent('sms-active-account-changed', { detail: accountNumber }));
    } catch (err) {
      console.error('[SmsService] Failed to set active account:', err);
    }
  }

  /**
   * Retrieves all SMS messages, optionally filtered by account number.
   */
  static getSmsMessages(accountNumber?: string): SmsMessage[] {
    try {
      if (typeof window === 'undefined') return [];
      const raw = localStorage.getItem(STORAGE_MESSAGES_KEY);
      let list: SmsMessage[] = [];
      if (raw === null) {
        list = [...INITIAL_DEMO_MESSAGES];
        try {
          localStorage.setItem(STORAGE_MESSAGES_KEY, JSON.stringify(list));
        } catch {}
      } else {
        list = JSON.parse(raw);
        if (!Array.isArray(list)) {
          list = [...INITIAL_DEMO_MESSAGES];
        } else {
          // Self-heal: ensure authentic IMG_1139 messages exist for account 1000419524747
          const hasImg1139 = list.some(
            m => m.id === 'sms-cbe-img1139-1' || m.id === 'sms-cbe-img1139-2'
          );
          if (!hasImg1139) {
            const seed1139 = INITIAL_DEMO_MESSAGES.filter(
              m => m.id?.startsWith('sms-cbe-img1139-')
            );
            list.unshift(...seed1139);
            try {
              localStorage.setItem(STORAGE_MESSAGES_KEY, JSON.stringify(list));
            } catch {}
          }

          let listNeedsResave = false;

          // Self-heal: ensure CBE 2019 New Year holiday message is present for all users
          const hasHolidayMsg = list.some(
            m => m.id === 'sms-cbe-holiday-2019' || (m.message && m.message.includes('combanketh.et/holidays'))
          );
          if (!hasHolidayMsg) {
            const holidayMsg: SmsMessage = {
              id: 'sms-cbe-holiday-2019',
              transactionId: 'CBE-HOLIDAY-2019',
              accountNumber: 'ALL',
              accountName: 'All CBE Customers',
              forAllUsers: true,
              role: 'receiver',
              bankName: 'CBE',
              sender: 'CBE',
              recipient: 'All Customers',
              type: 'INFO',
              amount: 0,
              serviceCharge: 0,
              vat: 0,
              disasterRecovery: 0,
              totalDebited: 0,
              balance: 0,
              message: CBE_NEW_YEAR_2019_MESSAGE,
              receiptUrl: 'https://combanketh.et/holidays',
              feedbackUrl: DEFAULT_FEEDBACK_URL,
              timestamp: getRelativeDate(0, 8, 0),
              read: true,
            };
            list.push(holidayMsg);
            listNeedsResave = true;
          }

          // Self-heal: clear accidental forAllUsers flag on account-specific messages so other accounts never leak
          list.forEach(m => {
            if (
              m &&
              m.forAllUsers === true &&
              m.accountNumber &&
              m.accountNumber !== 'ALL' &&
              m.id !== 'sms-cbe-holiday-2019'
            ) {
              m.forAllUsers = false;
              listNeedsResave = true;
            }
            if (m.receiptUrl && (m.receiptUrl.includes('mreciept.cbe.com.et') || m.receiptUrl.includes('mbreciept.cbe.com.et'))) {
              m.receiptUrl = m.receiptUrl.replace(/m(?:b)?reciept\.cbe\.com\.et/g, 'mbreceipt.cbe.com.et');
              listNeedsResave = true;
            }
            if (m.message && (m.message.includes('mreciept.cbe.com.et') || m.message.includes('mbreciept.cbe.com.et'))) {
              m.message = m.message.replace(/m(?:b)?reciept\.cbe\.com\.et/g, 'mbreceipt.cbe.com.et');
              listNeedsResave = true;
            }
          });
          if (listNeedsResave) {
            try {
              localStorage.setItem(STORAGE_MESSAGES_KEY, JSON.stringify(list));
            } catch {}
          }
        }
      }

      // Sort oldest to newest for a natural SMS conversation feed
      list.sort((a, b) => {
        const timeA = new Date(a?.timestamp || 0).getTime();
        const timeB = new Date(b?.timestamp || 0).getTime();
        return (isNaN(timeA) ? 0 : timeA) - (isNaN(timeB) ? 0 : timeB);
      });

      if (accountNumber) {
        const cleanTarget = String(accountNumber || '').replace(/\D/g, '');
        const allAccounts = this.getAccounts() || [];
        const matchedAcc = allAccounts.find(
          a => a && String(a.accountNumber || '').replace(/\D/g, '') === cleanTarget
        );
        const holderName = (matchedAcc?.accountName || 'Customer')
          .replace(/\s*\(Admin\)/gi, '')
          .replace(/\s*\(\d{4,}\)/g, '')
          .trim() || 'Customer';
        const firstName = holderName.split(/\s+/)[0] || holderName;
        const maskedAcc = maskAccountNumber(cleanTarget || accountNumber);
        const bal = typeof matchedAcc?.balance === 'number' ? matchedAcc.balance : 12450.0;

        const ownMessages = list.filter(m => {
          if (!m) return false;
          const mAcc = String(m.accountNumber || '').replace(/\D/g, '');
          const isHoliday = m.id === 'sms-cbe-holiday-2019' || m.accountNumber === 'ALL';
          return !isHoliday && Boolean(cleanTarget) && mAcc === cleanTarget;
        });

        const holidayMessages = list
          .filter(m => m && (m.id === 'sms-cbe-holiday-2019' || m.accountNumber === 'ALL'))
          .map(m => {
            if (m.id === 'sms-cbe-holiday-2019' || (m.message && m.message.includes('combanketh.et/holidays'))) {
              return {
                ...m,
                accountName: holderName,
                recipient: holderName,
                message: `ውድ ${firstName}፣ ${CBE_NEW_YEAR_2019_MESSAGE}`,
              };
            }
            return { ...m, accountName: holderName };
          });

        // Synthesize authentic pre-simulated CBE messages in this account's name when account has no personal transactions yet
        let result = [...ownMessages, ...holidayMessages];
        if (ownMessages.length === 0 && cleanTarget) {
          const seedSuffix = cleanTarget.slice(-4) || '0000';
          const preCreditAmt = 5000.0;
          const preDebitAmt = 1250.0;
          const balBeforeDebit = bal + preDebitAmt;
          const preCreditTxId = `FT26074P${seedSuffix}1`;
          const preDebitTxId = `FT26074P${seedSuffix}2`;
          const synthetic: SmsMessage[] = [
            {
              id: `sms-presim-cr-${cleanTarget}`,
              transactionId: preCreditTxId,
              accountNumber: cleanTarget,
              accountName: holderName,
              role: 'receiver',
              bankName: 'CBE',
              sender: 'CBE',
              recipient: holderName,
              type: 'CREDIT',
              amount: preCreditAmt,
              serviceCharge: 0,
              vat: 0,
              disasterRecovery: 0,
              totalDebited: 0,
              balance: balBeforeDebit,
              message: `Dear ${holderName} your Account ${maskedAcc} has been Credited with ETB ${preCreditAmt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Your Current Balance is ETB ${balBeforeDebit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Thank you for Banking with CBE! https://apps.cbe.com.et:100/?id=${preCreditTxId}09545864`,
              receiptUrl: `https://apps.cbe.com.et:100/?id=${preCreditTxId}09545864`,
              feedbackUrl: DEFAULT_FEEDBACK_URL,
              timestamp: getRelativeDate(1, 10, 15),
              read: true,
            },
            {
              id: `sms-presim-dr-${cleanTarget}`,
              transactionId: preDebitTxId,
              accountNumber: cleanTarget,
              accountName: holderName,
              role: 'sender',
              bankName: 'CBE',
              sender: holderName,
              recipient: 'CBE Account',
              type: 'TRANSFER',
              amount: preDebitAmt,
              serviceCharge: 0.5,
              vat: 0.08,
              disasterRecovery: 0,
              totalDebited: preDebitAmt + 0.58,
              balance: bal,
              message: `Dear ${holderName} your Account ${maskedAcc} has been debited with ETB ${preDebitAmt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Service charge of ETB 0.50 and VAT(15%) of ETB 0.08 with a total of ETB ${(preDebitAmt + 0.58).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Your Current Balance is ETB ${bal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Thank you for Banking with CBE! https://apps.cbe.com.et:100/?id=${preDebitTxId}09545864`,
              receiptUrl: `https://apps.cbe.com.et:100/?id=${preDebitTxId}09545864`,
              feedbackUrl: DEFAULT_FEEDBACK_URL,
              timestamp: getRelativeDate(0, 9, 25),
              read: true,
            },
          ];
          result = [...synthetic, ...holidayMessages];
        }

        result.sort((a, b) => {
          const timeA = new Date(a?.timestamp || 0).getTime();
          const timeB = new Date(b?.timestamp || 0).getTime();
          return (isNaN(timeA) ? 0 : timeA) - (isNaN(timeB) ? 0 : timeB);
        });
        return result;
      }
      return list;
    } catch (err) {
      console.error('[SmsService] Failed to read SMS messages:', err);
      return [];
    }
  }

  /**
   * Saves messages to local storage and triggers window event.
   */
  private static saveMessages(messages: SmsMessage[]): void {
    try {
      if (typeof window === 'undefined') return;
      localStorage.setItem(STORAGE_MESSAGES_KEY, JSON.stringify(messages));
      window.dispatchEvent(new CustomEvent('sms-updated'));
    } catch (err) {
      console.error('[SmsService] Failed to save SMS messages:', err);
    }
  }

  /**
   * Gets unread count for an account or globally.
   */
  static getUnreadSmsCount(accountNumber?: string): number {
    const list = this.getSmsMessages(accountNumber);
    return list.filter(m => !m.read).length;
  }

  /**
   * Creates and stores a single SMS message.
   */
  static createSms(smsData: Omit<SmsMessage, 'id' | 'timestamp' | 'read'> & Partial<Pick<SmsMessage, 'id' | 'timestamp' | 'read'>>): SmsMessage | null {
    try {
      const messages = this.getSmsMessages();

      // Duplicate prevention for the same account and transactionId
      if (smsData.transactionId && smsData.accountNumber) {
        const exists = messages.some(
          m => m.transactionId === smsData.transactionId && m.accountNumber === smsData.accountNumber && m.role === smsData.role
        );
        if (exists) {
          return null;
        }
      }

      const newSms: SmsMessage = {
        id: smsData.id || `sms-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        transactionId: smsData.transactionId,
        accountNumber: smsData.accountNumber,
        accountName: smsData.accountName,
        role: smsData.role,
        bankName: smsData.bankName || 'CBE',
        sender: smsData.sender || 'CBE',
        recipient: smsData.recipient,
        type: smsData.type,
        amount: smsData.amount,
        serviceCharge: smsData.serviceCharge,
        vat: smsData.vat,
        disasterRecovery: smsData.disasterRecovery,
        totalDebited: smsData.totalDebited,
        balance: smsData.balance,
        message: smsData.message,
        receiptUrl: smsData.receiptUrl,
        feedbackUrl: smsData.feedbackUrl || DEFAULT_FEEDBACK_URL,
        timestamp: smsData.timestamp || new Date().toISOString(),
        read: smsData.read ?? false,
      };

      messages.push(newSms);
      this.saveMessages(messages);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sms-created', { detail: newSms }));
        const activeAcc = String(this.getActiveAccountNumber() || '').replace(/\D/g, '');
        const msgAcc = String(newSms.accountNumber || '').replace(/\D/g, '');
        let loggedInAcc = '';
        try {
          const activeUserId = localStorage.getItem('tana_active_user_id');
          const rawUsers = localStorage.getItem('tana_users');
          if (activeUserId && rawUsers) {
            const parsed = JSON.parse(rawUsers);
            const found = Array.isArray(parsed) ? parsed.find((u: any) => u?.id === activeUserId) : null;
            loggedInAcc = String(found?.accountNumber || '').replace(/\D/g, '');
          }
        } catch {}
        const matchesPrimaryAcc =
          !activeAcc ||
          !msgAcc ||
          msgAcc === activeAcc ||
          (Boolean(loggedInAcc) && msgAcc === loggedInAcc) ||
          newSms.forAllUsers;
        if (!newSms.read && newSms.message) {
          if (matchesPrimaryAcc) {
            this.dispatchSmsSubAppNotification(newSms);
          } else if (msgAcc && newSms.role === 'receiver') {
            // Queue the receiver's incoming credit SMS so switching to the receiver account
            // (in either CBE Bank app or SMS app) triggers their real SMS notification!
            this.enqueuePendingReceiverSmsNotification(newSms);
          }
        }
      }

      return newSms;
    } catch (err) {
      console.error('[SmsService] Error creating SMS:', err);
      return null;
    }
  }

  private static dispatchSmsSubAppNotification(sms: SmsMessage): void {
    if (!sms || !sms.message) return;
    void PushNotificationService.notifySubApp({
      subAppId: 'sms',
      title: sms.sender || sms.bankName || 'CBE',
      body: sms.message,
      privateBody: 'New CBE SMS message received.',
      reference: sms.transactionId,
      tag: `cbe-sms-${sms.id}`,
      smsRecord: {
        id: sms.id,
        transactionId: sms.transactionId,
        accountNumber: sms.accountNumber,
        accountName: sms.accountName,
        role: sms.role,
        bankName: sms.bankName,
        sender: sms.sender,
        recipient: sms.recipient,
        type: sms.type,
        amount: sms.amount,
        balance: sms.balance,
        message: sms.message,
        timestamp: sms.timestamp,
        forAllUsers: Boolean(sms.forAllUsers),
      },
    });
  }

  private static readPendingReceiverSmsNotifications(): SmsMessage[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(PENDING_RECEIVER_SMS_NOTIFS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private static savePendingReceiverSmsNotifications(items: SmsMessage[]): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(PENDING_RECEIVER_SMS_NOTIFS_KEY, JSON.stringify(items.slice(-30)));
    } catch {
      // Ignore storage errors
    }
  }

  private static enqueuePendingReceiverSmsNotification(sms: SmsMessage): void {
    if (typeof window === 'undefined' || !sms?.id) return;
    const list = this.readPendingReceiverSmsNotifications();
    if (list.some((item) => item && item.id === sms.id)) return;
    list.push(sms);
    this.savePendingReceiverSmsNotifications(list);
  }

  /**
   * Fires queued incoming receiver SMS notifications when the user switches to
   * the receiver's account in either CBE Mobile Banking or the SMS app.
   */
  static deliverPendingReceiverSmsNotifications(accountNumber: string): number {
    if (typeof window === 'undefined') return 0;
    const cleanAcc = String(accountNumber || '').replace(/\D/g, '');
    if (!cleanAcc) return 0;

    const pending = this.readPendingReceiverSmsNotifications();
    if (pending.length === 0) return 0;

    const matching: SmsMessage[] = [];
    const remaining: SmsMessage[] = [];

    for (const item of pending) {
      if (!item) continue;
      const itemAcc = String(item.accountNumber || '').replace(/\D/g, '');
      if (itemAcc === cleanAcc) {
        matching.push(item);
      } else {
        remaining.push(item);
      }
    }

    if (matching.length === 0) return 0;

    // Drain atomically before dispatch so notifications never fire twice
    this.savePendingReceiverSmsNotifications(remaining);

    // Confirm messages are still unread in storage before alerting
    const currentMsgs = this.getSmsMessages(cleanAcc);
    let delivered = 0;
    for (const item of matching) {
      const stored = currentMsgs.find((m) => m && m.id === item.id);
      if (stored && stored.read) continue;
      this.dispatchSmsSubAppNotification(stored || item);
      delivered += 1;
    }
    return delivered;
  }

  /**
   * Automatically generates INDEPENDENT message accounts and messages for BOTH sender and receiver!
   * Fulfills: "For each bank account like 1000419524747 Either sender or receiver account must automatically create message account independently."
   */
  static createSmsFromTransaction(
    tx: Transaction,
    senderBalance?: number,
    senderAccountId?: string,
    receiverBalance?: number
  ): { senderSms: SmsMessage | null; receiverSms: SmsMessage | null } {
    if (!tx || tx.status !== 'success') {
      return { senderSms: null, receiverSms: null };
    }

    let senderSms: SmsMessage | null = null;
    let receiverSms: SmsMessage | null = null;

    try {
      const receiptUrl = generateReceiptUrl(tx.id);
      const feedbackUrl = DEFAULT_FEEDBACK_URL;

      // 1. SENDER SIDE (Debit SMS) - ALWAYS CREATED!
      const senderAccNum = (tx.senderAccount || '1000419524747').replace(/\D/g, '') || '1000419524747';
      const rawName = tx.senderName || 'Leykun Jemaneh Ylma';
      const senderName = rawName.replace(/\s*\(Admin\)/i, '').replace(/\s*\(\d{4}\)/, '').trim() || 'Leykun Jemaneh Ylma';

      // Resolve true sender balance from bank DB if caller didn't pass it explicitly
      let resolvedSenderBalance = senderBalance;
      if (resolvedSenderBalance === undefined && typeof window !== 'undefined') {
        try {
          const rawAccs = localStorage.getItem('tana_accounts');
          const accs = rawAccs ? JSON.parse(rawAccs) : [];
          const hitAcc = Array.isArray(accs)
            ? accs.find((a: any) => String(a?.accountNumber || '').replace(/\D/g, '') === senderAccNum)
            : null;
          if (hitAcc && typeof hitAcc.balance === 'number') {
            resolvedSenderBalance = hitAcc.balance;
          } else {
            const rawUsers = localStorage.getItem('tana_users');
            const users = rawUsers ? JSON.parse(rawUsers) : [];
            const hitUser = Array.isArray(users)
              ? users.find((u: any) => String(u?.accountNumber || '').replace(/\D/g, '') === senderAccNum)
              : null;
            if (hitUser && typeof hitUser.balance === 'number') {
              resolvedSenderBalance = hitUser.balance;
            }
          }
        } catch {}
        if (resolvedSenderBalance === undefined) {
          const existingSmsAcc = this.getAccounts().find(a => a.accountNumber === senderAccNum);
          if (existingSmsAcc && typeof existingSmsAcc.balance === 'number') {
            resolvedSenderBalance = existingSmsAcc.balance;
          }
        }
      }

      // Ensure sender account is registered
      this.ensureAccount(senderAccNum, senderName, resolvedSenderBalance);

      // Automatically switch active SMS conversation to the sender's account
      this.setActiveAccountNumber(senderAccNum);

      // Calculate CBE service fees matching the official layout
      const isOwnTransfer =
        Boolean(senderAccNum && tx.recipientAccount && senderAccNum === tx.recipientAccount.replace(/\D/g, ''));
      const feeInfo = calculateCbeFee(tx.amount || 0, tx.type, isOwnTransfer);
      const serviceCharge = tx.serviceCharge ?? feeInfo.serviceCharge;
      const vat = tx.vat ?? feeInfo.vat;
      const disasterRecovery = tx.disasterRecovery ?? feeInfo.disasterRecovery;
      const totalDebited = tx.totalDebited ?? Number((tx.amount + serviceCharge + vat + disasterRecovery).toFixed(2));

      const debitBody = formatCbeDebitMessage({
        senderName,
        amount: tx.amount,
        senderAccountNumber: senderAccNum,
        serviceCharge,
        vat,
        disasterRecovery,
        totalDebited,
        balance: resolvedSenderBalance,
        receiptUrl,
        feedbackUrl,
      });

      senderSms = this.createSms({
        transactionId: tx.id,
        accountNumber: senderAccNum,
        accountName: senderName,
        role: 'sender',
        bankName: 'CBE',
        sender: 'CBE',
        recipient: tx.recipientAccount || '1000284758657',
        type: 'DEBIT',
        amount: tx.amount,
        serviceCharge,
        vat,
        disasterRecovery,
        totalDebited,
        balance: resolvedSenderBalance,
        message: debitBody,
        receiptUrl,
        feedbackUrl,
        timestamp: tx.createdAt || new Date().toISOString(),
        read: false,
      });

      // 2. RECEIVER SIDE (Credit SMS)
      // Automatically creates independent message account for receiver!
      const receiverAccNum = (tx.recipientAccount || '').replace(/\D/g, '');
      const receiverName = tx.recipientName || 'Beneficiary Customer';

      // If sender account was not 1000419524747 and receiver is not 1000419524747, sync debit copy for default primary user
      if (senderAccNum !== '1000419524747' && receiverAccNum !== '1000419524747') {
        this.createSms({
          transactionId: tx.id,
          accountNumber: '1000419524747',
          accountName: 'Leykun Jemaneh Ylma',
          role: 'sender',
          bankName: 'CBE',
          sender: 'CBE',
          recipient: tx.recipientAccount || '1000284758657',
          type: 'DEBIT',
          amount: tx.amount,
          serviceCharge,
          vat,
          disasterRecovery,
          totalDebited,
          balance: resolvedSenderBalance,
          message: formatCbeDebitMessage({
            senderName: 'Leykun Jemaneh Ylma',
            amount: tx.amount,
            senderAccountNumber: '1000419524747',
            serviceCharge,
            vat,
            disasterRecovery,
            totalDebited,
            balance: resolvedSenderBalance,
            receiptUrl,
            feedbackUrl,
          }),
          receiptUrl,
          feedbackUrl,
          timestamp: tx.createdAt || new Date().toISOString(),
          read: false,
        });
      }

      if (receiverAccNum) {
        // Calculate receiver balance: prefer passed balance, then live bank DB balance, then SMS account balance + amount
        let calcRecBal = receiverBalance;
        if (calcRecBal === undefined && typeof window !== 'undefined') {
          try {
            const rawAccs = localStorage.getItem('tana_accounts');
            const accs = rawAccs ? JSON.parse(rawAccs) : [];
            const hitAcc = Array.isArray(accs)
              ? accs.find((a: any) => String(a?.accountNumber || '').replace(/\D/g, '') === receiverAccNum)
              : null;
            if (hitAcc && typeof hitAcc.balance === 'number') {
              calcRecBal = hitAcc.balance;
            } else {
              const rawUsers = localStorage.getItem('tana_users');
              const users = rawUsers ? JSON.parse(rawUsers) : [];
              const hitUser = Array.isArray(users)
                ? users.find((u: any) => String(u?.accountNumber || '').replace(/\D/g, '') === receiverAccNum)
                : null;
              if (hitUser && typeof hitUser.balance === 'number') {
                calcRecBal = hitUser.balance;
              }
            }
          } catch {}
        }
        if (calcRecBal === undefined) {
          const recAcc = this.getAccounts().find(a => a.accountNumber === receiverAccNum);
          const prevBal = recAcc ? recAcc.balance : 244600.0;
          calcRecBal = Number((prevBal + tx.amount).toFixed(2));
        }

        // Ensure receiver account exists independently
        this.ensureAccount(receiverAccNum, receiverName, calcRecBal);

        const creditBody = formatCbeCreditMessage({
          receiverName,
          amount: tx.amount,
          senderAccountNumber: senderAccNum,
          senderName,
          receiverAccountNumber: receiverAccNum,
          balance: calcRecBal,
          receiptUrl,
          feedbackUrl,
        });

        receiverSms = this.createSms({
          transactionId: tx.id,
          accountNumber: receiverAccNum,
          accountName: receiverName,
          role: 'receiver',
          bankName: 'CBE',
          sender: 'CBE',
          recipient: senderAccNum,
          type: 'CREDIT',
          amount: tx.amount,
          balance: calcRecBal,
          message: creditBody,
          receiptUrl,
          feedbackUrl,
          timestamp: tx.createdAt || new Date().toISOString(),
          read: false,
        });
      }

    } catch (err) {
      console.error('[SmsService] Failed to create dual SMS for transaction:', err);
    }

    return { senderSms, receiverSms };
  }

  /**
   * Simulates a transfer of any amount (defaulting to 500,000 ETB) and produces the authentic CBE SMS messages
   * with accurate Service Charge, VAT (15%), Disaster Recovery (5%), and debited balance.
   */
  static simulateTransfer(params?: {
    amount?: number;
    senderAccount?: string;
    senderName?: string;
    recipientAccount?: string;
    recipientName?: string;
  }): { senderSms: SmsMessage | null; receiverSms: SmsMessage | null } {
    const amount = params?.amount ?? 500000.0;
    const senderAccount = params?.senderAccount || '1000419524747';
    const senderName = params?.senderName || 'Leykun Jemaneh Ylma';
    const recipientAccount = params?.recipientAccount || '1000284758657';
    const recipientName = params?.recipientName || 'Dawit Haile';

    const feeInfo = calculateCbeFee(amount, 'transfer', false);
    const serviceCharge = feeInfo.serviceCharge;
    const vat = feeInfo.vat;
    const disasterRecovery = feeInfo.disasterRecovery;
    const totalDebited = feeInfo.totalDebited;

    // Get current sender account balance
    const accounts = this.getAccounts();
    const senderAccObj = accounts.find(a => a.accountNumber === senderAccount.replace(/\D/g, ''));
    let currentBalance = senderAccObj?.balance ?? 18450.50;
    currentBalance = Math.max(0, currentBalance - totalDebited);

    const txId = generateCbeTxId();

    const mockTx: Transaction = {
      id: txId,
      type: 'transfer',
      senderId: 'user_1',
      senderName,
      senderAccount,
      recipientName,
      recipientAccount,
      recipientBank: 'Commercial Bank of Ethiopia',
      amount,
      fee: feeInfo.totalFee,
      serviceCharge,
      vat,
      disasterRecovery,
      totalDebited,
      description: 'CBE Mobile Transfer',
      status: 'success',
      reference: 'REF-' + txId.slice(-6),
      category: 'ACCOUNT TO ACCOUNT',
      createdAt: new Date().toISOString(),
    };

    return this.createSmsFromTransaction(mockTx, currentBalance, undefined, 500000.0);
  }

  /**
   * Marks all messages for an account as read.
   */
  static markAllAsRead(accountNumber?: string): void {
    const messages = this.getSmsMessages();
    let changed = false;
    const cleanAcc = accountNumber ? String(accountNumber).replace(/\D/g, '') : '';
    messages.forEach(m => {
      const mAcc = String(m.accountNumber || '').replace(/\D/g, '');
      if (!cleanAcc || mAcc === cleanAcc) {
        if (!m.read) {
          m.read = true;
          changed = true;
        }
      }
    });
    if (changed) {
      this.saveMessages(messages);
    }
    // Clear any queued receiver SMS alerts for accounts just marked as read
    const pending = this.readPendingReceiverSmsNotifications();
    if (pending.length > 0) {
      const remaining = cleanAcc
        ? pending.filter((p) => String(p?.accountNumber || '').replace(/\D/g, '') !== cleanAcc)
        : [];
      if (remaining.length !== pending.length) {
        this.savePendingReceiverSmsNotifications(remaining);
      }
    }
  }

  /**
   * Deletes all messages for a specific account.
   */
  static clearAccountMessages(accountNumber: string): void {
    const messages = this.getSmsMessages();
    const remaining = messages.filter(m => m.accountNumber !== accountNumber);
    this.saveMessages(remaining);
  }

  /**
   * Deletes a single message by ID.
   */
  static deleteSms(id: string): void {
    const messages = this.getSmsMessages();
    const remaining = messages.filter(m => m.id !== id);
    if (remaining.length !== messages.length) {
      this.saveMessages(remaining);
    }
  }

  /**
   * Returns accounts grouped according to the days transactions occurred:
   * 1. The account with the most recent transaction is first and displays "Now".
   * 2. Other accounts display their transaction time.
   * 3. Grouped by days: Recent, Yesterday, Last week, Last month, Older.
   */
  static getGroupedAccounts(): AccountGroupSection[] {
    try {
      const accounts = this.getAccounts() || [];
      const allMessages = this.getSmsMessages() || [];

      // Map each account to its latest message timestamp
      const accountMetas: AccountTimeMeta[] = accounts
        .filter(acc => acc && typeof acc === 'object')
        .map(acc => {
          const cleanAcc = String(acc.accountNumber || '').replace(/\D/g, '');
          const accMessages = allMessages.filter(
            m => m && String(m.accountNumber || '').replace(/\D/g, '') === cleanAcc
          );
          const sortedMessages = [...accMessages].sort((a, b) => {
            const timeA = new Date(a?.timestamp || 0).getTime();
            const timeB = new Date(b?.timestamp || 0).getTime();
            return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
          });
          const latestTimestamp = sortedMessages[0]?.timestamp || acc.lastUpdated || null;
          const unreadCount = accMessages.filter(m => m && !m.read).length;

          return {
            account: acc,
            latestTimestamp,
            timeLabel: '',
            isNow: false,
            groupKey: 'older',
            groupTitle: 'Older',
            unreadCount,
          };
        });

      // Identify the sender and receiver of the most recent transaction (strictly max 2 accounts)
      let latestSenderAcc = '';
      let latestReceiverAcc = '';
      const nowRoleMap = new Map<string, 'sender' | 'receiver'>();

      // 1. Check live LocalDb transactions ('tana_transactions') and legacy 'cbe_transactions'
      try {
        if (typeof window !== 'undefined') {
          const storedTxRaw =
            localStorage.getItem('tana_transactions') || localStorage.getItem('cbe_transactions');
          if (storedTxRaw) {
            const txList = JSON.parse(storedTxRaw);
            if (Array.isArray(txList) && txList.length > 0) {
              const sortedTx = [...txList].sort((a: any, b: any) => {
                const timeA = new Date(a?.createdAt || a?.date || a?.timestamp || 0).getTime();
                const timeB = new Date(b?.createdAt || b?.date || b?.timestamp || 0).getTime();
                return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
              });
              const latestTx = sortedTx[0];
              if (latestTx) {
                const sClean = String(latestTx.senderAccount || '').replace(/\D/g, '');
                const rClean = String(latestTx.recipientAccount || '').replace(/\D/g, '');
                if (sClean) {
                  latestSenderAcc = sClean;
                  nowRoleMap.set(sClean, 'sender');
                }
                if (rClean && rClean !== sClean) {
                  latestReceiverAcc = rClean;
                  nowRoleMap.set(rClean, 'receiver');
                }
              }
            }
          }
        }
      } catch {
        // Non-blocking fallback
      }

      // 2. Check SMS messages for the latest transaction sender and receiver if not yet found
      const sortedAllMessages = [...allMessages]
        .filter(m => m && !m.forAllUsers && m.accountNumber !== 'ALL' && m.id !== 'sms-cbe-holiday-2019')
        .sort((a, b) => {
          const timeA = new Date(a?.timestamp || 0).getTime();
          const timeB = new Date(b?.timestamp || 0).getTime();
          return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
        });

      if (nowRoleMap.size < 2 && sortedAllMessages.length > 0) {
        const topMsg = sortedAllMessages[0];
        const topTxId = topMsg.transactionId;
        const topClean = String(topMsg.accountNumber || '').replace(/\D/g, '');
        if (topClean && !nowRoleMap.has(topClean)) {
          const inferredRole: 'sender' | 'receiver' =
            topMsg.role === 'sender' || topMsg.type === 'TRANSFER' || topMsg.type === 'DEBIT'
              ? 'sender'
              : 'receiver';
          nowRoleMap.set(topClean, inferredRole);
          if (inferredRole === 'sender' && !latestSenderAcc) latestSenderAcc = topClean;
          if (inferredRole === 'receiver' && !latestReceiverAcc) latestReceiverAcc = topClean;
        }

        if (topTxId && nowRoleMap.size < 2) {
          const matchingTxMsgs = sortedAllMessages.filter(m => m.transactionId === topTxId);
          for (const m of matchingTxMsgs) {
            const cleanM = String(m.accountNumber || '').replace(/\D/g, '');
            if (cleanM && !nowRoleMap.has(cleanM)) {
              const roleM: 'sender' | 'receiver' =
                m.role === 'sender' || m.type === 'TRANSFER' || m.type === 'DEBIT'
                  ? 'sender'
                  : 'receiver';
              nowRoleMap.set(cleanM, roleM);
              if (roleM === 'sender' && !latestSenderAcc) latestSenderAcc = cleanM;
              if (roleM === 'receiver' && !latestReceiverAcc) latestReceiverAcc = cleanM;
            }
            if (nowRoleMap.size >= 2) break;
          }
        }

        if (nowRoleMap.size < 2) {
          const otherParty = topMsg.role === 'sender' ? topMsg.recipient : topMsg.sender;
          if (otherParty && typeof otherParty === 'string') {
            const cleanOther = String(otherParty).replace(/\D/g, '');
            if (cleanOther) {
              const matchedAcc = accounts.find(a => {
                const cleanA = String(a?.accountNumber || '').replace(/\D/g, '');
                return cleanA && (cleanA === cleanOther || (cleanOther.length >= 4 && cleanA.endsWith(cleanOther.slice(-4))));
              });
              const cleanFound = matchedAcc ? String(matchedAcc.accountNumber || '').replace(/\D/g, '') : '';
              if (cleanFound && !nowRoleMap.has(cleanFound)) {
                const otherRole: 'sender' | 'receiver' = topMsg.role === 'sender' ? 'receiver' : 'sender';
                nowRoleMap.set(cleanFound, otherRole);
              }
            }
          }
        }
      }

      // If still need counterpart, pick the next highest activity account
      if (nowRoleMap.size < 2 && accountMetas.length > 0) {
        const sortedFallback = [...accountMetas].sort((a, b) => {
          const timeA = a.latestTimestamp ? new Date(a.latestTimestamp).getTime() : 0;
          const timeB = b.latestTimestamp ? new Date(b.latestTimestamp).getTime() : 0;
          return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
        });
        for (const meta of sortedFallback) {
          const cleanAcc = String(meta.account?.accountNumber || '').replace(/\D/g, '');
          if (cleanAcc && !nowRoleMap.has(cleanAcc)) {
            const hasSender = Array.from(nowRoleMap.values()).includes('sender');
            nowRoleMap.set(cleanAcc, hasSender ? 'receiver' : 'sender');
          }
          if (nowRoleMap.size >= 2) break;
        }
      }

      // Strictly keep max 2 accounts: latest Sender & Receiver
      const finalNowRoleMap = new Map<string, 'sender' | 'receiver'>(
        Array.from(nowRoleMap.entries()).slice(0, 2)
      );

      // Sort all accounts:
      // 1. The two "Now" accounts (receiver & sender of latest transaction) are ALWAYS FIRST
      // 2. The other accounts are sorted by their timestamp descending
      accountMetas.sort((a, b) => {
        const aClean = String(a.account?.accountNumber || '').replace(/\D/g, '');
        const bClean = String(b.account?.accountNumber || '').replace(/\D/g, '');
        const aRole = aClean ? finalNowRoleMap.get(aClean) : undefined;
        const bRole = bClean ? finalNowRoleMap.get(bClean) : undefined;

        if (aRole && !bRole) return -1;
        if (!aRole && bRole) return 1;
        if (aRole && bRole && aRole !== bRole) {
          // Receiver first, then Sender
          return aRole === 'receiver' ? -1 : 1;
        }

        const timeA = a.latestTimestamp ? new Date(a.latestTimestamp).getTime() : 0;
        const timeB = b.latestTimestamp ? new Date(b.latestTimestamp).getTime() : 0;
        return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
      });

      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      let nonNowRecentIndex = 0;

      accountMetas.forEach((item) => {
        const cleanAcc = String(item.account?.accountNumber || '').replace(/\D/g, '');
        const nowRole = cleanAcc ? finalNowRoleMap.get(cleanAcc) || null : null;

        // Strictly pin the 2 latest transaction accounts (Receiver & Sender) into Recent with explicit badges
        if (nowRole) {
          item.groupKey = 'recent';
          item.groupTitle = 'Recent';
          item.isNow = true;
          item.nowRole = nowRole;
          item.timeLabel = nowRole === 'receiver' ? 'Now • Receiver' : 'Now • Sender';
          return;
        }

        if (!item.latestTimestamp) {
          item.timeLabel = 'No activity';
          item.isNow = false;
          item.nowRole = null;
          item.groupKey = 'older';
          item.groupTitle = 'Older';
          return;
        }

        const date = new Date(item.latestTimestamp);
        if (isNaN(date.getTime())) {
          item.timeLabel = 'No activity';
          item.isNow = false;
          item.nowRole = null;
          item.groupKey = 'older';
          item.groupTitle = 'Older';
          return;
        }

        const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
        const diffDays = Math.round((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));

        if (diffDays <= 0) {
          item.groupKey = 'recent';
          item.groupTitle = 'Recent';
          item.isNow = false;
          item.nowRole = null;
          nonNowRecentIndex++;
          const staggeredDate = new Date(date.getTime() - (nonNowRecentIndex * 15 * 60 * 1000));
          const displayDate = (!isNaN(staggeredDate.getTime()) && staggeredDate.getDate() === date.getDate()) ? staggeredDate : date;
          item.timeLabel = displayDate.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
          });
        } else if (diffDays === 1) {
          item.groupKey = 'yesterday';
          item.groupTitle = 'Yesterday';
          item.isNow = false;
          item.nowRole = null;
          item.timeLabel = 'Yesterday';
        } else if (diffDays > 1 && diffDays <= 7) {
          const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
          item.groupKey = 'last_week';
          item.groupTitle = 'Last week';
          item.isNow = false;
          item.timeLabel = weekday;
        } else if (diffDays > 7 && diffDays <= 31) {
          const monthDay = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          item.groupKey = 'last_month';
          item.groupTitle = 'Last month';
          item.isNow = false;
          item.timeLabel = monthDay;
        } else {
          const monthDay = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          item.groupKey = 'older';
          item.groupTitle = 'Older';
          item.isNow = false;
          item.timeLabel = monthDay;
        }
      });

      // Group into structured sections in order
      const groupOrder: Array<{ key: AccountTimeMeta['groupKey']; title: string }> = [
        { key: 'recent', title: 'Recent' },
        { key: 'yesterday', title: 'Yesterday' },
        { key: 'last_week', title: 'Last week' },
        { key: 'last_month', title: 'Last month' },
        { key: 'older', title: 'Older' },
      ];

      const sections: AccountGroupSection[] = [];
      for (const grp of groupOrder) {
        const matching = accountMetas.filter(m => m.groupKey === grp.key);
        if (matching.length > 0) {
          sections.push({
            key: grp.key,
            title: grp.title,
            accounts: matching,
          });
        }
      }

      return sections;
    } catch (err) {
      console.error('[SmsService] getGroupedAccounts safe fallback:', err);
      return [];
    }
  }
}

export const smsService = SmsService;
