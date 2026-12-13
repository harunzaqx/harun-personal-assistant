import {
  DashboardWidgetId,
  FeaturesV6State,
  FeaturesV7State,
  FeaturesV8State,
  FeaturesV9State,
  FeaturesV10State,
  QuoteItem,
  SubjectRecord,
  VaultData,
  LifeQuestionEntry,
} from '../types/vault';

export const DEFAULT_DASHBOARD_WIDGET_ORDER: DashboardWidgetId[] = [
  'clock_weather_eth',
  'next_salah_barakah',
  'top3_no_zero',
  'school_rank_weakest',
  'budget_have_to_buy',
  'spruce_quick_ask',
  'music_lyrics_peek',
  'xp_self_trust_streak',
  'daily_quote_question',
  'hydration_focus_pad',
];

export function createDefaultDailyNonNegotiables(dateStr?: string) {
  const date = dateStr || new Date().toISOString().slice(0, 10);
  return {
    date,
    lockedIn: false,
    items: [
      { id: 'nn_study', slot: 'Study' as const, text: '90 min focused problem solving on priority subject', done: false },
      { id: 'nn_ibada', slot: 'Ibada / Character' as const, text: 'Pray all 5 Salah on time & review daily Surah', done: false },
      { id: 'nn_life', slot: 'Life / Skill' as const, text: 'Honor Mother & execute 1 high-value craft sprint', done: false },
    ],
  };
}

export function createDefaultFeaturesV6(dateStr?: string): FeaturesV6State {
  return {
    dailyNonNegotiables: createDefaultDailyNonNegotiables(dateStr),
    mediaBookmarks: [],
    reverseCalcTargetAvg: 95,
  };
}

export function createDefaultFeaturesV7(dateStr?: string): FeaturesV7State {
  const today = dateStr || new Date().toISOString().slice(0, 10);
  return {
    notificationState: {
      readIds: [],
      snoozedUntil: {},
      clearedBeforeTs: 0,
      nativePushEnabled: false,
    },
    dashboardWidgets: {
      visibleIds: [...DEFAULT_DASHBOARD_WIDGET_ORDER],
      order: [...DEFAULT_DASHBOARD_WIDGET_ORDER],
      hydrationMl: 750,
      hydrationDate: today,
      scratchpad: '',
      minimumViableDayDate: '',
      minimumViableChecks: {},
    },
    goldenHourLogs: {},
    peerBenchmarks: [],
    wisdomRules: [
      {
        id: 'wr_default_1',
        rule: 'Protect Fajr, honor Mother’s peace, and start exam revision 14 days early.',
        source: 'Personal Rule',
        pinned: true,
        date: today,
      },
    ],
    budgetWhatIfDailyCutEtb: 100,
    feynmanSessions: [],
    distractionLogs: [],
    dailyDistractionLimitMin: 45,
    trustedCircle: [],
    upcomingExams: [],
    sideHustles: [],
    weeklyDigests: [],
  };
}

export function getDisciplineRank(level: number, xp = 0): {
  level: number;
  title: 'Seeker' | 'Builder' | 'Architect' | 'Master';
  nextRankTitle: string;
  nextRankLevel: number;
  xpIntoLevel: number;
  xpNeededForNext: number;
} {
  const safeLevel = Math.max(1, Math.floor(level));
  const title =
    safeLevel >= 50
      ? 'Master'
      : safeLevel >= 25
      ? 'Architect'
      : safeLevel >= 10
      ? 'Builder'
      : 'Seeker';
  const nextRankLevel = safeLevel >= 50 ? 100 : safeLevel >= 25 ? 50 : safeLevel >= 10 ? 25 : 10;
  const nextRankTitle =
    safeLevel >= 50 ? 'Grand Master' : safeLevel >= 25 ? 'Master' : safeLevel >= 10 ? 'Architect' : 'Builder';
  const xpIntoLevel = Math.max(0, xp % 250);
  const xpNeededForNext = Math.max(0, 250 - xpIntoLevel);
  return {
    level: safeLevel,
    title,
    nextRankTitle,
    nextRankLevel,
    xpIntoLevel,
    xpNeededForNext,
  };
}

export function createDefaultFeaturesV8(dateStr?: string): FeaturesV8State {
  const today = dateStr || new Date().toISOString().slice(0, 10);
  return {
    iceMedical: {
      bloodType: 'O+',
      allergies: 'None reported',
      medicalNotes: 'No chronic conditions logged.',
      emergencyHospital: 'Shashemene Referral Hospital',
      doctorPhone: '+251 46 110 XXXX',
    },
    bookMeta: {
      bk1: {
        dailyPacePages: 15,
        lessons: [
          'Schedule uninterrupted deep work blocks with clear start and stop boundaries.',
          'Guard attention ruthlessly from shallow social notifications.',
          'Measure output in completed problem sets rather than hours seated.',
        ],
      },
    },
    familyContacts: [
      {
        id: 'fc_mother',
        name: 'Mother',
        relation: 'Mother',
        birthday: '05-14',
        promisesMade: 'Call/check in daily, keep grades strong, and assist with household needs.',
        lastCheckedInDate: today,
        notes: 'Primary family anchor & daily dua.',
      },
    ],
    lawsOfWisdom: [
      {
        id: 'low_1',
        category: 'Study',
        rule: 'Understand the core derivation before memorizing formulas; review every mistake within 24 hours.',
        pinned: true,
        date: today,
      },
      {
        id: 'low_2',
        category: 'Money',
        rule: 'Track every single birr and let daily safe-to-spend govern impulse wants.',
        pinned: true,
        date: today,
      },
      {
        id: 'low_3',
        category: 'Self-Control',
        rule: 'When tired or tempted, run a 10-minute reset instead of breaking a promise to yourself.',
        pinned: true,
        date: today,
      },
      {
        id: 'low_4',
        category: 'Trust',
        rule: 'Speak less, verify commitments, and treat kept promises as non-negotiable honor.',
        pinned: false,
        date: today,
      },
    ],
    groupSplits: [],
    challenges: [
      {
        id: 'ch_fajr_30',
        title: '30-Day Fajr & Golden Hour Discipline',
        category: 'Ibada',
        startDate: today,
        checkedDays: [1, 2, 3],
        shieldUsedDay: null,
        streakShieldAvailable: true,
      },
      {
        id: 'ch_deep_study_30',
        title: '30-Day 90-Min Deep Work Sprint',
        category: 'Study',
        startDate: today,
        checkedDays: [1, 2],
        shieldUsedDay: null,
        streakShieldAvailable: true,
      },
    ],
    decisions: [],
    skillTree: [
      {
        id: 'st_webdev',
        name: 'Full-Stack Web Engineering',
        pillar: 'Web Development',
        hoursPracticed: 14,
        targetHours: 40,
        subSkills: [
          { id: 'sw_1', label: 'TypeScript Strict Modeling', unlocked: true },
          { id: 'sw_2', label: 'React Architecture & State', unlocked: true },
          { id: 'sw_3', label: 'Offline Storage & Cryptography', unlocked: false },
        ],
        nextMilestone: 'Ship 2 offline-first TypeScript apps',
      },
      {
        id: 'st_ai',
        name: 'AI Prompting & Reasoning Systems',
        pillar: 'AI Prompting',
        hoursPracticed: 8,
        targetHours: 25,
        subSkills: [
          { id: 'sa_1', label: 'Structured Study Synthesis', unlocked: true },
          { id: 'sa_2', label: 'Viva Simulation & Auditing', unlocked: false },
        ],
        nextMilestone: 'Build custom exam rubric prompts',
      },
      {
        id: 'st_eng',
        name: 'Academic English Fluency',
        pillar: 'English Fluency',
        hoursPracticed: 12,
        targetHours: 30,
        subSkills: [
          { id: 'se_1', label: 'Analytical Essay Structure', unlocked: true },
          { id: 'se_2', label: 'Precision Vocabulary (300+ terms)', unlocked: false },
        ],
        nextMilestone: 'Hit 92%+ in English Composition',
      },
      {
        id: 'st_speak',
        name: 'Public Speaking & Oral Viva',
        pillar: 'Public Speaking',
        hoursPracticed: 6,
        targetHours: 20,
        subSkills: [
          { id: 'sp_1', label: 'Calm Pacing & Eye Contact', unlocked: true },
          { id: 'sp_2', label: 'Zero-Filler Extempore Answer', unlocked: false },
        ],
        nextMilestone: 'Score 90%+ on 5 consecutive Oral Vivas',
      },
      {
        id: 'st_fin',
        name: 'Personal Cashflow & Saving',
        pillar: 'Financial Discipline',
        hoursPracticed: 9,
        targetHours: 25,
        subSkills: [
          { id: 'sf_1', label: 'Daily Safe-to-Spend Tracking', unlocked: true },
          { id: 'sf_2', label: 'Emergency Cushion Milestone', unlocked: false },
        ],
        nextMilestone: 'Maintain 30 days under daily budget',
      },
      {
        id: 'st_lead',
        name: 'Character & Self-Leadership',
        pillar: 'Leadership',
        hoursPracticed: 11,
        targetHours: 30,
        subSkills: [
          { id: 'sl_1', label: 'Family Care Reliability', unlocked: true },
          { id: 'sl_2', label: 'Group Accountability Ownership', unlocked: false },
        ],
        nextMilestone: 'Reach Discipline Rank Builder (Lvl 10)',
      },
    ],
    brainDumps: [],
    examSimulator: {
      subjectId: 'math',
      upcomingWeight: 40,
      targetFinalScore: 95,
    },
    lastCelebratedRankLevel: 1,
    morningLockDate: '',
    morningLockedAt: '',
  };
}

export function createDefaultFeaturesV9(): FeaturesV9State {
  return {
    pinnedWidgets: [
      { instanceId: 'v9p_1', engineId: 'eat_clock_calendar', skinId: 'cyber_cyan', size: '1x1' },
      { instanceId: 'v9p_2', engineId: 'next_salah_countdown', skinId: 'emerald_spiritual', size: '1x1' },
      { instanceId: 'v9p_3', engineId: 'semester_pulse', skinId: 'obsidian_glass', size: '1x1' },
      { instanceId: 'v9p_4', engineId: 'safe_to_spend_daily', skinId: 'royal_gold', size: '1x1' },
    ],
    customBrandProducts: [],
  };
}

export const CORE_SUBJECTS_DEFAULT: SubjectRecord[] = [
  {
    id: 'math',
    name: 'Mathematics',
    earnedPoints: 42,
    possiblePointsSoFar: 48,
    chaptersCompleted: 7,
    totalChapters: 12,
    targetScore: 95,
    history: [
      { id: 'm1', label: 'Quiz 1 — Limits & Derivatives', reason: 'Quiz / Test', category: 'Quiz / Test', earned: 14, possible: 15, get: 14, outOf: 15, date: '2026-10-12' },
      { id: 'm2', label: 'Midterm Exam', reason: 'Mid Exam', category: 'Mid Exam', earned: 28, possible: 33, get: 28, outOf: 33, date: '2026-11-18' },
    ],
    notes: 'Master integration techniques and vector geometry before finals.',
  },
  {
    id: 'english',
    name: 'English',
    earnedPoints: 39,
    possiblePointsSoFar: 45,
    chaptersCompleted: 8,
    totalChapters: 10,
    targetScore: 92,
    history: [
      { id: 'e1', label: 'Academic Essay', earned: 18, possible: 20, date: '2026-10-20' },
      { id: 'e2', label: 'Midterm Reading & Grammar', earned: 21, possible: 25, date: '2026-11-15' },
    ],
    notes: 'Strengthen rhetorical synthesis and concise thesis writing.',
  },
  {
    id: 'afaan-oromo',
    name: 'Afaan Oromo',
    earnedPoints: 44,
    possiblePointsSoFar: 48,
    chaptersCompleted: 9,
    totalChapters: 11,
    targetScore: 96,
    history: [
      { id: 'ao1', label: 'Qormaata Seerlugaa', earned: 19, possible: 20, date: '2026-10-25' },
      { id: 'ao2', label: 'Og-barruu fi Barreessuu', earned: 25, possible: 28, date: '2026-11-19' },
    ],
    notes: 'Jabina qubee fi og-barruu Oromoo irratti xiyyeeffadhu.',
  },
  {
    id: 'history',
    name: 'History',
    earnedPoints: 36,
    possiblePointsSoFar: 42,
    chaptersCompleted: 6,
    totalChapters: 10,
    targetScore: 90,
    history: [
      { id: 'h1', label: 'Ethiopian & Horn Civilization', earned: 18, possible: 20, date: '2026-10-28' },
      { id: 'h2', label: 'Modern World Transitions', earned: 18, possible: 22, date: '2026-11-22' },
    ],
    notes: 'Connect chronological timelines with primary economic drivers.',
  },
  {
    id: 'economics',
    name: 'Economics',
    earnedPoints: 41,
    possiblePointsSoFar: 46,
    chaptersCompleted: 8,
    totalChapters: 12,
    targetScore: 94,
    history: [
      { id: 'ec1', label: 'Microeconomics Elasticity', earned: 19, possible: 20, date: '2026-10-30' },
      { id: 'ec2', label: 'Macro & Monetary Policy', earned: 22, possible: 26, date: '2026-11-24' },
    ],
    notes: 'Review supply-demand shifts, GDP deflator, and inflation dynamics.',
  },
  {
    id: 'geography',
    name: 'Geography',
    earnedPoints: 38,
    possiblePointsSoFar: 44,
    chaptersCompleted: 7,
    totalChapters: 10,
    targetScore: 90,
    history: [
      { id: 'g1', label: 'Rift Valley & Topography', earned: 19, possible: 22, date: '2026-10-29' },
      { id: 'g2', label: 'Climate &GIS Mapping', earned: 19, possible: 22, date: '2026-11-25' },
    ],
    notes: 'Focus on East African Rift Valley hydrology and Shashemene-Awassa basin.',
  },
  {
    id: 'psychosocial',
    name: 'Psychosocial',
    earnedPoints: 40,
    possiblePointsSoFar: 44,
    chaptersCompleted: 8,
    totalChapters: 10,
    targetScore: 93,
    history: [
      { id: 'p1', label: 'Cognitive Resilience', earned: 20, possible: 22, date: '2026-11-01' },
      { id: 'p2', label: 'Social Ethics & Leadership', earned: 20, possible: 22, date: '2026-11-26' },
    ],
    notes: 'Apply behavioral psychology and emotional regulation daily.',
  },
  {
    id: 'it',
    name: 'IT',
    earnedPoints: 46,
    possiblePointsSoFar: 48,
    chaptersCompleted: 10,
    totalChapters: 12,
    targetScore: 98,
    history: [
      { id: 'it1', label: 'Algorithms & Data Structures', earned: 23, possible: 24, date: '2026-11-04' },
      { id: 'it2', label: 'Networking & Security Lab', earned: 23, possible: 24, date: '2026-11-28' },
    ],
    notes: 'Build real full-stack systems and sharpen algorithmic problem solving.',
  },
];

export const BUILTIN_QUOTES: QuoteItem[] = [
  // 42 Authentic Amharic Proverbs & Wisdom Quotes (አማርኛ)
  { id: 'am1', lang: 'am', text: 'ድር ቢያብር አንበሳ ያስር።', author: 'የኢትዮጵያ ምሳሌያዊ አነጋገር' },
  { id: 'am2', lang: 'am', text: 'ቀስ በቀስ እንቁላል በእግሩ ይሄዳል።', author: 'የኢትዮጵያ ጥበብ' },
  { id: 'am3', lang: 'am', text: 'ከመናገር በፊት ማሰብ፣ ከመዝለል በፊት ማየት ይገባል።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am4', lang: 'am', text: 'ትዕግሥት መራራ ናት፣ ፍሬዋ ግን ጣፋጭ ነው።', author: 'የአማርኛ ጥበብ' },
  { id: 'am5', lang: 'am', text: 'የሠራ ሰው ይበላል፣ የዘራ ሰው ያጭዳል።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am6', lang: 'am', text: 'ዕውቀት ሀብት ነው፣ ተግባር ግን ቁልፉ ነው።', author: 'የአማርኛ ጥበብ' },
  { id: 'am7', lang: 'am', text: 'ባለቤት ያቀለለውን አሞሌ ባለዕዳ አይቀበለውም።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am8', lang: 'am', text: 'ሰው በሠራው ይከበራል እንጂ በተናገረው አይደለም።', author: 'የአማርኛ ብሂል' },
  { id: 'am9', lang: 'am', text: 'ዛሬ የምትዘራው ነገ የምታጭደው ነው።', author: 'የኢትዮጵያ ጥበብ' },
  { id: 'am10', lang: 'am', text: 'የእናት ምርቃት ከወርቅ የበለጠ ሀብት ነው።', author: 'የኢትዮጵያ ብሂል' },
  { id: 'am11', lang: 'am', text: 'ጨለማው ሲበዛ ንጋቱ ቀርቧል ማለት ነው።', author: 'የአማርኛ ጥበብ' },
  { id: 'am12', lang: 'am', text: 'ከፍቅር ጋር የታሰረ ቤት አይፈርስም።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am13', lang: 'am', text: 'ልብ ያለው ሰው መንገድ አያጣም።', author: 'የአማርኛ ብሂል' },
  { id: 'am14', lang: 'am', text: 'በራስ መተማመን የስኬት ግማሽ መንገድ ነው።', author: 'የጥበብ ቃል' },
  { id: 'am15', lang: 'am', text: 'ጊዜ ወርቅ ነው፤ አንዴ ካለፈ አይመለስም።', author: 'የኢትዮጵያ ብሂል' },
  { id: 'am16', lang: 'am', text: 'ትልቅ ዛፍ ከትንሽ ዘር ይበቅላል።', author: 'የአማርኛ ምሳሌ' },
  { id: 'am17', lang: 'am', text: 'የወደቀ ሁሉ አይሸነፍም፤ የተነሳ ግን ያሸንፋል።', author: 'የጥበብ ቃል' },
  { id: 'am18', lang: 'am', text: 'በትምህርት የታነጸ አእምሮ ነፃ ነው።', author: 'የኢትዮጵያ ጥበብ' },
  { id: 'am19', lang: 'am', text: 'እውነትን የያዘ ሰው አይፈራም።', author: 'የአማርኛ ምሳሌ' },
  { id: 'am20', lang: 'am', text: 'አንድ ጣት ፊት አያጥብም።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am21', lang: 'am', text: 'ከብዙ ቃል አንድ ተግባር ይበልጣል።', author: 'የአማርኛ ብሂል' },
  { id: 'am22', lang: 'am', text: 'ስህተትን ማወቅ የጥበብ መጀመሪያ ነው።', author: 'የጥበብ ቃል' },
  { id: 'am23', lang: 'am', text: 'የሚያነብ ሰው ሁለት ሕይወት ይኖራል።', author: 'የጥበብ አባባል' },
  { id: 'am24', lang: 'am', text: 'የዛሬ ስንፍና የነገ ፀፀት ነው።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am25', lang: 'am', text: 'በጸሎት እና በትጋት የማይፈታ ችግር የለም።', author: 'የመንፈሳዊ ጥበብ' },
  { id: 'am26', lang: 'am', text: 'ጠንካራ ሰው ችግሩን ወደ ዕድል ይለውጣል።', author: 'የጥበብ ቃል' },
  { id: 'am27', lang: 'am', text: 'ውኃ ሲወስድ እያሳሳቀ ነው፤ ንቁ ሁን።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am28', lang: 'am', text: 'ራስን ማሸነፍ ከሁሉም ድል ይበልጣል።', author: 'የአማርኛ ጥበብ' },
  { id: 'am29', lang: 'am', text: 'ምስጋና በረከትን ይጨምራል።', author: 'የመንፈሳዊ ብሂል' },
  { id: 'am30', lang: 'am', text: 'ጎበዝ ተማሪ በየቀኑ ትንሽም ቢሆን ይማራል።', author: 'የጥበብ ቃል' },
  { id: 'am31', lang: 'am', text: 'የነገን ታሪክ ዛሬ በምትሠራው ትጽፋለህ።', author: 'የአማርኛ ጥበብ' },
  { id: 'am32', lang: 'am', text: 'ድህነት በሥራ እና በእውቀት ይሸነፋል።', author: 'የኢትዮጵያ ብሂል' },
  { id: 'am33', lang: 'am', text: 'ጽናት የተራራን ጫፍ ያስነካል።', author: 'የጥበብ አባባል' },
  { id: 'am34', lang: 'am', text: 'ልጅ ለእናቱ ኩራት ሲሆን ቤቱ ይሞቃል።', author: 'የኢትዮጵያ ብሂል' },
  { id: 'am35', lang: 'am', text: 'መልካም ሥነ ምግባር ከሀብት ይበልጣል።', author: 'የአማርኛ ምሳሌ' },
  { id: 'am36', lang: 'am', text: 'ብልህ ሰው ካለፈው ይማራል፣ ለወደፊቱ ይዘጋጃል።', author: 'የጥበብ ቃል' },
  { id: 'am37', lang: 'am', text: 'ሰላም የሚጀምረው ከራስ ልብ ውስጥ ነው።', author: 'የኢትዮጵያ ጥበብ' },
  { id: 'am38', lang: 'am', text: 'ተስፋ የሕይወት ብርሃን ነው፤ በጭራሽ አትጥፋው።', author: 'የአማርኛ ብሂል' },
  { id: 'am39', lang: 'am', text: 'በዝግታ የወጣ ተራራ በጽናት ይያዛል።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am40', lang: 'am', text: 'ለራስህ የገባኸውን ቃል አክብር፤ ክብርህ እዚያ ነው።', author: 'የጥበብ ቃል' },
  { id: 'am41', lang: 'am', text: 'የእውነት ወዳጅ በችግር ጊዜ ይታወቃል።', author: 'የኢትዮጵያ ምሳሌ' },
  { id: 'am42', lang: 'am', text: 'አላማ ያለው ሰው እንቅፋት አያቆመውም።', author: 'የአማርኛ ጥበብ' },

  // 30+ Authentic Afaan Oromo Wisdom & Proverbs
  { id: 'om1', lang: 'om', text: 'Harka lamaan wal dhiqxi, qubeenni tokko fuula hin dhiqtu.', author: 'Mammaaksa Oromoo' },
  { id: 'om2', lang: 'om', text: 'Obsaan aannan goromsaa dhuga.', author: 'Mammaaksa Oromoo' },
  { id: 'om3', lang: 'om', text: 'Beekumsi ifa; wallaalummaan dukkana.', author: 'Ogummaa Oromoo' },
  { id: 'om4', lang: 'om', text: 'Namni abdii qabu hin moʼamu.', author: 'Ogummaa Oromoo' },
  { id: 'om5', lang: 'om', text: 'Harʼa waan facaafte boru haammata.', author: 'Mammaaksa Oromoo' },
  { id: 'om6', lang: 'om', text: 'Gorsa gaariin warqii caala.', author: 'Mammaaksa Oromoo' },
  { id: 'om7', lang: 'om', text: 'Yeroon akka bishaan yaaʼuuti; hin deebiʼu.', author: 'Ogummaa Oromoo' },
  { id: 'om8', lang: 'om', text: 'Haadha kee kabajuun eebba guddaa argamsiisa.', author: 'Safuu Oromoo' },
  { id: 'om9', lang: 'om', text: 'Hojiin kabaja namaaf kenna.', author: 'Mammaaksa Oromoo' },
  { id: 'om10', lang: 'om', text: 'Dhugaan ni qallatti malee hin cittu.', author: 'Mammaaksa Oromoo' },
  { id: 'om11', lang: 'om', text: 'Barumsi furtuu jireenyaa fi bilisummaati.', author: 'Ogummaa Oromoo' },
  { id: 'om12', lang: 'om', text: 'Suuta deemanii gaara bahan.', author: 'Mammaaksa Oromoo' },
  { id: 'om13', lang: 'om', text: 'Karaan sobaan darban deebiʼuu nama dhiba.', author: 'Mammaaksa Oromoo' },
  { id: 'om14', lang: 'om', text: 'Waaqayyotti amanachuun humna guddaadha.', author: 'Ogummaa Oromoo' },
  { id: 'om15', lang: 'om', text: 'Nama jabaa rakkoon hin cabsu, ni jabeessa malee.', author: 'Ogummaa Oromoo' },
  { id: 'om16', lang: 'om', text: 'Dubbii xiqqaa fi hojii guddaa filadhu.', author: 'Safuu Oromoo' },
  { id: 'om17', lang: 'om', text: 'Ofitti amanamummaan jalqaba milkaaʼinaati.', author: 'Ogummaa Oromoo' },
  { id: 'om18', lang: 'om', text: 'Guyyaan harʼaa kennaa haaraadha; sirriitti itti fayyadami.', author: 'Ogummaa Oromoo' },
  { id: 'om19', lang: 'om', text: 'Qalbii qulqulluun nagaa argamsiisti.', author: 'Safuu Oromoo' },
  { id: 'om20', lang: 'om', text: 'Biyya abbaa keetii beekuun of beekuudha.', author: 'Ogummaa Oromoo' },
  { id: 'om21', lang: 'om', text: 'Daddaffiin hin miʼaawu, qalbiin dalagi.', author: 'Mammaaksa Oromoo' },
  { id: 'om22', lang: 'om', text: 'Waliigalteen humna; addaan bahuun laafina.', author: 'Mammaaksa Oromoo' },
  { id: 'om23', lang: 'om', text: 'Galata galchuun eebba dabala.', author: 'Safuu Oromoo' },
  { id: 'om24', lang: 'om', text: 'Karoorri gaariin hojii walakkaadha.', author: 'Ogummaa Oromoo' },
  { id: 'om25', lang: 'om', text: 'Gargaarsi haadhaaf godhamu daandii jannataati.', author: 'Safuu Oromoo' },
  { id: 'om26', lang: 'om', text: 'Tattaaffiin guyyaa hundaa mulʼata guddaa dhugoomsa.', author: 'Ogummaa Oromoo' },
  { id: 'om27', lang: 'om', text: 'Dogoggora irraa barachuun bilchina sammuuti.', author: 'Ogummaa Oromoo' },
  { id: 'om28', lang: 'om', text: 'Akka nama guddaatti yaadi, akka hojjetaa cimaatti hojjedhu.', author: 'Ogummaa Oromoo' },
  { id: 'om29', lang: 'om', text: 'Nama abdii hin kutanneef karaan yeroo hunda jira.', author: 'Ogummaa Oromoo' },
  { id: 'om30', lang: 'om', text: 'Boru keetif harʼa cimi.', author: 'Ogummaa Oromoo' },

  // 50+ English Mastery, Discipline, Faith & Builder Quotes
  { id: 'en1', lang: 'en', text: 'Discipline is choosing between what you want now and what you want most.', author: 'Abraham Lincoln' },
  { id: 'en2', lang: 'en', text: 'Indeed, with hardship comes ease.', author: 'Quran 94:6' },
  { id: 'en3', lang: 'en', text: 'How you do anything is how you do everything.', author: 'Zen Proverb' },
  { id: 'en4', lang: 'en', text: 'You do not rise to the level of your goals; you fall to the level of your systems.', author: 'James Clear' },
  { id: 'en5', lang: 'en', text: 'The best of people are those who are most beneficial to others.', author: 'Prophetic Tradition' },
  { id: 'en6', lang: 'en', text: 'Amateurs sit and wait for inspiration; the rest of us just get up and go to work.', author: 'Stephen King' },
  { id: 'en7', lang: 'en', text: 'Every promise you keep to yourself deposits trust into your character bank.', author: 'Harun Playbook' },
  { id: 'en8', lang: 'en', text: 'Tie your camel first, then put your trust in Allah.', author: 'Prophetic Tradition' },
  { id: 'en9', lang: 'en', text: 'Small daily improvements over time lead to stunning results.', author: 'Robin Sharma' },
  { id: 'en10', lang: 'en', text: 'He who conquers himself is mightier than he who conquers a city.', author: 'Ancient Proverb' },
  { id: 'en11', lang: 'en', text: 'Seek knowledge from the cradle to the grave.', author: 'Classical Maxim' },
  { id: 'en12', lang: 'en', text: 'Your mother’s dua is the quiet shield behind every open door.', author: 'Harun Playbook' },
  { id: 'en13', lang: 'en', text: 'Focus is saying no to a hundred good ideas so one great mission survives.', author: 'Steve Jobs' },
  { id: 'en14', lang: 'en', text: 'Do not despise small beginnings; every oak was once an acorn.', author: 'Proverb' },
  { id: 'en15', lang: 'en', text: 'Success is the sum of small efforts, repeated day in and day out.', author: 'Robert Collier' },
  { id: 'en16', lang: 'en', text: 'When you pray on time, everything else in your day finds its proper alignment.', author: 'Islamic Reflection' },
  { id: 'en17', lang: 'en', text: 'A budget is telling your money where to go instead of wondering where it went.', author: 'Dave Ramsey' },
  { id: 'en18', lang: 'en', text: 'Knowledge without action is vanity, and action without knowledge is folly.', author: 'Al-Ghazali' },
  { id: 'en19', lang: 'en', text: 'Pressure is a privilege—it means you are standing where real growth happens.', author: 'Billie Jean King' },
  { id: 'en20', lang: 'en', text: 'Guard your mornings; win the first hour and you win the day.', author: 'Productivity Maxim' },
  { id: 'en21', lang: 'en', text: 'Be stubborn about your vision, and flexible about your methods.', author: 'Jeff Bezos' },
  { id: 'en22', lang: 'en', text: 'Gratitude turns what we have into enough, and opens the door to more.', author: 'Melody Beattie' },
  { id: 'en23', lang: 'en', text: 'Never confuse movement with progress.', author: 'Denzel Washington' },
  { id: 'en24', lang: 'en', text: 'A quiet mind builds louder empires than a noisy ego.', author: 'Harun Playbook' },
  { id: 'en25', lang: 'en', text: 'Do not wait for extraordinary opportunities; seize common occasions and make them great.', author: 'Orison Swett Marden' },
  { id: 'en26', lang: 'en', text: 'Your future self is watching you right now through your habits.', author: 'Unknown' },
  { id: 'en27', lang: 'en', text: 'Consistency beats intensity when intensity burns out in three days.', author: 'Harun Playbook' },
  { id: 'en28', lang: 'en', text: 'The man who asks a question is a fool for a minute; the man who does not ask is a fool for life.', author: 'Confucius' },
  { id: 'en29', lang: 'en', text: 'Work in silence; let your grades, character, and craft speak.', author: 'Unknown' },
  { id: 'en30', lang: 'en', text: 'Patience is not passive waiting; it is maintaining excellence while the seed grows.', author: 'Islamic Wisdom' },
  { id: 'en31', lang: 'en', text: 'Protect your attention like your life depends on it—because your destiny does.', author: 'Cal Newport' },
  { id: 'en32', lang: 'en', text: 'Real wealth is needing very little while giving very much.', author: 'Wisdom Maxim' },
  { id: 'en33', lang: 'en', text: 'Study as if your family’s comfort depends on your mastery, because one day it will.', author: 'Harun Playbook' },
  { id: 'en34', lang: 'en', text: 'Make every mistake once, write it in the error log, and never pay the same tuition twice.', author: 'Harun Playbook' },
  { id: 'en35', lang: 'en', text: 'Courage is not the absence of fear, but the verdict that duty matters more.', author: 'Ambrose Redmoon' },
  { id: 'en36', lang: 'en', text: 'Simplicity is the ultimate sophistication.', author: 'Leonardo da Vinci' },
  { id: 'en37', lang: 'en', text: 'Whoever treads a path in search of knowledge, Allah makes easy for him the path to Paradise.', author: 'Hadith Muslim' },
  { id: 'en38', lang: 'en', text: 'Greatness in Shashemene or Silicon Valley starts with the same ingredient: relentless execution.', author: 'Harun Playbook' },
  { id: 'en39', lang: 'en', text: 'Track your numbers, honor your prayers, keep your word, and watch your life compound.', author: 'Harun Playbook' },
  { id: 'en40', lang: 'en', text: 'Do what is right, not what is easy.', author: 'Roy T. Bennett' },
  { id: 'en41', lang: 'en', text: 'Master the fundamentals and the complex problems solve themselves.', author: 'Engineering Principle' },
  { id: 'en42', lang: 'en', text: 'Your character when nobody is watching is your true net worth.', author: 'Harun Playbook' },
  { id: 'en43', lang: 'en', text: 'Every page you read today is a brick in the bridge out of limitation.', author: 'Harun Playbook' },
  { id: 'en44', lang: 'en', text: 'Speak less, listen sharper, build deeper.', author: 'Harun Playbook' },
  { id: 'en45', lang: 'en', text: 'If you want to go fast, go alone; if you want to go far, build with integrity.', author: 'African Proverb' },
  { id: 'en46', lang: 'en', text: 'A single hour of deep work outweighs five hours of distracted scrolling.', author: 'Cal Newport' },
  { id: 'en47', lang: 'en', text: 'Never let a bad morning ruin an entire week; reset at Dhuhr.', author: 'Harun Playbook' },
  { id: 'en48', lang: 'en', text: 'Own your mistakes quickly so you can grow faster than your pride.', author: 'Harun Playbook' },
  { id: 'en49', lang: 'en', text: 'The strongest steel is forged in heat, not comfort.', author: 'Proverb' },
  { id: 'en50', lang: 'en', text: 'Lead with humility, execute with precision, trust Allah with the outcome.', author: 'Harun Playbook' },
];

export const DEFAULT_LIFE_QUESTIONS: LifeQuestionEntry[] = [
  {
    id: 'lq1',
    category: 'Identity & Truth',
    question: 'If nobody ever praised or rewarded me for my habits, which parts of my daily routine would I still protect with my life?',
    answers: [],
  },
  {
    id: 'lq2',
    category: 'Identity & Truth',
    question: 'Where am I currently pretending to be busy instead of confronting the hardest task that actually moves my life forward?',
    answers: [],
  },
  {
    id: 'lq3',
    category: 'Fear & Shadow',
    question: 'What is the one weakness or recurring mistake I keep hiding from myself, and what is it costing me in grades, peace, or self-trust?',
    answers: [],
  },
  {
    id: 'lq4',
    category: 'Fear & Shadow',
    question: 'When I feel overwhelmed or tempted to quit, what specific fear is sitting underneath that hesitation?',
    answers: [],
  },
  {
    id: 'lq5',
    category: 'Ambition & Destiny',
    question: 'Five years from today, what skill or asset will I deeply thank my current self for building starting tonight?',
    answers: [],
  },
  {
    id: 'lq6',
    category: 'Ambition & Destiny',
    question: 'What would the highest, sharpest, most disciplined version of Harun do in the next 48 hours?',
    answers: [],
  },
  {
    id: 'lq7',
    category: 'Honoring Mother & Family',
    question: 'What concrete burden can I take off my mother’s shoulders this week through my actions, patience, or responsibility?',
    answers: [],
  },
  {
    id: 'lq8',
    category: 'Honoring Mother & Family',
    question: 'Am I speaking to my mother and family with the gentleness and gratitude I will wish I gave them ten years from now?',
    answers: [],
  },
];

export function createInitialVault(fullName = 'Harun'): VaultData {
  const today = new Date().toISOString().slice(0, 10);
  return {
    schemaVersion: 1,
    lastBackupAt: new Date().toISOString(),
    changesSinceBackup: 0,
    subjects: CORE_SUBJECTS_DEFAULT.map((s) => ({ ...s, history: [...s.history] })),
    nextSemesterSubjects: CORE_SUBJECTS_DEFAULT.map((s) => ({
      ...s,
      id: `next_${s.id}`,
      earnedPoints: 0,
      possiblePointsSoFar: 0,
      chaptersCompleted: 0,
      targetScore: Math.min(100, s.targetScore + 2),
      history: [],
      notes: 'Next semester 100/100 target plan.',
    })),
    classSize: 48,
    estimatedClassRank: 2,
    pastYears: [
      {
        id: 'py1',
        label: 'Grade 11 — Semester 2',
        year: '2025/2026',
        classRank: 3,
        classSize: 48,
        reflection: 'Improved Math & IT sharply; learned to start exam revision 3 weeks early instead of cramming.',
        subjects: [
          { id: 'pys1', name: 'Mathematics', finalScore: 92, maxScore: 100, lessonsLearned: 'Daily problem sets beat passive reading.' },
          { id: 'pys2', name: 'IT', finalScore: 96, maxScore: 100, lessonsLearned: 'Building real projects cemented concepts effortlessly.' },
          { id: 'pys3', name: 'English', finalScore: 88, maxScore: 100, lessonsLearned: 'Outline essays before writing.' },
        ],
      },
    ],
    flashcards: [
      {
        id: 'fc1',
        subject: 'Mathematics',
        front: 'What is the derivative of sin(x)?',
        back: 'cos(x)',
        intervalDays: 3,
        nextReviewAt: Date.now(),
        ease: 2.5,
      },
      {
        id: 'fc2',
        subject: 'Economics',
        front: 'What happens to equilibrium price when demand rises and supply stays constant?',
        back: 'Equilibrium price and quantity both increase.',
        intervalDays: 1,
        nextReviewAt: Date.now(),
        ease: 2.5,
      },
      {
        id: 'fc3',
        subject: 'IT',
        front: 'What is the time complexity of Binary Search?',
        back: 'O(log n)',
        intervalDays: 7,
        nextReviewAt: Date.now(),
        ease: 2.6,
      },
    ],
    cornellNotes: [
      {
        id: 'cn1',
        subject: 'IT',
        title: 'AES-256-GCM & Zero-Trust Vault Design',
        cues: 'Why 96-bit random IV? Why PBKDF2?',
        notes: 'PBKDF2 stretches a human password with salt and 250,000+ SHA-256 rounds so brute-force attacks become computationally expensive. AES-GCM provides both confidentiality and integrity tag authentication.',
        summary: 'Never reuse an IV with the same AES-GCM key; always derive keys with salted PBKDF2.',
        updatedAt: today,
      },
    ],
    mistakes: [
      {
        id: 'err1',
        subject: 'Mathematics',
        question: 'Integral of 1/x dx',
        myMistake: 'Forgot absolute value inside ln|x| + C',
        correctConcept: 'Always write ln|x| + C because x can be negative on the domain.',
        date: today,
      },
    ],
    voiceMemos: [],
    tasks: [
      { id: 't1', title: 'Solve 15 Calculus integration problems', category: 'Study', dueDate: today, dueTime: '16:30', completed: false, priority: 'high' },
      { id: 't2', title: 'Read 5 pages of Surah Al-Kahf / Daily Juz', category: 'Ibada', dueDate: today, dueTime: '05:45', completed: true, priority: 'high' },
      { id: 't3', title: 'Check Mother’s errands & groceries', category: 'Mother Care', dueDate: today, dueTime: '18:30', completed: false, priority: 'high' },
    ],
    ibada: {
      logs: {
        [today]: {
          date: today,
          fajr: { fard: true, sunnah: true, jamaah: false },
          dhuhr: { fard: true, sunnah: true, jamaah: true },
          asr: { fard: false, sunnah: false, jamaah: false },
          maghrib: { fard: false, sunnah: false, jamaah: false },
          isha: { fard: false, sunnah: false, jamaah: false },
        },
      },
      qadaRemaining: { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
      quranEntries: [
        { id: 'q1', surah: 'Al-Mulk', ayahRange: '1-30', juz: 29, pagesRead: 4, hifzStatus: 'Strong', date: today },
      ],
      juzCompleted: [1, 29, 30],
      tasbihCount: 33,
      tasbihPreset: 'SubhanAllah (33x)',
      adhkarToday: { morning: true, evening: false, sleep: false, date: today },
      sadaqahLogs: [],
    },
    playlists: [
      {
        id: 'pl_focus',
        name: 'Deep Focus & Late Night Study',
        tracks: [],
      },
    ],
    favoriteTrackIds: [],
    videoBookmarks: [],
    entertainment: {
      offlineLyricsMap: {},
      savedLyricsVault: {},
      offlineAudioTracks: [],
      trackArtworks: {},
    },
    watchlist: [
      { id: 'w1', title: 'Clean Code & Systems Architecture', type: 'Book', status: 'Watching', rating: 5, notes: 'Essential software craft.' },
    ],
    dreamXI: [
      { slot: 'GK', name: 'Alisson' },
      { slot: 'LB', name: 'Hakimi' },
      { slot: 'CB1', name: 'Van Dijk' },
      { slot: 'CB2', name: 'Saliba' },
      { slot: 'RB', name: 'Trent' },
      { slot: 'CM1', name: 'Pedri' },
      { slot: 'CDM', name: 'Rodri' },
      { slot: 'CM2', name: 'Bellingham' },
      { slot: 'LW', name: 'Vinicius Jr' },
      { slot: 'ST', name: 'Mbappe' },
      { slot: 'RW', name: 'Yamal' },
    ],
    trophyIds: [],
    aiMemory: [
      { id: 'mem1', fact: `${fullName} lives in Shashemene, Ethiopia and tracks 8 core school subjects toward 100%.`, category: 'Personal', createdAt: today },
      { id: 'mem2', fact: 'Prioritizes honoring Mother, praying 5 daily Salah on time, and building strong technical mastery.', category: 'Goal', createdAt: today },
    ],
    aiChatHistory: [],
    savedForYouIds: [],
    customQuotes: [],
    lifeQuestions: DEFAULT_LIFE_QUESTIONS,
    finance: {
      monthlyBudgetEtb: 6000,
      wallets: [
        { id: 'w_cash', name: 'Cash Wallet (ETB)', currency: 'ETB', balance: 2450 },
        { id: 'w_cbe', name: 'CBE & Telebirr', currency: 'ETB', balance: 8500 },
        { id: 'w_usd', name: 'Digital USD Reserve', currency: 'USD', balance: 45 },
      ],
      transactions: [
        { id: 'tx1', type: 'income', amount: 6000, currency: 'ETB', category: 'Monthly Allowance / Income', walletId: 'w_cbe', note: 'Monthly budget allocation', date: today },
        { id: 'tx2', type: 'expense', amount: 350, currency: 'ETB', category: 'Books & Study', walletId: 'w_cash', note: 'Exam prep notebooks', date: today },
      ],
      envelopes: [
        { category: 'Books & Study', limitEtb: 1200 },
        { category: 'Mother & Family', limitEtb: 1800 },
        { category: 'Telecom & Data', limitEtb: 600 },
        { category: 'Food & Daily', limitEtb: 1500 },
      ],
      savingsGoals: [
        { id: 'sg1', name: 'Laptop & University Tech Fund', targetEtb: 45000, savedEtb: 14500, deadline: '2027-08-01' },
      ],
      debts: [],
      recurringBills: [
        { id: 'rb1', name: 'Ethio Telecom Monthly Data Package', amountEtb: 450, dayOfMonth: 1 },
      ],
      telecomDataUsedGb: 4.2,
      telecomDataLimitGb: 15,
      sharedExpenses: [],
      cloudConnectors: {
        supabaseUrl: '',
        supabaseAnonKey: '',
        cloudinaryCloudName: '',
        cloudinaryUploadPreset: '',
        customStreamProxyUrl: '',
      },
      autoExtendCloud: {
        enabled: false,
        monthlyCapEtb: 1000,
        spentThisMonthEtb: 0,
        extraGbPurchased: 0,
        paymentMethods: [],
      },
    },
    shadowVault: {
      pinHash: '',
      shameLogs: [],
      passwords: [],
    },
    mirror: {
      manifesto: 'I am building a mind of iron, a heart of mercy, and an unstoppable work ethic. I honor Allah, care for my mother, master my craft, and never break a promise to myself.',
      playbookCodex: [
        'Rule 1: Protect Fajr and morning focus before touching social feeds.',
        'Rule 2: Track every point earned out of possible points in all 8 subjects.',
        'Rule 3: Log every mistake once so I never pay the same price twice.',
      ],
      xp: 420,
      winsGratitude: [
        { id: 'wg1', text: 'Alhamdulillah for health, family, and clear focus today.', date: today },
      ],
      heatmapDates: { [today]: 3 },
      promises: [
        { id: 'pr1', statement: 'Study 90 minutes of deep work daily without phone distractions.', keptCount: 6, brokenCount: 1, active: true },
        { id: 'pr2', statement: 'Pray all 5 daily Salah on time.', keptCount: 12, brokenCount: 1, active: true },
      ],
      timeCapsules: [],
      skills: [
        { id: 'sk1', name: 'Full-Stack TypeScript & Systems', hoursLogged: 14, targetHours: 20 },
        { id: 'sk2', name: 'Calculus & Analytical Problem Solving', hoursLogged: 11, targetHours: 20 },
      ],
      books: [
        { id: 'bk1', title: 'Deep Work', author: 'Cal Newport', pagesRead: 145, totalPages: 296 },
      ],
      vocab: [
        { id: 'v1', en: 'Perseverance', om: 'Obsaa fi cimina', am: 'ጽናት (Ts’inat)' },
        { id: 'v2', en: 'Gratitude', om: 'Galata', am: 'ምስጋና (Misgana)' },
        { id: 'v3', en: 'Wisdom', om: 'Ogummaa', am: 'ጥበብ (T’ibeb)' },
      ],
      iceContacts: [
        { id: 'ice1', name: 'Mother (Primary Family)', relation: 'Mother', phone: '+251 9XX XXX XXX' },
      ],
      vitalDocs: [
        { id: 'vd1', name: 'National / Student ID', docNumber: 'ETH-SHS-2026', expiryDate: '2029-09-01' },
      ],
      motherCareLogs: [
        { id: 'mc1', note: 'Checked household needs & prepared tea.', category: 'Daily Care', date: today },
      ],
      moments: [],
      roadmap: [
        { id: 'rm1', horizon: '30-Day', goal: 'Hit 93%+ across all 8 semester subjects', reverseSteps: 'Daily 2h deep work + weekly mock viva with Spruce + mistake log review.', done: false },
        { id: 'rm2', horizon: '1-Year', goal: 'Top of class & launch flagship software portfolio', reverseSteps: 'Complete 20-hour skill sprints and ship 3 real systems.', done: false },
      ],
      diaryEntries: [],
    },
    whatTheySay: [
      {
        id: 'wts_1',
        personName: 'Mother',
        relationship: 'Mother',
        recordType: 'Spoken Words / Quote',
        content: 'Guard your prayers and keep your word, Harun — Allah opens every door for the one who stays patient and honest.',
        impactTag: 'Inspiring Wisdom',
        reflection: 'Reminder to honor her through consistent excellence, gentleness, and daily Salah.',
        date: today,
        createdAt: new Date().toISOString(),
      },
    ],
    haveToBuy: [
      {
        id: 'htb_1',
        horizon: 'short_term',
        itemName: 'Calculus & Exam Prep Notebooks',
        category: 'Books & Study',
        estimatedCost: 450,
        currency: 'ETB',
        priority: 'Essential Need',
        targetTimeline: 'Within 2 Weeks',
        targetDaysEstimate: 14,
        howToBuyPlan: 'Set aside 225 ETB/week from weekly allowance and compare stationary prices at Shashemene market.',
        savedSoFar: 200,
        purchased: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'htb_2',
        horizon: 'within_months',
        itemName: 'SSD & RAM Upgrade for Study Laptop',
        category: 'Tech & Study',
        estimatedCost: 6500,
        currency: 'ETB',
        priority: 'High Priority',
        targetTimeline: 'In 4 Months',
        targetDaysEstimate: 120,
        howToBuyPlan: 'Save 400 ETB/week + allocate freelance coding mini-project earnings.',
        savedSoFar: 1800,
        purchased: false,
        createdAt: new Date().toISOString(),
      },
    ],
    featuresV6: createDefaultFeaturesV6(today),
    featuresV7: createDefaultFeaturesV7(today),
    featuresV8: createDefaultFeaturesV8(today),
    featuresV9: createDefaultFeaturesV9(),
    featuresV10: createDefaultFeaturesV10(today),
    settings: {
      siteTitle: 'Harun Personal Assistant',
      siteTagline: 'Private Life OS, Voice AI & Executive Manager',
      googleSiteVerification: '',
      logoPreset: 'prism',
      logoMonogram: 'H',
      logoPrimaryColor: '#00F0FF',
      logoSecondaryColor: '#F5B041',
      customLogoDataUrl: '',
      inactivityMinutes: 12,
      tabBlurEnabled: false,
      soundFxEnabled: true,
      performanceMode: 'balanced',
      wallpaperId: 'obsidian-aurora',
      customWallpaperUrl: '',
      wallpaperSpeed: 1,
      wallpaperIntensity: 70,
      wallpaperDim: 25,
      wallpaperBlurPx: 0,
      wallpaperAutoTimeSync: false,
      showStatusIndicators: true,
      aiVibe: 'adaptive',
      spruceVoiceName: '',
      spruceVoiceEngine: 'neural',
      spruceNeuralVoice: 'en-US-AndrewMultilingualNeural',
      spruceOfflinePitch: 0.76,
    },
    security: {
      bannedDevices: [],
    },
  };
}

export function migrateVaultSchema(raw: Partial<VaultData>): VaultData {
  const base = createInitialVault();
  const mergedLyrics = {
    ...(raw.entertainment?.offlineLyricsMap || {}),
    ...(raw.entertainment?.savedLyricsVault || {}),
  };
  const rawFeatures = raw.featuresV6;
  const fallbackFeatures = createDefaultFeaturesV6();
  const rawV7 = raw.featuresV7;
  const defaultV7 = createDefaultFeaturesV7();

  const mergedOrder = Array.isArray(rawV7?.dashboardWidgets?.order)
    ? Array.from(new Set([...rawV7!.dashboardWidgets!.order, ...DEFAULT_DASHBOARD_WIDGET_ORDER]))
    : [...DEFAULT_DASHBOARD_WIDGET_ORDER];
  const mergedVisible = Array.isArray(rawV7?.dashboardWidgets?.visibleIds)
    ? rawV7!.dashboardWidgets!.visibleIds
    : [...DEFAULT_DASHBOARD_WIDGET_ORDER];

  return {
    ...base,
    ...raw,
    schemaVersion: 1,
    ibada: { ...base.ibada, ...(raw.ibada || {}) },
    finance: {
      ...base.finance,
      ...(raw.finance || {}),
      cloudConnectors: (() => {
        const merged = { ...base.finance.cloudConnectors, ...(raw.finance?.cloudConnectors || {}) };
        if (!merged.cloudinaryUploadPreset && merged.cloudinaryCloudName?.trim() === 'v42alfbj') {
          merged.cloudinaryUploadPreset = 'harun_vault';
        }
        return merged;
      })(),
      autoExtendCloud: { ...base.finance.autoExtendCloud, ...(raw.finance?.autoExtendCloud || {}) },
    },
    shadowVault: { ...base.shadowVault, ...(raw.shadowVault || {}) },
    entertainment: {
      offlineLyricsMap: mergedLyrics,
      savedLyricsVault: mergedLyrics,
      offlineAudioTracks: Array.isArray(raw.entertainment?.offlineAudioTracks)
        ? raw.entertainment!.offlineAudioTracks
        : [],
      trackArtworks:
        raw.entertainment?.trackArtworks && typeof raw.entertainment.trackArtworks === 'object'
          ? raw.entertainment.trackArtworks
          : {},
    },
    mirror: { ...base.mirror, ...(raw.mirror || {}) },
    whatTheySay: Array.isArray(raw.whatTheySay) ? raw.whatTheySay : [],
    haveToBuy: Array.isArray(raw.haveToBuy) ? raw.haveToBuy : [],
    featuresV6: {
      dailyNonNegotiables:
        rawFeatures?.dailyNonNegotiables && Array.isArray(rawFeatures.dailyNonNegotiables.items)
          ? rawFeatures.dailyNonNegotiables
          : fallbackFeatures.dailyNonNegotiables,
      mediaBookmarks: Array.isArray(rawFeatures?.mediaBookmarks) ? rawFeatures.mediaBookmarks : [],
      reverseCalcTargetAvg:
        typeof rawFeatures?.reverseCalcTargetAvg === 'number' && Number.isFinite(rawFeatures.reverseCalcTargetAvg)
          ? rawFeatures.reverseCalcTargetAvg
          : 95,
    },
    featuresV7: {
      ...defaultV7,
      ...(rawV7 || {}),
      notificationState: {
        ...defaultV7.notificationState,
        ...(rawV7?.notificationState || {}),
        readIds: Array.isArray(rawV7?.notificationState?.readIds) ? rawV7!.notificationState!.readIds : [],
        snoozedUntil: rawV7?.notificationState?.snoozedUntil || {},
      },
      dashboardWidgets: {
        ...defaultV7.dashboardWidgets,
        ...(rawV7?.dashboardWidgets || {}),
        order: mergedOrder,
        visibleIds: mergedVisible,
        minimumViableChecks: rawV7?.dashboardWidgets?.minimumViableChecks || {},
      },
      goldenHourLogs: rawV7?.goldenHourLogs || {},
      peerBenchmarks: Array.isArray(rawV7?.peerBenchmarks) ? rawV7!.peerBenchmarks : [],
      wisdomRules: Array.isArray(rawV7?.wisdomRules) ? rawV7!.wisdomRules : defaultV7.wisdomRules,
      feynmanSessions: Array.isArray(rawV7?.feynmanSessions) ? rawV7!.feynmanSessions : [],
      distractionLogs: Array.isArray(rawV7?.distractionLogs) ? rawV7!.distractionLogs : [],
      trustedCircle: Array.isArray(rawV7?.trustedCircle) ? rawV7!.trustedCircle : [],
      upcomingExams: Array.isArray(rawV7?.upcomingExams) ? rawV7!.upcomingExams : [],
      sideHustles: Array.isArray(rawV7?.sideHustles) ? rawV7!.sideHustles : [],
      weeklyDigests: Array.isArray(rawV7?.weeklyDigests) ? rawV7!.weeklyDigests : [],
    },
    featuresV8: (() => {
      const defV8 = createDefaultFeaturesV8();
      const rawV8 = raw.featuresV8;
      if (!rawV8) return defV8;
      return {
        ...defV8,
        ...rawV8,
        iceMedical: { ...defV8.iceMedical, ...(rawV8.iceMedical || {}) },
        bookMeta: rawV8.bookMeta && typeof rawV8.bookMeta === 'object' ? { ...defV8.bookMeta, ...rawV8.bookMeta } : defV8.bookMeta,
        familyContacts: Array.isArray(rawV8.familyContacts) ? rawV8.familyContacts : defV8.familyContacts,
        lawsOfWisdom: Array.isArray(rawV8.lawsOfWisdom) ? rawV8.lawsOfWisdom : defV8.lawsOfWisdom,
        groupSplits: Array.isArray(rawV8.groupSplits) ? rawV8.groupSplits : [],
        challenges: Array.isArray(rawV8.challenges) ? rawV8.challenges : defV8.challenges,
        decisions: Array.isArray(rawV8.decisions) ? rawV8.decisions : [],
        skillTree: Array.isArray(rawV8.skillTree) && rawV8.skillTree.length > 0 ? rawV8.skillTree : defV8.skillTree,
        brainDumps: Array.isArray(rawV8.brainDumps) ? rawV8.brainDumps : [],
        examSimulator: { ...defV8.examSimulator, ...(rawV8.examSimulator || {}) },
        lastCelebratedRankLevel:
          typeof rawV8.lastCelebratedRankLevel === 'number' && Number.isFinite(rawV8.lastCelebratedRankLevel)
            ? rawV8.lastCelebratedRankLevel
            : 1,
      };
    })(),
    featuresV9: (() => {
      const defV9 = createDefaultFeaturesV9();
      const rawV9 = raw.featuresV9;
      if (!rawV9) return defV9;
      return {
        pinnedWidgets: Array.isArray(rawV9.pinnedWidgets) ? rawV9.pinnedWidgets : defV9.pinnedWidgets,
        customBrandProducts: Array.isArray(rawV9.customBrandProducts) ? rawV9.customBrandProducts : [],
      };
    })(),
    featuresV10: (() => {
      const defV10 = createDefaultFeaturesV10();
      const rawV10 = raw.featuresV10;
      if (!rawV10) return defV10;
      return {
        digitalWallet: {
          lockPinHash: rawV10.digitalWallet?.lockPinHash || defV10.digitalWallet.lockPinHash,
          cards: Array.isArray(rawV10.digitalWallet?.cards) ? rawV10.digitalWallet.cards : [],
          passwords: Array.isArray(rawV10.digitalWallet?.passwords) ? rawV10.digitalWallet.passwords : [],
          faydaId: { ...defV10.digitalWallet.faydaId, ...(rawV10.digitalWallet?.faydaId || {}) },
        },
        resultsStore: Array.isArray(rawV10.resultsStore) ? rawV10.resultsStore : [],
        secretStore: {
          lockPinHash: rawV10.secretStore?.lockPinHash || defV10.secretStore.lockPinHash,
          mediaItems: Array.isArray(rawV10.secretStore?.mediaItems) ? rawV10.secretStore.mediaItems : [],
          secretNotes: Array.isArray(rawV10.secretStore?.secretNotes) ? rawV10.secretStore.secretNotes : [],
        },
        feelingsStore: Array.isArray(rawV10.feelingsStore) ? rawV10.feelingsStore : [],
        lifePatternRadar: { ...defV10.lifePatternRadar, ...(rawV10.lifePatternRadar || {}) },
        digitalLegacy: {
          ...defV10.digitalLegacy,
          ...(rawV10.digitalLegacy || {}),
          selectedPasswordIds: Array.isArray(rawV10.digitalLegacy?.selectedPasswordIds)
            ? rawV10.digitalLegacy.selectedPasswordIds
            : [],
        },
      };
    })(),
    settings: { ...base.settings, ...(raw.settings || {}) },
    security: {
      bannedDevices: Array.isArray(raw.security?.bannedDevices) ? raw.security.bannedDevices : [],
      ...(raw.security?.vaultRoleBinding &&
      typeof raw.security.vaultRoleBinding.accountId === 'string' &&
      (raw.security.vaultRoleBinding.role === 'owner' || raw.security.vaultRoleBinding.role === 'member')
        ? { vaultRoleBinding: raw.security.vaultRoleBinding }
        : {}),
    },
  };
}

export function createDefaultFeaturesV10(todayStr = new Date().toISOString().slice(0, 10)): FeaturesV10State {
  return {
    digitalWallet: {
      cards: [],
      passwords: [],
      faydaId: {
        fan16: '',
        fin12: '',
        fullName: 'Harun',
        dateOfBirth: '',
        phone: '',
        issueDate: '',
        expiryDate: '',
        updatedAt: todayStr,
      },
    },
    resultsStore: [],
    secretStore: {
      mediaItems: [],
      secretNotes: [],
    },
    feelingsStore: [],
    lifePatternRadar: {},
    digitalLegacy: {
      recipientName: '',
      recipientRelation: 'Mother',
      recipientContact: '',
      inactivityDays: 60,
      lastHeartbeatAt: new Date().toISOString(),
      allowIceContacts: true,
      allowVitalDocs: true,
      allowSelectedPasswords: false,
      selectedPasswordIds: [],
      emergencyMessage:
        'If I am unreachable for the configured period, please care for my family, settle any obligations listed in ICE notes, and preserve only my vital practical records.',
    },
  };
}
