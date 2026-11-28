CREATE DATABASE IF NOT EXISTS repoints_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE repoints_db;

-- 1. Usuarios y sistema de confianza (Verificación, RePoints, ReLeader)
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(30) NULL,
  city VARCHAR(100) NULL,
  avatar_url VARCHAR(255) NULL,
  verification_status ENUM('NO_VERIFICADO', 'PENDIENTE', 'VERIFICADO') NOT NULL DEFAULT 'NO_VERIFICADO',
  verification_doc_url VARCHAR(255) NULL,
  re_points INT NOT NULL DEFAULT 0,
  is_releader BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 2. Publicaciones de donación
CREATE TABLE publications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT NOT NULL,
  category VARCHAR(80) NOT NULL,
  item_condition ENUM('NUEVO', 'COMO_NUEVO', 'BUEN_ESTADO', 'USADO') DEFAULT 'BUEN_ESTADO',
  location VARCHAR(150) NULL,
  image_url VARCHAR(255) NULL,
  status ENUM('DISPONIBLE', 'RESERVADO', 'ENTREGADO') NOT NULL DEFAULT 'DISPONIBLE',
  reserved_by_user_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_pub_owner FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_pub_receiver FOREIGN KEY (reserved_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_pub_status (status),
  INDEX idx_pub_category (category)
);

-- 3. Solicitudes de reserva sobre una publicación
CREATE TABLE publication_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  publication_id INT NOT NULL,
  requester_id INT NOT NULL,
  message TEXT NOT NULL,
  status ENUM('PENDIENTE', 'APROBADA', 'RECHAZADA', 'CANCELADA', 'COMPLETADA') NOT NULL DEFAULT 'PENDIENTE',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_req_pub FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE,
  CONSTRAINT fk_req_user FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 4. Conversaciones (se habilitan al aprobar una solicitud)
CREATE TABLE conversations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  publication_id INT NOT NULL,
  donor_id INT NOT NULL,
  receiver_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_conv_pub_users (publication_id, donor_id, receiver_id),
  CONSTRAINT fk_conv_pub FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE,
  CONSTRAINT fk_conv_donor FOREIGN KEY (donor_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_conv_receiver FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 5. Mensajes del chat
CREATE TABLE messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT NOT NULL,
  sender_id INT NOT NULL,
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_msg_conv FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_msg_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_msg_conv_read (conversation_id, is_read)
);

-- 6. Centros de donación
CREATE TABLE donation_centers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  description TEXT NULL,
  address VARCHAR(255) NOT NULL,
  city VARCHAR(100) NULL,
  schedule VARCHAR(120) NULL,
  accepted_items TEXT NULL,
  contact_phone VARCHAR(40) NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_center_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 7. Eventos comunitarios
CREATE TABLE events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  event_date DATETIME NOT NULL,
  location VARCHAR(200) NOT NULL,
  capacity INT NULL,
  created_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_event_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
);

-- 8. Participantes en eventos
CREATE TABLE event_participants (
  id INT AUTO_INCREMENT PRIMARY KEY,
  event_id INT NOT NULL,
  user_id INT NOT NULL,
  participation_role VARCHAR(80) NOT NULL,
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_event_user (event_id, user_id),
  CONSTRAINT fk_ep_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  CONSTRAINT fk_ep_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 9. Publicaciones del Blog
CREATE TABLE blog_posts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  author_id INT NOT NULL,
  title VARCHAR(180) NOT NULL,
  content TEXT NOT NULL,
  category VARCHAR(80) NULL,
  image_url VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_blog_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 10. Comentarios del Blog
CREATE TABLE blog_comments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  post_id INT NOT NULL,
  user_id INT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_comment_post FOREIGN KEY (post_id) REFERENCES blog_posts(id) ON DELETE CASCADE,
  CONSTRAINT fk_comment_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);