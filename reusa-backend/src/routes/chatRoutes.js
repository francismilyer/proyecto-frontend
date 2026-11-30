const express = require("express");
const router = express.Router();
const chatController = require("../controllers/chatController");
const { requireAuth } = require("../middlewares/auth");

router.get(["/", "/conversations"], requireAuth, chatController.getConversations);
router.get(["/unread-count", "/conversations/unread-count"], requireAuth, chatController.getUnreadCount);
router.get(["/:conversationId/messages", "/conversations/:conversationId/messages"], requireAuth, chatController.getMessages);
router.post(["/:conversationId/messages", "/conversations/:conversationId/messages"], requireAuth, chatController.sendMessage);
router.post(["/:conversationId/read", "/conversations/:conversationId/read"], requireAuth, chatController.markAsRead);

module.exports = router;