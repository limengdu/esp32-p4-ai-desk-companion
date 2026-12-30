/* SPDX-License-Identifier: MIT */
#include "bridge_internal.h"

#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "driver/uart.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "m5_corep4x/bsp.h"
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char *TAG = "tt_body";

extern const uint8_t lights_bin_start[] asm("_binary_lights_bin_start");
extern const uint8_t lights_bin_end[] asm("_binary_lights_bin_end");

/* I2C addresses on CoreP4X internal bus (GPIO 11 SDA / GPIO 9 SCL). */
#define ADDR_INA226 0x41
#define ADDR_IOE 0x6F
#define ADDR_TOUCH 0x68
#define I2C_FREQ_HZ 100000
#define I2C_TIMEOUT_MS 50

/* PY32 IO expander LED registers. */
#define LED_CONFIG_REG 0x24
#define LED_BUFFER_REG 0x30
#define LED_COUNT 12
#define LED_REFRESH_VAL (LED_COUNT | 0x40)

/* lights.bin parameters verified from file header. */
#define LB_FRAMES 240
#define LB_TOUCH_FRAMES 38
#define LB_PERIOD_MS 40
#define LB_SHOW_MS 30000
#define LB_FADE_MS 1600
#define LB_MODES 17
#define LB_AUTO_MODE 17
#define LB_BLOCK_SIZE (LED_COUNT * (2 * LB_FRAMES + 3 * LB_TOUCH_FRAMES)) /* 7128 */
#define LB_TOUCH_DURATION_MS 1500
#define LB_PLAYLIST_LEN 14

static const uint8_t LB_PLAYLIST[LB_PLAYLIST_LEN] = {
    4, 7, 9, 5, 11, 6, 10, 8, 13, 15, 12, 16, 14, 0};

/* SCSCL serial bus servos on UART1 (TX=GPIO39, RX=GPIO12, 1 Mbps). */
#define SERVO_UART UART_NUM_1
#define SERVO_TX_PIN GPIO_NUM_39
#define SERVO_RX_PIN GPIO_NUM_12
#define SERVO_BAUD 1000000
#define SERVO_YAW_ID 1
#define SERVO_PITCH_ID 2
#define REG_ANGLE_LIMITS 9
#define REG_TORQUE 40
#define REG_GOAL 42
#define REG_POSITION 56
#define FEEDBACK_SIZE 15
#define SERVO_INTERVAL_MS 80
#define SERVO_STEP 7
#define TICKS_PER_DEG 3.2f
#define YAW_MIN_DEG -28.0f
#define YAW_MAX_DEG 28.0f
#define PITCH_MIN_DEG -10.0f
#define PITCH_MAX_DEG 14.0f
#define FEEDBACK_MARGIN 6
#define ALIGN_TIMEOUT_MS 90000
#define TOUCH_INTERVAL_MS 50

typedef enum {
  BS_UNAVAILABLE = 0,
  BS_POWER_OFF,
  BS_WARMING,
  BS_SETTLING,
  BS_READY,
  BS_ALIGNING,
  BS_FAULT,
} servo_fsm_t;

typedef struct {
  bool valid;
  int pos;
  int load;
  int current;
  int dir;
} feedback_hist_t;

static SemaphoreHandle_t s_mu = NULL;

/* Shared published state */
static char s_body_state[16] = "warming";
static char s_align_status[16] = "";
static bool s_lights_ready = false;
static uint32_t s_touch_rev = 0;
static char s_touch_kind[20] = "";

/* Control requests from JS/bridge */
static float s_target_yaw = 0.0f;
static float s_target_pitch = 0.0f;
static uint8_t s_saved_light_mode = 0;
static int s_preview_light_mode = -1; /* -1 means follow saved */
static volatile bool s_touch_ripple_req = false;
static volatile bool s_cmd_begin_align = false;
static volatile int s_cmd_end_align = 0; /* 0=none, 1=cancel, 2=save */
static volatile bool s_light_mode_changed = false;

/* I2C device handles */
static i2c_master_dev_handle_t s_dev_ina = NULL;
static i2c_master_dev_handle_t s_dev_ioe = NULL;
static i2c_master_dev_handle_t s_dev_touch = NULL;

/* LED engine state */
static const uint8_t *s_lb_data = NULL;
static bool s_lb_valid = false;
static uint8_t s_led_active_mode = 0;
static uint8_t s_led_prev_mode = 255;
static int s_led_static_shown = -1;
static int64_t s_led_last_ms = 0;
static int64_t s_led_phase_ms = -200;
static int64_t s_led_touch_ms = -1;

/* Touch state */
static bool s_touch_ready = false;
static int64_t s_touch_last_ms = 0;
static bool s_touch_active = false;
static int s_touch_origin = 0;
static bool s_touch_swiped = false;

/* Servo state */
static servo_fsm_t s_fsm = BS_UNAVAILABLE;
static bool s_owns_power = false;
static bool s_uart_ready = false;
static int64_t s_fsm_mark_ms = 0;
static int64_t s_align_start_ms = 0;
static int s_saved_yaw_center = 0;
static int s_limits[2][2] = {{0, 1000}, {0, 1000}};
static int s_neutral[2] = {512, 512};
static int s_sent[2] = {512, 512};
static feedback_hist_t s_hist[2];
static int s_stall[2] = {0, 0};
static int s_read_errors = 0;

static int64_t now_ms(void) {
  return esp_timer_get_time() / 1000;
}

static int clamp_int(int v, int lo, int hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

static uint16_t be16(const uint8_t *p) {
  return (uint16_t)(((uint16_t)p[0] << 8) | p[1]);
}

static uint16_t mix565(uint16_t a, uint16_t b, int weight) {
  if (weight <= 0) return a;
  if (weight >= 255) return b;
  int inv = 255 - weight;
  int r = (((a >> 11) & 31) * inv + ((b >> 11) & 31) * weight + 127) / 255;
  int g = (((a >> 5) & 63) * inv + ((b >> 5) & 63) * weight + 127) / 255;
  int bl = ((a & 31) * inv + (b & 31) * weight + 127) / 255;
  return (uint16_t)((r << 11) | (g << 5) | bl);
}

static void copy_str(char *dst, size_t dst_sz, const char *src) {
  if (dst_sz == 0) return;
  size_t len = src ? strnlen(src, dst_sz - 1) : 0;
  if (len > 0) memcpy(dst, src, len);
  dst[len] = '\0';
}

static void set_pub_state(const char *state) {
  xSemaphoreTake(s_mu, portMAX_DELAY);
  copy_str(s_body_state, sizeof(s_body_state), state);
  xSemaphoreGive(s_mu);
}

static void set_align_status(const char *status) {
  xSemaphoreTake(s_mu, portMAX_DELAY);
  copy_str(s_align_status, sizeof(s_align_status), status);
  xSemaphoreGive(s_mu);
}

static void emit_head_touch(const char *kind) {
  xSemaphoreTake(s_mu, portMAX_DELAY);
  copy_str(s_touch_kind, sizeof(s_touch_kind), kind);
  s_touch_rev++;
  xSemaphoreGive(s_mu);
}

static esp_err_t i2c_read_reg(i2c_master_dev_handle_t dev, uint8_t reg,
                              uint8_t *out, size_t len) {
  if (!dev) return ESP_ERR_INVALID_STATE;
  return i2c_master_transmit_receive(dev, &reg, 1, out, len, I2C_TIMEOUT_MS);
}

static esp_err_t i2c_write_reg(i2c_master_dev_handle_t dev, uint8_t reg,
                               const uint8_t *data, size_t len) {
  if (!dev || len > 32) return ESP_ERR_INVALID_ARG;
  uint8_t buf[33];
  buf[0] = reg;
  if (len > 0) memcpy(buf + 1, data, len);
  return i2c_master_transmit(dev, buf, len + 1, I2C_TIMEOUT_MS);
}

static esp_err_t ioe_pin_bit(uint8_t reg, bool enabled, uint8_t mask) {
  uint8_t val = 0;
  esp_err_t err = i2c_read_reg(s_dev_ioe, reg, &val, 1);
  if (err != ESP_OK) return err;
  uint8_t updated = enabled ? (uint8_t)(val | mask) : (uint8_t)(val & (uint8_t)~mask);
  if (updated != val) {
    err = i2c_write_reg(s_dev_ioe, reg, &updated, 1);
  }
  return err;
}

static esp_err_t leds_show(const uint8_t *frame24) {
  esp_err_t err = i2c_write_reg(s_dev_ioe, LED_BUFFER_REG, frame24, LED_COUNT * 2);
  if (err != ESP_OK) return err;
  uint8_t cmd = LED_REFRESH_VAL;
  return i2c_write_reg(s_dev_ioe, LED_CONFIG_REG, &cmd, 1);
}

static void leds_show_solid_blue(void) {
  uint8_t frame[LED_COUNT * 2];
  for (int i = 0; i < LED_COUNT; i++) {
    frame[i * 2] = 0x91;
    frame[i * 2 + 1] = 0x02;
  }
  leds_show(frame);
  s_led_static_shown = -2;
}

static bool init_lights_data(void) {
  size_t total = (size_t)(lights_bin_end - lights_bin_start);
  const uint8_t *nl = memchr(lights_bin_start, '\n', total);
  if (!nl) return false;
  const uint8_t *payload = nl + 1;
  size_t payload_len = (size_t)(lights_bin_end - payload);
  if (payload_len < (size_t)LB_MODES * LB_BLOCK_SIZE) {
    ESP_LOGW(TAG, "lights.bin payload too small: %u", (unsigned)payload_len);
    return false;
  }
  s_lb_data = payload;
  s_lb_valid = true;
  return true;
}

static const uint8_t *lb_sample(uint8_t mode, int64_t elapsed_ms) {
  if (mode >= LB_MODES) mode = 0;
  int64_t frame_idx = (elapsed_ms / LB_PERIOD_MS) % LB_FRAMES;
  if (frame_idx < 0) frame_idx = 0;
  size_t offset = (size_t)mode * LB_BLOCK_SIZE + (size_t)frame_idx * (LED_COUNT * 2);
  return s_lb_data + offset;
}

static void update_lights(int64_t now, float yaw_deg, bool force_active_mode) {
  if (!s_lights_ready || !s_lb_valid) return;
  if (s_fsm == BS_ALIGNING) return;

  uint8_t mode;
  xSemaphoreTake(s_mu, portMAX_DELAY);
  mode = (s_preview_light_mode >= 0) ? (uint8_t)s_preview_light_mode : s_saved_light_mode;
  bool ripple_req = s_touch_ripple_req;
  s_touch_ripple_req = false;
  bool mode_flag = s_light_mode_changed;
  s_light_mode_changed = false;
  xSemaphoreGive(s_mu);

  if (ripple_req) {
    s_led_touch_ms = now;
  }

  s_led_active_mode = mode;
  int64_t elapsed = now - s_led_last_ms;
  bool changed = (mode != s_led_prev_mode) || mode_flag || force_active_mode;
  if (!changed && !ripple_req && elapsed < LB_PERIOD_MS) return;

  s_led_last_ms = now;
  if (mode != s_led_prev_mode) {
    s_led_phase_ms = 0;
  } else {
    s_led_phase_ms += elapsed;
  }
  s_led_prev_mode = mode;
  if (s_led_phase_ms < 0) return;

  int64_t age = -1;
  if (s_led_touch_ms >= 0) {
    age = now - s_led_touch_ms;
    if (age < 0 || age >= LB_TOUCH_DURATION_MS) {
      s_led_touch_ms = -1;
      age = -1;
    }
  }

  if (mode >= 1 && mode <= 3) {
    if (s_led_static_shown != (int)mode || changed) {
      const uint8_t *frame = lb_sample(mode, 0);
      leds_show(frame);
      s_led_static_shown = (int)mode;
    }
    return;
  }
  s_led_static_shown = -1;

  int64_t cycle = (mode == LB_AUTO_MODE)
                      ? (int64_t)LB_SHOW_MS * LB_PLAYLIST_LEN
                      : (int64_t)LB_FRAMES * LB_PERIOD_MS;
  s_led_phase_ms %= cycle;
  int64_t position = s_led_phase_ms;
  uint8_t render_mode = mode;
  const uint8_t *following = NULL;
  int fade_weight = 0;

  if (mode == LB_AUTO_MODE) {
    int song = (int)(position / LB_SHOW_MS);
    if (song >= LB_PLAYLIST_LEN) song = 0;
    render_mode = LB_PLAYLIST[song];
    position %= LB_SHOW_MS;
    int64_t fade = position - LB_SHOW_MS + LB_FADE_MS;
    if (fade >= 0) {
      uint8_t next_mode = LB_PLAYLIST[(song + 1) % LB_PLAYLIST_LEN];
      following = lb_sample(next_mode, fade);
      fade_weight = (int)((fade * 255) / LB_FADE_MS);
    }
    position += LB_FADE_MS;
  }

  uint8_t frame[LED_COUNT * 2];
  memcpy(frame, lb_sample(render_mode, position), sizeof(frame));

  const uint8_t *overlay = NULL;
  if (age >= 0) {
    int64_t touch_idx = age / LB_PERIOD_MS;
    if (touch_idx >= LB_TOUCH_FRAMES) touch_idx = LB_TOUCH_FRAMES - 1;
    overlay = s_lb_data + (size_t)render_mode * LB_BLOCK_SIZE +
              (size_t)LB_FRAMES * LED_COUNT * 2 +
              (size_t)touch_idx * LED_COUNT * 3;
  }

  bool do_yaw = fabsf(yaw_deg) > 1.0f;
  if (following || overlay || do_yaw) {
    int yaw_weight = clamp_int((int)(fabsf(yaw_deg) * 2.0f), 0, 50);
    for (int i = 0; i < LED_COUNT; i++) {
      uint16_t color = (uint16_t)frame[i * 2] | ((uint16_t)frame[i * 2 + 1] << 8);
      if (following) {
        uint16_t nxt = (uint16_t)following[i * 2] | ((uint16_t)following[i * 2 + 1] << 8);
        color = mix565(color, nxt, fade_weight);
      }
      if ((yaw_deg < -1.0f && i < 6) || (yaw_deg > 1.0f && i >= 6)) {
        color = mix565(color, 0x44AF, yaw_weight);
      }
      if (overlay) {
        const uint8_t *tp = overlay + i * 3;
        uint16_t tc = (uint16_t)tp[0] | ((uint16_t)tp[1] << 8);
        color = mix565(color, tc, (int)tp[2]);
      }
      frame[i * 2] = (uint8_t)(color & 0xFF);
      frame[i * 2 + 1] = (uint8_t)(color >> 8);
    }
  }
  leds_show(frame);
}

static bool setup_head_touch(void) {
  uint8_t dummy = 0;
  if (i2c_read_reg(s_dev_touch, 0x10, &dummy, 1) != ESP_OK) return false;
  uint8_t zero = 0x00;
  for (uint8_t reg = 0x0A; reg <= 0x0F; reg++) {
    if (i2c_write_reg(s_dev_touch, reg, &zero, 1) != ESP_OK) return false;
  }
  uint8_t v = 0x0F;
  i2c_write_reg(s_dev_touch, 0x09, &v, 1);
  v = 0x07;
  i2c_write_reg(s_dev_touch, 0x09, &v, 1);
  v = 0x22;
  i2c_write_reg(s_dev_touch, 0x08, &v, 1);
  v = 0x33;
  for (uint8_t reg = 0x02; reg <= 0x06; reg++) {
    i2c_write_reg(s_dev_touch, reg, &v, 1);
  }
  return true;
}

static void poll_head_touch(int64_t now) {
  if (!s_touch_ready) return;
  if (now - s_touch_last_ms < TOUCH_INTERVAL_MS) return;
  s_touch_last_ms = now;

  uint8_t levels = 0;
  if (i2c_read_reg(s_dev_touch, 0x10, &levels, 1) != ESP_OK) return;

  int first = levels & 3;
  int middle = (levels >> 2) & 3;
  int last = (levels >> 4) & 3;
  int intensity = first + middle + last;
  if (intensity == 0) {
    if (s_touch_active) {
      s_touch_active = false;
      s_touch_swiped = false;
    }
    return;
  }

  int pos = ((last - first) * 100) / intensity;
  if (!s_touch_active) {
    s_touch_active = true;
    s_touch_origin = pos;
    s_touch_swiped = false;
    s_led_touch_ms = now;
    emit_head_touch("press");
  } else if (!s_touch_swiped) {
    int travel = pos - s_touch_origin;
    if (travel > 40 || travel < -40) {
      s_touch_swiped = true;
      s_led_touch_ms = now;
      emit_head_touch(travel > 0 ? "swipe-forward" : "swipe-backward");
    }
  }
}

/* ---- SCSCL half-duplex UART protocol ---- */
static bool scscl_cmd(uint8_t id, uint8_t inst, const uint8_t *params,
                      size_t param_len, uint8_t *reply, size_t reply_len) {
  if (!s_uart_ready || param_len > 12) return false;
  uint8_t frame[20];
  size_t len = param_len + 2;
  frame[0] = 0xFF;
  frame[1] = 0xFF;
  frame[2] = id;
  frame[3] = (uint8_t)len;
  frame[4] = inst;
  if (param_len > 0) memcpy(frame + 5, params, param_len);
  uint32_t sum = id + len + inst;
  for (size_t i = 0; i < param_len; i++) sum += params[i];
  frame[5 + param_len] = (uint8_t)(~sum & 0xFF);
  size_t frame_len = 6 + param_len;

  uart_flush_input(SERVO_UART);
  if (uart_write_bytes(SERVO_UART, frame, frame_len) != (int)frame_len) {
    return false;
  }
  uart_wait_tx_done(SERVO_UART, pdMS_TO_TICKS(10));

  uint8_t rx[96];
  size_t rx_len = 0;
  size_t max_pkt_len = ((param_len > reply_len) ? param_len : reply_len) + 2;
  int64_t deadline = now_ms() + 30;

  while (now_ms() < deadline) {
    size_t avail = 0;
    uart_get_buffered_data_len(SERVO_UART, &avail);
    if (avail == 0) {
      vTaskDelay(pdMS_TO_TICKS(1));
      continue;
    }
    size_t space = sizeof(rx) - rx_len;
    if (avail > space) avail = space;
    if (avail == 0) break;
    int got = uart_read_bytes(SERVO_UART, rx + rx_len, avail, pdMS_TO_TICKS(2));
    if (got > 0) rx_len += (size_t)got;

    size_t off = 0;
    while (rx_len - off >= 4) {
      if (rx[off] != 0xFF || rx[off + 1] != 0xFF ||
          rx[off + 3] < 2 || rx[off + 3] > max_pkt_len) {
        off++;
        continue;
      }
      size_t pkt_sz = (size_t)rx[off + 3] + 4;
      if (rx_len - off < pkt_sz) break;
      const uint8_t *pkt = rx + off;
      off += pkt_sz;

      /* Skip local half-duplex echo and packets for other IDs. */
      if (pkt_sz == frame_len && memcmp(pkt, frame, frame_len) == 0) continue;
      if (pkt[2] != id) continue;

      uint32_t csum = 0;
      for (size_t i = 2; i < pkt_sz; i++) csum += pkt[i];
      if ((csum & 0xFF) != 0xFF || pkt[4] != 0 || pkt_sz != reply_len + 6) {
        return false;
      }
      if (reply && reply_len > 0) {
        memcpy(reply, pkt + 5, reply_len);
      }
      return true;
    }
    if (off > 0) {
      memmove(rx, rx + off, rx_len - off);
      rx_len -= off;
    }
  }
  return false;
}

static bool scscl_read(uint8_t id, uint8_t reg, uint8_t count, uint8_t *out) {
  uint8_t p[2] = {reg, count};
  return scscl_cmd(id, 2, p, 2, out, count);
}

static bool scscl_torque(uint8_t id, bool on) {
  uint8_t p[2] = {REG_TORQUE, on ? 1 : 0};
  return scscl_cmd(id, 3, p, 2, NULL, 0);
}

static bool scscl_goal(uint8_t id, int pos) {
  uint8_t p[7] = {REG_GOAL, (uint8_t)((pos >> 8) & 0xFF), (uint8_t)(pos & 0xFF),
                  0, SERVO_INTERVAL_MS, 0, 0};
  return scscl_cmd(id, 3, p, 7, NULL, 0);
}

static bool read_checked_pos(int idx, int *out_pos) {
  uint8_t raw[2];
  if (!scscl_read((uint8_t)(idx + 1), REG_POSITION, 2, raw)) return false;
  int p = (int)be16(raw);
  if (p < s_limits[idx][0] || p > s_limits[idx][1]) return false;
  *out_pos = p;
  return true;
}

static void stop_servos(const char *reason) {
  if (reason) ESP_LOGW(TAG, "servos stopped: %s", reason);
  if (s_owns_power) {
    if (ioe_pin_bit(0x05, false, 1) != ESP_OK && s_uart_ready) {
      scscl_torque(SERVO_YAW_ID, false);
      scscl_torque(SERVO_PITCH_ID, false);
    }
    s_owns_power = false;
  }
  s_fsm = BS_FAULT;
  set_pub_state("fault");
}

static bool probe_axes(void) {
  for (int i = 0; i < 2; i++) {
    uint8_t data[4];
    if (!scscl_read((uint8_t)(i + 1), REG_ANGLE_LIMITS, 4, data)) {
      ESP_LOGW(TAG, "axis %d angle limit read failed", i + 1);
      return false;
    }
    int low = (int)be16(data);
    int high = (int)be16(data + 2);
    if (low < 0 || low >= high || high > 1023 || low >= 1000) {
      ESP_LOGW(TAG, "axis %d invalid limits %d..%d", i + 1, low, high);
      return false;
    }
    s_limits[i][0] = low;
    s_limits[i][1] = high < 1000 ? high : 1000;
  }
  if (!scscl_torque(SERVO_YAW_ID, false) || !scscl_torque(SERVO_PITCH_ID, false)) {
    return false;
  }
  if (!read_checked_pos(0, &s_neutral[0]) || !read_checked_pos(1, &s_neutral[1])) {
    return false;
  }
  return true;
}

static bool hold_neutral(void) {
  int pos[2] = {0, 0};
  if (!read_checked_pos(0, &pos[0]) || !read_checked_pos(1, &pos[1])) return false;
  if (abs(pos[0] - s_neutral[0]) > 3 || abs(pos[1] - s_neutral[1]) > 3) {
    ESP_LOGW(TAG, "head moved during startup");
    return false;
  }
  s_neutral[0] = pos[0];
  s_neutral[1] = pos[1];
  if (s_saved_yaw_center >= 340 && s_saved_yaw_center <= 690) {
    int max_delta = (int)lroundf(YAW_MAX_DEG * TICKS_PER_DEG) + FEEDBACK_MARGIN;
    if (s_saved_yaw_center >= s_limits[0][0] && s_saved_yaw_center <= s_limits[0][1] &&
        abs(s_saved_yaw_center - pos[0]) <= max_delta) {
      s_neutral[0] = s_saved_yaw_center;
    }
  }
  for (int i = 0; i < 2; i++) {
    if (!scscl_goal((uint8_t)(i + 1), pos[i])) return false;
    s_sent[i] = pos[i];
    s_hist[i].valid = false;
    s_stall[i] = 0;
  }
  if (!scscl_torque(SERVO_YAW_ID, true) || !scscl_torque(SERVO_PITCH_ID, true)) {
    return false;
  }
  s_read_errors = 0;
  return true;
}

static bool move_axis(int idx, float degrees) {
  uint8_t fb[FEEDBACK_SIZE];
  if (!scscl_read((uint8_t)(idx + 1), REG_POSITION, FEEDBACK_SIZE, fb)) {
    return false;
  }
  int cur = (int)be16(fb);
  int low_lim = s_limits[idx][0];
  int high_lim = s_limits[idx][1];
  if (cur < low_lim || cur > high_lim) {
    stop_servos("position beyond hardware limits");
    return true;
  }

  float min_deg = (idx == 0) ? YAW_MIN_DEG : PITCH_MIN_DEG;
  float max_deg = (idx == 0) ? YAW_MAX_DEG : PITCH_MAX_DEG;
  int center = s_neutral[idx];
  int lo = center + (int)lroundf(min_deg * TICKS_PER_DEG);
  int hi = center + (int)lroundf(max_deg * TICKS_PER_DEG);
  if (lo < low_lim) lo = low_lim;
  if (hi > high_lim) hi = high_lim;
  if (cur < lo - FEEDBACK_MARGIN || cur > hi + FEEDBACK_MARGIN) {
    stop_servos("head moved outside session range");
    return true;
  }

  int target = clamp_int(center + (int)lroundf(degrees * TICKS_PER_DEG), lo, hi);
  int last_goal = s_sent[idx];
  int delta = last_goal - cur;
  int effective = (delta * (target - cur) > 0) ? delta : 0;

  int load = (int)(be16(fb + 4) & 0x3FF);
  int current = (int)(be16(fb + 13) & 0x7FFF);
  int dir = (abs(effective) >= 8) ? (effective > 0 ? 1 : -1) : 0;
  if (dir != 0 && s_hist[idx].valid && dir == s_hist[idx].dir) {
    bool stuck = abs(cur - s_hist[idx].pos) <= 1;
    bool loaded = (load >= 650 || load - s_hist[idx].load >= 150 ||
                   current >= 350 || current - s_hist[idx].current >= 80);
    if (stuck && loaded) {
      s_stall[idx]++;
    } else if (!stuck) {
      s_stall[idx] = 0;
    }
  } else {
    s_stall[idx] = 0;
  }
  s_hist[idx] = (feedback_hist_t){true, cur, load, current, dir};
  if (s_stall[idx] >= 2) {
    stop_servos(idx == 0 ? "yaw stall detected" : "pitch stall detected");
    return true;
  }

  int allowed = clamp_int(target, cur - 2 * SERVO_STEP, cur + 2 * SERVO_STEP);
  int next_goal = clamp_int(allowed, last_goal - SERVO_STEP, last_goal + SERVO_STEP);
  if (next_goal != last_goal) {
    if (!scscl_goal((uint8_t)(idx + 1), next_goal)) return false;
    s_sent[idx] = next_goal;
  }
  return true;
}

static void handle_begin_align(void) {
  if (s_fsm != BS_READY || !s_lights_ready) {
    set_align_status("error");
    return;
  }
  uint8_t tval = 0;
  if (!scscl_torque(SERVO_YAW_ID, false) ||
      !scscl_read(SERVO_YAW_ID, REG_TORQUE, 1, &tval) || tval != 0) {
    stop_servos("yaw release failed");
    set_align_status("error");
    return;
  }
  leds_show_solid_blue();
  s_align_start_ms = now_ms();
  s_fsm = BS_ALIGNING;
  set_align_status("");
  set_pub_state("aligning");
  ESP_LOGI(TAG, "servo calibration started");
}

static void handle_end_align(bool save, bool is_timeout) {
  if (s_fsm != BS_ALIGNING) return;
  int pos = 0;
  if (!read_checked_pos(0, &pos)) {
    stop_servos("yaw read failed during calibration");
    set_align_status("error");
    return;
  }
  if (save) {
    int sum = pos;
    for (int i = 0; i < 4; i++) {
      vTaskDelay(pdMS_TO_TICKS(40));
      int p = 0;
      if (!read_checked_pos(0, &p)) {
        stop_servos("yaw stability read failed");
        set_align_status("error");
        return;
      }
      if (abs(p - pos) > 3) {
        set_align_status("retry");
        return;
      }
      sum += p;
    }
    int avg = (sum + 2) / 5;
    int travel = (int)lroundf(YAW_MAX_DEG * TICKS_PER_DEG);
    int min_c = s_limits[0][0] + travel;
    int max_c = s_limits[0][1] - travel;
    if (min_c < 340) min_c = 340;
    if (max_c > 690) max_c = 690;
    if (avg < min_c || avg > max_c) {
      set_align_status("retry");
      return;
    }
    pos = avg;
  }

  uint8_t tval = 0;
  if (!scscl_goal(SERVO_YAW_ID, pos) ||
      !scscl_torque(SERVO_YAW_ID, true) ||
      !scscl_read(SERVO_YAW_ID, REG_TORQUE, 1, &tval) || tval == 0) {
    stop_servos("yaw hold failed after calibration");
    set_align_status("error");
    return;
  }
  s_sent[0] = pos;
  if (save) {
    s_neutral[0] = pos;
    s_saved_yaw_center = pos;
    tt_cfg_set_yaw_center((int16_t)pos);
    ESP_LOGI(TAG, "saved yaw_center=%d", pos);
  }
  s_hist[0].valid = false;
  s_stall[0] = 0;
  s_fsm_mark_ms = now_ms();
  s_fsm = BS_READY;
  set_pub_state("ready");
  set_align_status(save ? "done" : (is_timeout ? "timeout" : ""));
  update_lights(now_ms(), 0.0f, true);
}

static bool probe_stackchan_i2c(void) {
  i2c_master_bus_handle_t bus = m5_corep4x_i2c();
  if (!bus) {
    ESP_LOGW(TAG, "internal I2C bus not ready");
    return false;
  }
  i2c_device_config_t cfg = {
      .dev_addr_length = I2C_ADDR_BIT_LEN_7,
      .scl_speed_hz = I2C_FREQ_HZ,
  };
  cfg.device_address = ADDR_INA226;
  if (i2c_master_bus_add_device(bus, &cfg, &s_dev_ina) != ESP_OK) return false;
  cfg.device_address = ADDR_IOE;
  if (i2c_master_bus_add_device(bus, &cfg, &s_dev_ioe) != ESP_OK) return false;
  cfg.device_address = ADDR_TOUCH;
  if (i2c_master_bus_add_device(bus, &cfg, &s_dev_touch) != ESP_OK) return false;

  uint8_t vendor[2] = {0}, chip[2] = {0};
  if (i2c_read_reg(s_dev_ina, 0xFE, vendor, 2) != ESP_OK ||
      i2c_read_reg(s_dev_ina, 0xFF, chip, 2) != ESP_OK ||
      vendor[0] != 0x54 || vendor[1] != 0x49 || (be16(chip) >> 4) != 0x226) {
    return false;
  }
  uint8_t id3[3] = {0};
  if (i2c_read_reg(s_dev_ioe, 0x00, id3, 3) != ESP_OK ||
      id3[2] == 0x00 || id3[2] == 0xFF) {
    return false;
  }
  return true;
}

static bool init_servo_uart(void) {
  uart_config_t ucfg = {
      .baud_rate = SERVO_BAUD,
      .data_bits = UART_DATA_8_BITS,
      .parity = UART_PARITY_DISABLE,
      .stop_bits = UART_STOP_BITS_1,
      .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
      .source_clk = UART_SCLK_DEFAULT,
  };
  if (uart_param_config(SERVO_UART, &ucfg) != ESP_OK) return false;
  if (uart_set_pin(SERVO_UART, SERVO_TX_PIN, SERVO_RX_PIN,
                   UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE) != ESP_OK) {
    return false;
  }
  if (uart_driver_install(SERVO_UART, 256, 0, 0, NULL, 0) != ESP_OK) return false;
  s_uart_ready = true;
  return true;
}

static void body_task(void *arg) {
  (void)arg;
  init_lights_data();

  if (!probe_stackchan_i2c()) {
    ESP_LOGI(TAG, "StackChan base not detected; body and lights unavailable");
    s_fsm = BS_UNAVAILABLE;
    set_pub_state("unavailable");
    for (;;) {
      vTaskDelay(pdMS_TO_TICKS(500));
    }
  }

  /* Initialize optional head capacitive touch sensor. */
  if (setup_head_touch()) {
    s_touch_ready = true;
    ESP_LOGI(TAG, "Si12T head touch ready");
  } else {
    ESP_LOGW(TAG, "Si12T head touch not available");
  }

  /* Initialize 12 RGB LEDs on PY32 pin 13. */
  if (ioe_pin_bit(0x04, true, 0x20) == ESP_OK &&
      ioe_pin_bit(0x0C, false, 0x20) == ESP_OK &&
      ioe_pin_bit(0x0A, true, 0x20) == ESP_OK &&
      ioe_pin_bit(0x14, false, 0x20) == ESP_OK) {
    uint8_t n = LED_COUNT;
    if (i2c_write_reg(s_dev_ioe, LED_CONFIG_REG, &n, 1) == ESP_OK && s_lb_valid) {
      xSemaphoreTake(s_mu, portMAX_DELAY);
      s_lights_ready = true;
      xSemaphoreGive(s_mu);
      s_led_last_ms = now_ms();
      ESP_LOGI(TAG, "PY32 RGB LEDs ready (%d modes)", LB_MODES + 1);
    }
  }

  /* Power cycle servos safely before opening UART. */
  s_owns_power = true;
  ioe_pin_bit(0x05, false, 1);
  ioe_pin_bit(0x13, false, 1);
  ioe_pin_bit(0x03, true, 1);
  if (init_servo_uart()) {
    s_fsm = BS_POWER_OFF;
    s_fsm_mark_ms = now_ms();
    set_pub_state("warming");
    ESP_LOGI(TAG, "SCSCL UART1 ready; warming servos");
  } else {
    ESP_LOGW(TAG, "SCSCL UART1 init failed");
    s_fsm = BS_FAULT;
    set_pub_state("fault");
  }

  for (;;) {
    int64_t now = now_ms();

    /* Process calibration requests. */
    if (s_cmd_begin_align) {
      s_cmd_begin_align = false;
      handle_begin_align();
    }
    int end_cmd = s_cmd_end_align;
    if (end_cmd != 0) {
      s_cmd_end_align = 0;
      handle_end_align(end_cmd == 2, false);
    }
    if (s_fsm == BS_ALIGNING && (now - s_align_start_ms) >= ALIGN_TIMEOUT_MS) {
      handle_end_align(false, true);
    }

    float yaw = 0.0f, pitch = 0.0f;
    xSemaphoreTake(s_mu, portMAX_DELAY);
    yaw = s_target_yaw;
    pitch = s_target_pitch;
    xSemaphoreGive(s_mu);

    poll_head_touch(now);
    update_lights(now, yaw, false);

    int64_t elapsed = now - s_fsm_mark_ms;
    switch (s_fsm) {
      case BS_POWER_OFF:
        if (elapsed >= 200) {
          ioe_pin_bit(0x05, true, 1);
          s_fsm = BS_WARMING;
          s_fsm_mark_ms = now;
        }
        break;
      case BS_WARMING:
        if (elapsed >= 1000) {
          if (probe_axes()) {
            s_fsm = BS_SETTLING;
            s_fsm_mark_ms = now;
          } else {
            stop_servos("probe_axes failed");
          }
        }
        break;
      case BS_SETTLING:
        if (elapsed >= 120) {
          if (hold_neutral()) {
            s_fsm = BS_READY;
            s_fsm_mark_ms = now;
            set_pub_state("ready");
            ESP_LOGI(TAG, "StackChan servos ready (yaw_center=%d pitch_center=%d)",
                     s_neutral[0], s_neutral[1]);
          } else {
            stop_servos("hold_neutral failed");
          }
        }
        break;
      case BS_READY:
        if (elapsed >= SERVO_INTERVAL_MS) {
          s_fsm_mark_ms = now;
          bool ok_y = move_axis(0, yaw);
          bool ok_p = (s_fsm == BS_READY) ? move_axis(1, -pitch) : true;
          if (!ok_y || !ok_p) {
            s_read_errors++;
            if (s_read_errors >= 3) {
              stop_servos("repeated servo feedback timeouts");
            }
          } else {
            s_read_errors = 0;
          }
        }
        break;
      default:
        break;
    }

    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

void tt_body_start(void) {
  if (s_mu) return;
  s_mu = xSemaphoreCreateMutex();
  tt_config_t cfg;
  tt_cfg_get(&cfg);
  s_saved_light_mode = cfg.light_mode <= 17 ? cfg.light_mode : 0;
  s_saved_yaw_center = (int)cfg.yaw_center;
  if (xTaskCreatePinnedToCore(body_task, "tt_body", 6144, NULL, 4, NULL, 1) != pdPASS) {
    ESP_LOGE(TAG, "failed to spawn body task");
    set_pub_state("unavailable");
  }
}

void tt_body_set_pose(float yaw_deg, float pitch_deg) {
  if (!s_mu) return;
  if (yaw_deg < YAW_MIN_DEG) yaw_deg = YAW_MIN_DEG;
  if (yaw_deg > YAW_MAX_DEG) yaw_deg = YAW_MAX_DEG;
  if (pitch_deg < PITCH_MIN_DEG) pitch_deg = PITCH_MIN_DEG;
  if (pitch_deg > PITCH_MAX_DEG) pitch_deg = PITCH_MAX_DEG;
  xSemaphoreTake(s_mu, portMAX_DELAY);
  s_target_yaw = yaw_deg;
  s_target_pitch = pitch_deg;
  xSemaphoreGive(s_mu);
}

void tt_body_preview_light(uint8_t mode) {
  if (!s_mu || mode > 17) return;
  xSemaphoreTake(s_mu, portMAX_DELAY);
  s_preview_light_mode = (int)mode;
  s_light_mode_changed = true;
  xSemaphoreGive(s_mu);
}

void tt_body_touch_light(void) {
  if (!s_mu) return;
  xSemaphoreTake(s_mu, portMAX_DELAY);
  s_touch_ripple_req = true;
  xSemaphoreGive(s_mu);
}

void tt_body_save_light(uint8_t mode) {
  if (!s_mu || mode > 17) return;
  tt_cfg_set_light_mode(mode);
  xSemaphoreTake(s_mu, portMAX_DELAY);
  s_saved_light_mode = mode;
  s_preview_light_mode = -1;
  s_light_mode_changed = true;
  xSemaphoreGive(s_mu);
}

void tt_body_cancel_light(void) {
  if (!s_mu) return;
  xSemaphoreTake(s_mu, portMAX_DELAY);
  s_preview_light_mode = -1;
  s_light_mode_changed = true;
  xSemaphoreGive(s_mu);
}

void tt_body_begin_align(void) {
  s_cmd_begin_align = true;
}

void tt_body_end_align(bool save) {
  s_cmd_end_align = save ? 2 : 1;
}

void tt_body_snapshot(char *body_state, uint32_t state_sz,
                      char *align_status, uint32_t align_sz,
                      bool *lights_ready,
                      uint32_t *head_touch_rev,
                      char *head_touch_kind, uint32_t kind_sz) {
  if (!s_mu) return;
  xSemaphoreTake(s_mu, portMAX_DELAY);
  copy_str(body_state, state_sz, s_body_state);
  copy_str(align_status, align_sz, s_align_status);
  if (lights_ready) *lights_ready = s_lights_ready;
  if (head_touch_rev) *head_touch_rev = s_touch_rev;
  copy_str(head_touch_kind, kind_sz, s_touch_kind);
  xSemaphoreGive(s_mu);
}
