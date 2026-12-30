"""Bake two six-pixel strips for the device and preview at 25 frames per second."""

import json
import math
from pathlib import Path
from struct import pack


GROUPS = [[0, 4, 5, 6, 7, 8], [9, 10, 11, 12, 13, 14], [15, 16, 1, 2, 17, 3]]
PALETTES = [
    "ff6292 ffbc63 c3e870 4ee4ab 61bfff b886ff",
    "71efc7", "ffc268", "525872",
    "6472ff 537bff 39bbd9 4ef7bc 65dfda ab88ff",
    "4077ee 28ade9 51f2df c5fbff 67dffc 5490ff",
    "fc83a6 ffacc9 ffe2d4 ffabce ef87ba d877ba",
    "393e73 5151a7 767be9 8bbaff b9deff ffffff",
    "895eff c474ff ff98db 967dff 5eacff 84f5ff",
    "496e63 86c463 fff487 98ec79 536f4d e2fd99",
    "993965 d74175 ff7890 ff9d9d f6537e c14875",
    "ff7750 ffa949 ffe285 6cf7c9 56b5ff e586ff",
    "f88956 ffb76c ffe5a1 75e7ff 46c7ff 4894ff",
    "5369af 48a7da 69dee7 b1ffff 59c5f1 786ceb",
    "fc579f d556ff 667bff 44fcff 8eff73 ffc759",
    "a1303d f55130 fa752d ffca6a ff9b45 db4828",
    "57679e 6d85c9 9ebaf1 a1a3df 8378b2 686399",
    "61f2d0 7ed3ff b79cff ffa8dc ffb574 ffea93",
]
LOOP = 240
TOUCH = 38
RAINBOW = [(8, 142, 102), (0, 98, 156), (62, 44, 168), (144, 24, 135),
           (172, 33, 68), (158, 83, 12), (95, 134, 12), (6, 140, 58)]


def blend(a, b, fraction):
    return tuple(x + (y - x) * fraction for x, y in zip(a, b))


def wave(x):
    return 0.5 - 0.5 * math.cos(math.tau * x)


def peak(x, width):
    v = max(0, 1 - abs(x) / width)
    return v * v * (3 - 2 * v)


def pulse(x, width):
    return peak((x + 0.5) % 1 - 0.5, width)


def rgb565(rgb, intensity=1):
    # Keep simultaneous highlights within the original strip's power envelope.
    scale = min(max(0, intensity), 308 / max(1, sum(rgb)))
    r, g, b = (min(200, round(v * scale)) for v in rgb)
    return (r & 248) << 8 | (g & 252) << 3 | (b >> 3)


def pixel(mode, phase, index):
    x, side = index % 6, index // 6
    p = x / 5
    if mode == 0:
        position = x + (side * 2 - 1) * 0.35
        glow = .18 + .64 * pulse(position / 6 - phase * 4, 2.45 / 6)
        h = (phase * 8 - position * .68) % 8
        return rgb565(blend(RAINBOW[int(h)], RAINBOW[(int(h) + 1) % 8], h % 1), glow)
    if mode <= 3:
        return (0, 0x2390, 0xCA02, 0)[mode]
    if mode == 4:  # Aurora
        band = wave(phase * 2 + p * .42 + side * .17)
        rgb = blend((74, 32, 178), (5, 173, 90), band)
        return rgb565(rgb, .3 + .67 * wave(phase * 3 - p * .55 + side * .19))
    if mode == 5:  # Surf
        crest = pulse(phase * 3 - p * .61 + side * .18, .31)
        foam = pulse(phase * 3 - p * .61 + side * .18 - .04, .12)
        return rgb565(blend((4, 83, 154), (95, 206, 172), foam), .23 + .79 * crest)
    if mode == 6:  # Petals
        petal = pulse(phase * 3 - x * .117 + side * .45, .2)
        return rgb565(blend((155, 18, 70), (184, 90, 75), petal), .12 + .65 * petal + .18 * wave(phase + x / 7))
    if mode == 7:  # Alternating comets
        trail = (phase * 4 - x * .093 + .5 * side) % 1
        tail = min(1, (1 - trail) * 19) * math.exp(-max(0, trail - .05) * 8)
        return rgb565(blend((27, 42, 183), (95, 126, 186), tail), .065 + tail + pulse(trail, .055))
    if mode == 8:  # Nebula
        tint = wave(phase + p * .6 - side * .21)
        return rgb565(blend((170, 35, 94), (28, 69, 169), tint), .32 + .55 * wave(phase * 2 + p * .53))
    if mode == 9:  # Fireflies
        seed = (index * .618034) % 1
        return rgb565(blend((43, 123, 40), (156, 142, 18), seed), .03 + .86 * wave(phase * (2 + index % 3) + seed) ** 8)
    if mode == 10:  # Paired heartbeat
        beat = phase * 6 - .045 * abs(x - 2.5)
        return rgb565((184, 31, 58), .09 + .87 * pulse(beat, .17) + .55 * pulse(beat - .24, .19))
    if mode == 11:  # Rockets and sparks
        age = phase * 3 + side * .27
        spark = pulse(age - .46 - .074 * abs(x - 2.5), .19)
        shot = pulse(age - .07 * (5 - x), .085)
        color = RAINBOW[(x + side * 4 + int(age % 3) * 2) % 8]
        return rgb565(blend(color, (176, 90, 32), shot), .04 + .9 * spark + .78 * shot)
    if mode == 12:  # Two bouncing lights
        ball = wave(phase * 5 + .5 * side) * 5
        return rgb565((13, 119, 176) if side else (179, 73, 11), .06 + .92 * peak(x - ball, 1.47))
    if mode == 13:  # Twin ripples
        ring = phase * 4 - .2 * abs(x - 2.5) - .08 * side
        return rgb565((26, 131, 148), .1 + .81 * pulse(ring, .21) + .34 * pulse(ring - .36, .19))
    if mode == 14:  # Neon equalizer
        height = 1.3 + wave(phase * 8 + side * .33) * 2.9 + wave(phase * 5 - side * .3) * 1.7
        return rgb565(RAINBOW[(7 - x + side * 3) % 8], .08 + .8 * min(1, max(0, height - x)))
    if mode == 15:  # Embers
        flame = .55 * wave(phase * 9 + index * .24) + .3 * wave(phase * 17 + p) + .15 * wave(phase * 31 - index * .34)
        return rgb565((186, 23 + 63 * flame, 5), min(1, .11 + p * .44 + flame * .5))
    if mode == 16:  # Moonlight
        return rgb565((53, 72, 134), .07 + .42 * wave(phase * 2 - p * .1))
    raise ValueError("Mode out of range")


def touch(mode, ms, index):
    x, side = index % 6, index // 6
    center = abs(x - 2.5)
    if mode == 9:
        return (163, 136, 8), peak(ms - 205 - (index * 431 % 950), 230)
    if mode == 10:
        return (192, 61, 53), max(peak(ms - 230, 200), peak(ms - 570 - center * 45, 330))
    if mode == 11:
        return RAINBOW[(index * 3 + 1) % 8], max(peak(ms - 172 - 190 * center, 210), peak(ms - 850 - 112 * center, 290))
    if mode == 12:
        return (160, 104, 44), peak(ms - 185 - (x if side else 5 - x) * 187, 186)
    if mode == 13:
        return (65, 133, 110), max(peak(ms - 134 - center * 243, 230), peak(ms - 625 - center * 208, 284))
    if mode == 14:
        return RAINBOW[(x + 4 * side) % 8], peak(ms - 216 - 151 * (5 - x), 269)
    tint = {4:(23, 169, 111), 5:(54, 120, 134), 6:(172, 62, 74), 7:(75, 103, 130),
            8:(140, 65, 102), 15:(182, 97, 27), 16:(79, 86, 119)}.get(mode, (192, 82, 47))
    return tint, peak(ms - 350 - 150 * x, 350)


def compile_bank():
    data = bytearray()
    for mode in range(17):
        for tick in range(LOOP):
            for index in range(12):
                data.extend(pack("<H", pixel(mode, tick / LOOP, index)))
        for tick in range(TOUCH):
            for index in range(12):
                tint, strength = touch(mode, 40 * tick + 20, index)
                color = 0xC285 if mode == 0 else rgb565(tint)
                data.extend(pack("<HB", color, round(strength * 255)))
    header = dict(groups=GROUPS, colors=[p.split() for p in PALETTES], frames=LOOP, touch=TOUCH, period=40,
                  playlist=[4, 7, 9, 5, 11, 6, 10, 8, 13, 15, 12, 16, 14, 0], show=30000, fade=1600)
    return json.dumps(header, separators=(",", ":")).encode() + b"\n" + data


if __name__ == "__main__":
    (Path(__file__).resolve().parents[1] / "web" / "lights.bin").write_bytes(compile_bank())
