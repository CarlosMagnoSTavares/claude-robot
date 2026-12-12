#pragma once
#include <Arduino.h>
#include "presence_rules.h"

// Someone at the desk, from Bluetooth: any strong nearby device that is not furniture.
void presenceInit();
void presenceUpdate();  // starts a short passive scan every few seconds, reacts when it ends
bool presenceHere();
uint8_t presenceNear();
bool presenceActive();  // false until Wi-Fi settled, and all boot long after a brownout  // strong non-fixture devices in the last scan
