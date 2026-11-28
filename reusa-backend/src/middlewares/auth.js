const jwt = require("jsonwebtoken");
const pool = require("../config/db");

// Autenticación obligatoria
async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

    if (!token) {
      return res.status(401).json({ message: "Token de autenticación requerido" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const [rows] = await pool.query(
      "SELECT id, name, email, verification_status, re_points, is_releader FROM users WHERE id = ?",
      [decoded.id]
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: "Usuario no válido" });
    }

    req.user = rows[0];
    next();
  } catch (error) {
    return res.status(401).json({ message: "Token inválido o expirado" });
  }
}

// Autenticación opcional (para endpoints públicos que enriquecen datos si hay sesión)
async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

    if (token) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const [rows] = await pool.query(
        "SELECT id, name, email, verification_status, re_points, is_releader FROM users WHERE id = ?",
        [decoded.id]
      );
      if (rows.length > 0) req.user = rows[0];
    }
  } catch (_) {
    // Ignorar token inválido en rutas públicas
  }
  next();
}

// Verifica que el usuario tenga identidad aprobada antes de publicar
function requireVerified(req, res, next) {
  if (!req.user || req.user.verification_status !== "VERIFICADO") {
    return res.status(403).json({
      message: "Debes verificar tu perfil antes de crear una publicación",
    });
  }
  next();
}

module.exports = { requireAuth, optionalAuth, requireVerified };