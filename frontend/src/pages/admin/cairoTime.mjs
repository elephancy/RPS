const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function cairoDateKey(now = Date.now()) {
  return dateFormatter.format(now);
}

export function nextCairoMidnight(now = Date.now()) {
  const timestamp = new Date(now).getTime();
  const dateKey = cairoDateKey(timestamp);
  // Search for the next date boundary so Cairo daylight-saving changes are included.
  let start = timestamp;
  let end = timestamp + 26 * 60 * 60 * 1000;
  while (end - start > 1) {
    const midpoint = Math.floor((start + end) / 2);
    if (cairoDateKey(midpoint) === dateKey) start = midpoint;
    else end = midpoint;
  }
  return end;
}
