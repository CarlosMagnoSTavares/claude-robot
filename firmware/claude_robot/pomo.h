#pragma once
#include <Arduino.h>
#include "pomo_rules.h"

// Pomodoro: focus with a progress bar, then she tells you to stand up.
void pomoStart(uint16_t focusMin, uint16_t breakMin, uint8_t cycles);
void pomoStop();
void pomoUpdate();
PomoAt pomoNow();
