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
  | 'widgets_studio'
  | 'brand_collection'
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

export interface VaultRoleBinding {
  accountId: string;
  role: 'owner' | 'member';
  emailHash: string;
  boundAt: string;
}

export interface SecurityVaultState {
  bannedDevices: BannedDeviceEntry[];
  vaultRoleBinding?: VaultRoleBinding;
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
  cloudUrl?: string;
  cloudBytes?: number;
  fallbackUrl?: string;
  embedUrl?: string;
  mirrorCandidates?: string[];
}

export interface VocalRegion {
  startSec: number;
  endSec: number;
}

export interface OfflineLyricCacheEntry {
  signature: string;
  title: string;
  artist: string;
  syncedLyrics: string;
  plainLyrics: string;
  wordSyncedLyrics?: string;
  timingOffsetSec?: number;
  vocalRegions?: VocalRegion[];
  vocalSensitivity?: 'low' | 'auto' | 'high';
  source: string;
  lang?: 'en' | 'am' | 'om' | 'mixed';
  updatedAt: string;
}

export interface OfflineAudioTrackMeta {
  id: string;
  title: string;
  artist: string;
  duration: number;
  signature: string;
  folderName: string;
  dateAdded: string;
  sizeBytes: number;
  mimeType: string;
  artwork?: string;
  cloudUrl?: string;
  cloudBytes?: number;
  cloudPublicId?: string;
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
    cloudinaryUploadPreset?: string;
    customStreamProxyUrl: string;
    lastTestedAt?: string;
    lastTestSummary?: string;
    cloudinaryReady?: boolean;
    supabaseReady?: boolean;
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
  cloudUrl?: string;
  cloudBytes?: number;
  cloudPublicId?: string;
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

export type WallpaperId =
  | 'obsidian-aurora'
  | 'shashemene-night'
  | 'cyber-grid'
  | 'gold-nebula'
  | 'emerald-matrix'
  | 'minimal-void'
  | 'rift-valley-sky'
  | 'celestial-crescent'
  | 'neural-constellation'
  | 'matrix-data-rain'
  | 'liquid-gold-silk'
  | 'ocean-bioluminescence'
  | 'solar-eclipse'
  | 'midnight-fireflies'
  | 'nebula-shooting-stars'
  | 'zen-ripples'
  | 'cyberpunk-bokeh'
  | 'sacred-mandala'
  | 'custom';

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
  wallpaperId: WallpaperId;
  customWallpaperUrl: string;
  customWallpaperBytes?: number;
  customWallpaperPublicId?: string;
  wallpaperSpeed?: number; // 0.25 - 2.0
  wallpaperIntensity?: number; // 10 - 100
  wallpaperDim?: number; // 0 - 85
  wallpaperBlurPx?: number; // 0 - 16
  wallpaperAutoTimeSync?: boolean;
  showStatusIndicators: boolean;
  aiVibe: AIVibeMode;
  spruceVoiceName: string;
  spruceVoiceEngine?: 'neural' | 'offline_deep';
  spruceNeuralVoice?: 'en-US-AndrewMultilingualNeural' | 'en-US-GuyNeural' | 'en-US-ChristopherNeural';
  spruceOfflinePitch?: number;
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

export interface DailyNonNegotiableItem {
  id: string;
  slot: 'Study' | 'Ibada / Character' | 'Life / Skill';
  text: string;
  done: boolean;
}

export interface DailyNonNegotiablesState {
  date: string;
  lockedIn: boolean;
  items: DailyNonNegotiableItem[];
}

export interface MediaBookmarkEntry {
  id: string;
  mediaType: 'audio' | 'video';
  mediaId: string;
  signature?: string;
  title: string;
  timestampSec: number;
  note: string;
  createdAt: string;
}

export interface FeaturesV6State {
  dailyNonNegotiables: DailyNonNegotiablesState;
  mediaBookmarks: MediaBookmarkEntry[];
  reverseCalcTargetAvg: number;
}

export type DashboardWidgetId =
  | 'clock_weather_eth'
  | 'next_salah_barakah'
  | 'top3_no_zero'
  | 'school_rank_weakest'
  | 'budget_have_to_buy'
  | 'spruce_quick_ask'
  | 'music_lyrics_peek'
  | 'xp_self_trust_streak'
  | 'daily_quote_question'
  | 'hydration_focus_pad';

export interface GoldenHourLogEntry {
  date: string;
  wokeForFajr: boolean;
  usedBeforeSunrise: boolean;
  activity: 'Quran' | 'Revision' | 'Deep Planning' | 'Dhikr';
  minutes: number;
}

export interface PeerBenchmarkEntry {
  id: string;
  subjectId: string;
  subjectName: string;
  assessmentLabel: string;
  myScorePct: number;
  classTopPct: number;
  studyGroupAvgPct: number;
  date: string;
}

export interface WisdomRuleEntry {
  id: string;
  rule: string;
  source: 'Shadow Vault' | 'What They Say' | 'Personal Rule';
  pinned: boolean;
  date: string;
}

export interface FeynmanSessionEntry {
  id: string;
  subject: string;
  topic: string;
  explanation: string;
  clarityScore: number;
  gapsFeedback: string;
  date: string;
}

export interface DistractionLogEntry {
  id: string;
  date: string;
  deepStudyMin: number;
  distractionMin: number;
  note: string;
}

export interface TrustedCircleContact {
  id: string;
  name: string;
  roleOrTitle: string;
  howWeMet: string;
  keyAdvice: string;
  howICanHelp: string;
  nextFollowUp: string;
  contact: string;
}

export interface UpcomingExamEntry {
  id: string;
  subjectName: string;
  title: string;
  examDate: string; // YYYY-MM-DD
  readinessChecklist: Record<string, boolean>;
}

export interface SideHustleEntry {
  id: string;
  title: string;
  clientOrPlatform: string;
  category: 'Coding' | 'Tutoring' | 'Creative' | 'Other';
  amount: number;
  currency: 'ETB' | 'USD';
  status: 'Completed' | 'In Progress';
  date: string;
}

export interface WeeklyDigestEntry {
  id: string;
  weekLabel: string;
  topWin: string;
  biggestLesson: string;
  nextWeekFocus: string;
  scoreSummary: string;
  createdAt: string;
}

export interface FeaturesV7State {
  notificationState: {
    readIds: string[];
    snoozedUntil: Record<string, number>;
    clearedBeforeTs: number;
    nativePushEnabled: boolean;
  };
  dashboardWidgets: {
    visibleIds: DashboardWidgetId[];
    order: DashboardWidgetId[];
    hydrationMl: number;
    hydrationDate: string;
    scratchpad: string;
    minimumViableDayDate: string;
    minimumViableChecks: Record<string, boolean>;
  };
  goldenHourLogs: Record<string, GoldenHourLogEntry>;
  peerBenchmarks: PeerBenchmarkEntry[];
  wisdomRules: WisdomRuleEntry[];
  budgetWhatIfDailyCutEtb: number;
  feynmanSessions: FeynmanSessionEntry[];
  distractionLogs: DistractionLogEntry[];
  dailyDistractionLimitMin: number;
  trustedCircle: TrustedCircleContact[];
  upcomingExams: UpcomingExamEntry[];
  sideHustles: SideHustleEntry[];
  weeklyDigests: WeeklyDigestEntry[];
}

export type LawOfWisdomCategory = 'Study' | 'Money' | 'Self-Control' | 'Trust';

export interface LawOfWisdomV8 {
  id: string;
  category: LawOfWisdomCategory;
  rule: string;
  pinned: boolean;
  date: string;
}

export interface BookMetaV8 {
  dailyPacePages: number;
  lessons: string[];
}

export interface FamilyCareContactV8 {
  id: string;
  name: string;
  relation: 'Mother' | 'Father' | 'Sibling' | 'Friend' | 'Mentor';
  birthday: string;
  promisesMade: string;
  lastCheckedInDate: string;
  notes: string;
}

export interface IceMedicalProfileV8 {
  bloodType: string;
  allergies: string;
  medicalNotes: string;
  emergencyHospital: string;
  doctorPhone: string;
}

export interface GroupExpenseSplitV8 {
  id: string;
  title: string;
  date: string;
  participants: Array<{ name: string; paidEtb: number; shareEtb: number }>;
  settled: boolean;
  syncedToLedger: boolean;
}

export interface HabitChallengeV8 {
  id: string;
  title: string;
  category: 'Ibada' | 'Study' | 'Finance' | 'Health' | 'Discipline';
  startDate: string;
  checkedDays: number[]; // 1..30
  shieldUsedDay: number | null;
  streakShieldAvailable: boolean;
}

export interface DecisionOptionV8 {
  id: string;
  name: string;
  pros: string;
  cons: string;
  impactScore: number; // 1..10
  costScore: number; // 1..10 (10 = affordable/high value)
  timeScore: number; // 1..10 (10 = efficient time ROI)
  alignmentScore: number; // 1..10
}

export interface DecisionMatrixEntryV8 {
  id: string;
  title: string;
  options: DecisionOptionV8[];
  spruceOpinion?: string;
  createdAt: string;
}

export interface SkillTreeNodeV8 {
  id: string;
  name: string;
  pillar:
    | 'Web Development'
    | 'AI Prompting'
    | 'English Fluency'
    | 'Public Speaking'
    | 'Financial Discipline'
    | 'Leadership';
  hoursPracticed: number;
  targetHours: number;
  subSkills: Array<{ id: string; label: string; unlocked: boolean }>;
  nextMilestone: string;
}

export interface BrainDumpLogV8 {
  id: string;
  rawText: string;
  organizedCount: number;
  createdAt: string;
}

export interface ExamSimulatorConfigV8 {
  subjectId: string;
  upcomingWeight: number;
  targetFinalScore: number;
}

export interface FeaturesV8State {
  iceMedical: IceMedicalProfileV8;
  bookMeta: Record<string, BookMetaV8>;
  familyContacts: FamilyCareContactV8[];
  lawsOfWisdom: LawOfWisdomV8[];
  groupSplits: GroupExpenseSplitV8[];
  challenges: HabitChallengeV8[];
  decisions: DecisionMatrixEntryV8[];
  skillTree: SkillTreeNodeV8[];
  brainDumps: BrainDumpLogV8[];
  examSimulator: ExamSimulatorConfigV8;
  lastCelebratedRankLevel: number;
  morningLockDate: string;
  morningLockedAt?: string;
}

export type WidgetEngineIdV9 =
  | 'eat_clock_calendar'
  | 'semester_pulse'
  | 'subject_gpa_meter'
  | 'next_exam_guard'
  | 'cornell_flashcard_prompt'
  | 'next_salah_countdown'
  | 'golden_hour_barakah'
  | 'digital_tasbih_tap'
  | 'safe_to_spend_daily'
  | 'have_to_buy_progress'
  | 'music_lyrics_line'
  | 'spruce_instant_ask'
  | 'hydration_counter'
  | 'xp_rank_habit_ring'
  | 'family_care_pulse';

export type WidgetSkinIdV9 =
  | 'obsidian_glass'
  | 'cyber_cyan'
  | 'royal_gold'
  | 'emerald_spiritual'
  | 'minimal_matte'
  | 'holographic_grad'
  | 'retro_terminal'
  | 'compact_pill';

export type WidgetSizeV9 = '1x1' | '2x1' | '2x2';

export interface PinnedWidgetV9 {
  instanceId: string;
  engineId: WidgetEngineIdV9;
  skinId: WidgetSkinIdV9;
  size: WidgetSizeV9;
}

export interface CustomBrandProductV9 {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  category: string;
  liveUrl: string;
  accentHex: string;
  createdAt: string;
}

export interface FeaturesV9State {
  pinnedWidgets: PinnedWidgetV9[];
  customBrandProducts: CustomBrandProductV9[];
}

export type CardProviderV10 =
  | 'Visa'
  | 'Mastercard'
  | 'CBE'
  | 'Telebirr'
  | 'Bank of Abyssinia'
  | 'Awash'
  | 'Dashen'
  | 'Other';

export interface WalletCardItemV10 {
  id: string;
  label: string;
  provider: CardProviderV10;
  cardNumber: string;
  expiry: string;
  cvv: string;
  holderName: string;
  notes: string;
  updatedAt: string;
}

export interface SavedCredentialItemV10 {
  id: string;
  service: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  updatedAt: string;
}

export interface FaydaIdRecordV10 {
  fan16: string;
  fin12: string;
  fullName: string;
  dateOfBirth: string;
  phone: string;
  issueDate: string;
  expiryDate: string;
  frontBlobId?: string;
  frontFileName?: string;
  frontCloudUrl?: string;
  backBlobId?: string;
  backFileName?: string;
  backCloudUrl?: string;
  updatedAt: string;
}

export interface ResultPhotoEntryV10 {
  id: string;
  subjectName: string;
  reason: string;
  scoreGet: number;
  scoreOutOf: number;
  semesterLabel: string;
  notes: string;
  mediaBlobId: string;
  fileName: string;
  mimeType: string;
  cloudUrl?: string;
  capturedAt: string;
}

export interface SecretMediaItemV10 {
  id: string;
  title: string;
  kind: 'photo' | 'video' | 'document';
  mediaBlobId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  notes: string;
  createdAt: string;
}

export interface SecretNoteV10 {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export type EmotionKindV10 =
  | 'Joy'
  | 'Stress'
  | 'Gratitude'
  | 'Heartbreak'
  | 'Loneliness'
  | 'Pride'
  | 'Fear'
  | 'Peace';

export interface FeelingEntryV10 {
  id: string;
  emotion: EmotionKindV10;
  intensity: number;
  trigger: string;
  reflection: string;
  healedBy: string;
  voiceBlobId?: string;
  voiceMimeType?: string;
  createdAt: string;
}

export interface DigitalLegacyConfigV10 {
  recipientName: string;
  recipientRelation: string;
  recipientContact: string;
  inactivityDays: 30 | 60 | 90;
  lastHeartbeatAt: string;
  allowIceContacts: boolean;
  allowVitalDocs: boolean;
  allowSelectedPasswords: boolean;
  selectedPasswordIds: string[];
  emergencyMessage: string;
}

export interface FeaturesV10State {
  digitalWallet: {
    lockPinHash?: string;
    cards: WalletCardItemV10[];
    passwords: SavedCredentialItemV10[];
    faydaId: FaydaIdRecordV10;
  };
  resultsStore: ResultPhotoEntryV10[];
  secretStore: {
    lockPinHash?: string;
    mediaItems: SecretMediaItemV10[];
    secretNotes: SecretNoteV10[];
  };
  feelingsStore: FeelingEntryV10[];
  lifePatternRadar: {
    lastScanAt?: string;
    lastSummary?: string;
  };
  digitalLegacy: DigitalLegacyConfigV10;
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
    savedLyricsVault?: Record<string, OfflineLyricCacheEntry>;
    offlineAudioTracks?: OfflineAudioTrackMeta[];
    trackArtworks?: Record<string, string>;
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
  featuresV6?: FeaturesV6State;
  featuresV7?: FeaturesV7State;
  featuresV8?: FeaturesV8State;
  featuresV9?: FeaturesV9State;
  featuresV10?: FeaturesV10State;
  settings: SettingsState;
  security?: SecurityVaultState;
}
