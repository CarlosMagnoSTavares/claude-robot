#include "behavior.h"
#include "config.h"
#include "face.h"
#include "motors.h"
#include <Preferences.h>

// ---- Timings (tune with the owner) ----
constexpr uint32_t ATTN_REPEAT_MS = 20000;
constexpr uint32_t ATTN_MAX_MS = 300000;
constexpr uint32_t IDLE_NORMAL_MIN_MS = 120000, IDLE_NORMAL_MAX_MS = 300000;
constexpr uint32_t IDLE_PARTY_MIN_MS = 45000, IDLE_PARTY_MAX_MS = 120000;
constexpr uint8_t TRICK_SPEED = 80;
constexpr uint8_t IDLE_SPEED = 55;
// Visual-only fidgets (no wheels) keep the face lively between tricks.
constexpr uint32_t FIDGET_QUIET_MIN_MS = 15000, FIDGET_QUIET_MAX_MS = 30000;
constexpr uint32_t FIDGET_NORMAL_MIN_MS = 6000, FIDGET_NORMAL_MAX_MS = 15000;
constexpr uint32_t FIDGET_PARTY_MIN_MS = 3000, FIDGET_PARTY_MAX_MS = 8000;

// A step drives both wheels in one direction for ms, optionally moving the eyes.
// dir: 'f' 'b' 'l' 'r' or 0 (stand still). look: -1 = leave eyes alone.
struct Step {
  char dir;
  uint16_t ms;
  int8_t look;
};

#define S_(d, ms) {d, ms, -1}
#define SL(d, ms, look) {d, ms, (int8_t)LookDir::look}

static const Step DANCE[] = {S_('l', 170), S_('r', 170), S_('l', 170), S_('r', 170),
                             S_('f', 240), S_('b', 240), S_('l', 150), S_('r', 150)};
static const Step WIGGLE[] = {S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90), S_('l', 90), S_('r', 90)};
static const Step PARTY[] = {S_('l', 180), S_('r', 180), S_('l', 180), S_('r', 180), S_('f', 260), S_(0, 90),
                             S_('b', 260), S_(0, 90),    S_('l', 420), S_(0, 120),   S_('r', 420), S_(0, 120),
                             S_('f', 180), S_('b', 180), S_('f', 180), S_('b', 180), S_('l', 150), S_('r', 150),
                             S_(0, 120)};
static const Step SPIN[] = {S_('l', 520), S_(0, 80), S_('l', 520), S_(0, 80), S_('l', 520)};
static const Step SPIN_SMALL[] = {S_('l', 300), S_(0, 150), S_('r', 300)};
static const Step NOD[] = {SL('f', 120, South), SL('b', 120, North), SL('f', 120, South), SL('b', 120, Center)};
static const Step SHAKE[] = {SL('l', 100, West), SL('r', 100, East), SL('l', 100, West), SL('r', 100, Center)};
static const Step LOOK_AROUND[] = {SL(0, 700, West), SL(0, 700, East), SL(0, 600, North), SL(0, 400, Center)};
static const Step ATTN_WIGGLE[] = {S_('l', 150), S_('r', 150), S_('l', 150), S_('r', 150)};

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
static const char* const STILL_TRICKS[] = {"look_around", "yawn"};  // no wheel motion

static inline bool due(uint32_t t) { return (int32_t)(millis() - t) >= 0; }

// ---- Sequence engine ----
static struct {
  const Step* steps;
  uint8_t count;
  uint8_t index;
  uint8_t speed;
  uint32_t nextMs;
  bool active;
} seq;

static Step singleMove[2];  // [optional look-ahead pause, the move]

static void driveDir(char dir, uint8_t speed) {
  const int8_t s = (int8_t)speed;
  switch (dir) {
    case 'f': motorsDrive(s, s); break;
    case 'b': motorsDrive(-s, -s); break;
    case 'l': motorsDrive(-s, s); break;
    case 'r': motorsDrive(s, -s); break;
    default: motorsStop(); break;
  }
}

static void seqStart(const Step* steps, uint8_t count, uint8_t speed) {
  seq.steps = steps;
  seq.count = count;
  seq.index = 0;
  seq.speed = speed;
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
  seq.nextMs = millis() + st.ms;
}

// ---- State ----
static Level level = Level::Normal;
static Preferences prefs;
static uint32_t lastActivity = 0;
static uint32_t nextIdleAt = 0;
static uint32_t nextFidgetAt = 0;
static bool eyesClosed = false;
static bool selfMotionOk = false;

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

static void scheduleIdle() {
  const bool party = level == Level::Party;
  nextIdleAt = millis() + random(party ? IDLE_PARTY_MIN_MS : IDLE_NORMAL_MIN_MS,
                                 party ? IDLE_PARTY_MAX_MS : IDLE_NORMAL_MAX_MS);
}

static void scheduleFidget() {
  const uint32_t lo = level == Level::Quiet ? FIDGET_QUIET_MIN_MS
                      : level == Level::Party ? FIDGET_PARTY_MIN_MS : FIDGET_NORMAL_MIN_MS;
  const uint32_t hi = level == Level::Quiet ? FIDGET_QUIET_MAX_MS
                      : level == Level::Party ? FIDGET_PARTY_MAX_MS : FIDGET_NORMAL_MAX_MS;
  nextFidgetAt = millis() + random(lo, hi);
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
  if (eyesClosed) {
    eyesClosed = false;
    faceSetExpr(Expr::Neutral, 0);  // reopens the eyes
  }
}

void behaviorAllowSelfMotion(bool ok) { selfMotionOk = ok; }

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
  singleMove[n++] = {dir, ms, -1};
  seqStart(singleMove, n, speed);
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
  if (level != Level::Quiet && selfMotionOk && !seq.active) {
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

static void idleUpdate() {
  if (seq.active || attn.active || eyesClosed) return;
  if (due(nextFidgetAt)) {
    scheduleFidget();
    if (faceExpr() == Expr::Neutral) fidget();
  }
  if (!due(nextIdleAt)) return;
  scheduleIdle();
  if (level == Level::Quiet || faceExpr() != Expr::Neutral) return;
  const char* pick = selfMotionOk ? IDLE_TRICKS[random(sizeof(IDLE_TRICKS) / sizeof(IDLE_TRICKS[0]))]
                                  : STILL_TRICKS[random(sizeof(STILL_TRICKS) / sizeof(STILL_TRICKS[0]))];
  runTrick(pick, IDLE_SPEED);
}

void behaviorUpdate() {
  seqUpdate();
  attentionUpdate();
  idleUpdate();
}
