const pool = require("../config/db");

async function assertParticipant(conversationId, userId) {
  const [rows] = await pool.query(
    "SELECT * FROM conversations WHERE id = ? AND (donor_id = ? OR receiver_id = ?)",
    [conversationId, userId, userId]
  );
  return rows[0] || null;
}

// GET /api/conversations
exports.getConversations = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const [rows] = await pool.query(
      `SELECT c.*,
              p.title AS publication_title,
              p.image_url AS publication_image,
              p.status AS publication_status,
              CASE WHEN c.donor_id = ? THEN u_rec.id ELSE u_don.id END AS other_user_id,
              CASE WHEN c.donor_id = ? THEN u_rec.name ELSE u_don.name END AS other_user_name,
              CASE WHEN c.donor_id = ? THEN u_rec.is_releader ELSE u_don.is_releader END AS other_user_is_releader,
              (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message,
              (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id <> ? AND m.is_read = FALSE) AS unread_count
       FROM conversations c
       JOIN publications p ON p.id = c.publication_id
       JOIN users u_don ON u_don.id = c.donor_id
       JOIN users u_rec ON u_rec.id = c.receiver_id
       WHERE c.donor_id = ? OR c.receiver_id = ?
       ORDER BY COALESCE(last_message_at, c.updated_at) DESC`,
      [userId, userId, userId, userId, userId, userId]
    );

    res.json(rows);
  } catch (err) {
    next(err);
  }
};

// GET /api/conversations/unread-count
exports.getUnreadCount = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const [[row]] = await pool.query(
      `SELECT COUNT(*) AS unreadCount
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       WHERE (c.donor_id = ? OR c.receiver_id = ?)
         AND m.sender_id <> ?
         AND m.is_read = FALSE`,
      [userId, userId, userId]
    );

    res.json({ unreadCount: Number(row.unreadCount || 0) });
  } catch (err) {
    next(err);
  }
};

// GET /api/conversations/:conversationId/messages
exports.getMessages = async (req, res, next) => {
  try {
    const { conversationId } = req.params;
    const conv = await assertParticipant(conversationId, req.user.id);

    if (!conv) {
      return res.status(403).json({ message: "No tienes acceso a esta conversación" });
    }

    const [messages] = await pool.query(
      `SELECT m.*, u.name AS sender_name
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = ?
       ORDER BY m.created_at ASC, m.id ASC`,
      [conversationId]
    );

    res.json(messages);
  } catch (err) {
    next(err);
  }
};

// POST /api/conversations/:conversationId/messages
exports.sendMessage = async (req, res, next) => {
  try {
    const { conversationId } = req.params;
    const { body } = req.body;

    if (!body || !body.trim()) {
      return res.status(400).json({ message: "El mensaje no puede estar vacío" });
    }

    const conv = await assertParticipant(conversationId, req.user.id);
    if (!conv) {
      return res.status(403).json({ message: "No tienes acceso a esta conversación" });
    }

    const [result] = await pool.query(
      "INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?)",
      [conversationId, req.user.id, body.trim()]
    );

    await pool.query("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [
      conversationId,
    ]);

    const [rows] = await pool.query(
      `SELECT m.*, u.name AS sender_name
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.id = ?`,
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
    const conv = await assertParticipant(conversationId, req.user.id);

    if (!conv) {
      return res.status(403).json({ message: "No tienes acceso a esta conversación" });
    }

    await pool.query(
      "UPDATE messages SET is_read = TRUE WHERE conversation_id = ? AND sender_id <> ? AND is_read = FALSE",
      [conversationId, req.user.id]
    );

    res.json({ message: "Mensajes marcados como leídos" });
  } catch (err) {
    next(err);
  }
};