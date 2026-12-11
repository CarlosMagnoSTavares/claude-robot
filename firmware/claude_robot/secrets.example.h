#pragma once
// Copy to secrets.h (git-ignored) and fill in.
#define RELAY_HOST "relay.example.com"  // your relay host, no https://
#define RELAY_PATH "/robot"
#define DEVICE_TOKEN "change-me"
// Network saved on first boot when the saved list is empty ("" = none).
#define SEED_SSID ""
#define SEED_PASS ""
// Password for Wi-Fi updates (scripts/ota.ps1 reads it from here). Make it long and random.
#define OTA_PASSWORD "change-me-too"
