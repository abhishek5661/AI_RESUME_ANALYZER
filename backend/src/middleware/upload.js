const multer = require("multer");
const ApiError = require("../utils/ApiError");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, callback) => {
    if (file.mimetype !== "application/pdf") {
      return callback(ApiError.badRequest("Only PDF files are allowed"));
    }

    callback(null, true);
  },
});

function uploadPdf(fieldName) {
  const singleUpload = upload.single(fieldName);

  return (req, res, next) => {
    singleUpload(req, res, (err) => {
      if (err) return next(err);
      if (!req.file) return next(ApiError.badRequest("A PDF file is required"));
      next();
    });
  };
}

module.exports = { uploadPdf };