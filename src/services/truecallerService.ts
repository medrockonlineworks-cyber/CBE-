import { 
  TruecallerBankAccount, 
  TruecallerAlert, 
  TruecallerRole, 
  TruecallerBankKey,
  TruecallerBackgroundApp,
  TruecallerBaseTheme,
  TruecallerColorAccent,
  TruecallerThemeConfig
} from '../types/truecaller';
import { Transaction } from '../types';
import { ALL_NEW_REGISTERED_ENTRIES } from '../lib/additionalAccountsData';
import { getCanonicalCbeRegisteredAccounts } from '../lib/cbeAccountRegistrySync';
import { generateCbeTxId } from '../lib/mockData';
import { calculateCbeFee } from '../lib/cbeTariff';
import { PushNotificationService } from './pushNotificationService';
import { CrossAppSyncService } from './crossAppSyncService';
import { SubAppInstallService } from './subAppInstallService';

function lookupLiveBankBalance(accountNumber?: string | null): number | undefined {
  const cleanAcc = String(accountNumber || '').replace(/\D/g, '');
  if (!cleanAcc || typeof window === 'undefined') return undefined;
  try {
    const rawAccs = localStorage.getItem('tana_accounts');
    if (rawAccs) {
      const accs = JSON.parse(rawAccs);
      if (Array.isArray(accs)) {
        const hit = accs.find(
          (a: any) => String(a?.accountNumber || '').replace(/\D/g, '') === cleanAcc
        );
        if (hit && typeof hit.balance === 'number' && !Number.isNaN(hit.balance)) {
          return Number(hit.balance);
        }
      }
    }
    const rawUsers = localStorage.getItem('tana_users');
    if (rawUsers) {
      const users = JSON.parse(rawUsers);
      if (Array.isArray(users)) {
        const hit = users.find(
          (u: any) => String(u?.accountNumber || '').replace(/\D/g, '') === cleanAcc
        );
        if (hit && typeof hit.balance === 'number' && !Number.isNaN(hit.balance)) {
          return Number(hit.balance);
        }
      }
    }
  } catch {}
  return undefined;
}

function lookupRecordedSmsForTx(
  txRef: string,
  role: 'sender' | 'receiver',
  accountNumber?: string
): {
  balance?: number;
  serviceCharge?: number;
  vat?: number;
  disasterRecovery?: number;
  totalDebited?: number;
} | null {
  if (!txRef || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('bank_sms_messages_v6');
    if (!raw) return null;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return null;
    const cleanAcc = String(accountNumber || '').replace(/\D/g, '');
    const hit =
      list.find(
        (m: any) =>
          m?.transactionId === txRef &&
          m?.role === role &&
          (!cleanAcc || String(m?.accountNumber || '').replace(/\D/g, '') === cleanAcc)
      ) ||
      list.find((m: any) => m?.transactionId === txRef && m?.role === role);
    if (!hit) return null;
    return {
      balance: typeof hit.balance === 'number' && !Number.isNaN(hit.balance) ? hit.balance : undefined,
      serviceCharge: typeof hit.serviceCharge === 'number' ? hit.serviceCharge : undefined,
      vat: typeof hit.vat === 'number' ? hit.vat : undefined,
      disasterRecovery: typeof hit.disasterRecovery === 'number' ? hit.disasterRecovery : undefined,
      totalDebited: typeof hit.totalDebited === 'number' ? hit.totalDebited : undefined,
    };
  } catch {
    return null;
  }
}

function buildAuthenticCbeDebitSmsText(params: {
  holderName: string;
  amount: number;
  maskedAccount: string;
  serviceCharge: number;
  vat: number;
  disasterRecovery: number;
  totalDebited: number;
  balanceAfter: number;
  receiptCode: string;
}): string {
  const cleanName =
    params.holderName
      .replace(/\s*\(Admin\)/i, '')
      .replace(/\s*\(User [XY]\)/i, '')
      .trim() || 'Leykun Jemaneh Ylma';
  const amtStr =
    params.amount % 1 === 0 ? `${params.amount.toFixed(1)}.` : `${params.amount.toFixed(2)}.`;
  const scStr = Number(params.serviceCharge || 0).toFixed(2);
  const vatStr = Number(params.vat || 0).toFixed(2);
  const drStr = Number(params.disasterRecovery || 0).toFixed(2);
  const totStr = Number(params.totalDebited || params.amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const balStr = Number(params.balanceAfter || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `Dear ${cleanName} A debit transaction of ETB ${amtStr} has occurred on your account ${params.maskedAccount}. Service charge of ETB ${scStr} and VAT(15%) of ETB${vatStr} and Disaster Recovery(5%) of ${drStr} with total of ETB${totStr} .Your current balance is ETB${balStr}. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxG${params.receiptCode} for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`;
}

const STORAGE_TC_ACCOUNTS_KEY = 'tc_sim_accounts_v2';
const STORAGE_TC_ALERTS_KEY = 'tc_sim_alerts_v2';
const STORAGE_TC_ACTIVE_ACC_KEY = 'tc_sim_active_account_id';
const STORAGE_TC_BASE_THEME_KEY = 'tc_theme_base';
const STORAGE_TC_ACCENT_THEME_KEY = 'tc_theme_accent';
const PENDING_RECEIVER_TC_NOTIFS_KEY = 'cbe_pending_receiver_tc_notifs_v1';
const STORAGE_TC_ACTIVE_POPDOWN_KEY = 'cbe_tc_active_popdown_v1';
const STORAGE_TC_DISMISSED_POPDOWN_KEY = 'cbe_tc_dismissed_popdown_ids_v1';

const formatTruecallerClockTime = (dateInput?: Date | string): string => {
  try {
    const dt = dateInput ? new Date(dateInput) : new Date();
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
    }
  } catch {}
  return new Date().toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
};

export const TRUECALLER_ACCENT_PRESETS: TruecallerColorAccent[] = [
  {
    id: 'classic_blue',
    name: 'Truecaller Blue',
    primary: '#0066FF',
    secondary: '#0052cc',
    gradientFrom: '#0066FF',
    gradientTo: '#0066FF',
    lightBg: '#E5EEFA',
    glow: 'rgba(0, 102, 255, 0.42)',
    badgeText: 'Classic'
  },
  {
    id: 'truecaller_gold',
    name: 'Truecaller Gold',
    primary: '#D4AF37',
    secondary: '#B89218',
    gradientFrom: '#8C6D1F',
    gradientTo: '#FFD700',
    lightBg: '#FEF3C7',
    glow: 'rgba(212, 175, 55, 0.45)',
    badgeText: 'VIP Gold',
    isGold: true
  },
  {
    id: 'cbe_purple',
    name: 'CBE Purple',
    primary: '#70189F',
    secondary: '#541278',
    gradientFrom: '#3B0754',
    gradientTo: '#8A2BE2',
    lightBg: '#F3E8FF',
    glow: 'rgba(112, 24, 159, 0.4)',
    badgeText: 'CBE Bank'
  },
  {
    id: 'emerald_green',
    name: 'Verified Emerald',
    primary: '#10B981',
    secondary: '#059669',
    gradientFrom: '#064E3B',
    gradientTo: '#10B981',
    lightBg: '#D1FAE5',
    glow: 'rgba(16, 185, 129, 0.4)',
    badgeText: 'Shield'
  },
  {
    id: 'sunset_orange',
    name: 'Sunset Orange',
    primary: '#F97316',
    secondary: '#EA580C',
    gradientFrom: '#7C2D12',
    gradientTo: '#F97316',
    lightBg: '#FFEDD5',
    glow: 'rgba(249, 115, 22, 0.4)',
    badgeText: 'Vibrant'
  },
  {
    id: 'electric_cyan',
    name: 'Cyber Cyan',
    primary: '#06B6D4',
    secondary: '#0891B2',
    gradientFrom: '#164E63',
    gradientTo: '#06B6D4',
    lightBg: '#CFFAFE',
    glow: 'rgba(6, 182, 212, 0.4)',
    badgeText: 'Neon'
  },
  {
    id: 'crimson_red',
    name: 'Crimson Red',
    primary: '#EF4444',
    secondary: '#DC2626',
    gradientFrom: '#7F1D1D',
    gradientTo: '#EF4444',
    lightBg: '#FEE2E2',
    glow: 'rgba(239, 68, 68, 0.4)',
    badgeText: 'Alert'
  },
  {
    id: 'rose_pink',
    name: 'Rose Pink',
    primary: '#EC4899',
    secondary: '#DB2777',
    gradientFrom: '#831843',
    gradientTo: '#EC4899',
    lightBg: '#FCE7F3',
    glow: 'rgba(236, 72, 153, 0.4)',
    badgeText: 'Vivid'
  }
];

export const TRUECALLER_BASE_THEMES: { id: TruecallerBaseTheme; name: string; desc: string; bg: string; cardBg: string }[] = [
  { id: 'dark', name: 'Dark Slate', desc: 'Standard dark theme', bg: '#121316', cardBg: '#1a1d24' },
  { id: 'amoled', name: 'AMOLED Black', desc: 'Pure pitch black OLED', bg: '#000000', cardBg: '#111111' },
  { id: 'midnight', name: 'Midnight Navy', desc: 'Deep ocean blue dark', bg: '#0a1128', cardBg: '#111c38' },
  { id: 'light', name: 'Clean Light', desc: 'Crisp bright white', bg: '#f8fafc', cardBg: '#ffffff' },
];

export const BANK_PRESETS: { key: TruecallerBankKey; name: string; shortName: string; color: string; defaultPrefix: string; accLength: number; defaultApp: TruecallerBackgroundApp }[] = [
  { key: 'cbe', name: 'CBE', shortName: 'CBE', color: '#5e1887', defaultPrefix: '1000', accLength: 13, defaultApp: 'tiktok' },
  { key: 'telebirr', name: 'telebirr', shortName: 'Telebirr', color: '#0085ca', defaultPrefix: '09', accLength: 10, defaultApp: 'telegram' },
  { key: 'abyssinia', name: 'Abyssinia Bank', shortName: 'BOA', color: '#f59e0b', defaultPrefix: '112', accLength: 10, defaultApp: 'youtube' },
  { key: 'awash', name: 'Awash Bank', shortName: 'Awash', color: '#ea580c', defaultPrefix: '013', accLength: 14, defaultApp: 'instagram' },
  { key: 'dashen', name: 'Dashen Bank', shortName: 'Dashen', color: '#1e3a8a', defaultPrefix: '550', accLength: 13, defaultApp: 'dashen' },
  { key: 'oromia', name: 'Oromia Bank', shortName: 'Oromia', color: '#b91c1c', defaultPrefix: '142', accLength: 11, defaultApp: 'telegram' },
  { key: 'coop', name: 'Coop Bank', shortName: 'Coop', color: '#0284c7', defaultPrefix: '102', accLength: 11, defaultApp: 'youtube' },
  { key: 'hibret', name: 'Hibret Bank', shortName: 'Hibret', color: '#4338ca', defaultPrefix: '110', accLength: 11, defaultApp: 'instagram' },
  { key: 'nib', name: 'Nib Bank', shortName: 'Nib', color: '#0d9488', defaultPrefix: '700', accLength: 10, defaultApp: 'tiktok' },
  { key: 'wegagen', name: 'Wegagen Bank', shortName: 'Wegagen', color: '#d97706', defaultPrefix: '081', accLength: 12, defaultApp: 'telegram' },
  { key: 'zemen', name: 'Zemen Bank', shortName: 'Zemen', color: '#dc2626', defaultPrefix: '201', accLength: 12, defaultApp: 'youtube' },
  { key: 'custom', name: 'Other Bank', shortName: 'Custom', color: '#4b5563', defaultPrefix: '100', accLength: 10, defaultApp: 'tiktok' },
];

export function getBankKeyFromName(nameOrKey?: string): TruecallerBankKey {
  if (!nameOrKey) return 'cbe';
  const lower = nameOrKey.toLowerCase();
  if (lower.includes('telebirr') || lower.includes('ethio telecom')) return 'telebirr';
  if (lower.includes('abyssinia') || lower.includes('boa')) return 'abyssinia';
  if (lower.includes('awash')) return 'awash';
  if (lower.includes('dashen')) return 'dashen';
  if (lower.includes('oromia')) return 'oromia';
  if (lower.includes('coop')) return 'coop';
  if (lower.includes('hibret')) return 'hibret';
  if (lower.includes('nib')) return 'nib';
  if (lower.includes('wegagen')) return 'wegagen';
  if (lower.includes('zemen')) return 'zemen';
  if (lower.includes('cbe') || lower.includes('commercial')) return 'cbe';
  return 'custom';
}

export function getDefaultBackgroundApp(bankKey: TruecallerBankKey): TruecallerBackgroundApp {
  const match = BANK_PRESETS.find(p => p.key === bankKey);
  return match?.defaultApp || 'tiktok';
}

export function maskTruecallerAccount(acc: string): string {
  const clean = (acc || '').replace(/\s+/g, '');
  if (!clean) return '1********0913';
  const withStars = clean.replace(/X/g, '*');
  if (withStars.includes('*')) return withStars;
  if (clean.length <= 5) return clean;
  const first = clean.charAt(0);
  const last = clean.slice(-4);
  // Truecaller style matches reference photo IMG_20260905_131647_440.jpg: "1********0913"
  return `${first}${'*'.repeat(8)}${last}`;
}

export function formatCurrentTimeString(): string {
  const d = new Date();
  let hours = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const minutesStr = minutes < 10 ? '0' + minutes : minutes;
  return `${hours}:${minutesStr} ${ampm}`;
}

export function formatTimeFromIso(isoString?: string): string {
  if (!isoString) return formatCurrentTimeString();
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return formatCurrentTimeString();
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const minutesStr = minutes < 10 ? '0' + minutes : minutes;
    return `${hours}:${minutesStr} ${ampm}`;
  } catch {
    return formatCurrentTimeString();
  }
}

const DEFAULT_ACCOUNTS: TruecallerBankAccount[] = [
  {
    id: 'tc-acc-cbe-leykun',
    bankKey: 'cbe',
    bankName: 'CBE',
    accountNumber: '1000419524747',
    maskedAccount: '1*********4747',
    holderName: 'Leykun Jemaneh Ylma',
    accountType: 'Savings Account',
    phone: '+251 91 104 4747',
    balance: 298.54,
    backgroundApp: 'tiktok',
    lastTransactionAt: '2026-09-07T12:54:00Z'
  },
  {
    id: 'tc-acc-cbe-user-x',
    bankKey: 'cbe',
    bankName: 'CBE',
    accountNumber: '1000419529165',
    maskedAccount: '1*********9165',
    holderName: 'User X (Leykun Jemaneh)',
    accountType: 'Savings Account',
    phone: '+251 91 104 9165',
    balance: 5420.50,
    backgroundApp: 'tiktok',
    lastTransactionAt: '2026-09-05T11:58:00Z'
  },
  {
    id: 'tc-acc-cbe-user-y',
    bankKey: 'cbe',
    bankName: 'CBE',
    accountNumber: '1000419520913',
    maskedAccount: '1*********0913',
    holderName: 'User Y (Abebe Bikila)',
    accountType: 'Savings Account',
    phone: '+251 92 104 0913',
    balance: 74600.00,
    backgroundApp: 'tiktok',
    lastTransactionAt: '2026-09-05T14:35:00Z'
  },
  {
    id: 'tc-acc-telebirr',
    bankKey: 'telebirr',
    bankName: 'telebirr',
    accountNumber: '0911049165',
    maskedAccount: '0XXXXXXXX9165',
    holderName: 'Leykun Jemaneh',
    accountType: 'Mobile Wallet',
    phone: '+251 91 104 9165',
    balance: 3250.00,
    backgroundApp: 'telegram',
    lastTransactionAt: '2026-09-05T10:45:00Z'
  },
  {
    id: 'tc-acc-boa',
    bankKey: 'abyssinia',
    bankName: 'Abyssinia Bank',
    accountNumber: '1128472910',
    maskedAccount: '1XXXXXXXX2910',
    holderName: 'Selamawit Tekle Haile',
    accountType: 'Salary Account',
    phone: '+251 92 345 6789',
    balance: 14850.00,
    backgroundApp: 'youtube',
    lastTransactionAt: '2026-09-05T09:30:00Z'
  },
  {
    id: 'tc-acc-awash',
    bankKey: 'awash',
    bankName: 'Awash Bank',
    accountNumber: '01304859182300',
    maskedAccount: '0XXXXXXXX2300',
    holderName: 'Kasahun Yematawork',
    accountType: 'Business Account',
    phone: '+251 93 456 7890',
    balance: 28400.00,
    backgroundApp: 'instagram',
    lastTransactionAt: '2026-09-05T08:15:00Z'
  },
  {
    id: 'tc-acc-dashen',
    bankKey: 'dashen',
    bankName: 'Dashen Bank',
    accountNumber: '5502877108011',
    maskedAccount: '5*********8011',
    holderName: 'Leykun Jemaneh Yilma',
    accountType: 'Amana Savings Account',
    phone: '+251 91 104 8011',
    balance: 778.18,
    backgroundApp: 'dashen',
    lastTransactionAt: '2026-09-11T05:40:00Z'
  },
];

const DEFAULT_ALERTS: TruecallerAlert[] = [
  {
    id: 'tc-alert-cbe-holiday-2019',
    accountId: 'tc-acc-cbe-leykun',
    bankKey: 'cbe',
    bankName: 'CBE',
    role: 'receiver',
    amount: 0.00,
    maskedAccount: '1*********4747',
    fullAccount: 'ALL',
    holderName: 'All CBE Customers',
    counterpartyName: 'Commercial Bank of Ethiopia',
    counterpartyAccount: 'CBE',
    balanceAfter: 18450.50,
    timeString: '8:00 AM',
    timestamp: '2026-09-11T08:00:00Z',
    summaryText: 'ውድ ደንበኛችን እንኳን ለ2019 ዓ.ም. የዘመን መለወጫ በዓል አደረሰዎ! በዓሉ የሰላም እና የደስታ እንዲሆንልዎ እንመኛለን! መስፈንጠሪያውን በመጫን ካርድዎን ያግኙ፡፡ የኢትዮጵያ ንግድ ባንክ፣ ሁሌም የሚተማመኑበት ባንክ:: https://combanketh.et/holidays',
    txId: 'CBE-HOLIDAY-2019',
    fullSmsText: 'ውድ ደንበኛችን እንኳን ለ2019 ዓ.ም. የዘመን መለወጫ በዓል አደረሰዎ! በዓሉ የሰላም እና የደስታ እንዲሆንልዎ እንመኛለን! መስፈንጠሪያውን በመጫን ካርድዎን ያግኙ፡፡ የኢትዮጵያ ንግድ ባንክ፣ ሁሌም የሚተማመኑበት ባንክ:: https://combanketh.et/holidays',
    read: true,
    backgroundApp: 'tiktok',
    forAllUsers: true,
  },
  {
    id: 'tc-alert-seed-receive-50-cbe',
    accountId: 'tc-acc-cbe-leykun',
    bankKey: 'cbe',
    bankName: 'CBE',
    role: 'receiver',
    amount: 50.00,
    maskedAccount: '1*********4747',
    fullAccount: '1000419524747',
    holderName: 'Leykun Jemaneh Ylma',
    counterpartyName: 'Kasahun Yematawork Lema',
    counterpartyAccount: '1000482918925',
    balanceAfter: 1805.47,
    timeString: '6:51 PM',
    timestamp: '2026-08-21T18:51:00Z',
    summaryText: 'Account 1*********4747 credited with ETB 50.00.',
    txId: 'v2-hfHCxGwmcij7q3ExbiWb',
    fullSmsText: `Dear Leykun Jemaneh Ylma You have received ETB 50.00 from account 1*********8925 (Kasahun Yematawork Lema) to your account 1*********4747. Your current balance is ETB1,805.47. Thanks for Banking with CBE.\nhttps://mreciept.cbe.com.et/v2-hfHCxGwmcij7q3ExbiWb for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    read: false,
    backgroundApp: 'tiktok',
  },
  {
    id: 'tc-alert-seed-debit-20-cbe',
    accountId: 'tc-acc-cbe-leykun',
    bankKey: 'cbe',
    bankName: 'CBE',
    role: 'sender',
    amount: 20.00,
    maskedAccount: '1*********4747',
    fullAccount: '1000419524747',
    holderName: 'Leykun Jemaneh Ylma',
    counterpartyName: 'Service & Disaster Recovery',
    counterpartyAccount: '1000419520913',
    balanceAfter: 298.54,
    timeString: '12:54 PM',
    timestamp: '2026-09-05T12:54:00Z',
    summaryText: 'Account 1*********4747 debited with ETB 20.00.',
    txId: 'v2-hfHCxGKNY8V0W9qoyCPX',
    fullSmsText: `Dear Leykun Jemaneh Ylma A debit transaction of ETB 20.0. has occurred on your account 1*********4747. Service charge of ETB 0.00 and VAT(15%) of 0.0 and Disaster Recovery(5%) of 0.00 with total of ETB20.00 .Your current balance is ETB298.54. Thanks for Banking with CBE.\nhttps://mreciept.cbe.com.et/v2-hfHCxGKNY8V0W9qoyCPX for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    read: false,
    backgroundApp: 'tiktok',
  },
  {
    id: 'tc-alert-seed-credit-ref-cbe',
    accountId: 'tc-acc-cbe-leykun',
    bankKey: 'cbe',
    bankName: 'CBE',
    role: 'receiver',
    amount: 50.00,
    maskedAccount: '1*********4747',
    fullAccount: '1000419524747',
    holderName: 'Leykun',
    counterpartyName: 'Dejene Buta',
    counterpartyAccount: '1000419520842',
    balanceAfter: 348.54,
    timeString: '4:41 PM',
    timestamp: '2026-09-05T16:41:01Z',
    summaryText: 'Account 1*********4747 credited with ETB 50.00.',
    txId: 'FT26248KLR82',
    fullSmsText: `Dear Leykun your Account 1*********4747 has been Credited with ETB 50.00 from Dejene Buta, on 05/09/2026 at 16:41:01 with Ref No FT26248KLR82 Your Current Balance is ETB 348.54. Thank you for Banking with CBE!\nhttps://mbreceipt.cbe.com.et/v2-hfHCxGFT26248KLR82 for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    read: false,
    backgroundApp: 'tiktok',
  },
  {
    id: 'tc-alert-seed-receive-4500',
    accountId: 'tc-acc-cbe-user-y',
    bankKey: 'cbe',
    bankName: 'CBE',
    role: 'receiver',
    amount: 4500.00,
    maskedAccount: '1*********0913',
    fullAccount: '1000419520913',
    holderName: 'User Y (Abebe Bikila)',
    counterpartyName: 'User X (Leykun Jemaneh)',
    counterpartyAccount: '1000419529165',
    balanceAfter: 79100.00,
    timeString: 'Now',
    timestamp: new Date().toISOString(),
    summaryText: 'Account 1*********0913 credited with ETB 4,500.00.',
    txId: 'FT264500RC913',
    fullSmsText: `Dear User Y (Abebe Bikila) You have received ETB 4,500.00 from account 1*********9165 (User X) to your account 1*********0913. Your current balance is ETB79,100.00. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxG4500RC913 for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    read: false,
    backgroundApp: 'tiktok',
  },
  {
    id: 'tc-alert-seed-send-4500',
    accountId: 'tc-acc-cbe-user-x',
    bankKey: 'cbe',
    bankName: 'CBE',
    role: 'sender',
    amount: 4500.00,
    maskedAccount: '1*********9165',
    fullAccount: '1000419529165',
    holderName: 'User X (Leykun Jemaneh)',
    counterpartyName: 'User Y (Abebe Bikila)',
    counterpartyAccount: '1000419520913',
    balanceAfter: 920.50,
    timeString: 'Now',
    timestamp: new Date().toISOString(),
    summaryText: 'Account 1*********9165 debited with ETB 4,500.00.',
    txId: 'FT264500SD165',
    fullSmsText: `Dear User X (Leykun Jemaneh) A debit transaction of ETB 4500.0. has occurred on your account 1*********9165. Service charge of ETB 0.00 and VAT(15%) of 0.0 and Disaster Recovery(5%) of 0.00 with total of ETB4500.00 .Your current balance is ETB920.50. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxG4500SD165 for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`,
    read: false,
    backgroundApp: 'tiktok',
  },
  {
    id: 'tc-alert-seed-1',
    accountId: 'tc-acc-cbe-user-x',
    bankKey: 'cbe',
    bankName: 'Cbe Bank',
    role: 'receiver',
    amount: 450.00,
    maskedAccount: '1XXXXXXXX9165',
    fullAccount: '1000419529165',
    holderName: 'Leykun Jemaneh Ylma',
    counterpartyName: 'Abebe Bikila',
    balanceAfter: 5420.50,
    timeString: '11:58 AM',
    timestamp: new Date(Date.now() - 1800000).toISOString(),
    summaryText: 'Account 1XXXXXXXX9165 credited with ETB 450.00.',
    txId: 'FT25104MK9165',
    read: false,
    backgroundApp: 'tiktok',
  },
  {
    id: 'tc-alert-seed-2',
    accountId: 'tc-acc-telebirr',
    bankKey: 'telebirr',
    bankName: 'telebirr',
    role: 'receiver',
    amount: 1200.00,
    maskedAccount: '0XXXXXXXX9165',
    fullAccount: '0911049165',
    holderName: 'Leykun Jemaneh',
    counterpartyName: 'Yared Negash',
    balanceAfter: 3250.00,
    timeString: '10:45 AM',
    timestamp: new Date(Date.now() - 3600000).toISOString(),
    summaryText: 'Account 0XXXXXXXX9165 credited with ETB 1,200.00.',
    txId: 'TB94829104',
    read: true,
    backgroundApp: 'telegram',
  },
  {
    id: 'tc-alert-seed-3',
    accountId: 'tc-acc-boa',
    bankKey: 'abyssinia',
    bankName: 'Abyssinia Bank',
    role: 'receiver',
    amount: 2500.00,
    maskedAccount: '1XXXXXXXX2910',
    fullAccount: '1128472910',
    holderName: 'Selamawit Tekle Haile',
    counterpartyName: 'Addis Tech Solutions',
    balanceAfter: 14850.00,
    timeString: '09:30 AM',
    timestamp: new Date(Date.now() - 7200000).toISOString(),
    summaryText: 'Account 1XXXXXXXX2910 credited with ETB 2,500.00.',
    txId: 'BOA8472910',
    read: true,
    backgroundApp: 'youtube',
  },
  {
    id: 'tc-alert-seed-4',
    accountId: 'tc-acc-awash',
    bankKey: 'awash',
    bankName: 'Awash Bank',
    role: 'sender',
    amount: 3400.00,
    maskedAccount: '0XXXXXXXX2300',
    fullAccount: '01304859182300',
    holderName: 'Kasahun Yematawork',
    counterpartyName: 'Bole Plaza Electronics',
    balanceAfter: 28400.00,
    timeString: '08:15 AM',
    timestamp: new Date(Date.now() - 10800000).toISOString(),
    summaryText: 'Account 0XXXXXXXX2300 debited with ETB 3,400.00.',
    txId: 'AW84920412',
    read: true,
    backgroundApp: 'instagram',
  },
];

let _cachedTcAccounts: TruecallerBankAccount[] | null = null;
let _cachedTcAccountsAt = 0;

if (typeof window !== 'undefined') {
  const invalidateTcAccountCache = () => {
    _cachedTcAccounts = null;
    _cachedTcAccountsAt = 0;
  };
  window.addEventListener('cbe_accounts_updated', invalidateTcAccountCache);
  window.addEventListener('tana_data_updated', invalidateTcAccountCache);
  window.addEventListener('cbe_crossapp_synced', invalidateTcAccountCache);
  window.addEventListener('tc_alerts_updated', invalidateTcAccountCache);
  window.addEventListener('truecaller_updated', invalidateTcAccountCache);
  window.addEventListener('storage', invalidateTcAccountCache);
}

export const TruecallerService = {
  invalidateCache(): void {
    _cachedTcAccounts = null;
    _cachedTcAccountsAt = 0;
  },

  getAccounts(): TruecallerBankAccount[] {
    const now = Date.now();
    if (_cachedTcAccounts && now - _cachedTcAccountsAt < 1500) {
      return _cachedTcAccounts;
    }

    try {
      const stored = localStorage.getItem(STORAGE_TC_ACCOUNTS_KEY);
      if (stored) {
        const rawParsed = JSON.parse(stored);
        if (Array.isArray(rawParsed) && rawParsed.length > 0) {
          const parsed: TruecallerBankAccount[] = rawParsed.filter(
            (a): a is TruecallerBankAccount => Boolean(a && typeof a === 'object')
          );
          const byCleanAcc = new Map<string, TruecallerBankAccount>();
          for (const a of parsed) {
            const clean = String(a.accountNumber || '').replace(/\D/g, '');
            if (clean && !byCleanAcc.has(clean)) {
              byCleanAcc.set(clean, a);
            }
          }

          let mod = false;
          for (const e of ALL_NEW_REGISTERED_ENTRIES) {
            const clean = String(e.accountNumber || '').replace(/\D/g, '');
            if (clean && !byCleanAcc.has(clean)) {
              const entry: TruecallerBankAccount = {
                id: 'tc-acc-' + e.id,
                bankKey: 'cbe',
                bankName: 'CBE',
                accountNumber: e.accountNumber,
                maskedAccount: maskTruecallerAccount(e.accountNumber),
                holderName: e.name,
                accountType: 'Savings Account',
                phone: e.phone,
                balance: e.balance,
                backgroundApp: 'tiktok',
                lastTransactionAt: new Date().toISOString()
              };
              parsed.push(entry);
              byCleanAcc.set(clean, entry);
              mod = true;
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
                  mod = true;
                }
                if (cbeAcc.accountName && target.holderName !== cbeAcc.accountName) {
                  target.holderName = cbeAcc.accountName;
                  mod = true;
                }
                if (cbeAcc.phone && target.phone !== cbeAcc.phone) {
                  target.phone = cbeAcc.phone;
                  mod = true;
                }
              } else {
                const entry: TruecallerBankAccount = {
                  id: 'tc-acc-cbe-' + clean,
                  bankKey: 'cbe',
                  bankName: 'CBE',
                  accountNumber: clean,
                  maskedAccount: maskTruecallerAccount(clean),
                  holderName: cbeAcc.accountName,
                  accountType: 'Savings Account',
                  phone: cbeAcc.phone,
                  balance: cbeAcc.balance,
                  backgroundApp: 'tiktok',
                  lastTransactionAt: new Date().toISOString(),
                };
                parsed.push(entry);
                byCleanAcc.set(clean, entry);
                mod = true;
              }
            }
          } catch {}

          _cachedTcAccounts = parsed;
          _cachedTcAccountsAt = now;
          if (mod) this.saveAccounts(parsed);
          return parsed;
        }
      }
    } catch (e) {
      console.error('Failed to load Truecaller accounts', e);
    }

    const seeded = [...DEFAULT_ACCOUNTS];
    const seededByCleanAcc = new Map<string, TruecallerBankAccount>();
    for (const a of seeded) {
      const clean = String(a.accountNumber || '').replace(/\D/g, '');
      if (clean && !seededByCleanAcc.has(clean)) seededByCleanAcc.set(clean, a);
    }
    try {
      const canonicalCbe = getCanonicalCbeRegisteredAccounts();
      for (const cbeAcc of canonicalCbe) {
        const clean = cbeAcc.accountNumber;
        if (!clean || seededByCleanAcc.has(clean)) continue;
        const entry: TruecallerBankAccount = {
          id: 'tc-acc-cbe-' + clean,
          bankKey: 'cbe',
          bankName: 'CBE',
          accountNumber: clean,
          maskedAccount: maskTruecallerAccount(clean),
          holderName: cbeAcc.accountName,
          accountType: 'Savings Account',
          phone: cbeAcc.phone,
          balance: cbeAcc.balance,
          backgroundApp: 'tiktok',
          lastTransactionAt: new Date().toISOString(),
        };
        seeded.push(entry);
        seededByCleanAcc.set(clean, entry);
      }
    } catch {}
    _cachedTcAccounts = seeded;
    _cachedTcAccountsAt = now;
    this.saveAccounts(seeded);
    return seeded;
  },

  syncBalance(accountNumber: string, newBalance: number): void {
    const clean = (accountNumber || '').replace(/\D/g, '');
    if (!clean) return;
    const accounts = this.getAccounts();
    const targetIdx = accounts.findIndex(a => String(a.accountNumber || '').replace(/\D/g, '') === clean);
    if (targetIdx !== -1) {
      accounts[targetIdx].balance = newBalance;
      this.saveAccounts(accounts);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tc_alerts_updated', { detail: { account: accounts[targetIdx] } }));
      }
    }
  },

  setActiveAccountNumber(accountNumber: string): void {
    const clean = (accountNumber || '').replace(/\D/g, '');
    if (!clean) return;
    const accounts = this.getAccounts();
    const match = accounts.find(a => String(a.accountNumber || '').replace(/\D/g, '') === clean);
    if (match) {
      this.setActiveAccountId(match.id);
    }
  },

  saveAccounts(accounts: TruecallerBankAccount[]): void {
    _cachedTcAccounts = accounts;
    _cachedTcAccountsAt = Date.now();
    try {
      localStorage.setItem(STORAGE_TC_ACCOUNTS_KEY, JSON.stringify(accounts));
    } catch (e) {
      console.error('Failed to save Truecaller accounts', e);
    }
  },

  createAccount(account: Omit<TruecallerBankAccount, 'id' | 'maskedAccount'>): TruecallerBankAccount {
    const accounts = this.getAccounts();
    const masked = maskTruecallerAccount(account.accountNumber);
    const newAcc: TruecallerBankAccount = {
      ...account,
      id: `tc-acc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      maskedAccount: masked,
      isCustom: true,
    };
    const updated = [newAcc, ...accounts];
    this.saveAccounts(updated);
    this.setActiveAccountId(newAcc.id);
    return newAcc;
  },

  deleteAccount(id: string): void {
    const accounts = this.getAccounts().filter(a => a.id !== id);
    this.saveAccounts(accounts);
    if (this.getActiveAccountId() === id) {
      this.setActiveAccountId(accounts[0]?.id || '');
    }
  },

  getActiveAccountId(): string {
    try {
      const saved = localStorage.getItem(STORAGE_TC_ACTIVE_ACC_KEY);
      if (saved) return saved;
    } catch {}
    const accounts = this.getAccounts();
    return accounts[0]?.id || '';
  },

  setActiveAccountId(id: string): void {
    try {
      localStorage.setItem(STORAGE_TC_ACTIVE_ACC_KEY, id);
    } catch {}
  },

  getActiveAccount(): TruecallerBankAccount | null {
    const accounts = this.getAccounts();
    const activeId = this.getActiveAccountId();
    return accounts.find((a) => a.id === activeId) || accounts[0] || null;
  },

  getAlerts(): TruecallerAlert[] {
    try {
      const stored = localStorage.getItem(STORAGE_TC_ALERTS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const hasHoliday = parsed.some(
            (a: TruecallerAlert) => a.id === 'tc-alert-cbe-holiday-2019' || (a.summaryText && a.summaryText.includes('combanketh.et/holidays'))
          );
          if (!hasHoliday) {
            const holidayAlert: TruecallerAlert = {
              id: 'tc-alert-cbe-holiday-2019',
              accountId: 'tc-acc-cbe-leykun',
              bankKey: 'cbe',
              bankName: 'CBE',
              role: 'receiver',
              amount: 0.00,
              maskedAccount: '1*********4747',
              fullAccount: 'ALL',
              holderName: 'All CBE Customers',
              counterpartyName: 'Commercial Bank of Ethiopia',
              counterpartyAccount: 'CBE',
              balanceAfter: 18450.50,
              timeString: '8:00 AM',
              timestamp: '2026-09-11T08:00:00Z',
              summaryText: 'ውድ ደንበኛችን እንኳን ለ2019 ዓ.ም. የዘመን መለወጫ በዓል አደረሰዎ! በዓሉ የሰላም እና የደስታ እንዲሆንልዎ እንመኛለን! መስፈንጠሪያውን በመጫን ካርድዎን ያግኙ፡፡ የኢትዮጵያ ንግድ ባንክ፣ ሁሌም የሚተማመኑበት ባንክ:: https://combanketh.et/holidays',
              txId: 'CBE-HOLIDAY-2019',
              fullSmsText: 'ውድ ደንበኛችን እንኳን ለ2019 ዓ.ም. የዘመን መለወጫ በዓል አደረሰዎ! በዓሉ የሰላም እና የደስታ እንዲሆንልዎ እንመኛለን! መስፈንጠሪያውን በመጫን ካርድዎን ያግኙ፡፡ የኢትዮጵያ ንግድ ባንክ፣ ሁሌም የሚተማመኑበት ባንክ:: https://combanketh.et/holidays',
              read: true,
              backgroundApp: 'tiktok',
              forAllUsers: true,
            };
            parsed.push(holidayAlert);
          }

          // Migrate any existing messages that contain mreciept.cbe.com.et, apps.cbe.com.et, or cbe.com.et/mbreceipt to exact SMS simulator format
          let listModified = false;
          parsed.forEach((a: TruecallerAlert) => {
            if (a.fullSmsText) {
              if (a.fullSmsText.includes('mreciept.cbe.com.et') || a.fullSmsText.includes('mbreciept.cbe.com.et')) {
                a.fullSmsText = a.fullSmsText.replace(/m(?:b)?reciept\.cbe\.com\.et/g, 'mbreceipt.cbe.com.et');
                listModified = true;
              }
              if (a.fullSmsText.includes('apps.cbe.com.et:100/?id=')) {
                const match = a.fullSmsText.match(/apps\.cbe\.com\.et:100\/\?id=([a-zA-Z0-9]+)/);
                const cleanId = match ? match[1] : (a.txId || 'FT26248KLR82');
                a.fullSmsText = a.fullSmsText.replace(/https?:\/\/apps\.cbe\.com\.et:100\/\?id=[^\s]+/, `https://mbreceipt.cbe.com.et/v2-hfHCxG${cleanId} for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`);
                listModified = true;
              }
              if (a.fullSmsText.includes('cbe.com.et/mbreceipt/')) {
                const match = a.fullSmsText.match(/cbe\.com\.et\/mbreceipt\/([a-zA-Z0-9_-]+)/);
                const cleanId = match ? match[1] : (a.txId || 'FT26248KLR82');
                a.fullSmsText = a.fullSmsText.replace(/https?:\/\/cbe\.com\.et\/mbreceipt\/[^\s]+/, `https://mbreceipt.cbe.com.et/v2-hfHCxG${cleanId} for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`);
                listModified = true;
              }
            }
          });
          if (!hasHoliday || listModified) {
            this.saveAlerts(parsed);
          }
          return parsed;
        }
      }
    } catch (e) {
      console.error('Failed to load Truecaller alerts', e);
    }
    this.saveAlerts(DEFAULT_ALERTS);
    return DEFAULT_ALERTS;
  },

  saveAlerts(alerts: TruecallerAlert[]): void {
    try {
      localStorage.setItem(STORAGE_TC_ALERTS_KEY, JSON.stringify(alerts));
    } catch (e) {
      console.error('Failed to save Truecaller alerts', e);
    }
  },

  createAlert(params: {
    account: TruecallerBankAccount;
    role: TruecallerRole;
    amount: number;
    timeString?: string;
    counterpartyName?: string;
    txId?: string;
  }): TruecallerAlert {
    const { account, role, amount, counterpartyName, txId } = params;
    const timeStr = params.timeString || formatCurrentTimeString();
    const maskedAcc = account.maskedAccount || maskTruecallerAccount(account.accountNumber);
    const formattedAmount = amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    
    // Find account in registry to get actual current/previous balance
    const accounts = this.getAccounts();
    const targetIdx = accounts.findIndex(a => a.id === account.id || a.accountNumber === account.accountNumber);
    const liveBankBal = lookupLiveBankBalance(account.accountNumber);
    const prevBalance =
      liveBankBal !== undefined
        ? liveBankBal
        : targetIdx !== -1
          ? (accounts[targetIdx].balance ?? 0)
          : (account.balance ?? 0);

    const feeInfo = role === 'sender' ? calculateCbeFee(amount, 'transfer', false) : calculateCbeFee(amount, 'receive', false);
    const serviceCharge = feeInfo.serviceCharge;
    const vat = feeInfo.vat;
    const disasterRecovery = feeInfo.disasterRecovery;
    const totalDebited = role === 'sender' ? feeInfo.totalDebited : amount;
    
    // Exact user requirement: "When user receive the available balance is the previous balance plus the the current received balance."
    const newBalance = role === 'receiver'
      ? Number((prevBalance + amount).toFixed(2))
      : Number(Math.max(0, prevBalance - totalDebited).toFixed(2));

    // Update and persist the account balance
    let allAccounts = accounts.map(a => ({ ...a, isNow: false }));
    if (targetIdx !== -1) {
      allAccounts[targetIdx].balance = newBalance;
      allAccounts[targetIdx].lastTransactionAt = new Date().toISOString();
      allAccounts[targetIdx].isNow = true;
      this.saveAccounts(allAccounts);
    } else {
      const newAcc: TruecallerBankAccount = {
        ...account,
        balance: newBalance,
        lastTransactionAt: new Date().toISOString(),
        isNow: true
      };
      this.saveAccounts([newAcc, ...allAccounts]);
    }

    const actionWord = role === 'receiver' ? 'credited with' : 'debited with';
    const summary = `Account ${maskedAcc} ${actionWord} ETB ${formattedAmount}.`;
    const generatedTxId = txId || generateCbeTxId();
    const formattedNewBal = newBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const cleanId = generatedTxId.replace(/[^a-zA-Z0-9]/g, '').slice(-12) || 'FT26248KLR82';
    const isCbe = account.bankKey === 'cbe' || !account.bankKey || account.bankName.includes('CBE') || account.bankName.includes('Commercial Bank');
    const fullSms = isCbe
      ? (role === 'receiver'
          ? `Dear ${account.holderName} You have received ETB ${formattedAmount} from account 1*********4747 (${counterpartyName || 'Dejene Buta'}) to your account ${maskedAcc}. Your current balance is ETB${formattedNewBal}. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxG${cleanId} for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`
          : buildAuthenticCbeDebitSmsText({
              holderName: account.holderName,
              amount,
              maskedAccount: maskedAcc,
              serviceCharge,
              vat,
              disasterRecovery,
              totalDebited,
              balanceAfter: newBalance,
              receiptCode: cleanId,
            }))
      : (role === 'receiver'
          ? `Dear ${account.holderName},\nYour Account ${account.accountNumber} has been Credited with ETB ${formattedAmount} on ${timeStr}${counterpartyName ? ` by ${counterpartyName}` : ''}.\nAvailable Balance is ETB ${formattedNewBal}.\nTxn Ref: ${generatedTxId}.\nThank you for banking with ${account.bankName}.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxG${cleanId} for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`
          : `Dear ${account.holderName},\nA debit transaction of ETB ${formattedAmount} has occurred on your Account ${account.accountNumber} on ${timeStr}${counterpartyName ? ` to ${counterpartyName}` : ''}.\nAvailable Balance: ETB ${formattedNewBal}.\nTxn Ref: ${generatedTxId}.\nThank you for banking with ${account.bankName}.`);

    const newAlert: TruecallerAlert = {
      id: `tc-alert-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      accountId: account.id,
      bankKey: account.bankKey,
      bankName: account.bankName,
      role,
      amount,
      maskedAccount: maskedAcc,
      fullAccount: account.accountNumber,
      holderName: account.holderName,
      counterpartyName: counterpartyName || (role === 'receiver' ? 'Abebe Bikila' : 'Retail Merchant'),
      balanceAfter: newBalance,
      serviceCharge: role === 'sender' ? serviceCharge : 0,
      vat: role === 'sender' ? vat : 0,
      disasterRecovery: role === 'sender' ? disasterRecovery : 0,
      totalDebited: role === 'sender' ? totalDebited : amount,
      timeString: timeStr,
      timestamp: new Date().toISOString(),
      summaryText: summary,
      txId: generatedTxId,
      fullSmsText: fullSms,
      read: false,
      backgroundApp: account.backgroundApp || getDefaultBackgroundApp(account.bankKey),
    };

    const alerts = this.getAlerts();
    const updated = [newAlert, ...alerts];
    this.saveAlerts(updated);
    window.dispatchEvent(new CustomEvent('tc_alerts_updated', { detail: { alert: newAlert, account } }));
    return newAlert;
  },

  syncTransactionToTruecaller(
    tx: Transaction,
    userBalance?: number,
    recipientBalance?: number,
    options?: { isBackfill?: boolean }
  ): TruecallerAlert {
    const bankKey = getBankKeyFromName(tx.recipientBank || 'cbe');
    const preset = BANK_PRESETS.find(p => p.key === bankKey) || BANK_PRESETS[0];

    const senderAccNum = tx.senderAccount || '1000419529165';
    const senderHolder = tx.senderName || 'User X (Leykun Jemaneh)';
    const recipientAccNum = tx.recipientAccount || '1000419520913';
    const recipientHolder = tx.recipientName || 'User Y (Abebe Bikila)';

    const txRef = tx.id || `FT${Math.floor(10000000 + Math.random() * 90000000)}`;
    const existingAlerts = this.getAlerts();

    // Calculate true CBE fees from transaction or official tariff schedule
    const isOwnAccTransfer =
      Boolean(senderAccNum && recipientAccNum && senderAccNum.replace(/\D/g, '') === recipientAccNum.replace(/\D/g, ''));
    const recordedSenderSms = lookupRecordedSmsForTx(txRef, 'sender', senderAccNum);
    const recordedReceiverSms = lookupRecordedSmsForTx(txRef, 'receiver', recipientAccNum);
    const tariffFallback = calculateCbeFee(tx.amount || 0, tx.type, isOwnAccTransfer);
    const serviceCharge = tx.serviceCharge ?? recordedSenderSms?.serviceCharge ?? tariffFallback.serviceCharge;
    const vat = tx.vat ?? recordedSenderSms?.vat ?? tariffFallback.vat;
    const disasterRecovery = tx.disasterRecovery ?? recordedSenderSms?.disasterRecovery ?? tariffFallback.disasterRecovery;
    const totalDebited =
      tx.totalDebited ??
      recordedSenderSms?.totalDebited ??
      Number((tx.amount + serviceCharge + vat + disasterRecovery).toFixed(2));

    // Guard against duplicate sync re-adding amounts to balance on reload,
    // while self-healing any previously saved alert that had hardcoded 0.00 fees or stale balance
    const alreadySynced = existingAlerts.some(a => a.txId === `${txRef}-SD` || a.txId === `${txRef}-RC` || a.txId === txRef);
    if (alreadySynced) {
      let repairedAny = false;
      const repairedAlerts = existingAlerts.map((a) => {
        if (a.txId === `${txRef}-SD` || (a.txId === txRef && a.role === 'sender')) {
          const resolvedBal =
            (tx.type !== 'receive' && userBalance !== undefined ? userBalance : undefined) ??
            recordedSenderSms?.balance ??
            (a.balanceAfter && a.balanceAfter > 0 ? a.balanceAfter : undefined) ??
            lookupLiveBankBalance(senderAccNum) ??
            a.balanceAfter ??
            0;
          const needsRepair =
            a.serviceCharge === undefined ||
            a.totalDebited === undefined ||
            (a.balanceAfter === 0 && resolvedBal > 0) ||
            (bankKey === 'cbe' && (a.fullSmsText || '').includes('VAT(15%) of 0.0'));
          if (needsRepair) {
            repairedAny = true;
            const maskedS = a.maskedAccount || maskTruecallerAccount(senderAccNum);
            const rCode = txRef.replace(/[^a-zA-Z0-9]/g, '').slice(-12) || 'KNY8V0W9qoyCPX';
            return {
              ...a,
              balanceAfter: resolvedBal,
              serviceCharge,
              vat,
              disasterRecovery,
              totalDebited,
              fullSmsText:
                bankKey === 'cbe'
                  ? buildAuthenticCbeDebitSmsText({
                      holderName: a.holderName || senderHolder,
                      amount: tx.amount,
                      maskedAccount: maskedS,
                      serviceCharge,
                      vat,
                      disasterRecovery,
                      totalDebited,
                      balanceAfter: resolvedBal,
                      receiptCode: rCode,
                    })
                  : a.fullSmsText,
            };
          }
        }
        return a;
      });
      if (repairedAny) {
        this.saveAlerts(repairedAlerts);
      }
      const match = repairedAlerts.find(a => (tx.type === 'receive' ? a.txId === `${txRef}-RC` : a.txId === `${txRef}-SD`) || a.txId === txRef);
      if (match) return match;
    }

    const accounts = this.getAccounts();
    let updatedAccounts = [...accounts];

    // 1. AUTOMATICALLY FIND OR CREATE SENDER ACCOUNT (User X)
    let senderAcc = updatedAccounts.find(a => a.accountNumber === senderAccNum);
    const liveSenderBankBal = lookupLiveBankBalance(senderAccNum);
    const senderPrevBal =
      senderAcc
        ? (senderAcc.balance ?? liveSenderBankBal ?? 5000)
        : (userBalance ?? liveSenderBankBal ?? 5000);
    const senderNewBal =
      tx.type !== 'receive' && userBalance !== undefined
        ? userBalance
        : recordedSenderSms?.balance !== undefined
          ? recordedSenderSms.balance
          : liveSenderBankBal !== undefined && Boolean(options?.isBackfill)
            ? liveSenderBankBal
            : Number(Math.max(0, senderPrevBal - totalDebited).toFixed(2));

    if (senderAcc) {
      senderAcc = {
        ...senderAcc,
        lastTransactionAt: tx.createdAt || new Date().toISOString(),
        balance: senderNewBal,
      };
      updatedAccounts = [senderAcc, ...updatedAccounts.filter(a => a.id !== senderAcc!.id)];
    } else {
      senderAcc = {
        id: `tc-acc-sender-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        bankKey,
        bankName: preset.name,
        accountNumber: senderAccNum,
        maskedAccount: maskTruecallerAccount(senderAccNum),
        holderName: senderHolder,
        accountType: 'Savings Account',
        balance: senderNewBal,
        backgroundApp: getDefaultBackgroundApp(bankKey),
        lastTransactionAt: tx.createdAt || new Date().toISOString(),
      };
      updatedAccounts = [senderAcc, ...updatedAccounts];
    }

    // 2. AUTOMATICALLY FIND OR CREATE RECEIVER ACCOUNT (User Y)
    // Rule: "When user receive the available balance is the previous balance plus the the current received balance."
    let recipientAcc = updatedAccounts.find(a => a.accountNumber === recipientAccNum);
    const liveRecipBankBal = lookupLiveBankBalance(recipientAccNum);
    const recipientPrevBal = recipientAcc
      ? (recipientAcc.balance ?? liveRecipBankBal ?? 244600.00)
      : (tx.type === 'receive' && userBalance !== undefined
          ? Math.max(0, userBalance - tx.amount)
          : (liveRecipBankBal ?? 244600.00));
    const recipientNewBal =
      recipientBalance !== undefined
        ? recipientBalance
        : tx.type === 'receive' && userBalance !== undefined
          ? userBalance
          : recordedReceiverSms?.balance !== undefined
            ? recordedReceiverSms.balance
            : Number((recipientPrevBal + tx.amount).toFixed(2));

    if (recipientAcc) {
      recipientAcc = {
        ...recipientAcc,
        lastTransactionAt: tx.createdAt || new Date().toISOString(),
        balance: recipientNewBal,
      };
      updatedAccounts = [recipientAcc, ...updatedAccounts.filter(a => a.id !== recipientAcc!.id)];
    } else {
      recipientAcc = {
        id: `tc-acc-receiver-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        bankKey,
        bankName: preset.name,
        accountNumber: recipientAccNum,
        maskedAccount: maskTruecallerAccount(recipientAccNum),
        holderName: recipientHolder,
        accountType: 'Savings Account',
        balance: recipientNewBal,
        backgroundApp: getDefaultBackgroundApp(bankKey),
        lastTransactionAt: tx.createdAt || new Date().toISOString(),
      };
      updatedAccounts = [recipientAcc, ...updatedAccounts];
    }

    updatedAccounts = updatedAccounts.map(a => ({
      ...a,
      isNow: a.id === senderAcc.id
    }));
    this.saveAccounts(updatedAccounts);
    this.setActiveAccountId(senderAcc.id);

    const formattedAmount = tx.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const formattedSenderBal = senderNewBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const formattedRecipBal = recipientNewBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const timeStr = formatTruecallerClockTime(tx.createdAt);
    const cleanReceiptCode = txRef.replace(/[^a-zA-Z0-9]/g, '').slice(-12) || 'KNY8V0W9qoyCPX';

    // 3. CREATE SENDER ALERT (Debited ETB [amount])
    const maskedSender = senderAcc.maskedAccount || maskTruecallerAccount(senderAcc.accountNumber);
    const sendSummary = `Account ${maskedSender} debited with ETB ${formattedAmount}.`;
    const sendAlert: TruecallerAlert = {
      id: `tc-alert-send-${txRef}`,
      accountId: senderAcc.id,
      bankKey,
      bankName: preset.name,
      role: 'sender',
      amount: tx.amount,
      maskedAccount: maskedSender,
      fullAccount: senderAcc.accountNumber,
      holderName: senderHolder,
      counterpartyName: recipientHolder,
      counterpartyAccount: recipientAcc.accountNumber,
      balanceAfter: senderNewBal,
      serviceCharge,
      vat,
      disasterRecovery,
      totalDebited,
      timeString: timeStr,
      timestamp: tx.createdAt || new Date().toISOString(),
      summaryText: sendSummary,
      txId: `${txRef}-SD`,
      fullSmsText: bankKey === 'cbe' 
        ? buildAuthenticCbeDebitSmsText({
            holderName: senderHolder,
            amount: tx.amount,
            maskedAccount: maskedSender,
            serviceCharge,
            vat,
            disasterRecovery,
            totalDebited,
            balanceAfter: senderNewBal,
            receiptCode: cleanReceiptCode,
          })
        : `Dear ${senderHolder},\nA debit transaction of ETB ${formattedAmount} has occurred on your Account ${senderAcc.accountNumber} on ${timeStr} to ${recipientHolder}.\nAvailable Balance: ETB ${formattedSenderBal}.\nTxn Ref: ${txRef}.\nThank you for banking with ${preset.name}.`,
      read: false,
      backgroundApp: senderAcc.backgroundApp || getDefaultBackgroundApp(bankKey),
    };

    // 4. CREATE RECEIVER ALERT (Credited ETB [amount])
    const maskedRecipient = recipientAcc.maskedAccount || maskTruecallerAccount(recipientAcc.accountNumber);
    const receiveSummary = `Account ${maskedRecipient} credited with ETB ${formattedAmount}.`;
    const receiveAlert: TruecallerAlert = {
      id: `tc-alert-receive-${txRef}`,
      accountId: recipientAcc.id,
      bankKey,
      bankName: preset.name,
      role: 'receiver',
      amount: tx.amount,
      maskedAccount: maskedRecipient,
      fullAccount: recipientAcc.accountNumber,
      holderName: recipientHolder,
      counterpartyName: senderHolder,
      counterpartyAccount: senderAcc.accountNumber,
      balanceAfter: recipientNewBal,
      timeString: timeStr,
      timestamp: tx.createdAt || new Date().toISOString(),
      summaryText: receiveSummary,
      txId: `${txRef}-RC`,
      fullSmsText: bankKey === 'cbe'
        ? `Dear ${recipientHolder.replace(/\s*\(Admin\)/i, '').replace(/\s*\(User [XY]\)/i, '').trim() || 'Leykun Jemaneh Ylma'} You have received ETB ${formattedAmount} from account ${maskedSender} (${senderHolder.replace(/\s*\(Admin\)/i, '').replace(/\s*\(User [XY]\)/i, '').trim() || 'Kasahun Yematawork Lema'}) to your account ${maskedRecipient}. Your current balance is ETB${formattedRecipBal}. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxG${cleanReceiptCode} for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`
        : `Dear ${recipientHolder},\nYour Account ${recipientAcc.accountNumber} has been Credited with ETB ${formattedAmount} on ${timeStr} by ${senderHolder}.\nAvailable Balance is ETB ${formattedRecipBal}.\nTxn Ref: ${txRef}.\nThank you for banking with ${preset.name}.\nhttps://cbe.com.et/mbreceipt/${txRef}`,
      read: false,
      backgroundApp: recipientAcc.backgroundApp || getDefaultBackgroundApp(bankKey),
    };

    const filteredAlerts = existingAlerts.filter(a => a.txId !== sendAlert.txId && a.txId !== receiveAlert.txId);
    // Put both at the top
    const updatedAlerts = [receiveAlert, sendAlert, ...filteredAlerts];
    this.saveAlerts(updatedAlerts);

    // Fire immediate Truecaller notification for the active account (sender on transfer, receiver on receive)
    // and queue the receiver's alert so switching to the receiver's account fires it automatically!
    const primaryAlert = tx.type === 'receive' ? receiveAlert : sendAlert;
    const isBackfill = Boolean(options?.isBackfill);
    try {
      // Queue receiver alert if the receiver is a distinct account from the sender
      const cleanSenderAcc = (senderAcc.accountNumber || '').replace(/\D/g, '');
      const cleanRecipAcc = (recipientAcc.accountNumber || '').replace(/\D/g, '');
      if (!isBackfill && tx.type !== 'receive' && cleanRecipAcc && cleanRecipAcc !== cleanSenderAcc) {
        this.enqueuePendingReceiverAlert(cleanRecipAcc, receiveAlert);
      }

      if (!isBackfill) {
        // Persist active pop-down immediately so it stays until explicitly canceled or marked read
        this.setActivePopdownAlert(primaryAlert, { skipEvent: true, skipPush: true });

        // Immediately push synced Truecaller keys across tabs / PWAs / paired standalone apps (identical to SMS Simulator)
        void CrossAppSyncService.pushChangedNow([
          STORAGE_TC_ALERTS_KEY,
          STORAGE_TC_ACCOUNTS_KEY,
          STORAGE_TC_ACTIVE_ACC_KEY,
          PENDING_RECEIVER_TC_NOTIFS_KEY,
          STORAGE_TC_ACTIVE_POPDOWN_KEY,
          STORAGE_TC_DISMISSED_POPDOWN_KEY,
        ]);

        void PushNotificationService.notifySubApp({
          subAppId: 'truecaller',
          title: primaryAlert.bankName || 'CBE',
          body: primaryAlert.fullSmsText || primaryAlert.summaryText,
          privateBody: 'New Truecaller bank SMS alert.',
          reference: primaryAlert.txId,
          tag: `cbe-tc-${primaryAlert.id}`,
          payloadRecord: primaryAlert as unknown as Record<string, unknown>,
        });
      }
    } catch {}

    if (!isBackfill && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tc_alerts_updated', { detail: { alert: receiveAlert, sendAlert, primaryAlert, account: senderAcc } }));
      // Trigger immediate persistent Truecaller SMS pop-down card over CBE Mobile Banking / Truecaller
      window.dispatchEvent(new CustomEvent('tc_live_popdown', { detail: { alert: primaryAlert, force: true } }));
    }
    return primaryAlert;
  },

  // Direct helper: Simulate a transfer between User X and User Y:
  simulateUserTransfer(params: {
    senderName?: string;
    senderAccount?: string;
    recipientName?: string;
    recipientAccount?: string;
    amount: number;
    bankKey?: TruecallerBankKey;
    timeString?: string;
  }): { sendAlert: TruecallerAlert; receiveAlert: TruecallerAlert; senderAccount: TruecallerBankAccount; receiverAccount: TruecallerBankAccount } {
    const {
      senderName = 'User X (Leykun Jemaneh)',
      senderAccount = '1000419529165',
      recipientName = 'User Y (Abebe Bikila)',
      recipientAccount = '1000419520913',
      amount = 4500,
      bankKey = 'cbe',
      timeString = 'Now'
    } = params;

    const preset = BANK_PRESETS.find(p => p.key === bankKey) || BANK_PRESETS[0];
    const accounts = this.getAccounts();
    let updatedAccounts = [...accounts];

    // 1. Sender account
    const simFeeInfo = calculateCbeFee(amount, 'transfer', senderAccount.replace(/\D/g, '') === recipientAccount.replace(/\D/g, ''));
    let senderAcc = updatedAccounts.find(a => a.accountNumber === senderAccount);
    const liveSenderBal = lookupLiveBankBalance(senderAccount);
    const senderPrev = liveSenderBal ?? (senderAcc ? (senderAcc.balance ?? 5420.50) : 5420.50);
    const senderNew = Number(Math.max(0, senderPrev - simFeeInfo.totalDebited).toFixed(2));

    if (!senderAcc) {
      senderAcc = {
        id: `tc-acc-sender-${Date.now()}`,
        bankKey,
        bankName: preset.name,
        accountNumber: senderAccount,
        maskedAccount: maskTruecallerAccount(senderAccount),
        holderName: senderName,
        accountType: 'Savings Account',
        balance: senderNew,
        backgroundApp: getDefaultBackgroundApp(bankKey),
        lastTransactionAt: new Date().toISOString()
      };
      updatedAccounts = [senderAcc, ...updatedAccounts];
    } else {
      senderAcc = { ...senderAcc, balance: senderNew, lastTransactionAt: new Date().toISOString() };
      updatedAccounts = [senderAcc, ...updatedAccounts.filter(a => a.id !== senderAcc!.id)];
    }

    // 2. Receiver account - "When user receive the available balance is the previous balance plus the the current received balance."
    let recipientAcc = updatedAccounts.find(a => a.accountNumber === recipientAccount);
    const liveRecipBal = lookupLiveBankBalance(recipientAccount);
    const recipientPrev = liveRecipBal ?? (recipientAcc ? (recipientAcc.balance ?? 244600.00) : 244600.00);
    const recipientNew = Number((recipientPrev + amount).toFixed(2));

    if (!recipientAcc) {
      recipientAcc = {
        id: `tc-acc-receiver-${Date.now()}`,
        bankKey,
        bankName: preset.name,
        accountNumber: recipientAccount,
        maskedAccount: maskTruecallerAccount(recipientAccount),
        holderName: recipientName,
        accountType: 'Savings Account',
        balance: recipientNew,
        backgroundApp: getDefaultBackgroundApp(bankKey),
        lastTransactionAt: new Date().toISOString()
      };
      updatedAccounts = [recipientAcc, ...updatedAccounts];
    } else {
      recipientAcc = { ...recipientAcc, balance: recipientNew, lastTransactionAt: new Date().toISOString() };
      updatedAccounts = [recipientAcc, ...updatedAccounts.filter(a => a.id !== recipientAcc!.id)];
    }

    updatedAccounts = updatedAccounts.map(a => ({
      ...a,
      isNow: a.id === recipientAcc!.id
    }));
    this.saveAccounts(updatedAccounts);

    const formattedAmount = amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const formattedSenderBal = senderNew.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const formattedRecipBal = recipientNew.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const txRef = generateCbeTxId();
    const cleanSimReceiptCode = txRef.replace(/[^a-zA-Z0-9]/g, '').slice(-12) || 'KNY8V0W9qoyCPX';

    const maskedSender = senderAcc.maskedAccount || maskTruecallerAccount(senderAccount);
    const maskedRecipient = recipientAcc.maskedAccount || maskTruecallerAccount(recipientAccount);

    // Send Alert (Debited)
    const sendAlert: TruecallerAlert = {
      id: `tc-alert-send-${Date.now()}`,
      accountId: senderAcc.id,
      bankKey,
      bankName: preset.name,
      role: 'sender',
      amount,
      maskedAccount: maskedSender,
      fullAccount: senderAccount,
      holderName: senderName,
      counterpartyName: recipientName,
      counterpartyAccount: recipientAccount,
      balanceAfter: senderNew,
      serviceCharge: simFeeInfo.serviceCharge,
      vat: simFeeInfo.vat,
      disasterRecovery: simFeeInfo.disasterRecovery,
      totalDebited: simFeeInfo.totalDebited,
      timeString,
      timestamp: new Date().toISOString(),
      summaryText: `Account ${maskedSender} debited with ETB ${formattedAmount}.`,
      txId: `${txRef}-SD`,
      fullSmsText: bankKey === 'cbe'
        ? buildAuthenticCbeDebitSmsText({
            holderName: senderName,
            amount,
            maskedAccount: maskedSender,
            serviceCharge: simFeeInfo.serviceCharge,
            vat: simFeeInfo.vat,
            disasterRecovery: simFeeInfo.disasterRecovery,
            totalDebited: simFeeInfo.totalDebited,
            balanceAfter: senderNew,
            receiptCode: cleanSimReceiptCode,
          })
        : `Dear ${senderName},\nA debit transaction of ETB ${formattedAmount} has occurred on your Account ${senderAccount} on ${timeString} to ${recipientName}.\nAvailable Balance: ETB ${formattedSenderBal}.\nTxn Ref: ${txRef}.\nThank you for banking with ${preset.name}.`,
      read: false,
      backgroundApp: senderAcc.backgroundApp || getDefaultBackgroundApp(bankKey),
    };

    // Receive Alert (Credited)
    const receiveAlert: TruecallerAlert = {
      id: `tc-alert-receive-${Date.now()}`,
      accountId: recipientAcc.id,
      bankKey,
      bankName: preset.name,
      role: 'receiver',
      amount,
      maskedAccount: maskedRecipient,
      fullAccount: recipientAccount,
      holderName: recipientName,
      counterpartyName: senderName,
      counterpartyAccount: senderAccount,
      balanceAfter: recipientNew,
      timeString,
      timestamp: new Date().toISOString(),
      summaryText: `Account ${maskedRecipient} credited with ETB ${formattedAmount}.`,
      txId: `${txRef}-RC`,
      fullSmsText: bankKey === 'cbe'
        ? `Dear ${recipientName.replace(/\s*\(Admin\)/i, '').replace(/\s*\(User [XY]\)/i, '').trim() || 'Leykun Jemaneh Ylma'} You have received ETB ${formattedAmount} from account ${maskedSender} (${senderName.replace(/\s*\(Admin\)/i, '').replace(/\s*\(User [XY]\)/i, '').trim() || 'Kasahun Yematawork Lema'}) to your account ${maskedRecipient}. Your current balance is ETB${formattedRecipBal}. Thanks for Banking with CBE.\nhttps://mbreceipt.cbe.com.et/v2-hfHCxG${txRef.replace(/[^a-zA-Z0-9]/g, '').slice(-12) || 'wmcij7q3ExbiWb'} for feedback:\nhttps://forms.gle/kGNGQpG3mQCCk3iD6`
        : `Dear ${recipientName},\nYour Account ${recipientAccount} has been Credited with ETB ${formattedAmount} on ${timeString} by ${senderName}.\nAvailable Balance is ETB ${formattedRecipBal}.\nTxn Ref: ${txRef}.\nThank you for banking with ${preset.name}.\nhttps://cbe.com.et/mbreceipt/${txRef}`,
      read: false,
      backgroundApp: recipientAcc.backgroundApp || getDefaultBackgroundApp(bankKey),
    };

    const existingAlerts = this.getAlerts();
    const updatedAlerts = [receiveAlert, sendAlert, ...existingAlerts];
    this.saveAlerts(updatedAlerts);

    window.dispatchEvent(new CustomEvent('tc_alerts_updated', { detail: { alert: receiveAlert, sendAlert, senderAccount: senderAcc, receiverAccount: recipientAcc } }));
    return { sendAlert, receiveAlert, senderAccount: senderAcc, receiverAccount: recipientAcc };
  },

  syncAllExistingTransactions(transactions: Transaction[]): void {
    if (!transactions || transactions.length === 0) return;
    // Process from oldest to newest so newest ends up at the very top
    const chronological = [...transactions].reverse();
    for (const tx of chronological) {
      this.syncTransactionToTruecaller(tx, undefined, undefined, { isBackfill: true });
    }
  },

  getDismissedPopdownIds(): string[] {
    try {
      const raw = localStorage.getItem(STORAGE_TC_DISMISSED_POPDOWN_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  },

  isPopdownDismissed(alertId?: string | null, txId?: string | null): boolean {
    const ids = this.getDismissedPopdownIds();
    if (ids.length === 0) return false;
    return Boolean(
      (alertId && ids.includes(alertId)) ||
      (txId && ids.includes(txId))
    );
  },

  syncPopdownToNativeOverlay(alert: TruecallerAlert): void {
    if (!alert || !alert.id) return;
    try {
      const bankLabel =
        alert.bankKey === 'cbe' || !alert.bankName ? 'CBE' : alert.bankName;
      const maskedAcc = (
        alert.maskedAccount || maskTruecallerAccount(alert.fullAccount || '')
      ).replace(/X/g, '*');
      const actionVerb = alert.role === 'receiver' ? 'credited with' : 'debited with';
      const formattedAmt = Number(alert.amount || 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      const rawTime = (alert.timeString || '').trim();
      const timeDisplay =
        rawTime && rawTime.toLowerCase() !== 'now'
          ? rawTime
          : formatTruecallerClockTime(alert.timestamp);

      void SubAppInstallService.setActiveTruecallerOverlay({
        alertId: alert.id,
        reference: alert.txId || '',
        bankLabel,
        actionLine: `Account ${maskedAcc} ${actionVerb}`,
        amountLine: `ETB ${formattedAmt}`,
        timeDisplay,
        showImmediately: false,
      });
    } catch {}
  },

  setActivePopdownAlert(
    alert: TruecallerAlert,
    options?: { skipEvent?: boolean; skipPush?: boolean; silent?: boolean; armNativeOverlay?: boolean }
  ): void {
    if (!alert || !alert.id) return;
    try {
      // Remove from dismissed list if explicitly re-triggered
      const dismissed = this.getDismissedPopdownIds().filter(
        (id) => id !== alert.id && id !== alert.txId
      );
      localStorage.setItem(STORAGE_TC_DISMISSED_POPDOWN_KEY, JSON.stringify(dismissed.slice(-100)));
      localStorage.setItem(STORAGE_TC_ACTIVE_POPDOWN_KEY, JSON.stringify(alert));
    } catch {}
    // Only arm the native Android floating overlay when Truecaller itself is opened/active
    if (options?.armNativeOverlay) {
      this.syncPopdownToNativeOverlay(alert);
    }
    if (!options?.skipPush) {
      try {
        void CrossAppSyncService.pushChangedNow([
          STORAGE_TC_ACTIVE_POPDOWN_KEY,
          STORAGE_TC_DISMISSED_POPDOWN_KEY,
        ]);
      } catch {}
    }
    if (!options?.skipEvent && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('tc_live_popdown', {
          detail: { alert, force: true, silent: Boolean(options?.silent) },
        })
      );
    }
  },

  getActivePopdownAlert(_options?: { fallbackToLatestUnread?: boolean }): TruecallerAlert | null {
    // STRICT RULE: Only return the single current active transaction pop-down.
    // Never fall back to older/previous unread transactions once dismissed or marked as read.
    try {
      const raw = localStorage.getItem(STORAGE_TC_ACTIVE_POPDOWN_KEY);
      if (!raw) return null;

      const parsed = JSON.parse(raw) as TruecallerAlert | null;
      if (!parsed || !parsed.id) return null;

      const alerts = this.getAlerts();
      const dismissed = new Set(this.getDismissedPopdownIds());
      const liveMatch = alerts.find(
        (a) => a.id === parsed.id || (parsed.txId && a.txId === parsed.txId)
      );
      const candidate = liveMatch || parsed;
      const isDismissed =
        dismissed.has(candidate.id) ||
        dismissed.has(parsed.id) ||
        (candidate.txId ? dismissed.has(candidate.txId) : false) ||
        (parsed.txId ? dismissed.has(parsed.txId) : false);

      if (!candidate.read && !parsed.read && !isDismissed) {
        return candidate;
      }
    } catch {}
    return null;
  },

  dismissPopdownAlert(
    alertIdOrRef?: string | null,
    options?: { fromNative?: boolean; skipPush?: boolean }
  ): void {
    try {
      const dismissed = new Set(this.getDismissedPopdownIds());
      const raw = localStorage.getItem(STORAGE_TC_ACTIVE_POPDOWN_KEY);
      let active: TruecallerAlert | null = null;
      if (raw) {
        try {
          active = JSON.parse(raw) as TruecallerAlert;
        } catch {
          active = null;
        }
      }

      if (alertIdOrRef) {
        dismissed.add(alertIdOrRef);
        const match = this.getAlerts().find(
          (a) => a.id === alertIdOrRef || a.txId === alertIdOrRef
        );
        if (match?.id) dismissed.add(match.id);
        if (match?.txId) dismissed.add(match.txId);
      }

      // Always clear the active pop-down slot so dismissing (X) or marking read
      // immediately removes the pop-down and never falls back to another transaction.
      if (active?.id) dismissed.add(active.id);
      if (active?.txId) dismissed.add(active.txId);
      localStorage.removeItem(STORAGE_TC_ACTIVE_POPDOWN_KEY);

      localStorage.setItem(
        STORAGE_TC_DISMISSED_POPDOWN_KEY,
        JSON.stringify(Array.from(dismissed).slice(-120))
      );
    } catch {}

    if (!options?.fromNative) {
      void SubAppInstallService.clearNativeTruecallerNotifications();
    }

    if (!options?.skipPush) {
      try {
        void CrossAppSyncService.pushChangedNow([
          STORAGE_TC_ACTIVE_POPDOWN_KEY,
          STORAGE_TC_DISMISSED_POPDOWN_KEY,
        ]);
      } catch {}
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('tc_popdown_dismissed', { detail: { alertId: alertIdOrRef || null } })
      );
    }
  },

  markAlertAsRead(id: string, options?: { fromNative?: boolean }): void {
    const alerts = this.getAlerts().map((a) =>
      a.id === id || a.txId === id ? { ...a, read: true } : a
    );
    this.saveAlerts(alerts);
    this.dismissPopdownAlert(id, { fromNative: options?.fromNative, skipPush: true });
    try {
      void CrossAppSyncService.pushChangedNow([
        STORAGE_TC_ALERTS_KEY,
        STORAGE_TC_ACTIVE_POPDOWN_KEY,
        STORAGE_TC_DISMISSED_POPDOWN_KEY,
      ]);
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tc_alerts_updated'));
    }
  },

  markAllAsRead(): void {
    const alerts = this.getAlerts().map(a => ({ ...a, read: true }));
    this.saveAlerts(alerts);
    this.dismissPopdownAlert(null);
    try {
      void CrossAppSyncService.pushChangedNow([
        STORAGE_TC_ALERTS_KEY,
        STORAGE_TC_ACTIVE_POPDOWN_KEY,
        STORAGE_TC_DISMISSED_POPDOWN_KEY,
      ]);
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tc_alerts_updated'));
    }
  },

  deleteAlert(id: string): void {
    const alerts = this.getAlerts().filter(a => a.id !== id);
    this.saveAlerts(alerts);
    this.dismissPopdownAlert(id);
  },

  getUnreadCount(): number {
    return this.getAlerts().filter(a => !a.read).length;
  },

  getThemeConfig(): TruecallerThemeConfig {
    try {
      const base = (localStorage.getItem(STORAGE_TC_BASE_THEME_KEY) as TruecallerBaseTheme) || 'dark';
      const accentId = localStorage.getItem(STORAGE_TC_ACCENT_THEME_KEY) || 'classic_blue';
      return { base, accentId };
    } catch {
      return { base: 'dark', accentId: 'classic_blue' };
    }
  },

  setThemeConfig(config: Partial<TruecallerThemeConfig>): TruecallerThemeConfig {
    const current = this.getThemeConfig();
    const updated: TruecallerThemeConfig = {
      base: config.base || current.base,
      accentId: config.accentId || current.accentId,
    };
    try {
      localStorage.setItem(STORAGE_TC_BASE_THEME_KEY, updated.base);
      localStorage.setItem(STORAGE_TC_ACCENT_THEME_KEY, updated.accentId);
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tc_theme_changed', { detail: updated }));
    }
    return updated;
  },

  getAccent(accentId?: string): TruecallerColorAccent {
    const id = accentId || this.getThemeConfig().accentId;
    return TRUECALLER_ACCENT_PRESETS.find(a => a.id === id) || TRUECALLER_ACCENT_PRESETS[0];
  },

  getBaseTheme(baseId?: TruecallerBaseTheme) {
    const id = baseId || this.getThemeConfig().base;
    return TRUECALLER_BASE_THEMES.find(b => b.id === id) || TRUECALLER_BASE_THEMES[0];
  },

  setActiveAccountByNumber(accountNumber: string): TruecallerBankAccount | null {
    const clean = (accountNumber || '').replace(/\D/g, '');
    if (!clean) return null;
    const accounts = this.getAccounts();
    const match = accounts.find(a => (a.accountNumber || '').replace(/\D/g, '') === clean);
    if (match) {
      this.setActiveAccountId(match.id);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tc_account_changed', { detail: { account: match } }));
      }
      return match;
    }
    return null;
  },

  enqueuePendingReceiverAlert(accountNumber: string, alert: TruecallerAlert): void {
    const cleanAcc = (accountNumber || '').replace(/\D/g, '');
    if (!cleanAcc) return;
    try {
      const raw = localStorage.getItem(PENDING_RECEIVER_TC_NOTIFS_KEY);
      const list: Array<{ accountNumber: string; alert: TruecallerAlert; createdAt: number }> = raw
        ? JSON.parse(raw)
        : [];
      const deduped = list.filter(item => item?.alert?.id !== alert.id);
      deduped.push({ accountNumber: cleanAcc, alert, createdAt: Date.now() });
      localStorage.setItem(PENDING_RECEIVER_TC_NOTIFS_KEY, JSON.stringify(deduped.slice(-40)));
    } catch {}
  },

  deliverPendingReceiverAlerts(accountNumber: string): number {
    const cleanAcc = (accountNumber || '').replace(/\D/g, '');
    if (!cleanAcc) return 0;
    try {
      const raw = localStorage.getItem(PENDING_RECEIVER_TC_NOTIFS_KEY);
      if (!raw) return 0;
      const list: Array<{ accountNumber: string; alert: TruecallerAlert; createdAt: number }> = JSON.parse(raw);
      if (!Array.isArray(list) || list.length === 0) return 0;

      const matching = list.filter(item => (item?.accountNumber || '').replace(/\D/g, '') === cleanAcc);
      if (matching.length === 0) return 0;

      const remaining = list.filter(item => (item?.accountNumber || '').replace(/\D/g, '') !== cleanAcc);
      localStorage.setItem(PENDING_RECEIVER_TC_NOTIFS_KEY, JSON.stringify(remaining));

      let latestFreshAlert: TruecallerAlert | null = null;
      for (const item of matching) {
        const alert = item.alert;
        if (!alert) continue;
        const freshAlert: TruecallerAlert = {
          ...alert,
          read: false,
          timeString: formatTruecallerClockTime(),
        };
        const existingAlerts = this.getAlerts();
        const deduped = existingAlerts.filter(a => a.id !== freshAlert.id);
        this.saveAlerts([freshAlert, ...deduped]);
        latestFreshAlert = freshAlert;
      }

      // Only show the single latest (current) transaction in the pop-down & notification
      if (latestFreshAlert) {
        this.setActivePopdownAlert(latestFreshAlert, { skipEvent: true, skipPush: true });
        void CrossAppSyncService.pushChangedNow([
          STORAGE_TC_ALERTS_KEY,
          PENDING_RECEIVER_TC_NOTIFS_KEY,
          STORAGE_TC_ACTIVE_POPDOWN_KEY,
          STORAGE_TC_DISMISSED_POPDOWN_KEY,
        ]);
        void PushNotificationService.notifySubApp({
          subAppId: 'truecaller',
          title: latestFreshAlert.bankName || 'CBE',
          body: latestFreshAlert.fullSmsText || latestFreshAlert.summaryText,
          privateBody: 'New Truecaller bank SMS alert.',
          reference: latestFreshAlert.txId,
          tag: `cbe-tc-recv-${latestFreshAlert.id}`,
          payloadRecord: latestFreshAlert as unknown as Record<string, unknown>,
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('tc_alerts_updated', { detail: { alert: latestFreshAlert } }));
          window.dispatchEvent(new CustomEvent('tc_live_popdown', { detail: { alert: latestFreshAlert, force: true } }));
        }
      }
      return matching.length;
    } catch {
      return 0;
    }
  },

  applyNativeIncomingAlert(
    raw: Record<string, unknown>,
    options?: { activatePopdown?: boolean }
  ): void {
    try {
      if (!raw || typeof raw !== 'object') return;
      const shouldActivatePopdown = options?.activatePopdown !== false;
      const existing = this.getAlerts();
      const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : `tc-native-${Date.now()}`;
      const txId = typeof raw.txId === 'string' ? raw.txId : (typeof raw.reference === 'string' ? raw.reference : id);
      const alreadyExists = existing.find(a => a.id === id);
      if (alreadyExists) {
        if (
          shouldActivatePopdown &&
          !alreadyExists.read &&
          !this.isPopdownDismissed(alreadyExists.id, alreadyExists.txId)
        ) {
          this.setActivePopdownAlert(alreadyExists, { silent: true });
        }
        return;
      }

      const accounts = this.getAccounts();
      const fullAcc = typeof raw.fullAccount === 'string' ? raw.fullAccount : (accounts[0]?.accountNumber || '1000419524747');
      const cleanAcc = fullAcc.replace(/\D/g, '');
      const matchedAcc = accounts.find(a => (a.accountNumber || '').replace(/\D/g, '') === cleanAcc) || accounts[0];
      const rawTime = typeof raw.timeString === 'string' && raw.timeString.trim() && raw.timeString.toLowerCase() !== 'now'
        ? raw.timeString
        : formatTruecallerClockTime(typeof raw.timestamp === 'string' ? raw.timestamp : undefined);

      const incoming: TruecallerAlert = {
        id,
        accountId: typeof raw.accountId === 'string' ? raw.accountId : (matchedAcc?.id || 'acc-cbe-leykun'),
        bankKey: (typeof raw.bankKey === 'string' ? raw.bankKey : 'cbe') as TruecallerBankKey,
        bankName: typeof raw.bankName === 'string' ? raw.bankName : (typeof raw.sender === 'string' ? raw.sender : 'CBE'),
        role: raw.role === 'sender' ? 'sender' : 'receiver',
        amount: typeof raw.amount === 'number' ? raw.amount : 0,
        maskedAccount: typeof raw.maskedAccount === 'string' ? raw.maskedAccount : maskTruecallerAccount(fullAcc),
        fullAccount: fullAcc,
        holderName: typeof raw.holderName === 'string' ? raw.holderName : (matchedAcc?.holderName || 'Customer'),
        counterpartyName: typeof raw.counterpartyName === 'string' ? raw.counterpartyName : 'CBE',
        counterpartyAccount: typeof raw.counterpartyAccount === 'string' ? raw.counterpartyAccount : '',
        balanceAfter: typeof raw.balanceAfter === 'number' ? raw.balanceAfter : (matchedAcc?.balance || 0),
        timeString: rawTime,
        timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : new Date().toISOString(),
        summaryText: typeof raw.summaryText === 'string' ? raw.summaryText : (typeof raw.body === 'string' ? raw.body.slice(0, 120) : 'New bank alert'),
        txId,
        fullSmsText: typeof raw.fullSmsText === 'string' ? raw.fullSmsText : (typeof raw.body === 'string' ? raw.body : ''),
        read: false,
        backgroundApp: (typeof raw.backgroundApp === 'string' ? raw.backgroundApp : 'messages') as TruecallerBackgroundApp,
      };

      this.saveAlerts([incoming, ...existing]);
      const canShowPopdown =
        shouldActivatePopdown && !this.isPopdownDismissed(incoming.id, incoming.txId);
      if (canShowPopdown) {
        this.setActivePopdownAlert(incoming, { skipEvent: true, skipPush: true });
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tc_alerts_updated', { detail: { alert: incoming } }));
        if (canShowPopdown) {
          window.dispatchEvent(new CustomEvent('tc_live_popdown', { detail: { alert: incoming, force: true } }));
        }
      }
    } catch {}
  }
};
