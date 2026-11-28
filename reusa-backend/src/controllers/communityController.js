const pool = require("../config/db");

// ================= CENTROS DE DONACIÓN =================
exports.getCenters = async (_req, res, next) => {
  try {
    const [rows] = await pool.query("SELECT * FROM donation_centers ORDER BY created_at DESC");
    res.json(rows);
  } catch (err) {
    next(err);
  }
};

exports.createCenter = async (req, res, next) => {
  try {
    const {
      name,
      description = null,
      address,
      city = null,
      schedule = null,
      accepted_items = null,
      contact_phone = null,
    } = req.body;

    if (!name || !address) {
      return res.status(400).json({ message: "Nombre y dirección son obligatorios" });
    }

    const [result] = await pool.query(
      `INSERT INTO donation_centers (name, description, address, city, schedule, accepted_items, contact_phone, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, description, address, city, schedule, accepted_items, contact_phone, req.user?.id || null]
    );

    const [rows] = await pool.query("SELECT * FROM donation_centers WHERE id = ?", [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
};

// ================= EVENTOS =================
exports.getEvents = async (req, res, next) => {
  try {
    const userId = req.user?.id || 0;

    const [rows] = await pool.query(
      `SELECT e.*,
              u.name AS organizer_name,
              (SELECT COUNT(*) FROM event_participants ep WHERE ep.event_id = e.id) AS participants_count,
              (SELECT ep.participation_role FROM event_participants ep WHERE ep.event_id = e.id AND ep.user_id = ? LIMIT 1) AS my_participation_role
       FROM events e
       JOIN users u ON u.id = e.created_by
       ORDER BY e.event_date ASC`,
      [userId]
    );

    res.json(rows);
  } catch (err) {
    next(err);
  }
};

exports.createEvent = async (req, res, next) => {
  try {
    const { title, description, event_date, location, capacity = null } = req.body;

    if (!title || !description || !event_date || !location) {
      return res.status(400).json({ message: "Título, descripción, fecha y ubicación son obligatorios" });
    }

    const [result] = await pool.query(
      "INSERT INTO events (title, description, event_date, location, capacity, created_by) VALUES (?, ?, ?, ?, ?, ?)",
      [title, description, event_date, location, capacity, req.user.id]
    );

    const [rows] = await pool.query("SELECT * FROM events WHERE id = ?", [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
};

exports.joinEvent = async (req, res, next) => {
  try {
    const { eventId } = req.params;
    const { participation_role = "ASISTENTE" } = req.body;

    const [events] = await pool.query("SELECT id, capacity FROM events WHERE id = ?", [eventId]);
    if (events.length === 0) {
      return res.status(404).json({ message: "Evento no encontrado" });
    }

    await pool.query(
      `INSERT INTO event_participants (event_id, user_id, participation_role)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE participation_role = VALUES(participation_role)`,
      [eventId, req.user.id, participation_role]
    );

    res.status(201).json({
      message: "Inscripción registrada",
      event_id: Number(eventId),
      participation_role,
    });
  } catch (err) {
    next(err);
  }
};

// ================= BLOG =================
exports.getBlogPosts = async (_req, res, next) => {
  try {
    const [posts] = await pool.query(
      `SELECT bp.*, u.name AS author_name, u.is_releader AS author_is_releader
       FROM blog_posts bp
       JOIN users u ON u.id = bp.author_id
       ORDER BY bp.created_at DESC`
    );

    const [comments] = await pool.query(
      `SELECT bc.*, u.name AS author_name
       FROM blog_comments bc
       JOIN users u ON u.id = bc.user_id
       ORDER BY bc.created_at ASC`
    );

    const commentsByPost = comments.reduce((acc, c) => {
      acc[c.post_id] = acc[c.post_id] || [];
      acc[c.post_id].push(c);
      return acc;
    }, {});

    const enriched = posts.map((post) => ({
      ...post,
      comments: commentsByPost[post.id] || [],
    }));

    res.json(enriched);
  } catch (err) {
    next(err);
  }
};

exports.createBlogPost = async (req, res, next) => {
  try {
    const { title, content, category = null, image_url = null } = req.body;

    if (!title || !content) {
      return res.status(400).json({ message: "Título y contenido son obligatorios" });
    }

    const [result] = await pool.query(
      "INSERT INTO blog_posts (author_id, title, content, category, image_url) VALUES (?, ?, ?, ?, ?)",
      [req.user.id, title, content, category, image_url]
    );

    const [rows] = await pool.query("SELECT * FROM blog_posts WHERE id = ?", [result.insertId]);
    res.status(201).json({ ...rows[0], comments: [] });
  } catch (err) {
    next(err);
  }
};

exports.addBlogComment = async (req, res, next) => {
  try {
    const { postId } = req.params;
    const { content } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ message: "El comentario no puede estar vacío" });
    }

    const [posts] = await pool.query("SELECT id FROM blog_posts WHERE id = ?", [postId]);
    if (posts.length === 0) {
      return res.status(404).json({ message: "Artículo no encontrado" });
    }

    const [result] = await pool.query(
      "INSERT INTO blog_comments (post_id, user_id, content) VALUES (?, ?, ?)",
      [postId, req.user.id, content.trim()]
    );

    const [rows] = await pool.query(
      `SELECT bc.*, u.name AS author_name
       FROM blog_comments bc
       JOIN users u ON u.id = bc.user_id
       WHERE bc.id = ?`,
      [result.insertId]
    );

    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
};