function pruneExpiredEffects(user, now = Date.now()) {
  const current = user.activeEffects || [];
  const active = current.filter(effect => !effect.expiresAt || new Date(effect.expiresAt).getTime() > now);
  if (active.length !== current.length) user.activeEffects = active;
  return user.activeEffects || active;
}

function getUserBuffs(user, types) {
  return pruneExpiredEffects(user)
    .filter(effect => types.includes(effect.effectType))
    .map(effect => ({
      effectType: effect.effectType,
      effectValue: Number(effect.effectValue) || 0,
      expiresAt: effect.expiresAt || null,
    }));
}

function takeOneShot(user, types) {
  const before = user.activeEffects?.length;
  const active = pruneExpiredEffects(user);
  // The game uses the combined matching buffs, so every applied one-shot expires together.
  const remaining = active.filter(effect => effect.consumable === false || !types.includes(effect.effectType));
  if (remaining.length !== active.length) user.activeEffects = remaining;
  return before !== undefined && before !== remaining.length;
}

async function consumeOneShot(user, types, session) {
  if (takeOneShot(user, types) || user.isModified?.('activeEffects')) {
    await user.save({ session });
  }
}

module.exports = { getUserBuffs, pruneExpiredEffects, takeOneShot, consumeOneShot };
