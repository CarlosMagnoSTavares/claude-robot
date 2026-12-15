#include "behavior.h"
#include "config.h"
#include "face.h"
#include "motion_rules.h"
#include "motors.h"
#include "pomo.h"
#include <Preferences.h>

// ---- Timings (tune with the owner) ----
constexpr uint32_t ATTN_REPEAT_MS = 20000;
constexpr uint32_t ATTN_MAX_MS = 300000;
constexpr uint32_t IDLE_NORMAL_MIN_MS = 120000, IDLE_NORMAL_MAX_MS = 300000;
constexpr uint32_t IDLE_PARTY_MIN_MS = 45000, IDLE_PARTY_MAX_MS = 120000;
constexpr uint8_t TRICK_SPEED = 80;
constexpr uint8_t IDLE_SPEED = 70;  // below ~45% the motors barely start
// Visual-only fidgets (no wheels) keep the face lively between tricks.
constexpr uint32_t FIDGET_QUIET_MIN_MS = 15000, FIDGET_QUIET_MAX_MS = 30000;
constexpr uint32_t FIDGET_NORMAL_MIN_MS = 6000, FIDGET_NORMAL_MAX_MS = 15000;
constexpr uint32_t FIDGET_PARTY_MIN_MS = 3000, FIDGET_PARTY_MAX_MS = 8000;
// Daily routine (routine_rules.h). Commands and attention win for OVERRIDE_MS.
constexpr uint32_t OVERRIDE_MS = 120000;
constexpr uint32_t FIDGET_FOCUS_MIN_MS = 45000, FIDGET_FOCUS_MAX_MS = 90000;
constexpr uint32_t FIDGET_CALM_MIN_MS = 20000, FIDGET_CALM_MAX_MS = 40000;
constexpr uint32_t FIDGET_WAKING_MIN_MS = 10000, FIDGET_WAKING_MAX_MS = 20000;
constexpr uint32_t WEEKEND_MOVE_MIN_MS = 900000, WEEKEND_MOVE_MAX_MS = 1800000;
constexpr uint32_t NAP_EVERY_MIN_MS = 480000, NAP_EVERY_MAX_MS = 900000;
constexpr uint32_t NAP_MIN_MS = 60000, NAP_MAX_MS = 120000;
// Picked up: kicking bursts with pauses (the pick-up detector only listens in the pauses).
constexpr uint32_t KICK_FOR_MS = 10000;
constexpr uint32_t KICK_GAP_MS = 2500;

// A step drives both wheels in one direction for ms, optionally moving the eyes.
// dir: 'f' 'b' 'l' 'r' or 0 (stand still). look: -1 = leave eyes alone.
struct Step {
  char dir;
  uint16_t ms;
  int8_t look;
};

#define S_(d, ms) {d, ms, -1}
#define SL(d, ms, look) {d, ms, (int8_t)LookDir::look}

// The routine twice: one pass felt too short (the owner always pressed Dance twice).
static constexpr Step DANCE[] = {S_('l', 170), S_('r', 170), S_('l', 170), S_('r', 170),
                             S_('f', 240), S_('b', 240), S_('l', 150), S_('r', 150),
                             S_('l', 170), S_('r', 170), S_('l', 170), S_('r', 170),
                             S_('f', 240), S_('b', 240), S_('l', 150), S_('r', 150)};
// Three passes (the owner pressed Wiggle three times to make it fun).
static constexpr Step WIGGLE[] = {S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90),
                              S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90),
                              S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90)};
static constexpr Step PARTY[] = {S_('l', 180), S_('r', 180), S_('l', 180), S_('r', 180), S_('f', 260), S_(0, 90),
                             S_('b', 260), S_(0, 90),    S_('l', 420), S_(0, 120),   S_('r', 420), S_(0, 120),
                             S_('f', 180), S_('b', 180), S_('f', 180), S_('b', 180), S_('l', 150), S_('r', 150),
                             S_(0, 120)};
// ~240 deg/s at the turn cap: three 500 ms bursts = one full turn, ending where it started.
// Played twice (two turns): the owner pressed Spin twice to make it fun.
static constexpr Step SPIN[] = {S_('l', 500), S_(0, 80), S_('l', 500), S_(0, 80), S_('l', 500), S_(0, 80),
                                S_('l', 500), S_(0, 80), S_('l', 500), S_(0, 80), S_('l', 500)};
static constexpr Step SPIN_SMALL[] = {S_('l', 300), S_(0, 150), S_('r', 300)};
static constexpr Step NOD[] = {SL('f', 120, South), SL('b', 120, North), SL('f', 120, South), SL('b', 120, Center)};
static constexpr Step SHAKE[] = {SL('l', 100, West), SL('r', 100, East), SL('l', 100, West), SL('r', 100, Center)};
// Claude is reading: eyes sweep low, like reading lines.
static constexpr Step READ_SCAN[] = {SL(0, 350, SouthWest), SL(0, 350, SouthEast), SL(0, 350, SouthWest), SL(0, 300, South)};
static constexpr Step LOOK_AROUND[] = {SL(0, 700, West), SL(0, 700, East), SL(0, 600, North), SL(0, 400, Center)};
static constexpr Step ATTN_WIGGLE[] = {S_('l', 150), S_('r', 150), S_('l', 150), S_('r', 150)};
// Routine cues: tiny and slow (ROUTINE_SPEED).
static constexpr Step STRETCH[] = {S_('l', 120), S_(0, 150), S_('r', 120)};
static constexpr Step NOD_SMALL[] = {SL('f', 90, South), SL('b', 90, Center)};
static constexpr Step WIGGLE_SMALL[] = {S_('l', 80), S_('r', 80), S_('l', 80), S_('r', 80)};
static constexpr Step KICK[] = {S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90)};
#define LEN(a) (uint8_t)(sizeof(a) / sizeof(a[0]))

// The owner's rule: every trick ends facing where it started (12 o'clock stays 12).
static_assert(endsFacingStart(DANCE) && endsFacingStart(WIGGLE) && endsFacingStart(PARTY));
static_assert(netTurnMs(SPIN) == 2 * FULL_TURN_MS, "spin = exactly two full turns");
static_assert(endsFacingStart(SPIN_SMALL) && endsFacingStart(NOD) && endsFacingStart(SHAKE));
static_assert(endsFacingStart(ATTN_WIGGLE) && endsFacingStart(STRETCH) && endsFacingStart(NOD_SMALL));
static_assert(endsFacingStart(WIGGLE_SMALL) && endsFacingStart(KICK));

struct Trick {
  const char* name;
  const Step* steps;
  uint8_t count;
  Expr face;
  bool laugh;
};

#define T_(name, arr, face, laugh) {name, arr, (uint8_t)(sizeof(arr) / sizeof(arr[0])), Expr::face, laugh}
static const Trick TRICKS[] = {
  T_("dance", DANCE, Happy, true),       T_("wiggle", WIGGLE, Happy, false),
  T_("party", PARTY, Happy, true),       T_("spin", SPIN, Surprised, false),
  T_("nod", NOD, Happy, false),          T_("shake", SHAKE, Angry, false),
  T_("look_around", LOOK_AROUND, Curious, false),
};
static const char* const IDLE_TRICKS[] = {"look_around", "yawn", "wiggle", "nod", "spin_small"};

static inline bool due(uint32_t t) { return (int32_t)(millis() - t) >= 0; }

// ---- Sequence engine ----
static struct {
  const Step* steps;
  uint8_t count;
  uint8_t index;
  uint8_t speed;
  float rightScale;  // RIGHT_TURN_SCALE for single moves, TRICK_RIGHT_SCALE for tricks
  uint32_t nextMs;
  bool active;
} seq;

static Step singleMove[2];  // [optional look-ahead pause, the move]
// Back without the broken backward channel (config.h BACK_VIA_TURNS), at TRICK_SPEED.
static Step backMove[5] = {{'l', HALF_TURN_MS, -1}, {0, 150, -1}, {'f', 0, -1}, {0, 150, -1}, {'l', HALF_TURN_MS, -1}};

static void driveDir(char dir, uint8_t speed) {
  const int8_t s = (int8_t)(dir == 'l' || dir == 'r' ? turnSpeed(speed, TURN_SPEED_MAX) : speed);
  switch (dir) {
    case 'f': motorsDrive(s, s); break;
    case 'b': motorsDrive(-s, -s); break;
    case 'l': motorsDrive(-s, s); break;
    case 'r': motorsDrive(s, -s); break;
    default: motorsStop(); break;
  }
}

static void seqStart(const Step* steps, uint8_t count, uint8_t speed, float rightScale = TRICK_RIGHT_SCALE) {
  seq.steps = steps;
  seq.count = count;
  seq.index = 0;
  seq.speed = speed;
  seq.rightScale = rightScale;
  seq.nextMs = millis();
  seq.active = true;
}

static void seqStop() {
  seq.active = false;
  motorsStop();
}

static void seqUpdate() {
  if (!seq.active || !due(seq.nextMs)) return;
  if (seq.index >= seq.count) {
    seqStop();
    return;
  }
  const Step& st = seq.steps[seq.index++];
  if (st.look >= 0) faceLook((LookDir)st.look, st.ms + 300);
  driveDir(st.dir, seq.speed);
  seq.nextMs = millis() + stepMs(st.dir, st.ms, seq.rightScale);
}

// ---- State ----
static Level level = Level::Normal;
static Preferences prefs;
static uint32_t lastActivity = 0;
static uint32_t nextIdleAt = 0;
static uint32_t nextFidgetAt = 0;
static bool eyesClosed = false;
static RoutineMode routine = RoutineMode::Unknown;
static int8_t focusPct = -1;
static bool pickedUp = false;
static bool sulking = false;
static uint32_t kickUntil = 0;
static uint32_t nextKickAt = 0;
static uint32_t nextNapAt = 0;
static uint32_t napUntil = 0;

static struct {
  bool active;
  char text[22];
  uint32_t until;
  uint32_t nextAt;
} attn;

bool levelFromName(const char* s, Level& out) {
  if (strcmp(s, "quiet") == 0) { out = Level::Quiet; return true; }
  if (strcmp(s, "normal") == 0) { out = Level::Normal; return true; }
  if (strcmp(s, "party") == 0) { out = Level::Party; return true; }
  return false;
}

const char* levelName(Level l) {
  return l == Level::Quiet ? "quiet" : l == Level::Party ? "party" : "normal";
}

// The routine's mode, unless someone is interacting (commands, attention, held).
static RoutineMode style() {
  if (attn.active || pickedUp || millis() - lastActivity < OVERRIDE_MS) return RoutineMode::Unknown;
  const PomoPhase pomo = pomoNow().phase;
  if (pomo != PomoPhase::Off) return pomo == PomoPhase::Focus ? RoutineMode::Focus : RoutineMode::Break;
  return routine;
}

static void scheduleIdle() {
  const RoutineMode s = style();
  if (s == RoutineMode::Weekend) {
    nextIdleAt = millis() + random(WEEKEND_MOVE_MIN_MS, WEEKEND_MOVE_MAX_MS);
    return;
  }
  const bool party = level == Level::Party;
  nextIdleAt = millis() + random(party ? IDLE_PARTY_MIN_MS : IDLE_NORMAL_MIN_MS,
                                 party ? IDLE_PARTY_MAX_MS : IDLE_NORMAL_MAX_MS);
}

static void scheduleFidget() {
  uint32_t lo, hi;
  switch (style()) {
    case RoutineMode::Focus: lo = FIDGET_FOCUS_MIN_MS; hi = FIDGET_FOCUS_MAX_MS; break;
    case RoutineMode::Weekend:
    case RoutineMode::Lunch: lo = FIDGET_CALM_MIN_MS; hi = FIDGET_CALM_MAX_MS; break;
    case RoutineMode::Waking: lo = FIDGET_WAKING_MIN_MS; hi = FIDGET_WAKING_MAX_MS; break;
    default:
      lo = level == Level::Quiet ? FIDGET_QUIET_MIN_MS
           : level == Level::Party ? FIDGET_PARTY_MIN_MS : FIDGET_NORMAL_MIN_MS;
      hi = level == Level::Quiet ? FIDGET_QUIET_MAX_MS
           : level == Level::Party ? FIDGET_PARTY_MAX_MS : FIDGET_NORMAL_MAX_MS;
  }
  nextFidgetAt = millis() + random(lo, hi);
}

// Self-initiated wheel motion: never in quiet, never over another motion.
static bool canMove() {
  return level != Level::Quiet && !seq.active && !eyesClosed && !napUntil;
}

void behaviorInit() {
  prefs.begin("robot", false);
  const uint8_t saved = prefs.getUChar("level", (uint8_t)Level::Normal);
  level = saved <= (uint8_t)Level::Party ? (Level)saved : Level::Normal;
  lastActivity = millis();
  scheduleIdle();
  scheduleFidget();
}

Level behaviorLevel() { return level; }
bool behaviorBusy() { return seq.active; }

void behaviorSetLevel(Level l) {
  level = l;
  prefs.putUChar("level", (uint8_t)l);
  scheduleIdle();
  scheduleFidget();
}

void behaviorNoteActivity() {
  lastActivity = millis();
  scheduleFidget();
  if (napUntil) {
    napUntil = 0;
    faceSetExpr(Expr::Neutral, 0);
  }
  if (eyesClosed) {
    eyesClosed = false;
    faceSetExpr(Expr::Neutral, 0);  // reopens the eyes
  }
}

void behaviorStop() {
  seqStop();
}

bool behaviorMove(char dir, uint16_t ms, uint8_t speed) {
  if (dir != 'f' && dir != 'b' && dir != 'l' && dir != 'r') return false;
  ms = constrain(ms, MOVE_MIN_MS, MOVE_MAX_MS);
  speed = constrain(speed, SPEED_MIN, SPEED_MAX);
  uint8_t n = 0;
  if (dir == 'l' || dir == 'r') {
    // Robot's left is the viewer's right.
    const bool toScreenRight = (dir == 'l') == LOOK_FROM_VIEWER;
    singleMove[n++] = {0, 250, (int8_t)(toScreenRight ? LookDir::East : LookDir::West)};
    faceLook(toScreenRight ? LookDir::East : LookDir::West, ms + 750);
  } else {
    faceSetExpr(dir == 'f' ? Expr::Surprised : Expr::Angry, ms + 500);
  }
  if (dir == 'b' && BACK_VIA_TURNS) {
    backMove[2].ms = ms;
    seqStart(backMove, LEN(backMove), TRICK_SPEED);
    return true;
  }
  singleMove[n++] = {dir, ms, -1};
  seqStart(singleMove, n, speed, RIGHT_TURN_SCALE);
  return true;
}

static bool runTrick(const char* name, uint8_t speed) {
  if (strcmp(name, "rest") == 0) {
    seqStop();
    faceSetExpr(Expr::Tired, 0);  // stays resting until the next command
    faceClose();
    eyesClosed = true;
    return true;
  }
  if (strcmp(name, "yawn") == 0) {
    faceSetExpr(Expr::Sleepy, 2500);
    return true;
  }
  if (strcmp(name, "spin_small") == 0) {
    faceSetExpr(Expr::Curious, 1200);
    seqStart(SPIN_SMALL, sizeof(SPIN_SMALL) / sizeof(SPIN_SMALL[0]), speed);
    return true;
  }
  for (const Trick& t : TRICKS) {
    if (strcmp(name, t.name) != 0) continue;
    uint32_t total = 0;
    for (uint8_t i = 0; i < t.count; i++) total += t.steps[i].ms;
    faceSetExpr(t.face, total + 500);
    if (t.laugh) faceLaugh();
    seqStart(t.steps, t.count, speed);
    return true;
  }
  return false;
}

bool behaviorTrick(const char* name) { return runTrick(name, TRICK_SPEED); }

void behaviorAttention(const char* text) {
  attn.active = true;
  strlcpy(attn.text, text && text[0] ? text : "", sizeof(attn.text));
  attn.until = millis() + ATTN_MAX_MS;
  attn.nextAt = millis();
}

void behaviorAttentionClear() {
  if (!attn.active) return;
  attn.active = false;
  faceSetCaption("", 0);
  faceSetExpr(Expr::Neutral, 0);
}

static void attentionUpdate() {
  if (!attn.active) return;
  if (due(attn.until)) {
    behaviorAttentionClear();
    return;
  }
  if (!due(attn.nextAt)) return;
  attn.nextAt = millis() + ATTN_REPEAT_MS;
  faceSetExpr(Expr::Question, 0);
  faceSetCaption(attn.text, 0);
  if (level != Level::Quiet && !seq.active && !pickedUp) {
    seqStart(ATTN_WIGGLE, sizeof(ATTN_WIGGLE) / sizeof(ATTN_WIGGLE[0]), IDLE_SPEED);
  }
}

bool behaviorEvent(const char* e) {
  if (strcmp(e, "working") == 0) {
    behaviorAttentionClear();
    faceSetExpr(Expr::Thinking, 0);
  } else if (strcmp(e, "waiting") == 0) {
    behaviorAttention("Need you!");
  } else if (strcmp(e, "done") == 0) {
    behaviorAttentionClear();
    faceSetBase(Expr::Neutral);
    if (level == Level::Quiet) faceSetExpr(Expr::Happy, 5000);
    else runTrick(level == Level::Party ? "dance" : "nod", TRICK_SPEED);
  } else if (strncmp(e, "tool_", 5) == 0) {
    // What Claude is doing right now: a glance only, never over attention, a trick or a pick-up.
    if (attn.active || pickedUp || seq.active || eyesClosed) return true;
    const char* tool = e + 5;
    if (strcmp(tool, "read") == 0) seqStart(READ_SCAN, LEN(READ_SCAN), IDLE_SPEED);
    else if (strcmp(tool, "edit") == 0) { faceSetExpr(Expr::Happy, 1200); faceLook(LookDir::South, 1800); }
    else if (strcmp(tool, "run") == 0) faceLook(LookDir::East, 1500);
    else if (strcmp(tool, "web") == 0) faceLook(LookDir::North, 1500);
    else return false;
  } else if (strcmp(e, "idle") == 0) {
    behaviorAttentionClear();
    faceSetExpr(Expr::Neutral, 0);
  } else {
    return false;
  }
  return true;
}

// A short facial gesture, only over the plain resting face (never over thinking,
// attention, a trick or a face Claude chose).
static void fidget() {
  static const LookDir DIRS[] = {LookDir::NorthEast, LookDir::NorthWest, LookDir::East,
                                 LookDir::West, LookDir::SouthEast, LookDir::SouthWest};
  switch (random(9)) {
    case 0: faceSetExpr(Expr::Happy, 2000); break;
    case 1: faceSetExpr(Expr::Curious, 2500); break;
    case 2: faceSetExpr(Expr::Love, 2000); break;
    case 3: faceSetExpr(Expr::Surprised, 1200); break;
    case 4: faceSetExpr(Expr::Happy, 1500); faceLaugh(); break;
    case 5: faceConfused(); break;
    case 6: faceSetExpr(Expr::Sleepy, 2500); break;  // yawn
    default: faceLook(DIRS[random(sizeof(DIRS) / sizeof(DIRS[0]))], 1500); break;
  }
}

static void foodFidget() {
  faceShowFood(4000);
  faceSetCaption(TXT_FOOD[random(sizeof(TXT_FOOD) / sizeof(TXT_FOOD[0]))], 3);
  if (random(2)) faceSetExpr(Expr::Love, 2000);
  else faceLook(LookDir::South, 2000);  // eyeing the plate
}

static void idleUpdate() {
  if (seq.active || attn.active || eyesClosed || pickedUp) return;
  const RoutineMode s = style();
  if (s == RoutineMode::Sleep) return;

  if (s == RoutineMode::Weekend) {  // short naps to rest the screen
    if (napUntil && due(napUntil)) {
      napUntil = 0;
      faceSetExpr(Expr::Neutral, 0);
      nextNapAt = millis() + random(NAP_EVERY_MIN_MS, NAP_EVERY_MAX_MS);
    }
    if (napUntil) return;
    if (!nextNapAt) nextNapAt = millis() + random(NAP_EVERY_MIN_MS, NAP_EVERY_MAX_MS);
    if (due(nextNapAt) && faceExpr() == Expr::Neutral) {
      napUntil = millis() + random(NAP_MIN_MS, NAP_MAX_MS);
      faceSetExpr(Expr::Sleepy, 0);
      faceClose();
      return;
    }
  }

  if (due(nextFidgetAt)) {
    scheduleFidget();
    if (faceExpr() == Expr::Neutral) {
      if (s == RoutineMode::Lunch) foodFidget();
      else if (s == RoutineMode::Waking && random(2)) faceSetExpr(Expr::Sleepy, 2500);
      else fidget();
    }
  }
  if (!due(nextIdleAt)) return;
  scheduleIdle();
  if (s == RoutineMode::Focus || s == RoutineMode::Waking) return;  // no wheels while you work
  if (!canMove() || faceExpr() != Expr::Neutral) return;
  if (s == RoutineMode::Weekend) {
    seqStart(WIGGLE_SMALL, LEN(WIGGLE_SMALL), ROUTINE_SPEED);
    return;
  }
  runTrick(IDLE_TRICKS[random(sizeof(IDLE_TRICKS) / sizeof(IDLE_TRICKS[0]))], IDLE_SPEED);
}

// ---- Daily routine ----
static void routineCue(RoutineMode from, RoutineMode to) {
  switch (to) {
    case RoutineMode::Break:
      faceSetCaption(TXT_BREAK, 5);
      faceSetExpr(Expr::Happy, 3000);
      if (canMove()) seqStart(STRETCH, LEN(STRETCH), ROUTINE_SPEED);
      break;
    case RoutineMode::Focus:
      faceSetCaption(TXT_FOCUS, 3);
      if (canMove()) seqStart(NOD_SMALL, LEN(NOD_SMALL), ROUTINE_SPEED);
      break;
    case RoutineMode::Lunch: {
      const char* line[] = {TXT_LUNCH};
      faceShowMessage(line, 1, true, 5);
      faceShowFood(8000);
      if (canMove()) seqStart(WIGGLE_SMALL, LEN(WIGGLE_SMALL), ROUTINE_SPEED);
      break;
    }
    case RoutineMode::Sleep:
      faceSetCaption(TXT_GOODNIGHT, 4);
      break;
    case RoutineMode::Waking:
      faceSetExpr(Expr::Sleepy, 3000);
      break;
    default: break;
  }
  (void)from;
}

void behaviorSetRoutine(RoutineMode m, int8_t pct) {
  focusPct = pct;
  if (m == routine) return;
  const RoutineMode from = routine;
  routine = m;
  if (from != RoutineMode::Unknown && m != RoutineMode::Unknown) routineCue(from, m);
  napUntil = 0;
  nextNapAt = 0;
  scheduleFidget();
  scheduleIdle();
}

static void routineVisuals() {
  const RoutineMode s = style();
  const bool sleep = s == RoutineMode::Sleep;
  if (sleep != faceSleeping()) faceSetSleep(sleep);
  faceSetDim(s == RoutineMode::Weekend);
  const PomoAt pomo = pomoNow();
  if (pomo.phase == PomoPhase::Focus) faceSetProgress(pomo.pct);  // even while someone is driving
  else faceSetProgress(s == RoutineMode::Focus ? focusPct : -1);
}

// ---- Picked up (MPU-6050, see imu.cpp) ----
void behaviorPickup(PickupEvent e) {
  switch (e) {
    case PickupEvent::PickedUp: {
      pickedUp = true;
      sulking = false;
      napUntil = 0;
      eyesClosed = false;
      seqStop();
      const char* line[] = {TXT_PUT_ME_DOWN};
      faceShowMessage(line, 1, true, 2);
      faceSetExpr(Expr::Angry, 0);
      faceSetCaption(TXT_PUT_ME_DOWN, 0);
      kickUntil = millis() + KICK_FOR_MS;
      nextKickAt = millis();
      break;
    }
    case PickupEvent::PutDown:
      pickedUp = false;
      seqStop();
      faceSetBase(Expr::Neutral);
      faceSetExpr(Expr::Happy, 2500);
      faceSetCaption(TXT_PHEW, 3);
      break;
    case PickupEvent::UpsideDown: {
      const char* line[] = {TXT_HELP};
      faceShowMessage(line, 1, true, 3);
      faceSetExpr(Expr::Surprised, 3000);
      break;
    }
    case PickupEvent::Shaken: {
      const char* line[] = {TXT_DIZZY};
      faceShowMessage(line, 1, true, 2);
      faceSetExpr(Expr::Confused, 3000);
      break;
    }
    default: break;
  }
}

bool behaviorPickedUp() { return pickedUp; }

// ---- Presence (Bluetooth, presence.cpp) ----
static void wakeEyes() {
  napUntil = 0;
  eyesClosed = false;
}

void behaviorPresence(PresenceEvent e, bool missedYou) {
  if (pickedUp || attn.active || routine == RoutineMode::Sleep) return;
  switch (e) {
    case PresenceEvent::Arrived:
      wakeEyes();
      faceSetBase(Expr::Neutral);
      faceSetExpr(missedYou ? Expr::Love : Expr::Happy, 4000);
      faceSetCaption(TXT_HELLO, 3);
      if (level != Level::Quiet && !seq.active) runTrick(missedYou ? "dance" : "wiggle", IDLE_SPEED);
      break;
    case PresenceEvent::Left:
      if (seq.active) return;
      faceSetExpr(Expr::Sleepy, 0);
      faceClose();
      eyesClosed = true;  // napping until someone comes back or sends a command
      break;
    case PresenceEvent::Missed:
      wakeEyes();
      faceSetBase(Expr::Sad);
      faceSetExpr(Expr::Sad, 0);
      faceSetCaption(TXT_MISSED, 5);
      break;
    default: break;
  }
}

// ---- Pomodoro (pomo.cpp) ----
void behaviorPomo(PomoPhase from, PomoPhase to) {
  if (to == PomoPhase::Break) {
    behaviorAttention(TXT_STAND_UP);  // asks again every 20 s until the break ends
    return;
  }
  behaviorAttentionClear();
  if (to == PomoPhase::Focus) {
    faceSetCaption(TXT_FOCUS, 3);
    faceSetExpr(Expr::Happy, 2000);
    if (from == PomoPhase::Break && canMove()) seqStart(NOD_SMALL, LEN(NOD_SMALL), ROUTINE_SPEED);
    return;
  }
  if (from == PomoPhase::Break) {  // finished every cycle (pomoStop reports Off -> Off)
    const char* line[] = {TXT_POMO_DONE};
    faceShowMessage(line, 1, false, 5);
    faceSetExpr(Expr::Love, 4000);
    if (level != Level::Quiet && !seq.active) runTrick("nod", TRICK_SPEED);
  }
}

static void pickupUpdate() {
  if (!pickedUp) return;
  if (!sulking && due(kickUntil)) {
    sulking = true;  // gave up kicking: sulk without moving
    seqStop();
    faceSetExpr(Expr::Sad, 0);
    faceSetCaption(TXT_SULK, 0);
    return;
  }
  if (sulking || seq.active || !due(nextKickAt) || level == Level::Quiet) return;
  seqStart(KICK, LEN(KICK), KICK_SPEED);
  uint32_t kickMs = 0;
  for (const Step& st : KICK) kickMs += st.ms;
  nextKickAt = millis() + kickMs + KICK_GAP_MS;
}

void behaviorUpdate() {
  seqUpdate();
  pickupUpdate();
  attentionUpdate();
  routineVisuals();
  idleUpdate();
}
