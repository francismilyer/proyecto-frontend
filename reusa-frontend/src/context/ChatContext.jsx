import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "./AuthContext";
import { chatService } from "../services/chatService";

function mapConversationToThread(conv, currentUserId) {
  const isDonor = Number(conv.donor_id) === Number(currentUserId);
  const peerId = isDonor ? conv.receiver_id : conv.donor_id;
  const peerNickname = isDonor
    ? conv.recipient_nickname
    : conv.donor_nickname;

  const mappedMessages = Array.isArray(conv.messages)
    ? conv.messages.map((m) => {
        const isMine = Number(m.sender_id) === Number(currentUserId);
        const senderNick = isMine
          ? isDonor
            ? conv.donor_nickname
            : conv.recipient_nickname
          : peerNickname;

        return {
          id: m.id,
          sender: senderNick || (isMine ? "yo" : "vecino"),
          sender_id: m.sender_id,
          text: m.body,
          body: m.body,
          timestamp: m.created_at,
          created_at: m.created_at,
          read: Boolean(m.is_read),
          fromPeer: !isMine,
        };
      })
    : [];

  return {
    id: conv.id,
    publication_id: conv.publication_id,
    publication_title: conv.publication_title || "Artículo en ReUsa",
    publication_status: conv.publication_status || "RESERVADO",
    re_points_reward: conv.re_points_reward || 30,
    donor_id: conv.donor_id,
    donor_nickname: conv.donor_nickname,
    recipient_id: conv.receiver_id ?? conv.recipient_id,
    recipient_nickname: conv.recipient_nickname,
    peer_id: peerId,
    peer_nickname: peerNickname || "vecino",
    peer_avatar: null,
    peer_zone: "Valera, Trujillo",
    unreadCount: Number(conv.unread_count || 0),
    messages: mappedMessages,
  };
}

const ChatContext = createContext(null);

export function ChatProvider({ children }) {
  const { token, user, isAuthenticated } = useAuth();

  const [threads, setThreads] = useState([]);
  const [messageRequests, setMessageRequests] = useState([]);
  const [activeThreadId, setActiveThreadId] = useState(null);
  const [isChatOpen, setIsChatOpen] = useState(false);

  const pendingTargetRef = useRef(null);

  // Limpiar hilos de demostración antiguos de localStorage
  useEffect(() => {
    try {
      localStorage.removeItem("reusa_chat_threads_v2");
      localStorage.removeItem("reusa_chat_requests_v1");
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, []);

  const refreshThreads = useCallback(async () => {
    if (!isAuthenticated || !token) {
      setThreads([]);
      setActiveThreadId(null);
      return [];
    }

    try {
      const res = await chatService.getConversations(token);
      const list = Array.isArray(res) ? res : res?.conversations || [];
      const mapped = list.map((conv) => mapConversationToThread(conv, user?.id));

      setThreads(mapped);

      if (pendingTargetRef.current !== null) {
        const target = pendingTargetRef.current;
        const found = mapped.find(
          (t) =>
            Number(t.id) === Number(target) ||
            Number(t.publication_id) === Number(target)
        );
        if (found) {
          setActiveThreadId(found.id);
          pendingTargetRef.current = null;
        }
      } else {
        setActiveThreadId((prev) => {
          if (prev && mapped.some((t) => Number(t.id) === Number(prev))) {
            return prev;
          }
          return mapped[0]?.id || null;
        });
      }

      return mapped;
    } catch (err) {
      console.error("Error sincronizando conversaciones:", err);
      return [];
    }
  }, [isAuthenticated, token, user?.id]);

  // Carga inicial + polling cada 3 segundos para mensajes y badge en tiempo real
  useEffect(() => {
    if (!isAuthenticated || !token) {
      setThreads([]);
      setActiveThreadId(null);
      return;
    }

    refreshThreads();
    const interval = setInterval(() => {
      refreshThreads();
    }, 3000);

    return () => clearInterval(interval);
  }, [isAuthenticated, token, refreshThreads]);

  const totalUnreadCount = useMemo(() => {
    return threads.reduce(
      (acc, thread) => acc + Math.max(0, Number(thread.unreadCount || 0)),
      0
    );
  }, [threads]);

  const markThreadAsRead = useCallback(
    async (threadId) => {
      if (!threadId) return;

      setThreads((prev) =>
        prev.map((thread) => {
          if (Number(thread.id) !== Number(threadId)) return thread;
          return {
            ...thread,
            unreadCount: 0,
            messages: Array.isArray(thread.messages)
              ? thread.messages.map((msg) => ({ ...msg, read: true }))
              : [],
          };
        })
      );

      if (token) {
        chatService.markAsRead(threadId, token).catch(() => {});
      }
    },
    [token]
  );

  const markAllAsRead = useCallback(() => {
    threads.forEach((t) => {
      if (t.unreadCount > 0 && token) {
        chatService.markAsRead(t.id, token).catch(() => {});
      }
    });
    setThreads((prev) =>
      prev.map((thread) => ({
        ...thread,
        unreadCount: 0,
        messages: Array.isArray(thread.messages)
          ? thread.messages.map((msg) => ({ ...msg, read: true }))
          : [],
      }))
    );
  }, [threads, token]);

  const openChat = useCallback(
    (targetId = null) => {
      setIsChatOpen(true);

      if (targetId !== null) {
        pendingTargetRef.current = targetId;
        const found = threads.find(
          (t) =>
            Number(t.id) === Number(targetId) ||
            Number(t.publication_id) === Number(targetId)
        );
        if (found) {
          setActiveThreadId(found.id);
          markThreadAsRead(found.id);
          pendingTargetRef.current = null;
          return;
        }
      }

      const fallbackId = activeThreadId || threads[0]?.id || null;
      if (fallbackId) {
        setActiveThreadId(fallbackId);
        markThreadAsRead(fallbackId);
      }
    },
    [activeThreadId, threads, markThreadAsRead]
  );

  const closeChat = useCallback(() => {
    setIsChatOpen(false);
  }, []);

  const selectThread = useCallback(
    (threadId) => {
      setActiveThreadId(threadId);
      markThreadAsRead(threadId);
    },
    [markThreadAsRead]
  );

  const sendMessage = useCallback(
    async (text, currentNickname = "yo", threadIdOverride = null) => {
      const targetThreadId = threadIdOverride || activeThreadId;
      const cleanText = text?.trim();
      if (!cleanText || !targetThreadId || !token) return;

      try {
        const saved = await chatService.sendMessage(
          targetThreadId,
          cleanText,
          token
        );

        const newMsg = {
          id: saved?.id || `msg-${Date.now()}`,
          sender: user?.nickname || currentNickname,
          sender_id: user?.id,
          text: saved?.body || cleanText,
          body: saved?.body || cleanText,
          timestamp: saved?.created_at || new Date().toISOString(),
          created_at: saved?.created_at || new Date().toISOString(),
          read: true,
          fromPeer: false,
        };

        setThreads((prev) =>
          prev.map((thread) => {
            if (Number(thread.id) !== Number(targetThreadId)) return thread;
            return {
              ...thread,
              unreadCount: 0,
              messages: [...(thread.messages || []), newMsg],
            };
          })
        );
      } catch (err) {
        console.error("Error enviando mensaje:", err);
      }
    },
    [activeThreadId, token, user]
  );

  const acceptMessageRequest = useCallback((requestId) => {
    setMessageRequests((prev) => prev.filter((r) => r.id !== requestId));
  }, []);

  const declineMessageRequest = useCallback((requestId) => {
    setMessageRequests((prev) => prev.filter((r) => r.id !== requestId));
  }, []);

  const value = useMemo(
    () => ({
      threads,
      messageRequests,
      activeThreadId,
      isChatOpen,
      totalUnreadCount,
      refreshThreads,
      openChat,
      closeChat,
      selectThread,
      markThreadAsRead,
      markAllAsRead,
      sendMessage,
      acceptMessageRequest,
      declineMessageRequest,
    }),
    [
      threads,
      messageRequests,
      activeThreadId,
      isChatOpen,
      totalUnreadCount,
      refreshThreads,
      openChat,
      closeChat,
      selectThread,
      markThreadAsRead,
      markAllAsRead,
      sendMessage,
      acceptMessageRequest,
      declineMessageRequest,
    ]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) {
    throw new Error("useChat debe usarse dentro de un ChatProvider");
  }
  return ctx;
}