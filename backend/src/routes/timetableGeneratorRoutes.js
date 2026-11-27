const express = require('express');
const router = express.Router();
const timetableGeneratorController = require('../controllers/timetableGeneratorController');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');

// RBAC: Accessible to ADMIN only (Dean mode restricted to review & editing)
router.use(authMiddleware);
router.use(roleMiddleware(['ADMIN']));

// Session lifecycle
router.post('/session', timetableGeneratorController.startSession);
router.get('/active-session', timetableGeneratorController.getActiveSession);
router.get('/session/:id', timetableGeneratorController.getSession);
router.get('/session/:id/saved-timetables', timetableGeneratorController.getAllSavedTimetables);

// Generation & validation actions
router.post('/generate-draft', timetableGeneratorController.generateDraft);
router.post('/validate-draft', timetableGeneratorController.validateDraft);

// Save & replan actions
router.post('/save-draft', timetableGeneratorController.saveDraft);
router.post('/replan-scope', timetableGeneratorController.replanScope);
router.post('/save-and-continue', timetableGeneratorController.saveAndContinue);

// Stage 3: Consolidated Review, Revision & Controlled Publishing
router.get('/session/:id/validate-scope', timetableGeneratorController.validateSessionScope);
router.post('/session/:id/reopen-section', timetableGeneratorController.reopenSectionForEdit);
router.post('/session/:id/publish', timetableGeneratorController.publishSessionTimetables);

module.exports = router;
