const pool = require("../config/db");

const REPOINTS_DONOR_DELIVERY = 50;
const REPOINTS_RECEIVER_DELIVERY = 20;
const RELEADER_POINTS_THRESHOLD = 200;

function normalizeCondition(raw) {
  if (!raw) return "BUEN_ESTADO";
  const val = String(raw).trim().toUpperCase().replace(/\s+/g, "_");
  if (["NUEVO", "NEW"].includes(val)) return "NUEVO";
  if (["COMO_NUEVO", "LIKE_NEW"].includes(val)) return "COMO_NUEVO";
  if (["USADO", "USED", "ACEPTABLE"].includes(val)) return "USADO";
  return "BUEN_ESTADO";
}

function formatPublication(row) {
  return {
    ...row,
    approx_zone_name: row.location || "Centro de Valera · Trujillo",
    owner_nickname: row.owner_name,
    owner_is_verified: row.owner_verification_status === "VERIFICADO",
    owner_is_releader: Boolean(row.owner_is_releader),
  };
}

// GET /api/publications (Lista DISPONIBLE y RESERVADO; excluye ENTREGADO)
exports.getFeed = async (req, res, next) => {
  try {
    const { category, search, status, location, condition } = req.query;

    const conditions = ["p.status IN ('DISPONIBLE', 'RESERVADO')"];
    const params = [];

    if (status && ["DISPONIBLE", "RESERVADO"].includes(status.toUpperCase())) {
      conditions.push("p.status = ?");
      params.push(status.toUpperCase());
    }
    if (category) {
      conditions.push("p.category = ?");
      params.push(category);
    }
    if (condition) {
      conditions.push("p.item_condition = ?");
      params.push(normalizeCondition(condition));
    }
    if (location) {
      conditions.push("p.location LIKE ?");
      params.push(`%${location}%`);
    }
    if (search) {
      conditions.push("(p.title LIKE ? OR p.description LIKE ?)");
      params.push(`%${search}%`, `%${search}%`);
    }

    const sql = `
      SELECT p.*,
             u.name AS owner_name,
             u.verification_status AS owner_verification_status,
             u.re_points AS owner_re_points,
             u.is_releader AS owner_is_releader,
             (SELECT COUNT(*) FROM publication_requests r WHERE r.publication_id = p.id AND r.status = 'PENDIENTE') AS pending_requests_count
      FROM publications p
      JOIN users u ON u.id = p.user_id
      WHERE ${conditions.join(" AND ")}
      ORDER BY p.created_at DESC
    `;

    const [rows] = await pool.query(sql, params);
    res.json(rows.map(formatPublication));
  } catch (err) {
    next(err);
  }
};

// GET /api/publications/:id (Incluye ENTREGADO)
exports.getById = async (req, res, next) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS owner_name,
              u.city AS owner_city,
              u.verification_status AS owner_verification_status,
              u.re_points AS owner_re_points,
              u.is_releader AS owner_is_releader
       FROM publications p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Publicación no encontrada" });
    }

    const publication = formatPublication(rows[0]);

    if (req.user) {
      const [myReq] = await pool.query(
        "SELECT * FROM publication_requests WHERE publication_id = ? AND requester_id = ? ORDER BY id DESC LIMIT 1",
        [id, req.user.id]
      );
      publication.my_request = myReq[0] || null;

      const [conv] = await pool.query(
        "SELECT id FROM conversations WHERE publication_id = ? AND (donor_id = ? OR receiver_id = ?) LIMIT 1",
        [id, req.user.id, req.user.id]
      );
      publication.conversation_id = conv[0]?.id || null;
    }

    res.json(publication);
  } catch (err) {
    next(err);
  }
};

// GET /api/users/:userId/publications
exports.getUserPublications = async (req, res, next) => {
  try {
    const { userId } = req.params;

    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS owner_name,
              u.verification_status AS owner_verification_status,
              u.re_points AS owner_re_points,
              u.is_releader AS owner_is_releader
       FROM publications p
       JOIN users u ON u.id = p.user_id
       WHERE p.user_id = ? OR p.reserved_by_user_id = ?
       ORDER BY p.created_at DESC`,
      [userId, userId]
    );

    res.json(rows.map(formatPublication));
  } catch (err) {
    next(err);
  }
};

// POST /api/publications (Requiere usuario verificado)
exports.create = async (req, res, next) => {
  try {
    console.log("CREATE PUBLICATION BODY KEYS:", Object.keys(req.body));

    const title = (req.body.title || req.body.titulo || req.body.name || "").trim();
    const description = (req.body.description || req.body.descripcion || "").trim();
    const category = (req.body.category || req.body.categoria || "General").trim();
    const item_condition = normalizeCondition(
      req.body.item_condition || req.body.condition || req.body.estado
    );
    const location =
      req.body.location ||
      req.body.approx_zone_name ||
      req.body.zone_name ||
      req.user.city ||
      null;
    const image_url =
      req.body.image_url ||
      req.body.image ||
      req.body.imagen ||
      (Array.isArray(req.body.images) ? req.body.images[0] : null) ||
      null;
    const MAX_BASE64_LENGTH = 20 * 1024 * 1024; // ~15 MB en archivo binario
    if (typeof image_url === "string" && image_url.length > MAX_BASE64_LENGTH) {
      return res.status(413).json({
        message: "La imagen excede el tamaño máximo de 15 MB. Selecciona una imagen más ligera.",
      });
    }
    
    if (!title || !description) {
      console.log("CREATE PUBLICATION FALTAN DATOS:", {
        title,
        description,
        receivedKeys: Object.keys(req.body),
      });
      return res.status(400).json({
        message: "Título y descripción son obligatorios",
        received: Object.keys(req.body),
      });
    }

    const [result] = await pool.query(
      `INSERT INTO publications (user_id, title, description, category, item_condition, location, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, title, description, category, item_condition, location, image_url]
    );

    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS owner_name,
              u.verification_status AS owner_verification_status,
              u.re_points AS owner_re_points,
              u.is_releader AS owner_is_releader
       FROM publications p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?`,
      [result.insertId]
    );

    res.status(201).json(formatPublication(rows[0]));
  } catch (err) {
    next(err);
  }
};

// POST /api/publications/:publicationId/requests
exports.createRequest = async (req, res, next) => {
  try {
    const { publicationId } = req.params;
    const message = (req.body.message || req.body.mensaje || "").trim();

    if (!message) {
      return res.status(400).json({ message: "El mensaje inicial es obligatorio" });
    }

    const [pubs] = await pool.query("SELECT * FROM publications WHERE id = ?", [publicationId]);
    if (pubs.length === 0) {
      return res.status(404).json({ message: "Publicación no encontrada" });
    }

    const pub = pubs[0];
    if (pub.user_id === req.user.id) {
      return res.status(400).json({ message: "No puedes solicitar tu propia publicación" });
    }
    if (pub.status !== "DISPONIBLE") {
      return res.status(400).json({ message: "Esta publicación ya no está disponible" });
    }

    const [existing] = await pool.query(
      "SELECT id FROM publication_requests WHERE publication_id = ? AND requester_id = ? AND status IN ('PENDIENTE', 'APROBADA')",
      [publicationId, req.user.id]
    );
    if (existing.length > 0) {
      return res.status(409).json({ message: "Ya enviaste una solicitud para esta publicación" });
    }

    const [result] = await pool.query(
      "INSERT INTO publication_requests (publication_id, requester_id, message) VALUES (?, ?, ?)",
      [publicationId, req.user.id, message]
    );

    const [rows] = await pool.query("SELECT * FROM publication_requests WHERE id = ?", [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
};

// GET /api/publications/:publicationId/requests
exports.getRequests = async (req, res, next) => {
  try {
    const { publicationId } = req.params;

    const [pubs] = await pool.query("SELECT user_id FROM publications WHERE id = ?", [publicationId]);
    if (pubs.length === 0) {
      return res.status(404).json({ message: "Publicación no encontrada" });
    }
    if (pubs[0].user_id !== req.user.id) {
      return res.status(403).json({ message: "Solo el donante puede ver las solicitudes" });
    }

    const [rows] = await pool.query(
      `SELECT r.*,
              u.name AS requester_name,
              u.name AS requester_nickname,
              u.city AS requester_city,
              u.verification_status AS requester_verification_status,
              (u.verification_status = 'VERIFICADO') AS requester_is_verified,
              u.re_points AS requester_re_points,
              u.is_releader AS requester_is_releader
       FROM publication_requests r
       JOIN users u ON u.id = r.requester_id
       WHERE r.publication_id = ?
       ORDER BY r.created_at DESC`,
      [publicationId]
    );

    res.json(rows);
  } catch (err) {
    next(err);
  }
};

// POST /api/requests/:requestId/approve -> Pasa a RESERVADO y habilita chat
exports.approveRequest = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { requestId } = req.params;
    await conn.beginTransaction();

    const [reqRows] = await conn.query(
      `SELECT r.*, p.user_id AS donor_id, p.status AS pub_status
       FROM publication_requests r
       JOIN publications p ON p.id = r.publication_id
       WHERE r.id = ? FOR UPDATE`,
      [requestId]
    );

    if (reqRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: "Solicitud no encontrada" });
    }

    const request = reqRows[0];
    if (request.donor_id !== req.user.id) {
      await conn.rollback();
      return res.status(403).json({ message: "No autorizado para aprobar esta solicitud" });
    }
    if (request.pub_status !== "DISPONIBLE") {
      await conn.rollback();
      return res.status(400).json({ message: "La publicación no está disponible" });
    }

    await conn.query("UPDATE publication_requests SET status = 'APROBADA' WHERE id = ?", [requestId]);
    await conn.query(
      "UPDATE publication_requests SET status = 'RECHAZADA' WHERE publication_id = ? AND id <> ? AND status = 'PENDIENTE'",
      [request.publication_id, requestId]
    );

    await conn.query(
      "UPDATE publications SET status = 'RESERVADO', reserved_by_user_id = ? WHERE id = ?",
      [request.requester_id, request.publication_id]
    );

    await conn.query(
      `INSERT INTO conversations (publication_id, donor_id, receiver_id)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE updated_at = CURRENT_TIMESTAMP`,
      [request.publication_id, request.donor_id, request.requester_id]
    );

    const [convRows] = await conn.query(
      "SELECT id FROM conversations WHERE publication_id = ? AND donor_id = ? AND receiver_id = ?",
      [request.publication_id, request.donor_id, request.requester_id]
    );
    const conversationId = convRows[0].id;

    await conn.query(
      "INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?)",
      [conversationId, request.requester_id, request.message]
    );

    await conn.commit();
    res.json({
      message: "Solicitud aprobada. Publicación reservada y chat habilitado.",
      publication_id: request.publication_id,
      conversation_id: conversationId,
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

    const [rows] = await pool.query(
      `SELECT r.*, p.user_id AS donor_id
       FROM publication_requests r
       JOIN publications p ON p.id = r.publication_id
       WHERE r.id = ?`,
      [requestId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Solicitud no encontrada" });
    }
    if (rows[0].donor_id !== req.user.id) {
      return res.status(403).json({ message: "No autorizado para rechazar esta solicitud" });
    }

    await pool.query("UPDATE publication_requests SET status = 'RECHAZADA' WHERE id = ?", [requestId]);
    res.json({ message: "Solicitud rechazada" });
  } catch (err) {
    next(err);
  }
};

// POST /api/publications/:publicationId/cancel-reservation -> Vuelve a DISPONIBLE
exports.cancelReservation = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { publicationId } = req.params;
    await conn.beginTransaction();

    const [pubs] = await conn.query("SELECT * FROM publications WHERE id = ? FOR UPDATE", [publicationId]);
    if (pubs.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: "Publicación no encontrada" });
    }

    const pub = pubs[0];
    if (pub.user_id !== req.user.id && pub.reserved_by_user_id !== req.user.id) {
      await conn.rollback();
      return res.status(403).json({ message: "No autorizado para cancelar esta reserva" });
    }
    if (pub.status !== "RESERVADO") {
      await conn.rollback();
      return res.status(400).json({ message: "La publicación no tiene una reserva activa" });
    }

    await conn.query(
      "UPDATE publications SET status = 'DISPONIBLE', reserved_by_user_id = NULL WHERE id = ?",
      [publicationId]
    );
    await conn.query(
      "UPDATE publication_requests SET status = 'CANCELADA' WHERE publication_id = ? AND status = 'APROBADA'",
      [publicationId]
    );

    await conn.commit();
    res.json({ message: "Reserva cancelada. La publicación vuelve a estar DISPONIBLE." });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};

// POST /api/publications/:publicationId/confirm-delivery -> ENTREGADO + RePoints + ReLeader
exports.confirmDelivery = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { publicationId } = req.params;
    await conn.beginTransaction();

    const [pubs] = await conn.query("SELECT * FROM publications WHERE id = ? FOR UPDATE", [publicationId]);
    if (pubs.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: "Publicación no encontrada" });
    }

    const pub = pubs[0];
    if (pub.user_id !== req.user.id) {
      await conn.rollback();
      return res.status(403).json({ message: "Solo el donante puede confirmar la entrega" });
    }
    if (pub.status !== "RESERVADO" || !pub.reserved_by_user_id) {
      await conn.rollback();
      return res.status(400).json({ message: "La publicación debe estar en estado RESERVADO" });
    }

    await conn.query("UPDATE publications SET status = 'ENTREGADO' WHERE id = ?", [publicationId]);
    await conn.query(
      "UPDATE publication_requests SET status = 'COMPLETADA' WHERE publication_id = ? AND status = 'APROBADA'",
      [publicationId]
    );

    await conn.query("UPDATE users SET re_points = re_points + ? WHERE id = ?", [
      REPOINTS_DONOR_DELIVERY,
      pub.user_id,
    ]);
    await conn.query("UPDATE users SET re_points = re_points + ? WHERE id = ?", [
      REPOINTS_RECEIVER_DELIVERY,
      pub.reserved_by_user_id,
    ]);

    const [donorRows] = await conn.query(
      "SELECT id, re_points, is_releader, verification_status FROM users WHERE id = ?",
      [pub.user_id]
    );
    const donor = donorRows[0];
    let promotedToReLeader = false;

    if (
      !donor.is_releader &&
      donor.verification_status === "VERIFICADO" &&
      donor.re_points >= RELEADER_POINTS_THRESHOLD
    ) {
      await conn.query("UPDATE users SET is_releader = TRUE WHERE id = ?", [donor.id]);
      promotedToReLeader = true;
    }

    await conn.commit();
    res.json({
      message: "Entrega confirmada exitosamente",
      points_awarded: REPOINTS_DONOR_DELIVERY,
      total_re_points: donor.re_points,
      is_releader: donor.is_releader || promotedToReLeader,
      promoted_to_releader: promotedToReLeader,
    });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};