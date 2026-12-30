import esp32
from startup import BOOT_OPT_MENU_NET, BOOT_OPT_NETWORK, BOOT_OPT_NOTHING, startup


def launch():
    settings = esp32.NVS("uiflow")
    try:
        mode = settings.get_u8("boot_option")
    except OSError:
        mode = BOOT_OPT_MENU_NET
    if mode == BOOT_OPT_MENU_NET:
        # The stock menu stays open until reset. Resume the app on the next boot.
        settings.set_u8("boot_option", BOOT_OPT_NETWORK)
        settings.commit()
    elif mode == BOOT_OPT_NETWORK and not settings.get_str("ssid0"):
        if settings.get_str("net_mode") == "WIFI":
            mode = BOOT_OPT_MENU_NET
    try:
        return startup(mode) != BOOT_OPT_MENU_NET
    except (OSError, RuntimeError):
        if mode != BOOT_OPT_NETWORK:
            raise
        return startup(BOOT_OPT_NOTHING) != BOOT_OPT_MENU_NET


if __name__ == "__main__":
    _uiflow_run_main = launch()
