#pragma once
// Pure pick-up detector over accelerometer samples in milli-g (tested at compile time
// in rules_test.cpp). Mounting orientation does not matter: it learns the resting
// gravity vector while the robot sits still.
#include <stdint.h>

enum class PickupEvent : uint8_t { None, PickedUp, PutDown, UpsideDown, Shaken };

struct PickupDetector {
  static constexpr int STILL_DELTA = 60;          // mg change between samples
  static constexpr int32_t ONE_G2 = 1000000;      // (1000 mg)^2
  static constexpr int32_t STILL_TOL2 = 150000;   // |mag^2 - 1 g^2| while still (~7%)
  static constexpr int TILT_DOT = 820;            // cos(35 deg) * 1000
  static constexpr int UPSIDE_DOT = -500;
  static constexpr int32_t PEAK2 = 4000000;       // (2 g)^2
  static constexpr int FIRST_REST_MS = 1000;
  static constexpr int LIFT_MS = 300;
  static constexpr int DOWN_MS = 1500;
  static constexpr int RELEARN_MS = 5000;
  static constexpr int SELF_GRACE_MS = 500;
  static constexpr int SHAKE_PEAKS = 3;
  static constexpr int SHAKE_WINDOW_MS = 1200;
  static constexpr int SHAKE_COOLDOWN_MS = 3000;

  int rx = 0, ry = 0, rz = 0;
  int px = 0, py = 0, pz = 0;
  bool hasRest = false, hasPrev = false;
  bool held = false, upside = false, inPeak = false;
  int movingMs = 0, stillMs = 0, selfGraceMs = 0;
  int peaks = 0, peakWindowMs = 0, shakeCooldownMs = 0;

  static constexpr int iabs(int v) { return v < 0 ? -v : v; }

  // selfMoving: the robot is driving its own wheels (its vibration is not a pick-up).
  constexpr PickupEvent update(int x, int y, int z, int dtMs, bool selfMoving) {
    const bool jump = hasPrev && (iabs(x - px) > STILL_DELTA || iabs(y - py) > STILL_DELTA ||
                                  iabs(z - pz) > STILL_DELTA);
    px = x; py = y; pz = z; hasPrev = true;
    const int32_t mag2 = (int32_t)x * x + (int32_t)y * y + (int32_t)z * z;

    if (selfMoving) selfGraceMs = SELF_GRACE_MS;
    if (selfGraceMs > 0) {
      selfGraceMs -= selfMoving ? 0 : dtMs;
      movingMs = 0;
      stillMs = 0;
      return PickupEvent::None;
    }

    const bool still = !jump && iabs((int)(mag2 - ONE_G2)) < STILL_TOL2;

    if (shakeCooldownMs > 0) shakeCooldownMs -= dtMs;
    if (peakWindowMs > 0 && (peakWindowMs -= dtMs) <= 0) peaks = 0;
    if (mag2 > PEAK2) {
      if (!inPeak && peaks++ == 0) peakWindowMs = SHAKE_WINDOW_MS;
      inPeak = true;
    } else {
      inPeak = false;
    }
    if (peaks >= SHAKE_PEAKS && shakeCooldownMs <= 0) {
      peaks = 0;
      shakeCooldownMs = SHAKE_COOLDOWN_MS;
      return PickupEvent::Shaken;
    }

    if (!hasRest) {
      stillMs = still ? stillMs + dtMs : 0;
      if (stillMs >= FIRST_REST_MS) learnRest(x, y, z);
      return PickupEvent::None;
    }

    const int dot = (int)(((int32_t)x * rx + (int32_t)y * ry + (int32_t)z * rz) / 1000);
    const bool level = still && dot >= TILT_DOT;

    if (!held) {
      if (level) {
        movingMs = 0;
        if ((stillMs += dtMs) >= RELEARN_MS) learnRest(x, y, z);  // new resting surface
        return PickupEvent::None;
      }
      stillMs = 0;
      if ((movingMs += dtMs) < LIFT_MS) return PickupEvent::None;
      held = true;
      upside = false;
      movingMs = 0;
      return PickupEvent::PickedUp;
    }

    if (dot < UPSIDE_DOT) {
      if (!upside) {
        upside = true;
        return PickupEvent::UpsideDown;
      }
    } else if (dot > 0) {
      upside = false;
    }
    stillMs = level ? stillMs + dtMs : 0;
    if (stillMs < DOWN_MS) return PickupEvent::None;
    held = false;
    stillMs = 0;
    return PickupEvent::PutDown;
  }

  constexpr void learnRest(int x, int y, int z) {
    rx = x; ry = y; rz = z;
    hasRest = true;
    stillMs = 0;
  }
};
