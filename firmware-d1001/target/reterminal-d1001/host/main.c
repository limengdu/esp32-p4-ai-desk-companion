/* SPDX-License-Identifier: MIT */
/* Seeed reTerminal D1001 host entry: brings up PCA9535 power rails,
 * JD9365 800x1280 MIPI-DSI panel (turned landscape 640x400 @2x),
 * GSL3670 touch, dual-lane PPA presenter, and PocketJS app modules. */
#include "d1001/bsp.h"
#include "esp_async_memcpy.h"
#include "esp_cache.h"
#include "esp_heap_caps.h"
#include "esp_lcd_mipi_dsi.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "pocket_app/app.h"
#include "pocket_modules_gen.h"
#include <assert.h>
#include <inttypes.h>
#include <string.h>

static const char *TAG = "d1001";

#define D1001_STRIP_BYTES (64U * 1024U)
#define D1001_COPY_BACKLOG 12U
#define D1001_GUEST_HEAP (24U * 1024U * 1024U)
#define D1001_TASK_STACK (192U * 1024U)
#define D1001_GUEST_STACK_LIMIT (144U * 1024U)
#define D1001_STATS_PERIOD_MS 5000
#define D1001_REFRESH_TIMEOUT_MS 100U

typedef struct {
  d1001_display_t lcd;
  uint16_t *framebuffers[2];
  uint32_t shown_after;
  uint32_t refreshes;
  bool paced;
  esp_lcd_touch_handle_t touch;
  float unit;
} d1001_board_t;

static d1001_board_t board;

static int64_t s_frame_t0 = 0;
static uint32_t s_win_frames = 0;
static uint64_t s_win_frame_sum_us = 0;
static uint32_t s_win_frame_max_us = 0;
static uint32_t s_win_touch_calls = 0;
static uint64_t s_win_touch_sum_us = 0;
static uint32_t s_win_touch_max_us = 0;

static void on_before_frame(void *context) {
  s_frame_t0 = esp_timer_get_time();
  pocket_modules_before_frame(context);
}

static void on_after_frame(void *context, int32_t status) {
  pocket_modules_after_frame(context, status);
  if (s_frame_t0 <= 0) return;
  uint32_t dt = (uint32_t)(esp_timer_get_time() - s_frame_t0);
  s_win_frames++;
  s_win_frame_sum_us += dt;
  if (dt > s_win_frame_max_us) s_win_frame_max_us = dt;
}

static void start_board(void) {
  ESP_ERROR_CHECK(d1001_bsp_init());
  ESP_ERROR_CHECK(d1001_display_new(2, &board.lcd));
  void *fbs[2] = {NULL, NULL};
  ESP_ERROR_CHECK(esp_lcd_dpi_panel_get_frame_buffer(
      board.lcd.panel, 2, &fbs[0], &fbs[1]));
  const size_t frame_bytes =
      (size_t)D1001_LCD_WIDTH * D1001_LCD_HEIGHT * sizeof(uint16_t);
  for (size_t i = 0; i < 2; i++) {
    board.framebuffers[i] = fbs[i];
    memset(fbs[i], 0x00, frame_bytes);
    esp_cache_msync(fbs[i], frame_bytes, ESP_CACHE_MSYNC_FLAG_DIR_C2M);
  }
  ESP_ERROR_CHECK(d1001_backlight_set(85));
  ESP_ERROR_CHECK(d1001_touch_new(&board.touch));
}

static bool read_touch(void *context, float *x, float *y) {
  d1001_board_t *b = context;
  esp_lcd_touch_point_data_t point;
  uint8_t count = 0;
  int64_t t0 = esp_timer_get_time();
  esp_err_t rerr = esp_lcd_touch_read_data(b->touch);
  esp_err_t gerr = (rerr == ESP_OK)
      ? esp_lcd_touch_get_data(b->touch, &point, &count, 1)
      : rerr;
  uint32_t tdt = (uint32_t)(esp_timer_get_time() - t0);
  s_win_touch_calls++;
  s_win_touch_sum_us += tdt;
  if (tdt > s_win_touch_max_us) s_win_touch_max_us = tdt;
  if (rerr != ESP_OK || gerr != ESP_OK || count == 0) {
    return false;
  }
  /* Turned landscape mapping: screen (sx, sy) -> panel (sy, H - 1 - sx). */
  int32_t sx = (int32_t)(D1001_LCD_HEIGHT - 1U) - (int32_t)point.y;
  int32_t sy = (int32_t)point.x;
  if (sx < 0) sx = 0;
  if (sy < 0) sy = 0;
  if (sx >= (int32_t)D1001_LCD_HEIGHT) sx = (int32_t)D1001_LCD_HEIGHT - 1;
  if (sy >= (int32_t)D1001_LCD_WIDTH) sy = (int32_t)D1001_LCD_WIDTH - 1;
  *x = (float)sx * b->unit;
  *y = (float)sy * b->unit;
  return true;
}

static bool show_framebuffer(void *context, const uint16_t *framebuffer) {
  d1001_board_t *b = context;
  return d1001_display_show(&b->lcd, framebuffer, &b->shown_after) == ESP_OK;
}

static bool wait_shown(void *context, uint32_t timeout_ms) {
  d1001_board_t *b = context;
  return d1001_display_wait_refresh(b->shown_after, timeout_ms);
}

static uint32_t wait_refresh(void *context) {
  (void)context;
  const uint32_t before = d1001_display_refreshes();
  if (!board.paced) {
    board.paced = true;
    board.refreshes = before;
  }
  if (!d1001_display_wait_refresh(before, D1001_REFRESH_TIMEOUT_MS)) {
    return 0;
  }
  const uint32_t now = d1001_display_refreshes();
  const uint32_t passed = now - board.refreshes;
  board.refreshes = now;
  return passed;
}

static void display_config(pocket_app_display_config *display, uint32_t width,
                           uint32_t height, uint32_t scale) {
  async_memcpy_handle_t copy = NULL;
  async_memcpy_config_t copy_config = ASYNC_MEMCPY_DEFAULT_CONFIG();
  copy_config.backlog = D1001_COPY_BACKLOG;
  copy_config.dma_burst_size = 64;
  ESP_ERROR_CHECK(esp_async_memcpy_install_gdma_axi(&copy_config, &copy));
  assert(width * scale == D1001_LCD_HEIGHT && height * scale == D1001_LCD_WIDTH);
  uint32_t line_rows = 1U;
  while ((line_rows * width * 2U) % 128U != 0U) ++line_rows;
  uint32_t quantum = line_rows;
  while (quantum % 8U != 0U || quantum % line_rows != 0U) ++quantum;
  assert(height % quantum == 0U);
  const uint32_t strip_rows =
      D1001_STRIP_BYTES / (width * 2U) / quantum * quantum;
  assert(strip_rows >= quantum);
  display->kind = POCKET_APP_DISPLAY_ESP_DPI;
  display->dpi = (pocket_display_esp_dpi_config){
      .framebuffer = board.framebuffers[0],
      .back_framebuffer = board.framebuffers[1],
      .flip = {.show = show_framebuffer,
               .wait_shown = wait_shown,
               .context = &board},
      .panel_width = D1001_LCD_WIDTH,
      .panel_height = D1001_LCD_HEIGHT,
      .role = POCKET_DISPLAY_ROLE_PRIMARY,
      .width = width,
      .height = height,
      .turned = true,
      .scale = scale,
      .strip_rows = strip_rows,
      .row_alignment = quantum,
      .frame_buffer_budget = (size_t)width * 2U * strip_rows * 2U,
      .copy = copy,
      .move_copy = copy,
  };
  display->ppa = true;
  display->ppa_lanes = 2;
  display->ppa_helper_core = 1;
  display->ppa_row_alignment = quantum;
  display->ppa_mask_budget = 24U * 1024U;
  ESP_LOGI(TAG,
           "picture %" PRIu32 "x%" PRIu32 " turned scale=%" PRIu32
           ", strips of %" PRIu32 " rows (double-buffered)",
           width, height, scale, strip_rows);
}

void app_main(void) {
  start_board();
  pocket_modules_init();

  pocket_app_config config;
  pocket_app_config_defaults(&config);
  assert(config.image->facts && config.image->facts->display);
  const uint32_t density = config.image->facts->display->raster_density;
  assert(density >= 1U);
  const uint32_t width = config.image->logical_width * density;
  const uint32_t height = config.image->logical_height * density;
  const uint32_t scale = D1001_LCD_HEIGHT / width;
  assert(scale >= 1U && width * scale == D1001_LCD_HEIGHT &&
         height * scale == D1001_LCD_WIDTH);
  board.unit = 1.0f / (float)(density * scale);
  display_config(&config.display, width, height, scale);
  config.input.context = &board;
  config.input.touch = read_touch;
  config.heap_limit = D1001_GUEST_HEAP;
  config.catch_up_frames = 4;
  config.wait_refresh = wait_refresh;
  config.js_heap_limit = D1001_GUEST_HEAP;
  config.js_stack_limit = D1001_GUEST_STACK_LIMIT;
  config.js_prefer_psram = true;
  config.task_stack_bytes = D1001_TASK_STACK;
  config.task_stack_caps = MALLOC_CAP_SPIRAM;
  config.task_core = 0;
  config.before_frame = on_before_frame;
  config.after_frame = on_after_frame;
  config.on_request = pocket_modules_on_request;
  if (pocket_modules_has_on_guest_ready())
    config.on_guest_ready = pocket_modules_on_guest_ready;
  if (pocket_modules_has_before_present())
    config.before_present = pocket_modules_before_present;

  pocket_app *app = NULL;
  ESP_ERROR_CHECK(pocket_app_start(&config, &app));
  pocket_modules_on_app_start(app);

  pocket_app_stats last = {0};
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(D1001_STATS_PERIOD_MS));
    pocket_app_stats stats;
    if (pocket_app_get_stats(app, &stats) != ESP_OK) continue;
    uint32_t wf = s_win_frames;
    uint64_t wf_sum = s_win_frame_sum_us;
    uint32_t wf_max = s_win_frame_max_us;
    uint32_t tc = s_win_touch_calls;
    uint64_t tc_sum = s_win_touch_sum_us;
    uint32_t tc_max = s_win_touch_max_us;
    s_win_frames = 0;
    s_win_frame_sum_us = 0;
    s_win_frame_max_us = 0;
    s_win_touch_calls = 0;
    s_win_touch_sum_us = 0;
    s_win_touch_max_us = 0;
    double win_avg_ms = wf ? (double)wf_sum / ((double)wf * 1000.0) : 0.0;
    uint32_t touch_avg_us = tc ? (uint32_t)(tc_sum / tc) : 0U;
    ESP_LOGI(TAG,
             "fps=%.1f skipped=%" PRIu32 " errors=%" PRIu32
             " win_avg_ms=%.2f win_max_ms=%.2f boot_max_ms=%.2f"
             " touch_avg_us=%" PRIu32 " touch_max_us=%" PRIu32
             " psram_free=%u internal_free=%u",
             (stats.frames - last.frames) * 1000.0 / D1001_STATS_PERIOD_MS,
             stats.frames_skipped - last.frames_skipped,
             stats.frame_errors - last.frame_errors,
             win_avg_ms, wf_max / 1000.0, stats.max_frame_us / 1000.0,
             touch_avg_us, tc_max,
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
    last = stats;
  }
}
