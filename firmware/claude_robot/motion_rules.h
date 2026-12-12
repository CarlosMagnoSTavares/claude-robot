#pragma once
// Pure motion rules (tested at compile time in rules_test.cpp).
#include <stdint.h>

// The two motors are not equal: this robot turns left faster than right, so a right
// turn lasts rightTurnScale times longer and back-and-forth wiggles end where they began.
// SPIN in behavior.cpp: three 480 ms left bursts at TRICK_SPEED = two full turns.
// Half a turn at that speed:
constexpr uint16_t HALF_TURN_MS = 360;

constexpr uint16_t stepMs(char dir, uint16_t ms, float rightTurnScale) {
  if (dir != 'r') return ms;
  const float scaled = ms * rightTurnScale + 0.5f;
  return scaled >= 65535.0f ? 65535 : (uint16_t)scaled;
}
