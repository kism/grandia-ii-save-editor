# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy"]
# ///
"""Turn each room of Grandia II into a textured 3D model, for the /maps page: public/room-models/*.glb.gz and
src/room-models.json (what's placed in each room, in the game's own units).

uv run scripts/extract-models.py "<Grandia II Anniversary Edition folder>"              # every room
uv run scripts/extract-models.py "<Grandia II Anniversary Edition folder>" --out DIR 2000 2400    # try a few, elsewhere

Unzipped, the files are plain glTF, so anything that reads .glb opens them. Three things glTF has no word for are in a material's
"extras": "add" (its colour is added to what's behind it, as light shafts are), "env" (its texture is a reflection)
and "layer" (it lies exactly on that many others, and is in front of them).
"""

import argparse
import gzip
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
import room_files
from PIL import Image

ROOT = Path(__file__).parent.parent

# The skies outdoors, which the game has none for, as its camera looks down there: the ones behind its battles
# (fieldtex/textures_<n>), chosen by eye. Most come by day, by night, murky and dark red, in that order
SKIES = {
    room: n
    for n, rooms in {
        128: '8C00 8C70',  # woods at sunset: Nanan
        129: 'D000 D030',  # woods and mountains
        130: '4400 4410 5400 5410 5440 5800 5850 5C00 5C01 5C50',  # snowy peaks: Lumir, St. Heim and its cathedral
        134: '2C00 2C10 4C00 D800 D802',  # crags: the Inor Mountains, Mirumu, the ending
        138: '2000 2400 2410 D8F0',  # pines: Carbo, the Black Forest
        139: '2801 28F1 D020',  # the same by night: Garmia Tower
        140: '2001',
        142: '8800 8810 8820 8830',  # jungle: Ghoss
        146: '6000 6010 7C00 7C01 8051',  # green hills: Raul, Garlan
        147: '8060',
        148: '8000 8010 8020 8030 8040 8050',  # the same but murky: Grail Mountain
        150: '3000 3800 3810 3820 3C00 3C02 3C04 3C06 9000 9010 9020 9030',  # cliffs: Agear, Liligue, the Great Rift
        154: '6400 6402 6408 6800 68B0 68C0 7000 7400 7800 7820 7830 9400',  # the sea: Cyrum, Ceceile Reef
        157: 'A000',
        158: '5020',  # broken pillars in the clouds, and eyes over a red sea, as Aira's Space has
        159: '5030',
    }.items()
    for room in rooms.split()
}

USE_ALPHA, DOUBLE_SIDED, ENVIRONMENT = 8, 16, 64  # a strip's flags
ROUND_SHADOW = 0x30002  # the one picture that needs its holes without the flag: 4020's glow would lie on a black octagon
# Whole numbers, as KHR_mesh_quantization has them, for a normal or a baked colour and the texture. Not for positions: some
# paths are only 0.05 above the ground, and across a whole room those would come out at its height. Rounded, to zip well
VERTEX = np.dtype([('at', '<f4', 3), ('shade', 'u1', 4), ('uv', '<i2', 2)])
STEPS = (8, 128, 8)  # to a unit, for x, y and z


# The world maps: pictures with no model, so each is a flat one here. Its name from its banner, and the places the game's
# list has on it (slot 5 and the names after it in its script), where they're drawn on the 640 x 480 picture, by eye. Which
# drawing is which comes from where the game writes the names: a table of 8 (x, y) for each map, at 0x25A170 in
# grandia2.exe. reference/ has a screenshot of each (world-map-<room>): the names are where that table says, but for
# 1040's two, on the wrong drawings, in a save edited to get there. Of a place it enters at either end, by the way you
# came, this has the first
WORLD_SIZE, WORLD_UNIT = (640, 480), 4  # units to a pixel
EAST = {'5800': (165, 312), '6000': (328, 250), '5440': (245, 312), 'A000': (500, 305)}
WORLD = {
    '1000': ('NORTH SILESIA', {'2000': (345, 262), '2400': (330, 200), '2801': (289, 165), '2C00': (200, 330)}),
    '1004': (
        'SOUTH SILESIA',
        {'2000': (360, 65), '2C10': (210, 135), '3000': (130, 285), '3800': (415, 265), '3C00': (490, 320)},
    ),
    '1010': (
        'EAST SILESIA',
        {'4410': (130, 165), '4C00': (215, 110), '5400': (150, 250), '6400': (505, 245)} | EAST,
    ),
    '1020': ('ISLAND OF GARLAN & VICINITY', {'7C00': (310, 175), '8000': (338, 125), '7800': (250, 352)}),
    '1030': (
        'GREAT CLEFT ISLAND OF ARACHNA',
        {'8810': (215, 215), '8C00': (365, 185), '8820': (410, 250), '9000': (500, 290)},
    ),
    '1040': ('EAST SILESIA', {'7000': (505, 245)} | EAST),  # late in the story
}


def webp(rgba: np.ndarray, solid: bool) -> bytes:
    out, image = io.BytesIO(), Image.fromarray(rgba)
    if solid:
        image = image.convert('RGB')
    image.save(out, 'WEBP', quality=90, method=6)
    return out.getvalue()


def sky(rgba: np.ndarray) -> bytes:
    """One that ends in a plain colour above and below, for the viewer to go on with to straight up and down. The one below
    is dark, for a town seen from above to stand out on."""
    out = rgba[..., :3].astype(float)
    # The colour alone at the very edge, where what WebP makes of it would show as streaks, then more and more picture
    there = np.r_[np.zeros(16), np.linspace(0, 1, 40)][:, None, None]
    above, below = out[0].mean(0), out[-1].mean(0)
    for rows, plain in ((slice(0, 56), above), (slice(None, -57, -1), below * min(0.35, 45 / max(1, below.max())))):
        out[rows] = out[rows] * there + plain * (1 - there)
    return webp(np.round(out).astype(np.uint8), False)


def alpha_mode(rgba: np.ndarray | None, flags: int, adds: bool, see_through: bool) -> str:
    """Opaque, cut out (leaves, fences: drawn like the solid parts) or really blended. A picture can have holes the game
    takes no notice of on some surfaces, or all: Liligue's sand, the veins in 9830."""
    if adds or see_through:
        return 'BLEND'
    if rgba is None or not flags & USE_ALPHA or (rgba[..., 3] > 250).all():
        return 'OPAQUE'
    partly = np.mean((rgba[..., 3] > 24) & (rgba[..., 3] < 232))
    return 'BLEND' if partly > 0.15 else 'MASK'


def layers(tris: list) -> list[int]:
    """How many other models' surfaces each triangle lies exactly on top of. The game draws in order, a later one over an
    earlier one at the same height (Liligue's roofs are there twice); the viewer can't tell which is in front, and they'd
    flicker. Not within a model: windows are there by day, then by evening or night, and the first is to show."""
    a, b, c = np.array([t[1] for t in tris], dtype=float).transpose(1, 0, 2)
    part = np.array([t[0] for t in tris])
    n = np.cross(b - a, c - a)
    size = np.linalg.norm(n, axis=1, keepdims=True)
    n /= np.maximum(size, 1e-9)
    out, planes = [0] * len(tris), {}
    # The odd number keeps round heights away from where rounding could part them
    for i, plane in enumerate(np.floor(np.c_[n * 50, (n * a).sum(1) * 2] + 0.137).astype(int).tolist()):
        if size[i] > 1:
            planes.setdefault(tuple(plane), []).append(i)
    spots = np.array([[1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8], [4, 4, 1], [1, 4, 4], [4, 1, 4]], dtype=float)
    spots /= spots.sum(1, keepdims=True)
    for on in (np.array(p) for p in planes.values() if len(p) > 1):
        corners = np.stack([a[on], b[on], c[on]], 1)
        at = np.einsum('sk,tkx->tsx', spots, corners)  # places on each triangle
        side = np.cross(n[on][:, None], np.roll(corners, -1, 1) - corners)  # into it, from each of its sides
        side /= np.maximum(np.linalg.norm(side, axis=2, keepdims=True), 1e-9)
        reach = (side * corners).sum(2)
        height = (n[on] * a[on]).sum(1)
        low, high = corners.min(1) - 0.1, corners.max(1) + 0.1
        for j in range(1, len(on)):
            near = np.where((part[on[:j]] != part[on[j]]) & ((low[:j] < high[j]) & (high[:j] > low[j])).all(1))[0]
            if not len(near):
                continue
            mine = (np.einsum('sx,tkx->tsk', at[j], side[near]) > reach[near][:, None] + 0.1).all(2).any(1)
            theirs = (np.einsum('tsx,kx->tsk', at[near], side[j]) > reach[j] + 0.1).all(2).any(1)
            level = (abs(at[near] @ n[on[j]] - height[j]) < 0.02).all(1)
            under = near[(mine | theirs) & level]
            if len(under):
                out[on[j]] = 1 + max(out[k] for k in on[under])
    return out


def glb(tris: list, textures: dict[int, np.ndarray]) -> bytes:
    """tris: (which placed model, 3 corners, 3 uvs, texture ID, 3 normals, 3 colours, material), as a .glb file."""
    groups: dict[tuple, list] = {}
    whole = {i for i, rgba in textures.items() if (rgba[..., 3] == 255).all()}
    for (part, points, uvs, used, normals, colours, (colour, flags, adds, clamp)), layer in zip(tris, layers(tris)):
        flags |= USE_ALPHA * (used == ROUND_SHADOW)
        env = bool(flags & ENVIRONMENT)
        baked = not env and all(c is not None for c in colours)
        mode = alpha_mode(textures.get(used), flags, adds, colour[3] < 250)
        factor = (255, 255, 255, 255) if baked else colour
        # Solid parts merge across the room; see-through ones stay apart, for the viewer to draw the far ones first
        picture = (used, mode == 'OPAQUE' or used in whole)  # one with its holes may be needed without them too
        key = (picture, mode, baked, adds, clamp, bool(flags & DOUBLE_SIDED), env, factor, layer)
        groups.setdefault((*key, part if mode == 'BLEND' else -1), []).append((points, normals, colours, uvs))
    uv_unit = float(max(1, np.abs([t[2] for t in tris]).max())) / 32767

    binary, views, accessors, primitives, materials = bytearray(), [], [], [], {}

    def view(data: bytes, **more) -> int:
        views.append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(data)} | more)
        binary.extend(data + b'\0' * (-len(data) % 4))
        return len(views) - 1

    order = sorted(set(k[0] for k in groups if k[0][0] in textures))
    images = [{'mimeType': 'image/webp', 'bufferView': view(webp(textures[i], solid))} for i, solid in order]
    for key, group in groups.items():
        baked = key[2]
        v = np.zeros((len(group), 3), VERTEX)
        v['at'] = np.round(np.array([g[0] for g in group]) * STEPS) / STEPS
        if baked:
            v['shade'] = np.array([g[2] for g in group])[..., [2, 1, 0, 3]]
        else:
            normals = np.array([g[1] for g in group])
            normals[np.linalg.norm(normals, axis=2) < 1e-6] = (0, 1, 0)  # a few have none
            normals /= np.linalg.norm(normals, axis=2, keepdims=True)
            v['shade'][..., :3] = np.round(normals * 127).astype(np.int8).view(np.uint8)
        v['uv'] = np.round(np.array([g[3] for g in group]) / uv_unit)
        unique, index = np.unique(v.reshape(-1), return_inverse=True)
        index = index.reshape(-1, 3)
        index = index[(index[:, 0] != index[:, 1]) & (index[:, 1] != index[:, 2]) & (index[:, 0] != index[:, 2])]
        if not len(index):
            continue
        short = len(unique) < 65535
        buffer, first, n = view(unique.tobytes(), byteStride=VERTEX.itemsize, target=34962), len(accessors), len(unique)
        lo, hi = ([float(i) for i in m(unique['at'], axis=0)] for m in (np.min, np.max))
        accessors += [
            {'bufferView': buffer, 'componentType': 5126, 'count': n, 'type': 'VEC3', 'min': lo, 'max': hi},
            {'bufferView': buffer, 'byteOffset': 12, 'componentType': 5121 if baked else 5120, 'normalized': True}
            | {'count': n, 'type': 'VEC4' if baked else 'VEC3'},
            {'bufferView': buffer, 'byteOffset': 16, 'componentType': 5122, 'count': n, 'type': 'VEC2'},
            {
                'bufferView': view(index.astype('<u2' if short else '<u4').tobytes(), target=34963),
                'componentType': 5123 if short else 5125,
                'count': index.size,
                'type': 'SCALAR',
            },
        ]
        names = ('POSITION', 'COLOR_0' if baked else 'NORMAL', 'TEXCOORD_0')
        primitives.append(
            {
                'attributes': {name: first + i for i, name in enumerate(names)},
                'indices': first + 3,
                'material': materials.setdefault(key[:-1], len(materials)),
            }
        )

    def material(picture, mode, baked, adds, clamp, double, env, factor, layer) -> dict:
        out: dict = {'pbrMetallicRoughness': {'metallicFactor': 0}, 'alphaMode': mode}
        if picture in order:
            scale = {'KHR_texture_transform': {'scale': [uv_unit, uv_unit]}}
            out['pbrMetallicRoughness']['baseColorTexture'] = {'index': order.index(picture) * 2 + clamp, 'extensions': scale}
        if factor != (255, 255, 255, 255):
            blue, green, red, alpha = (round(c / 255, 4) for c in factor)
            out['pbrMetallicRoughness']['baseColorFactor'] = [red, green, blue, alpha]
        if baked:  # its colours have the light in them
            out['extensions'] = {'KHR_materials_unlit': {}}
        if double:
            out['doubleSided'] = True
        if extras := {k: v for k, v in (('add', adds), ('env', env), ('layer', layer)) if v}:
            out['extras'] = extras
        return out

    needed = ['EXT_texture_webp', 'KHR_mesh_quantization', 'KHR_texture_transform']
    head = {
        'asset': {'version': '2.0', 'generator': 'grandia-ii-save-editor extract-models.py'},
        'extensionsUsed': [*needed, 'KHR_materials_unlit'],
        'extensionsRequired': needed,
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0}],
        'meshes': [{'primitives': primitives}],
        'materials': [material(*k) for k in materials],
        'samplers': [{'wrapS': w, 'wrapT': w, 'magFilter': 9729, 'minFilter': 9987} for w in (10497, 33071)],
        'textures': [{'sampler': s, 'extensions': {'EXT_texture_webp': {'source': i}}} for i in range(len(images)) for s in (0, 1)],
        'images': images,
        'accessors': accessors,
        'bufferViews': views,
        'buffers': [{'byteLength': len(binary)}],
    }
    text = json.dumps(head, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    size = 12 + 8 + len(text) + 8 + len(binary)
    return b''.join(
        [struct.pack('<4sIIII', b'glTF', 2, size, len(text), 0x4E4F534A), text, struct.pack('<II', len(binary), 0x004E4942), binary]
    )


def compass(pc: Path, out: Path) -> None:
    """The field screen's compass, from the sheet its parts are on, put together as a screenshot of the PC version has it: the
    rim with its eight beads never moves, the green disc shrinks as the place gets near, the ring turns to keep its jewel to the north, and the arrow
    points the way. A bead is blue for each place it can point to, and yellow for the one it does. And the frame of the box
    its name shows in, from its 32px tiles: a corner, what goes on from it each way, and the bars between."""
    sheet = Image.fromarray(room_files.dds(pc / 'content/data/afs/f_wintex/f_radar.dds'))
    bead = lambda n: sheet.crop((129 + 16 * n, 391, 143 + 16 * n, 405))
    still = Image.new('RGBA', (208, 208))
    still.alpha_composite(sheet.crop((180, 156, 388, 364)))
    for n in range(8):
        turn = math.radians(22.5 + 45 * n)
        still.alpha_composite(bead(4), (round(97 + 95 * math.sin(turn)), round(97 - 95 * math.cos(turn))))
    still.save(out / 'compass.png')
    sheet.crop((33, 213, 147, 327)).save(out / 'compass-disc.png')
    sheet.crop((4, 4, 176, 176)).save(out / 'compass-ring.png')
    sheet.crop((181, 7, 243, 123)).save(out / 'compass-arrow.png')
    bead(0).save(out / 'compass-to.png')
    bead(3).save(out / 'compass-at.png')
    tiles = Image.fromarray(room_files.dds(pc / 'content/data/afs/f_wintex/f_window.dds'))
    # Each tile's column and row in the sheet, and in the frame: 5 by 5, less 10px of nothing around it
    frame = Image.new('RGBA', (160, 160))
    top = [((1, 4), (0, 0)), ((0, 5), (1, 0)), ((5, 4), (2, 0)), ((2, 5), (3, 0)), ((2, 4), (4, 0)), ((1, 5), (0, 1)), ((3, 5), (4, 1))]
    low = [((3, 4), (0, 4)), ((4, 5), (1, 4)), ((6, 4), (2, 4)), ((6, 5), (3, 4)), ((4, 4), (4, 4)), ((5, 5), (0, 3)), ((7, 5), (4, 3))]
    for (x, y), (to_x, to_y) in [*top, *low, ((7, 4), (0, 2)), ((8, 4), (4, 2))]:
        frame.paste(tiles.crop((x * 32, y * 32, x * 32 + 32, y * 32 + 32)), (to_x * 32, to_y * 32))
    frame.crop((10, 10, 150, 150)).save(out / 'compass-frame.png')


def world_map(folder: Path) -> tuple[str, dict, bytes, list[str]]:
    (w, h), (name, places) = WORLD_SIZE, WORLD[folder.name]
    # The picture is the file's top left corner
    picture = room_files.dds(folder / f'textures_{folder.name}.pvl/000.dds')[:h, :w]
    at = lambda x, y: [(x - w / 2) * WORLD_UNIT, 0, (y - h / 2) * WORLD_UNIT]
    a, b, c, d = (((at(x * w, y * h)), (x, y)) for x, y in ((0, 0), (0, 1), (1, 0), (1, 1)))
    white = (255, 255, 255, 255)
    tris = [
        (0, [p for p, _ in t], [uv for _, uv in t], 0, [(0, 1, 0)] * 3, [white] * 3, (white, DOUBLE_SIDED, False, True))
        for t in ((a, b, c), (c, b, d))
    ]
    exits = [{'to': to, 'at': at(*spot)} for to, spot in places.items()]
    # Looked at from straight above, far enough for the viewer's windows not to cover any place
    out = {'name': f'WORLD MAP, {name}', 'exits': exits, 'pickups': [], 'view': [0, 0, 0, w / 2 * WORLD_UNIT, round(-math.pi / 2, 4)]}
    return folder.name, out, gzip.compress(glb(tris, {0: picture}), 9, mtime=0), ['a world map']


def room(folder: Path, known_ids: dict) -> tuple[str, dict, bytes, list[str]] | None:
    if folder.name in WORLD:
        return world_map(folder)
    key, notes = folder.name.upper(), []
    data, d = (folder / f'{folder.name}.mnj').read_bytes(), (folder / f'{folder.name}.mdt').read_bytes()
    if len(d) < 0x100 or b'NJCM' not in data:
        return None
    info, models, tris = room_files.script(d), room_files.room_models(data), []
    all_hidden = all(hidden for *_, hidden in info['models'])  # 5C01, which a scene shows whole
    for part, (n, at, turn, hidden) in enumerate(info['models']):
        if n >= len(models) or models[n][0] or (hidden and not all_hidden):
            continue
        m = room_files.matrix(at, [t * 65536 / 360 for t in turn], (1, 1, 1), False)
        for points, uvs, used, normals, colours, material in models[n][1]:
            if used is not None:
                moved = [m[:3, :3] @ p + m[:3, 3] for p in points]
                tris.append((part, moved, uvs, used, [m[:3, :3] @ v for v in normals], colours, material))
    if not tris:
        return None
    wanted = {t[3] for t in tris}
    files = room_files.texture_files(folder, wanted, known_ids)
    if missing := wanted - files.keys():
        notes.append(f'no texture for {len(missing)} of {len(wanted)} IDs')
    textures = {i: room_files.dds(files[i]) for i in wanted & files.keys()}
    place = lambda at: [round(float(v), 1) for v in at]
    out = {'doors': [place(p) for p in info['doors']], 'exits': [e | {'at': place(e['at'])} for e in info['exits']]}
    out['pickups'] = [p | {'at': place(p['at'])} for p in info['pickups']]
    if info['compass']:
        out['compass'] = [c and c | {'at': place(c['at'])} for c in info['compass']]
    if info.get('north'):
        out['north'] = info['north']
    if info.get('wide'):
        out['wide'] = True
    if key in SKIES:
        out['sky'] = SKIES[key]
    if 'save' in info:
        out['save'] = place(info['save'])
    # Where to look at first: what the room uses, or all of it if that's next to nothing, as (middle, how far it reaches)
    spots = np.array([*out['doors'], *(e['at'] for e in out['exits']), *(p['at'] for p in out['pickups'])] or [[0, 0, 0]])
    spots = np.concatenate([spots, [out['save']]]) if 'save' in out else spots
    points = np.array([t[1] for t in tris]).reshape(-1, 3)
    flat = np.concatenate([spots[:, [0, 2]], np.array(info['used']).reshape(-1, 2)])
    lo, hi = np.maximum(flat.min(0), points.min(0)[[0, 2]]), np.minimum(flat.max(0), points.max(0)[[0, 2]])
    if max(hi - lo) < 600:
        near = points[(np.abs(points[:, [0, 2]] - flat.mean(0)) < 1000).all(1)]
        near = near if len(near) else points
        lo, hi = near.min(0)[[0, 2]], near.max(0)[[0, 2]]
    middle = (lo + hi) / 2
    out['view'] = place([middle[0], float(np.median(spots[:, 1])), middle[1], max(hi - lo) / 2])
    return key, out, gzip.compress(glb(tris, textures), 9, mtime=0), [f'{len(tris)} triangles', *notes]


def main() -> None:
    args = argparse.ArgumentParser()
    args.add_argument('pc', type=Path)
    args.add_argument('rooms', nargs='*')
    args.add_argument('--out', type=Path, help='write the models here instead, and no room-models.json')
    args.add_argument('--jobs', type=int, default=max(1, (os.cpu_count() or 2) // 2))
    a = args.parse_args()
    if a.rooms and not a.out:
        args.error('a few rooms need --out: room-models.json is written whole')
    rooms = a.rooms or list(room_files.NAMES)
    models = a.out or ROOT / 'public/room-models'
    models.mkdir(exist_ok=True, parents=True)
    if not a.out:
        for old in models.glob('*.glb.gz'):
            old.unlink()
    found, written, total = {}, {}, 0
    with ProcessPoolExecutor(a.jobs) as pool:
        base = a.pc / 'content/data/afs/map'
        known: dict[int, dict[bytes, Path]] = {}
        everywhere = sorted(f for f in base.iterdir() if re.fullmatch('[0-9a-fA-F]{4}', f.name))
        for textures in pool.map(room_files.known_textures, everywhere, chunksize=8):
            for i, file, sha in textures:
                known.setdefault(i, {}).setdefault(sha, file)
        for name, got in zip(rooms, pool.map(room, [base / r.lower() for r in rooms], itertools.repeat(known))):
            if not got:
                print(name, 'nothing to show')
                continue
            key, info, model, notes = got
            # Some rooms have a twin for another point in the story that looks the same
            info['model'] = written.setdefault(hashlib.sha256(model).digest(), key)
            if info['model'] == key:
                (models / f'{key}.glb.gz').write_bytes(model)
                total += len(model)
            found[key] = info | {'size': len(model)}
            print(key, f'{len(model) // 1024} KB', '; '.join(notes))
    print(f'{len(found)} rooms, {len(written)} models, {total / 1e6:.1f} MB')
    if not a.out:
        skies = ROOT / 'public/skies'
        skies.mkdir(exist_ok=True)
        for old in skies.glob('*.webp'):
            old.unlink()
        for n in set(SKIES.values()):
            picture = a.pc / f'content/data/afs/fieldtex/textures_{n}/000.dds'
            (skies / f'{n}.webp').write_bytes(sky(room_files.dds(picture)))
        compass(a.pc, ROOT / 'public/ui')
        (ROOT / 'src/room-models.json').write_text(json.dumps(found) + '\n')


if __name__ == '__main__':
    main()
