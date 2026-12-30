/* SPDX-License-Identifier: MIT */
#pragma once

#include "driver/i2c_master.h"
#include "esp_err.h"
#include "esp_lcd_mipi_dsi.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_touch.h"
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define D1001_LCD_WIDTH 800u
#define D1001_LCD_HEIGHT 1280u
#define D1001_AUDIO_SAMPLE_RATE 16000u
#define D1001_AUDIO_FRAME_BYTES 8u /* stereo 32-bit slots per I2S frame */

typedef struct {
  esp_lcd_dsi_bus_handle_t bus;
  esp_lcd_panel_io_handle_t io;
  esp_lcd_panel_handle_t panel;
} d1001_display_t;

esp_err_t d1001_bsp_init(void);
i2c_master_bus_handle_t d1001_i2c0(void);
i2c_master_bus_handle_t d1001_i2c1(void);

esp_err_t d1001_display_new(uint32_t fb_count, d1001_display_t *out);
uint32_t d1001_display_refreshes(void);
bool d1001_display_wait_refresh(uint32_t after, uint32_t timeout_ms);
esp_err_t d1001_display_show(d1001_display_t *d, const void *framebuffer,
                             uint32_t *after);
esp_err_t d1001_backlight_set(uint32_t percent);
esp_err_t d1001_touch_new(esp_lcd_touch_handle_t *out);

esp_err_t d1001_audio_init(int volume);
bool d1001_audio_ready(void);
esp_err_t d1001_audio_set_volume(int volume);
esp_err_t d1001_audio_set_amp(bool on);
esp_err_t d1001_audio_write(const void *frames, size_t bytes);

#ifdef __cplusplus
}
#endif
