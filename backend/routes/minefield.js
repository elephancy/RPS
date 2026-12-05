const express = require('express');
const { authenticate } = require('../middleware/auth');
const {
  getActiveRound,
  startRound,
  revealCell,
  cashOut
} = require('../controllers/minefieldController');

const router = express.Router();

router.get('/active',    authenticate, getActiveRound);
router.post('/start',    authenticate, startRound);
router.post('/reveal',   authenticate, revealCell);
router.post('/cashout',  authenticate, cashOut);

module.exports = router;
