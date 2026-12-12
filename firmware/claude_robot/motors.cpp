#include "motors.h"
#include "config.h"
#include <driver/gpio.h>

static const uint8_t PINS[4] = {PIN_L_FWD, PIN_L_BACK, PIN_R_FWD, PIN_R_BACK};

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

void motorsDrive(int8_t left, int8_t right) {
  wheel(PIN_L_FWD, PIN_L_BACK, left, LEFT_INVERT);
  wheel(PIN_R_FWD, PIN_R_BACK, right, RIGHT_INVERT);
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
