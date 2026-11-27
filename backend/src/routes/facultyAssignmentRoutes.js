const express = require('express');
const router = express.Router();
const facultyAssignmentController = require('../controllers/facultyAssignmentController');
const {
  idParamValidator,
  facultyAssignmentCreateValidator,
  facultyAssignmentUpdateValidator,
  calculateRequirementsValidator
} = require('../validators/facultyAssignmentValidators');
const validateMiddleware = require('../middleware/validateMiddleware');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');

// Protect all assignment routes with authentication and role authorization (ADMIN, DEAN)
router.use(authMiddleware);
router.use(roleMiddleware(['ADMIN', 'DEAN']));

// Dynamic calculation & capacity summary endpoints
router.post(
  '/calculate-requirements',
  calculateRequirementsValidator,
  validateMiddleware,
  facultyAssignmentController.calculateRequirementsEndpoint
);

router.get(
  '/capacity-summary',
  facultyAssignmentController.getCapacitySummary
);

// CRUD routes
router.get('/', facultyAssignmentController.getAssignments);

router.get(
  '/:id',
  idParamValidator,
  validateMiddleware,
  facultyAssignmentController.getAssignmentById
);

router.post(
  '/',
  facultyAssignmentCreateValidator,
  validateMiddleware,
  facultyAssignmentController.createAssignment
);

router.put(
  '/:id',
  facultyAssignmentUpdateValidator,
  validateMiddleware,
  facultyAssignmentController.updateAssignment
);

router.patch(
  '/:id/status',
  idParamValidator,
  validateMiddleware,
  facultyAssignmentController.toggleAssignmentStatus
);

router.delete(
  '/bulk',
  facultyAssignmentController.bulkDeleteAssignments
);

router.delete(
  '/:id',
  idParamValidator,
  validateMiddleware,
  facultyAssignmentController.deleteAssignment
);

module.exports = router;
