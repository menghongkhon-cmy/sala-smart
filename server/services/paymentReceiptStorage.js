const multer = require('multer');

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (req, file, callback) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return callback(new Error('Receipt must be a PNG, JPEG, or WebP image'));
    }
    callback(null, true);
  },
});

function receivePaymentReceipt(req, res, next) {
  upload.single('receipt')(req, res, error => {
    if (!error) return next();

    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Receipt image must be 5 MB or smaller' });
    }
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Upload one receipt image only' });
    }
    if (error.message === 'Receipt must be a PNG, JPEG, or WebP image') {
      return res.status(400).json({ error: error.message });
    }
    next(error);
  });
}

module.exports = {
  receivePaymentReceipt,
};
