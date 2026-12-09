const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/groupReactionController');

const router = express.Router();
const parseIngestBody = express.raw({
  type: 'application/json',
  verify: (req, _res, buffer) => { req.rawBody = buffer; },
});

router.post('/ingest', parseIngestBody, controller.ingest);
router.get('/leaderboard', controller.leaderboard);

router.use('/admin', authenticate, authorize('admin', 'game-master'), express.json());
router.get('/admin/state', controller.adminState);
router.patch('/admin/participants/:participantKey', controller.updateParticipant);
router.delete('/admin/participants/:participantKey', controller.deleteParticipant);
router.put('/admin/config', controller.updateConfig);
router.post('/admin/simulate', controller.simulate);

module.exports = router;
