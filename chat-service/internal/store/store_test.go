package store

import (
	"testing"

	"github.com/finall/chat-service/internal/model"
)

func TestSequenceAndIdempotency(t *testing.T) {
	s, err := Open("")
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	auth := &model.AuthContext{UserID: "u1", WorkspaceID: "ws1", Email: "u1@test.dev", Name: "Alice", Role: "admin"}

	chn, _, err := s.CreateChannel(auth, model.ChannelGroup, "eng-core", "Core engineering", nil)
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}

	m1, _, dup, err := s.SendMessage(auth, chn.ID, "hello", "normal", "nonce-1", nil)
	if err != nil || dup || m1.SequenceNumber != 1 {
		t.Fatalf("expected seq 1 non-dup, got seq=%d dup=%v err=%v", m1.SequenceNumber, dup, err)
	}

	m1Retry, _, dup, err := s.SendMessage(auth, chn.ID, "hello", "normal", "nonce-1", nil)
	if err != nil || !dup || m1Retry.ID != m1.ID {
		t.Fatalf("expected idempotent retry, got id=%s dup=%v err=%v", m1Retry.ID, dup, err)
	}

	m2, _, dup, err := s.SendMessage(auth, chn.ID, "world", "urgent", "nonce-2", nil)
	if err != nil || dup || m2.SequenceNumber != 2 {
		t.Fatalf("expected seq 2 non-dup, got seq=%d dup=%v err=%v", m2.SequenceNumber, dup, err)
	}

	recovered, err := s.ListMessages(auth, chn.ID, "", 1, 0, 50)
	if err != nil || len(recovered) != 1 || recovered[0].ID != m2.ID {
		t.Fatalf("expected recovery to return only m2, got %+v err=%v", recovered, err)
	}

	// Workspace isolation check
	other := &model.AuthContext{UserID: "u2", WorkspaceID: "ws2", Email: "u2@other.dev", Name: "Bob", Role: "member"}
	if _, err := s.ListMessages(other, chn.ID, "", 0, 0, 50); err != ErrNotFound {
		t.Fatalf("expected ErrNotFound for cross-workspace access, got %v", err)
	}

	// Outbox records created for channel + 2 messages
	outbox := s.ListOutbox(auth, 20)
	if len(outbox) != 3 {
		t.Fatalf("expected 3 outbox events, got %d", len(outbox))
	}
}

func TestContactsByEmailAndDM(t *testing.T) {
	s, _ := Open("")
	auth := &model.AuthContext{UserID: "u1", WorkspaceID: "ws1", Email: "u1@test.dev", Name: "Alice", Role: "admin"}

	ct, err := s.SaveContact(auth, "Alex@Company.com", "Alex", "Client")
	if err != nil {
		t.Fatalf("save contact: %v", err)
	}
	if ct.Email != "alex@company.com" {
		t.Fatalf("expected lowercased email, got %s", ct.Email)
	}

	dm1, err := s.StartChatWithContact(auth, ct.ID)
	if err != nil || dm1.Type != model.ChannelDM {
		t.Fatalf("expected DM channel, got %+v err=%v", dm1, err)
	}
	dm2, err := s.StartChatWithContact(auth, ct.ID)
	if err != nil || dm2.ID != dm1.ID {
		t.Fatalf("expected idempotent DM reuse, got %s vs %s", dm1.ID, dm2.ID)
	}
}
