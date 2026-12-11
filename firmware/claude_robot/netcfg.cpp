#include "netcfg.h"
#include "face.h"
#include "secrets.h"
#include <Preferences.h>
#include <WiFi.h>

static char ssids[NET_MAX][33];
static char passes[NET_MAX][64];
static uint8_t count = 0;
static Preferences prefs;

static void save() {
  prefs.putUChar("n", count);
  char key[4];
  for (uint8_t i = 0; i < NET_MAX; i++) {
    snprintf(key, sizeof(key), "s%u", i);
    i < count ? (void)prefs.putString(key, ssids[i]) : (void)prefs.remove(key);
    snprintf(key, sizeof(key), "p%u", i);
    i < count ? (void)prefs.putString(key, passes[i]) : (void)prefs.remove(key);
  }
}

static int indexOf(const char* ssid) {
  for (uint8_t i = 0; i < count; i++) {
    if (strcmp(ssids[i], ssid) == 0) return i;
  }
  return -1;
}

void netInit() {
  prefs.begin("wifi", false);
  count = min<uint8_t>(prefs.getUChar("n", 0), NET_MAX);
  char key[4];
  for (uint8_t i = 0; i < count; i++) {
    snprintf(key, sizeof(key), "s%u", i);
    prefs.getString(key, ssids[i], sizeof(ssids[i]));
    snprintf(key, sizeof(key), "p%u", i);
    prefs.getString(key, passes[i], sizeof(passes[i]));
  }
  if (count == 0 && strlen(SEED_SSID) > 0) netAdd(SEED_SSID, SEED_PASS);
}

uint8_t netCount() { return count; }
const char* netSsid(uint8_t i) { return i < count ? ssids[i] : ""; }

NetResult netAdd(const char* ssid, const char* pass) {
  const size_t sl = ssid ? strlen(ssid) : 0;
  const size_t pl = pass ? strlen(pass) : 0;
  if (sl < 1 || sl > 32 || pl > 63 || (pl > 0 && pl < 8)) return NET_INVALID;
  int i = indexOf(ssid);
  if (i < 0) {
    if (count >= NET_MAX) return NET_FULL;
    i = count++;
    strlcpy(ssids[i], ssid, sizeof(ssids[i]));
  }
  strlcpy(passes[i], pass ? pass : "", sizeof(passes[i]));
  save();
  return NET_OK;
}

bool netRemove(const char* ssid) {
  const int i = indexOf(ssid);
  if (i < 0) return false;
  for (uint8_t j = i; j + 1 < count; j++) {
    memcpy(ssids[j], ssids[j + 1], sizeof(ssids[j]));
    memcpy(passes[j], passes[j + 1], sizeof(passes[j]));
  }
  count--;
  save();
  return true;
}

static bool waitConnected(uint32_t ms) {
  const uint32_t start = millis();
  while (millis() - start < ms) {
    if (WiFi.status() == WL_CONNECTED) return true;
    faceUpdate();
    delay(10);
  }
  return WiFi.status() == WL_CONNECTED;
}

static bool reasonHooked = false;

bool netJoinBest(uint32_t timeoutMs) {
  if (!reasonHooked) {
    reasonHooked = true;
    WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info) {
      Serial.printf("[wifi] disconnected, reason %u\n", info.wifi_sta_disconnected.reason);
    }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  }
  Serial.printf("[wifi] %u saved network(s)\n", count);
  if (count == 0) return false;
  if (WiFi.getMode() == WIFI_OFF) WiFi.mode(WIFI_STA);
  // ESP32-C3 "SuperMini" boards fail to authenticate (reason 2, AUTH_EXPIRE) at full
  // power because of their antenna layout; 8.5 dBm is what Spotpear's stock firmware uses.
  WiFi.setTxPower(WIFI_POWER_8_5dBm);
  WiFi.setAutoReconnect(true);

  // Order saved networks by scanned signal; unseen (maybe hidden) ones go last.
  int rssi[NET_MAX];
  for (uint8_t i = 0; i < count; i++) rssi[i] = -1000;
  const int found = WiFi.scanNetworks();
  for (int k = 0; k < found; k++) {
    const int i = indexOf(WiFi.SSID(k).c_str());
    if (i >= 0 && WiFi.RSSI(k) > rssi[i]) rssi[i] = WiFi.RSSI(k);
  }
  WiFi.scanDelete();

  uint8_t order[NET_MAX];
  for (uint8_t i = 0; i < count; i++) order[i] = i;
  for (uint8_t a = 0; a < count; a++) {
    for (uint8_t b = a + 1; b < count; b++) {
      if (rssi[order[b]] > rssi[order[a]]) std::swap(order[a], order[b]);
    }
  }

  const uint32_t start = millis();
  for (uint8_t k = 0; k < count; k++) {
    const uint32_t spent = millis() - start;
    if (spent >= timeoutMs) break;
    const uint8_t i = order[k];
    Serial.printf("[wifi] trying %s (rssi %d)\n", ssids[i], rssi[i]);
    WiFi.begin(ssids[i], passes[i]);
    WiFi.setTxPower(WIFI_POWER_8_5dBm);  // begin() may reset it
    if (waitConnected(min<uint32_t>(10000, timeoutMs - spent))) return true;
    Serial.printf("[wifi] %s failed, status %d\n", ssids[i], (int)WiFi.status());
    WiFi.disconnect(false, false);
  }
  return false;
}
