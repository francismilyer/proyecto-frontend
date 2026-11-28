const router = require("express").Router();
const commCtrl = require("../controllers/communityController");
const { requireAuth, optionalAuth } = require("../middlewares/auth");

// Centers
router.get("/centers", optionalAuth, commCtrl.getCenters);
router.post("/centers", requireAuth, commCtrl.createCenter);

// Events
router.get("/events", optionalAuth, commCtrl.getEvents);
router.post("/events", requireAuth, commCtrl.createEvent);
router.post("/events/:eventId/join", requireAuth, commCtrl.joinEvent);

// Blog
router.get("/blog", optionalAuth, commCtrl.getBlogPosts);
router.post("/blog", requireAuth, commCtrl.createBlogPost);
router.post("/blog/:postId/comments", requireAuth, commCtrl.addBlogComment);

module.exports = router;