#pragma once
// Pure presence rules (tested at compile time in rules_test.cpp).
// Input: how many strong Bluetooth devices are near right now (fixtures already removed).
#include <stdint.h>

enum class PresenceEvent : uint8_t { None, Arrived, Left, Missed };

constexpr int8_t PRESENCE_NEAR_RSSI = -62;               // dBm: about an arm's length
constexpr uint32_t PRESENCE_LEAVE_MS = 5UL * 60 * 1000;   // nobody near this long = left
constexpr uint32_t PRESENCE_MISS_MS = 3UL * 60 * 60 * 1000;  // away this long = misses you
constexpr uint32_t PRESENCE_FIXTURE_MS = 2UL * 60 * 60 * 1000;  // always there = PC, keyboard...

struct PresenceState {
  bool present;
  bool missed;
  uint32_t lastNearMs;
  uint32_t awaySinceMs;
};

struct PresenceStep {
  PresenceState state;
  PresenceEvent event;
};

constexpr PresenceStep presenceStep(PresenceState s, uint8_t near, uint32_t now) {
  if (near > 0) {
    s.lastNearMs = now;
    if (s.present) return {s, PresenceEvent::None};
    s.present = true;
    return {s, PresenceEvent::Arrived};  // missed stays set so the greeting can be bigger
  }
  if (s.present) {
    if (now - s.lastNearMs < PRESENCE_LEAVE_MS) return {s, PresenceEvent::None};
    s.present = false;
    s.missed = false;
    s.awaySinceMs = now;
    return {s, PresenceEvent::Left};
  }
  if (!s.missed && s.awaySinceMs && now - s.awaySinceMs >= PRESENCE_MISS_MS) {
    s.missed = true;
    return {s, PresenceEvent::Missed};
  }
  return {s, PresenceEvent::None};
}

/** A device seen without a break since firstSeen for this long is furniture, not a visitor. */
constexpr bool presenceFixture(uint32_t firstSeenMs, uint32_t now) {
  return now - firstSeenMs >= PRESENCE_FIXTURE_MS;
}
