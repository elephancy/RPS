const jwt = require('jsonwebtoken');
const User = require('../models/User');

exports.authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: 'Invalid token' });
  }
  if (!decoded?.id) return res.status(401).json({ message: 'Invalid token' });

  let user;
  try {
    user = await User.findById(decoded.id).select('-password +tokenVersion');
  } catch (err) {
    if (err.name === 'CastError') return res.status(401).json({ message: 'Invalid token' });
    console.error('Account lookup failed:', err.name);
    return res.status(503).json({ message: 'Account lookup is temporarily unavailable' });
  }
  if (!user) return res.status(401).json({ message: 'User not found' });
  if (Number(decoded.tokenVersion || 0) !== Number(user.tokenVersion || 0)) {
    return res.status(401).json({ message: 'Token has been revoked' });
  }
  if (user.status && user.status !== 'active') {
    return res.status(403).json({ message: 'Account is not active' });
  }

  req.user = user;
  return next();
};

exports.authorize = (...roles) => {
  return (req, res, next) => {
    if (req.user.role === 'global-admin') return next();
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    next();
  };
};
