#include "pomo.h"
#include "behavior.h"

static bool running = false;
static uint32_t startMs = 0;
static uint16_t focusMin = 25, breakMin = 5;
static uint8_t cycles = 4;
static PomoPhase lastPhase = PomoPhase::Off;

void pomoStart(uint16_t f, uint16_t b, uint8_t c) {
  focusMin = f;
  breakMin = b;
  cycles = c;
  startMs = millis();
  running = true;
  lastPhase = PomoPhase::Focus;
  behaviorPomo(PomoPhase::Off, PomoPhase::Focus);
}

void pomoStop() {
  if (!running) return;
  running = false;
  behaviorPomo(PomoPhase::Off, PomoPhase::Off);  // stopped by hand: no celebration
  lastPhase = PomoPhase::Off;
}

PomoAt pomoNow() {
  if (!running) return {PomoPhase::Off, 0, 0, -1};
  return pomoAt((millis() - startMs) / 1000, focusMin, breakMin, cycles);
}

void pomoUpdate() {
  if (!running) return;
  const PomoPhase phase = pomoNow().phase;
  if (phase == lastPhase) return;
  behaviorPomo(lastPhase, phase);
  lastPhase = phase;
  if (phase == PomoPhase::Off) running = false;
}
