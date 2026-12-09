const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const GroupReactionParticipant = require('../models/GroupReactionParticipant');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const IDENTIFYING_NAME = /@(?:s\.whatsapp\.net|lid|c\.us)\b|\p{Nd}(?:[\s()+.-]*\p{Nd}){6}/u;

function safeDisplayName(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.trim().slice(0, 120);
  if (!cleaned || IDENTIFYING_NAME.test(cleaned)) return '';
  return cleaned;
}

function normalizePhoneToCanonicalJID(rawPhone) {
  if (typeof rawPhone !== 'string' && typeof rawPhone !== 'number') return '';
  const digits = String(rawPhone).replace(/[^\d]/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return `${digits}@s.whatsapp.net`;
}

function deriveParticipantKey(salt, canonicalJID) {
  if (typeof salt !== 'string' || !salt.trim()) {
    throw new Error('PARTICIPANT_KEY_SALT is required');
  }
  if (!canonicalJID) {
    throw new Error('Invalid phone number');
  }
  return crypto.createHmac('sha256', salt).update(canonicalJID).digest('hex').slice(0, 32);
}

function parseMappingText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const items = Array.isArray(parsed)
      ? parsed.map(entry => [entry?.phone, entry?.displayName])
      : Object.entries(parsed);
    return items.map(([phone, displayName], idx) => buildEntry(phone, displayName, idx + 1));
  }

  const entries = [];
  const lines = trimmed.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(.+?)(?:\s*->\s*|\s*=\s*|\t+|:\s+)(.+)$/);
    if (!match) {
      throw new Error(`Could not parse line ${i + 1}; expected "<phone> -> <Display Name>"`);
    }
    entries.push(buildEntry(match[1], match[2], i + 1));
  }
  return entries;
}

function buildEntry(rawPhone, rawDisplayName, lineNumber) {
  const canonicalJID = normalizePhoneToCanonicalJID(rawPhone);
  if (!canonicalJID) {
    throw new Error(`Invalid phone number on entry ${lineNumber}`);
  }
  const displayName = safeDisplayName(rawDisplayName);
  if (!displayName) {
    throw new Error(`Invalid or unsafe display name on entry ${lineNumber}`);
  }
  return { canonicalJID, displayName };
}

function parseCliArgs(argv) {
  let filePath = '';
  let execute = false;
  let deleteInput = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--execute') execute = true;
    else if (arg === '--delete-input') deleteInput = true;
    else if (arg === '--file' && argv[i + 1]) {
      filePath = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--file=')) {
      filePath = arg.slice('--file='.length);
    }
  }
  return { filePath, execute, deleteInput };
}

async function run({ filePath, execute = false, deleteInput = false, salt = process.env.PARTICIPANT_KEY_SALT } = {}) {
  if (!filePath) {
    throw new Error('Usage: node scripts/seedReactionDisplayNames.js --file <path> [--execute] [--delete-input]');
  }
  if (!salt || !salt.trim()) {
    throw new Error('PARTICIPANT_KEY_SALT environment variable is required');
  }
  const rawText = fs.readFileSync(filePath, 'utf8');
  const parsed = parseMappingText(rawText);
  if (!parsed.length) {
    throw new Error('Mapping file contained no entries');
  }

  const deduped = new Map();
  for (const item of parsed) {
    const participantKey = deriveParticipantKey(salt, item.canonicalJID);
    deduped.set(participantKey, item.displayName);
  }
  const rows = [...deduped.entries()].map(([participantKey, displayName]) => ({ participantKey, displayName }));

  if (!execute) {
    console.log(JSON.stringify({ mode: 'dry-run', count: rows.length, participants: rows }, null, 2));
    return { mode: 'dry-run', count: rows.length, participants: rows };
  }

  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI environment variable is required');
  }

  await mongoose.connect(process.env.MONGO_URI);
  try {
    await GroupReactionParticipant.init();
    const ops = rows.map(({ participantKey, displayName }) => ({
      updateOne: {
        filter: { participantKey },
        update: {
          $set: { displayName, visible: true },
          $setOnInsert: { todayReacts: 0, allTimeReacts: 0 },
        },
        upsert: true,
      },
    }));
    const result = await GroupReactionParticipant.bulkWrite(ops);
    if (deleteInput) {
      fs.unlinkSync(filePath);
    }
    const summary = {
      mode: 'executed',
      count: rows.length,
      upserted: result.upsertedCount || 0,
      modified: result.modifiedCount || 0,
      matched: result.matchedCount || 0,
      inputDeleted: Boolean(deleteInput),
      participants: rows,
    };
    console.log(JSON.stringify(summary, null, 2));
    return summary;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  const args = parseCliArgs(process.argv.slice(2));
  run(args).catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = {
  deriveParticipantKey,
  normalizePhoneToCanonicalJID,
  parseMappingText,
  safeDisplayName,
};
