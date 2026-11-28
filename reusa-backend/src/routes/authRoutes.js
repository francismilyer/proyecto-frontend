const router = require("express").Router();
const authCtrl = require("../controllers/authController");
const { requireAuth, optionalAuth } = require("../middlewares/auth");
const upload = require("../middlewares/upload");

router.post("/auth/login", authCtrl.login);
router.post("/auth/register", authCtrl.register);
router.post("/users/me/verification", requireAuth, upload.any(), authCtrl.submitVerification);
router.get("/users/:userId/trust-profile", optionalAuth, authCtrl.getTrustProfile);

module.exports = router;