const mongoose = require('mongoose');
const UserHistory = require('../models/UserHistory');
const Service = require("../models/Service");
const User = require("../models/User");
const { positiveMoney } = require('../utils/inputValidation');

exports.createService = async (req, res) => {
  try {
    const existing = await Service.findOne({ provider: req.user.id, finalized: false });
    const waitingConfirmation = await Service.findOne({
      provider: req.user.id,
      finalized: true,
      buyerAccepted: false
    });
    if (existing || waitingConfirmation) return res.status(400).json({ message: "You already have a pending or unconfirmed service." });

    const { title, description, price } = req.body;
    const cleanPrice = positiveMoney(price, { min: 1, max: 1000000 });
    if (!cleanPrice) return res.status(400).json({ message: "Invalid price" });
    const newService = new Service({
      title,
      description,
      price: cleanPrice,
      provider: req.user.id
    });

    await newService.save();
    res.status(201).json(newService);
  } catch (err) {
    console.error("Create service error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.finalizeService = async (req, res) => {
  try {
    const service = await Service.findOneAndUpdate(
      { 
        _id: req.body.serviceId,
        provider: req.user.id,
        finalized: false 
      },
      { finalized: true},
      { new: true }
    );
    

    if (!service) return res.status(404).json({ message: "Service not found or already finalized" });
    res.json(service);
  } catch (err) {
    console.error("Finalize service error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.deleteServiceById = async (req, res) => {
  const { id } = req.params;
  const service = await Service.findOneAndDelete({
    _id: id,
    provider: req.user.id,
    buyer: null
  });
  if (!service) return res.status(404).json({ message: "Cannot delete" });
  res.json({ message: "Deleted", service });
};

exports.updateServiceById = async (req, res) => {
  const { id } = req.params;
  const { title, description, price } = req.body;
  const cleanPrice = positiveMoney(price, { min: 1, max: 1000000 });
  if (!cleanPrice) return res.status(400).json({ message: "Invalid price" });
  const service = await Service.findOneAndUpdate(
    { _id: id, provider: req.user.id, buyer: null },
    { title, description, price: cleanPrice },
    { new: true, runValidators: true }
  );
  if (!service) return res.status(404).json({ message: "Cannot update" });
  res.json(service);
};

exports.getAllServices = async (req, res) => {
  try {
    const query = req.query.showAll === 'true' ? {} : { buyer: null };
    const services = await Service.find(query)
    .populate("provider", "username profileImage")
    .populate("buyer", "username profileImage");
    
    res.json(services);
  } catch (err) {
    console.error("Fetch services error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getMyPurchases = async (req, res) => {
  try {
    const services = await Service.find({ 
      buyer: req.user.id, 
      $or: [{ finalized: false }, { buyerAccepted: false }]
    })
    .populate("provider", "username profileImage")
    .populate("buyer", "username profileImage");
    res.json(services);
  } catch (err) {
    console.error("Get purchases error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getMyHistory = async (req, res) => {
  try {
    const providerServices = await Service.find({
      provider: req.user.id,
      finalized: true
    })
    .populate("buyer", "username profileImage")
    .populate("provider", "username profileImage");

    const buyerServices = await Service.find({
      buyer: req.user.id,
      finalized: true
    })
    .populate("provider", "username profileImage")
    .populate("buyer", "username profileImage");

    res.json({ asProvider: providerServices, asBuyer: buyerServices });
  } catch (err) {
    console.error("Get history error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.buyService = async (req, res) => {
  let lockedPrice;
  try {
    const service = await mongoose.connection.transaction(async session => {
      const listing = await Service.findById(req.params.serviceId).session(session);
      if (!listing?.provider) throw Object.assign(new Error('Service not found'), { status: 404 });
      if (listing.provider.equals(req.user.id)) {
        throw Object.assign(new Error('You cannot buy your own service.'), { status: 400 });
      }
      if (listing.buyer) throw Object.assign(new Error('Service already purchased.'), { status: 400 });
      lockedPrice ??= listing.price;
      if (listing.price !== lockedPrice) {
        throw Object.assign(new Error('Service price changed during purchase.'), { status: 409 });
      }
      const price = lockedPrice;
      if (!Number.isFinite(price) || price <= 0) {
        throw Object.assign(new Error('Invalid service price.'), { status: 400 });
      }

      const purchased = await Service.findOneAndUpdate(
        { _id: listing._id, buyer: null, provider: listing.provider, price },
        { $set: { buyer: req.user.id, purchasedAt: new Date() } },
        { session, returnDocument: 'after' }
      );
      if (!purchased) throw Object.assign(new Error('Service changed during purchase.'), { status: 409 });

      const debit = await User.updateOne(
        { _id: req.user.id, balance: { $gte: price } },
        { $inc: { balance: -price } },
        { session }
      );
      if (debit.modifiedCount !== 1) throw Object.assign(new Error('Insufficient balance.'), { status: 400 });
      const credit = await User.updateOne({ _id: listing.provider }, { $inc: { balance: price } }, { session });
      if (credit.modifiedCount !== 1) throw Object.assign(new Error('Provider not found.'), { status: 404 });
      await UserHistory.create([{
        user: req.user.id, kind: 'purchase', payload: { service: purchased._id, provider: listing.provider, price },
      }], { session });
      await purchased.populate({ path: 'provider', select: 'username profileImage', options: { session } });
      await purchased.populate({ path: 'buyer', select: 'username profileImage', options: { session } });
      return purchased;
    });
    return res.json({ message: 'Service purchased successfully', service });
  } catch (err) {
    if (!err.status) console.error('Buy service error:', err);
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error' });
  }
};

exports.acceptFinalization = async (req, res) => {
  try {
    const service = await Service.findOne({
      _id: req.body.serviceId,
      buyer: req.user.id,
      finalized: true,
      buyerAccepted: false
    });

    if (!service) return res.status(404).json({ message: "Service not ready for acceptance or not found" });

    service.buyerAccepted = true;
    service.completedAt = new Date();
    await service.save();

    res.json({ message: "Service accepted and marked as completed", service });
  } catch (err) {
    console.error("Accept finalization error:", err);
    res.status(500).json({ message: "Server error" });
  }
};
