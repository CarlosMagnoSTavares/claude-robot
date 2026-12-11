#include "relay_client.h"
#include "behavior.h"
#include "commands.h"
#include "face.h"
#include "secrets.h"
#include <ArduinoJson.h>
#include <WebSocketsClient.h>

// Root CA bundle compiled into the ESP32 core (mbedTLS certificate bundle).
extern const uint8_t crtBundleStart[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t crtBundleEnd[] asm("_binary_x509_crt_bundle_end");

static constexpr bool sameText(const char* a, const char* b) {
  return *a == *b && (*a == 0 || sameText(a + 1, b + 1));
}
static_assert(!sameText(DEVICE_TOKEN, "change-me"), "Set DEVICE_TOKEN in secrets.h (see README)");
static_assert(!sameText(RELAY_HOST, "relay.example.com"), "Set RELAY_HOST in secrets.h (see README)");

constexpr uint32_t STATUS_EVERY_MS = 30000;
constexpr uint32_t RECONNECT_MS = 5000;
constexpr size_t MAX_FRAME = 2048;

static WebSocketsClient ws;
static bool started = false;
static bool connected = false;
static uint32_t statusAt = 0;
static Level sentLevel = Level::Normal;
static char authHeader[96];

static inline bool due(uint32_t t) { return (int32_t)(millis() - t) >= 0; }

static void sendStatus() {
  JsonDocument req;
  req["t"] = "status";
  JsonDocument doc;
  JsonObject out = doc.to<JsonObject>();
  commandHandle(req.as<JsonObjectConst>(), out);
  out.remove("ok");
  out["t"] = "status";
  String s;
  serializeJson(doc, s);
  ws.sendTXT(s);
  statusAt = millis() + STATUS_EVERY_MS;
  sentLevel = behaviorLevel();
}

static void handleFrame(const uint8_t* payload, size_t len) {
  if (len > MAX_FRAME) return;
  JsonDocument in;
  if (deserializeJson(in, payload, len) || !in.is<JsonObject>()) return;
  JsonDocument doc;
  JsonObject out = doc.to<JsonObject>();
  commandHandle(in.as<JsonObjectConst>(), out);
  if (!in["id"].isNull()) out["id"] = in["id"];
  String s;
  serializeJson(doc, s);
  ws.sendTXT(s);
}

static void onEvent(WStype_t type, uint8_t* payload, size_t len) {
  switch (type) {
    case WStype_CONNECTED:
      Serial.println("[relay] connected");
      connected = true;
      faceSetOfflineDot(false);
      sendStatus();
      break;
    case WStype_DISCONNECTED:
      Serial.printf("[relay] disconnected (%u bytes: %.*s)\n", (unsigned)len, (int)min<size_t>(len, 80), (const char*)payload);
      if (connected) behaviorStop();  // never keep driving without a link
      connected = false;
      faceSetOfflineDot(true);
      break;
    case WStype_ERROR:
      Serial.printf("[relay] error: %.*s\n", (int)min<size_t>(len, 80), (const char*)payload);
      break;
    case WStype_TEXT:
      handleFrame(payload, len);
      break;
    default:
      break;
  }
}

void relayInit() {
  if (started) return;
  snprintf(authHeader, sizeof(authHeader), "Authorization: Bearer %s", DEVICE_TOKEN);
  ws.beginSslWithBundle(RELAY_HOST, 443, RELAY_PATH, crtBundleStart, crtBundleEnd - crtBundleStart, "");
  ws.setExtraHeaders(authHeader);
  ws.onEvent(onEvent);
  ws.setReconnectInterval(RECONNECT_MS);
  ws.enableHeartbeat(15000, 5000, 2);
  started = true;
  faceSetOfflineDot(true);
}

void relayStop() {
  if (!started) return;
  ws.disconnect();
  started = false;
  connected = false;
}

void relayLoop() {
  if (!started) return;
  ws.loop();
  if (connected && (due(statusAt) || behaviorLevel() != sentLevel)) sendStatus();
}

bool relayConnected() { return connected; }
void relayNotifyStatus() { statusAt = millis(); }
