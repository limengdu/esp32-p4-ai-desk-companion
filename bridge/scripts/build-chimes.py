"""Render the companion's mono WAV cues with the Python standard library."""

import argparse
import math
import struct
import wave
from pathlib import Path

RATE = 16000
OUTPUT = Path(__file__).resolve().parents[1] / "web" / "sounds"
DEFAULT_STYLE = "bell"
# Onset in milliseconds, MIDI pitch, relative strike, decay in milliseconds.
SCORES = {
    "wood": {
        "waiting": [(0, 69, .72, 71), (148, 76, 1, 112)],
        "failed": [(0, 71, .88, 54), (119, 66, 1, 88)],
        "finished": [(0, 69, .78, 75), (84, 73, .72, 82), (175, 76, 1, 115)],
    },
    "bubble": {
        "waiting": [(0, 72, .69, 51), (163, 79, 1, 75)],
        "failed": [(0, 70, 1, 57), (122, 65, .92, 73)],
        "finished": [(0, 76, .77, 48), (75, 79, .69, 48), (175, 84, 1, 80)],
    },
    "bell": {
        "waiting": [(0, 73, .75, 155), (46, 80, .38, 97), (158, 78, .92, 114)],
        "failed": [(0, 76, .8, 83), (12, 71, .29, 78), (149, 69, .91, 100), (154, 64, .47, 92)],
        "finished": [(0, 66, .62, 155), (36, 73, .7, 142), (112, 78, .88, 141),
                     (184, 82, .49, 98)],
    },
}
# Match the total energy per alert on the small speaker, with room for transients.
LEVELS = {"waiting": (456, -22.1), "failed": (394, -22.9), "finished": (495, -20.7)}


def ramp(x):
    return math.sin(min(1, max(0, x)) * math.pi / 2) ** 2


def voice(style, hz, t, decay):
    phase = math.tau * hz * t
    ring = math.exp(-t / decay)
    if style == "wood":
        # A soft strike excites the tine and shorter, inharmonic bar resonances.
        core = math.sin(phase + .39 * math.exp(-92 * t))
        body = .34 * math.sin(phase * 2.008 + .63) * math.exp(-21 * t)
        attack = (.37 * math.sin(phase * 3.96) + .14 * math.sin(phase * 5.12)) * math.exp(-57 * t)
        knock = (.42 * math.sin(phase * .52) + .26 * math.sin(phase * 1.52)) * math.exp(-96 * t)
        return ramp(t / .0037) * ring * (core + body + attack + knock)
    if style == "bubble":
        # Integrated pitch dip and upward rebound give each drop a rounded edge.
        bend = phase - math.tau * hz * .0054 * (1 - math.exp(-t / .019))
        pop = math.sin(bend + .28 * math.sin(bend) * math.exp(-22 * t))
        return ramp(t / .013) * ring ** 1.28 * (pop + .16 * math.sin(2 * bend + .2))
    tine = math.sin(phase + .42 * math.sin(phase * 2.013) * math.exp(-28 * t))
    halo = .33 * math.sin(phase * 1.003 + .5) + .22 * math.sin(phase * 2 + .1) * ring
    shimmer = .17 * math.sin(phase * 4.08) * math.exp(-18 * t) + .09 * math.sin(phase * 2.99) * ring
    return ramp(t / .011) * ring * (tine + halo + shimmer)


def render(style, name):
    length, energy = LEVELS[name]
    samples = [0.] * round(RATE * length / 1000)
    for onset, note, level, decay in SCORES[style][name]:
        start = round(RATE * (onset + 6) / 1000)
        hz = 440 * 2 ** ((note - 69) / 12)
        for i in range(start, len(samples)):
            samples[i] += level * voice(style, hz, (i - start) / RATE, decay / 1000)

    dry = samples[:]
    for delay, gain in ((.0147, .074), (.0253, -.052), (.0437, .046), (.069, .029)):
        gap = round(delay * RATE)
        for i in range(gap, len(samples)):
            samples[i] += dry[i - gap] * gain

    for i in range(len(samples)):
        samples[i] *= ramp((len(samples) - 1 - i) / (.082 * RATE))
    gain = math.sqrt(RATE * 10 ** (energy / 10) / sum(x * x for x in samples))
    scale = min(.65 / max(map(abs, samples)), gain)
    return struct.pack("<%dh" % len(samples), *(round(32767 * x * scale) for x in samples))


def build(style, folder):
    folder.mkdir(exist_ok=True, parents=True)
    for name in SCORES[style]:
        with wave.open(str(folder / (name + ".wav")), "wb") as stream:
            stream.setparams((1, 2, RATE, 0, "NONE", "PCM"))
            stream.writeframes(render(style, name))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--style", choices=SCORES, default=DEFAULT_STYLE)
    parser.add_argument("--out", type=Path, default=OUTPUT)
    args = parser.parse_args()
    build(args.style, args.out)
