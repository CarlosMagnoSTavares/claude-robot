#pragma once
#include <ArduinoJson.h>

// Executes one command object ({"t": "...", ...}) and fills `out` with
// "ok" (+ "error" or reply fields). Shared by the hotspot page and the relay.
bool commandHandle(JsonObjectConst in, JsonObject out);
void commandsLoop();  // performs a scheduled reboot
