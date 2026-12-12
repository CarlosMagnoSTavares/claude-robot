#pragma once
// Pure pomodoro rules (tested at compile time in rules_test.cpp).
#include <stdint.h>

enum class PomoPhase : uint8_t { Off, Focus, Break };

struct PomoAt {
  PomoPhase phase;
  uint8_t cycle;   // 1-based
  uint32_t leftS;  // seconds left in this phase
  int8_t pct;      // focus progress 0..99, -1 outside focus
};

/** Where a pomodoro started elapsedS seconds ago stands: cycles of focus + break, then Off. */
constexpr PomoAt pomoAt(uint32_t elapsedS, uint16_t focusMin, uint16_t breakMin, uint8_t cycles) {
  const uint32_t focusS = focusMin * 60UL, breakS = breakMin * 60UL, cycleS = focusS + breakS;
  if (!focusS || !cycles || elapsedS >= cycleS * cycles) return {PomoPhase::Off, 0, 0, -1};
  const uint8_t cycle = (uint8_t)(elapsedS / cycleS) + 1;
  const uint32_t in = elapsedS % cycleS;
  if (in < focusS) return {PomoPhase::Focus, cycle, focusS - in, (int8_t)(in * 100 / focusS)};
  return {PomoPhase::Break, cycle, cycleS - in, -1};
}
