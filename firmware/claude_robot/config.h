#pragma once
#include <Arduino.h>

// ---- Pins (Spotpear ESP32-C3 Mini Robot Car B, Basic wiring) ----
constexpr uint8_t PIN_SDA = 8;
constexpr uint8_t PIN_SCL = 9;
constexpr uint8_t OLED_ADDR = 0x3C;
// 0 or 2 (180 degrees). The Spotpear frame mounts the OLED upside down.
constexpr uint8_t SCREEN_ROTATION = 2;

// Wheel pins, from stock motorWifi(): forward = GPIO0 + GPIO3.
constexpr uint8_t PIN_L_FWD = 0;
constexpr uint8_t PIN_L_BACK = 1;
constexpr uint8_t PIN_R_FWD = 3;
constexpr uint8_t PIN_R_BACK = 2;
// Flip if a wheel turns the wrong way.
constexpr bool LEFT_INVERT = false;
constexpr bool RIGHT_INVERT = false;

constexpr uint32_t PWM_FREQ = 1000;
constexpr uint8_t PWM_RES = 8;

// ---- Motion limits ----
constexpr uint16_t MOVE_MIN_MS = 100;
constexpr uint16_t MOVE_MAX_MS = 3000;
constexpr uint8_t SPEED_MIN = 30;
constexpr uint8_t SPEED_MAX = 100;
constexpr uint8_t SPEED_DEFAULT = 80;

// Turn calibration (drawn clock, 2026-12-14, both wheels, 55% turn cap): 600 ms left =
// 150 deg, 780 ms right = 165 deg, so right turns last 1.18x longer. Below ~45% PWM the
// motors barely start, which makes short pulses unpredictable: keep self-initiated moves at 70%.
constexpr float RIGHT_TURN_SCALE = 1.18f;
// Tricks alternate short left/right pulses without stopping: there the right side needs
// far less extra time (wiggle drifted 30 deg and dance 60 deg right at 1.18). Tuned
// trick by trick with the owner: every trick must end facing where it started.
constexpr float TRICK_RIGHT_SCALE = 1.00f;
// Turning spins both wheels against each other: the biggest current draw, which browned
// out the board on battery. Turns never run faster than this (with the soft start).
constexpr uint8_t TURN_SPEED_MAX = 55;

// Set true if a wheel cannot spin backward: a back move then becomes half a turn
// left, forward, half a turn left. (2026-12: a bad solder joint, now fixed.)
constexpr bool BACK_VIA_TURNS = false;

// Eyes look toward where the robot turns, as seen by a person facing it
// (robot's right = viewer's left). Set false to mirror.
constexpr bool LOOK_FROM_VIEWER = true;

// ---- Hotspot ----
constexpr const char* AP_SSID = "Desktop-Robot";

// ---- Daily routine (see routine_rules.h) ----
constexpr bool ROUTINE_ENABLED = true;
// POSIX TZ: Brasilia, UTC-3, no daylight saving time.
constexpr const char* ROUTINE_TZ = "<-03>3";
// Speed of the routine's tiny wheel cues (short steps keep them discreet).
constexpr uint8_t ROUTINE_SPEED = 70;
constexpr uint8_t KICK_SPEED = 70;

// ---- On-screen texts (ASCII only: the OLED font has no accents) ----
constexpr const char* TXT_PUT_ME_DOWN = "ME SOLTA!";
constexpr const char* TXT_PHEW = "Ufa...";
constexpr const char* TXT_HELP = "SOCORRO!";
constexpr const char* TXT_DIZZY = "Tonta...";
constexpr const char* TXT_SULK = "Hmpf!";
constexpr const char* TXT_BREAK = "Pausa!";
constexpr const char* TXT_FOCUS = "Foco";
constexpr const char* TXT_LUNCH = "Almoco!";
constexpr const char* TXT_GOODNIGHT = "Boa noite";
constexpr const char* TXT_HELLO = "Oi!";
constexpr const char* TXT_MISSED = "Cade voce?";
constexpr const char* TXT_STAND_UP = "Levanta! Pausa";
constexpr const char* TXT_POMO_DONE = "Pomodoro feito!";
constexpr const char* TXT_FOOD[] = {"Fome...", "Nham nham", "Comida?", "Sobremesa?", "Hmm, pizza"};
