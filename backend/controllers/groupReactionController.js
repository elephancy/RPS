const crypto = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Log = require('../models/Log');
const GroupReactionParticipant = require('../models/GroupReactionParticipant');
const GroupReactionConfig = require('../models/GroupReactionConfig');
const GroupReactionPayout = require('../models/GroupReactionPayout');
const marketAssets = require('../config/marketAssets');
const { CAIRO_TIMEZONE, getCairoDateKey, getNextCairoMidnightISO } = require('../utils/cairoTime');
const { getVisibleParticipants, isDateKey, rankParticipants, settleCairoDay } = require('../jobs/groupReactionPayoutJob');
const { getCachedLeaderboard, invalidateLeaderboard } = require('../utils/groupReactionLeaderboardCache');

const participantKeyPattern = /^(?:[a-f\d]{16}|[a-f\d]{32}|[a-f\d]{64})$/;
const topMessageFields = ['topMessagesToday', 'topMessagesAllTime'];
const memberSlugs = marketAssets.filter(asset => asset.category === 'rps-member').map(asset => asset.linkedTo);
const demoParticipants = [
  ['safwat', 'Safwat', 86, 1542],
  ['effat', 'Effat', 72, 1314],
  ['feel', 'Feel', 69, 1681],
  ['yehia', 'Yehia', 54, 991],
  ['tofy', 'Tofy', 45, 816],
  ['mohanad', 'Mohanad', 34, 702],
  ['nour', 'Nour', 28, 601],
  ['hamed', 'Hamed', 19, 463],
];

function verifyIngestSignature({ secret, timestamp, rawBody, signature, nowMs = Date.now() }) {
  if (typeof secret !== 'string' || !secret.trim()) return false;
  if ((typeof timestamp !== 'string' && !Number.isSafeInteger(timestamp)) || !/^\d+$/.test(String(timestamp))) return false;
  if (!Number.isFinite(nowMs) || Math.abs(nowMs / 1000 - Number(timestamp)) > 300) return false;
  if (typeof signature !== 'string' || !/^sha256=[a-f\d]{64}$/i.test(signature)) return false;
  if (typeof rawBody !== 'string' && !Buffer.isBuffer(rawBody)) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'));
}

function validIngestPayload(body) {
  if (!body || !isDateKey(body.dateKey) || typeof body.generatedAt !== 'string'
    || !Number.isFinite(Date.parse(body.generatedAt)) || Date.parse(body.generatedAt) > Date.now() + 300000
    || !Array.isArray(body.participants)) return false;
  for (const field of topMessageFields) {
    const messages = body[field];
    if (messages === undefined) continue;
    if (!Array.isArray(messages) || messages.length > 10 || !messages.every(message => (
      message && typeof message.authorKey === 'string' && participantKeyPattern.test(message.authorKey)
      && typeof message.snippet === 'string' && message.snippet.length >= 1 && message.snippet.length <= 48
      && Number.isSafeInteger(message.reacts) && message.reacts >= 1
      && (message.dateKey === undefined || message.dateKey === '' || isDateKey(message.dateKey))
    ))) return false;
  }
  const keys = new Set();
  for (const p of body.participants) {
    if (!p || typeof p.participantKey !== 'string' || !participantKeyPattern.test(p.participantKey)
      || (p.pushNameHint !== undefined && typeof p.pushNameHint !== 'string')
      || !Number.isSafeInteger(p.todayReacts) || p.todayReacts < 0
      || !Number.isSafeInteger(p.allTimeReacts) || p.allTimeReacts < p.todayReacts
      || keys.has(p.participantKey)) return false;
    keys.add(p.participantKey);
  }
  return true;
}

function safeSnippet(value) {
  return value
    .replace(/[\p{L}\p{N}_.:+-]+@(?:s\.whatsapp\.net|lid|c\.us|g\.us|broadcast|newsletter)\b/giu, '')
    .replace(/\+?\(?\p{Nd}(?:[\s()+.-]*\p{Nd}){6,}\)?/gu, '')
    .trim().slice(0, 48);
}

function safeName(value) {
  const name = value?.trim().slice(0, 120) || '';
  // WhatsApp sometimes supplies a phone number or JID when a display name is unavailable.
  if (/@(?:s\.whatsapp\.net|lid|c\.us)\b/i.test(name) || /\p{Nd}(?:[\s()+.-]*\p{Nd}){6}/u.test(name)) return '';
  return name;
}

async function withIngestTransaction(work) {
  await Promise.all([GroupReactionParticipant.init(), GroupReactionConfig.init()]);
  try {
    return await mongoose.connection.transaction(work);
  } catch (error) {
    if (error.code !== 11000) throw error;
    return mongoose.connection.transaction(work);
  }
}

async function updateSnapshots({ dateKey, generatedAt, participants, topMessagesToday, topMessagesAllTime }, session, demoSlugs = new Map()) {
  const snapshotAt = new Date(generatedAt);
  const receivedAt = new Date();
  const existing = await GroupReactionParticipant.find({ participantKey: { $in: participants.map(p => p.participantKey) } })
    .select('participantKey todayDateKey +dailySnapshotTimes +latestSnapshotAt').session(session);
  const byKey = new Map(existing.map(participant => [participant.participantKey, participant]));
  const operations = [];
  for (const participant of participants) {
    const { participantKey, todayReacts, allTimeReacts } = participant;
    const previous = byKey.get(participantKey);
    const lastDailySnapshot = previous?.dailySnapshotTimes?.get(dateKey);
    if (lastDailySnapshot && lastDailySnapshot >= snapshotAt) continue;

    const fields = {
      [`dailyTotals.${dateKey}`]: todayReacts,
      [`dailySnapshotTimes.${dateKey}`]: snapshotAt,
      lastSeenAt: receivedAt,
    };
    if (!previous || previous.todayDateKey <= dateKey) Object.assign(fields, { todayDateKey: dateKey, todayReacts });
    if (!previous?.latestSnapshotAt || previous.latestSnapshotAt <= snapshotAt) {
      Object.assign(fields, { allTimeReacts, latestSnapshotAt: snapshotAt });
      const pushNameHint = safeName(participant.pushNameHint);
      if (pushNameHint) fields.pushNameHint = pushNameHint;
    }
    const update = { $set: fields };
    if (demoSlugs.has(participantKey)) update.$setOnInsert = { linkedMemberSlug: demoSlugs.get(participantKey) };
    operations.push({ updateOne: { filter: { participantKey }, update, upsert: true } });
  }
  if (operations.length) await GroupReactionParticipant.bulkWrite(operations, { session });
  const configFilter = { key: 'default' };
  const update = { $max: { lastIngestedAt: receivedAt, lastIngestDateKey: dateKey, latestSnapshotAt: snapshotAt } };
  if (topMessagesToday !== undefined || topMessagesAllTime !== undefined) {
    const current = await GroupReactionConfig.findOne(configFilter).select('lastIngestDateKey +latestSnapshotAt').session(session);
    if ((!current?.lastIngestDateKey || current.lastIngestDateKey <= dateKey)
      && (!current?.latestSnapshotAt || current.latestSnapshotAt < snapshotAt)) {
      const sanitize = messages => messages.map(({ authorKey, snippet, reacts, dateKey = '' }) => ({
        authorKey, snippet: safeSnippet(snippet), reacts, dateKey,
      })).filter(message => message.snippet);
      update.$set = {};
      if (topMessagesToday !== undefined) {
        update.$set.topMessagesToday = sanitize(topMessagesToday);
        update.$set.topMessagesTodayDateKey = dateKey;
      }
      if (topMessagesAllTime !== undefined) update.$set.topMessagesAllTime = sanitize(topMessagesAllTime);
    }
  }
  await GroupReactionConfig.updateOne(configFilter, update, { upsert: true, session });
  return { dateKey, participantsIngested: operations.length };
}

async function ingest(req, res) {
  const secret = process.env.REACT_INGEST_SECRET;
  if (!secret?.trim()) return res.status(503).json({ message: 'Reaction ingest is unavailable' });
  if (!verifyIngestSignature({
    secret,
    timestamp: req.get('x-ingest-timestamp'),
    rawBody: req.rawBody || JSON.stringify(req.body),
    signature: req.get('x-ingest-signature'),
  })) return res.status(401).json({ message: 'Invalid ingest signature or timestamp' });

  let body = req.body;
  if (Buffer.isBuffer(body)) {
    try {
      body = JSON.parse(body.toString('utf8'));
    } catch {
      return res.status(400).json({ message: 'Invalid reaction snapshot' });
    }
  }
  if (!validIngestPayload(body)) return res.status(400).json({ message: 'Invalid reaction snapshot' });
  const result = await withIngestTransaction(session => updateSnapshots(body, session));
  invalidateLeaderboard();
  res.json(result);
}

async function buildLeaderboard(now, dateKey) {
  const [config, payout, participants] = await Promise.all([
    GroupReactionConfig.getDefault(),
    GroupReactionPayout.findOne().select('dateKey settledAt tiePolicy totalAwarded winners').sort({ dateKey: -1 }).lean(),
    getVisibleParticipants(dateKey),
  ]);
  const allTimeRanks = new Map(rankParticipants(participants, 'allTimeReacts')
    .map(({ participant, rank }) => [participant.participantKey, rank]));
  const entries = rankParticipants(participants, 'todayReacts').map(({ participant, rank }) => ({
    ...participant,
    rankToday: rank,
    rankAllTime: allTimeRanks.get(participant.participantKey),
  }));
  const yesterdayPayout = payout && {
    ...payout,
    winners: payout.winners.filter(winner => allTimeRanks.has(winner.participantKey)),
  };
  // The snapshot date tracks when reactions happened. A message can have been sent on an earlier day.
  const todayMessages = config.topMessagesTodayDateKey === dateKey ? config.topMessagesToday || [] : [];
  const allTimeMessages = config.topMessagesAllTime || [];
  const visibleByKey = new Map(participants.map(participant => [participant.participantKey, participant]));
  const unmappedKeys = [...new Set([...todayMessages, ...allTimeMessages]
    .map(({ authorKey }) => authorKey).filter(key => !visibleByKey.has(key)))];
  const hidden = unmappedKeys.length ? await GroupReactionParticipant.find({
    participantKey: { $in: unmappedKeys }, visible: false,
  }).select('participantKey').lean() : [];
  const hiddenKeys = new Set(hidden.map(({ participantKey }) => participantKey));
  const fallbackNames = new Map(unmappedKeys.filter(key => !hiddenKeys.has(key))
    .map((key, index) => [key, `Member #${participants.length + index + 1}`]));
  const resolveMessages = messages => messages.filter(({ authorKey }) => !hiddenKeys.has(authorKey))
    .map(({ authorKey, snippet, reacts, dateKey }) => {
      const member = visibleByKey.get(authorKey);
      return {
        authorKey,
        displayName: member?.displayName || fallbackNames.get(authorKey),
        linkedUsername: member?.linkedUsername || '',
        profileImage: member?.profileImage || null,
        snippet,
        reacts,
        dateKey,
      };
    });
  return {
    dateKey,
    timezone: CAIRO_TIMEZONE,
    lastIngestedAt: config.lastIngestedAt,
    nextResetAt: getNextCairoMidnightISO(now),
    dailyPrizes: config.dailyPrizes,
    tiePolicy: config.tiePolicy,
    yesterdayPayout,
    entries,
    topMessagesToday: resolveMessages(todayMessages),
    topMessagesAllTime: resolveMessages(allTimeMessages),
  };
}

async function leaderboard(_req, res) {
  res.set('Cache-Control', 'no-store');
  res.json(await getCachedLeaderboard(buildLeaderboard));
}

async function adminState(_req, res) {
  const [config, participants, recentPayouts, users] = await Promise.all([
    GroupReactionConfig.getDefault(),
    GroupReactionParticipant.find().sort({ allTimeReacts: -1, participantKey: 1 }),
    GroupReactionPayout.find().sort({ dateKey: -1 }).limit(14),
    User.find({ isBot: { $ne: true }, status: 'active' }).select('_id username').sort({ username: 1 }),
  ]);
  res.json({ config, participants, recentPayouts, users, memberSlugs });
}

async function updateParticipant(req, res) {
  const { displayName, linkedUserId, linkedMemberSlug, visible } = req.body || {};
  if ((displayName !== undefined && (typeof displayName !== 'string' || displayName.length > 120 || safeName(displayName) !== displayName.trim()))
    || (linkedUserId !== undefined && linkedUserId !== null && (typeof linkedUserId !== 'string' || !mongoose.isObjectIdOrHexString(linkedUserId)))
    || (linkedMemberSlug !== undefined && linkedMemberSlug !== '' && !memberSlugs.includes(linkedMemberSlug))
    || (visible !== undefined && typeof visible !== 'boolean')) {
    return res.status(400).json({ message: 'Invalid participant settings' });
  }
  const fields = { displayName: displayName?.trim(), linkedUserId, linkedMemberSlug, visible };
  const changes = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  if (!Object.keys(changes).length) return res.status(400).json({ message: 'No participant settings supplied' });

  const result = await mongoose.connection.transaction(async session => {
    if (linkedUserId && !(await User.exists({ _id: linkedUserId }).session(session))) return { invalidUser: true };
    const participant = await GroupReactionParticipant.findOneAndUpdate(
      { participantKey: req.params.participantKey }, { $set: changes },
      { returnDocument: 'after', runValidators: true, session },
    );
    if (participant) {
      await Log.create([{
        admin: req.user._id,
        action: 'Update group reaction participant',
        details: `${participant.participantKey}: ${JSON.stringify(changes)}`,
      }], { session });
    }
    return { participant };
  });
  if (result.invalidUser) return res.status(400).json({ message: 'Linked user does not exist' });
  if (!result.participant) return res.status(404).json({ message: 'Participant not found' });
  invalidateLeaderboard();
  res.json({ participant: result.participant });
}

async function deleteParticipant(req, res) {
  const { participantKey } = req.params;
  const deleted = await mongoose.connection.transaction(async session => {
    const participant = await GroupReactionParticipant.findOneAndDelete({ participantKey }, { session });
    if (!participant) return false;
    await GroupReactionConfig.updateOne({ key: 'default' }, {
      $pull: { topMessagesToday: { authorKey: participantKey }, topMessagesAllTime: { authorKey: participantKey } },
    }, { session });
    await Log.create([{
      admin: req.user._id,
      action: 'Delete group reaction participant',
      details: participantKey,
    }], { session });
    return true;
  });
  if (!deleted) return res.status(404).json({ message: 'Participant not found' });
  invalidateLeaderboard();
  res.json({ deleted: true, participantKey });
}

async function updateConfig(req, res) {
  const { dailyPrizes, tiePolicy, stockMomentumEnabled, autoDailyBetsEnabled } = req.body || {};
  if ((dailyPrizes !== undefined && (!Array.isArray(dailyPrizes) || dailyPrizes.length < 1 || dailyPrizes.length > 5
    || dailyPrizes.some(prize => !Number.isInteger(prize) || prize < 0 || prize > 100000)))
    || (tiePolicy !== undefined && !['split', 'full'].includes(tiePolicy))
    || (stockMomentumEnabled !== undefined && typeof stockMomentumEnabled !== 'boolean')
    || (autoDailyBetsEnabled !== undefined && typeof autoDailyBetsEnabled !== 'boolean')) {
    return res.status(400).json({ message: 'Invalid group reaction config' });
  }
  const settings = { dailyPrizes, tiePolicy, stockMomentumEnabled, autoDailyBetsEnabled };
  const changes = Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined));
  if (!Object.keys(changes).length) return res.status(400).json({ message: 'No config settings supplied' });
  const config = await withIngestTransaction(session => GroupReactionConfig.findOneAndUpdate(
    { key: 'default' }, { $set: changes }, { returnDocument: 'after', upsert: true, runValidators: true, session },
  ));
  invalidateLeaderboard();
  res.json({ config });
}

function applySimulatedReaction(state, { msgId, reactorKey, emoji }) {
  const key = JSON.stringify([msgId, reactorKey]);
  if (!emoji) return state.delete(key) ? -1 : 0;
  const delta = state.has(key) ? 0 : 1;
  state.set(key, emoji);
  return delta;
}

function simulateSpamToggles() {
  const state = new Map();
  const event = { msgId: 'message', reactorKey: 'sim-reactor' };
  let netDelta = applySimulatedReaction(state, { ...event, emoji: '👍' });
  for (let toggle = 0; toggle < 250; toggle++) {
    netDelta += applySimulatedReaction(state, { ...event, emoji: toggle % 2 ? '👍' : '' });
  }
  for (const emoji of ['❤️', '👏', '😂', '🎉', '😮', '🔥', '💯', '🙌', '👀', '👍']) {
    netDelta += applySimulatedReaction(state, { ...event, emoji });
  }
  const passed = netDelta === 1 && state.size === 1
    && netDelta + applySimulatedReaction(state, { ...event, emoji: '' }) === 0 && state.size === 0;
  return { togglesSimulated: 250, netDelta, passed };
}

async function seedDemo(dateKey) {
  const participants = demoParticipants.map(([slug, pushNameHint, todayReacts, allTimeReacts]) => ({
    participantKey: `sim-${slug}`, pushNameHint, todayReacts, allTimeReacts,
  }));
  const slugs = new Map(demoParticipants.map(([slug]) => [`sim-${slug}`, slug]));
  return withIngestTransaction(session => updateSnapshots({ dateKey, generatedAt: new Date(), participants }, session, slugs));
}

async function simulateBurst(dateKey) {
  return withIngestTransaction(async session => {
    const active = await getVisibleParticipants(dateKey, session);
    if (!active.length) return { dateKey, participantsIngested: 0, reactionsSimulated: 0 };
    const state = new Map();
    const changed = new Map();
    const reactionsSimulated = crypto.randomInt(15, 41);
    const start = crypto.randomInt(active.length);
    for (let index = 0; index < reactionsSimulated; index++) {
      const participant = active[(start + index) % active.length];
      const delta = applySimulatedReaction(state, { msgId: `message-${index}`, reactorKey: 'sim-reactor', emoji: '👍' });
      const snapshot = changed.get(participant.participantKey) || { ...participant };
      snapshot.todayReacts += delta;
      snapshot.allTimeReacts += delta;
      changed.set(snapshot.participantKey, snapshot);
    }
    const result = await updateSnapshots({ dateKey, generatedAt: new Date(), participants: [...changed.values()] }, session);
    return { ...result, reactionsSimulated };
  });
}

async function simulate(req, res) {
  const { mode, dateKey = getCairoDateKey(), force } = req.body || {};
  if (!isDateKey(dateKey)) return res.status(400).json({ message: 'Invalid Cairo date key' });
  let result;
  switch (mode) {
    case 'seed-demo': result = await seedDemo(dateKey); break;
    case 'burst': result = await simulateBurst(dateKey); break;
    case 'spam-toggle-check': result = simulateSpamToggles(); break;
    case 'settle-day': result = await settleCairoDay(dateKey, { force: Boolean(force) }); break;
    default: return res.status(400).json({ message: 'Invalid simulation mode' });
  }
  invalidateLeaderboard();
  res.json(result);
}

module.exports = {
  ingest,
  leaderboard,
  adminState,
  updateParticipant,
  deleteParticipant,
  updateConfig,
  simulate,
  verifyIngestSignature,
  applySimulatedReaction,
  simulateSpamToggles,
};
