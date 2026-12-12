#pragma once
#include <Arduino.h>

// left/right: -100..100 (% duty, sign = direction). Values are clamped.
void motorsInit();
void motorsDrive(int8_t left, int8_t right);
void motorsStop();
void motorsPark();  // wheels held off through deep sleep (pins would float and spin a motor)
