// src/app.js
const express = require("express");
const cors = require("cors");
const path = require("path");

const authRoutes = require("./routes/authRoutes");
const publicationsRoutes = require("./routes/publicationsRoutes");
const chatRoutes = require("./routes/chatRoutes");
const communityRoutes = require("./routes/communityRoutes");

const app = express();

app.use(cors());
app.use(express.json());

// Ver en consola cada petición que llega desde el frontend
app.use((req, _res, next) => {
  console.log(`[${req.method}] ${req.originalUrl}`, req.body);
  next();
});
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));

app.use("/api", authRoutes);
app.use("/api", publicationsRoutes);
app.use("/api", chatRoutes);
app.use("/api", communityRoutes);

// Manejador centralizado de errores (formato { message } esperado por apiClient.js)
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({
    message: err.message || "Error interno del servidor",
  });
});

module.exports = app;