# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy"]
# ///
"""Draw each room of Grandia II from straight above, for the /maps page: public/room-maps/*.webp and src/room-maps.json.

uv run scripts/extract-maps.py "<Grandia II Anniversary Edition folder>"              # every room
uv run scripts/extract-maps.py "<Grandia II Anniversary Edition folder>" --out DIR 2000 2400    # try a few, elsewhere

Rooms are drawn a few at a time, one per process (--jobs).
"""

import argparse
import hashlib
import io
import itertools
import json
import math
import os
import re
import struct
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).parent.parent
NAMES = json.loads((ROOT / 'src/room-names.json').read_text())
UNITS_PER_PIXEL = 6  # unless that makes a room's long side more than MAX_SIDE or less than MIN_SIDE pixels
MIN_SIDE, MAX_SIDE = 512, 1024
SUPER = 2  # drawn this many times larger, then shrunk
MARGIN = 700  # how far past the outermost known spot (door, pickup...) a map goes, in the game's units (Ryudo is ~150 tall)
HEADROOM = 260  # what stands higher than this over the known spots near it is over them: roofs, treetops, upper floors
HIDDEN = 0.1  # if more of the known spots than this are under something, what's over them is cut away; it always is
# where the game says where the floor is, as there it can't take away ground

# Rooms where that's wrong, by hand: the towns, better with their roofs on, and two whose floor above should go
ROOFED = '2000 2001 3000 3C00 3C02 4C00 6400 6402 6408 6800 7000 7C00 D802'
CUT = dict.fromkeys(ROOFED.split(), False) | {'2811': True, '3400': True}

# Map script (.mdt) header slots, each (count, offset)
ENTRANCES, MODELS, TRIGGERS, ZONES, PLACED, EXITS = 1, 3, 4, 7, 19, 23
SAVE_POINT, CHEST, GOLD = 6, 2, (4, 5)  # kinds of placed object; 0, 1 and 3 are items
ITEM_KINDS = (0, 1, 3)

# SEGA Ninja chunk model: 32-bit words per vertex, and 16-bit words per strip corner, by chunk type
VERTEX = {32: 4, 33: 8, 34: 3} | dict.fromkeys(range(35, 41), 4) | {41: 6} | dict.fromkeys(range(42, 48), 7)
VERTEX |= {48: 4, 49: 5, 50: 5}
STRIP = {64: 1, 65: 3, 66: 3, 67: 4, 68: 6, 69: 6, 70: 3, 71: 5, 72: 5, 73: 1, 74: 5, 75: 5}


def matrix(pos, angle, scale, zxy: bool) -> np.ndarray:
    m = np.eye(4)
    m[:3, 3] = pos
    for axis in (1, 0, 2) if zxy else (2, 1, 0):
        t = angle[axis] * 2 * math.pi / 65536
        if t:
            a, b = (axis + 1) % 3, (axis + 2) % 3
            r = np.eye(4)
            r[a, a] = r[b, b] = math.cos(t)
            r[b, a], r[a, b] = math.sin(t), -math.sin(t)
            m = m @ r
    return m @ np.diag([*scale, 1.0])


def triangles(d: bytes, textures: list[int], out: list) -> None:
    """One NJCM model's triangles onto out: (3 corners x y z, 3 corners u v, texture ID or None)."""
    cache: dict[int, np.ndarray] = {}  # a node can use corners an earlier one placed
    get = lambda at, f: struct.unpack_from('<' + f, d, at)

    def strips(at: int) -> None:
        tex = None
        while d[at] != 255:
            kind = d[at]
            if kind < 8:
                at += 2
            elif kind < 16:
                tex = get(at + 2, 'H')[0] & 0x1FFF
                at += 4
            elif kind in STRIP:
                size, head = get(at + 2, 'HH')
                q, user, uv_unit = at + 6, head >> 14, 1023 if kind in (66, 69, 72, 75) else 255
                for _ in range(head & 0x3FFF):
                    n = get(q, 'h')[0]
                    q += 2
                    corners = []
                    for k in range(abs(n)):
                        index = get(q, 'H')[0]
                        uv = get(q + 2, 'hh') if STRIP[kind] >= 3 and kind not in (67, 70) else (0, 0)
                        corners.append((cache.get(index), (uv[0] / uv_unit, uv[1] / uv_unit)))
                        q += 2 * STRIP[kind] + (2 * user if k > 1 else 0)
                    for k in range(len(corners) - 2):
                        a, b, c = corners[k : k + 3]
                        if a[0] is None or b[0] is None or c[0] is None:
                            continue
                        if (k % 2 == 1) != (n < 0):  # every other triangle of a strip winds the other way
                            a, b = b, a
                        used = textures[tex] if tex is not None and tex < len(textures) else None
                        out.append(((a[0], b[0], c[0]), (a[1], b[1], c[1]), used))
                at += 4 + 2 * size
            else:
                at += 4 + 2 * get(at + 2, 'H')[0]

    def node(at: int, parent: np.ndarray) -> None:
        while True:
            flags, model, *v = get(at, 'II3f3i3fII')
            m = parent @ matrix(v[:3], v[3:6], v[6:9], bool(flags & 32))
            if model and not flags & 8:
                vertices, polygons = get(model, 'II')
                while vertices and d[vertices] != 255:
                    kind, size = d[vertices], get(vertices + 2, 'H')[0]
                    if kind in VERTEX:
                        first, n = get(vertices + 4, 'HH')
                        for i in range(n):
                            p = get(vertices + 8 + i * VERTEX[kind] * 4, '3f')
                            cache[first + i] = m[:3, :3] @ p + m[:3, 3]
                    vertices += 4 + 4 * size
                if polygons:
                    strips(polygons)
            child, sibling = v[9], v[10]
            if child:
                node(child, m)
            if not sibling:
                return
            at = sibling

    node(0, np.eye(4))


def unpack_start(b: bytes) -> bytes:
    """The first 32 bytes, or what it can, of an L62C block (after its 16-byte header): flag bytes, low bit first, a set
    bit being a copy, (distance - 1) << 2 | length - 2. Longer copies aren't handled: a texture's header hasn't any."""
    out, at = bytearray(), 0
    while len(out) < 32:
        flags = b[at]
        at += 1
        for k in range(8):
            if flags >> k & 1:
                if b[at] >> 2 >= len(out):
                    return bytes(out)
                for _ in range((b[at] & 3) + 2):
                    out.append(out[-(b[at] >> 2) - 1])
            else:
                out.append(b[at])
            at += 1
    return bytes(out)


def archive(folder: Path) -> tuple[list[tuple[int, tuple[int, int]]], list[Path]]:
    """A room's texture archive as (ID, (width, height)) in order, and the .dds files the PC version has of them."""
    data, at, out, ident = (folder / f'{folder.name}.pvl').read_bytes(), 0, [], 0
    while at < len(data) - 16:
        tag, size = data[at : at + 4], struct.unpack_from('<I', data, at + 4)[0]
        if tag == b'L62C':
            head = unpack_start(data[at + 16 : at + 90]).ljust(32, b'\0')
            out.append((struct.unpack_from('<I', head, 8)[0], struct.unpack_from('<HH', head, 28)))
            at += size
        elif tag == b'GBIX':
            ident = struct.unpack_from('<I', data, at + 8)[0]
            at += 8 + size
        elif tag == b'PVRT':
            out.append((ident, struct.unpack_from('<HH', data, at + 12)))
            at += 8 + size
        else:
            at += 1
    return out, sorted((folder / f'textures_{folder.name}.pvl').glob('*.dds'))


def digest(path: Path) -> bytes:
    return hashlib.sha256(path.read_bytes()).digest()


def known_textures(folder: Path) -> list[tuple[int, Path, bytes]]:
    """(ID, file, its hash) for a room whose files are one for one with its archive, as most are."""
    ids, files = archive(folder)
    return [(i, f, digest(f)) for (i, _), f in zip(ids, files)] if len(ids) == len(files) else []


def texture_files(folder: Path, wanted: set[int], known: dict[int, dict[bytes, Path]]) -> dict[int, Path]:
    """The .dds each wanted texture ID is. The files are in the archive's order, but some rooms have a few it hasn't got (or
    lack some), so those are lined up by size and by the textures other rooms share. In some rooms (area 5C, most of
    6C) the models' IDs are all one less than the archive's. An ID the room's own archive lacks is taken from another
    room, else it's a frame of an animated texture with one frame here, the nearest ID nothing else uses."""
    ids, files = archive(folder)
    if len(ids) == len(files):
        pairs = list(zip(range(len(ids)), range(len(files))))
    else:
        hashes = [digest(f) for f in files]
        sizes = [struct.unpack_from('<2I', f.open('rb').read(20), 12)[::-1] for f in files]

        def fit(i: int, j: int) -> int:
            if ids[i][0] in known:
                return 5 if hashes[j] in known[ids[i][0]] else -3
            return 1 if ids[i][1] == sizes[j] else -3

        best = np.zeros((len(ids) + 1, len(files) + 1), int)
        for i in range(len(ids)):
            for j in range(len(files)):
                best[i + 1, j + 1] = max(best[i, j] + fit(i, j), best[i, j + 1], best[i + 1, j])
        pairs, i, j = [], len(ids), len(files)
        while i and j:
            if best[i, j] == best[i - 1, j]:
                i -= 1
            elif best[i, j] == best[i, j - 1]:
                j -= 1
            else:
                i, j = i - 1, j - 1
                pairs.append((i, j))
    own = {ids[i][0]: files[j] for i, j in pairs}
    behind = max((0, 1), key=lambda n: len({i + n for i in wanted} & own.keys()))
    out = {i: own[i + behind] for i in wanted if i + behind in own}
    spare = own.keys() - {i + behind for i in out}
    for i in wanted - out.keys():
        if i + behind in known:
            out[i] = next(iter(known[i + behind].values()))
        elif near := [n for n in own if abs(n - i) < 16 and (n in spare or n - behind in out)]:
            out[i] = own[min(near, key=lambda n: (n not in spare, abs(n - i)))]
    return out


def dds(path: Path) -> np.ndarray:
    d = path.read_bytes()
    h, w = struct.unpack_from('<2I', d, 12)
    return np.frombuffer(d, np.uint8, h * w * 4, 128).reshape(h, w, 4)


def slot(d: bytes, n: int, size: int) -> list[bytes]:
    count, at = struct.unpack_from('<2I', d, n * 8)
    return [d[at + size * k : at + size * (k + 1)] for k in range(count)]


def script(d: bytes) -> dict:
    """What a map script places in its room: doors in, exits, save point and pickups, and the (x, z) of more it uses."""
    out: dict = {'doors': [], 'exits': [], 'pickups': [], 'used': [], 'models': []}
    for r in slot(d, MODELS, 48):  # u16 which of the .mnj's models, position, rotation in degrees
        n, *v = struct.unpack_from('<H6x6f', r)
        out['models'].append((n, v[:3], v[3:]))
    for r in slot(d, TRIGGERS, 72):  # boxes, by two opposite corners
        x0, _, z0, x1, _, z1 = struct.unpack_from('<6f', r, 16)
        out['used'] += [(x0, z0), (x1, z1)]
    for r in slot(d, ZONES, 104):  # where enemies and people wander: a rectangle, then points in it
        x0, z0, x1, z1 = struct.unpack_from('<4f', r, 4)
        out['used'] += [(x0, z0), (x1, z1)]
    out['used'] = [(x, z) for x, z in out['used'] if (x, z) != (0, 0) and abs(x) < 2e4 and abs(z) < 2e4]
    for r in slot(d, ENTRANCES, 32):
        source, _, x, y, z, _, _, kind, _, end = struct.unpack('<HHfffffhhi', r)
        if kind < 0 and end == -1 and (x, y, z) != (0, 0, 0):  # as extract-assets.py's entrances()
            out['doors'].append([x, y, z])
            out['exits'].append({'to': f'{source:04X}', 'at': (x, y, z)})
    # Where you come in from a room is the way to it. The exits slot is what the compass can point at: not every way out,
    # not always at the door and at times the wrong room, so it's only for rooms there's no door from
    for r in slot(d, EXITS, 24):
        to = f'{struct.unpack_from("<H", r, 6)[0]:04X}'
        if to not in [e['to'] for e in out['exits']]:
            out['exits'].append({'to': to, 'at': struct.unpack_from('<3f', r, 12)})
    # Some rooms have a twin for another point in the story: one way out, not two in the same place. And no unnamed ones
    exits, out['exits'] = [e for e in out['exits'] if e['to'] in NAMES], []
    for e in exits:
        if not any(NAMES[e['to']] == NAMES[o['to']] and math.dist(e['at'], o['at']) < 400 for o in out['exits']):
            out['exits'].append(e)
    for r in slot(d, PLACED, 32):
        kind, *at = struct.unpack_from('<H3f', r, 2)
        items, bit = [i for i in struct.unpack_from('<3H', r, 24) if i], struct.unpack_from('<H', r, 30)[0]
        if kind == SAVE_POINT:
            out['save'] = at
        elif kind in GOLD:
            out['pickups'].append({'at': at, 'bit': bit, 'gold': items[0]})
        elif kind == CHEST or kind in ITEM_KINDS:
            out['pickups'].append({'at': at, 'bit': bit, 'items': items})
    return out


def draw(tris: list, tex: dict[int, np.ndarray], box, scale: float, spots: np.ndarray | None):
    """Straight down, north (-z) up, nearest the sky wins; with spots, nothing HEADROOM over the ones around it. Returns the
    picture and each pixel's height (nan: nothing)."""
    x0, z0, x1, z1 = box
    w, h = round((x1 - x0) / scale), round((z1 - z0) / scale)
    colour, height = np.zeros((h, w, 4), np.float32), np.full((h, w), -np.inf)
    top = np.full((h, w), np.inf)
    if spots is not None:  # the height of the spots around each block of pixels, nearer ones counting for more
        block = 16
        gx, gz = np.meshgrid(x0 + (np.arange(0, w, block) + 8) * scale, z0 + (np.arange(0, h, block) + 8) * scale)
        total, weight = np.zeros(gx.shape), np.zeros(gx.shape)
        for x, y, z in spots:
            near = ((gx - x) ** 2 + (gz - z) ** 2 + 150.0**2) ** -1.5
            total, weight = total + near * y, weight + near
        top = np.repeat(np.repeat(total / weight + HEADROOM, block, 0), block, 1)[:h, :w]
    # All at once, as most are off the map, too small to cover a pixel, face down (a ceiling, from above) or stand upright
    corners = np.array([t[0] for t in tris])
    normals = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    ups = normals[:, 1] / np.maximum(np.linalg.norm(normals, axis=1), 1e-9)
    pxs, pzs = (corners[:, :, 0] - x0) / scale - 0.5, (corners[:, :, 2] - z0) / scale - 0.5
    lefts, rights = np.maximum(0, np.ceil(pxs.min(1))), np.minimum(w - 1, np.floor(pxs.max(1)))
    tops, bottoms = np.maximum(0, np.ceil(pzs.min(1))), np.minimum(h - 1, np.floor(pzs.max(1)))
    areas = (pzs[:, 1] - pzs[:, 2]) * (pxs[:, 0] - pxs[:, 2]) + (pxs[:, 2] - pxs[:, 1]) * (pzs[:, 0] - pzs[:, 2])
    seen = (ups >= 0.05) & (lefts <= rights) & (tops <= bottoms) & (np.abs(areas) > 1e-9)
    seen &= corners[:, :, 1].min(1) <= top.max()
    for k in np.flatnonzero(seen):
        _, uvs, used = tris[k]
        p, px, pz, area, up = corners[k], pxs[k], pzs[k], areas[k], ups[k]
        l, r, t, b = int(lefts[k]), int(rights[k]), int(tops[k]), int(bottoms[k])
        xs, zs = np.meshgrid(np.arange(l, r + 1), np.arange(t, b + 1))
        a = ((pz[1] - pz[2]) * (xs - px[2]) + (px[2] - px[1]) * (zs - pz[2])) / area
        c = ((pz[2] - pz[0]) * (xs - px[2]) + (px[0] - px[2]) * (zs - pz[2])) / area
        e = 1 - a - c
        y = a * p[0, 1] + c * p[1, 1] + e * p[2, 1]
        region = (slice(t, b + 1), slice(l, r + 1))
        inside = (a >= -1e-6) & (c >= -1e-6) & (e >= -1e-6) & (y > height[region]) & (y <= top[region])
        if not inside.any():
            continue
        if used in tex:
            image = tex[used]
            u = a * uvs[0][0] + c * uvs[1][0] + e * uvs[2][0]
            v = a * uvs[0][1] + c * uvs[1][1] + e * uvs[2][1]
            rgba = image[
                (v * image.shape[0]).astype(int) % image.shape[0], (u * image.shape[1]).astype(int) % image.shape[1]
            ].astype(np.float32)
            inside &= rgba[..., 3] > 127
        else:
            rgba = np.full((*xs.shape, 4), (128, 128, 128, 255), np.float32)
        rgba[..., :3] *= 0.6 + 0.4 * up
        rgba[..., 3] = 255
        colour[region][inside] = rgba[inside]
        height[region][inside] = y[inside]
    height[np.isinf(height)] = np.nan
    return colour, height


def under(tris: list, x: float, z: float, y: float) -> float | None:
    """How far the nearest surface at (x, z) is from height y."""
    p = np.array([t[0] for t in tris])
    a, b, c = p[:, 0], p[:, 1], p[:, 2]
    with np.errstate(all='ignore'):
        area = (b[:, 2] - c[:, 2]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 2] - c[:, 2])
        i = ((b[:, 2] - c[:, 2]) * (x - c[:, 0]) + (c[:, 0] - b[:, 0]) * (z - c[:, 2])) / area
        j = ((c[:, 2] - a[:, 2]) * (x - c[:, 0]) + (a[:, 0] - c[:, 0]) * (z - c[:, 2])) / area
        off = np.abs(i * a[:, 1] + j * b[:, 1] + (1 - i - j) * c[:, 1] - y)[(i >= -1e-4) & (j >= -1e-4) & (i + j <= 1.0001)]
    return float(off.min()) if len(off) else None


def room(folder: Path, known_ids: dict[int, dict[bytes, Path]]) -> tuple[str, dict, bytes, list[str]] | None:
    """A room's name, what's in it for room-maps.json, its picture as WebP, and anything odd about it."""
    key, notes = folder.name.upper(), []
    data, d = (folder / f'{folder.name}.mnj').read_bytes(), (folder / f'{folder.name}.mdt').read_bytes()
    if len(d) < 0x100 or b'NJCM' not in data:
        return None
    info = script(d)
    # Models follow their texture list. One without is never seen in the game: in about 50 rooms, nearly all with
    # enemies about, it's the floor they can walk on; elsewhere, small odd pieces. Parts without a texture aren't either
    models: list[tuple[bool, list]] = []
    textures = None
    for m in re.finditer(rb'CDDH|GIXL|NJCM', data):
        size = struct.unpack_from('<I', data, m.end())[0]
        body = data[m.end() + 4 : m.end() + 4 + size]
        if m.group() == b'GIXL':
            textures = list(struct.unpack_from('<%dI' % struct.unpack_from('<I', body)[0], body, 4))
            continue
        if m.group() == b'NJCM':
            models.append((textures is None, []))
            triangles(body, textures or [], models[-1][1])
        textures = None
    tris: list = []
    floor: list = []
    placed = [(n, at, turn) for n, at, turn in info['models'] if n < len(models)]
    if unused := set(range(len(models))) - {n for n, _, _ in placed}:
        notes.append(f'models not placed: {sorted(unused)} of {len(models)}')
    for n, at, turn in placed:
        m = matrix(at, [t * 65536 / 360 for t in turn], (1, 1, 1), False)
        hidden_model, own = models[n]
        for corners, uvs, used in own:
            if hidden_model or used is not None:
                moved = tuple(m[:3, :3] @ c + m[:3, 3] for c in corners)
                (floor if hidden_model else tris).append((moved, uvs, used))
    # Where the player can be. An exit's height isn't one: it's where the compass points
    known = info['doors'] + [p['at'] for p in info['pickups']] + ([info['save']] if 'save' in info else [])
    if not known or not tris:
        return None
    has_floor = bool(floor) and all((off := under(floor, x, z, y)) is not None and off < 40 for x, y, z in info['doors'])
    if has_floor:
        spots = np.array([np.mean(t[0], 0) for t in floor])
        spots = np.concatenate([spots[:: len(spots) // 400 + 1], known])
        edge, margin = np.array([p for t in floor for p in t[0]] + known)[:, [0, 2]], MARGIN / 3
    else:
        spots, margin = np.array(known), MARGIN
        edge = np.array([(x, z) for x, _, z in known] + info['used'])
    edge = np.concatenate([edge, [(e['at'][0], e['at'][2]) for e in info['exits']] or edge[:1]])
    points = np.array([t[0] for t in tris]).reshape(-1, 3)[:, [0, 2]]
    lo, hi = np.maximum(edge.min(0) - margin, points.min(0)), np.minimum(edge.max(0) + margin, points.max(0))
    box = (*lo, *hi)
    wanted = {t[2] for t in tris}
    files = texture_files(folder, wanted, known_ids)
    if missing := wanted - files.keys():
        share = sum(t[2] in missing for t in tris) / len(tris)
        notes.append(f'no texture for {len(missing)} of {len(wanted)} IDs, {share:.0%} of it')
    tex = {i: dds(files[i]) for i in wanted & files.keys()}
    scale = max(hi - lo) / min(MAX_SIDE, max(MIN_SIDE, max(hi - lo) / UNITS_PER_PIXEL))
    cut = CUT.get(key, has_floor or None)
    if cut is None:
        colour, height = draw(tris, tex, box, scale / SUPER, None)
        column, row = ((spots[:, [0, 2]] - lo) / (scale / SUPER)).astype(int).T
        seen = height[row.clip(0, height.shape[0] - 1), column.clip(0, height.shape[1] - 1)]
        cut = bool(np.mean(seen > spots[:, 1] + HEADROOM) > HIDDEN)
        if cut:
            colour, _ = draw(tris, tex, box, scale / SUPER, spots)
    else:
        colour, _ = draw(tris, tex, box, scale / SUPER, spots if cut else None)
    if cut:
        notes.append('cut')
    # The check that all this is read right: the saves in save-history/ made here stand on something that's drawn
    for save in (ROOT / 'save-history').glob('*.VMS'):
        v = save.read_bytes()
        if f'{v[0xEB9]:02X}{v[0xEB8]:02X}' == key:
            x, y, z = struct.unpack_from('<3f', v, 0x2E0)
            if not (box[0] <= x <= box[2] and box[1] <= z <= box[3]):
                notes.append(f'BAD {save.name} is off the map')
            elif (off := under(tris, x, z, y)) is None or off > 25:
                notes.append(f'BAD {save.name} stands on nothing')
    width, height_px = (round(float(v)) for v in (hi - lo) / scale)
    image = Image.fromarray(colour.astype(np.uint8), 'RGBA').resize((width, height_px), Image.Resampling.BOX)
    image.save(webp := io.BytesIO(), 'WEBP', quality=80, method=6)
    percent = lambda at: [round(float(v), 1) for v in (np.array([at[0], at[2]]) - lo) / (hi - lo) * 100]
    out = {'size': [width, height_px], 'exits': [e | {'at': percent(e['at'])} for e in info['exits']]}
    out['pickups'] = [p | {'at': percent(p['at'])} for p in info['pickups']]
    if 'save' in info:
        out['save'] = percent(info['save'])
    return key, out, webp.getvalue(), notes


def main() -> None:
    args = argparse.ArgumentParser()
    args.add_argument('pc', type=Path)
    args.add_argument('rooms', nargs='*')
    args.add_argument('--out', type=Path, help='write the images here instead, and no room-maps.json')
    args.add_argument('--jobs', type=int, default=max(1, (os.cpu_count() or 2) // 2))
    a = args.parse_args()
    if a.rooms and not a.out:
        args.error('a few rooms need --out: room-maps.json is written whole')
    # Rooms with a name, so no cutscenes, and not the world map (10xx)
    rooms = [r for r in a.rooms or NAMES if not r.startswith('10')]
    images = a.out or ROOT / 'public/room-maps'
    images.mkdir(exist_ok=True)
    if not a.out:
        for old in images.glob('*.webp'):
            old.unlink()
    maps, drawn, total = {}, {}, 0
    with ProcessPoolExecutor(a.jobs) as pool:
        base = a.pc / 'content/data/afs/map'
        known: dict[int, dict[bytes, Path]] = {}
        everywhere = sorted(f for f in base.iterdir() if re.fullmatch('[0-9a-fA-F]{4}', f.name))
        for textures in pool.map(known_textures, everywhere, chunksize=8):
            for i, file, sha in textures:
                known.setdefault(i, {}).setdefault(sha, file)
        for name, got in zip(rooms, pool.map(room, [base / r.lower() for r in rooms], itertools.repeat(known))):
            if not got:
                print(name, 'nothing to draw')
                continue
            key, info, webp, notes = got
            # Some rooms have a twin for another point in the story that looks the same
            info['image'] = drawn.setdefault(hashlib.sha256(webp).digest(), key)
            if info['image'] == key:
                (images / f'{key}.webp').write_bytes(webp)
                total += len(webp)
            maps[key] = info
            print(key, info['size'], f'{len(webp) // 1024} KB', '; '.join(notes))
    print(f'{len(maps)} rooms, {len(drawn)} images, {total / 1e6:.1f} MB')
    if not a.out:
        (ROOT / 'src/room-maps.json').write_text(json.dumps(maps) + '\n')


if __name__ == '__main__':
    main()
