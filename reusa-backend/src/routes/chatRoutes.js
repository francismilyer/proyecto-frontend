const router = require("express").Router();
const chatCtrl = require("../controllers/chatController");
const { requireAuth } = require("../middlewares/auth");

router.get("/conversations", requireAuth, chatCtrl.getConversations);
router.get("/conversations/unread-count", requireAuth, chatCtrl.getUnreadCount);
router.get("/conversations/:conversationId/messages", requireAuth, chatCtrl.getMessages);
router.post("/conversations/:conversationId/messages", requireAuth, chatCtrl.sendMessage);
router.post("/conversations/:conversationId/read", requireAuth, chatCtrl.markAsRead);

module.exports = router;