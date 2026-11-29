"""Procedural stand-in photos for the gallery mockups: landscapes, cities at night, fields, the sky.

No people, no real places, nothing copied: every image is drawn from gradients, noise and shapes, so the mockups can
show a photo library without using anyone's pictures.

    python3 make_photos.py <out dir>
"""

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SS = 2  # supersampling: drawn at twice the size, then downsampled for clean edges


def rgb(hex_colour):
    hex_colour = hex_colour.lstrip("#")
    return np.array([int(hex_colour[index:index + 2], 16) for index in (0, 2, 4)], dtype=np.float32) / 255.0


def vertical_gradient(height, width, stops):
    positions = [position for position, _ in stops]
    colours = [rgb(colour) for _, colour in stops]
    ys = np.linspace(0, 1, height, dtype=np.float32)
    column = np.stack([np.interp(ys, positions, [colour[channel] for colour in colours]) for channel in range(3)], axis=1)
    return np.repeat(column[:, None, :], width, axis=1).astype(np.float32)


def noise_1d(length, scale, seed, octaves=5, persistence=0.5):
    rng = np.random.default_rng(seed)
    xs = np.arange(length, dtype=np.float32)
    total = np.zeros(length, np.float32)
    amplitude, frequency, norm = 1.0, 1.0 / scale, 0.0
    for _ in range(octaves):
        points = rng.random(int(length * frequency) + 3).astype(np.float32)
        position = xs * frequency
        index = np.floor(position).astype(int)
        t = position - index
        t = t * t * (3 - 2 * t)
        total += amplitude * (points[index] * (1 - t) + points[index + 1] * t)
        norm += amplitude
        amplitude *= persistence
        frequency *= 2
    return total / norm


def noise_2d(height, width, scale, seed, octaves=5, persistence=0.5):
    rng = np.random.default_rng(seed)
    total = np.zeros((height, width), np.float32)
    amplitude, norm, cell = 1.0, 0.0, float(scale)
    for _ in range(octaves):
        grid_height, grid_width = int(height / cell) + 3, int(width / cell) + 3
        grid = (rng.random((grid_height, grid_width)) * 255).astype(np.uint8)
        layer = Image.fromarray(grid, "L").resize((int(grid_width * cell), int(grid_height * cell)), Image.BICUBIC)
        total += amplitude * np.asarray(layer, dtype=np.float32)[:height, :width] / 255.0
        norm += amplitude
        amplitude *= persistence
        cell /= 2
        if cell < 1.5:
            break
    return total / norm


def grid(height, width):
    ys, xs = np.mgrid[0:height, 0:width].astype(np.float32)
    return xs, ys


def blend(image, colour, alpha):
    alpha = np.clip(alpha, 0, 1)[..., None]
    return image * (1 - alpha) + np.asarray(colour, np.float32) * alpha


def ridge_layer(image, ridge, colour, top_colour=None, haze=None, haze_amount=0.0):
    height, width, _ = image.shape
    _, ys = grid(height, width)
    coverage = np.clip(ys - ridge[None, :] + 0.5, 0, 1)
    fill = np.broadcast_to(rgb(colour), image.shape).copy()
    if top_colour is not None:
        depth = np.clip((ys - ridge[None, :]) / (0.25 * height), 0, 1)[..., None]
        fill = rgb(top_colour) * (1 - depth) + rgb(colour) * depth
    if haze is not None:
        fill = fill * (1 - haze_amount) + rgb(haze) * haze_amount
    return image * (1 - coverage[..., None]) + fill * coverage[..., None]


def mountains(width, height, base, amplitude, seed, scale=0.35, octaves=6, sharp=1.0):
    values = noise_1d(width, width * scale, seed, octaves=octaves)
    values = (values - values.min()) / (values.max() - values.min() + 1e-6)
    return base * height - (values ** sharp) * amplitude * height


def sun(image, cx, cy, radius, colour, glow_radius, glow=0.9):
    height, width, _ = image.shape
    xs, ys = grid(height, width)
    distance = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2)
    halo = np.exp(-(distance / glow_radius) ** 2) * glow
    image = image + halo[..., None] * (rgb(colour) * 0.9)
    disc = np.clip(radius - distance + 0.5, 0, 1)
    return blend(image, rgb("#fff6e0"), disc)


def stars(image, count, seed, top=0.0, bottom=1.0, brightness=1.0):
    height, width, _ = image.shape
    rng = np.random.default_rng(seed)
    layer = np.zeros((height, width), np.float32)
    ys = rng.uniform(top * height, bottom * height, count).astype(int).clip(0, height - 1)
    xs = rng.integers(0, width, count)
    layer[ys, xs] = rng.power(3, count) * brightness
    big = rng.random(count) > 0.97
    for offset_y, offset_x in ((0, 1), (1, 0), (1, 1)):
        layer[(ys[big] + offset_y).clip(0, height - 1), (xs[big] + offset_x).clip(0, width - 1)] = 1.0
    layer = np.asarray(Image.fromarray((layer * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8)), np.float32) / 255.0 * 2.2
    return image + layer[..., None] * rgb("#eef2ff")


def bokeh(image, count, colours, seed, radius=(20, 60), blur=6, alpha=(0.25, 0.7), region=(0, 0, 1, 1)):
    height, width, _ = image.shape
    rng = np.random.default_rng(seed)
    layer = Image.new("RGB", (width, height), (0, 0, 0))
    draw = ImageDraw.Draw(layer)
    for _ in range(count):
        r = rng.uniform(*radius) * SS
        x = rng.uniform(region[0], region[2]) * width
        y = rng.uniform(region[1], region[3]) * height
        colour = rgb(colours[rng.integers(0, len(colours))]) * rng.uniform(*alpha)
        draw.ellipse((x - r, y - r, x + r, y + r), fill=tuple(int(channel * 255) for channel in colour))
    layer = layer.filter(ImageFilter.GaussianBlur(blur * SS))
    return 1 - (1 - image) * (1 - np.asarray(layer, np.float32) / 255.0)


def reflect(image, horizon, tint, darken=0.75, ripple=3.0, seed=1):
    height, width, _ = image.shape
    horizon = int(horizon)
    rng = np.random.default_rng(seed)
    out = image.copy()
    phase = rng.uniform(0, math.tau)
    for y in range(horizon, height):
        distance = y - horizon
        source = max(0, horizon - distance - 1)
        shift = int(ripple * SS * math.sin(distance * 0.21 + phase) * (0.3 + distance / height))
        row = np.roll(image[source], shift, axis=0)
        out[y] = row * darken + rgb(tint) * (1 - darken)
    return out


def conifers(width, height, count, base, size, seed, spread=(0.0, 1.0)):
    rng = np.random.default_rng(seed)
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    for _ in range(count):
        x = rng.uniform(spread[0], spread[1]) * width
        tree_height = rng.uniform(0.6, 1.0) * size * height
        y = base * height + rng.uniform(-0.02, 0.03) * height
        half = tree_height * 0.22
        for tier in range(4):
            top = y - tree_height + tier * tree_height * 0.22
            bottom = top + tree_height * 0.42
            draw.polygon([(x, top), (x - half * (0.55 + tier * 0.2), bottom), (x + half * (0.55 + tier * 0.2), bottom)], fill=255)
        draw.rectangle((x - half * 0.08, y - tree_height * 0.1, x + half * 0.08, y + 2), fill=255)
    return np.asarray(mask, np.float32) / 255.0


def clouds(image, seed, cover=0.55, softness=0.12, top=0.0, bottom=0.6, colour="#ffffff", strength=0.9):
    height, width, _ = image.shape
    field = noise_2d(height, width, width / 4, seed, octaves=6)
    _, ys = grid(height, width)
    vertical = np.clip(1 - np.abs((ys / height - (top + bottom) / 2) / ((bottom - top) / 2)), 0, 1)
    amount = np.clip((field - cover) / softness, 0, 1) * vertical * strength
    return blend(image, rgb(colour), amount)


def finish(image, grain=0.018, vignette=0.28, seed=0, contrast=1.04):
    height, width, _ = image.shape
    xs, ys = grid(height, width)
    distance = ((xs / width - 0.5) ** 2 + (ys / height - 0.5) ** 2) / 0.5
    image = image * (1 - vignette * distance[..., None])
    image = (image - 0.5) * contrast + 0.5
    rng = np.random.default_rng(seed + 99)
    image = image + rng.normal(0, grain, image.shape[:2]).astype(np.float32)[..., None]
    return np.clip(image, 0, 1)


# The scenes. Each takes the size it is drawn at, a seed and a variant, and returns an RGB float image.

def mountain_sunset(width, height, seed, variant):
    palettes = {
        "pink": (["#25163f", "#7a3b78", "#d9576b", "#f7a35c", "#ffd59a"], ["#b76a86", "#7d3f67", "#46254a", "#1a1028"], "#ffb36b"),
        "gold": (["#1f2a4d", "#6b5a8c", "#e8925a", "#f9c46b", "#fff0bf"], ["#c88d6e", "#8e5a5a", "#4d3045", "#1b1422"], "#ffd27a"),
        "blue": (["#0f1a3a", "#27407a", "#5f6fb0", "#c78fa8", "#f4c7a8"], ["#7d86b8", "#4d5a8f", "#2b345d", "#121831"], "#ffc9a3"),
    }
    sky, layers, glow = palettes[variant]
    image = vertical_gradient(height, width, list(zip([0, 0.3, 0.55, 0.72, 0.8], sky)))
    image = sun(image, width * 0.63, height * 0.63, width * 0.028, glow, width * 0.22, glow=0.75)
    bases, amplitudes = [0.66, 0.74, 0.84, 0.95], [0.20, 0.22, 0.2, 0.18]
    for index, (base, amplitude, colour) in enumerate(zip(bases, amplitudes, layers)):
        image = ridge_layer(image, mountains(width, height, base, amplitude, seed + index, scale=0.5 - index * 0.08, sharp=1.3), colour)
    return image


def alpine_day(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#2f6fd1"), (0.45, "#7fb2ea"), (0.6, "#bcd9f4")])
    image = clouds(image, seed, cover=0.56, top=0.0, bottom=0.45)
    xs, ys = grid(height, width)
    far = mountains(width, height, 0.64, 0.4, seed + 1, scale=0.3, sharp=1.8)
    image = ridge_layer(image, far, "#5d7393", haze="#a9bfdc", haze_amount=0.25)
    # Snow lies above a ragged line of altitude, and the sunlit side of each slope is brighter.
    snow_line = height * (0.46 + 0.05 * noise_1d(width, width * 0.08, seed + 7, octaves=4))
    in_mountain = ys >= far[None, :]
    snow = in_mountain & (ys < snow_line[None, :])
    window = max(3, int(width * 0.05))
    slope = np.convolve(np.gradient(far), np.ones(window) / window, mode="same")[None, :]
    lit = np.clip(0.5 - slope * 0.5, 0, 1)
    snow_colour = rgb("#c9d6e8") * (1 - lit[..., None]) + rgb("#f7f9fc") * lit[..., None]
    image = np.where(snow[..., None], snow_colour, image)
    rock = in_mountain & ~snow
    image = np.where(rock[..., None], image * (0.88 + 0.22 * noise_2d(height, width, width / 40, seed + 8, octaves=4)[..., None]), image)
    image = ridge_layer(image, mountains(width, height, 0.78, 0.12, seed + 2, scale=0.3), "#3f6b45", top_colour="#5d8a55")
    image = ridge_layer(image, mountains(width, height, 0.9, 0.08, seed + 3, scale=0.25), "#24402a", top_colour="#3c6339")
    if variant == "lake":
        lake = int(height * 0.8)
        reflected = reflect(image, lake, "#28507a", darken=0.62, ripple=2, seed=seed)
        image[lake:] = reflected[lake:]
    texture = noise_2d(height, width, 6, seed + 9, octaves=3)
    image = image * (0.94 + 0.12 * texture[..., None] * (ys[..., None] > height * 0.72))
    return image


def lake_dawn(width, height, seed, variant):
    horizon = 0.56
    image = vertical_gradient(height, width, [(0, "#b9c9e3"), (0.3, "#e9c4cf"), (0.5, "#f8dcc4"), (horizon, "#fbe8cf")])
    image = sun(image, width * 0.42, height * 0.53, width * 0.02, "#ffd6a8", width * 0.18, glow=0.5)
    image = ridge_layer(image, mountains(width, height, horizon, 0.12, seed, scale=0.6, sharp=1.2), "#a7a3be", haze="#e8d7dc", haze_amount=0.35)
    image = ridge_layer(image, mountains(width, height, horizon + 0.005, 0.06, seed + 1, scale=0.25), "#6f6f8e")
    image = reflect(image, height * horizon, "#9aa8c8", darken=0.8, ripple=1.5, seed=seed)
    xs, ys = grid(height, width)
    mist = np.exp(-((ys / height - horizon) / 0.05) ** 2) * 0.5
    image = blend(image, rgb("#fdf1e6"), mist)
    if variant == "pier":
        mask = Image.new("L", (width, height), 0)
        draw = ImageDraw.Draw(mask)
        draw.polygon([(width * 0.47, height * 0.62), (width * 0.53, height * 0.62), (width * 0.75, height), (width * 0.25, height)], fill=255)
        image = blend(image, rgb("#3b2f2f"), np.asarray(mask, np.float32) / 255.0)
    return image


def snowy_forest(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#b8c7da"), (0.5, "#dfe6ef"), (0.62, "#eef2f7"), (1, "#dfe7f1")])
    for index, (base, size, colour, haze) in enumerate([(0.58, 0.22, "#8fa0b4", 0.5), (0.66, 0.3, "#4f6372", 0.25), (0.8, 0.45, "#1f3329", 0.0)]):
        mask = conifers(width, height, 26 - index * 7, base, size, seed + index)
        tone = rgb(colour) * (1 - haze) + rgb("#dfe6ef") * haze
        image = blend(image, tone, mask)
    xs, ys = grid(height, width)
    ground = np.clip((ys - height * (0.8 + 0.03 * np.sin(xs / width * 5))) / 4, 0, 1)
    image = blend(image, rgb("#f1f5fa"), ground * 0.95)
    shade = noise_2d(height, width, width / 6, seed + 5)
    image = blend(image, rgb("#b8c8de"), ground * (shade > 0.55) * 0.35)
    return image


def milky_way(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#04050c"), (0.6, "#0d1430"), (0.82, "#2b2650"), (0.9, "#6b4a5e")])
    xs, ys = grid(height, width)
    band_distance = (ys - (0.95 * height - xs * 0.9 * height / width)) / (0.16 * height)
    band = np.exp(-band_distance ** 2)
    detail = noise_2d(height, width, width / 10, seed, octaves=6)
    dust = noise_2d(height, width, width / 18, seed + 3, octaves=5)
    glow = band * np.clip(detail * 1.4 - 0.3, 0, 1)
    image = image + glow[..., None] * rgb("#b8a6d9") * 0.55 + (band ** 3)[..., None] * rgb("#f3dcc0") * 0.25
    image = image * (1 - (band * np.clip(dust - 0.55, 0, 1) * 1.6)[..., None])
    image = stars(image, int(width * height / 260), seed, bottom=0.85, brightness=0.9)
    image = ridge_layer(image, mountains(width, height, 0.9, 0.18, seed + 1, scale=0.4, sharp=1.4), "#05060b")
    return image


def city_night(width, height, seed, variant):
    rng = np.random.default_rng(seed)
    horizon = 0.66 if variant == "harbour" else 0.86
    image = vertical_gradient(height, width, [(0, "#070b1f"), (0.4, "#1a1d45"), (horizon * 0.95, "#5a3b6e"), (horizon, "#8a4f6a")])
    image = stars(image, int(width * height / 3000), seed, bottom=0.4, brightness=0.5)
    skyline = Image.new("L", (width, height), 0)
    windows = Image.new("L", (width, height), 0)
    draw_skyline, draw_windows = ImageDraw.Draw(skyline), ImageDraw.Draw(windows)
    x = -10
    while x < width:
        building_width = rng.uniform(0.035, 0.09) * width
        building_height = rng.uniform(0.12, 0.42) * height * (1.25 if rng.random() > 0.85 else 1)
        top = horizon * height - building_height
        draw_skyline.rectangle((x, top, x + building_width, horizon * height), fill=255)
        if rng.random() > 0.8:
            draw_skyline.rectangle((x + building_width * 0.45, top - 0.06 * height, x + building_width * 0.5, top), fill=255)
        step = 0.011 * width
        for wx in np.arange(x + step * 0.6, x + building_width - step * 0.5, step):
            for wy in np.arange(top + step, horizon * height - step, step * 1.4):
                if rng.random() > 0.62:
                    draw_windows.rectangle((wx, wy, wx + step * 0.45, wy + step * 0.6), fill=int(rng.uniform(150, 255)))
        x += building_width + rng.uniform(0, 0.01) * width
    image = blend(image, rgb("#0b0d1c"), np.asarray(skyline, np.float32) / 255.0)
    lights = np.asarray(windows.filter(ImageFilter.GaussianBlur(0.6 * SS)), np.float32) / 255.0
    image = image + lights[..., None] * rgb("#ffcf7a") * 1.1
    image = bokeh(image, 14, ["#ffb04a", "#ff6a5e", "#ffd88a"], seed + 4, radius=(2, 5), blur=1.2, region=(0, horizon - 0.25, 1, horizon))
    if variant == "harbour":
        image = reflect(image, height * horizon, "#0a0d1e", darken=0.6, ripple=6, seed=seed)
    else:
        xs, ys = grid(height, width)
        street = ys >= horizon * height
        image = np.where(street[..., None], vertical_gradient(height, width, [(horizon, "#1b1830"), (1, "#0b0a14")]), image)
        image = bokeh(image, 30, ["#ff5a4a", "#ffd27a", "#ffffff"], seed + 6, radius=(2, 6), blur=1.5, region=(0, horizon + 0.02, 1, 1))
    return image


def neon(width, height, seed, variant):
    rng = np.random.default_rng(seed)
    image = vertical_gradient(height, width, [(0, "#0b0614"), (0.6, "#150a24"), (1, "#05040a")])
    layer = Image.new("RGB", (width, height), (0, 0, 0))
    draw = ImageDraw.Draw(layer)
    colours = [(255, 61, 154), (45, 226, 230), (155, 93, 229), (255, 196, 61)]
    for _ in range(9):
        colour = colours[rng.integers(0, len(colours))]
        x, y = rng.uniform(0.05, 0.85) * width, rng.uniform(0.08, 0.5) * height
        w, h = rng.uniform(0.08, 0.3) * width, rng.uniform(0.03, 0.12) * height
        draw.rounded_rectangle((x, y, x + w, y + h), radius=h * 0.4, outline=colour, width=int(3 * SS))
        if rng.random() > 0.5:
            draw.line((x + w * 0.15, y + h * 0.5, x + w * 0.85, y + h * 0.5), fill=colour, width=int(2 * SS))
    sharp = np.asarray(layer, np.float32) / 255.0
    glow = np.asarray(layer.filter(ImageFilter.GaussianBlur(14 * SS)), np.float32) / 255.0
    image = 1 - (1 - image) * (1 - sharp) * (1 - glow * 1.6)
    street = int(height * 0.62)
    image[street:] = reflect(image, street, "#06040c", darken=0.45, ripple=8, seed=seed)[street:]
    image = bokeh(image, 20, ["#ff3d9a", "#2de2e6", "#ffc43d"], seed + 1, radius=(6, 18), blur=5, region=(0, 0.6, 1, 1))
    return image


def rain_bokeh(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#0d1424"), (1, "#1c2236")])
    image = bokeh(image, 45, ["#ffb347", "#ff6b4a", "#5fd3c6", "#f7e26b"], seed, radius=(18, 70), blur=7, alpha=(0.25, 0.65))
    rng = np.random.default_rng(seed + 1)
    drops = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(drops)
    for _ in range(70):
        r = rng.uniform(2, 7) * SS
        x, y = rng.uniform(0, width), rng.uniform(0, height)
        draw.ellipse((x - r, y - r, x + r, y + r), fill=(200, 215, 240, 60), outline=(10, 14, 26, 120), width=int(SS))
        draw.ellipse((x - r * 0.4, y - r * 0.6, x - r * 0.05, y - r * 0.2), fill=(255, 255, 255, 150))
    drops = np.asarray(drops, np.float32) / 255.0
    return image * (1 - drops[..., 3:4]) + drops[..., :3] * drops[..., 3:4]


def forest_fog(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#a9bcb1"), (0.55, "#d9e3dc"), (1, "#c3d0c6")])
    layers = [(0.52, 0.28, "#9fb4a6"), (0.62, 0.38, "#748c7d"), (0.74, 0.5, "#45594c"), (0.92, 0.7, "#1b2820")]
    for index, (base, size, colour) in enumerate(layers):
        image = blend(image, rgb(colour), conifers(width, height, 30 - index * 6, base, size, seed + index))
        image = blend(image, rgb("#dfe8e1"), np.full((height, width), 0.12 if index < 3 else 0.0))
    xs, ys = grid(height, width)
    rays = np.clip(np.sin((xs * 0.7 + ys * 0.5) / width * 40 + seed) * 0.5 + 0.5, 0, 1) ** 8
    rays *= np.clip(1 - ys / height, 0, 1) * np.clip(1 - xs / width, 0, 1)
    image = image + rays[..., None] * rgb("#fff4d6") * 0.35
    return image


def autumn_bokeh(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#2a1a0e"), (0.5, "#3b2412"), (1, "#1a1309")])
    image = bokeh(image, 60, ["#f08a24", "#c8381e", "#f6c445", "#a6541b"], seed, radius=(15, 55), blur=8, alpha=(0.3, 0.8))
    image = bokeh(image, 25, ["#ffd27a", "#ff9b42"], seed + 1, radius=(5, 14), blur=2, alpha=(0.4, 0.9))
    if variant == "leaf":
        layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        draw = ImageDraw.Draw(layer)
        cx, cy, size = width * 0.55, height * 0.52, min(width, height) * 0.28
        points = []
        for step in range(0, 361, 5):
            angle = math.radians(step)
            radius = size * (0.55 + 0.45 * abs(math.sin(2.5 * angle))) * (0.8 + 0.2 * math.cos(angle))
            points.append((cx + radius * math.cos(angle), cy - radius * math.sin(angle) * 0.9))
        draw.polygon(points, fill=(214, 92, 28, 255))
        draw.line((cx, cy, cx, cy + size * 1.2), fill=(120, 50, 20, 255), width=int(4 * SS))
        for step in range(0, 360, 72):
            angle = math.radians(step + 90)
            draw.line((cx, cy, cx + size * 0.8 * math.cos(angle), cy - size * 0.8 * math.sin(angle)), fill=(160, 60, 18, 255), width=int(2 * SS))
        leaf = np.asarray(layer, np.float32) / 255.0
        texture = noise_2d(height, width, 8, seed + 3, octaves=3)[..., None]
        image = image * (1 - leaf[..., 3:4]) + leaf[..., :3] * (0.85 + 0.3 * texture) * leaf[..., 3:4]
    return image


def flower(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#1f3b1f"), (1, "#0f1f12")])
    image = bokeh(image, 40, ["#6fa34a", "#a8c96a", "#3d6b2f", "#d9e8a0"], seed, radius=(20, 60), blur=9)
    colours = {"pink": ((242, 167, 195), (217, 79, 138)), "white": ((250, 246, 240), (226, 214, 226)), "yellow": ((255, 220, 120), (240, 160, 40))}
    inner, outer = colours[variant]
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    cx, cy, size = width * 0.5, height * 0.52, min(width, height) * 0.34
    for ring, (count, length, offset) in enumerate([(14, 1.0, 0.0), (12, 0.75, 0.13), (10, 0.5, 0.26)]):
        for petal in range(count):
            angle = math.tau * petal / count + offset
            petal_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            draw = ImageDraw.Draw(petal_layer)
            petal_length, petal_width = size * length, size * 0.26 * length
            tone = tuple(int(inner[channel] + (outer[channel] - inner[channel]) * (0.3 + 0.25 * ring)) for channel in range(3))
            draw.ellipse((cx - petal_width / 2, cy - petal_length, cx + petal_width / 2, cy), fill=tone + (255,))
            petal_layer = petal_layer.rotate(math.degrees(angle), center=(cx, cy), resample=Image.BICUBIC)
            layer = Image.alpha_composite(layer, petal_layer)
    draw = ImageDraw.Draw(layer)
    draw.ellipse((cx - size * 0.16, cy - size * 0.16, cx + size * 0.16, cy + size * 0.16), fill=(244, 196, 48, 255))
    rng = np.random.default_rng(seed)
    for _ in range(60):
        radius, angle = rng.uniform(0, size * 0.15), rng.uniform(0, math.tau)
        x, y = cx + radius * math.cos(angle), cy + radius * math.sin(angle)
        draw.ellipse((x - 2 * SS, y - 2 * SS, x + 2 * SS, y + 2 * SS), fill=(186, 120, 20, 255))
    petals = np.asarray(layer, np.float32) / 255.0
    xs, ys = grid(height, width)
    shade = np.clip(1.08 - np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2) / (size * 1.6), 0.7, 1.08)[..., None]
    return image * (1 - petals[..., 3:4]) + petals[..., :3] * shade * petals[..., 3:4]


def beach(width, height, seed, variant):
    horizon = 0.45
    image = vertical_gradient(height, width, [(0, "#3d8fe0"), (horizon * 0.9, "#a9d6f5"), (horizon, "#d4ecfa")])
    image = clouds(image, seed, cover=0.6, top=0.05, bottom=horizon * 0.9, strength=0.8)
    xs, ys = grid(height, width)
    sea = (ys >= horizon * height)
    sea_colour = vertical_gradient(height, width, [(horizon, "#1c6fa6"), (0.62, "#2c95c4"), (0.72, "#56c2d6")])
    shimmer = (noise_2d(height, width, 3, seed + 2, octaves=2) > 0.7) * 0.18
    image = np.where(sea[..., None], sea_colour + shimmer[..., None], image)
    shore = height * (0.72 + 0.025 * np.sin(xs / width * 7 + seed) + 0.01 * np.sin(xs / width * 23))
    sand = vertical_gradient(height, width, [(0.7, "#d9c39a"), (1, "#ecd9b2")])
    wet = np.clip((ys - shore) / 3, 0, 1)
    image = image * (1 - wet[..., None]) + sand * wet[..., None]
    foam = np.exp(-((ys - shore) / (0.012 * height)) ** 2) * (0.6 + 0.4 * noise_2d(height, width, 10, seed + 4))
    image = blend(image, rgb("#f7fbff"), foam * 0.9)
    image = blend(image, rgb("#b99f74"), np.exp(-((ys - shore - 0.03 * height) / (0.03 * height)) ** 2) * 0.35)
    if variant == "palm":
        mask = Image.new("L", (width, height), 0)
        draw = ImageDraw.Draw(mask)
        base_x, base_y, top_x, top_y = width * 0.86, height * 1.02, width * 0.74, height * 0.22
        trunk = []
        for step in range(60):
            t = step / 59
            trunk.append((base_x + (top_x - base_x) * t + math.sin(t * 3) * width * 0.03, base_y + (top_y - base_y) * t))
        for index in range(len(trunk) - 1):
            t = index / len(trunk)
            draw.line((trunk[index], trunk[index + 1]), fill=255, width=int((11 - 5 * t) * SS))
        for frond in range(10):
            angle = math.radians(-170 + frond * 36)
            previous = (top_x, top_y)
            for step in range(1, 31):
                t = step / 30
                point = (top_x + math.cos(angle) * t * width * 0.22, top_y - math.sin(angle) * t * height * 0.1 + (t ** 2) * height * 0.14)
                draw.line((previous, point), fill=255, width=max(1, int((9 - 8 * t) * SS)))
                for side in (-1, 1):
                    leaf_end = (point[0] + side * 5 * SS * (1 - t), point[1] + 9 * SS * (1 - t * 0.5))
                    draw.line((point, leaf_end), fill=255, width=max(1, int(2 * SS)))
                previous = point
        image = blend(image, rgb("#1d2a22"), np.asarray(mask, np.float32) / 255.0)
    return image


def sunset_sea(width, height, seed, variant):
    horizon = 0.6
    image = vertical_gradient(height, width, [(0, "#5b3f8c"), (0.3, "#d8667a"), (0.5, "#ff9a63"), (horizon, "#ffd29a")])
    image = clouds(image, seed, cover=0.62, top=0.1, bottom=0.45, colour="#ffb38a", strength=0.6)
    image = sun(image, width * 0.5, height * (horizon - 0.04), width * 0.045, "#ffc37a", width * 0.25, glow=0.6)
    xs, ys = grid(height, width)
    sea = ys >= horizon * height
    water = vertical_gradient(height, width, [(horizon, "#7a4a6a"), (1, "#2a1d38")])
    path = np.exp(-((xs - width * 0.5) / (width * (0.03 + 0.12 * (ys / height - horizon)))) ** 2)
    sparkle = (noise_2d(height, width, 2.5, seed + 1, octaves=2) > 0.62) * path
    water = water + sparkle[..., None] * rgb("#ffd59a") * 0.9 + path[..., None] * rgb("#ff9a63") * 0.25
    image = np.where(sea[..., None], water, image)
    if variant == "rocks":
        image = ridge_layer(image, mountains(width, height, 0.98, 0.22, seed + 3, scale=0.2, sharp=2.2), "#160f1d")
    return image


def dunes(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#7fb6d9"), (0.35, "#f4d1a3"), (0.45, "#f7c38a")])
    xs, ys = grid(height, width)
    lit, shade = ("#eaa45e", "#9a5631") if variant == "gold" else ("#e7b98a", "#a66a4a")
    for index, base in enumerate([0.48, 0.6, 0.74, 0.9]):
        phase = seed * 1.7 + index * 2.1
        frequency = 2.2 + index * 0.6
        crest = height * (base - 0.06 * np.sin(xs[0] / width * math.tau * frequency / 2 + phase) - 0.025 * np.sin(xs[0] / width * 17 + phase))
        slope = np.gradient(crest)
        coverage = np.clip(ys - crest[None, :] + 0.5, 0, 1)
        side = np.clip(slope * 3 + 0.5, 0, 1)[None, :]
        depth = np.clip((ys - crest[None, :]) / (0.2 * height), 0, 1)
        colour = rgb(lit) * (1 - side[..., None]) + rgb(shade) * side[..., None]
        colour = colour * (1 - 0.2 * depth[..., None]) * (0.85 + index * 0.05)
        image = image * (1 - coverage[..., None]) + colour * coverage[..., None]
    ripples = np.sin(ys / height * 260 + noise_2d(height, width, width / 8, seed) * 12) * 0.03
    image = image + ripples[..., None] * (ys[..., None] > height * 0.55)
    return image


def road(width, height, seed, variant):
    horizon = 0.5
    image = vertical_gradient(height, width, [(0, "#3a7bc8"), (horizon, "#cfe3ef")])
    image = clouds(image, seed, cover=0.62, bottom=horizon * 0.9, strength=0.7)
    mesa = mountains(width, height, horizon + 0.005, 0.14, seed, scale=0.18, sharp=0.35)
    image = ridge_layer(image, mesa, "#a8523c", top_colour="#c76b4a", haze="#d6b6a6", haze_amount=0.35)
    xs, ys = grid(height, width)
    ground = vertical_gradient(height, width, [(horizon, "#c99364"), (1, "#a8693d")])
    below = ys >= horizon * height
    image = np.where(below[..., None], ground * (0.92 + 0.12 * noise_2d(height, width, 5, seed + 2, octaves=3)[..., None]), image)
    vanishing_x = width * 0.52
    t = np.clip((ys - horizon * height) / ((1 - horizon) * height), 0, 1)
    half_width = 0.003 * width + t * 0.42 * width
    on_road = below & (np.abs(xs - vanishing_x) < half_width)
    image = np.where(on_road[..., None], rgb("#3b3b40") * (0.9 + 0.1 * t[..., None]), image)
    edge = below & (np.abs(np.abs(xs - vanishing_x) - half_width * 0.92) < 0.004 * width * (0.2 + t))
    image = np.where(edge[..., None], rgb("#e8e6df"), image)
    dash = below & (np.abs(xs - vanishing_x) < 0.003 * width * (0.3 + 2.5 * t)) & (np.sin(1 / (t + 0.05) * 9) > 0.1)
    return np.where(dash[..., None], rgb("#f2c230"), image)


def lavender(width, height, seed, variant):
    horizon = 0.42
    image = vertical_gradient(height, width, [(0, "#5d4b8f"), (0.22, "#b884b3"), (0.36, "#f3a97b"), (horizon, "#ffd5a1")])
    image = sun(image, width * 0.3, height * (horizon - 0.02), width * 0.03, "#ffc07a", width * 0.2, glow=0.55)
    xs, ys = grid(height, width)
    below = ys >= horizon * height
    vanishing_x = width * 0.5
    depth = np.clip((ys - horizon * height) / ((1 - horizon) * height), 1e-3, 1)
    rows = (xs - vanishing_x) / (depth * width) * 9
    stripe = (np.sin(rows * math.pi) * 0.5 + 0.5) ** 1.5
    texture = noise_2d(height, width, 3, seed, octaves=3)
    purple = rgb("#7b5fb2") * (0.75 + 0.35 * texture[..., None])
    green = rgb("#3f4f2f")
    field = purple * stripe[..., None] + green * (1 - stripe[..., None])
    field = field * (0.55 + 0.45 * depth[..., None]) + rgb("#f3b48a") * (1 - depth[..., None]) * 0.35
    image = np.where(below[..., None], field, image)
    tree = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(tree)
    tx, ty = width * 0.72, height * horizon
    draw.ellipse((tx - width * 0.06, ty - height * 0.16, tx + width * 0.06, ty - height * 0.04), fill=255)
    draw.rectangle((tx - width * 0.006, ty - height * 0.06, tx + width * 0.006, ty + 2), fill=255)
    return blend(image, rgb("#2a1f30"), np.asarray(tree.filter(ImageFilter.GaussianBlur(SS)), np.float32) / 255.0)


def wheat(width, height, seed, variant):
    horizon = 0.5
    image = vertical_gradient(height, width, [(0, "#3f7fd0"), (horizon, "#c7def0")])
    image = clouds(image, seed, cover=0.5, bottom=horizon * 0.95, strength=0.95)
    image = ridge_layer(image, mountains(width, height, horizon + 0.01, 0.04, seed + 1, scale=0.08, sharp=0.8), "#33502c")
    xs, ys = grid(height, width)
    below = ys >= (horizon + 0.012) * height
    streaks = noise_2d(height, width, 2, seed + 2, octaves=2)
    stretched = np.asarray(Image.fromarray((streaks * 255).astype(np.uint8)).resize((width, height // 6)).resize((width, height)), np.float32) / 255.0
    depth = np.clip((ys / height - horizon) / (1 - horizon), 0, 1)
    field = rgb("#d9a441") * (0.75 + 0.4 * stretched[..., None]) * (0.8 + 0.25 * depth[..., None])
    return np.where(below[..., None], field, image)


def balloons(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#9fbfe6"), (0.5, "#f3d5b5"), (0.62, "#fbd8a8")])
    for index, (base, colour) in enumerate([(0.62, "#b5a8b9"), (0.72, "#8d86a3"), (0.84, "#5d5f7e"), (0.97, "#353a55")]):
        image = ridge_layer(image, mountains(width, height, base, 0.08, seed + index, scale=0.4), colour)
    rng = np.random.default_rng(seed)
    palette = [((214, 64, 69), (250, 196, 61)), ((47, 128, 237), (255, 255, 255)), ((243, 112, 33), (120, 40, 120)), ((60, 170, 110), (250, 230, 120))]
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    for index in range(5):
        size = rng.uniform(0.08, 0.2) * width
        x, y = rng.uniform(0.1, 0.9) * width, rng.uniform(0.12, 0.55) * height
        first, second = palette[rng.integers(0, len(palette))]
        balloon = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        draw = ImageDraw.Draw(balloon)
        draw.ellipse((x - size / 2, y - size * 0.65, x + size / 2, y + size * 0.45), fill=first + (255,))
        for stripe in range(-2, 3, 2):
            draw.ellipse((x - size * (0.12 + 0.03 * abs(stripe)) + stripe * size * 0.12, y - size * 0.64, x + size * (0.12 - 0.03 * abs(stripe)) + stripe * size * 0.12, y + size * 0.44), fill=second + (255,))
        draw.polygon([(x - size * 0.3, y + size * 0.3), (x + size * 0.3, y + size * 0.3), (x + size * 0.09, y + size * 0.62), (x - size * 0.09, y + size * 0.62)], fill=first + (255,))
        draw.rectangle((x - size * 0.07, y + size * 0.68, x + size * 0.07, y + size * 0.8), fill=(90, 60, 40, 255))
        haze = 0.3 if size < 0.11 * width else 0.0
        balloon_pixels = np.asarray(balloon, np.float32)
        balloon_pixels[..., :3] = balloon_pixels[..., :3] * (1 - haze) + np.array([240, 214, 190]) * haze
        layer = Image.alpha_composite(layer, Image.fromarray(balloon_pixels.astype(np.uint8), "RGBA"))
    pixels = np.asarray(layer, np.float32) / 255.0
    return image * (1 - pixels[..., 3:4]) + pixels[..., :3] * pixels[..., 3:4]


def aurora(width, height, seed, variant):
    image = vertical_gradient(height, width, [(0, "#02040d"), (0.6, "#071526"), (0.75, "#0d2235")])
    image = stars(image, int(width * height / 400), seed, bottom=0.75, brightness=0.8)
    xs, ys = grid(height, width)
    centre = height * (0.38 + 0.12 * (noise_1d(width, width * 0.6, seed, octaves=3) - 0.5) * 2)
    intensity = np.clip(noise_1d(width, width * 0.3, seed + 1, octaves=3) * 1.6 - 0.35, 0, 1)
    streaks = noise_1d(width, 6, seed + 2, octaves=3)
    offset = (ys - centre[None, :]) / height
    curtain = np.where(offset > 0, np.exp(-(offset / 0.05) ** 2), np.exp(-(offset / 0.22) ** 2)) * intensity[None, :] * (0.6 + 0.6 * streaks[None, :])
    green, teal, violet = rgb("#3dff9e"), rgb("#29d3c2"), rgb("#8a5cff")
    mix = np.clip(-offset / 0.25, 0, 1)[..., None]
    colour = green * (1 - mix) + violet * mix * 0.8 + teal * 0.2
    image = image + curtain[..., None] * colour * 0.9
    image = ridge_layer(image, mountains(width, height, 0.74, 0.12, seed + 3, scale=0.35, sharp=1.3), "#040811")
    horizon = int(height * 0.76)
    return reflect(image, horizon, "#03060d", darken=0.55, ripple=2, seed=seed)


SCENES = {
    "mountain_sunset": mountain_sunset, "alpine_day": alpine_day, "lake_dawn": lake_dawn, "snowy_forest": snowy_forest,
    "milky_way": milky_way, "city_night": city_night, "neon": neon, "rain_bokeh": rain_bokeh, "forest_fog": forest_fog,
    "autumn_bokeh": autumn_bokeh, "flower": flower, "beach": beach, "sunset_sea": sunset_sea, "dunes": dunes,
    "road": road, "lavender": lavender, "wheat": wheat, "balloons": balloons, "aurora": aurora,
}

# name, scene, variant, aspect ratio (width / height), seed
PHOTOS = [
    ("alps-01", "mountain_sunset", "pink", 3 / 2, 11),
    ("alps-02", "alpine_day", "plain", 4 / 3, 12),
    ("alps-03", "alpine_day", "lake", 3 / 4, 13),
    ("alps-04", "lake_dawn", "plain", 16 / 9, 14),
    ("alps-05", "snowy_forest", "plain", 3 / 2, 15),
    ("alps-06", "mountain_sunset", "gold", 2 / 3, 16),
    ("alps-07", "milky_way", "plain", 3 / 2, 17),
    ("alps-08", "alpine_day", "lake", 2 / 1, 18),
    ("alps-09", "mountain_sunset", "blue", 1 / 1, 19),
    ("city-01", "city_night", "harbour", 3 / 2, 21),
    ("city-02", "neon", "plain", 3 / 4, 22),
    ("city-03", "rain_bokeh", "plain", 4 / 3, 23),
    ("city-04", "city_night", "skyline", 16 / 9, 24),
    ("city-05", "neon", "plain", 1 / 1, 25),
    ("forest-01", "forest_fog", "plain", 3 / 2, 31),
    ("forest-02", "autumn_bokeh", "leaf", 4 / 3, 32),
    ("forest-03", "flower", "pink", 1 / 1, 33),
    ("forest-04", "forest_fog", "plain", 2 / 3, 34),
    ("forest-05", "autumn_bokeh", "plain", 3 / 2, 35),
    ("forest-06", "lake_dawn", "pier", 16 / 9, 36),
    ("forest-07", "flower", "white", 3 / 4, 37),
    ("sea-01", "beach", "plain", 3 / 2, 41),
    ("sea-02", "beach", "palm", 3 / 4, 42),
    ("sea-03", "sunset_sea", "plain", 16 / 9, 43),
    ("sea-04", "sunset_sea", "rocks", 4 / 3, 44),
    ("sea-05", "dunes", "sand", 3 / 2, 45),
    ("trip-01", "road", "plain", 16 / 9, 51),
    ("trip-02", "lavender", "plain", 4 / 3, 52),
    ("trip-03", "dunes", "gold", 3 / 2, 53),
    ("trip-04", "wheat", "plain", 3 / 2, 54),
    ("trip-05", "balloons", "plain", 3 / 4, 55),
    ("trip-06", "aurora", "plain", 16 / 9, 56),
    ("trip-07", "flower", "yellow", 1 / 1, 57),
]

HERO = ("hero-alps", "mountain_sunset", "pink", 3 / 2, 11)


def render(scene, variant, aspect_ratio, seed, long_edge):
    if aspect_ratio >= 1:
        width, height = long_edge, round(long_edge / aspect_ratio)
    else:
        width, height = round(long_edge * aspect_ratio), long_edge
    image = SCENES[scene](width * SS, height * SS, seed, variant)
    image = finish(image, seed=seed)
    picture = Image.fromarray((image * 255).astype(np.uint8), "RGB")
    return picture.resize((width, height), Image.LANCZOS)


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    only = set(sys.argv[2:])
    for name, scene, variant, aspect_ratio, seed in PHOTOS:
        if only and name not in only:
            continue
        render(scene, variant, aspect_ratio, seed, 900).save(out / f"{name}.jpg", quality=80, optimize=True, progressive=True)
        print(name)
    if not only or HERO[0] in only:
        name, scene, variant, aspect_ratio, seed = HERO
        render(scene, variant, aspect_ratio, seed, 1800).save(out / f"{name}.jpg", quality=82, optimize=True, progressive=True)
        print(name)


if __name__ == "__main__":
    main()
