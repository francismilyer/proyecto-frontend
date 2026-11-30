const pool = require("../config/db");

// GET /api/conversations
exports.getConversations = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const [convs] = await pool.query(
      `SELECT c.id,
              c.publication_id,
              c.donor_id,
              c.receiver_id,
              c.receiver_id AS recipient_id,
              c.updated_at,
              p.title AS publication_title,
              p.status AS publication_status,
              ud.name AS donor_nickname,
              ur.name AS recipient_nickname,
              (SELECT COUNT(*)
               FROM messages m
               WHERE m.conversation_id = c.id
                 AND m.sender_id <> ?
                 AND m.is_read = 0) AS unread_count
       FROM conversations c
       JOIN publications p ON p.id = c.publication_id
       JOIN users ud ON ud.id = c.donor_id
       JOIN users ur ON ur.id = c.receiver_id
       WHERE c.donor_id = ? OR c.receiver_id = ?
       ORDER BY c.updated_at DESC, c.id DESC`,
      [userId, userId, userId]
    );

    if (convs.length === 0) {
      return res.json([]);
    }

    const convIds = convs.map((c) => c.id);
    const [allMessages] = await pool.query(
      `SELECT id, conversation_id, sender_id, body, is_read, created_at
       FROM messages
       WHERE conversation_id IN (?)
       ORDER BY id ASC`,
      [convIds]
    );

    const messagesByConv = {};
    for (const msg of allMessages) {
      if (!messagesByConv[msg.conversation_id]) {
        messagesByConv[msg.conversation_id] = [];
      }
      messagesByConv[msg.conversation_id].push(msg);
    }

    const result = convs.map((c) => ({
      ...c,
      unread_count: Number(c.unread_count || 0),
      re_points_reward: 30,
      is_active: c.publication_status !== "ENTREGADO",
      messages: messagesByConv[c.id] || [],
    }));

    res.json(result);
  } catch (err) {
    next(err);
  }
};

// GET /api/conversations/unread-count
exports.getUnreadCount = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const [rows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       WHERE (c.donor_id = ? OR c.receiver_id = ?)
         AND m.sender_id <> ?
         AND m.is_read = 0`,
      [userId, userId, userId]
    );
    res.json({ unread_count: Number(rows[0]?.total || 0) });
  } catch (err) {
    next(err);
  }
};

// GET /api/conversations/:conversationId/messages
exports.getMessages = async (req, res, next) => {
  try {
    const { conversationId } = req.params;
    const [rows] = await pool.query(
      `SELECT id, conversation_id, sender_id, body, is_read, created_at
       FROM messages
       WHERE conversation_id = ?
       ORDER BY id ASC`,
      [conversationId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
};

// POST /api/conversations/:conversationId/messages
exports.sendMessage = async (req, res, next) => {
  try {
    const { conversationId } = req.params;
    const senderId = req.user.id;
    const body = (req.body.body || req.body.text || req.body.message || "").trim();

    if (!body) {
      return res.status(400).json({ message: "El mensaje no puede estar vacío." });
    }

    const [result] = await pool.query(
      "INSERT INTO messages (conversation_id, sender_id, body, is_read) VALUES (?, ?, ?, 0)",
      [conversationId, senderId, body]
    );

    await pool.query(
      "UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [conversationId]
    );

    const [rows] = await pool.query(
      "SELECT id, conversation_id, sender_id, body, is_read, created_at FROM messages WHERE id = ?",
      [result.insertId]
    );

    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
};

// POST /api/conversations/:conversationId/read
exports.markAsRead = async (req, res, next) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;

    await pool.query(
      "UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND sender_id <> ?",
      [conversationId, userId]
    );

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};