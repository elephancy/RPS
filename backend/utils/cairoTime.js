const CAIRO_TIMEZONE = 'Africa/Cairo';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const hourFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CAIRO_TIMEZONE,
  hour: '2-digit',
  hour12: false,
});

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function getCairoDateKey(date = new Date()) {
  const input = date instanceof Date ? date : new Date(date);
  return dateFormatter.format(input);
}

function getPreviousCairoDateKey(dateKey = getCairoDateKey()) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  const utc = new Date(Date.UTC(year, (month || 1) - 1, day || 1, 12, 0, 0));
  utc.setUTCDate(utc.getUTCDate() - 1);
  return utc.toISOString().slice(0, 10);
}

function getNextCairoDateKey(dateKey = getCairoDateKey()) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  const utc = new Date(Date.UTC(year, (month || 1) - 1, day || 1, 12, 0, 0));
  utc.setUTCDate(utc.getUTCDate() + 1);
  return utc.toISOString().slice(0, 10);
}

function getCairoHour(date = new Date()) {
  const input = date instanceof Date ? date : new Date(date);
  const raw = Number(hourFormatter.format(input));
  return raw === 24 ? 0 : raw;
}

function getCairoParts(date = new Date()) {
  const input = date instanceof Date ? date : new Date(date);
  const parts = {};
  for (const part of partsFormatter.formatToParts(input)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour === 24 ? 0 : parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

function getNextCairoMidnightISO(date = new Date()) {
  const input = date instanceof Date ? date : new Date(date);
  const currentKey = getCairoDateKey(input);
  // Step forward in coarse then fine increments to handle Cairo DST transitions accurately.
  let probe = input.getTime() + 60 * 1000;
  const maxProbe = input.getTime() + 26 * 60 * 60 * 1000;
  while (probe < maxProbe && getCairoDateKey(new Date(probe)) === currentKey) {
    probe += 15 * 60 * 1000;
  }
  let lo = Math.max(input.getTime(), probe - 15 * 60 * 1000);
  let hi = probe;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (getCairoDateKey(new Date(mid)) === currentKey) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return new Date(hi).toISOString();
}

module.exports = {
  CAIRO_TIMEZONE,
  getCairoDateKey,
  getPreviousCairoDateKey,
  getNextCairoDateKey,
  getCairoHour,
  getCairoParts,
  getNextCairoMidnightISO,
};
