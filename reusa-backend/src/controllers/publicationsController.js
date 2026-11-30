const pool = require("../config/db");

let cachedPubColumns = null;
async function getPubColumns() {
  if (cachedPubColumns) return cachedPubColumns;
  const [cols] = await pool.query("SHOW COLUMNS FROM publications");
  cachedPubColumns = new Set(cols.map((c) => c.Field));
  return cachedPubColumns;
}

function formatPublication(row) {
  let parsedTags = [];
  if (Array.isArray(row.tags)) {
    parsedTags = row.tags;
  } else if (typeof row.tags === "string" && row.tags.trim()) {
    try {
      parsedTags = JSON.parse(row.tags);
    } catch {
      parsedTags = row.tags.split(",").map((t) => t.trim()).filter(Boolean);
    }
  }

  return {
    ...row,
    tags: parsedTags,
    approx_zone_name: row.location || "Centro de Valera · Trujillo",
    zone_name: row.location || "Centro de Valera · Trujillo",
    author_id: row.user_id,
    author_nickname: row.owner_name,
    owner_nickname: row.owner_name,
    author_is_verified: row.owner_verification_status === "VERIFICADO",
    owner_is_verified: row.owner_verification_status === "VERIFICADO",
    author_re_points: row.owner_re_points ?? 0,
    owner_re_points: row.owner_re_points ?? 0,
    author_role: row.owner_is_releader ? "releader" : "user",
    owner_is_releader: Boolean(row.owner_is_releader),
    approved_applicant_id: row.reserved_by_user_id || null,
    pending_requests_count: Number(row.pending_requests_count || 0),
    images: row.image_url ? [row.image_url] : [],
  };
}

// GET /api/publications
exports.getFeed = async (req, res, next) => {
  try {
    const currentUserId = req.user?.id || 0;
    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS owner_name,
              u.verification_status AS owner_verification_status,
              u.re_points AS owner_re_points,
              u.is_releader AS owner_is_releader,
              (SELECT COUNT(*)
               FROM publication_requests pr
               WHERE pr.publication_id = p.id AND pr.status = 'PENDIENTE') AS pending_requests_count,
              (SELECT pr2.status
               FROM publication_requests pr2
               WHERE pr2.publication_id = p.id AND pr2.requester_id = ?
               ORDER BY pr2.id DESC LIMIT 1) AS my_request_status
       FROM publications p
       JOIN users u ON u.id = p.user_id
       ORDER BY p.id DESC`,
      [currentUserId]
    );

    res.json(rows.map(formatPublication));
  } catch (err) {
    next(err);
  }
};

// GET /api/publications/:id
exports.getById = async (req, res, next) => {
  try {
    const currentUserId = req.user?.id || 0;
    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS owner_name,
              u.verification_status AS owner_verification_status,
              u.re_points AS owner_re_points,
              u.is_releader AS owner_is_releader,
              (SELECT COUNT(*)
               FROM publication_requests pr
               WHERE pr.publication_id = p.id AND pr.status = 'PENDIENTE') AS pending_requests_count,
              (SELECT pr2.status
               FROM publication_requests pr2
               WHERE pr2.publication_id = p.id AND pr2.requester_id = ?
               ORDER BY pr2.id DESC LIMIT 1) AS my_request_status
       FROM publications p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?`,
      [currentUserId, req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Publicación no encontrada" });
    }

    res.json(formatPublication(rows[0]));
  } catch (err) {
    next(err);
  }
};

// GET /api/users/:userId/publications
exports.getUserPublications = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS owner_name,
              u.verification_status AS owner_verification_status,
              u.re_points AS owner_re_points,
              u.is_releader AS owner_is_releader,
              (SELECT COUNT(*)
               FROM publication_requests pr
               WHERE pr.publication_id = p.id AND pr.status = 'PENDIENTE') AS pending_requests_count
       FROM publications p
       JOIN users u ON u.id = p.user_id
       WHERE p.user_id = ?
       ORDER BY p.id DESC`,
      [req.params.userId]
    );

    res.json(rows.map(formatPublication));
  } catch (err) {
    next(err);
  }
};

// POST /api/publications
exports.create = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const [users] = await pool.query("SELECT * FROM users WHERE id = ?", [userId]);
    if (users.length === 0) {
      return res.status(404).json({ message: "Usuario no encontrado" });
    }
    if (users[0].verification_status !== "VERIFICADO") {
      return res.status(403).json({
        message: "Debes verificar tu identidad antes de publicar artículos.",
      });
    }

    const {
      title,
      description,
      category,
      item_condition,
      modality,
      trade_preference,
      size_scale,
      availability,
      tags,
      zone_name,
      location,
      lat,
      lng,
      re_points_reward,
      images,
      primary_image,
      image_url,
    } = req.body;

    if (!title || !description) {
      return res.status(400).json({ message: "Título y descripción son obligatorios." });
    }

    const finalImage =
      image_url ||
      primary_image ||
      (Array.isArray(images) && images.length > 0 ? images[0] : null);

    const MAX_BASE64_LENGTH = 20 * 1024 * 1024;
    if (typeof finalImage === "string" && finalImage.length > MAX_BASE64_LENGTH) {
      return res.status(413).json({
        message: "La imagen excede el tamaño máximo de 15 MB. Selecciona una imagen más ligera.",
      });
    }

    const validCols = await getPubColumns();
    const candidateData = {
      user_id: userId,
      title: title.trim(),
      description: description.trim(),
      category: category || "Otros",
      item_condition: item_condition || "Buen estado",
      modality: modality || "Donación",
      trade_preference: trade_preference || null,
      size_scale: size_scale || "M",
      availability: availability || "Hora y fecha por acordar",
      tags: Array.isArray(tags) ? JSON.stringify(tags) : null,
      location: (zone_name || location || users[0].city || "Valera, Trujillo").trim(),
      lat: lat ?? null,
      lng: lng ?? null,
      image_url: finalImage,
      status: "DISPONIBLE",
      re_points_reward: re_points_reward ?? 30,
    };

    const fields = [];
    const values = [];
    for (const [key, val] of Object.entries(candidateData)) {
      if (validCols.has(key)) {
        fields.push(key);
        values.push(val);
      }
    }

    const placeholders = fields.map(() => "?").join(", ");
    const [result] = await pool.query(
      `INSERT INTO publications (${fields.join(", ")}) VALUES (${placeholders})`,
      values
    );

    const [createdRows] = await pool.query(
      `SELECT p.*,
              u.name AS owner_name,
              u.verification_status AS owner_verification_status,
              u.re_points AS owner_re_points,
              u.is_releader AS owner_is_releader,
              0 AS pending_requests_count
       FROM publications p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?`,
      [result.insertId]
    );

    res.status(201).json(formatPublication(createdRows[0]));
  } catch (err) {
    next(err);
  }
};

// POST /api/publications/:publicationId/requests -> Solicitar un artículo
exports.createRequest = async (req, res, next) => {
  try {
    const publicationId = req.params.publicationId || req.params.id;
    const requesterId = req.user.id;
    const message = (
      req.body.message ||
      req.body.note ||
      req.body.comment ||
      req.body.body ||
      req.body.text ||
      "Hola, me interesa este artículo."
    ).trim();

    const [pubs] = await pool.query("SELECT * FROM publications WHERE id = ?", [publicationId]);
    if (pubs.length === 0) {
      return res.status(404).json({ message: "Publicación no encontrada" });
    }

    const pub = pubs[0];
    if (pub.user_id === requesterId) {
      return res.status(400).json({ message: "No puedes solicitar tu propia publicación." });
    }
    if (pub.status !== "DISPONIBLE") {
      return res.status(400).json({ message: "Este artículo ya no está disponible." });
    }

    const [existing] = await pool.query(
      "SELECT id FROM publication_requests WHERE publication_id = ? AND requester_id = ? AND status = 'PENDIENTE'",
      [publicationId, requesterId]
    );
    if (existing.length > 0) {
      return res.status(400).json({ message: "Ya enviaste una solicitud pendiente para este artículo." });
    }

    const [result] = await pool.query(
      `INSERT INTO publication_requests (publication_id, requester_id, message, status)
       VALUES (?, ?, ?, 'PENDIENTE')`,
      [publicationId, requesterId, message]
    );

    const [rows] = await pool.query(
      `SELECT pr.*, u.name AS requester_nickname, u.verification_status AS requester_verification_status, u.re_points AS requester_re_points
       FROM publication_requests pr
       JOIN users u ON u.id = pr.requester_id
       WHERE pr.id = ?`,
      [result.insertId]
    );

    res.status(201).json({
      ...rows[0],
      requester_is_verified: rows[0].requester_verification_status === "VERIFICADO",
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/publications/:publicationId/requests -> Listar solicitudes (para el dueño)
exports.getRequests = async (req, res, next) => {
  try {
    const publicationId = req.params.publicationId || req.params.id;

    const [rows] = await pool.query(
      `SELECT pr.*,
              u.name AS requester_nickname,
              u.city AS requester_city,
              u.verification_status AS requester_verification_status,
              u.re_points AS requester_re_points,
              u.is_releader AS requester_is_releader,
              (SELECT COUNT(*) FROM publications p1 WHERE p1.user_id = u.id AND p1.status = 'ENTREGADO') AS completed_donations_count,
              (SELECT COUNT(*) FROM publications p2 WHERE p2.reserved_by_user_id = u.id AND p2.status = 'ENTREGADO') AS completed_received_count,
              (SELECT COUNT(*) FROM reports rep WHERE rep.reported_user_id = u.id) AS negative_reports_count
       FROM publication_requests pr
       JOIN users u ON u.id = pr.requester_id
       WHERE pr.publication_id = ? AND pr.status = 'PENDIENTE'
       ORDER BY pr.id DESC`,
      [publicationId]
    );

    const formatted = rows.map((r) => {
      const isVerified = r.requester_verification_status === "VERIFICADO";
      const role = r.requester_is_releader ? "releader" : "user";
      return {
        ...r,
        applicant_id: r.requester_id,
        applicant_nickname: r.requester_nickname,
        initial_message: r.message,
        requester_is_verified: isVerified,
        applicant_is_verified: isVerified,
        requester_role: role,
        trust_profile: {
          id: r.requester_id,
          nickname: r.requester_nickname,
          is_verified: isVerified,
          role,
          re_points: r.requester_re_points ?? 0,
          completed_donations_count: Number(r.completed_donations_count || 0),
          completed_received_count: Number(r.completed_received_count || 0),
          negative_reports_count: Number(r.negative_reports_count || 0),
          approx_zone_name: r.requester_city || "Zona cercana",
        },
      };
    });

    res.json(formatted);
  } catch (err) {
    next(err);
  }
};

// POST /api/requests/:requestId/approve -> Aprobar solicitud y abrir chat
exports.approveRequest = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { requestId } = req.params;
    const donorId = req.user.id;

    await conn.beginTransaction();

    const [reqRows] = await conn.query(
      `SELECT pr.*, p.user_id AS donor_id, p.title AS publication_title
       FROM publication_requests pr
       JOIN publications p ON p.id = pr.publication_id
       WHERE pr.id = ? FOR UPDATE`,
      [requestId]
    );

    if (reqRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: "Solicitud no encontrada" });
    }

    const request = reqRows[0];
    if (request.donor_id !== donorId) {
      await conn.rollback();
      return res.status(403).json({ message: "Solo el dueño puede aprobar esta solicitud." });
    }

    await conn.query(
      "UPDATE publication_requests SET status = 'APROBADA' WHERE id = ?",
      [requestId]
    );

    await conn.query(
      "UPDATE publication_requests SET status = 'RECHAZADA' WHERE publication_id = ? AND id <> ? AND status = 'PENDIENTE'",
      [request.publication_id, requestId]
    );

    await conn.query(
      "UPDATE publications SET status = 'RESERVADO', reserved_by_user_id = ? WHERE id = ?",
      [request.requester_id, request.publication_id]
    );

    // Buscar o crear la conversación sin duplicar
    const [existingConv] = await conn.query(
      "SELECT id FROM conversations WHERE publication_id = ? AND donor_id = ? AND receiver_id = ?",
      [request.publication_id, donorId, request.requester_id]
    );

    let conversationId;
    if (existingConv.length > 0) {
      conversationId = existingConv[0].id;
      await conn.query(
        "UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [conversationId]
      );
    } else {
      const [convInsert] = await conn.query(
        "INSERT INTO conversations (publication_id, donor_id, receiver_id) VALUES (?, ?, ?)",
        [request.publication_id, donorId, request.requester_id]
      );
      conversationId = convInsert.insertId;
    }

    // Insertar el mensaje inicial del solicitante en el chat
    if (request.message) {
      await conn.query(
        "INSERT INTO messages (conversation_id, sender_id, body, is_read) VALUES (?, ?, ?, 0)",
        [conversationId, request.requester_id, request.message]
      );
    }

    const [convDetails] = await conn.query(
      `SELECT c.id, c.publication_id, c.donor_id, c.receiver_id,
              p.title AS publication_title, p.status AS publication_status,
              ud.name AS donor_nickname, ur.name AS recipient_nickname
       FROM conversations c
       JOIN publications p ON p.id = c.publication_id
       JOIN users ud ON ud.id = c.donor_id
       JOIN users ur ON ur.id = c.receiver_id
       WHERE c.id = ?`,
      [conversationId]
    );

    const [msgs] = await conn.query(
      "SELECT id, conversation_id, sender_id, body, is_read, created_at FROM messages WHERE conversation_id = ? ORDER BY id ASC",
      [conversationId]
    );

    await conn.commit();

    const conversation = {
      ...convDetails[0],
      recipient_id: convDetails[0].receiver_id,
      re_points_reward: 30,
      unread_count: 0,
      is_active: true,
      messages: msgs,
    };

    res.json({
      message: "Solicitud aprobada y chat habilitado",
      conversation,
      publication_id: request.publication_id,
      approved_applicant_id: request.requester_id,
    });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};

// POST /api/requests/:requestId/reject
exports.rejectRequest = async (req, res, next) => {
  try {
    const { requestId } = req.params;
    await pool.query(
      "UPDATE publication_requests SET status = 'RECHAZADA' WHERE id = ?",
      [requestId]
    );
    res.json({ message: "Solicitud rechazada" });
  } catch (err) {
    next(err);
  }
};

// POST /api/publications/:publicationId/cancel-reservation
exports.cancelReservation = async (req, res, next) => {
  try {
    const publicationId = req.params.publicationId || req.params.id;
    await pool.query(
      "UPDATE publications SET status = 'DISPONIBLE', reserved_by_user_id = NULL WHERE id = ?",
      [publicationId]
    );
    await pool.query(
      "UPDATE publication_requests SET status = 'CANCELADA' WHERE publication_id = ? AND status = 'APROBADA'",
      [publicationId]
    );
    res.json({ message: "Reserva cancelada" });
  } catch (err) {
    next(err);
  }
};

// POST /api/publications/:publicationId/confirm-delivery
exports.confirmDelivery = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const publicationId = req.params.publicationId || req.params.id;
    await conn.beginTransaction();

    const [pubs] = await conn.query("SELECT * FROM publications WHERE id = ? FOR UPDATE", [publicationId]);
    if (pubs.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: "Publicación no encontrada" });
    }

    const pub = pubs[0];
    await conn.query("UPDATE publications SET status = 'ENTREGADO' WHERE id = ?", [publicationId]);
    await conn.query(
      "UPDATE publication_requests SET status = 'COMPLETADA' WHERE publication_id = ? AND status = 'APROBADA'",
      [publicationId]
    );

    await conn.query(
      "UPDATE users SET re_points = re_points + 50, is_releader = (re_points + 50 >= 200) WHERE id = ?",
      [pub.user_id]
    );

    if (pub.reserved_by_user_id) {
      await conn.query(
        "UPDATE users SET re_points = re_points + 20, is_releader = (re_points + 20 >= 200) WHERE id = ?",
        [pub.reserved_by_user_id]
      );
    }

    await conn.commit();
    res.json({ message: "Entrega confirmada y RePoints acreditados" });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};