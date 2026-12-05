const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { connection } = require('mongoose');
const {
  getMarket,
  getAssetHistory,
  initMarketBackground,
  buyAsset,
  sellAsset,
  claimDividends,
  prestige
} = require('../controllers/marketController');

function startMarket() {
  initMarketBackground().catch(err => console.error('Market startup failed:', err));
}

if (connection.readyState === 1) startMarket();
else connection.once('connected', startMarket);

router.get('/', authenticate, getMarket);
router.get('/:symbol/history', authenticate, getAssetHistory);
router.post('/buy', authenticate, buyAsset);
router.post('/sell', authenticate, sellAsset);
router.post('/dividends', authenticate, claimDividends);
router.post('/prestige', authenticate, prestige);

module.exports = router;
