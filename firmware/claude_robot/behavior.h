#pragma once
#include <Arduino.h>
#include "pickup_rules.h"
#include "pomo_rules.h"
#include "presence_rules.h"
#include "routine_rules.h"

enum class Level : uint8_t { Quiet, Normal, Party };

bool levelFromName(const char* s, Level& out);
const char* levelName(Level l);

void behaviorInit();    // loads level from NVS
void behaviorUpdate();

bool behaviorMove(char dir, uint16_t ms, uint8_t speed);  // dir: f b l r
void behaviorStop();
bool behaviorTrick(const char* name);

void behaviorAttention(const char* text);
void behaviorAttentionClear();
bool behaviorEvent(const char* e);  // working | waiting | done | idle

void behaviorSetLevel(Level l);
Level behaviorLevel();
bool behaviorBusy();
void behaviorNoteActivity();  // any command except status

void behaviorSetRoutine(RoutineMode m, int8_t focusPct);  // routine.cpp, once a second
void behaviorPickup(PickupEvent e);                         // imu.cpp
bool behaviorPickedUp();
void behaviorPresence(PresenceEvent e, bool missedYou);  // presence.cpp
void behaviorPomo(PomoPhase from, PomoPhase to);         // pomo.cpp
