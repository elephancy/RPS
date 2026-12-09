const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');
const {
  applySimulatedReaction,
  deleteParticipant,
  ingest,
  leaderboard,
  simulateSpamToggles,
  verifyIngestSignature,
} = require('../controllers/groupReactionController');
const { computeDailyPayouts, getDailyBetEndTime, getVisibleParticipants, settleCairoDay } = require('../jobs/groupReactionPayoutJob');
const { deriveParticipantKey, normalizePhoneToCanonicalJID, parseMappingText } = require('../scripts/seedReactionDisplayNames');
const ActivityFeed = require('../models/ActivityFeed');
const Bet = require('../models/Bet');
const GroupReactionConfig = require('../models/GroupReactionConfig');
const GroupReactionParticipant = require('../models/GroupReactionParticipant');
const GroupReactionPayout = require('../models/GroupReactionPayout');
const Log = require('../models/Log');
const User = require('../models/User');
const router = require('../routes/groupReactions');
const { getCairoDateKey, getNextCairoDateKey } = require('../utils/cairoTime');

const secret = 'test-secret';
const nowMs = Date.parse('2026-12-04T12:00:00Z');
const rawBody = '{\n  "dateKey": "2026-12-04", "displayName": "مهند"\n}';

function sign(timestamp, body) {
  return `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

const timestamp = String(nowMs / 1000);
const signed = { secret, timestamp, rawBody, signature: sign(timestamp, rawBody), nowMs };

test('verifies HMACs over the original UTF-8 bytes', () => {
  assert.equal(verifyIngestSignature(signed), true);
  assert.equal(verifyIngestSignature({ ...signed, rawBody: Buffer.from(rawBody) }), true);
  assert.equal(verifyIngestSignature({ ...signed, rawBody: JSON.stringify(JSON.parse(rawBody)) }), false);
});

test('rejects a bad, malformed or missing signature', () => {
  assert.equal(verifyIngestSignature({ ...signed, signature: `sha256=${'a'.repeat(64)}` }), false);
  assert.equal(verifyIngestSignature({ ...signed, signature: 'sha256=incorrect' }), false);
  assert.equal(verifyIngestSignature({ ...signed, signature: undefined }), false);
});

test('enforces the full five-minute window and rejects invalid timestamps', () => {
  assert.equal(verifyIngestSignature({ ...signed, nowMs: nowMs + 300000 }), true);
  assert.equal(verifyIngestSignature({ ...signed, nowMs: nowMs + 300001 }), false);
  assert.equal(verifyIngestSignature({ ...signed, nowMs: nowMs - 300001 }), false);
  assert.equal(verifyIngestSignature({ ...signed, timestamp: 'NaN' }), false);
  assert.equal(verifyIngestSignature({ ...signed, timestamp: undefined }), false);
});

test('rejects a missing or empty signing secret', () => {
  for (const emptySecret of [undefined, '', '  ']) {
    assert.equal(verifyIngestSignature({ ...signed, secret: emptySecret }), false);
  }
});

test('ingest verifies raw JSON before validating fields and staff routes require authentication', async t => {
  const app = express();
  app.use('/api/group-reacts', router);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
  const base = `http://127.0.0.1:${server.address().port}/api/group-reacts`;
  const originalSecret = process.env.REACT_INGEST_SECRET;
  t.after(() => {
    if (originalSecret === undefined) delete process.env.REACT_INGEST_SECRET;
    else process.env.REACT_INGEST_SECRET = originalSecret;
  });
  const request = body => {
    const currentTimestamp = String(Math.floor(Date.now() / 1000));
    return fetch(`${base}/ingest`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-ingest-timestamp': currentTimestamp,
        'x-ingest-signature': sign(currentTimestamp, rawBody),
      },
      body,
    });
  };
  delete process.env.REACT_INGEST_SECRET;
  assert.equal((await request(rawBody)).status, 503);
  process.env.REACT_INGEST_SECRET = secret;
  assert.equal((await request(rawBody)).status, 400);
  assert.equal((await request(JSON.stringify(JSON.parse(rawBody)))).status, 401);
  assert.equal((await request('{invalid')).status, 401);
  assert.equal((await fetch(`${base}/admin/state`)).status, 401);
  assert.equal((await fetch(`${base}/admin/participants/demo`, { method: 'DELETE' })).status, 401);
});

const dailyPrizes = [2500, 1000, 500];
const participant = (participantKey, todayReacts, linkedUserId = null) => ({ participantKey, todayReacts, linkedUserId });
const standings = winners => winners.map(({ participantKey, rank, coinsAwarded }) => [participantKey, rank, coinsAwarded]);

test('awards the first three competition ranks without changing the input', () => {
  const participants = [participant('third', 7), participant('fourth', 4), participant('first', 19), participant('second', 11)];
  const winners = computeDailyPayouts({ participants, dailyPrizes, tiePolicy: 'split' });
  assert.deepEqual(standings(winners), [['first', 1, 2500], ['second', 2, 1000], ['third', 3, 500]]);
  assert.equal(participants[0].participantKey, 'third');
});

test('splits the occupied slots and skips the next rank after a tie', () => {
  const participants = [participant('b', 14), participant('a', 14), participant('c', 8)];
  assert.deepEqual(standings(computeDailyPayouts({ participants, dailyPrizes, tiePolicy: 'split' })), [
    ['a', 1, 1750], ['b', 1, 1750], ['c', 3, 500],
  ]);
});

test('pays every tied participant the full prize for their rank', () => {
  const participants = [participant('b', 14), participant('a', 14), participant('c', 8)];
  assert.deepEqual(standings(computeDailyPayouts({ participants, dailyPrizes, tiePolicy: 'full' })), [
    ['a', 1, 2500], ['b', 1, 2500], ['c', 3, 500],
  ]);
});

test('includes all tied members at the prize cutoff and floors their split', () => {
  const participants = [participant('a', 12), participant('b', 9), participant('c', 9), participant('d', 9)];
  assert.deepEqual(standings(computeDailyPayouts({ participants, dailyPrizes: [25, 10], tiePolicy: 'split' })), [
    ['a', 1, 25], ['b', 2, 3], ['c', 2, 3], ['d', 2, 3],
  ]);
});

test('a zero-reaction day has no prize winners', () => {
  assert.deepEqual(computeDailyPayouts({ participants: [participant('a', 0)], dailyPrizes, tiePolicy: 'split' }), []);
});

test('an unlinked winner keeps the rank and is marked unpaid', () => {
  const [winner, runnerUp] = computeDailyPayouts({
    participants: [participant('unlinked', 12), participant('linked', 5, 'user-id')], dailyPrizes, tiePolicy: 'split',
  });
  assert.deepEqual(winner, {
    rank: 1, participantKey: 'unlinked', linkedUserId: null, displayName: '', linkedUsername: '',
    reacts: 12, coinsAwarded: 2500, paid: false,
  });
  assert.equal(runnerUp.linkedUserId, 'user-id');
  assert.equal(runnerUp.coinsAwarded, 1000);
});

test('the simulator leaves exactly one active reaction after 250 toggles and changes of emoji', () => {
  assert.deepEqual(simulateSpamToggles(), { togglesSimulated: 250, netDelta: 1, passed: true });
});

test('unreact removes only the message/reactor pair and repeating it adds no delta', () => {
  const state = new Map();
  const reaction = { msgId: 'message', reactorKey: 'reactor', emoji: '👍' };
  let netDelta = applySimulatedReaction(state, reaction);
  netDelta += applySimulatedReaction(state, { ...reaction, emoji: '🔥' });
  netDelta += applySimulatedReaction(state, { ...reaction, emoji: '' });
  netDelta += applySimulatedReaction(state, { ...reaction, emoji: '' });
  assert.equal(netDelta, 0);
  assert.equal(state.size, 0);
  assert.equal(applySimulatedReaction(state, reaction), 1);
  assert.equal(applySimulatedReaction(state, { ...reaction, reactorKey: 'another' }), 1);
  assert.equal(applySimulatedReaction(state, { ...reaction, emoji: '' }), -1);
  assert.equal(state.size, 1);
});

test('daily bets close at the Cairo day boundary in both winter and summer', () => {
  assert.equal(getDailyBetEndTime('2026-12-04').toISOString(), '2026-12-04T22:00:00.000Z');
  assert.equal(getDailyBetEndTime('2026-07-04').toISOString(), '2026-07-04T21:00:00.000Z');
});

test('a late signed snapshot only updates its historical total and preserves mappings', async t => {
  t.mock.method(GroupReactionParticipant, 'init', async () => {});
  t.mock.method(GroupReactionConfig, 'init', async () => {});
  t.mock.method(mongoose.connection, 'transaction', work => work(null));
  const memberA = 'abc0123456789def';
  const memberB = 'abc0123456789fed';
  const dateKey = '2024-12-03';
  const generatedAt = '2024-12-03T22:04:00Z';
  t.mock.method(GroupReactionParticipant.collection, 'find', async () => ({ toArray: async () => [{
    participantKey: memberA, todayDateKey: '2024-12-04', latestSnapshotAt: new Date('2024-12-04T15:00:00Z'),
    displayName: 'Mapped member', visible: false, dailySnapshotTimes: { [dateKey]: new Date('2024-12-03T21:59:00Z') },
  }] }));
  const bulkWrite = t.mock.method(GroupReactionParticipant.collection, 'bulkWrite', async () => ({}));
  t.mock.method(GroupReactionConfig.collection, 'updateOne', async () => ({ acknowledged: true }));
  const originalSecret = process.env.REACT_INGEST_SECRET;
  process.env.REACT_INGEST_SECRET = secret;
  t.after(() => {
    if (originalSecret === undefined) delete process.env.REACT_INGEST_SECRET;
    else process.env.REACT_INGEST_SECRET = originalSecret;
  });
  const body = { dateKey, generatedAt, participants: [
    { participantKey: memberA, todayReacts: 95, allTimeReacts: 999, pushNameHint: 'Old hint' },
    { participantKey: memberB, todayReacts: 8, allTimeReacts: 42, pushNameHint: '+20 (100) 123-4567' },
  ] };
  const bodyString = JSON.stringify(body);
  const requestTime = String(Math.floor(Date.now() / 1000));
  const headers = { 'x-ingest-timestamp': requestTime, 'x-ingest-signature': sign(requestTime, bodyString) };
  let response;
  await ingest({ body, rawBody: bodyString, get: name => headers[name] }, { json: value => { response = value; } });
  assert.deepEqual(response, { dateKey, participantsIngested: 2 });
  const [late, initial] = bulkWrite.mock.calls[0].arguments[0].map(op => op.updateOne.update.$set);
  assert.deepEqual(Object.keys(late).sort(), [`dailySnapshotTimes.${dateKey}`, `dailyTotals.${dateKey}`, 'lastSeenAt']);
  assert.equal(late[`dailyTotals.${dateKey}`], 95);
  assert.equal(initial.todayReacts, 8);
  assert.equal(initial.allTimeReacts, 42);
  assert.equal(initial.pushNameHint, undefined);
});

test('top messages stay fresh across ingest, participant deletion and the Cairo date boundary', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-04T21:59:50Z') });
  const dateKey = getCairoDateKey();
  const visible = 'a'.repeat(16);
  const hidden = 'b'.repeat(16);
  const unknown = 'c'.repeat(16);
  const userId = new mongoose.Types.ObjectId();
  const members = [
    { participantKey: visible, visible: true, linkedUserId: userId, allTimeReacts: 10 },
    { participantKey: hidden, visible: false, allTimeReacts: 22 },
  ];
  const config = new GroupReactionConfig().toObject();
  t.mock.method(GroupReactionParticipant, 'init', async () => {});
  t.mock.method(GroupReactionConfig, 'init', async () => {});
  t.mock.method(mongoose.connection, 'transaction', work => work(null));
  t.mock.method(GroupReactionParticipant.collection, 'find', async filter => ({
    toArray: async () => members.filter(member => (filter.visible === undefined || member.visible === filter.visible)
      && (!filter.participantKey || filter.participantKey.$in.includes(member.participantKey))),
  }));
  t.mock.method(GroupReactionParticipant.collection, 'findOneAndDelete', async ({ participantKey }) => {
    const index = members.findIndex(member => member.participantKey === participantKey);
    return index === -1 ? null : members.splice(index, 1)[0];
  });
  t.mock.method(User.collection, 'find', async () => ({
    toArray: async () => [{ _id: userId, username: 'Alice', profileImage: '/alice.png' }],
  }));
  t.mock.method(GroupReactionConfig.collection, 'findOne', async () => config);
  t.mock.method(GroupReactionConfig.collection, 'updateOne', async (_filter, update) => {
    Object.assign(config, update.$set);
    for (const [key, value] of Object.entries(update.$max || {})) {
      if (config[key] == null || config[key] < value) config[key] = value;
    }
    for (const [key, { authorKey }] of Object.entries(update.$pull || {})) {
      config[key] = config[key].filter(message => message.authorKey !== authorKey);
    }
    return { acknowledged: true };
  });
  const payoutRead = t.mock.method(GroupReactionPayout.collection, 'findOne', async () => null);
  const audit = t.mock.method(Log, 'create', async () => {});
  const originalSecret = process.env.REACT_INGEST_SECRET;
  process.env.REACT_INGEST_SECRET = secret;
  t.after(() => {
    if (originalSecret === undefined) delete process.env.REACT_INGEST_SECRET;
    else process.env.REACT_INGEST_SECRET = originalSecret;
  });
  const response = () => ({
    headers: {},
    statusCode: 200,
    set(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; },
  });
  const read = async () => {
    const res = response();
    await leaderboard({}, res);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    return res.body;
  };
  const send = async snapshot => {
    const body = { dateKey, generatedAt: new Date().toISOString(), participants: [], ...snapshot };
    const rawBody = JSON.stringify(body);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers = { 'x-ingest-timestamp': timestamp, 'x-ingest-signature': sign(timestamp, rawBody) };
    const res = response();
    await ingest({ body, rawBody, get: name => headers[name] }, res);
    return res.statusCode;
  };
  const first = await read();
  assert.deepEqual(first.topMessagesToday, []);
  assert.deepEqual(await read(), first);
  assert.equal(payoutRead.mock.callCount(), 1);

  const message = { authorKey: visible, snippet: 'Hello 20123456789:2@s.whatsapp.net', reacts: 10, dateKey };
  for (const invalid of [
    null, Array(11).fill(message), [{ ...message, authorKey: 'invalid' }],
    [{ ...message, snippet: 'x'.repeat(49) }], [{ ...message, reacts: 1.5 }],
    [{ ...message, dateKey: '2026-02-30' }],
  ]) assert.equal(await send({ topMessagesToday: invalid }), 400);
  assert.equal(await send({
    topMessagesToday: [
      message,
      { authorKey: hidden, snippet: 'Hidden message', reacts: 9 },
      { authorKey: unknown, snippet: 'Hello +20 (100) 123-4567', reacts: 4 },
      { authorKey: unknown, snippet: '+20 (100) 123-4567', reacts: 1 },
    ],
    topMessagesAllTime: [message],
  }), 200);
  const fresh = await read();
  assert.deepEqual(fresh.topMessagesToday, [{
    authorKey: visible, displayName: 'Alice', linkedUsername: 'Alice', profileImage: '/alice.png',
    snippet: 'Hello', reacts: 10, dateKey,
  }, {
    authorKey: unknown, displayName: 'Member #2', linkedUsername: '', profileImage: null,
    snippet: 'Hello', reacts: 4, dateKey: '',
  }]);
  assert.deepEqual(fresh.topMessagesAllTime, [fresh.topMessagesToday[0]]);
  assert.equal(payoutRead.mock.callCount(), 2);
  await send({ generatedAt: new Date(Date.now() - 1).toISOString(), topMessagesToday: [] });
  t.mock.timers.tick(1000);
  await send({});
  assert.deepEqual((await read()).topMessagesToday, fresh.topMessagesToday);

  const removed = response();
  await deleteParticipant({ params: { participantKey: visible }, user: { _id: userId } }, removed);
  assert.deepEqual(removed.body, { deleted: true, participantKey: visible });
  assert.equal(audit.mock.callCount(), 1);
  assert.deepEqual((await read()).topMessagesToday.map(entry => entry.authorKey), [unknown]);
  assert.deepEqual((await read()).topMessagesAllTime, []);
  t.mock.timers.tick(9000);
  const midnight = await read();
  assert.equal(midnight.dateKey, getNextCairoDateKey(dateKey));
  assert.deepEqual(midnight.topMessagesToday, []);
});

test('settlement credits tied predictions once and a forced recompute only tops up crowns', async t => {
  t.mock.method(GroupReactionPayout, 'init', async () => {});
  t.mock.method(Bet, 'init', async () => {});
  t.mock.method(mongoose.connection, 'transaction', work => work(null));
  const dateKey = getCairoDateKey();
  const nextDateKey = getNextCairoDateKey(dateKey);
  const a = new mongoose.Types.ObjectId();
  const b = new mongoose.Types.ObjectId();
  const configs = new GroupReactionConfig({ stockMomentumEnabled: false });
  t.mock.method(GroupReactionConfig.collection, 'findOne', async () => configs.toObject());
  const members = [
    { participantKey: 'sim-a', linkedUserId: a, todayDateKey: dateKey, todayReacts: 15 },
    { participantKey: 'sim-b', linkedUserId: b, todayDateKey: dateKey, todayReacts: 15 },
  ];
  t.mock.method(GroupReactionParticipant.collection, 'find', async () => ({ toArray: async () => members }));
  t.mock.method(User.collection, 'find', async () => ({ toArray: async () => [
    { _id: a, username: 'Alice' }, { _id: b, username: 'Bob' },
  ] }));
  t.mock.method(User.collection, 'findOne', async filter => ({ _id: filter._id || a }));
  const updates = t.mock.method(User.collection, 'updateOne', async () => ({ matchedCount: 1 }));
  const feed = t.mock.method(ActivityFeed, 'create', async () => {});

  let savedPayout;
  t.mock.method(GroupReactionPayout.collection, 'findOne', async () => savedPayout ?? null);
  t.mock.method(GroupReactionPayout.prototype, 'save', async function () { savedPayout = this.toObject(); });
  let todayBet = new Bet({
    title: `Fixture [Auto-Daily ${dateKey}]`, createdBy: a, endTime: getDailyBetEndTime(dateKey),
    options: [{ text: 'Alice', odds: 2 }, { text: 'Bob', odds: 3 }],
    predictions: [{ user: a, choice: 'Alice', amount: 10 }, { user: b, choice: 'Bob', amount: 10 }],
  }).toObject();
  let nextBet;
  t.mock.method(Bet.collection, 'findOne', async filter => (
    filter.$or[0].title.test(todayBet.title) ? (todayBet.result ? null : todayBet) : nextBet
  ));
  t.mock.method(Bet.prototype, 'save', async function () { todayBet = this.toObject(); });
  t.mock.method(Bet, 'create', async ([data]) => {
    const bet = new Bet(data);
    nextBet = bet.toObject();
    return [bet];
  });

  let publicStandings;
  const res = { set() {}, json: body => { publicStandings = body; } };
  await leaderboard({}, res);
  assert.equal(publicStandings.yesterdayPayout, null);
  const result = await settleCairoDay(dateKey);
  await leaderboard({}, res);
  assert.equal(publicStandings.yesterdayPayout.totalAwarded, 3500);
  assert.equal(result.payout.totalAwarded, 3500);
  assert.ok(result.payout.winners.every(winner => winner.paid));
  assert.equal(result.payout.credits, undefined);
  assert.equal(result.settledBet.result, 'Alice / Bob');
  assert.equal(result.openedBet.title, `Top Group Reactions — ${nextDateKey}`);
  assert.deepEqual(result.openedBet.options.map(option => option.text), ['Alice', 'Bob', 'Someone else']);
  const credited = () => updates.mock.calls.map(call => call.arguments[1].$inc.balance);
  assert.deepEqual(credited(), [1750, 1750, 20, 30]);

  const repeat = await settleCairoDay(dateKey);
  assert.equal(repeat.payout.totalAwarded, 3500);
  assert.equal(updates.mock.callCount(), 4);
  configs.dailyPrizes = [3000, 1000, 500];
  const forced = await settleCairoDay(dateKey, { force: true });
  assert.equal(forced.payout.totalAwarded, 4000);
  assert.deepEqual(credited(), [1750, 1750, 20, 30, 250, 250]);
  assert.deepEqual(feed.mock.calls.map(call => call.arguments[0].type).sort(), [
    'bet_opened', 'bet_settled', 'reaction_crown', 'reaction_crown', 'reaction_crown', 'reaction_crown',
  ]);
});

test('visible participants default to WhatsApp pushNameHint and respect admin and linked user precedence', async t => {
  const userId = new mongoose.Types.ObjectId();
  const rows = [
    { participantKey: '0000000000000001', visible: true, displayName: 'Admin Override', pushNameHint: 'WA Name', linkedUserId: userId, todayDateKey: '2026-12-09', todayReacts: 5, allTimeReacts: 10 },
    { participantKey: '0000000000000002', visible: true, displayName: '', pushNameHint: 'WA Name', linkedUserId: userId, todayDateKey: '2026-12-09', todayReacts: 4, allTimeReacts: 9 },
    { participantKey: '0000000000000003', visible: true, displayName: '', pushNameHint: 'Rubius', linkedUserId: null, todayDateKey: '2026-12-09', todayReacts: 3, allTimeReacts: 8 },
    { participantKey: '0000000000000004', visible: true, displayName: '', pushNameHint: '', linkedUserId: null, todayDateKey: '2026-12-09', todayReacts: 0, allTimeReacts: 0 },
  ];
  t.mock.method(GroupReactionParticipant.collection, 'find', async () => ({ toArray: async () => rows }));
  t.mock.method(User.collection, 'find', async () => ({ toArray: async () => [{ _id: userId, username: 'Feel', profileImage: null }] }));

  const visible = await getVisibleParticipants('2026-12-09');
  assert.deepEqual(visible.map(entry => entry.displayName), [
    'Admin Override',
    'Feel',
    'Rubius',
    'Member #4',
  ]);
});

test('seedReactionDisplayNames normalizes phones and derives collector-compatible HMAC keys', () => {
  const jid = normalizePhoneToCanonicalJID('+20 (100) 123-4567');
  assert.equal(jid, '201001234567@s.whatsapp.net');
  const expectedKey = crypto.createHmac('sha256', 'test-salt').update(jid).digest('hex').slice(0, 32);
  assert.equal(deriveParticipantKey('test-salt', jid), expectedKey);
  assert.equal(normalizePhoneToCanonicalJID('123'), '');

  const parsedText = parseMappingText('# comment\n+20 100 123 4567 -> Safwat\n+49-152-2866-3060 = Feel\n');
  assert.deepEqual(parsedText, [
    { canonicalJID: '201001234567@s.whatsapp.net', displayName: 'Safwat' },
    { canonicalJID: '4915228663060@s.whatsapp.net', displayName: 'Feel' },
  ]);

  const parsedJson = parseMappingText(JSON.stringify({ '+201001234567': 'Rubius' }));
  assert.deepEqual(parsedJson, [{ canonicalJID: '201001234567@s.whatsapp.net', displayName: 'Rubius' }]);
  assert.throws(() => parseMappingText('+201001234567 -> +201001234567'), /unsafe display name/i);
});
