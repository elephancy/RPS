const StoreItem = require("../models/StoreItem");
const User = require("../models/User");
const UserHistory = require('../models/UserHistory');
const { reservedQuantities } = require('./tradeController');
const { pruneExpiredEffects } = require('../utils/applyEffects');
const checkAndAwardBadges = require('../utils/checkAndAwardBadges');
const checkAndAwardAchievements = require('../utils/checkAndAwardAchievements');
const Log = require("../models/Log");
const mongoose = require("mongoose");

const STORE_RESET_MS = 60 * 60 * 1000;

async function restockExpiredItems() {
  const cutoff = new Date(Date.now() - STORE_RESET_MS);
  const items = await StoreItem.find({
    $or: [
      { lastRestockedAt: { $exists: false } },
      { lastRestockedAt: { $lte: cutoff } },
      { maxStock: { $exists: false } }
    ]
  }).lean();

  await Promise.all(items.map(item => {
    const maxStock = item.maxStock ?? Math.max(item.stock || 0, 1);
    return StoreItem.updateOne(
      { _id: item._id, lastRestockedAt: item.lastRestockedAt ?? null, stock: item.stock ?? null },
      { $set: { maxStock, stock: maxStock, lastRestockedAt: new Date() } },
    );
  }));
}

exports.getUserStoreInfo = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).lean()
    .populate({
      path: 'inventory',
      populate: {
        path: 'item',
        model: 'StoreItem',
        select: 'name emoji image description price effectType effectValue effect duration type consumable'
      }
    })
    .populate({
      path: 'purchaseHistory.item',
      select: 'name emoji image description price'
    })
    .lean();

    if (!user) return res.status(404).json({ message: "User not found" });

    const balance = user.balance || 0;
    const inventory = (user.inventory||[]).map(({ item, quantity }) => ({ item, quantity }));
    const purchaseHistory = user.purchaseHistory?.slice(-25) || [];

    res.status(200).json({
      balance,
      inventory,
      purchaseHistory,
    });
  } catch (err) {
    console.error("Error fetching user store info:", err);
    res.status(500).json({ message: "Server error fetching store info" });
  }
};

exports.createStoreItem = async (req, res) => {
  try {
    const { name, type, effect, price, stock,image, effectType, effectValue } = req.body;

    const newItem = new StoreItem({
      name,
      type,
      effect,
      price,
      stock,
      maxStock: stock,
      image,
      effectType,
      effectValue
    });
    await newItem.save();

    await Log.create({
      action: "create",
      targetType: "StoreItem",
      targetId: newItem._id,
      admin: req.user._id,
      details: `Created store item ${newItem.name}`,
    });

    res.status(201).json(newItem);
  } catch (err) {
    console.error("Error creating item:", err);
    res.status(500).json({ message: "Server error creating item" });
  }
};

exports.updateStoreItem = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ message: 'Invalid store item ID' });
  const { name, price, stock, effect, effectValue } = req.body || {};
  const changes = Object.fromEntries(Object.entries({ name, price, stock, effect, effectValue })
    .filter(([, value]) => value !== undefined));
  if (!Object.keys(changes).length
    || [name, effect].some(value => value !== undefined && (typeof value !== 'string' || !value.trim()))
    || (price !== undefined && (!Number.isFinite(price) || price < 0))
    || (stock !== undefined && (!Number.isSafeInteger(stock) || stock < 0))
    || (effectValue !== undefined && !Number.isFinite(effectValue))) {
    return res.status(400).json({ message: 'Invalid store item settings' });
  }

  try {
    const item = await mongoose.connection.transaction(async session => {
      const existing = await StoreItem.findById(id).session(session);
      if (!existing) return null;
      existing.set(changes);
      if (stock !== undefined) existing.set({ maxStock: stock, lastRestockedAt: new Date() });
      await existing.save({ session });
      await Log.create([{
        admin: req.user._id,
        action: 'update',
        targetType: 'StoreItem',
        targetId: existing._id,
        details: `Updated store item ${existing.name}: ${Object.keys(changes).join(', ')}`,
      }], { session });
      return existing;
    });
    if (!item) return res.status(404).json({ message: 'Store item not found' });
    return res.json(item);
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    throw error;
  }
};

exports.deleteStoreItem = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ message: 'Invalid store item ID' });
  const item = await mongoose.connection.transaction(async session => {
    const deleted = await StoreItem.findByIdAndDelete(id, { session });
    if (deleted) {
      await Log.create([{
        admin: req.user._id,
        action: 'delete',
        targetType: 'StoreItem',
        targetId: deleted._id,
        details: `Deleted store item ${deleted.name}`,
      }], { session });
    }
    return deleted;
  });
  if (!item) return res.status(404).json({ message: 'Store item not found' });
  return res.json({ deleted: true });
};

exports.getStoreItems = async (req, res) => {
  try {
    await restockExpiredItems();
    const items = await StoreItem.find({ stock: { $gt: 0 } });
    res.status(200).json(items);
  } catch (err) {
    console.error("Error fetching store items:", err);
    res.status(500).json({ message: "Server error fetching items" });
  }
};

exports.purchaseItem = async (req, res) => {
  try {
    const { user, item } = await mongoose.connection.transaction(async session => {
      const user = await User.findById(req.user.id).session(session);
      const item = await StoreItem.findById(req.body.itemId).session(session);
      if (!user || !item) throw Object.assign(new Error('User or item not found'), { status: 404 });
      if (item.stock < 1) throw Object.assign(new Error('Out of stock'), { status: 400 });
      if (user.balance < item.price) throw Object.assign(new Error('Insufficient funds'), { status: 400 });

      user.$inc('balance', -item.price);
      item.$inc('stock', -1);
      const entry = user.inventory.find(e => e.item?.equals(item._id));
      if (entry) entry.quantity += 1;
      else user.inventory.push({ item: item._id, quantity: 1 });

      const purchasedAt = new Date();
      user.purchaseHistory = [...user.purchaseHistory, { item: item._id, purchasedAt }].slice(-25);
      user.$inc('storePurchases', 1);

      await user.save({ session });
      await item.save({ session });
      await UserHistory.create([{
        user: user._id,
        kind: 'purchase',
        payload: { item: item._id, name: item.name, price: item.price, purchasedAt },
        createdAt: purchasedAt,
      }], { session });
      await user.populate({
        path: 'inventory.item',
        select: 'name emoji image description price effect effectType effectValue consumable duration',
        options: { session },
      });
      await user.populate({
        path: 'purchaseHistory.item',
        select: 'name emoji image description price',
        options: { session },
      });
      return { user, item };
    });

    const awards = await Promise.allSettled([checkAndAwardBadges(user._id), checkAndAwardAchievements(user._id)]);
    for (const award of awards) {
      if (award.status === 'rejected') console.error('Post-purchase award error:', award.reason);
    }
    let balance = user.balance;
    try {
      const latest = await User.findById(user._id).select('balance').lean();
      balance = latest?.balance ?? balance;
    } catch (error) {
      console.error('Post-purchase balance read failed:', error);
    }
    return res.json({
      balance,
      inventory: user.inventory.map(({ item, quantity }) => ({ item, quantity })),
      purchaseHistory: user.purchaseHistory,
      purchasedItem: {
        _id: item._id,
        name: item.name,
        type: item.type,
        emoji: item.emoji,
        image: item.image,
        description: item.description,
        effect: item.effect,
        effectType: item.effectType,
        effectValue: item.effectValue,
        price: item.price
      }
    });

  } catch (err) {
    console.error("Purchase error:", err);
    return res
      .status(err.status || 400)
      .json({ message: err.message || "Purchase failed" });
  }
};


exports.consumeItem = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const user = await User.findById(req.user._id)
      .session(session)
      .populate({
        path: 'inventory.item',
        model: 'StoreItem',
        select: 'name effectType effectValue duration consumable'
      });

    if (!user) {
      throw Object.assign(new Error('User not found'), { status: 404 });
    }

    const invEntry = user.inventory.find(e =>
      e.item?._id.equals(req.params.itemId) && e.quantity > 0
    );
    if (!invEntry) {
      throw Object.assign(new Error('Item not in inventory'), { status: 404 });
    }

    const item = invEntry.item;
    const reserved = await reservedQuantities(user._id, { session });
    if (invEntry.quantity <= (reserved.get(String(item._id)) || 0)) {
      throw Object.assign(new Error('This item is reserved for an active trade'), { status: 409 });
    }
    if (!item.effectType) {
      throw Object.assign(new Error('This item cannot be used directly'), { status: 400 });
    }

    invEntry.quantity -= 1;
    if (invEntry.quantity <= 0) {
      user.inventory = user.inventory.filter(e =>
        !e.item?._id.equals(item._id)
      );
    }

    const buff = {
      effectType:  item.effectType,
      effectValue: item.effectValue,
      sourceItem:  item._id,
      sourceName:  item.name,
      consumable:  item.consumable !== false,
      expiresAt:   item.duration
                   ? new Date(Date.now() + item.duration * 1000)
                   : null
    };
    pruneExpiredEffects(user);
    user.activeEffects.push(buff);

    await user.save({ session });
    await session.commitTransaction();
    session.endSession();

    return res.json({
      message: `${item.name} activated`,
      buff
    });
  } catch (err) {
    await session.abortTransaction();
    session.endSession();
    console.error('Consume error:', err);
    return res
      .status(err.status || 500)
      .json({ message: err.message || 'Failed to consume item' });
  }
};
