// Claude Robot firmware for the Spotpear ESP32-C3 Mini Robot Car B (Basic).
// Wiring only: each module owns its own state.
#include "behavior.h"
#include "commands.h"
#include "config.h"
#include "face.h"
#include "imu.h"
#include "motors.h"
#include "netcfg.h"
#include "ota.h"
#include "pomo.h"
#include "portal.h"
#include "presence.h"
#include "relay_client.h"
#include "routine.h"
#include <WiFi.h>

constexpr uint32_t JOIN_TIMEOUT_MS = 20000;
constexpr uint32_t LOST_GRACE_MS = 60000;     // auto-reconnect window before rescanning
constexpr uint8_t JOIN_ROUNDS_BEFORE_PORTAL = 3;
constexpr uint32_t PORTAL_RETRY_MS = 300000;  // retry saved networks from setup mode

static uint32_t lostSince = 0;
static uint8_t failedRounds = 0;
static uint32_t portalRetryAt = 0;

static void goOnline() {
  Serial.printf("[wifi] online: %s %s rssi %d\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str(), WiFi.RSSI());
  portalStop();
  failedRounds = 0;
  lostSince = 0;
  faceSetCaption(WiFi.localIP().toString().c_str(), 5);
  routineStartNtp();
  otaInit();
  relayInit();
}

static void goPortal() {
  Serial.println("[wifi] no saved network reachable: setup hotspot");
  relayStop();
  portalStart();
  portalRetryAt = millis() + PORTAL_RETRY_MS;
}

static void networkLoop() {
  if (portalRunning()) {
    portalLoop();
    // Retry saved networks now and then, but never while someone is on the setup page.
    if ((int32_t)(millis() - portalRetryAt) >= 0) {
      portalRetryAt = millis() + PORTAL_RETRY_MS;
      if (portalClients() == 0) {
        behaviorStop();  // netJoinBest blocks: never with wheels turning
        if (netJoinBest(JOIN_TIMEOUT_MS)) goOnline();
      }
    }
    return;
  }
  if (WiFi.status() == WL_CONNECTED) {
    lostSince = 0;
    return;
  }
  if (!lostSince) lostSince = millis();
  if (millis() - lostSince < LOST_GRACE_MS) return;
  behaviorStop();
  if (netJoinBest(JOIN_TIMEOUT_MS)) {
    goOnline();
  } else if (++failedRounds >= JOIN_ROUNDS_BEFORE_PORTAL) {
    goPortal();
  } else {
    lostSince = millis();
  }
}

void setup() {
  motorsInit();  // first: wheels off
  Serial.begin(115200);
  delay(1500);  // let USB serial reconnect so boot logs are visible
  faceInit();
  imuInit();
  routineInit();
  behaviorInit();
  presenceInit();
  netInit();
  for (uint8_t i = 0; i < netCount(); i++) Serial.printf("[wifi] saved: %s\n", netSsid(i));
  faceSetCaption("Wi-Fi...", 0);
  if (netJoinBest(JOIN_TIMEOUT_MS)) goOnline();
  else goPortal();
}

void loop() {
  networkLoop();
  // Connecting to the relay blocks loop() for seconds: never while the wheels turn.
  if (!portalRunning() && (relayConnected() || !behaviorBusy())) relayLoop();
  otaLoop();
  imuUpdate();
  routineUpdate();
  presenceUpdate();
  pomoUpdate();
  behaviorUpdate();
  motorsUpdate();
  faceUpdate();
  commandsLoop();
}
