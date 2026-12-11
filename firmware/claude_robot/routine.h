#pragma once
#include <Arduino.h>
#include "routine_rules.h"

// Local clock + daily routine. Time comes from NTP when online, or from the phone
// through the hotspot page ({"t":"time","epoch":...}). Unknown time = no routine.
void routineInit();
void routineStartNtp();               // after joining Wi-Fi
bool routineSetEpoch(uint32_t epoch);  // false if implausible
void routineUpdate();
RoutineMode routineCurrent();
bool routineClock(char out[6]);        // "HH:MM", false if the time is unknown
