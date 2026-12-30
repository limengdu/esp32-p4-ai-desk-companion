idf_component_register(
    SRCS
        "src/cfg_store.c"
        "src/net_service.c"
        "src/sync_service.c"
        "src/audio_service.c"
        "src/body_service.c"
        "src/plugin.c"
    INCLUDE_DIRS "include"
    PRIV_INCLUDE_DIRS "src"
    EMBED_FILES
        "assets/lights.bin"
        "assets/waiting.wav"
        "assets/failed.wav"
        "assets/finished.wav"
    REQUIRES m5_bsp_corep4x m5_target_corep4x pocket_app
    PRIV_REQUIRES
        esp-hosted-mcu
        esp_driver_i2c
        esp_driver_uart
        esp_event
        esp_http_client
        esp_netif
        esp_timer
        esp_wifi
        freertos
        heap
        log
        lwip
        nvs_flash
    REQUIRED_IDF_TARGETS esp32p4
)
if(COMMAND pocket_strict_warnings)
    pocket_strict_warnings(${COMPONENT_LIB})
endif()
