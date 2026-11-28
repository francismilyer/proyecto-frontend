const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../config/db");

function signToken(userId) {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
}

function mapVerificationStatus(dbStatus) {
  if (dbStatus === "VERIFICADO") return "verified";
  if (dbStatus === "PENDIENTE") return "pending";
  return "unverified";
}

function formatUser(u, stats = {}) {
  const isVerified = u.verification_status === "VERIFICADO";
  return {
    id: u.id,
    name: u.name,
    nickname: u.name,
    email: u.email,
    phone: u.phone || null,
    city: u.city || null,
    approx_zone_name: u.city || "Centro de Valera · Trujillo",
    approx_lat: 9.3188,
    approx_lng: -70.6042,
    avatar_url: u.avatar_url || null,
    role: "user",
    verification_status: mapVerificationStatus(u.verification_status),
    is_verified: isVerified,
    re_points: Number(u.re_points || 0),
    is_releader: Boolean(u.is_releader),
    completed_donations_count: Number(stats.completed_deliveries || 0),
    completed_received_count: Number(stats.items_received || 0),
    negative_reports_count: 0,
    created_at: u.created_at,
  };
}

exports.register = async (req, res, next) => {
  try {
    const nickname = (req.body.nickname || req.body.name || req.body.nombre || "")
      .trim()
      .replace(/^@+/, "");
    const email = (req.body.email || req.body.correo || "").trim().toLowerCase();
    const password = req.body.password || req.body.contrasena;
    const zoneName = req.body.approx_zone_name || req.body.city || req.body.ciudad || null;
    const phone = req.body.phone || req.body.telefono || null;

    if (!nickname || !email || !password) {
      return res.status(400).json({ message: "Nickname, correo y contraseña requeridos" });
    }

    const [existing] = await pool.query(
      "SELECT email, name FROM users WHERE LOWER(email) = ? OR LOWER(name) = ?",
      [email, nickname.toLowerCase()]
    );
    if (existing.length > 0) {
      const emailTaken = existing.some((u) => u.email.toLowerCase() === email);
      return res.status(409).json({
        message: emailTaken
          ? "Este correo electrónico ya está registrado."
          : "Este @nickname ya está en uso, elige otro.",
      });
    }

    const password_hash = await bcrypt.hash(String(password), 10);
    const [result] = await pool.query(
      "INSERT INTO users (name, email, password_hash, phone, city) VALUES (?, ?, ?, ?, ?)",
      [nickname, email, password_hash, phone, zoneName]
    );

    const [rows] = await pool.query("SELECT * FROM users WHERE id = ?", [result.insertId]);
    const token = signToken(result.insertId);

    res.status(201).json({
      token,
      user: formatUser(rows[0]),
    });
  } catch (err) {
    next(err);
  }
};

exports.login = async (req, res, next) => {
  try {
    const identifier = (
      req.body.email ||
      req.body.nickname ||
      req.body.identifier ||
      req.body.correo ||
      ""
    )
      .trim()
      .replace(/^@+/, "")
      .toLowerCase();
    const password = req.body.password || req.body.contrasena;

    if (!identifier || !password) {
      return res.status(400).json({ message: "Correo/usuario y contraseña requeridos" });
    }

    const [rows] = await pool.query(
      "SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(name) = ?",
      [identifier, identifier]
    );
    if (rows.length === 0) {
      return res.status(401).json({ message: "Credenciales inválidas" });
    }

    const user = rows[0];
    const valid = await bcrypt.compare(String(password), user.password_hash);
    if (!valid) {
      return res.status(401).json({ message: "Credenciales inválidas" });
    }

    const token = signToken(user.id);
    res.json({
      token,
      user: formatUser(user),
    });
  } catch (err) {
    next(err);
  }
};

exports.submitVerification = async (req, res, next) => {
  try {
    console.log("VERIFICATION BODY:", req.body, "FILES:", req.files?.map((f) => f.fieldname));

    const legalName =
      req.body.full_name ||
      req.body.legal_name ||
      req.body.nombre_completo ||
      req.body.name ||
      null;
    const documentNumber =
      req.body.document_number ||
      req.body.id_number ||
      req.body.numero_documento ||
      req.body.cedula ||
      null;

    const files = req.files || [];
    const docFile = files[0] || null;
    const selfieFile = files[1] || null;

    if (!docFile) {
      return res.status(400).json({ message: "Debes adjuntar la foto del documento de identidad" });
    }

    const docUrl = `/uploads/${docFile.filename}`;
    const selfieUrl = selfieFile ? `/uploads/${selfieFile.filename}` : null;

    await pool.query(
      `UPDATE users
       SET verification_status = 'VERIFICADO',
           legal_name = COALESCE(?, legal_name),
           document_number = COALESCE(?, document_number),
           verification_doc_url = ?,
           selfie_doc_url = COALESCE(?, selfie_doc_url)
       WHERE id = ?`,
      [legalName, documentNumber, docUrl, selfieUrl, req.user.id]
    );

    const [rows] = await pool.query("SELECT * FROM users WHERE id = ?", [req.user.id]);
    const formattedUser = formatUser(rows[0]);

    res.json({
      message: "Identidad verificada exitosamente",
      verification_status: "verified",
      is_verified: true,
      user: formattedUser,
    });
  } catch (err) {
    next(err);
  }
};

exports.getTrustProfile = async (req, res, next) => {
  try {
    const { userId } = req.params;

    const [users] = await pool.query("SELECT * FROM users WHERE id = ?", [userId]);
    if (users.length === 0) {
      return res.status(404).json({ message: "Usuario no encontrado" });
    }

    const [[stats]] = await pool.query(
      `SELECT
        COUNT(*) AS total_publications,
        SUM(CASE WHEN status = 'ENTREGADO' THEN 1 ELSE 0 END) AS completed_deliveries,
        SUM(CASE WHEN status = 'DISPONIBLE' THEN 1 ELSE 0 END) AS active_publications
       FROM publications WHERE user_id = ?`,
      [userId]
    );

    const [[received]] = await pool.query(
      `SELECT COUNT(*) AS items_received
       FROM publications WHERE reserved_by_user_id = ? AND status = 'ENTREGADO'`,
      [userId]
    );

    const formatted = formatUser(users[0], {
      completed_deliveries: stats.completed_deliveries,
      items_received: received.items_received,
    });

    res.json({
      ...formatted,
      stats: {
        total_publications: Number(stats.total_publications || 0),
        completed_deliveries: Number(stats.completed_deliveries || 0),
        active_publications: Number(stats.active_publications || 0),
        items_received: Number(received.items_received || 0),
      },
    });
  } catch (err) {
    next(err);
  }
};