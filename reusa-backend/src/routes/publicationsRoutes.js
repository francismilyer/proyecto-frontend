const router = require("express").Router();
const pubCtrl = require("../controllers/publicationsController");
const { requireAuth, optionalAuth, requireVerified } = require("../middlewares/auth");

router.get("/publications", optionalAuth, pubCtrl.getFeed);
router.get("/publications/:id", optionalAuth, pubCtrl.getById);
router.get("/users/:userId/publications", optionalAuth, pubCtrl.getUserPublications);

router.post("/publications", requireAuth, requireVerified, pubCtrl.create);
router.post("/publications/:publicationId/requests", requireAuth, pubCtrl.createRequest);
router.get("/publications/:publicationId/requests", requireAuth, pubCtrl.getRequests);

router.post("/requests/:requestId/approve", requireAuth, pubCtrl.approveRequest);
router.post("/requests/:requestId/reject", requireAuth, pubCtrl.rejectRequest);

router.post("/publications/:publicationId/cancel-reservation", requireAuth, pubCtrl.cancelReservation);
router.post("/publications/:publicationId/confirm-delivery", requireAuth, pubCtrl.confirmDelivery);

module.exports = router;