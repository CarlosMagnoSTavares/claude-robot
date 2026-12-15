#pragma once
// Pure motion rules (tested at compile time in rules_test.cpp).
#include <stdint.h>

// The two motors are not equal: this robot turns left faster than right, so a right
// turn lasts rightTurnScale times longer and back-and-forth wiggles end where they began.
// SPIN in behavior.cpp: three 480 ms left bursts at TRICK_SPEED = two full turns.
// Half a turn at that speed:
constexpr uint16_t HALF_TURN_MS = 360;

// Soft start: a motor starting at full duty pulls a current spike that browns out the
// board on its weak battery (turns were the worst: both wheels start against each other).
// From rest a wheel jumps to RAMP_START, then climbs RAMP_STEP every RAMP_TICK_MS.
// Slowing down and stopping are immediate; reversing passes through rest first.
constexpr int8_t RAMP_START = 30;
constexpr int8_t RAMP_STEP = 5;
constexpr uint8_t RAMP_TICK_MS = 10;

constexpr int8_t rampToward(int8_t cur, int8_t target) {
  if (target == 0 || (cur > 0 && target < 0) || (cur < 0 && target > 0)) return 0;
  const int sign = target > 0 ? 1 : -1;
  const int mag = cur * sign;  // >= 0 here
  const int want = target * sign;
  if (want <= mag) return target;
  const int next = mag == 0 ? RAMP_START : mag + RAMP_STEP;
  return (int8_t)(sign * (next < want ? next : want));
}

// Turns spin the wheels against each other (and the desk): they draw the most current.
constexpr uint8_t turnSpeed(uint8_t speed, uint8_t cap) { return speed < cap ? speed : cap; }

constexpr uint16_t stepMs(char dir, uint16_t ms, float rightTurnScale) {
  if (dir != 'r') return ms;
  const float scaled = ms * rightTurnScale + 0.5f;
  return scaled >= 65535.0f ? 65535 : (uint16_t)scaled;
}
