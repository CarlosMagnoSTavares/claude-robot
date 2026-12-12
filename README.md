# Claude Robot

Give your Claude a body. This turns the **Spotpear ESP32-C3 Mini Robot Car B** (a tiny two-wheeled desk robot with a 0.96" OLED face) into the physical companion of [Claude Code](https://claude.com/claude-code):

- Claude can **drive it, change its face, show short messages and call for your attention** through an MCP server.
- It **reacts on its own** to what Claude is doing: thinking eyes while Claude works, a "?" and a wiggle when Claude needs you, a happy nod when a task is done.
- When nobody drives it, it does **small idle tricks** (look around, yawn, wiggle…) and keeps the face lively with small visual gestures every few seconds (the screen never sleeps).
- It joins **any normal Wi-Fi** (up to 5 saved networks), so it works at home, at the office or on your phone's hotspot. You control it from anywhere through a small Cloudflare relay.
- **English control page** on your phone, online (with a token) and offline (setup hotspot).

Daily usage guide in Portuguese: [MANUAL.md](MANUAL.md).

> Hardware, wiring and stock firmware come from Spotpear: [Spotpear/ESP32-C3-Mini-Robot-Car-B](https://github.com/Spotpear/ESP32-C3-Mini-Robot-Car-B) · [product wiki](https://spotpear.com/wiki/ESP32-C3-0.96-inch-Robot-LCD-Display.html). Build the **Basic** version with their [wiring diagram](https://github.com/Spotpear/ESP32-C3-Mini-Robot-Car-B/blob/main/Hardware/Basic_Version-Wiring_Diagram.png) and [assembly video](https://github.com/Spotpear/ESP32-C3-Mini-Robot-Car-B/blob/main/wiki-video.mp4) first, then come back here.

The robot is called **Aurora** (she/her): the page, the voice persona and the MCP instructions use that name. To rename yours, change it in `ui/control.html`, `ui/voice-core.mjs` and `relay/src/mcp.ts`.

## How it works

```
 Claude Code (any PC) ──MCP over HTTPS──┐
 Claude Code hooks ─────HTTPS POST──────┤
 Phone browser ─────────HTTPS───────────┤
                                        ▼
                  Cloudflare Worker + Durable Object (relay/)
                                        ▲
                 outbound WSS (the robot keeps it open, reconnects)
                                        │
                          ESP32-C3 robot (firmware/)
```

The robot only makes an **outbound** connection, so it works behind any router or office NAT that allows normal HTTPS. Commands are validated by the relay, then executed by the firmware. Nothing is queued: if the robot is offline you get "robot offline", and it never replays stale moves later.

| Folder | What |
|---|---|
| `firmware/claude_robot/` | Arduino sketch (ESP32 core 3.x): motors, eyes, tricks, Wi-Fi, relay client, setup hotspot |
| `relay/` | Cloudflare Worker: robot WebSocket hub, REST API, online page, MCP server, hook events |
| `ui/` | The control page (one source for both the hotspot and the online page; `scripts/gen-pages.mjs` builds both) |
| `hooks/` | Claude Code hook script + installer |
| `scripts/` | Windows PowerShell build/flash/backup/rollback helpers |

## Wiring

![Wiring: ESP32-C3 SuperMini, MX1508 motor driver, SSD1306 OLED, 2 N20 motors, 18350 battery](docs/wiring.jpg)

| ESP32-C3 pin | Goes to |
|---|---|
| 8 | OLED SDA |
| 9 | OLED SCK (SCL) |
| 3 / 2 | Motor driver IN1 / IN2 (right wheel: forward / back) |
| 1 / 0 | Motor driver IN3 / IN4 (left wheel: back / forward) |
| 5V, G | Battery + / - (also motor driver + / -, OLED VDD / GND) |

Wired differently? Change the pins in `firmware/claude_robot/config.h`. Robots still on firmware older than the turn calibration (their status has no `imu` field) are handled by the relay (`relay/src/compat.ts`): it replays turning tricks as calibrated moves, stretches right turns, keeps the firmware's own drifting wheel fidgets off and runs small calibrated ones itself until the robot is reflashed. Motors are never identical: if tricks leave the robot facing a different way, calibrate `RIGHT_TURN_SCALE` there (on a drawn clock: turn left and right for the same time at 70% and compare the angles). Below ~45% PWM these motors barely start, so self-initiated moves run at 70%. The OLED sits upside down in the Spotpear frame, so the firmware rotates the image (`SCREEN_ROTATION`).

## What you need

- The robot, assembled (Basic version), and a USB-C **data** cable.
- A free [Cloudflare](https://dash.cloudflare.com/sign-up) account (Workers free plan is enough). A domain on Cloudflare is optional but recommended: some office networks block `*.workers.dev`.
- Node.js 20+, Python 3 with `pip install esptool`, and [Arduino CLI](https://arduino.github.io/arduino-cli/) with the ESP32 core:
  ```
  arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
  arduino-cli core update-index
  arduino-cli core install esp32:esp32@3.3.12
  arduino-cli lib install "Adafruit SSD1306" "Adafruit GFX Library" "ArduinoJson" "WebSockets"
  ```
- Claude Code.

The scripts are PowerShell (Windows). On macOS/Linux run the same `arduino-cli` / `esptool` commands by hand (the FQBN is in `scripts/common.ps1`).

## Setup

### 1. Deploy the relay

```bash
cd relay
npm install
cp wrangler.example.jsonc wrangler.jsonc   # PowerShell: copy wrangler.example.jsonc wrangler.jsonc
# Two random secrets: one for the robot, one for you (Claude Code, hooks, web page).
node -e "const t=()=>require('crypto').randomBytes(32).toString('base64url');require('fs').writeFileSync('.dev.vars','DEVICE_TOKEN='+t()+'\nUSER_TOKEN='+t()+'\n')"
```

Optional: in `relay/wrangler.jsonc`, uncomment `routes` and set your own domain (for example `robot.yourdomain.com`, which must be a zone in your Cloudflare account). Without it, the relay lives at `https://claude-robot-relay.<your-subdomain>.workers.dev`. Then:

```bash
npx wrangler login
npx wrangler deploy --secrets-file .dev.vars
npm test   # optional
```

`.dev.vars` and `wrangler.jsonc` are git-ignored. Keep `.dev.vars` secret: `USER_TOKEN` controls your robot.

### 2. Flash the firmware

```powershell
copy firmware\claude_robot\secrets.example.h firmware\claude_robot\secrets.h
```

Fill in `secrets.h`: `RELAY_HOST` (your relay host, no `https://`), `DEVICE_TOKEN` (from `.dev.vars`) and, optionally, your home Wi-Fi as `SEED_SSID` / `SEED_PASS` so the first boot connects without setup. `secrets.h` is git-ignored.

Plug the robot in and run:

```powershell
.\scripts\backup-flash.ps1   # optional: full 4 MB backup of what is on the robot now
.\scripts\flash.ps1          # builds and flashes; finds the robot's COM port by itself
```

If the upload fails: hold **BOOT**, tap **RST**, release **BOOT**, run it again. While the chip is in download mode a wheel may spin by itself; that is normal and stops when the firmware boots.

#### Updates over Wi-Fi

After the first USB flash, update from any PC on the same network as the robot:

```powershell
.\scripts\ota.ps1            # asks the relay for the robot's IP (uses ~/.claude/robot/config.json)
.\scripts\ota.ps1 -Ip 192.168.1.36
```

It is protected by `OTA_PASSWORD` from `secrets.h` (make it long and random). The wheels stop and the screen shows "Atualizando..." during the update.

### 3. Wi-Fi

- The robot tries its saved networks (strongest first). The screen shows its IP when it is online.
- If none is found, it opens the open hotspot **`Desktop-Robot`** and the screen says `Setup: Desktop-Robot`. Join it with your phone, the page opens (or go to `http://192.168.4.1`), add your network under **Wi-Fi networks**, then **Reboot robot**.
- Once online, manage the 5 networks from the online page (for example add your office Wi-Fi while at home). Passwords are write-only.
- Works with normal password networks (WPA2/WPA3 Personal). Enterprise logins and "click to accept" portals are not supported: use your phone's hotspot there.

### 4. Online page

Open `https://<your relay host>/` on any device and paste your `USER_TOKEN` once (it stays in that browser). Drive, play tricks, change faces, send messages, set the mood level, manage Wi-Fi.

### Voice mode (phone)

The online page has a **Voice** panel: talk to the robot with your phone's microphone and hear it answer in a squeaky robot voice, while it reacts with faces, tricks and tiny moves. Its personality is a sweet, naive little robot whose innocent answers sometimes carry a double meaning only adults catch (never explicit).

- Speech recognition and speech synthesis run in the phone's browser (Chrome on Android/desktop, Safari on iPhone). It picks a female voice in your language when it can guess one from the voice names; the **Voice** list lets you choose another (saved in that browser).
- Replies come from a **free [OpenRouter](https://openrouter.ai/keys) model**. Paste your OpenRouter key in the panel: it is stored only in that browser and sent only to openrouter.ai (the page's CSP allows exactly that), never to your relay.
- "Auto" tries the best free model first and moves to the next one when a free model is busy (rate limited).
- Ask it to do anything its body can do, mid-conversation: tricks (dance, spin, nap...), moves with a duration ("go forward for 2 seconds", "turn left"), looking around, stop, writing on the screen, changing the mood level. Several in a row work too ("dance, then spin and look up"); they run in order while it talks.
- The model may only choose from a fixed list of faces and actions (at most 6 per reply); moves are 0.3–3 s at 70% speed.
- Ask her to turn off and she really does: `{"t":"poweroff"}` closes her eyes, holds the wheel pins low, switches the screen and Wi-Fi off and enters deep sleep with no wake source. The power switch, a USB replug (battery switch off) or RST turns her back on.
- Long memory: the last 40 messages go to the model word for word; past 60, the oldest are folded ("compacted") by the same free model into short notes about you (names, likes, plans, running jokes) that ride in the system prompt. History and notes stay in that browser's localStorage, are sent only to OpenRouter, and **Forget conversation** clears them.

Logic tests: `node --test ui/voice-core.test.mjs`.

### 5. Connect Claude Code (MCP + hooks, one command)

On the online page, open **Connect Claude Code** and press **Copy command**. Paste it in a terminal (PowerShell, cmd, bash or zsh) on any PC that runs Claude Code and has Node.js 18+, then restart Claude Code. The command downloads `/connect.mjs` from your relay (the installer in `hooks/install.mjs`, with the hook inlined; it holds no secrets) and runs it with your URL and token. It:

- checks the token against the relay (a wrong token changes nothing),
- adds the `robot` MCP server for all projects (`claude mcp add --scope user ...`),
- installs the hooks of step 6.

The same panel has the command to disconnect a PC. From a clone of this repo you can run the installer directly instead:

```bash
node hooks/install.mjs --url https://<your relay host> --token <USER_TOKEN>
```

Then just ask Claude: *"say hi with the robot"*, *"show me a question face when you need me"*.

| Tool | Does |
|---|---|
| `robot_status` | online?, Wi-Fi, signal, level, face |
| `move` | forward/back/left/right, 100–3000 ms, speed 30–100% |
| `stop` | stop the wheels |
| `set_face` | neutral, happy, sad, angry, tired, surprised, curious, confused, thinking, love, question, sleepy |
| `look` | point the eyes (robot's point of view) |
| `show_message` | short text on the screen (ASCII; accents are removed) |
| `get_attention` / `clear_attention` | "?" face + wiggle + text, repeats every 20 s, up to 5 min |
| `do_trick` | dance, wiggle, party, spin, nod, shake, look_around, yawn, rest |
| `set_level` | quiet / normal / party |

Wi-Fi management is deliberately **not** exposed to Claude.

### 6. Automatic reactions (hooks)

Installed by step 5. The installer copies the hook to `~/.claude/robot/`, saves the URL and token in `~/.claude/robot/config.json`, and adds entries to `~/.claude/settings.json`. Your existing hooks are kept, a backup is written, and it is safe to run twice. `node hooks/install.mjs --uninstall` removes the hooks and the MCP server.

| Claude Code event | Robot |
|---|---|
| You send a prompt / a tool finishes | thinking eyes |
| Permission request or a question for you | "?" face + wiggle + "Need you!" |
| Claude finishes | happy (quiet), nod (normal), dance (party) |

With several Claude sessions open, "needs you" wins over "working". Only `session_id` and the event name leave your PC: never prompts, file contents or tool output. The hook sends from a detached process and always exits 0, so a dead network never slows or breaks Claude Code.

## Daily routine (works offline)

Aurora follows a weekday routine on her own, no internet or Claude needed (rules in `firmware/claude_robot/routine_rules.h`, times in Brasília time; change `ROUTINE_TZ` in `config.h`):

| When | What she does |
|---|---|
| Every day 22:00–06:00 | Sleeps: eyes closed, floating "Zzz", dimmed screen, wheels still |
| Mon–Fri 06:00–08:00 | Waking up: sleepy face, yawns |
| Mon–Fri 08:00–17:00 | Pomodoro on the clock: focus :00–:25 and :30–:55 (thin progress line, rare fidgets, no wheel tricks), break :25–:30 and :55–:00 (tiny stretch + "Pausa!"), tiny nod + "Foco" when focus starts |
| Mon–Fri 11:30–13:00 | Lunch: "Almoco!", burger icon, hungry faces |
| Mon–Fri 17:00–22:00 | Normal behavior |
| Sat–Sun 06:00–22:00 | Calm: dimmed screen, short naps, a tiny move every 15–30 min |

- Commands, Claude and attention always win; the routine comes back 2 minutes after the last one. Level `quiet` never moves the wheels.
- The clock comes from the internet (NTP). Offline, open the hotspot page (`192.168.4.1`) once from your phone: it sends the phone's time. Until the time is known she behaves normally.
- Texts are in `config.h` (Portuguese by default; the OLED font is ASCII only). If the tiny cues only make the motors hum, raise `ROUTINE_SPEED`.
- The rules are checked at compile time (`rules_test.cpp`): a broken rule fails the build.

## Presence, pomodoro, calendar, eyes and games

- **Presence (Bluetooth, firmware):** a passive scan every 10 s counts strong nearby devices (about -62 dBm, an arm's length). Devices present without a break for 2 h count as furniture (PC, keyboard) and are ignored. Someone arrives: happy face, `Oi!`, a wiggle (a dance if she missed you). Nobody near for 5 min: she naps. Away 3 h: sad face, `Cade voce?`. Nights (sleep routine) are ignored. The status shows `here` and `near`. Phones rotate their Bluetooth address, so she cannot tell who it is.
- **Pomodoro (firmware):** `{"t":"pomo","focus":25,"brk":5,"cycles":4}` / `{"t":"pomo_stop"}`, the **Pomodoro** card, the `pomodoro` MCP tool or voice ("start a pomodoro"). A bar fills the screen during focus; at the break she asks for attention (`Levanta! Pausa`) every 20 s. Status: `pomo`, `pomo_left`, `pomo_cycle`.
- **Calendar (relay):** paste a private ICS link (Outlook or Google, https only, those hosts only) in the **Calendar** card. A cron runs every minute: attention with the meeting name 2 min before, a message at the start. Weekly/daily/monthly recurrences, EXDATE and moved instances are handled; the link is stored in the Durable Object and never returned.
- **Eyes follow me (`/eyes`):** a page for the PC with a webcam. MediaPipe's face detector (pinned CDN, runs in the browser) finds your face; only `look` commands reach the robot. Curious when you leave the frame, happy when you come back. A checkbox swaps sides.
- **Tests (hooks):** the hook spots test commands (vitest, jest, pytest, cargo test, go test, node --test, npm test...) and reads pass/fail from the output **on your PC**; only `start`/`pass`/`fail` is sent. She watches curiously, nods on green, shakes on red (faces only in quiet).
- **Voice games:** rock-paper-scissors (her move is drawn on the phone, so the model cannot cheat), hot potato (the screen ticks, no wheels, burns at a random 6-15 s), 20 questions.
- **Mirrors Claude (hooks):** the hook sends the kind of tool about to run (read/edit/run/web, from its name only). She sweeps her eyes low while Claude reads, looks down happily while it edits, glances aside for commands and up for the web; at most one glance every 1.5 s.
- **Morning weather and evening diary (relay):** the robot's city-level location comes from Cloudflare when she connects. At 08:00 local time she shows the Open-Meteo forecast (sad face and "Leva guarda-chuva!" if rain is likely). At 17:30 she shows the day: pomodoros, green and red tests, finished Claude tasks, arrival time.
- **Mouth (voice mode only):** a small smile under the eyes while voice mode is on, moving while the phone speaks; it disappears when voice stops, or 2 min after the page goes away.
- **Reset reason:** the status has `reset` (power, restart, crash, watchdog, brownout...) to tell a crash from a power cut.
- **Back moves:** this unit's right wheel cannot spin backward, so `BACK_VIA_TURNS` (config.h) turns a requested back move into half a turn, forward, half a turn. Set it false after fixing the motor driver.

## Pick-up reactions (optional MPU-6050)

Add an MPU-6050 / MPU-6500 module (GY-521) on the OLED's I2C bus: VCC to 3.3V, GND, SDA to GPIO 8, SCL to GPIO 9 (AD0 unconnected). No new pins, and without it nothing changes. Then Aurora:

- picked up: "ME SOLTA!", angry face, kicks her wheels in short bursts for 10 s, then sulks ("Hmpf!");
- put back down: "Ufa..." and a relieved face; upside down: "SOCORRO!"; shaken: dizzy ("Tonta...");
- reports `held` in `robot_status`, and in voice mode she complains out loud.

Her own driving is ignored, and she learns which way is "down" while sitting still, so the module can be mounted in any orientation.

## Mood levels

| Level | Idle tricks | Attention / events |
|---|---|---|
| `quiet` | none, faces only | faces only, no motion |
| `normal` (default) | every 2–5 min, tiny | small wiggle, nod when done |
| `party` | every 45 s–2 min | dance when done |

Every move is capped at 3 s, idle tricks end where they started, and the wheels stop at once if the connection drops. Timings live at the top of `firmware/claude_robot/behavior.cpp`.

## Back to the stock firmware

```powershell
.\scripts\rollback.ps1   # downloads Spotpear's ROBOOT.bin and flashes it at 0x0
```

## Troubleshooting

- **Screen shows a small circle in the top-right corner:** online on Wi-Fi but not connected to the relay. Check `RELAY_HOST` / `DEVICE_TOKEN` in `secrets.h` and that the relay is deployed.
- **A wheel turns the wrong way:** flip `LEFT_INVERT` / `RIGHT_INVERT` in `config.h`.
- **Eyes look the "wrong" way when turning:** flip `LOOK_FROM_VIEWER` in `config.h`.
- **Office Wi-Fi works but the robot stays offline:** the network may block `workers.dev` or WebSockets. Use a custom domain, or the phone hotspot.

## Credits and license

- Robot hardware, wiring and stock firmware: [Spotpear](https://github.com/Spotpear/ESP32-C3-Mini-Robot-Car-B) (not redistributed here).
- Eyes: [FluxGarage RoboEyes](https://github.com/FluxGarage/RoboEyes) by Dennis Hoelscher, GPL-3.0 (bundled in `firmware/claude_robot/`).
- Libraries: Adafruit SSD1306 & GFX, ArduinoJson, arduinoWebSockets (links2004), Cloudflare Workers.

This project is licensed under the **GNU GPL v3.0** (see `LICENSE`), because the firmware includes RoboEyes (GPL-3.0).
