#pragma once
#include <Arduino.h>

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
// Self-initiated motion (idle tricks, attention wiggle) only when true:
// online and nothing can block loop() while the wheels turn.
void behaviorAllowSelfMotion(bool ok);
