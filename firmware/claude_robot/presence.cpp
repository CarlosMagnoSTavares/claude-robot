#include "presence.h"
#include "behavior.h"
#include <BLEDevice.h>
#include <BLEScan.h>
#include <WiFi.h>
#include <esp_system.h>

constexpr uint32_t SCAN_SECS = 2;
constexpr uint32_t SCAN_EVERY_MS = 15000;
// The radio's peaks browned out a USB-powered board when Bluetooth started with Wi-Fi:
// start it only once Wi-Fi has been up a while, and never in a boot that followed a brownout.
constexpr uint32_t START_AFTER_ONLINE_MS = 20000;
constexpr uint32_t FORGET_MS = 10UL * 60 * 1000;  // unseen this long: drop (resets "fixture")
constexpr uint8_t MAX_DEVICES = 32;
constexpr uint8_t MAX_HITS = 48;

struct Device {
  uint32_t id;  // hash of the address
  uint32_t firstSeen;
  uint32_t lastSeen;
};

static Device devices[MAX_DEVICES];
static uint8_t deviceCount = 0;

// Filled by the BLE task during a scan, read by loop() after it ends.
static portMUX_TYPE hitsLock = portMUX_INITIALIZER_UNLOCKED;
static uint32_t hits[MAX_HITS];
static volatile uint8_t hitCount = 0;
static volatile bool scanDone = false;
static bool scanning = false;
static uint32_t nextScanAt = 0;

static PresenceState state{false, false, 0, 1};
static uint8_t nearNow = 0;
static BLEScan* scan = nullptr;
static bool disabled = false;
static uint32_t onlineSince = 0;

static uint32_t fnv1a(const String& s) {
  uint32_t h = 2166136261u;
  for (size_t i = 0; i < s.length(); i++) h = (h ^ (uint8_t)s[i]) * 16777619u;
  return h;
}

class NearCallbacks : public BLEAdvertisedDeviceCallbacks {
  void onResult(BLEAdvertisedDevice d) override {
    if (d.getRSSI() < PRESENCE_NEAR_RSSI) return;
    const uint32_t id = fnv1a(d.getAddress().toString());
    portENTER_CRITICAL(&hitsLock);
    if (hitCount < MAX_HITS) hits[hitCount++] = id;
    portEXIT_CRITICAL(&hitsLock);
  }
};
static NearCallbacks callbacks;

static void onScanEnd(BLEScanResults) { scanDone = true; }

static Device* remember(uint32_t id, uint32_t now) {
  for (uint8_t i = 0; i < deviceCount; i++) {
    if (devices[i].id == id) {
      devices[i].lastSeen = now;
      return &devices[i];
    }
  }
  uint8_t slot = deviceCount < MAX_DEVICES ? deviceCount++ : 0;
  if (slot == 0 && deviceCount == MAX_DEVICES) {  // full: replace the stalest
    for (uint8_t i = 1; i < MAX_DEVICES; i++) {
      if (devices[i].lastSeen < devices[slot].lastSeen) slot = i;
    }
  }
  devices[slot] = {id, now, now};
  return &devices[slot];
}

static void forgetStale(uint32_t now) {
  for (uint8_t i = 0; i < deviceCount;) {
    if (now - devices[i].lastSeen > FORGET_MS) devices[i] = devices[--deviceCount];
    else i++;
  }
}

static void countNear(uint32_t now) {
  uint32_t local[MAX_HITS];
  portENTER_CRITICAL(&hitsLock);
  const uint8_t n = hitCount;
  memcpy(local, hits, n * sizeof(uint32_t));
  hitCount = 0;
  portEXIT_CRITICAL(&hitsLock);

  forgetStale(now);
  nearNow = 0;
  for (uint8_t i = 0; i < n; i++) {
    const Device* d = remember(local[i], now);
    if (!presenceFixture(d->firstSeen, now)) nearNow++;
  }
}

void presenceInit() {
  disabled = esp_reset_reason() == ESP_RST_BROWNOUT;
}

static void startBle() {
  BLEDevice::init("");
  scan = BLEDevice::getScan();
  scan->setAdvertisedDeviceCallbacks(&callbacks, false);
  scan->setActiveScan(false);  // listen only, never talk to anyone's phone
  scan->setInterval(300);      // listen 10 % of the time: most of the radio stays with Wi-Fi
  scan->setWindow(30);
  nextScanAt = millis() + 1000;
}

void presenceUpdate() {
  if (disabled) return;
  if (!scan) {
    if (WiFi.status() != WL_CONNECTED) {
      onlineSince = 0;
      return;
    }
    if (!onlineSince) onlineSince = millis();
    if (millis() - onlineSince >= START_AFTER_ONLINE_MS) startBle();
    return;
  }
  const uint32_t now = millis();
  if (scanning) {
    if (!scanDone) return;
    scanning = false;
    scan->clearResults();
    countNear(now);
    const PresenceStep step = presenceStep(state, nearNow, now);
    const bool missed = state.missed;
    state = step.state;
    if (step.event != PresenceEvent::None) behaviorPresence(step.event, missed);
    return;
  }
  if ((int32_t)(now - nextScanAt) < 0) return;
  nextScanAt = now + SCAN_EVERY_MS;
  scanDone = false;
  scanning = scan->start(SCAN_SECS, onScanEnd, false);
}

bool presenceHere() { return state.present; }
uint8_t presenceNear() { return nearNow; }
bool presenceActive() { return scan != nullptr; }
