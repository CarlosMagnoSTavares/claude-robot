#pragma once
#include <Arduino.h>

// Setup hotspot "Desktop-Robot" with captive DNS and the local control page.
// Only runs when the robot is not on a saved network.
void portalStart();
void portalStop();
void portalLoop();
bool portalRunning();
uint8_t portalClients();
