idf_component_register(
    SRCS "src/d1001_bsp.c"
    INCLUDE_DIRS "include"
    REQUIRES
        esp_driver_gpio
        esp_driver_i2c
        esp_driver_i2s
        esp_driver_ledc
        esp_io_expander_pca9535
        esp_lcd
        esp_lcd_jd9365_8
        esp_lcd_touch
        esp_lcd_touch_gsl3670
        esp_mm
        esp_hw_support
        freertos
        log
    REQUIRED_IDF_TARGETS esp32p4
)
