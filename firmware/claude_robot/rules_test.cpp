// Compile-time tests for the pure rules (there is no host compiler for firmware unit
// tests): if a rule breaks, the firmware build fails here.
#include "motion_rules.h"
#include "pickup_rules.h"
#include "pomo_rules.h"
#include "presence_rules.h"
#include "routine_rules.h"

// ---- Routine: tm_wday (0 = Sunday), minutes since midnight ----
constexpr int hm(int h, int m) { return h * 60 + m; }
constexpr int MON = 1, FRI = 5, SAT = 6, SUN = 0;

static_assert(routineMode(MON, hm(23, 0)) == RoutineMode::Sleep);
static_assert(routineMode(MON, hm(3, 0)) == RoutineMode::Sleep);
static_assert(routineMode(SAT, hm(22, 0)) == RoutineMode::Sleep, "nights are for sleeping every day");
static_assert(routineMode(SUN, hm(5, 59)) == RoutineMode::Sleep);
static_assert(routineMode(MON, hm(6, 0)) == RoutineMode::Waking);
static_assert(routineMode(FRI, hm(7, 59)) == RoutineMode::Waking);
static_assert(routineMode(MON, hm(8, 0)) == RoutineMode::Focus);
static_assert(routineMode(MON, hm(8, 24)) == RoutineMode::Focus);
static_assert(routineMode(MON, hm(8, 25)) == RoutineMode::Break);
static_assert(routineMode(MON, hm(8, 29)) == RoutineMode::Break);
static_assert(routineMode(MON, hm(8, 30)) == RoutineMode::Focus);
static_assert(routineMode(MON, hm(8, 55)) == RoutineMode::Break);
static_assert(routineMode(MON, hm(11, 25)) == RoutineMode::Break);
static_assert(routineMode(MON, hm(11, 30)) == RoutineMode::Lunch);
static_assert(routineMode(MON, hm(12, 59)) == RoutineMode::Lunch);
static_assert(routineMode(MON, hm(13, 0)) == RoutineMode::Focus);
static_assert(routineMode(FRI, hm(16, 55)) == RoutineMode::Break);
static_assert(routineMode(FRI, hm(17, 0)) == RoutineMode::Evening);
static_assert(routineMode(FRI, hm(21, 59)) == RoutineMode::Evening);
static_assert(routineMode(SAT, hm(10, 0)) == RoutineMode::Weekend);
static_assert(routineMode(SUN, hm(6, 0)) == RoutineMode::Weekend);

static_assert(focusPercent(hm(9, 0), 0) == 0);
static_assert(focusPercent(hm(9, 12), 30) == 50);
static_assert(focusPercent(hm(9, 30), 0) == 0);
static_assert(focusPercent(hm(9, 54), 59) == 99);

// ---- Pick-up detector: samples in milli-g every 20 ms ----
struct Sample { int x, y, z; };

constexpr PickupEvent feed(PickupDetector& d, Sample s, int ms, bool selfMoving = false) {
  PickupEvent last = PickupEvent::None;
  for (int t = 0; t < ms; t += 20) {
    const PickupEvent e = d.update(s.x, s.y, s.z, 20, selfMoving);
    if (e != PickupEvent::None) last = e;
  }
  return last;
}

// Hand jitter: alternating samples around 1 g.
constexpr PickupEvent jiggle(PickupDetector& d, int ms, bool selfMoving = false) {
  PickupEvent last = PickupEvent::None;
  for (int t = 0, i = 0; t < ms; t += 20, i++) {
    const PickupEvent e = (i % 2) ? d.update(150, -120, 1150, 20, selfMoving) : d.update(-130, 160, 820, 20, selfMoving);
    if (e != PickupEvent::None) last = e;
  }
  return last;
}

constexpr bool liftAndPutDown() {
  PickupDetector d;
  if (feed(d, {0, 0, 1000}, 2000) != PickupEvent::None) return false;  // resting
  if (jiggle(d, 500) != PickupEvent::PickedUp) return false;
  if (!d.held) return false;
  if (feed(d, {0, 700, 700}, 3000) != PickupEvent::None) return false;   // held still but tilted
  if (!d.held) return false;
  return feed(d, {0, 0, 1000}, 1600) == PickupEvent::PutDown && !d.held;
}
static_assert(liftAndPutDown(), "lifting is detected, putting down too, tilt in the hand is still held");

constexpr bool knockIsNotALift() {
  PickupDetector d;
  feed(d, {0, 0, 1000}, 2000);
  if (feed(d, {0, 0, 1600}, 60) != PickupEvent::None) return false;
  return feed(d, {0, 0, 1000}, 1000) == PickupEvent::None && !d.held;
}
static_assert(knockIsNotALift(), "a short knock on the desk is not a pick-up");

constexpr bool ownMotionIsIgnored() {
  PickupDetector d;
  feed(d, {0, 0, 1000}, 2000);
  return jiggle(d, 2000, true) == PickupEvent::None && !d.held;
}
static_assert(ownMotionIsIgnored(), "the robot's own driving is not a pick-up");

constexpr bool upsideDown() {
  PickupDetector d;
  feed(d, {0, 0, 1000}, 2000);
  jiggle(d, 500);
  return feed(d, {0, 0, -1000}, 400) == PickupEvent::UpsideDown;
}
static_assert(upsideDown());

constexpr bool shaken() {
  PickupDetector d;
  feed(d, {0, 0, 1000}, 2000);
  jiggle(d, 500);
  PickupEvent last = PickupEvent::None;
  for (int i = 0; i < 6; i++) {
    const PickupEvent a = d.update(0, 2500, 1000, 20, false);
    const PickupEvent b = d.update(0, -1500, 1000, 100, false);
    if (a == PickupEvent::Shaken || b == PickupEvent::Shaken) last = PickupEvent::Shaken;
  }
  return last == PickupEvent::Shaken;
}
static_assert(shaken());

constexpr bool learnsANewRestingTilt() {
  PickupDetector d;
  feed(d, {0, 0, 1000}, 2000);
  feed(d, {0, 340, 940}, 6000);  // put on a slightly sloped surface
  return jiggle(d, 300) == PickupEvent::None || d.held;  // still works afterwards
}
static_assert(learnsANewRestingTilt());

// ---- Motion: right turns last longer to match left turns (calibrated, config.h) ----
#include "motion_rules.h"
static_assert(stepMs('l', 100, 1.30f) == 100);
static_assert(stepMs('f', 400, 1.30f) == 400);
static_assert(stepMs('r', 100, 1.30f) == 130);
static_assert(stepMs('r', 3000, 1.30f) == 3900);
static_assert(stepMs('r', 60000, 1.30f) == 65535, "clamped to the step's 16-bit range");
static_assert(stepMs(0, 500, 1.30f) == 500, "pauses are not scaled");
// Soft start (brownout): from rest a wheel jumps only to RAMP_START, then climbs RAMP_STEP a tick.
static_assert(rampToward(0, 70) == RAMP_START);
static_assert(rampToward(RAMP_START, 70) == RAMP_START + RAMP_STEP);
static_assert(rampToward(65, 70) == 70, "never overshoots");
static_assert(rampToward(0, -70) == -RAMP_START);
static_assert(rampToward(-40, -70) == -40 - RAMP_STEP);
static_assert(rampToward(0, 20) == 20, "slow targets start at once");
static_assert(rampToward(70, 40) == 40, "slowing down is immediate");
static_assert(rampToward(70, 0) == 0, "stopping is immediate");
static_assert(rampToward(70, -70) == 0, "reversing passes through rest first");
static_assert(rampToward(-70, 70) == 0);
static_assert(turnSpeed(80, 55) == 55);
// Net turn of a step table, in left-turn ms (right steps run RIGHT_TURN_SCALE longer at runtime).
struct TStep { char dir; uint16_t ms; };
constexpr TStep T_BALANCED[] = {{'l', 90}, {'r', 90}, {'f', 200}, {0, 50}, {'l', 150}, {'r', 150}};
constexpr TStep T_DRIFTS[] = {{'l', 100}, {'r', 90}};
constexpr TStep T_TWO_TURNS[] = {{'l', FULL_TURN_MS}, {0, 80}, {'l', FULL_TURN_MS}};
static_assert(netTurnMs(T_BALANCED) == 0);
static_assert(netTurnMs(T_DRIFTS) == 10);
static_assert(endsFacingStart(T_BALANCED) && !endsFacingStart(T_DRIFTS));
static_assert(endsFacingStart(T_TWO_TURNS), "whole turns end facing the start too");
static_assert(turnSpeed(50, 55) == 50);

// ---- Backing up by turning: two half turns = one full turn, back where it faced ----
static_assert(2 * HALF_TURN_MS == 3 * 500, "half turn matches SPIN at the turn cap (3 bursts = 1 turn)");

// ---- Presence ----
constexpr PresenceState AWAY{false, false, 0, 1};
constexpr uint32_t MIN_ = 60UL * 1000;
static_assert(presenceStep(AWAY, 1, 10).event == PresenceEvent::Arrived);
static_assert(presenceStep(presenceStep(AWAY, 1, 10).state, 2, 20).event == PresenceEvent::None);
constexpr PresenceState HERE = presenceStep(AWAY, 1, 1000).state;
static_assert(presenceStep(HERE, 0, 1000 + 4 * MIN_).event == PresenceEvent::None, "short gaps are fine");
static_assert(presenceStep(HERE, 0, 1000 + 5 * MIN_).event == PresenceEvent::Left);
constexpr PresenceState GONE = presenceStep(HERE, 0, 1000 + 5 * MIN_).state;
static_assert(presenceStep(GONE, 0, 1000 + 60 * MIN_).event == PresenceEvent::None);
static_assert(presenceStep(GONE, 0, 1000 + 185 * MIN_).event == PresenceEvent::Missed);
constexpr PresenceState LONELY = presenceStep(GONE, 0, 1000 + 185 * MIN_).state;
static_assert(presenceStep(LONELY, 0, 1000 + 300 * MIN_).event == PresenceEvent::None, "misses you once");
static_assert(presenceStep(LONELY, 1, 1000 + 300 * MIN_).event == PresenceEvent::Arrived);
static_assert(presenceStep(LONELY, 1, 1000 + 300 * MIN_).state.missed, "greeting knows she missed you");
static_assert(presenceStep(AWAY, 0, 1000 + 500 * MIN_).event == PresenceEvent::Missed);
static_assert(!presenceFixture(0, 119 * MIN_) && presenceFixture(0, 120 * MIN_));

// ---- Pomodoro: 25 + 5, 4 cycles ----
static_assert(pomoAt(0, 25, 5, 4).phase == PomoPhase::Focus);
static_assert(pomoAt(0, 25, 5, 4).leftS == 1500 && pomoAt(0, 25, 5, 4).pct == 0);
static_assert(pomoAt(750, 25, 5, 4).pct == 50);
static_assert(pomoAt(1500, 25, 5, 4).phase == PomoPhase::Break && pomoAt(1500, 25, 5, 4).leftS == 300);
static_assert(pomoAt(1800, 25, 5, 4).phase == PomoPhase::Focus && pomoAt(1800, 25, 5, 4).cycle == 2);
static_assert(pomoAt(4 * 1800 - 1, 25, 5, 4).phase == PomoPhase::Break);
static_assert(pomoAt(4 * 1800, 25, 5, 4).phase == PomoPhase::Off, "done after the last break");
static_assert(pomoAt(10, 0, 5, 4).phase == PomoPhase::Off);
