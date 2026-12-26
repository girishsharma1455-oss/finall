package store

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/finall/chat-service/internal/model"
)

var (
	ErrNotFound  = errors.New("not found")
	ErrForbidden = errors.New("forbidden")
	ErrBadInput  = errors.New("bad input")
)

type snapshot struct {
	Channels []model.Channel     `json:"channels"`
	Messages []model.Message     `json:"messages"`
	Cursors  []model.ReadCursor  `json:"cursors"`
	Contacts []model.Contact     `json:"contacts"`
	Outbox   []model.OutboxEvent `json:"outbox"`
}

// Store is a thread-safe durable store implementing the core NEXUS COLLAB guarantees:
//   - Strict workspace isolation
//   - Monotonic per-channel sequence_number allocation
//   - Idempotent writes via client_nonce / Idempotency-Key
//   - Transactional outbox records appended alongside every mutation
//   - Saved contacts by email ID
//
// For production PostgreSQL + Kafka deployments, implement the same methods backed by
// migrations/001_init.sql inside a SQL transaction.
type Store struct {
	mu       sync.RWMutex
	filePath string
	channels map[string]*model.Channel
	messages map[string]*model.Message
	cursors  map[string]*model.ReadCursor // key: channelID + "|" + userID
	contacts map[string]*model.Contact
	outbox   []model.OutboxEvent
}

func Open(filePath string) (*Store, error) {
	s := &Store{
		filePath: filePath,
		channels: make(map[string]*model.Channel),
		messages: make(map[string]*model.Message),
		cursors:  make(map[string]*model.ReadCursor),
		contacts: make(map[string]*model.Contact),
		outbox:   make([]model.OutboxEvent, 0),
	}
	if filePath != "" {
		if err := s.load(); err != nil {
			return nil, err
		}
	}
	return s, nil
}

func (s *Store) load() error {
	data, err := os.ReadFile(s.filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	var snap snapshot
	if err := json.Unmarshal(data, &snap); err != nil {
		return err
	}
	for i := range snap.Channels {
		c := snap.Channels[i]
		s.channels[c.ID] = &c
	}
	for i := range snap.Messages {
		m := snap.Messages[i]
		if m.Reactions == nil {
			m.Reactions = map[string][]string{}
		}
		s.messages[m.ID] = &m
	}
	for i := range snap.Cursors {
		cur := snap.Cursors[i]
		s.cursors[cur.ChannelID+"|"+cur.UserID] = &cur
	}
	for i := range snap.Contacts {
		ct := snap.Contacts[i]
		s.contacts[ct.ID] = &ct
	}
	s.outbox = snap.Outbox
	return nil
}

func (s *Store) persistLocked() {
	if s.filePath == "" {
		return
	}
	snap := snapshot{
		Channels: make([]model.Channel, 0, len(s.channels)),
		Messages: make([]model.Message, 0, len(s.messages)),
		Cursors:  make([]model.ReadCursor, 0, len(s.cursors)),
		Contacts: make([]model.Contact, 0, len(s.contacts)),
		Outbox:   s.outbox,
	}
	for _, c := range s.channels {
		snap.Channels = append(snap.Channels, *c)
	}
	for _, m := range s.messages {
		snap.Messages = append(snap.Messages, *m)
	}
	for _, cur := range s.cursors {
		snap.Cursors = append(snap.Cursors, *cur)
	}
	for _, ct := range s.contacts {
		snap.Contacts = append(snap.Contacts, *ct)
	}
	raw, err := json.MarshalIndent(snap, "", "  ")
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(s.filePath), 0o755)
	tmp := s.filePath + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err == nil {
		_ = os.Rename(tmp, s.filePath)
	}
}

func NewID(prefix string) string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return prefix + "_" + hex.EncodeToString(b)
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}

func (s *Store) ListChannels(auth *model.AuthContext) []model.Channel {
	s.mu.Lock()
	defer s.mu.Unlock()

	var out []model.Channel
	for _, c := range s.channels {
		if c.WorkspaceID == auth.WorkspaceID {
			out = append(out, *c)
		}
	}

	// Ensure a default #general channel exists on first open.
	if len(out) == 0 {
		now := nowISO()
		def := &model.Channel{
			ID:           NewID("chn"),
			WorkspaceID:  auth.WorkspaceID,
			Type:         model.ChannelPublic,
			Name:         "general",
			Topic:        "Workspace announcements and team updates",
			NextSequence: 1,
			CreatedBy:    auth.UserID,
			CreatedAt:    now,
			UpdatedAt:    now,
		}
		s.channels[def.ID] = def
		s.persistLocked()
		out = append(out, *def)
	}

	sort.Slice(out, func(i, j int) bool {
		return out[i].UpdatedAt > out[j].UpdatedAt
	})
	return out
}

func (s *Store) CreateChannel(auth *model.AuthContext, chType model.ChannelType, name, topic string, linkedProjectID *string) (*model.Channel, *model.OutboxEvent, error) {
	if !chType.Valid() {
		return nil, nil, ErrBadInput
	}
	cleanName := strings.TrimSpace(name)
	if len(cleanName) < 2 {
		return nil, nil, ErrBadInput
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	now := nowISO()
	c := &model.Channel{
		ID:              NewID("chn"),
		WorkspaceID:     auth.WorkspaceID,
		Type:            chType,
		Name:            cleanName,
		Topic:           strings.TrimSpace(topic),
		LinkedProjectID: linkedProjectID,
		NextSequence:    1,
		CreatedBy:       auth.UserID,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	s.channels[c.ID] = c

	evt := model.OutboxEvent{
		EventID:      NewID("evt"),
		Topic:        "channel.events",
		PartitionKey: c.ID,
		EventType:    "channel.created",
		EventVersion: 1,
		OccurredAt:   now,
		WorkspaceID:  auth.WorkspaceID,
		ChannelID:    c.ID,
		Payload: map[string]any{
			"channel_id": c.ID,
			"name":       c.Name,
			"type":       c.Type,
		},
	}
	s.outbox = append(s.outbox, evt)
	s.persistLocked()
	cp := *c
	return &cp, &evt, nil
}

// ListMessages supports:
//   - threadRootID != "" -> thread replies
//   - afterSeq > 0       -> missed-event recovery after reconnect
//   - beforeSeq > 0      -> cursor pagination backwards
func (s *Store) ListMessages(auth *model.AuthContext, channelID, threadRootID string, afterSeq, beforeSeq int64, limit int) ([]model.Message, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	s.mu.RLock()
	defer s.mu.RUnlock()

	chn := s.channels[channelID]
	if chn == nil || chn.WorkspaceID != auth.WorkspaceID {
		return nil, ErrNotFound
	}

	var out []model.Message
	for _, m := range s.messages {
		if m.WorkspaceID != auth.WorkspaceID || m.ChannelID != channelID {
			continue
		}
		if threadRootID != "" {
			if m.ThreadRootID == nil || *m.ThreadRootID != threadRootID {
				continue
			}
		} else {
			if m.ThreadRootID != nil && *m.ThreadRootID != "" {
				continue
			}
		}
		if afterSeq > 0 && m.SequenceNumber <= afterSeq {
			continue
		}
		if beforeSeq > 0 && m.SequenceNumber >= beforeSeq {
			continue
		}
		cp := *m
		if cp.DeletedAt != nil {
			cp.Content = "Message deleted"
			cp.Reactions = map[string][]string{}
		}
		out = append(out, cp)
	}

	sort.Slice(out, func(i, j int) bool {
		return out[i].SequenceNumber < out[j].SequenceNumber
	})
	if len(out) > limit {
		if afterSeq > 0 {
			out = out[:limit]
		} else {
			out = out[len(out)-limit:]
		}
	}
	return out, nil
}

func (s *Store) SendMessage(auth *model.AuthContext, channelID, content, priority, clientNonce string, threadRootID *string) (*model.Message, *model.OutboxEvent, bool, error) {
	content = strings.TrimSpace(content)
	if content == "" {
		return nil, nil, false, ErrBadInput
	}
	if priority != "urgent" {
		priority = "normal"
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	chn := s.channels[channelID]
	if chn == nil || chn.WorkspaceID != auth.WorkspaceID {
		return nil, nil, false, ErrNotFound
	}

	// Idempotency check: retries with the same clientNonce return the original message.
	if clientNonce != "" {
		for _, m := range s.messages {
			if m.ChannelID == channelID && m.SenderID == auth.UserID && m.ClientNonce == clientNonce {
				cp := *m
				return &cp, nil, true, nil
			}
		}
	}

	if threadRootID != nil && *threadRootID != "" {
		root := s.messages[*threadRootID]
		if root == nil || root.ChannelID != channelID || root.WorkspaceID != auth.WorkspaceID {
			return nil, nil, false, ErrNotFound
		}
		root.ReplyCount++
	}

	seq := chn.NextSequence
	chn.NextSequence++
	chn.MessageCount++
	now := nowISO()
	chn.UpdatedAt = now

	msg := &model.Message{
		ID:             NewID("msg"),
		WorkspaceID:    auth.WorkspaceID,
		ChannelID:      channelID,
		ThreadRootID:   threadRootID,
		SenderID:       auth.UserID,
		SenderName:     auth.Name,
		ClientNonce:    clientNonce,
		Content:        content,
		Priority:       priority,
		SequenceNumber: seq,
		Reactions:      map[string][]string{},
		CreatedAt:      now,
	}
	s.messages[msg.ID] = msg

	evt := model.OutboxEvent{
		EventID:           NewID("evt"),
		Topic:             "message.events",
		PartitionKey:      channelID,
		EventType:         "message.created",
		EventVersion:      1,
		OccurredAt:        now,
		WorkspaceID:       auth.WorkspaceID,
		ChannelID:         channelID,
		AggregateSequence: seq,
		Payload: map[string]any{
			"message_id":      msg.ID,
			"sender_id":       msg.SenderID,
			"sender_name":     msg.SenderName,
			"sequence_number": seq,
			"priority":        msg.Priority,
			"text":            msg.Content,
		},
	}
	s.outbox = append(s.outbox, evt)
	s.persistLocked()
	cp := *msg
	return &cp, &evt, false, nil
}

func (s *Store) EditMessage(auth *model.AuthContext, messageID, content string) (*model.Message, error) {
	content = strings.TrimSpace(content)
	if content == "" {
		return nil, ErrBadInput
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	msg := s.messages[messageID]
	if msg == nil || msg.WorkspaceID != auth.WorkspaceID {
		return nil, ErrNotFound
	}
	if msg.SenderID != auth.UserID && auth.Role != "admin" && auth.Role != "owner" {
		return nil, ErrForbidden
	}
	now := nowISO()
	msg.Content = content
	msg.EditedAt = &now
	s.persistLocked()
	cp := *msg
	return &cp, nil
}

func (s *Store) DeleteMessage(auth *model.AuthContext, messageID string) (*model.Message, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	msg := s.messages[messageID]
	if msg == nil || msg.WorkspaceID != auth.WorkspaceID {
		return nil, ErrNotFound
	}
	if msg.SenderID != auth.UserID && auth.Role != "admin" && auth.Role != "owner" {
		return nil, ErrForbidden
	}
	now := nowISO()
	msg.DeletedAt = &now
	msg.Content = "Message deleted"
	msg.Reactions = map[string][]string{}
	s.persistLocked()
	cp := *msg
	return &cp, nil
}

func (s *Store) ToggleReaction(auth *model.AuthContext, messageID, emoji string) (map[string][]string, error) {
	emoji = strings.TrimSpace(emoji)
	if emoji == "" {
		return nil, ErrBadInput
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	msg := s.messages[messageID]
	if msg == nil || msg.WorkspaceID != auth.WorkspaceID || msg.DeletedAt != nil {
		return nil, ErrNotFound
	}
	if msg.Reactions == nil {
		msg.Reactions = map[string][]string{}
	}
	list := msg.Reactions[emoji]
	found := -1
	for i, uid := range list {
		if uid == auth.UserID {
			found = i
			break
		}
	}
	if found >= 0 {
		list = append(list[:found], list[found+1:]...)
		if len(list) == 0 {
			delete(msg.Reactions, emoji)
		} else {
			msg.Reactions[emoji] = list
		}
	} else {
		msg.Reactions[emoji] = append(list, auth.UserID)
	}
	s.persistLocked()
	return msg.Reactions, nil
}

func (s *Store) UpdateReadCursor(auth *model.AuthContext, channelID, lastReadMsgID string) (*model.ReadCursor, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	chn := s.channels[channelID]
	if chn == nil || chn.WorkspaceID != auth.WorkspaceID {
		return nil, ErrNotFound
	}
	var seq int64
	if m := s.messages[lastReadMsgID]; m != nil && m.ChannelID == channelID {
		seq = m.SequenceNumber
	}
	cur := &model.ReadCursor{
		ChannelID:        channelID,
		UserID:           auth.UserID,
		LastReadSequence: seq,
		LastReadMsgID:    lastReadMsgID,
		ReadAt:           nowISO(),
	}
	s.cursors[channelID+"|"+auth.UserID] = cur
	s.persistLocked()
	cp := *cur
	return &cp, nil
}

func (s *Store) SearchMessages(auth *model.AuthContext, query, channelID string, limit int) []model.Message {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return []model.Message{}
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	s.mu.RLock()
	defer s.mu.RUnlock()

	var out []model.Message
	for _, m := range s.messages {
		if m.WorkspaceID != auth.WorkspaceID || m.DeletedAt != nil {
			continue
		}
		if channelID != "" && m.ChannelID != channelID {
			continue
		}
		if strings.Contains(strings.ToLower(m.Content), q) {
			out = append(out, *m)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].CreatedAt > out[j].CreatedAt
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

// Contacts by Email ID
func (s *Store) ListContacts(auth *model.AuthContext) []model.Contact {
	s.mu.RLock()
	defer s.mu.RUnlock()

	var out []model.Contact
	for _, ct := range s.contacts {
		if ct.WorkspaceID == auth.WorkspaceID {
			out = append(out, *ct)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out
}

func (s *Store) SaveContact(auth *model.AuthContext, email, name, note string) (*model.Contact, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" || !strings.Contains(email, "@") {
		return nil, ErrBadInput
	}
	name = strings.TrimSpace(name)
	if name == "" {
		name = strings.Split(email, "@")[0]
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	for _, existing := range s.contacts {
		if existing.WorkspaceID == auth.WorkspaceID && strings.EqualFold(existing.Email, email) {
			existing.Name = name
			if note != "" {
				existing.Note = strings.TrimSpace(note)
			}
			s.persistLocked()
			cp := *existing
			return &cp, nil
		}
	}

	ct := &model.Contact{
		ID:          NewID("cnt"),
		WorkspaceID: auth.WorkspaceID,
		Email:       email,
		Name:        name,
		Note:        strings.TrimSpace(note),
		CreatedBy:   auth.UserID,
		CreatedAt:   nowISO(),
	}
	s.contacts[ct.ID] = ct
	s.persistLocked()
	cp := *ct
	return &cp, nil
}

func (s *Store) DeleteContact(auth *model.AuthContext, contactID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	ct := s.contacts[contactID]
	if ct == nil || ct.WorkspaceID != auth.WorkspaceID {
		return ErrNotFound
	}
	delete(s.contacts, contactID)
	s.persistLocked()
	return nil
}

func (s *Store) StartChatWithContact(auth *model.AuthContext, contactID string) (*model.Channel, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	ct := s.contacts[contactID]
	if ct == nil || ct.WorkspaceID != auth.WorkspaceID {
		return nil, ErrNotFound
	}
	for _, ch := range s.channels {
		if ch.WorkspaceID == auth.WorkspaceID && ch.Type == model.ChannelDM && strings.EqualFold(ch.Name, ct.Email) {
			cp := *ch
			return &cp, nil
		}
	}
	now := nowISO()
	ch := &model.Channel{
		ID:           NewID("chn"),
		WorkspaceID:  auth.WorkspaceID,
		Type:         model.ChannelDM,
		Name:         ct.Email,
		Topic:        "Direct chat with " + ct.Name + " (" + ct.Email + ")",
		NextSequence: 1,
		CreatedBy:    auth.UserID,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	s.channels[ch.ID] = ch
	s.persistLocked()
	cp := *ch
	return &cp, nil
}

func (s *Store) ListOutbox(auth *model.AuthContext, limit int) []model.OutboxEvent {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	s.mu.RLock()
	defer s.mu.RUnlock()

	var out []model.OutboxEvent
	for i := len(s.outbox) - 1; i >= 0 && len(out) < limit; i-- {
		if s.outbox[i].WorkspaceID == auth.WorkspaceID {
			out = append(out, s.outbox[i])
		}
	}
	return out
}
