const express = require('express');
const multer = require('multer');
const router = express.Router();
const excelTimetableController = require('../controllers/excelTimetableController');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const { errorResponse } = require('../utils/response');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      return cb(null, true);
    }
    return cb(new Error('Only .xlsx and .xls workbooks are supported.'));
  }
});

router.use(authMiddleware);
router.use(roleMiddleware(['ADMIN']));

router.post('/parse', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return errorResponse(res, err.message || 'Excel upload failed.', 400, null, {
        code: 'UPLOAD_FAILED'
      });
    }
    return excelTimetableController.parseUpload(req, res, next);
  });
});
router.get('/sample', excelTimetableController.downloadSampleWorkbook);
router.get('/preset', excelTimetableController.downloadSampleWorkbook);
router.get('/latest', excelTimetableController.getLatestJob);
router.get('/jobs', excelTimetableController.listJobs);
router.get('/jobs/:id', excelTimetableController.getJob);
router.put('/jobs/:id/rows', excelTimetableController.updateRows);
router.post('/jobs/:id/generate', excelTimetableController.generateJob);
router.post('/jobs/:id/save-section', excelTimetableController.saveSectionEdits);
router.post('/jobs/:id/publish', excelTimetableController.publishJob);

module.exports = router;
