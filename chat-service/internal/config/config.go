package config

import (
	"os"
	"strings"
)

type Config struct {
	Port            string
	CORSOrigins     []string
	JWTSecret       string
	AllowDevHeaders bool
	DataFile        string
}

func Load() Config {
	port := env("PORT", "4100")
	originsRaw := env("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
	var origins []string
	for _, o := range strings.Split(originsRaw, ",") {
		o = strings.TrimSpace(o)
		if o != "" {
			origins = append(origins, o)
		}
	}

	return Config{
		Port:            port,
		CORSOrigins:     origins,
		JWTSecret:       env("JWT_SECRET", "dev-secret-change-in-production"),
		AllowDevHeaders: strings.EqualFold(env("ALLOW_DEV_HEADERS", "true"), "true"),
		DataFile:        env("DATA_FILE", "./data/chat-store.json"),
	}
}

func env(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
