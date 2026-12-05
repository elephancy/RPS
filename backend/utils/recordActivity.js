const ActivityFeed = require('../models/ActivityFeed');

async function recordActivity({
  type,
  actor = '',
  isBot = false,
  title,
  detail = '',
  amount = 0,
  multiplier = null,
}) {
  if (!type || !title) return null;
  try {
    return await ActivityFeed.create({
      type,
      actor,
      isBot: Boolean(isBot),
      title,
      detail,
      amount: Math.round(Number(amount) || 0),
      multiplier: multiplier == null ? null : Number(multiplier),
    });
  } catch (err) {
    console.warn('recordActivity skipped:', err.message);
    return null;
  }
}

module.exports = recordActivity;
