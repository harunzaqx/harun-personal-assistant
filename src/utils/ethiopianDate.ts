// Ethiopian 13-Month Calendar Converter & Shashemene (EAT UTC+3) Prayer Times Calculator

export const ETHIOPIAN_MONTHS = [
  'Meskerem (መስከረም)',
  'Tikimt (ጥቅምት)',
  'Hidar (ኅዳር)',
  'Tahsas (ታኅሣሥ)',
  'Tir (ጥር)',
  'Yekatit (የካቲት)',
  'Megabit (መጋቢት)',
  'Miazia (ሚያዝያ)',
  'Ginbot (ግንቦት)',
  'Sene (ሰኔ)',
  'Hamle (ሐምሌ)',
  'Nehase (ነሐሴ)',
  'Pagume (ጳጉሜን)',
];

function gregorianToJDN(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return { year, month, day };
}

const ETHIOPIC_EPOCH = 1724221; // JDN of Meskerem 1, Year 1

export function toEthiopianDate(date: Date): {
  year: number;
  month: number;
  day: number;
  monthName: string;
  formatted: string;
} {
  const jdn = gregorianToJDN(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const r = (jdn - ETHIOPIC_EPOCH) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year = 4 * Math.floor((jdn - ETHIOPIC_EPOCH) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  const monthName = ETHIOPIAN_MONTHS[month - 1] || ETHIOPIAN_MONTHS[12];
  return {
    year,
    month,
    day,
    monthName,
    formatted: `${monthName.split(' ')[0]} ${day}, ${year} E.C.`,
  };
}

export function ethiopianToGregorian(year: number, month: number, day: number): Date {
  const jdn = ETHIOPIC_EPOCH + 365 * (year - 1) + Math.floor(year / 4) + 30 * (month - 1) + (day - 1);
  const g = jdnToGregorian(jdn);
  return new Date(g.year, g.month - 1, g.day);
}

// Solar Astronomical Prayer Time Engine for Shashemene, Ethiopia (7.2000° N, 38.6000° E, UTC+3)
export interface PrayerTimeEntry {
  name: 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';
  time24: string;
  minutesFromMidnight: number;
}

function deg2rad(d: number): number {
  return (d * Math.PI) / 180;
}

function rad2deg(r: number): number {
  return (r * 180) / Math.PI;
}

function formatMinutesTo24(totalMinutes: number): { time24: string; minutesFromMidnight: number } {
  const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return { time24: `${hh}:${mm}`, minutesFromMidnight: clamped };
}

export function getShashemenePrayerTimes(date: Date = new Date()): PrayerTimeEntry[] {
  const lat = 7.2;
  const lng = 38.6;
  const tz = 3; // EAT UTC+3

  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24));

  // Solar declination & equation of time
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const solarNoonMin = 720 - 4 * lng - eqTime + tz * 60;

  const hourAngleForElevation = (angleDeg: number): number => {
    const cosH =
      (Math.sin(deg2rad(angleDeg)) - Math.sin(deg2rad(lat)) * Math.sin(decl)) /
      (Math.cos(deg2rad(lat)) * Math.cos(decl));
    const safeCos = Math.max(-1, Math.min(1, cosH));
    return (rad2deg(Math.acos(safeCos)) * 4);
  };

  const fajrOffset = hourAngleForElevation(-18); // MWL 18 deg
  const sunsetOffset = hourAngleForElevation(-0.833);
  const ishaOffset = hourAngleForElevation(-17);

  // Asr (Shafi'i shadow factor = 1)
  const asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(deg2rad(lat) - decl))));
  const asrOffset = hourAngleForElevation(rad2deg(asrAlt));

  const fajr = formatMinutesTo24(solarNoonMin - fajrOffset);
  const dhuhr = formatMinutesTo24(solarNoonMin + 2);
  const asr = formatMinutesTo24(solarNoonMin + asrOffset);
  const maghrib = formatMinutesTo24(solarNoonMin + sunsetOffset);
  const isha = formatMinutesTo24(solarNoonMin + ishaOffset);

  return [
    { name: 'Fajr', ...fajr },
    { name: 'Dhuhr', ...dhuhr },
    { name: 'Asr', ...asr },
    { name: 'Maghrib', ...maghrib },
    { name: 'Isha', ...isha },
  ];
}

export function getNextPrayerCountdown(now: Date = new Date()): {
  next: PrayerTimeEntry;
  minutesUntil: number;
  formattedCountdown: string;
} {
  const times = getShashemenePrayerTimes(now);
  const curMin = now.getHours() * 60 + now.getMinutes();
  let next = times.find((t) => t.minutesFromMidnight > curMin);
  let minutesUntil = 0;
  if (next) {
    minutesUntil = next.minutesFromMidnight - curMin;
  } else {
    next = times[0];
    minutesUntil = 1440 - curMin + next.minutesFromMidnight;
  }
  const h = Math.floor(minutesUntil / 60);
  const m = minutesUntil % 60;
  return {
    next,
    minutesUntil,
    formattedCountdown: h > 0 ? `${h}h ${m}m` : `${m}m`,
  };
}
