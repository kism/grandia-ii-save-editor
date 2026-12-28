"""Reads the PC version's room files, for extract-models.py: a room's models (.mnj), its textures (.pvl and .dds) and what its
map script (.mdt) places in it."""

import hashlib
import json
import math
import re
import struct
from pathlib import Path

import numpy as np

ROOT = Path(__file__).parent.parent
NAMES = json.loads((ROOT / 'src/room-names.json').read_text())

# Map script (.mdt) header slots, each (count, offset)
ENTRANCES, MODELS, TRIGGERS, ZONES, TEXTS, PLACED, EXITS, FIELD = 1, 3, 4, 7, 15, 19, 23, 24
LABELS = 0xD000  # the texts from here on are the names the compass shows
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
    """One NJCM model's triangles onto out: (3 corners x y z, 3 corners u v, texture ID or None, 3 normals, 3 baked
    colours or Nones, material). A material is (its colour BGRA, strip flags, adds to what's behind it, clamps)."""
    cache: dict[int, tuple] = {}  # a node can use corners an earlier one placed: (position, normal, colour)
    get = lambda at, f: struct.unpack_from('<' + f, d, at)

    def strips(at: int) -> None:
        tex, clamp, colour, adds = None, False, (255, 255, 255, 255), False
        while d[at] != 255:
            kind = d[at]
            if kind < 8:
                at += 2
            elif kind < 16:
                tex, clamp = get(at + 2, 'H')[0] & 0x1FFF, bool(d[at + 1] & 0x30)
                at += 4
            elif kind in STRIP:
                size, head = get(at + 2, 'HH')
                material = (colour, d[at + 1], adds, clamp)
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
                        points, normals, colours = zip(a[0], b[0], c[0])
                        out.append((points, (a[1], b[1], c[1]), used, normals, colours, material))
                at += 4 + 2 * size
            else:
                if 16 <= kind < 24:  # a material: how it blends, then its diffuse colour if it has one
                    adds = d[at + 1] & 7 == 1
                    if kind & 1:
                        colour = tuple(d[at + 4 : at + 8])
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
                        for i in range(n):  # the rooms only have types 41 and 42, position and normal, 42 with a colour
                            at_v = vertices + 8 + i * VERTEX[kind] * 4
                            p = get(at_v, '3f')
                            normal = m[:3, :3] @ get(at_v + 12, '3f') if kind in (41, 42) else None
                            shade = tuple(d[at_v + 24 : at_v + 28]) if kind == 42 else None
                            cache[first + i] = (m[:3, :3] @ p + m[:3, 3], normal, shade)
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
    # Not the copies for other languages (000.de.dds): the archive has one of each
    files = (folder / f'textures_{folder.name}.pvl').glob('*.dds')
    return out, sorted(f for f in files if '.' not in f.stem)


def digest(path: Path) -> bytes:
    return hashlib.sha256(path.read_bytes()).digest()


def known_textures(folder: Path) -> list[tuple[int, Path, bytes]]:
    """(ID, file, its hash) for a room whose files are one for one with its archive, as most are."""
    ids, files = archive(folder)
    return [(i, f, digest(f)) for (i, _), f in zip(ids, files)] if len(ids) == len(files) else []


# Areas (an ID's top bits) where the models' own texture IDs below this are all one less than the archives'
RENUMBERED = {0x5C: 0x5C4FFFA, 0x6C: 0x6C4FFFF}
# Rooms whose files are in another order than their archive, or whose archive is for some other version of them: which .dds
# file each ID is, from which parts of a picture its surfaces use. A guess between like ones: 5C50's three glows, and
# 6C10's 31 and 32, and 8, 9, 10, 39 and 40
BY_HAND = {
    '3c00': {0x43C00: 23, 0xA0010: 22, 0xC001F: 21}
    | {0x3C4FFFD - n: file for n, file in enumerate((0, 1, 3, 4, 14, 10, 12, 13, 15))},
    '3c02': {0x43C00: 28, 0x4F000: 16}
    | {0x3C4FFFD - n: file for n, file in enumerate((0, 1, 4, 3, 15, 19, 18, 17, 7))},
    '4c30': {0x4C4FFE9: 2},
    '5420': {0x33090: 66},  # its own isn't water: the animation's next frame
    '5c00': {0x30003: 14},
    '5c01': {0x5C4FFF5: 4, 0x5C4FFF9: 0, 0x5C4FFFA: 5, 0x5C4FFFB: 1},
    '5c30': {0x5C4FFEA: 1, 0x5C4FFEB: 2, 0x5C4FFF1: 4, 0x5C4FFF2: 0},
    '5c40': {0x5C4FFDF: 4},
    '5c50': {0x30000: 5, 0x5C4FFD6: 2, 0x5C4FFD7: 7, 0x5C4FFD8: 4, 0x5C4FFD9: 8, 0x5C4FFDA: 1, 0x5C4FFDB: 0},
    '6c10': {
        0x6C4FFFF - n: file
        for n, file in (
            {0: 22, 7: 11, 8: 21, 9: 20, 10: 19, 20: 0, 30: 6, 31: 5, 32: 7, 33: 8, 34: 16, 35: 12, 36: 14, 37: 17}
            | {38: 9, 39: 18, 40: 15, 63: 4, 76: 3, 78: 2}
        ).items()
    },
}


def texture_files(folder: Path, wanted: set[int], known: dict[int, dict[bytes, Path]]) -> dict[int, Path]:
    """The .dds each wanted texture ID is. The files are in the archive's order, but some rooms have a few it hasn't got (or
    lack some), so those are lined up by size and by the textures other rooms share. An ID the room's own archive lacks is
    taken from another room, else it's a frame of an animated texture with one frame here, the nearest ID nothing else
    uses."""
    ids, files = archive(folder)
    if len(ids) == len(files):
        pairs = list(zip(range(len(ids)), range(len(files))))
    else:
        hashes = [digest(f) for f in files]
        sizes = [struct.unpack_from('<2I', f.open('rb').read(20), 12)[::-1] for f in files]

        def fit(i: int, j: int) -> int:
            elsewhere = known.get(ids[i][0], {})
            if hashes[j] in elsewhere:
                return 5
            if len(elsewhere) == 1:  # with more, it's an ID rooms use for pictures of their own, and proves nothing
                return -3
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
    real = {i: i + (i < RENUMBERED.get(i >> 20, 0)) for i in wanted}
    out = {i: own[n] for i, n in real.items() if n in own}
    spare = own.keys() - {real[i] for i in out}
    used = {real[i] for i in out}
    for i in wanted - out.keys():
        if real[i] in known:
            out[i] = next(iter(known[real[i]].values()))
        elif near := [n for n in own if abs(n - i) < 16 and (n in spare or n in used)]:
            out[i] = own[min(near, key=lambda n: (n not in spare, abs(n - i)))]
    return out | {i: files[n] for i, n in BY_HAND.get(folder.name, {}).items() if i in wanted}


def dds(path: Path) -> np.ndarray:
    d = path.read_bytes()
    h, w = struct.unpack_from('<2I', d, 12)
    return np.frombuffer(d, np.uint8, h * w * 4, 128).reshape(h, w, 4)


def slot(d: bytes, n: int, size: int) -> list[bytes]:
    count, at = struct.unpack_from('<2I', d, n * 8)
    return [d[at + size * k : at + size * (k + 1)] for k in range(count)]


def script_texts(d: bytes) -> dict[int, int]:
    """Where each of the room's texts starts, by its number: a list of (u16 number, u16 which 8 bytes) up to an 0xFFFF."""
    at, texts = struct.unpack_from('<I', d, TEXTS * 8 + 4)[0], {}
    for k in range(at + 4, len(d) - 4, 4) if at else ():
        n, block = struct.unpack_from('<2H', d, k)
        if block == 0xFFFF:
            break
        texts[n] = at + struct.unpack_from('<I', d, at)[0] + block * 8
    return texts


def script(d: bytes) -> dict:
    """What a map script places in its room: doors in, exits, save point and pickups, and the (x, z) of more it uses."""
    out: dict = {'doors': [], 'exits': [], 'pickups': [], 'used': [], 'models': []}
    # u16 which of the .mnj's models, u8 1 if it's walked on, u8 2 if it isn't drawn (a floor that's only to walk on, or
    # something for a scene to show, often right where what it replaces is), position, rotation in degrees
    for r in slot(d, MODELS, 48):
        n, hidden, *v = struct.unpack_from('<H3xB2x6f', r)
        out['models'].append((n, v[:3], v[3:], hidden == 2))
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
    # What the compass can be set to, by number as the running game has it. Each is a little past its door, so the arrow is
    # right at the door too: by the exit there, as the room it says is at times another. One only somewhere in the room, or
    # to a room without a name, has the words the game shows instead. None are ones it leaves out
    out['compass'], texts = [], script_texts(d)
    for r in slot(d, EXITS, 24):
        _, shown, label, to = struct.unpack_from('<4H', r)
        to, at = f'{to:04X}', struct.unpack_from('<3f', r, 12)
        near = sorted((e for e in out['exits'] if math.dist(e['at'], at) < 1000), key=lambda e: math.dist(e['at'], at))
        if near and NAMES.get(to) not in [NAMES[e['to']] for e in near]:
            to = near[0]['to']
        words = re.match(rb'(?s).{0,80}?\x17\x80.(.+?)\x17\0', d[texts[LABELS + label] :]) if LABELS + label in texts else None
        name = {'name': re.sub(r'[ @\x1f]+', ' ', words[1].decode('latin1')).strip()} if words else {}
        out['compass'].append((({'to': to} if to in NAMES else name) | {'at': at}) if shown else None)
    # Which way the jewel on its ring has north, in degrees back from the map's own
    if at := struct.unpack_from('<I', d, FIELD * 8 + 4)[0]:
        out['north'] = struct.unpack_from('<f', d, at + 16)[0]
        out['wide'] = struct.unpack_from('<H', d, at)[0] > 1  # its disc shrinks from further off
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


def room_models(data: bytes) -> list[tuple[bool, list]]:
    """Every model in a room's .mnj, as (hidden, triangles). Models follow their texture list. One without is never seen in
    the game: in about 50 rooms, nearly all with enemies about, it's the floor they can walk on; elsewhere, small odd
    pieces. Parts without a texture aren't either."""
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
    return models
