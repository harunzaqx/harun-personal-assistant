export type ViewId =
  | 'dashboard'
  | 'school'
  | 'ibada'
  | 'music'
  | 'entertainment'
  | 'ai'
  | 'discovery'
  | 'mirror'
  | 'finance'
  | 'what_they_say'
  | 'have_to_buy'
  | 'settings'
  | 'admin';

export interface UserProfile {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: 'owner' | 'member';
  status: 'approved' | 'pending' | 'rejected' | 'suspended';
  storageQuotaMb: number;
  createdAt: string;
}

export interface DeviceRecord {
  deviceId: string;
  deviceName: string;
  osBrowser: string;
  platformType: 'mobile' | 'tablet' | 'desktop';
  userId: string;
  username: string;
  userFullName: string;
  role: 'owner' | 'member';
  firstSeenAt: string;
  lastActiveAt: string;
  loginCount: number;
  status: 'active' | 'logged_out' | 'banned';
  trusted: boolean;
  isPrimary?: boolean;
  activeSessionId: string | null;
  bannedAt?: string;
  banReason?: string;
}

export interface BannedDeviceEntry {
  deviceId: string;
  deviceName?: string;
  bannedAt: string;
  reason: string;
}

export interface SecurityVaultState {
  bannedDevices: BannedDeviceEntry[];
}

export type AssessmentReason =
  | 'Mid Exam'
  | 'Quiz / Test'
  | 'Assignment'
  | 'Class Work'
  | 'Exercise Book Mark'
  | 'Make-Up / Attendance Mark'
  | 'Final Exam'
  | 'Custom Reason';

export type AssessmentCategory =
  | AssessmentReason
  | 'Quiz / Class Test'
  | 'Midterm Exam'
  | 'Assignment / Project'
  | 'Make-Up / Participation Mark'
  | 'Custom / Other';

export interface ScoreLogEntry {
  id: string;
  label: string;
  reason?: string;
  category?: AssessmentCategory;
  earned: number;
  possible: number;
  get?: number;
  outOf?: number;
  date: string;
  teacherName?: string;
}

export interface SubjectRecord {
  id: string;
  name: string;
  earnedPoints: number;
  possiblePointsSoFar: number;
  chaptersCompleted: number;
  totalChapters: number;
  targetScore: number;
  defaultTeacherName?: string;
  history: ScoreLogEntry[];
  notes: string;
}

export interface PastYearSubject {
  id: string;
  name: string;
  finalScore: number;
  maxScore: number;
  lessonsLearned: string;
}

export interface PastYearRecord {
  id: string;
  label: string; // e.g., "Grade 11 — Semester 1"
  year: string;
  classRank?: number;
  classSize?: number;
  subjects: PastYearSubject[];
  reflection: string;
}

export interface Flashcard {
  id: string;
  subject: string;
  front: string;
  back: string;
  intervalDays: number;
  nextReviewAt: number;
  ease: number;
}

export interface CornellNote {
  id: string;
  subject: string;
  title: string;
  cues: string;
  notes: string;
  summary: string;
  updatedAt: string;
}

export interface MistakeEntry {
  id: string;
  subject: string;
  question: string;
  myMistake: string;
  correctConcept: string;
  date: string;
}

export interface VoiceMemo {
  id: string;
  title: string;
  subject: string;
  durationSec: number;
  dataUrl: string;
  createdAt: string;
}

export interface TaskItem {
  id: string;
  title: string;
  category: 'Study' | 'Personal' | 'Ibada' | 'Mother Care' | 'Finance';
  dueDate: string; // YYYY-MM-DD
  dueTime?: string; // HH:MM
  completed: boolean;
  priority: 'high' | 'medium' | 'low';
}

export interface SalahDayLog {
  date: string; // YYYY-MM-DD
  fajr: { fard: boolean; sunnah: boolean; jamaah: boolean };
  dhuhr: { fard: boolean; sunnah: boolean; jamaah: boolean };
  asr: { fard: boolean; sunnah: boolean; jamaah: boolean };
  maghrib: { fard: boolean; sunnah: boolean; jamaah: boolean };
  isha: { fard: boolean; sunnah: boolean; jamaah: boolean };
  jumuahCompleted?: boolean;
  fasting?: boolean;
}

export interface QuranEntry {
  id: string;
  surah: string;
  ayahRange: string;
  juz: number;
  pagesRead: number;
  hifzStatus: 'New' | 'Revising' | 'Strong';
  date: string;
}

export interface IbadaState {
  logs: Record<string, SalahDayLog>;
  qadaRemaining: { fajr: number; dhuhr: number; asr: number; maghrib: number; isha: number };
  quranEntries: QuranEntry[];
  juzCompleted: number[];
  tasbihCount: number;
  tasbihPreset: string;
  adhkarToday: { morning: boolean; evening: boolean; sleep: boolean; date: string };
  sadaqahLogs: Array<{ id: string; amountEtb: number; note: string; date: string }>;
}

export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  duration: number;
  artwork: string;
  streamUrl: string;
  source: string;
  isLocal?: boolean;
  lrcLyrics?: string;
  signature?: string;
}

export interface OfflineLyricCacheEntry {
  signature: string;
  title: string;
  artist: string;
  syncedLyrics: string;
  plainLyrics: string;
  source: string;
  lang?: 'en' | 'am' | 'om' | 'mixed';
  updatedAt: string;
}

export interface MusicPlaylist {
  id: string;
  name: string;
  tracks: TrackItem[];
}

export interface VideoBookmark {
  id: string;
  title: string;
  channel: string;
  streamUrl: string;
  thumbnail: string;
  lastPositionSec: number;
  durationSec: number;
}

export interface WatchlistItem {
  id: string;
  title: string;
  type: 'Movie' | 'Series' | 'Game' | 'Book' | 'Podcast';
  status: 'Watching' | 'Queued' | 'Finished';
  rating: number;
  notes: string;
}

export interface FootballPlayer {
  slot: string;
  name: string;
}

export interface AIProfileMemory {
  id: string;
  fact: string;
  category: 'Goal' | 'Grade' | 'Promise' | 'Personal';
  createdAt: string;
}

export type AIVibeMode = 'adaptive' | 'bro' | 'friend' | 'executive';

export interface QuoteItem {
  id: string;
  text: string;
  author: string;
  lang: 'en' | 'am' | 'om';
  isCustom?: boolean;
}

export interface LifeQuestionEntry {
  id: string;
  category: 'Identity & Truth' | 'Fear & Shadow' | 'Ambition & Destiny' | 'Honoring Mother & Family';
  question: string;
  answers: Array<{ id: string; text: string; date: string; unlockAfterDays: number }>;
}

export interface Wallet {
  id: string;
  name: string;
  currency: 'ETB' | 'USD';
  balance: number;
}

export interface TransactionItem {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  currency: 'ETB' | 'USD';
  category: string;
  walletId: string;
  note: string;
  date: string;
}

export interface DebtItem {
  id: string;
  person: string;
  direction: 'owed_to_me' | 'i_owe';
  amountEtb: number;
  note: string;
  settled: boolean;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetEtb: number;
  savedEtb: number;
  deadline: string;
}

export interface SharedExpense {
  id: string;
  title: string;
  totalEtb: number;
  participants: number;
  paidByMe: boolean;
  date: string;
}

export interface PaymentMethodVaultItem {
  id: string;
  provider: 'Visa / Mastercard' | 'Telebirr' | 'CBE (Commercial Bank of Ethiopia)' | 'Bank of Abyssinia' | 'Awash Bank' | 'Dashen / Coopay';
  accountMask: string;
  holderName: string;
  monthlyCapEtb: number;
  autoExtendEnabled: boolean;
}

export interface FinanceState {
  monthlyBudgetEtb: number;
  wallets: Wallet[];
  transactions: TransactionItem[];
  envelopes: Array<{ category: string; limitEtb: number }>;
  savingsGoals: SavingsGoal[];
  debts: DebtItem[];
  recurringBills: Array<{ id: string; name: string; amountEtb: number; dayOfMonth: number }>;
  telecomDataUsedGb: number;
  telecomDataLimitGb: number;
  sharedExpenses: SharedExpense[];
  cloudConnectors: {
    supabaseUrl: string;
    supabaseAnonKey: string;
    cloudinaryCloudName: string;
    customStreamProxyUrl: string;
  };
  autoExtendCloud: {
    enabled: boolean;
    monthlyCapEtb: number;
    spentThisMonthEtb: number;
    extraGbPurchased: number;
    paymentMethods: PaymentMethodVaultItem[];
  };
}

export interface PasswordEntry {
  id: string;
  label: string;
  username: string;
  password: string;
  category: 'Family / Mother' | 'Banking' | 'School / Wi-Fi' | 'Recovery';
  updatedAt: string;
}

export interface ShameEntry {
  id: string;
  title: string;
  reflection: string;
  lessonMastered: boolean;
  date: string;
}

export interface ShadowVaultState {
  pinHash: string;
  shameLogs: ShameEntry[];
  passwords: PasswordEntry[];
}

export interface PromiseItem {
  id: string;
  statement: string;
  keptCount: number;
  brokenCount: number;
  active: boolean;
}

export interface TimeCapsuleLetter {
  id: string;
  title: string;
  body: string;
  unlockDate: string;
  createdAt: string;
}

export interface SavedMoment {
  id: string;
  title: string;
  caption: string;
  imageDataUrl: string;
  date: string;
}

export interface LifeMirrorState {
  manifesto: string;
  playbookCodex: string[];
  xp: number;
  winsGratitude: Array<{ id: string; text: string; date: string }>;
  heatmapDates: Record<string, number>; // YYYY-MM-DD -> 1..4 intensity
  promises: PromiseItem[];
  timeCapsules: TimeCapsuleLetter[];
  skills: Array<{ id: string; name: string; hoursLogged: number; targetHours: number }>;
  books: Array<{ id: string; title: string; author: string; pagesRead: number; totalPages: number }>;
  vocab: Array<{ id: string; en: string; om: string; am: string }>;
  iceContacts: Array<{ id: string; name: string; relation: string; phone: string }>;
  vitalDocs: Array<{ id: string; name: string; docNumber: string; expiryDate: string }>;
  motherCareLogs: Array<{ id: string; note: string; category: string; date: string }>;
  moments: SavedMoment[];
  roadmap: Array<{ id: string; horizon: '30-Day' | '1-Year' | '5-Year' | 'Bucket List'; goal: string; reverseSteps: string; done: boolean }>;
  diaryEntries: Array<{ id: string; title: string; body: string; mood: string; date: string }>;
}

export interface SettingsState {
  siteTitle: string;
  siteTagline: string;
  googleSiteVerification: string;
  logoPreset: 'prism' | 'hex' | 'star' | 'monogram';
  logoMonogram: string;
  logoPrimaryColor: string;
  logoSecondaryColor: string;
  customLogoDataUrl: string;
  inactivityMinutes: number; // 10 - 15
  tabBlurEnabled: boolean;
  soundFxEnabled: boolean;
  performanceMode: '60fps' | 'balanced' | 'low-data';
  wallpaperId: 'obsidian-aurora' | 'cyber-grid' | 'gold-nebula' | 'shashemene-night' | 'emerald-matrix' | 'minimal-void' | 'custom';
  customWallpaperUrl: string;
  showStatusIndicators: boolean;
  aiVibe: AIVibeMode;
  spruceVoiceName: string;
}

export type WhatTheySayRecordType =
  | 'Spoken Words / Quote'
  | 'Action / Behavior'
  | 'Promise Made';

export type WhatTheySayImpactTag =
  | 'Inspiring Wisdom'
  | 'Hurtful / Lesson Learned'
  | 'Promise to Remember'
  | 'Constructive Advice'
  | 'Warning / Red Flag';

export interface WhatTheySayEntry {
  id: string;
  personName: string;
  relationship: string;
  recordType: WhatTheySayRecordType;
  content: string;
  impactTag: WhatTheySayImpactTag;
  reflection: string;
  date: string;
  createdAt: string;
}

export type BuyHorizon = 'short_term' | 'within_months' | 'within_years';
export type BuyPriority = 'Essential Need' | 'High Priority' | 'Dream Upgrade';

export interface HaveToBuyItem {
  id: string;
  horizon: BuyHorizon;
  itemName: string;
  category: string;
  estimatedCost: number;
  currency: 'ETB' | 'USD';
  priority: BuyPriority;
  targetTimeline: string;
  targetDaysEstimate?: number;
  howToBuyPlan: string;
  savedSoFar: number;
  purchased: boolean;
  purchasedAt?: string;
  createdAt: string;
}

export interface VaultData {
  schemaVersion: number;
  lastBackupAt: string;
  changesSinceBackup: number;
  subjects: SubjectRecord[];
  nextSemesterSubjects: SubjectRecord[];
  classSize: number;
  estimatedClassRank: number;
  pastYears: PastYearRecord[];
  flashcards: Flashcard[];
  cornellNotes: CornellNote[];
  mistakes: MistakeEntry[];
  voiceMemos: VoiceMemo[];
  tasks: TaskItem[];
  ibada: IbadaState;
  playlists: MusicPlaylist[];
  favoriteTrackIds: string[];
  videoBookmarks: VideoBookmark[];
  entertainment: {
    offlineLyricsMap: Record<string, OfflineLyricCacheEntry>;
  };
  watchlist: WatchlistItem[];
  dreamXI: FootballPlayer[];
  trophyIds: string[];
  aiMemory: AIProfileMemory[];
  aiChatHistory: Array<{ role: 'user' | 'model'; text: string; ts: string }>;
  savedForYouIds: string[];
  customQuotes: QuoteItem[];
  lifeQuestions: LifeQuestionEntry[];
  finance: FinanceState;
  shadowVault: ShadowVaultState;
  mirror: LifeMirrorState;
  whatTheySay: WhatTheySayEntry[];
  haveToBuy: HaveToBuyItem[];
  settings: SettingsState;
  security?: SecurityVaultState;
}
