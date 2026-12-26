package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/finall/chat-service/internal/auth"
	"github.com/finall/chat-service/internal/model"
	"github.com/finall/chat-service/internal/realtime"
	"github.com/finall/chat-service/internal/store"
)

type Server struct {
	store    *store.Store
	hub      *realtime.Hub
	verifier *auth.Verifier
	origins  []string
}

func NewServer(st *store.Store, hub *realtime.Hub, verifier *auth.Verifier, origins []string) *Server {
	return &Server{store: st, hub: hub, verifier: verifier, origins: origins}
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()

	// Health & Readiness (unauthenticated)
	mux.HandleFunc("GET /health", s.handleHealth)
	mux.HandleFunc("GET /ready", s.handleReady)

	// Channels (supports Channels / Chats / Groups)
	register := func(pattern string, fn func(http.ResponseWriter, *http.Request, *model.AuthContext)) {
		mux.HandleFunc(pattern, s.withAuth(fn))
	}

	register("GET /v1/channels", s.listChannels)
	register("GET /api/chat/channels", s.listChannels)
	register("POST /v1/channels", s.createChannel)
	register("POST /api/chat/channels", s.createChannel)

	register("GET /v1/channels/{id}/messages", s.listMessages)
	register("GET /api/chat/channels/{id}/messages", s.listMessages)
	register("POST /v1/channels/{id}/messages", s.sendMessage)
	register("POST /api/chat/channels/{id}/messages", s.sendMessage)
	register("POST /v1/channels/{id}/read-cursor", s.updateReadCursor)
	register("POST /api/chat/channels/{id}/read", s.updateReadCursor)

	register("PATCH /v1/messages/{id}", s.editMessage)
	register("PATCH /api/chat/messages/{id}", s.editMessage)
	register("DELETE /v1/messages/{id}", s.deleteMessage)
	register("DELETE /api/chat/messages/{id}", s.deleteMessage)
	register("POST /v1/messages/{id}/reactions", s.toggleReaction)
	register("POST /api/chat/messages/{id}/reactions", s.toggleReaction)

	// Saved contacts by Email ID
	register("GET /v1/contacts", s.listContacts)
	register("GET /api/chat/contacts", s.listContacts)
	register("POST /v1/contacts", s.saveContact)
	register("POST /api/chat/contacts", s.saveContact)
	register("DELETE /v1/contacts/{id}", s.deleteContact)
	register("DELETE /api/chat/contacts/{id}", s.deleteContact)
	register("POST /v1/contacts/{id}/start-chat", s.startContactChat)
	register("POST /api/chat/contacts/{id}/start-chat", s.startContactChat)

	// Search, Presence, Transactional Outbox & Realtime SSE Stream
	register("GET /v1/search/messages", s.searchMessages)
	register("GET /v1/presence", s.getPresence)
	register("POST /v1/presence/heartbeat", s.postHeartbeat)
	register("GET /v1/outbox", s.listOutbox)
	register("GET /v1/events", s.streamEvents)

	return s.withCORS(mux)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":          true,
		"service":     "nexus-chat-service-go",
		"connections": s.hub.ConnectionCount(),
		"time":        time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleReady(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ready": true})
}

func (s *Server) listChannels(w http.ResponseWriter, _ *http.Request, ac *model.AuthContext) {
	items := s.store.ListChannels(ac)
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "projects": []any{}, "members": []any{}})
}

func (s *Server) createChannel(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	var body struct {
		Type            model.ChannelType `json:"type"`
		Name            string            `json:"name"`
		Topic           string            `json:"topic"`
		LinkedProjectID *string           `json:"linkedProjectId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_request", "Invalid JSON payload")
		return
	}
	if body.Type == "" {
		body.Type = model.ChannelPublic
	}
	ch, evt, err := s.store.CreateChannel(ac, body.Type, body.Name, body.Topic, body.LinkedProjectID)
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	if evt != nil {
		s.hub.Publish(model.RealtimeEvent{
			EventID:      evt.EventID,
			EventType:    evt.EventType,
			EventVersion: evt.EventVersion,
			Timestamp:    evt.OccurredAt,
			WorkspaceID:  ac.WorkspaceID,
			ChannelID:    ch.ID,
			Payload:      evt.Payload,
		})
	}
	writeJSON(w, http.StatusCreated, map[string]any{"item": ch})
}

func (s *Server) listMessages(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	chnID := r.PathValue("id")
	q := r.URL.Query()
	threadRootID := q.Get("threadRootId")
	if threadRootID == "" {
		threadRootID = q.Get("parent_message_id")
	}
	afterSeq, _ := strconv.ParseInt(q.Get("after_sequence"), 10, 64)
	beforeSeq, _ := strconv.ParseInt(q.Get("before_sequence"), 10, 64)
	limit, _ := strconv.Atoi(q.Get("limit"))

	items, err := s.store.ListMessages(ac, chnID, threadRootID, afterSeq, beforeSeq, limit)
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "channelTasks": []any{}})
}

func (s *Server) sendMessage(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	chnID := r.PathValue("id")
	var body struct {
		Content         string  `json:"content"`
		Text            string  `json:"text"`
		Priority        string  `json:"priority"`
		ClientNonce     string  `json:"clientNonce"`
		ClientMessageID string  `json:"client_message_id"`
		ThreadRootID    *string `json:"threadRootId"`
		ParentMessageID *string `json:"parent_message_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_request", "Invalid JSON payload")
		return
	}
	text := body.Content
	if text == "" {
		text = body.Text
	}
	nonce := r.Header.Get("Idempotency-Key")
	if nonce == "" {
		nonce = body.ClientNonce
	}
	if nonce == "" {
		nonce = body.ClientMessageID
	}
	root := body.ThreadRootID
	if root == nil {
		root = body.ParentMessageID
	}

	msg, evt, dup, err := s.store.SendMessage(ac, chnID, text, body.Priority, nonce, root)
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	if evt != nil && !dup {
		s.hub.Publish(model.RealtimeEvent{
			EventID:      evt.EventID,
			EventType:    evt.EventType,
			EventVersion: evt.EventVersion,
			Timestamp:    evt.OccurredAt,
			WorkspaceID:  ac.WorkspaceID,
			ChannelID:    chnID,
			Payload:      evt.Payload,
		})
	}
	status := http.StatusCreated
	if dup {
		status = http.StatusOK
	}
	writeJSON(w, status, map[string]any{"item": msg, "idempotentReplay": dup})
}

func (s *Server) editMessage(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	var body struct {
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_request", "Invalid JSON payload")
		return
	}
	msg, err := s.store.EditMessage(ac, r.PathValue("id"), body.Content)
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"item": msg})
}

func (s *Server) deleteMessage(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	msg, err := s.store.DeleteMessage(ac, r.PathValue("id"))
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"item": msg})
}

func (s *Server) toggleReaction(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	var body struct {
		Emoji string `json:"emoji"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_request", "Invalid JSON payload")
		return
	}
	reactions, err := s.store.ToggleReaction(ac, r.PathValue("id"), body.Emoji)
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reactions": reactions})
}

func (s *Server) updateReadCursor(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	var body struct {
		LastReadMessageID string `json:"lastReadMessageId"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	cur, err := s.store.UpdateReadCursor(ac, r.PathValue("id"), body.LastReadMessageID)
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"cursor": cur})
}

func (s *Server) listContacts(w http.ResponseWriter, _ *http.Request, ac *model.AuthContext) {
	writeJSON(w, http.StatusOK, map[string]any{"items": s.store.ListContacts(ac)})
}

func (s *Server) saveContact(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	var body struct {
		Email string `json:"email"`
		Name  string `json:"name"`
		Note  string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_request", "Invalid JSON payload")
		return
	}
	ct, err := s.store.SaveContact(ac, body.Email, body.Name, body.Note)
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"item": ct})
}

func (s *Server) deleteContact(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	if err := s.store.DeleteContact(ac, r.PathValue("id")); err != nil {
		mapStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) startContactChat(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	ch, err := s.store.StartChatWithContact(ac, r.PathValue("id"))
	if err != nil {
		mapStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"item": ch})
}

func (s *Server) searchMessages(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	items := s.store.SearchMessages(ac, q.Get("q"), q.Get("channel_id"), limit)
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) getPresence(w http.ResponseWriter, _ *http.Request, ac *model.AuthContext) {
	writeJSON(w, http.StatusOK, map[string]any{
		"onlineUserIds": s.hub.OnlineUsers(ac.WorkspaceID, 60*time.Second),
		"connections":   s.hub.ConnectionCount(),
	})
}

func (s *Server) postHeartbeat(w http.ResponseWriter, _ *http.Request, ac *model.AuthContext) {
	s.hub.Heartbeat(ac.WorkspaceID, ac.UserID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) listOutbox(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	writeJSON(w, http.StatusOK, map[string]any{"items": s.store.ListOutbox(ac, limit)})
}

// streamEvents exposes a real-time Server-Sent Events stream (drop-in zero-dep alternative
// before upgrading edge gateways to full bidirectional WebSocket clusters).
func (s *Server) streamEvents(w http.ResponseWriter, r *http.Request, ac *model.AuthContext) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, http.StatusInternalServerError, "streaming_unsupported", "Streaming unsupported")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	ch, cancel := s.hub.Subscribe(ac.WorkspaceID, ac.UserID)
	defer cancel()

	fmt.Fprintf(w, "event: connection.ready\ndata: {\"user_id\":%q,\"workspace_id\":%q}\n\n", ac.UserID, ac.WorkspaceID)
	flusher.Flush()

	ping := time.NewTicker(20 * time.Second)
	defer ping.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case evt, ok := <-ch:
			if !ok {
				return
			}
			b, _ := json.Marshal(evt)
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", evt.EventType, string(b))
			flusher.Flush()
		case <-ping.C:
			s.hub.Heartbeat(ac.WorkspaceID, ac.UserID)
			fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		}
	}
}

func (s *Server) withAuth(next func(http.ResponseWriter, *http.Request, *model.AuthContext)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ac, err := s.verifier.Authenticate(r)
		if err != nil {
			writeErr(w, http.StatusUnauthorized, "unauthorized", err.Error())
			return
		}
		next(w, r, ac)
	}
}

func (s *Server) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			allowed := false
			for _, o := range s.origins {
				if o == "*" || o == origin {
					allowed = true
					break
				}
			}
			if allowed || strings.HasPrefix(origin, "http://localhost:") || strings.HasPrefix(origin, "http://127.0.0.1:") {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Access-Control-Allow-Credentials", "true")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key, X-User-Id, X-Workspace-Id, X-User-Email, X-User-Name, X-User-Role")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
			}
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func mapStoreErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeErr(w, http.StatusNotFound, "not_found", "Resource not found")
	case errors.Is(err, store.ErrForbidden):
		writeErr(w, http.StatusForbidden, "forbidden", "Permission denied")
	case errors.Is(err, store.ErrBadInput):
		writeErr(w, http.StatusBadRequest, "bad_request", "Invalid request input")
	default:
		writeErr(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{
		"success": false,
		"error": map[string]any{
			"code":    code,
			"message": msg,
		},
	})
}
