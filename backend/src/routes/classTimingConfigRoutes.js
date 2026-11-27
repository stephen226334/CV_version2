const express = require('express');
const router = express.Router();
const classTimingConfigController = require('../controllers/classTimingConfigController');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');

// Protect all routes with auth and RBAC (ADMIN and DEAN)
router.use(authMiddleware);
router.use(roleMiddleware(['ADMIN', 'DEAN']));

// Timing config endpoints
router.get('/', classTimingConfigController.getTimingConfig);
router.post('/', classTimingConfigController.saveTimingConfig);

// Class subjects configuration summary & generator contract
router.get('/summary', classTimingConfigController.getConfigureClassSubjectsSummary);

module.exports = router;
