#include "ota.h"
#include "behavior.h"
#include "face.h"
#include "motors.h"
#include "secrets.h"
#include <ArduinoOTA.h>
#include <WiFi.h>

static constexpr bool sameText(const char* a, const char* b) {
  return *a == *b && (*a == 0 || sameText(a + 1, b + 1));
}
static_assert(!sameText(OTA_PASSWORD, "change-me-too"), "Set OTA_PASSWORD in secrets.h (see README)");

static bool started = false;

void otaInit() {
  if (started) return;
  started = true;
  ArduinoOTA.setHostname("aurora");
  ArduinoOTA.setPassword(OTA_PASSWORD);
  ArduinoOTA.onStart([]() {
    behaviorStop();  // the update blocks loop(): wheels must be off
    motorsStop();
    const char* lines[] = {"Atualizando..."};
    faceShowMessage(lines, 1, false, 60);
    faceUpdate();
  });
  ArduinoOTA.onError([](ota_error_t e) { Serial.printf("[ota] error %u\n", e); });
  ArduinoOTA.begin();
  Serial.println("[ota] ready: aurora.local");
}

void otaLoop() {
  if (started && WiFi.status() == WL_CONNECTED) ArduinoOTA.handle();
}
