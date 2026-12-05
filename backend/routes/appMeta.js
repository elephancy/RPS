const express = require('express');
const { getVersion, downloadApk } = require('../controllers/appMetaController');

const router = express.Router();
router.get('/version', getVersion);
router.get('/download', downloadApk);

module.exports = router;
