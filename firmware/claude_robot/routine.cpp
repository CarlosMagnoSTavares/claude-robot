#include "routine.h"
#include "behavior.h"
#include "config.h"
#include <sys/time.h>
#include <time.h>

constexpr time_t MIN_VALID_EPOCH = 1700000000;  // Nov 2023: anything older = never synced
constexpr uint32_t UPDATE_MS = 1000;

static RoutineMode mode = RoutineMode::Unknown;
static uint32_t nextAt = 0;

static bool localNow(tm& out) {
  const time_t t = time(nullptr);
  if (t < MIN_VALID_EPOCH) return false;
  localtime_r(&t, &out);
  return true;
}

void routineInit() {
  setenv("TZ", ROUTINE_TZ, 1);
  tzset();
}

void routineStartNtp() { configTzTime(ROUTINE_TZ, "pool.ntp.org", "time.google.com"); }

bool routineSetEpoch(uint32_t epoch) {
  if ((time_t)epoch < MIN_VALID_EPOCH) return false;
  const timeval tv = {(time_t)epoch, 0};
  settimeofday(&tv, nullptr);
  return true;
}

void routineUpdate() {
  if (!ROUTINE_ENABLED || (int32_t)(millis() - nextAt) < 0) return;
  nextAt = millis() + UPDATE_MS;
  tm now;
  RoutineMode m = RoutineMode::Unknown;
  int8_t pct = -1;
  if (localNow(now)) {
    const int minute = now.tm_hour * 60 + now.tm_min;
    m = routineMode(now.tm_wday, minute);
    if (m == RoutineMode::Focus) pct = (int8_t)focusPercent(minute, now.tm_sec);
  }
  mode = m;
  behaviorSetRoutine(m, pct);
}

RoutineMode routineCurrent() { return mode; }

bool routineClock(char out[6]) {
  tm now;
  if (!localNow(now)) return false;
  snprintf(out, 6, "%02d:%02d", now.tm_hour, now.tm_min);
  return true;
}
