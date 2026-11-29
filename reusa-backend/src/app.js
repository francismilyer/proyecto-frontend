const express = require("express");
const cors = require("cors");
const path = require("path");

const authRoutes = require("./routes/authRoutes");
const publicationsRoutes = require("./routes/publicationsRoutes");
const chatRoutes = require("./routes/chatRoutes");
const communityRoutes = require("./routes/communityRoutes");

const app = express();

app.use(cors());

// Límite de 25 MB para soportar imágenes en Base64 de hasta ~15 MB
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// Log de peticiones en terminal
app.use((req, _res, next) => {
  console.log(`[${req.method}] ${req.originalUrl}`);
  next();
});

app.use("/uploads", express.static(path.join(__dirname, "../uploads")));

// Rutas de autenticación y usuarios (soporta rutas con y sin prefijo interno)
app.use("/api/auth", authRoutes);
app.use("/api/users", authRoutes);
app.use("/api", authRoutes);

// Rutas de publicaciones y solicitudes
app.use("/api/publications", publicationsRoutes);
app.use("/api", publicationsRoutes);

// Rutas de chat y conversaciones
app.use("/api/conversations", chatRoutes);
app.use("/api", chatRoutes);

// Rutas comunitarias (centros, eventos, blog, reportes)
app.use("/api", communityRoutes);

// Middleware global de errores (incluye límite de tamaño de imagen)
app.use((err, _req, res, _next) => {
  console.error("ERROR BACKEND:", err);

  if (err.type === "entity.too.large" || err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      message: "La imagen es demasiado pesada. El tamaño máximo permitido es 15 MB.",
    });
  }

  res.status(err.status || 500).json({
    message: err.message || "Error interno del servidor",
  });
});

module.exports = app;