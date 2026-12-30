/* SPDX-License-Identifier: MIT */
#include "d1001/bsp.h"

#include "driver/gpio.h"
#include "driver/i2s_std.h"
#include "driver/ledc.h"
#include "esp_attr.h"
#include "esp_check.h"
#include "esp_idf_version.h"
#include "esp_io_expander_pca9535.h"
#include "esp_lcd_jd9365_8.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_touch_gsl3670.h"
#include "esp_ldo_regulator.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "soc/pmu_reg.h"
#include <stdatomic.h>
#include <string.h>

static const char *TAG = "d1001_bsp";

/* Pin definitions matching Seeed reTerminal D1001 schematic / official BSP. */
#define D1001_I2C0_SCL GPIO_NUM_38
#define D1001_I2C0_SDA GPIO_NUM_37
#define D1001_I2C1_SCL GPIO_NUM_21
#define D1001_I2C1_SDA GPIO_NUM_20

#define D1001_LCD_BL_GPIO GPIO_NUM_14
#define D1001_BL_LEDC_CH LEDC_CHANNEL_0
#define D1001_BL_LEDC_TIMER LEDC_TIMER_1

#define D1001_DAC_MCLK GPIO_NUM_33
#define D1001_DAC_BCLK GPIO_NUM_32
#define D1001_DAC_WS GPIO_NUM_31
#define D1001_DAC_DOUT GPIO_NUM_30
#define D1001_PA_GPIO GPIO_NUM_53
#define D1001_ES8311_ADDR 0x18

/* PCA9535 expander bit masks. */
#define EXP_LCD_PWR_EN (1ULL << 0)
#define EXP_LCD_RST (1ULL << 2)
#define EXP_LCD_BL_EN (1ULL << 7)
#define EXP_PWR_HOLD (1ULL << 8)
#define EXP_POWER_AMP_EN (1ULL << 11)
#define EXP_TOUCH_RST (1ULL << 12)

#define D1001_DSI_LANES 2
#define D1001_DSI_BITRATE_MBPS 1000
#define D1001_DSI_LDO_CHAN 3
#define D1001_DSI_LDO_MV 2500

/* Non-static: referenced as extern by vendored esp_lcd_touch_gsl3670.c. */
esp_io_expander_handle_t io_expander = NULL;

static bool s_inited = false;
static bool s_bl_inited = false;
static i2c_master_bus_handle_t s_i2c0 = NULL;
static i2c_master_bus_handle_t s_i2c1 = NULL;
static esp_ldo_channel_handle_t s_phy_ldo = NULL;

static atomic_uint_fast32_t s_refreshes;
static SemaphoreHandle_t s_refreshed = NULL;
static BaseType_t s_refresh_core = 0;

static bool IRAM_ATTR on_refresh(esp_lcd_panel_handle_t panel,
                                 esp_lcd_dpi_panel_event_data_t *event,
                                 void *context) {
  (void)panel;
  (void)event;
  (void)context;
  atomic_fetch_add(&s_refreshes, 1);
  BaseType_t woken = pdFALSE;
  xSemaphoreGiveFromISR(s_refreshed, &woken);
  return woken == pdTRUE;
}

static i2s_chan_handle_t s_i2s_tx = NULL;
static i2c_master_dev_handle_t s_es8311_dev = NULL;
static bool s_audio_ready = false;

static esp_err_t init_backlight(void) {
  if (s_bl_inited) return ESP_OK;
  const ledc_timer_config_t timer_cfg = {
      .speed_mode = LEDC_LOW_SPEED_MODE,
      .duty_resolution = LEDC_TIMER_10_BIT,
      .timer_num = D1001_BL_LEDC_TIMER,
      .freq_hz = 1000,
      .clk_cfg = LEDC_AUTO_CLK,
  };
  const ledc_channel_config_t ch_cfg = {
      .gpio_num = D1001_LCD_BL_GPIO,
      .speed_mode = LEDC_LOW_SPEED_MODE,
      .channel = D1001_BL_LEDC_CH,
      .intr_type = LEDC_INTR_DISABLE,
      .timer_sel = D1001_BL_LEDC_TIMER,
      .duty = 0,
      .hpoint = 0,
  };
  ESP_RETURN_ON_ERROR(ledc_timer_config(&timer_cfg), TAG, "backlight timer failed");
  ESP_RETURN_ON_ERROR(ledc_channel_config(&ch_cfg), TAG, "backlight channel failed");
  s_bl_inited = true;
  return ESP_OK;
}

esp_err_t d1001_bsp_init(void) {
  if (s_inited) return ESP_OK;

  SET_PERI_REG_BITS(PMU_HP_ACTIVE_BIAS_REG, PMU_HP_ACTIVE_DCM_VSET, 26,
                    PMU_HP_ACTIVE_DCM_VSET_S);

  const i2c_master_bus_config_t bus0_cfg = {
      .clk_source = I2C_CLK_SRC_DEFAULT,
      .sda_io_num = D1001_I2C0_SDA,
      .scl_io_num = D1001_I2C0_SCL,
      .i2c_port = I2C_NUM_0,
      .flags.enable_internal_pullup = true,
  };
  ESP_RETURN_ON_ERROR(i2c_new_master_bus(&bus0_cfg, &s_i2c0), TAG, "I2C0 init failed");

  const i2c_master_bus_config_t bus1_cfg = {
      .clk_source = I2C_CLK_SRC_DEFAULT,
      .sda_io_num = D1001_I2C1_SDA,
      .scl_io_num = D1001_I2C1_SCL,
      .i2c_port = I2C_NUM_1,
      .flags.enable_internal_pullup = true,
  };
  ESP_RETURN_ON_ERROR(i2c_new_master_bus(&bus1_cfg, &s_i2c1), TAG, "I2C1 init failed");

  ESP_RETURN_ON_ERROR(
      esp_io_expander_new_i2c_pca9535(s_i2c1,
                                      ESP_IO_EXPANDER_I2C_PCA9535_ADDRESS_000,
                                      &io_expander),
      TAG, "PCA9535 init failed");
  ESP_RETURN_ON_ERROR(esp_io_expander_set_dir(io_expander, 0xFFFF, IO_EXPANDER_OUTPUT),
                      TAG, "PCA9535 dir failed");

  esp_io_expander_set_level(io_expander, EXP_PWR_HOLD, 1);
  vTaskDelay(pdMS_TO_TICKS(50));
  esp_io_expander_set_level(io_expander, EXP_LCD_BL_EN, 1);
  esp_io_expander_set_level(io_expander, EXP_LCD_PWR_EN, 1);
  esp_io_expander_set_level(io_expander, EXP_POWER_AMP_EN, 0);
  esp_io_expander_set_level(io_expander, EXP_LCD_RST, 1);
  esp_io_expander_set_level(io_expander, EXP_TOUCH_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(50));

  gpio_config_t pa_cfg = {
      .mode = GPIO_MODE_OUTPUT,
      .pin_bit_mask = 1ULL << D1001_PA_GPIO,
  };
  gpio_config(&pa_cfg);
  gpio_set_level(D1001_PA_GPIO, 0);

  ESP_RETURN_ON_ERROR(init_backlight(), TAG, "backlight init failed");
  s_inited = true;
  ESP_LOGI(TAG, "reTerminal D1001 board initialized");
  return ESP_OK;
}

i2c_master_bus_handle_t d1001_i2c0(void) { return s_i2c0; }
i2c_master_bus_handle_t d1001_i2c1(void) { return s_i2c1; }

esp_err_t d1001_backlight_set(uint32_t percent) {
  if (!s_bl_inited) return ESP_ERR_INVALID_STATE;
  if (percent > 100) percent = 100;
  uint32_t duty = (1023U * percent) / 100U;
  ESP_RETURN_ON_ERROR(ledc_set_duty(LEDC_LOW_SPEED_MODE, D1001_BL_LEDC_CH, duty),
                      TAG, "set backlight duty failed");
  return ledc_update_duty(LEDC_LOW_SPEED_MODE, D1001_BL_LEDC_CH);
}

esp_err_t d1001_display_new(uint32_t fb_count, d1001_display_t *out) {
  ESP_RETURN_ON_FALSE(out != NULL, ESP_ERR_INVALID_ARG, TAG, "null display out");
  memset(out, 0, sizeof(*out));

  if (!s_phy_ldo) {
    const esp_ldo_channel_config_t ldo_cfg = {
        .chan_id = D1001_DSI_LDO_CHAN,
        .voltage_mv = D1001_DSI_LDO_MV,
    };
    ESP_RETURN_ON_ERROR(esp_ldo_acquire_channel(&ldo_cfg, &s_phy_ldo),
                        TAG, "acquire DSI PHY LDO failed");
  }

  esp_lcd_dsi_bus_config_t bus_cfg = {
      .bus_id = 0,
      .num_data_lanes = D1001_DSI_LANES,
      .phy_clk_src = MIPI_DSI_PHY_CLK_SRC_DEFAULT,
      .lane_bit_rate_mbps = D1001_DSI_BITRATE_MBPS,
  };
  ESP_RETURN_ON_ERROR(esp_lcd_new_dsi_bus(&bus_cfg, &out->bus), TAG, "new DSI bus failed");

  esp_lcd_dbi_io_config_t dbi_cfg = {
      .virtual_channel = 0,
      .lcd_cmd_bits = 8,
      .lcd_param_bits = 8,
  };
  ESP_RETURN_ON_ERROR(esp_lcd_new_panel_io_dbi(out->bus, &dbi_cfg, &out->io),
                      TAG, "new DBI IO failed");

  esp_lcd_dpi_panel_config_t dpi_cfg = {
      .dpi_clk_src = MIPI_DSI_DPI_CLK_SRC_DEFAULT,
      .dpi_clock_freq_mhz = 60,
      .virtual_channel = 0,
      .in_color_format = LCD_COLOR_FMT_RGB565,
      .num_fbs = fb_count,
      .video_timing = {
          .h_size = D1001_LCD_WIDTH,
          .v_size = D1001_LCD_HEIGHT,
          .hsync_back_porch = 20,
          .hsync_pulse_width = 20,
          .hsync_front_porch = 40,
          .vsync_back_porch = 30,
          .vsync_pulse_width = 4,
          .vsync_front_porch = 30,
      },
  };

  jd9365_8_vendor_config_t vendor_cfg = {
      .mipi_config = {
          .dsi_bus = out->bus,
          .dpi_config = &dpi_cfg,
          .lane_num = D1001_DSI_LANES,
      },
  };
  esp_lcd_panel_dev_config_t dev_cfg = {
      .reset_gpio_num = -1,
      .rgb_ele_order = LCD_RGB_ELEMENT_ORDER_RGB,
      .bits_per_pixel = 16,
      .vendor_config = &vendor_cfg,
  };
  ESP_RETURN_ON_ERROR(esp_lcd_new_panel_jd9365_8(out->io, &dev_cfg, &out->panel),
                      TAG, "new JD9365 panel failed");

  if (!s_refreshed) {
    s_refreshed = xSemaphoreCreateBinary();
    ESP_RETURN_ON_FALSE(s_refreshed, ESP_ERR_NO_MEM, TAG, "refresh semaphore alloc failed");
  }
  s_refresh_core = xPortGetCoreID();
  const esp_lcd_dpi_panel_event_callbacks_t cbs = {
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(6, 1, 0)
      .on_frame_buf_complete = on_refresh,
#else
      .on_refresh_done = on_refresh,
#endif
  };
  ESP_RETURN_ON_ERROR(
      esp_lcd_dpi_panel_register_event_callbacks(out->panel, &cbs, NULL),
      TAG, "register refresh callback failed");

  esp_io_expander_set_level(io_expander, EXP_LCD_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(5));
  esp_io_expander_set_level(io_expander, EXP_LCD_RST, 0);
  vTaskDelay(pdMS_TO_TICKS(10));
  esp_io_expander_set_level(io_expander, EXP_LCD_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(120));

  ESP_RETURN_ON_ERROR(esp_lcd_panel_init(out->panel), TAG, "JD9365 init failed");
  ESP_RETURN_ON_ERROR(esp_lcd_panel_disp_on_off(out->panel, true), TAG, "JD9365 on failed");
  ESP_LOGI(TAG, "JD9365 800x1280 MIPI-DSI panel ready");
  return ESP_OK;
}

uint32_t d1001_display_refreshes(void) {
  return (uint32_t)atomic_load(&s_refreshes);
}

bool d1001_display_wait_refresh(uint32_t after, uint32_t timeout_ms) {
  if (!s_refreshed) return false;
  const TickType_t timeout = pdMS_TO_TICKS(timeout_ms);
  const TickType_t start = xTaskGetTickCount();
  while ((int32_t)(d1001_display_refreshes() - after) <= 0) {
    const TickType_t waited = xTaskGetTickCount() - start;
    if (waited >= timeout ||
        xSemaphoreTake(s_refreshed, timeout - waited) != pdTRUE) {
      return (int32_t)(d1001_display_refreshes() - after) > 0;
    }
  }
  return true;
}

esp_err_t d1001_display_show(d1001_display_t *d, const void *framebuffer,
                             uint32_t *after) {
  ESP_RETURN_ON_FALSE(d && d->panel && framebuffer && after,
                      ESP_ERR_INVALID_ARG, TAG, "invalid show args");
  const uint32_t margin = xPortGetCoreID() == s_refresh_core ? 0U : 1U;
  ESP_RETURN_ON_ERROR(
      esp_lcd_panel_draw_bitmap(d->panel, 0, 0, D1001_LCD_WIDTH, 1, framebuffer),
      TAG, "show framebuffer failed");
  *after = d1001_display_refreshes() + margin;
  return ESP_OK;
}

esp_err_t d1001_touch_new(esp_lcd_touch_handle_t *out) {
  ESP_RETURN_ON_FALSE(out != NULL, ESP_ERR_INVALID_ARG, TAG, "null touch out");

  esp_io_expander_set_level(io_expander, EXP_TOUCH_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(5));
  esp_io_expander_set_level(io_expander, EXP_TOUCH_RST, 0);
  vTaskDelay(pdMS_TO_TICKS(10));
  esp_io_expander_set_level(io_expander, EXP_TOUCH_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(50));

  esp_lcd_panel_io_handle_t tp_io = NULL;
  esp_lcd_panel_io_i2c_config_t io_cfg = ESP_LCD_TOUCH_IO_I2C_GSL3670_CONFIG();
  io_cfg.scl_speed_hz = 400000;
  ESP_RETURN_ON_ERROR(esp_lcd_new_panel_io_i2c(s_i2c0, &io_cfg, &tp_io),
                      TAG, "touch I2C IO failed");

  esp_lcd_touch_config_t tp_cfg = {
      .x_max = D1001_LCD_WIDTH,
      .y_max = D1001_LCD_HEIGHT,
      .rst_gpio_num = 12, /* PCA9535 bit index for GSL3670 reset */
      .int_gpio_num = GPIO_NUM_NC,
      .levels = {.reset = 0, .interrupt = 0},
      .flags = {.swap_xy = 0, .mirror_x = 1, .mirror_y = 1},
  };
  return esp_lcd_touch_new_i2c_gsl3670(tp_io, &tp_cfg, out);
}

/* ---- Minimal ES8311 DAC + I2S0 driver (16 kHz, 2x32-bit Philips) ---- */
static esp_err_t es8311_write(uint8_t reg, uint8_t val) {
  uint8_t buf[2] = {reg, val};
  return i2c_master_transmit(s_es8311_dev, buf, 2, 100);
}

esp_err_t d1001_audio_set_volume(int volume) {
  if (!s_audio_ready || !s_es8311_dev) return ESP_ERR_INVALID_STATE;
  if (volume < 0) volume = 0;
  if (volume > 100) volume = 100;
  /* Map 0..100 -> ES8311 REG32 (0x00=-95.5dB mute, 0xBF=0dB). */
  uint8_t reg = (volume == 0) ? 0x00 : (uint8_t)(0x40 + (volume * (0xBF - 0x40)) / 100);
  return es8311_write(0x32, reg);
}

esp_err_t d1001_audio_set_amp(bool on) {
  if (io_expander) {
    esp_io_expander_set_level(io_expander, EXP_POWER_AMP_EN, on ? 1 : 0);
  }
  gpio_set_level(D1001_PA_GPIO, on ? 1 : 0);
  return ESP_OK;
}

esp_err_t d1001_audio_init(int volume) {
  if (s_audio_ready) return ESP_OK;
  if (!s_i2c1) return ESP_ERR_INVALID_STATE;

  i2c_device_config_t dev_cfg = {
      .dev_addr_length = I2C_ADDR_BIT_LEN_7,
      .device_address = D1001_ES8311_ADDR,
      .scl_speed_hz = 100000,
  };
  ESP_RETURN_ON_ERROR(i2c_master_bus_add_device(s_i2c1, &dev_cfg, &s_es8311_dev),
                      TAG, "ES8311 I2C attach failed");

  /* Reset and configure ES8311 slave for 16 kHz, MCLK = 256*fs (4.096 MHz). */
  static const uint8_t init_seq[][2] = {
      {0x00, 0x1F}, /* Soft reset */
      {0x00, 0x80}, /* Power on chip */
      {0x01, 0x3F}, /* Enable clocks from MCLK */
      {0x02, 0x00}, /* Pre-divider /1 */
      {0x03, 0x10}, /* FS mode, OSR */
      {0x04, 0x10}, /* DAC OSR */
      {0x05, 0x00}, /* Clock dividers */
      {0x06, 0x03}, /* BCLK divider */
      {0x07, 0x00}, /* LRCK divider H */
      {0x08, 0xFF}, /* LRCK divider L */
      {0x09, 0x00}, /* SDP IN: I2S Philips, 32-bit */
      {0x0D, 0x01}, /* Analog power up */
      {0x0E, 0x02}, /* Analog PGA bias */
      {0x12, 0x00}, /* Power up DAC */
      {0x13, 0x10}, /* Enable HP drive */
      {0x1C, 0x6A}, /* Analog EQ/filter */
      {0x31, 0x00}, /* Unmute DAC */
      {0x37, 0x08}, /* DAC ramp */
  };
  for (size_t i = 0; i < sizeof(init_seq) / sizeof(init_seq[0]); i++) {
    ESP_RETURN_ON_ERROR(es8311_write(init_seq[i][0], init_seq[i][1]),
                        TAG, "ES8311 init reg 0x%02x failed", init_seq[i][0]);
    if (i == 0) vTaskDelay(pdMS_TO_TICKS(10));
  }

  i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
  chan_cfg.auto_clear = true;
  ESP_RETURN_ON_ERROR(i2s_new_channel(&chan_cfg, &s_i2s_tx, NULL),
                      TAG, "I2S0 channel create failed");

  i2s_std_config_t std_cfg = {
      .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(D1001_AUDIO_SAMPLE_RATE),
      .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT,
                                                      I2S_SLOT_MODE_STEREO),
      .gpio_cfg = {
          .mclk = D1001_DAC_MCLK,
          .bclk = D1001_DAC_BCLK,
          .ws = D1001_DAC_WS,
          .dout = D1001_DAC_DOUT,
          .din = I2S_GPIO_UNUSED,
          .invert_flags = {false, false, false},
      },
  };
  ESP_RETURN_ON_ERROR(i2s_channel_init_std_mode(s_i2s_tx, &std_cfg),
                      TAG, "I2S0 init failed");
  ESP_RETURN_ON_ERROR(i2s_channel_enable(s_i2s_tx), TAG, "I2S0 enable failed");

  s_audio_ready = true;
  d1001_audio_set_volume(volume);
  ESP_LOGI(TAG, "ES8311 audio output ready (16 kHz)");
  return ESP_OK;
}

bool d1001_audio_ready(void) { return s_audio_ready; }

esp_err_t d1001_audio_write(const void *frames, size_t bytes) {
  if (!s_audio_ready || !s_i2s_tx) return ESP_ERR_INVALID_STATE;
  size_t written = 0;
  return i2s_channel_write(s_i2s_tx, frames, bytes, &written, pdMS_TO_TICKS(500));
}
