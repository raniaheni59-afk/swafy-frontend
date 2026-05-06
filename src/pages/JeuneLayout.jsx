import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import API from "../services/api";
import PublicationCard from "../components/PublicationCard";
import Chatbot from "../components/Chatbot";
import JeuneContact from "./JeuneContact";
import "./JeuneLayout.css";

const BACKEND =
  API.defaults.baseURL?.split("/api")[0] ||
  "https://debat-jeune-production.up.railway.app";

const getAvatar = (photo, sexe) => {
  if (photo) return photo.startsWith("http") ? photo : `${BACKEND}/${photo}`;
  return sexe === "femme"
    ? "https://randomuser.me/api/portraits/women/44.jpg"
    : "https://randomuser.me/api/portraits/men/44.jpg";
};

const PAGES = {
  HOME: "home",
  MESSAGES: "messages",
  NOTIFICATIONS: "notifications",
  SETTINGS: "settings",
  PUBLIER: "publier",
  CALENDRIER: "calendrier",
  LIVE: "live",
};

/* ─── Toast helper ─────────────────────────────── */
let _toastId = 0;

/* ═══════════════════════════════════════════════
   PUBLICATION FORM COMPONENT
═══════════════════════════════════════════════ */
const PublierForm = ({ user, onPublished }) => {
  const [contenu, setContenu] = useState("");
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaPreview, setMediaPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef();

  const handleMedia = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setMediaFile(file);
    setMediaPreview({ url: URL.createObjectURL(file), type: file.type });
  };

  const removeMedia = () => {
    setMediaFile(null);
    setMediaPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleSubmit = async () => {
    if (!contenu.trim() && !mediaFile) return;
    try {
      setLoading(true);
      const fd = new FormData();
      fd.append("contenu_publication", contenu);
      if (mediaFile) fd.append("media", mediaFile);
      await API.post("/publications", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setContenu("");
      removeMedia();
      onPublished?.();
    } catch (err) {
      console.error("Publish error:", err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="jl-pub-form">
      <div className="jl-pub-form-header">
        <img
          src={getAvatar(user?.photo_user, user?.sexe)}
          className="jl-pub-form-avatar"
          alt="avatar"
          onError={(e) =>
            (e.target.src = "https://randomuser.me/api/portraits/men/44.jpg")
          }
        />
        <textarea
          className="jl-pub-form-field"
          placeholder="Quoi de neuf ? Partagez avec la communauté…"
          value={contenu}
          onChange={(e) => setContenu(e.target.value)}
          rows={1}
        />
      </div>

      {mediaPreview && (
        <div className="jl-pub-media-preview" style={{ margin: "14px 24px 0" }}>
          {mediaPreview.type.startsWith("image") ? (
            <img src={mediaPreview.url} alt="preview" />
          ) : (
            <video src={mediaPreview.url} controls />
          )}
          <button className="jl-pub-media-remove" onClick={removeMedia}>
            ✕
          </button>
        </div>
      )}

      <div className="jl-pub-form-divider" />

      <div className="jl-pub-form-actions">
        <input
          type="file"
          accept="image/*,video/*"
          ref={fileRef}
          style={{ display: "none" }}
          onChange={handleMedia}
        />
        <button
          className="jl-pub-form-attach"
          onClick={() => fileRef.current?.click()}
        >
          🖼 Photo / Vidéo
        </button>
        <button className="jl-pub-form-attach">
          😊 Humeur
        </button>
        <button
          className="jl-pub-form-submit"
          onClick={handleSubmit}
          disabled={loading || (!contenu.trim() && !mediaFile)}
        >
          {loading ? "Publication…" : "Publier →"}
        </button>
      </div>
    </div>
  );
};

/* ═══════════════════════════════════════════════
   MAIN LAYOUT
═══════════════════════════════════════════════ */
const JeuneLayout = () => {
  const [user] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("user")) || null;
    } catch {
      return null;
    }
  });

  const navigate = useNavigate();
  const [activePage, setActivePage] = useState(PAGES.HOME);
  const [publications, setPublications] = useState([]);
  const [loading, setLoading] = useState(true);

  /* Sidebar */
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const lastScrollY = useRef(0);
  const prevDir = useRef(null);

  /* Badges */
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [notifications, setNotifications] = useState([]);

  /* Highlighted post from URL param */
  const [highlightedPub, setHighlightedPub] = useState(null);

  /* Toasts */
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);

  const toast = useCallback((msg, type = "success") => {
    const id = ++toastIdRef.current;
    setToasts((p) => [...p, { id, msg, type }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 3500);
  }, []);

  /* ── Socket ── */
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    const socket = io(BACKEND, { auth: { token }, transports: ["websocket"] });
    socket.on("connect_error", (err) =>
      console.error("Socket error:", err.message)
    );
    return () => socket.disconnect();
  }, []);

  /* ── Scroll → sidebar auto-hide (like AdminDashboard) ── */
  useEffect(() => {
    const el = document.querySelector(".jl-scroll");
    if (!el) return;
    const onScroll = () => {
      const y = el.scrollTop;
      const dir = y > lastScrollY.current ? "down" : "up";
      if (dir !== prevDir.current && y > 80) {
        setSidebarVisible(dir === "up");
        prevDir.current = dir;
      }
      lastScrollY.current = y;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [activePage]);

  /* ── Fetch publications ── */
  const fetchPublications = useCallback(async () => {
    try {
      setLoading(true);
      const res = await API.get("/publications");
      setPublications(Array.isArray(res.data) ? res.data : []);
    } catch {
      setPublications([]);
    } finally {
      setLoading(false);
    }
  }, []);

  /* ── Fetch notifications ── */
  const fetchNotifications = useCallback(async () => {
    try {
      const res = await API.get("/notifications");
      const notifs = Array.isArray(res.data) ? res.data : [];
      setNotifications(notifs);
      setUnreadNotifs(notifs.filter((n) => !n.is_read).length);
    } catch {}
  }, []);

  useEffect(() => {
    fetchPublications();
    fetchNotifications();
    const params = new URLSearchParams(window.location.search);
    const pubId = params.get("publication");
    if (pubId) {
      setHighlightedPub(parseInt(pubId));
      setTimeout(() => {
        const el = document.getElementById(`pub-${pubId}`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 1000);
    }
  }, []);

  const handleLogout = () => {
    toast("Déconnexion…");
    setTimeout(() => {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      window.location.href = "/login";
    }, 800);
  };

  const markNotifRead = async (id) => {
    try {
      await API.put(`/notifications/${id}/read`);
      fetchNotifications();
    } catch {}
  };

  const goTo = (page) => {
    setActivePage(page);
    // reset scroll position
    lastScrollY.current = 0;
    prevDir.current = null;
  };

  /* ── Nav items ── */
  const NAV_ITEMS = [
    { icon: "⌂", label: "Accueil", page: PAGES.HOME },
    {
      icon: "✉",
      label: "Messages",
      page: PAGES.MESSAGES,
      badge: unreadMessages || null,
    },
    { icon: "+", label: "Publier", page: PAGES.PUBLIER },
    { icon: "📅", label: "Calendrier", page: PAGES.CALENDRIER },
    { icon: "◉", label: "Live", page: PAGES.LIVE, isLive: true },
    {
      icon: "🔔",
      label: "Notifications",
      page: PAGES.NOTIFICATIONS,
      badge: unreadNotifs || null,
    },
    { icon: "⚙", label: "Paramètres", path: "/settings" },
  ];

  const handleNav = (item) => {
    if (item.page) { goTo(item.page); return; }
    if (item.path) navigate(item.path);
  };

  /* ── Render page content ── */
  const renderContent = () => {
    /* MESSAGES – handled below as full-height */
    if (activePage === PAGES.MESSAGES) return null;

    /* NOTIFICATIONS */
    if (activePage === PAGES.NOTIFICATIONS)
      return (
        <div>
          <h2
            style={{
              fontSize: 20,
              fontWeight: 800,
              marginBottom: 20,
              color: "#fff",
              letterSpacing: -0.3,
            }}
          >
            🔔 Notifications
          </h2>
          {notifications.length === 0 ? (
            <div className="jl-empty">
              <span style={{ fontSize: 36 }}>🔕</span>
              <p>Aucune notification</p>
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id_notification}
                className={`jl-notif-item ${n.is_read ? "read" : "unread"}`}
                onClick={() => markNotifRead(n.id_notification)}
              >
                <div style={{ fontSize: 20 }}>
                  {n.type_notification === "new_post"
                    ? "📝"
                    : n.type_notification === "publication_comment"
                    ? "💬"
                    : "🔔"}
                </div>
                <div style={{ flex: 1 }}>
                  <p
                    style={{
                      color: "#fff",
                      fontSize: 13.5,
                      fontWeight: n.is_read ? 400 : 700,
                    }}
                  >
                    {n.message}
                  </p>
                  <p
                    style={{
                      color: "rgba(255,255,255,0.5)",
                      fontSize: 11.5,
                      marginTop: 3,
                    }}
                  >
                    {new Date(n.created_at).toLocaleString("fr-FR")}
                  </p>
                </div>
                {!n.is_read && <div className="jl-notif-dot" />}
              </div>
            ))
          )}
        </div>
      );

    /* PUBLIER */
    if (activePage === PAGES.PUBLIER)
      return (
        <div>
          <h2
            style={{
              fontSize: 20,
              fontWeight: 800,
              marginBottom: 20,
              color: "#fff",
              letterSpacing: -0.3,
            }}
          >
            ✦ Nouvelle Publication
          </h2>
          <PublierForm
            user={user}
            onPublished={() => {
              toast("✅ Publication partagée !");
              goTo(PAGES.HOME);
              fetchPublications();
            }}
          />
        </div>
      );

    /* CALENDRIER */
    if (activePage === PAGES.CALENDRIER)
      return (
        <div className="jl-empty">
          <span style={{ fontSize: 48 }}>📅</span>
          <p style={{ fontWeight: 700, fontSize: 16 }}>Calendrier</p>
          <p>Bientôt disponible</p>
        </div>
      );

    /* LIVE */
    if (activePage === PAGES.LIVE)
      return (
        <div className="jl-empty">
          <span style={{ fontSize: 48 }}>◉</span>
          <p style={{ fontWeight: 700, fontSize: 16 }}>Live — Débats en direct</p>
          <p>Rejoignez une session ou créez la vôtre</p>
        </div>
      );

    /* SETTINGS */
    if (activePage === PAGES.SETTINGS)
      return (
        <div className="jl-empty">
          <span style={{ fontSize: 48 }}>⚙</span>
          <p style={{ fontWeight: 700, fontSize: 16 }}>Paramètres</p>
        </div>
      );

    /* HOME */
    return (
      <>
        {/* Welcome */}
        <section className="jl-welcome">
          <div className="jl-welcome-text">
            <p className="jl-welcome-tag">Tableau de bord</p>
            <h1 className="jl-welcome-h1">
              Bonjour, <span>{user?.prenom_user || "Jeune"}</span> 👋
            </h1>
            <p className="jl-welcome-sub">
              Bienvenue dans votre espace — explorez, publiez, débattez.
            </p>
          </div>
          <div className="jl-welcome-art">
            <div className="jl-welcome-ring r1" />
            <div className="jl-welcome-ring r2" />
            <div className="jl-welcome-ring r3" />
          </div>
        </section>

        {/* Stats */}
        <div className="jl-stats">
          {[
            {
              label: "Profil",
              sub: "Compte actif",
              icon: "👤",
              color: "#a78bfa",
              action: () => navigate("/profile"),
            },
            {
              label: "Publications",
              sub: `${publications?.length || 0} posts`,
              icon: "✦",
              color: "#60a5fa",
              action: () => goTo(PAGES.PUBLIER),
            },
            {
              label: "Live",
              sub: "Débats en direct",
              icon: "◉",
              color: "#f472b6",
              action: () => goTo(PAGES.LIVE),
            },
            {
              label: "Messages",
              sub: unreadMessages ? `${unreadMessages} non lus` : "Aucun message",
              icon: "✉",
              color: "#34d399",
              action: () => goTo(PAGES.MESSAGES),
            },
          ].map((card, i) => (
            <div
              key={i}
              className="jl-stat-card"
              onClick={card.action}
              style={{
                "--accent": card.color,
                animationDelay: `${i * 0.08}s`,
                cursor: card.action ? "pointer" : "default",
              }}
            >
              <div className="jl-stat-icon">{card.icon}</div>
              <div>
                <p className="jl-stat-label">{card.label}</p>
                <p className="jl-stat-sub">{card.sub}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Banners */}
        <div className="jl-banners">
          <div className="jl-banner jl-banner-live">
            <div className="jl-banner-body">
              <span className="jl-banner-tag">EN DIRECT</span>
              <h2>
                Sessions Live
                <br />
                Interactives
              </h2>
              <button className="jl-banner-btn" onClick={() => goTo(PAGES.LIVE)}>
                Rejoindre →
              </button>
            </div>
            <img
              src="https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=300&q=80"
              alt="live"
              className="jl-banner-img"
            />
          </div>
          <div className="jl-banner jl-banner-enquete">
            <div className="jl-banner-body">
              <span className="jl-banner-tag">NOUVEAU</span>
              <h2>
                Participez aux
                <br />
                Enquêtes
              </h2>
              <button className="jl-banner-btn">Participer →</button>
            </div>
            <img
              src="https://images.unsplash.com/photo-1606326608606-aa0b62935f2b?w=300&q=80"
              alt="enquete"
              className="jl-banner-img"
            />
          </div>
        </div>

        {/* Quick publish */}
        <PublierForm
          user={user}
          onPublished={() => {
            toast("✅ Publication partagée !");
            fetchPublications();
          }}
        />

        {/* Feed */}
        <section>
          <div className="jl-feed-header">
            <h2 className="jl-feed-title">Fil d'actualité</h2>
          </div>
          {loading ? (
            <div className="jl-loading">
              <div className="jl-spinner" />
              <p>Chargement…</p>
            </div>
          ) : publications.length === 0 ? (
            <div className="jl-empty">
              <span style={{ fontSize: 40 }}>✦</span>
              <p>Aucune publication pour le moment</p>
            </div>
          ) : (
            publications.map((pub) => (
              <div
                key={pub.id_publication}
                id={`pub-${pub.id_publication}`}
                className={
                  highlightedPub === pub.id_publication ? "jl-highlighted" : ""
                }
              >
                <PublicationCard
                  publication={pub}
                  onUpdate={fetchPublications}
                />
              </div>
            ))
          )}
        </section>
      </>
    );
  };

  /* ═══════════════ RENDER ═══════════════ */
  return (
    <div className="jl-root">
      {/* Background orbs */}
      <div className="jl-orb jl-orb1" />
      <div className="jl-orb jl-orb2" />
      <div className="jl-orb jl-orb3" />

      {/* Toasts */}
      <div className="jl-toast-box">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="jl-toast"
            style={{
              borderLeftColor:
                t.type === "error"
                  ? "#ef4444"
                  : t.type === "warning"
                  ? "#f59e0b"
                  : "#7c5cbf",
            }}
          >
            {t.msg}
          </div>
        ))}
      </div>

      {/* FAB — visible when sidebar hidden on desktop */}
      {!sidebarVisible && (
        <button className="jl-fab" onClick={() => setSidebarVisible(true)}>
          ☰
        </button>
      )}

      {/* ── SIDEBAR ── */}
      <aside className={`jl-sidebar ${sidebarVisible ? "visible" : "hidden"}`}>
        <div
          className="jl-sidebar-logo"
          onClick={() => setSidebarVisible(!sidebarVisible)}
        >
          <div className="jl-logo-icon">S</div>
          <span className="jl-logo-text">Swafy</span>
        </div>

        <nav className="jl-nav">
          {NAV_ITEMS.map((item, idx) => (
            <button
              key={idx}
              className={`jl-nav-item ${
                activePage === item.page ? "active" : ""
              }`}
              onClick={() => handleNav(item)}
            >
              <span className="jl-nav-icon">
                {item.isLive ? (
                  <span className="jl-badge-live">LIVE</span>
                ) : (
                  item.icon
                )}
              </span>
              <span className="jl-nav-label">{item.label}</span>
              {item.badge ? (
                <span className="jl-badge">{item.badge}</span>
              ) : null}
            </button>
          ))}
        </nav>

        <button className="jl-logout" onClick={handleLogout}>
          <span>↩</span>
          <span>Déconnexion</span>
        </button>
      </aside>

      {/* ── MAIN ── */}
      <main className={`jl-main ${sidebarVisible ? "" : "sidebar-hidden"}`}>
        {/* Mobile topbar */}
        <div className="jl-topbar">
          <button
            className="jl-burger"
            onClick={() => setSidebarVisible(!sidebarVisible)}
          >
            ☰
          </button>
          <span className="jl-topbar-title">Swafy</span>
          <div
            className="jl-topbar-avatar"
            onClick={() => navigate("/profile")}
          >
            <img
              src={getAvatar(user?.photo_user, user?.sexe)}
              alt="avatar"
              onError={(e) =>
                (e.target.src =
                  "https://randomuser.me/api/portraits/men/44.jpg")
              }
            />
          </div>
        </div>

        {/* Content */}
        {activePage === PAGES.MESSAGES ? (
          <div style={{ flex: 1, overflow: "hidden" }}>
            <JeuneContact />
          </div>
        ) : (
          <div className="jl-scroll">
            <div className="jl-content-area">{renderContent()}</div>
          </div>
        )}
      </main>

      {/* ── RIGHT SIDEBAR ── */}
      {activePage !== PAGES.MESSAGES && (
        <aside className="jl-right">
          <div
            className="jl-profile-card"
            onClick={() => navigate("/profile")}
          >
            <img
              src={getAvatar(user?.photo_user, user?.sexe)}
              alt="avatar"
              className="jl-profile-avatar"
              onError={(e) =>
                (e.target.src =
                  "https://randomuser.me/api/portraits/men/44.jpg")
              }
            />
            <div className="jl-profile-info">
              <p className="jl-profile-name">
                {user?.prenom_user} {user?.nom_user}
              </p>
              <p className="jl-profile-email">{user?.email_user}</p>
              <span className="jl-profile-role">Jeune membre · Swafy</span>
            </div>
            <span className="jl-profile-arrow">→</span>
          </div>

          <div className="jl-chatbot-wrap">
            <Chatbot />
          </div>
        </aside>
      )}
    </div>
  );
};

export default JeuneLayout;
