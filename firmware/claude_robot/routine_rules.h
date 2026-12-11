#pragma once
// Pure daily-routine rules (tested at compile time in rules_test.cpp).
#include <stdint.h>

enum class RoutineMode : uint8_t { Unknown, Sleep, Waking, Focus, Break, Lunch, Evening, Weekend };

// wday: 0 = Sunday .. 6 = Saturday (struct tm). minuteOfDay: 0..1439, local time.
constexpr RoutineMode routineMode(int wday, int minuteOfDay) {
  const int m = minuteOfDay;
  if (m < 6 * 60 || m >= 22 * 60) return RoutineMode::Sleep;        // every night
  if (wday == 0 || wday == 6) return RoutineMode::Weekend;
  if (m < 8 * 60) return RoutineMode::Waking;
  if (m >= 17 * 60) return RoutineMode::Evening;
  if (m >= 11 * 60 + 30 && m < 13 * 60) return RoutineMode::Lunch;
  const int mh = m % 60;  // pomodoro aligned to the clock: focus :00-:25, :30-:55
  return (mh < 25 || (mh >= 30 && mh < 55)) ? RoutineMode::Focus : RoutineMode::Break;
}

// How far into the current 25-minute focus block, 0..99.
constexpr int focusPercent(int minuteOfDay, int second) {
  const int mh = minuteOfDay % 60;
  const int elapsed = (mh - (mh < 30 ? 0 : 30)) * 60 + second;
  const int pct = elapsed * 100 / (25 * 60);
  return pct < 0 ? 0 : pct > 99 ? 99 : pct;
}

constexpr const char* routineModeName(RoutineMode m) {
  switch (m) {
    case RoutineMode::Sleep: return "sleep";
    case RoutineMode::Waking: return "waking";
    case RoutineMode::Focus: return "focus";
    case RoutineMode::Break: return "break";
    case RoutineMode::Lunch: return "lunch";
    case RoutineMode::Evening: return "evening";
    case RoutineMode::Weekend: return "weekend";
    default: return "unknown";
  }
}
