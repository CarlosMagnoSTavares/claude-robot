#pragma once

// Outbound WSS connection to the Cloudflare relay (RELAY_HOST/RELAY_PATH in secrets.h).
// Runs only while the robot is on a saved Wi-Fi network.
void relayInit();
void relayStop();
void relayLoop();
bool relayConnected();
void relayNotifyStatus();  // send a status frame on the next loop
