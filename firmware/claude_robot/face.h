#pragma once
#include <Arduino.h>

// Order matters: matches the relay's Expr list.
enum class Expr : uint8_t {
  Neutral, Happy, Sad, Angry, Tired, Surprised, Curious,
  Confused, Thinking, Love, Question, Sleepy, Count
};

// Values match RoboEyes positions (0 = center, 1..8 = N..NW clockwise).
enum class LookDir : uint8_t {
  Center, North, NorthEast, East, SouthEast, South, SouthWest, West, NorthWest
};

bool exprFromName(const char* s, Expr& out);
const char* exprName(Expr e);
bool lookFromName(const char* s, LookDir& out);

void faceInit();
void faceUpdate();

void faceSetExpr(Expr e, uint32_t ms);  // ms = 0: until changed
void faceSetBase(Expr e);               // expression to return to after a timed one
Expr faceExpr();
void faceLook(LookDir d, uint32_t holdMs);
void faceLaugh();
void faceConfused();
void faceClose();
void faceOpen();

void faceShowMessage(const char* const* lines, uint8_t n, bool big, uint16_t secs);
void faceClearMessage();
void faceSetCaption(const char* text, uint16_t secs);  // "" clears; secs = 0: until cleared
void faceSetOfflineDot(bool on);
void faceSetDim(bool dim);
void faceOff();               // blank the panel and switch it off (before deep sleep)
void faceSetSleep(bool on);   // eyes closed, floating "Zzz", dimmed; false wakes up
bool faceSleeping();
// Mouth, only while voice mode runs on the phone: on = resting smile, talk = moving.
// Each call keeps it for a while; the phone refreshes it, so a closed page clears it.
enum class Mouth : uint8_t { Off, On, Talk };
void faceSetMouth(Mouth m);
void faceSetProgress(int8_t pct);  // thin line at the bottom, 0..99; -1 hides it
void faceShowFood(uint32_t ms);     // small burger icon in the corner
