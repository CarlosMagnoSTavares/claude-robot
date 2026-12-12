#include "face.h"
#include "config.h"
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

class FaceDisplay;
static void drawOverlay(FaceDisplay& d);

// RoboEyes is a template over the display type and calls display() at the end of
// every frame; shadowing display() here lets us draw overlays on top of the eyes.
class FaceDisplay : public Adafruit_SSD1306 {
 public:
  FaceDisplay() : Adafruit_SSD1306(128, 64, &Wire, -1) {}
  void display() {
    drawOverlay(*this);
    Adafruit_SSD1306::display();
  }
};

#include "FluxGarage_RoboEyes.h"  // defines N, E, DEFAULT... macros: keep below our names

static FaceDisplay oled;
static RoboEyes<FaceDisplay> eyes(oled);

static const char* const EXPR_NAMES[] = {
  "neutral", "happy", "sad", "angry", "tired", "surprised", "curious",
  "confused", "thinking", "love", "question", "sleepy"};
static const char* const LOOK_NAMES[] = {"c", "n", "ne", "e", "se", "s", "sw", "w", "nw"};

static inline bool due(uint32_t t) { return (int32_t)(millis() - t) >= 0; }

static Expr cur = Expr::Neutral;
static Expr base = Expr::Neutral;
static uint32_t exprUntil = 0;
static uint32_t lookUntil = 0;
static uint32_t animAt = 0;
static bool animFlip = false;

static struct {
  char lines[3][22];
  uint8_t n;
  bool big;
  uint32_t until;
  bool on;
} msg;

static char caption[22] = "";
static uint32_t captionUntil = 0;
static bool offlineDot = false;
static bool sleeping = false;
static bool dimWanted = false;
static int8_t progressPct = -1;
static uint32_t foodUntil = 0;
static uint32_t mouthUntil = 0;  // smile shown until then
static uint32_t talkUntil = 0;   // moving until then
static bool overlayEyes = true;  // false while drawing message/hearts frames
static uint32_t frameAt = 0;

bool exprFromName(const char* s, Expr& out) {
  for (uint8_t i = 0; i < (uint8_t)Expr::Count; i++) {
    if (strcmp(s, EXPR_NAMES[i]) == 0) { out = (Expr)i; return true; }
  }
  return false;
}

const char* exprName(Expr e) {
  return (uint8_t)e < (uint8_t)Expr::Count ? EXPR_NAMES[(uint8_t)e] : "neutral";
}

bool lookFromName(const char* s, LookDir& out) {
  for (uint8_t i = 0; i < 9; i++) {
    if (strcmp(s, LOOK_NAMES[i]) == 0) { out = (LookDir)i; return true; }
  }
  return false;
}

static bool idleAllowed(Expr e) {
  return e == Expr::Neutral || e == Expr::Happy || e == Expr::Tired;
}

static void resetShape() {
  eyes.setWidth(36, 36);
  eyes.setHeight(36, 36);
  eyes.setBorderradius(8, 8);
  eyes.setCuriosity(false);
  eyes.setMood(DEFAULT);
  eyes.setPosition(DEFAULT);
  eyes.setAutoblinker(ON, 3, 2);
}

static void applyExpr(Expr e) {
  cur = e;
  animAt = millis();
  resetShape();
  eyes.open();
  switch (e) {
    case Expr::Happy: eyes.setMood(HAPPY); break;
    case Expr::Sad: eyes.setMood(TIRED); eyes.setPosition(S); break;
    case Expr::Angry: eyes.setMood(ANGRY); break;
    case Expr::Tired: eyes.setMood(TIRED); break;
    case Expr::Surprised:
      eyes.setWidth(30, 30);
      eyes.setHeight(46, 46);
      eyes.setBorderradius(15, 15);
      break;
    case Expr::Curious: eyes.setCuriosity(true); break;
    case Expr::Question: eyes.setCuriosity(true); eyes.setPosition(W); break;
    case Expr::Sleepy:
      eyes.setMood(TIRED);
      eyes.setHeight(18, 18);
      eyes.setAutoblinker(ON, 6, 3);
      break;
    default: break;
  }
  eyes.setIdleMode(idleAllowed(e) && !lookUntil, 2, 2);
  if (sleeping) {  // a timed face ending must not reopen sleeping eyes
    eyes.setAutoblinker(OFF);
    eyes.setIdleMode(false);
    eyes.close();
  }
}

void faceSetExpr(Expr e, uint32_t ms) {
  exprUntil = ms ? millis() + ms : 0;
  if (!ms) base = e;
  applyExpr(e);
}

void faceSetBase(Expr e) { base = e; }
Expr faceExpr() { return cur; }

void faceLook(LookDir d, uint32_t holdMs) {
  eyes.setIdleMode(false);
  eyes.setPosition((uint8_t)d);
  lookUntil = millis() + (holdMs ? holdMs : 3000);
}

void faceLaugh() { eyes.anim_laugh(); }
void faceConfused() { eyes.anim_confused(); }
void faceClose() { eyes.setAutoblinker(OFF); eyes.setIdleMode(false); eyes.close(); }
void faceOpen() { applyExpr(cur); }

static void copyLine(char* dst, const char* src) {
  uint8_t i = 0;
  for (; src && src[i] && i < 21; i++) {
    const char c = src[i];
    dst[i] = (c >= 0x20 && c <= 0x7E) ? c : '?';
  }
  dst[i] = 0;
}

void faceShowMessage(const char* const* lines, uint8_t n, bool big, uint16_t secs) {
  msg.n = n > 3 ? 3 : n;
  for (uint8_t i = 0; i < msg.n; i++) copyLine(msg.lines[i], lines[i]);
  msg.big = big && msg.n <= 2;
  msg.until = millis() + (uint32_t)constrain(secs, 2, 60) * 1000UL;
  msg.on = msg.n > 0;
}

void faceClearMessage() { msg.on = false; }

void faceSetCaption(const char* text, uint16_t secs) {
  copyLine(caption, text);
  captionUntil = (secs && caption[0]) ? millis() + secs * 1000UL : 0;
}

void faceSetOfflineDot(bool on) { offlineDot = on; }

void faceSetDim(bool dim) {
  if (dim == dimWanted) return;  // called every loop: only talk to the display on change
  dimWanted = dim;
  oled.dim(dim || sleeping);
}

void faceSetSleep(bool on) {
  if (on == sleeping) return;
  sleeping = on;
  oled.dim(on || dimWanted);
  applyExpr(on ? Expr::Neutral : base);
}

bool faceSleeping() { return sleeping; }

void faceOff() {
  oled.clearDisplay();
  oled.display();
  oled.ssd1306_command(SSD1306_DISPLAYOFF);
}
void faceSetProgress(int8_t pct) { progressPct = pct; }
void faceShowFood(uint32_t ms) { foodUntil = millis() + ms; }

constexpr uint32_t MOUTH_KEEP_MS = 120000;
constexpr uint32_t TALK_KEEP_MS = 15000;

void faceSetMouth(Mouth m) {
  const uint32_t now = millis();
  mouthUntil = m == Mouth::Off ? 0 : now + MOUTH_KEEP_MS;
  talkUntil = m == Mouth::Talk ? now + TALK_KEEP_MS : 0;
}

// Small smile under the eyes; while talking it opens and closes in an uneven rhythm.
static void drawMouth(FaceDisplay& d) {
  const int16_t cx = 64, y = 55;
  d.fillRect(cx - 14, y - 4, 28, 10, SSD1306_BLACK);
  if (talkUntil && !due(talkUntil)) {
    static const uint8_t OPEN[] = {2, 6, 4, 8, 3, 7, 5, 2, 6, 8, 4, 3};
    const uint8_t h = OPEN[(millis() / 90) % sizeof(OPEN)];
    d.fillRoundRect(cx - 7, y + 1 - h / 2, 14, h, 3, SSD1306_WHITE);
    return;
  }
  d.drawFastHLine(cx - 6, y + 2, 12, SSD1306_WHITE);
  d.drawPixel(cx - 7, y + 1, SSD1306_WHITE);
  d.drawPixel(cx + 6, y + 1, SSD1306_WHITE);
}

static void printCentered(FaceDisplay& d, const char* s, int16_t y, uint8_t size) {
  const int16_t w = (int16_t)strlen(s) * 6 * size;
  d.setTextSize(size);
  d.setCursor((128 - w) / 2, y);
  d.print(s);
}

// Three z's of growing size drifting up on a 3 s loop.
static void drawZzz(FaceDisplay& d) {
  const uint32_t t = millis() % 3000;
  d.setTextColor(SSD1306_WHITE);
  for (uint8_t i = 0; i < 3; i++) {
    const int16_t rise = (int16_t)((t + i * 1000) % 3000) / 150;  // 0..19 px
    d.setTextSize(i + 1);
    d.setCursor(88 + i * 11, 40 - i * 12 - rise);
    d.print('z');
  }
}

static void drawBurger(FaceDisplay& d) {
  d.fillRect(1, 1, 24, 22, SSD1306_BLACK);
  d.fillRoundRect(3, 3, 20, 7, 3, SSD1306_WHITE);   // top bun
  d.drawFastHLine(2, 12, 22, SSD1306_WHITE);         // lettuce
  d.fillRect(3, 14, 20, 3, SSD1306_WHITE);           // patty
  d.fillRoundRect(3, 18, 20, 4, 2, SSD1306_WHITE);  // bottom bun
}

static void drawOverlay(FaceDisplay& d) {
  d.setTextColor(SSD1306_WHITE);
  if (overlayEyes && cur == Expr::Question) {
    // Eyes sit left (position W); the mark goes in the free space on the right.
    d.fillRect(100, 8, 28, 40, SSD1306_BLACK);
    d.setTextSize(4);
    d.setCursor(104, 12);
    d.print('?');
  }
  if (caption[0]) {
    d.fillRect(0, 55, 128, 9, SSD1306_BLACK);
    printCentered(d, caption, 56, 1);
  }
  if (offlineDot) d.drawCircle(124, 3, 2, SSD1306_WHITE);
  if (!overlayEyes) return;
  if (sleeping) drawZzz(d);
  if (foodUntil && !due(foodUntil)) drawBurger(d);
  if (mouthUntil && !due(mouthUntil) && !caption[0] && !sleeping) drawMouth(d);
  if (progressPct >= 0 && !caption[0]) d.drawFastHLine(0, 63, 1 + progressPct * 127 / 100, SSD1306_WHITE);
}

static void drawHeart(FaceDisplay& d, int16_t cx, int16_t cy, int16_t r) {
  d.fillCircle(cx - r, cy, r, SSD1306_WHITE);
  d.fillCircle(cx + r, cy, r, SSD1306_WHITE);
  d.fillTriangle(cx - 2 * r, cy + 1, cx + 2 * r, cy + 1, cx, cy + 2 * r + r, SSD1306_WHITE);
}

static void renderMessage() {
  overlayEyes = false;
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  const uint8_t size = msg.big ? 2 : 1;
  const int16_t lineH = msg.big ? 20 : 12;
  int16_t y = (64 - (int16_t)msg.n * lineH) / 2 + 2;
  for (uint8_t i = 0; i < msg.n; i++, y += lineH) printCentered(oled, msg.lines[i], y, size);
  oled.display();
  overlayEyes = true;
}

static void renderHearts() {
  overlayEyes = false;
  oled.clearDisplay();
  const int16_t r = ((millis() / 300) % 2) ? 9 : 8;  // gentle pulse
  drawHeart(oled, 38, 24, r);
  drawHeart(oled, 90, 24, r);
  oled.display();
  overlayEyes = true;
}

static void animate() {
  if (lookUntil) return;
  const uint32_t now = millis();
  switch (cur) {
    case Expr::Thinking:
      if (due(animAt)) {
        eyes.setPosition(animFlip ? NE : NW);
        animFlip = !animFlip;
        animAt = now + 1500;
      }
      break;
    case Expr::Curious:
      if (due(animAt)) {
        eyes.setPosition(animFlip ? E : W);
        animFlip = !animFlip;
        animAt = now + 1200;
      }
      break;
    case Expr::Confused:
      if (due(animAt)) {
        eyes.anim_confused();
        animAt = now + 2000;
      }
      break;
    default: break;
  }
}

void faceInit() {
  Wire.begin(PIN_SDA, PIN_SCL);
  oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  oled.setRotation(SCREEN_ROTATION);
  oled.clearDisplay();
  oled.display();
  eyes.begin(128, 64, 50);
  applyExpr(Expr::Neutral);
}

void faceUpdate() {
  if (exprUntil && due(exprUntil)) {
    exprUntil = 0;
    applyExpr(base);
  }
  if (lookUntil && due(lookUntil)) {
    lookUntil = 0;
    applyExpr(cur);
  }
  if (msg.on && due(msg.until)) msg.on = false;
  if (captionUntil && due(captionUntil)) {
    caption[0] = 0;
    captionUntil = 0;
  }
  animate();

  if (msg.on || cur == Expr::Love) {
    if (!due(frameAt)) return;
    frameAt = millis() + 100;
    msg.on ? renderMessage() : renderHearts();
    return;
  }
  eyes.update();
}
