package realtime

import (
	"sync"
	"time"

	"github.com/finall/chat-service/internal/model"
)

type subscriber struct {
	workspaceID string
	userID      string
	ch          chan model.RealtimeEvent
}

// Hub fans out real-time events (messages, reactions, presence, typing)
// to connected subscribers scoped by workspace ID.
// In multi-node deployments, back Publish() with Redis Pub/Sub or Kafka.
type Hub struct {
	mu       sync.RWMutex
	subs     map[*subscriber]struct{}
	presence map[string]map[string]time.Time // workspaceID -> userID -> lastSeen
}

func NewHub() *Hub {
	return &Hub{
		subs:     make(map[*subscriber]struct{}),
		presence: make(map[string]map[string]time.Time),
	}
}

func (h *Hub) Subscribe(workspaceID, userID string) (<-chan model.RealtimeEvent, func()) {
	sub := &subscriber{
		workspaceID: workspaceID,
		userID:      userID,
		ch:          make(chan model.RealtimeEvent, 64),
	}

	h.mu.Lock()
	h.subs[sub] = struct{}{}
	if h.presence[workspaceID] == nil {
		h.presence[workspaceID] = make(map[string]time.Time)
	}
	h.presence[workspaceID][userID] = time.Now().UTC()
	h.mu.Unlock()

	cancel := func() {
		h.mu.Lock()
		delete(h.subs, sub)
		close(sub.ch)
		h.mu.Unlock()
	}
	return sub.ch, cancel
}

func (h *Hub) Publish(evt model.RealtimeEvent) {
	h.mu.RLock()
	defer h.mu.RUnlock()

	for sub := range h.subs {
		if sub.workspaceID != evt.WorkspaceID {
			continue
		}
		// Non-blocking send applies per-connection backpressure so one slow client
		// cannot stall real-time fanout for the whole workspace.
		select {
		case sub.ch <- evt:
		default:
		}
	}
}

func (h *Hub) Heartbeat(workspaceID, userID string) {
	h.mu.Lock()
	if h.presence[workspaceID] == nil {
		h.presence[workspaceID] = make(map[string]time.Time)
	}
	h.presence[workspaceID][userID] = time.Now().UTC()
	h.mu.Unlock()
}

func (h *Hub) OnlineUsers(workspaceID string, window time.Duration) []string {
	cutoff := time.Now().UTC().Add(-window)
	h.mu.RLock()
	defer h.mu.RUnlock()

	m := h.presence[workspaceID]
	var out []string
	for uid, seen := range m {
		if seen.After(cutoff) {
			out = append(out, uid)
		}
	}
	return out
}

func (h *Hub) ConnectionCount() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.subs)
}
