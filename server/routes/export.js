const express = require("express");
const router = express.Router();
const exportController = require("../controllers/exportController");

router.get("/", (req, res) => (
  String(req.query.format || "").toLowerCase() === "excel"
    ? exportController.exportExcel(req, res)
    : exportController.exportCsv(req, res)
));
router.get("/excel", exportController.exportExcel);
router.get("/csv", exportController.exportCsv);

module.exports = router;
