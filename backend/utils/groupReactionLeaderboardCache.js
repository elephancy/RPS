const { getCairoDateKey } = require('./cairoTime');

const TTL_MS = 10_000;
let leaderboardCache;

function invalidateLeaderboard() {
  leaderboardCache = undefined;
}

async function getCachedLeaderboard(load) {
  let entry;
  let response;
  do {
    const now = new Date();
    const dateKey = getCairoDateKey(now);
    if (leaderboardCache?.dateKey !== dateKey || leaderboardCache.expiresAt <= now.getTime()) {
      const pending = { dateKey, expiresAt: Infinity };
      pending.response = load(now, dateKey).then(payload => {
        pending.expiresAt = Date.now() + TTL_MS;
        return payload;
      }).catch(error => {
        if (leaderboardCache === pending) invalidateLeaderboard();
        throw error;
      });
      leaderboardCache = pending;
    }
    entry = leaderboardCache;
    response = await entry.response;
  } while (leaderboardCache !== entry || getCairoDateKey() !== entry.dateKey);
  return response;
}

module.exports = { getCachedLeaderboard, invalidateLeaderboard };
