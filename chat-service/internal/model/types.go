package model

// ChannelType matches Finall's 3-section UI:
//   - Channels: public, private, project_linked
//   - Chats: dm
//   - Groups: group
type ChannelType string

const (
	ChannelPublic        ChannelType = "public"
	ChannelPrivate       ChannelType = "private"
	ChannelDM            ChannelType = "dm"
	ChannelGroup         ChannelType = "group"
	ChannelProjectLinked ChannelType = "project_linked"
)

func (t ChannelType) Valid() bool {
	switch t {
	case ChannelPublic, ChannelPrivate, ChannelDM, ChannelGroup, ChannelProjectLinked:
		return true
	default:
		return false
	}
}

type Channel struct {
	ID              string      `json:"id"`
	WorkspaceID     string      `json:"workspaceId"`
	Type            ChannelType `json:"type"`
	Name            string      `json:"name"`
	Topic           string      `json:"topic"`
	LinkedProjectID *string     `json:"linkedProjectId"`
	NextSequence    int64       `json:"nextSequence"`
	MessageCount    int         `json:"messageCount"`
	CreatedBy       string      `json:"createdBy"`
	CreatedAt       string      `json:"createdAt"`
	UpdatedAt       string      `json:"updatedAt"`
}

type Message struct {
	ID               string              `json:"id"`
	WorkspaceID      string              `json:"workspaceId"`
	ChannelID        string              `json:"channelId"`
	ThreadRootID     *string             `json:"threadRootId"`
	SenderID         string              `json:"senderId"`
	SenderName       string              `json:"senderName"`
	ClientNonce      string              `json:"clientNonce,omitempty"`
	Content          string              `json:"content"`
	Priority         string              `json:"priority"` // normal | urgent
	SequenceNumber   int64               `json:"sequenceNumber"`
	Reactions        map[string][]string `json:"reactions"`
	LinkedEntityType *string             `json:"linkedEntityType"`
	LinkedEntityID   *string             `json:"linkedEntityId"`
	ReplyCount       int                 `json:"replyCount"`
	EditedAt         *string             `json:"editedAt"`
	DeletedAt        *string             `json:"deletedAt"`
	CreatedAt        string              `json:"createdAt"`
}

type ReadCursor struct {
	ChannelID        string `json:"channelId"`
	UserID           string `json:"userId"`
	LastReadSequence int64  `json:"lastReadSequence"`
	LastReadMsgID    string `json:"lastReadMessageId"`
	ReadAt           string `json:"readAt"`
}

type Contact struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	Email       string `json:"email"`
	Name        string `json:"name"`
	Note        string `json:"note"`
	CreatedBy   string `json:"createdBy"`
	CreatedAt   string `json:"createdAt"`
}

// OutboxEvent implements the transactional outbox record for Kafka publishing.
type OutboxEvent struct {
	EventID           string         `json:"event_id"`
	Topic             string         `json:"topic"`
	PartitionKey      string         `json:"partition_key"`
	EventType         string         `json:"event_type"`
	EventVersion      int            `json:"event_version"`
	OccurredAt        string         `json:"occurred_at"`
	WorkspaceID       string         `json:"workspace_id"`
	ChannelID         string         `json:"channel_id,omitempty"`
	AggregateSequence int64          `json:"aggregate_sequence,omitempty"`
	Payload           map[string]any `json:"payload"`
	PublishedAt       *string        `json:"published_at,omitempty"`
}

// RealtimeEvent is the envelope sent over the SSE / WebSocket stream.
type RealtimeEvent struct {
	EventID      string         `json:"event_id"`
	EventType    string         `json:"event_type"`
	EventVersion int            `json:"event_version"`
	Timestamp    string         `json:"timestamp"`
	WorkspaceID  string         `json:"workspace_id"`
	ChannelID    string         `json:"channel_id,omitempty"`
	Payload      map[string]any `json:"payload"`
}

// AuthContext carries verified tenant + user identity per request.
type AuthContext struct {
	UserID      string
	WorkspaceID string
	Email       string
	Name        string
	Role        string
}
