package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/finall/chat-service/internal/model"
)

type Verifier struct {
	secret          []byte
	allowDevHeaders bool
}

func NewVerifier(secret string, allowDevHeaders bool) *Verifier {
	return &Verifier{
		secret:          []byte(secret),
		allowDevHeaders: allowDevHeaders,
	}
}

type jwtClaims struct {
	Sub      string `json:"sub"`
	UserID   string `json:"userId"`
	TenantID string `json:"tenantId"`
	OrgID    string `json:"orgId"`
	Email    string `json:"email"`
	Name     string `json:"name"`
	Role     string `json:"role"`
	Exp      int64  `json:"exp"`
}

// Authenticate extracts AuthContext from a Bearer HS256 JWT.
// In local development (ALLOW_DEV_HEADERS=true), X-User-Id / X-Workspace-Id headers
// are also accepted so the microservice can be tested standalone.
func (v *Verifier) Authenticate(r *http.Request) (*model.AuthContext, error) {
	raw := strings.TrimSpace(r.Header.Get("Authorization"))
	if strings.HasPrefix(strings.ToLower(raw), "bearer ") {
		token := strings.TrimSpace(raw[7:])
		if token != "" {
			return v.verifyHS256(token)
		}
	}

	// Optional SSE query token fallback
	if q := strings.TrimSpace(r.URL.Query().Get("token")); q != "" {
		return v.verifyHS256(q)
	}

	if v.allowDevHeaders {
		uid := strings.TrimSpace(r.Header.Get("X-User-Id"))
		ws := strings.TrimSpace(r.Header.Get("X-Workspace-Id"))
		if uid != "" && ws != "" {
			email := strings.TrimSpace(r.Header.Get("X-User-Email"))
			if email == "" {
				email = uid + "@local.dev"
			}
			name := strings.TrimSpace(r.Header.Get("X-User-Name"))
			if name == "" {
				name = email
			}
			role := strings.TrimSpace(r.Header.Get("X-User-Role"))
			if role == "" {
				role = "member"
			}
			return &model.AuthContext{
				UserID:      uid,
				WorkspaceID: ws,
				Email:       email,
				Name:        name,
				Role:        role,
			}, nil
		}
	}

	return nil, errors.New("missing or invalid bearer token")
}

func (v *Verifier) verifyHS256(token string) (*model.AuthContext, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("malformed jwt")
	}

	sigInput := parts[0] + "." + parts[1]
	mac := hmac.New(sha256.New, v.secret)
	mac.Write([]byte(sigInput))
	expected := mac.Sum(nil)

	actual, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || !hmac.Equal(expected, actual) {
		return nil, errors.New("invalid jwt signature")
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("invalid jwt payload")
	}

	var c jwtClaims
	if err := json.Unmarshal(payloadBytes, &c); err != nil {
		return nil, errors.New("invalid jwt claims")
	}

	if c.Exp > 0 && time.Now().Unix() > c.Exp {
		return nil, errors.New("jwt expired")
	}

	uid := firstNonEmpty(c.UserID, c.Sub)
	ws := firstNonEmpty(c.TenantID, c.OrgID)
	if uid == "" || ws == "" {
		return nil, errors.New("jwt missing user or workspace claim")
	}

	return &model.AuthContext{
		UserID:      uid,
		WorkspaceID: ws,
		Email:       c.Email,
		Name:        firstNonEmpty(c.Name, c.Email, uid),
		Role:        firstNonEmpty(c.Role, "member"),
	}, nil
}

func firstNonEmpty(vals ...string) string {
	for _, s := range vals {
		if strings.TrimSpace(s) != "" {
			return s
		}
	}
	return ""
}
