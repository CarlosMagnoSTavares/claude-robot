#include "motors.h"
#include "config.h"
#include "motion_rules.h"
#include <driver/gpio.h>

static const uint8_t PINS[4] = {PIN_L_FWD, PIN_L_BACK, PIN_R_FWD, PIN_R_BACK};

// Soft start (motion_rules.h rampToward): motorsDrive sets the target, motorsUpdate climbs.
static int8_t targetL = 0, targetR = 0, curL = 0, curR = 0;
static uint32_t lastRampMs = 0;

void motorsInit() {
  for (uint8_t p : PINS) {
    gpio_hold_dis((gpio_num_t)p);  // released after a deep sleep by motorsPark()
    pinMode(p, OUTPUT);
    digitalWrite(p, LOW);
    ledcAttach(p, PWM_FREQ, PWM_RES);
    ledcWrite(p, 0);
  }
}

static void wheel(uint8_t fwdPin, uint8_t backPin, int v, bool invert) {
  if (invert) v = -v;
  v = constrain(v, -100, 100);
  const uint32_t duty = (255U * (uint32_t)abs(v) + 50U) / 100U;
  ledcWrite(fwdPin, v > 0 ? duty : 0);
  ledcWrite(backPin, v < 0 ? duty : 0);
}

static void apply() {
  wheel(PIN_L_FWD, PIN_L_BACK, curL, LEFT_INVERT);
  wheel(PIN_R_FWD, PIN_R_BACK, curR, RIGHT_INVERT);
}

static void rampOnce() {
  curL = rampToward(curL, targetL);
  curR = rampToward(curR, targetR);
}

void motorsDrive(int8_t left, int8_t right) {
  targetL = (int8_t)constrain(left, -100, 100);
  targetR = (int8_t)constrain(right, -100, 100);
  rampOnce();  // stops and slow-downs now; starts at RAMP_START
  lastRampMs = millis();
  apply();
}

void motorsUpdate() {
  if (curL == targetL && curR == targetR) return;
  const uint32_t now = millis();
  if (now - lastRampMs < RAMP_TICK_MS) return;
  lastRampMs = now;
  rampOnce();
  apply();
}

void motorsStop() { motorsDrive(0, 0); }

void motorsPark() {
  for (uint8_t p : PINS) {
    ledcDetach(p);
    pinMode(p, OUTPUT);
    digitalWrite(p, LOW);
    gpio_hold_en((gpio_num_t)p);
  }
  gpio_deep_sleep_hold_en();
}
