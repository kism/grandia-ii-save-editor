# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "fonttools", "brotli"]
# ///
"""Pull UI art out of a Grandia II (USA) Dreamcast bin/cue dump into public/ui/.

uv run scripts/extract-assets.py "dump/Grandia II (USA)"            # writes public/ui/
uv run scripts/extract-assets.py "dump/Grandia II (USA)" "dump/Grandia II Anniversary Edition"  # also room names
uv run scripts/extract-assets.py "dump/Grandia II (USA)" --all OUT  # every /WINDOW texture as PNG, to pick from
"""

import json
import re
import struct
import sys
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from PIL import Image

RAW, DATA = 2352, 2048
HD_START = 45000  # first LBA of the GD-ROM high-density area (track 3)


class Disc:
    def __init__(self, folder: Path):
        bins = sorted(folder.glob('*(Track *).bin'), key=lambda p: int(p.stem.rsplit(' ', 1)[1].rstrip(')')))
        # Tracks 3..N follow each other back to back from LBA 45000, each file starting at its INDEX 00.
        self.tracks, lba = [], HD_START
        for p in bins[2:]:
            self.tracks.append((lba, p.open('rb')))
            lba += p.stat().st_size // RAW

    def sector(self, lba: int) -> bytes:
        start, f = max(t for t in self.tracks if t[0] <= lba)
        f.seek((lba - start) * RAW + 16)
        return f.read(DATA)

    def read(self, lba: int, size: int) -> bytes:
        return b''.join(self.sector(lba + i) for i in range(-(-size // DATA)))[:size]

    def ls(self, lba: int, size: int) -> dict[str, tuple[int, int, bool]]:
        d, i, out = self.read(lba, size), 0, {}
        while i < len(d):
            if d[i] == 0:  # records never cross a sector; zero padding up to the next one
                i = (i // DATA + 1) * DATA
                continue
            name = d[i + 33 : i + 33 + d[i + 32]].decode('latin1').split(';')[0]
            ext, sz = struct.unpack_from('<I', d, i + 2)[0], struct.unpack_from('<I', d, i + 10)[0]
            if name not in ('\0', '\1'):
                out[name] = (ext, sz, bool(d[i + 25] & 2))
            i += d[i]
        return out

    def file(self, path: str) -> bytes:
        root = self.sector(HD_START + 16)[156:190]
        ext, sz = struct.unpack_from('<I', root, 2)[0], struct.unpack_from('<I', root, 10)[0]
        for part in path.strip('/').split('/'):
            ext, sz, _ = self.ls(ext, sz)[part]
        return self.read(ext, sz)


def afs(data: bytes) -> list[bytes]:
    assert data[:4] == b'AFS\0'
    n = struct.unpack_from('<I', data, 4)[0]
    return [data[o : o + s] for o, s in (struct.unpack_from('<II', data, 8 + 8 * k) for k in range(n))]


def untwiddle(w: int, h: int) -> list[int]:
    """Twiddled (Morton, y in the low bit) index for each x,y in row order. Non-square: square blocks side by side."""
    side = min(w, h)

    def morton(x: int, y: int) -> int:
        r, bit = 0, 0
        while (1 << bit) < side:
            r |= ((y >> bit) & 1) << (2 * bit) | ((x >> bit) & 1) << (2 * bit + 1)
            bit += 1
        return r

    return [((x // side) + (y // side)) * side * side + morton(x % side, y % side) for y in range(h) for x in range(w)]


def color(fmt: int, v: int) -> tuple[int, int, int, int]:
    if fmt == 0:  # ARGB1555
        return ((v >> 10 & 31) * 255 // 31, (v >> 5 & 31) * 255 // 31, (v & 31) * 255 // 31, 255 if v >> 15 else 0)
    if fmt == 1:  # RGB565
        return ((v >> 11) * 255 // 31, (v >> 5 & 63) * 255 // 63, (v & 31) * 255 // 31, 255)
    if fmt == 2:  # ARGB4444
        return ((v >> 8 & 15) * 17, (v >> 4 & 15) * 17, (v & 15) * 17, (v >> 12) * 17)
    raise ValueError(f'pixel format {fmt}')


def palette(pvpl: bytes) -> list[tuple[int, int, int, int]]:
    fmt, n = pvpl[8], struct.unpack_from('<H', pvpl, 14)[0]
    if fmt == 6:  # ARGB8888, stored B G R A
        return [(b[2], b[1], b[0], b[3]) for b in (pvpl[16 + 4 * i : 20 + 4 * i] for i in range(n))]
    return [color(fmt, struct.unpack_from('<H', pvpl, 16 + 2 * i)[0]) for i in range(n)]


def pvr(chunk: bytes, pal: list | None) -> Image.Image:
    """chunk starts at 'PVRT'. Mipmapped formats keep the full-size level last, others first and may be padded."""
    size, pix, fmt, w, h = struct.unpack_from('<I2B2xHH', chunk, 4)
    body = chunk[16 : 8 + size]
    if fmt in (3, 4):
        book, body = struct.unpack_from('<1024H', body), body[2048:]

    def level(n: int) -> bytes:
        # Mipmapped VQ can be padded after its full-size level, so count past the smaller ones instead: one index byte
        # per 2x2 block from 2x2 up, after a single byte for the 1x1 (the menu background, F_WINTEX entry 6)
        if fmt == 4:
            at = 1 + sum((w // 2 >> k) ** 2 for k in range(1, w.bit_length() - 1))
            return body[at : at + n]
        return body[len(body) - n :] if fmt in (2, 6, 8) else body[:n]

    tw = untwiddle(w, h)
    if fmt in (1, 2, 0xD):  # twiddled 16 bit
        px = struct.unpack_from(f'<{w * h}H', level(2 * w * h))
        out = [color(pix, px[i]) for i in tw]
    elif fmt in (5, 6, 7, 8):  # 4bpp / 8bpp palette indices, twiddled
        if pal is None:
            raise ValueError('needs a palette')
        if fmt in (7, 8):
            idx = level(w * h)
        else:
            raw = level(w * h // 2)
            idx = [raw[i // 2] >> (4 * (i & 1)) & 15 for i in range(w * h)]
        out = [pal[idx[i]] for i in tw]
    elif fmt in (3, 4):  # VQ: 256 codebook entries of 2x2 texels, then twiddled indices at half size
        idx = level(w * h // 4)
        half = untwiddle(w // 2, h // 2)
        out = [
            color(pix, book[4 * idx[half[(y // 2) * (w // 2) + x // 2]] + (x & 1) * 2 + (y & 1)])
            for y in range(h)
            for x in range(w)
        ]
    else:
        raise ValueError(f'data format {fmt:#x}')
    img = Image.new('RGBA', (w, h))
    img.putdata(out)
    return img


def chunks(data: bytes, magic: bytes) -> list[int]:
    out, i = [], data.find(magic)
    while i >= 0:
        out.append(i)
        i = data.find(magic, i + 4)
    return out


def dump(disc: Disc, path: str, out: Path) -> None:
    entries = afs(disc.file(path))
    pals = [palette(e) for e in entries if e[:4] == b'PVPL']
    stem = Path(path).stem.lower()
    for k, e in enumerate(entries):
        own = chunks(e, b'PVPL')
        pal = palette(e[own[0] :]) if own else pals[0] if pals else None
        for n, at in enumerate(chunks(e, b'PVRT')):
            try:
                pvr(e[at:], pal).save(out / f'{stem}-{k:02}-{n:02}.png')
            except (ValueError, struct.error) as err:
                print(f'{stem} {k} {n}: {err}', file=sys.stderr)


# The outer edge of each corner, as the menus round it: how far in from the frame's side each of its first rows starts
# (row 0 is the outline's), measured off the game's status window. The same down the side, as it's symmetric
ROUND = [10, 8, 6, 5, 5, 3, 2, 1, 1, 1]


def frame(top: Image.Image, left: Image.Image, bottom: Image.Image, right: Image.Image) -> Image.Image:
    """9-slice for CSS border-image, slice 24, as the game draws its menu windows: a 12px tube 6px in from each edge,
    lit on the top and left (their own tiles) and dark on the bottom and right, meeting at each corner on a 45-degree
    mitre, the outside rounded (ROUND). The game draws each tile a pixel wider than it is, one stripe doubled, and its
    innermost (black) stripe then sits under the window's fill, so the inside edge is the dark purple one."""

    # Each side's stripes from the outside in, as the screen shows them (12 of the tile's: one doubled, the last gone)
    def stripes(tile: Image.Image, horizontal: bool, outside_last: bool, doubled: int) -> list:
        px = [tile.getpixel((0, i) if horizontal else (i, 0)) for i in range(12)]
        if outside_last:
            px.reverse()
        return px[: doubled + 1] + px[doubled:11]

    sides = {
        'top': stripes(top, True, False, 3),
        'left': stripes(left, False, False, 3),
        'bottom': stripes(bottom, True, True, 4),
        'right': stripes(right, False, True, 4),
    }
    inset = lambda d: ROUND[d] if d < len(ROUND) else 0
    img = Image.new('RGBA', (64, 64))
    for y in range(64):
        for x in range(64):
            a, b = min(x, 63 - x) - 6, min(y, 63 - y) - 6  # in from the tube's outer edge, across and down
            if a < 0 or b < 0 or (a >= 12 and b >= 12) or a < inset(b):
                continue
            horizontal = b < a or (a == b and y < 32)
            side = ('top' if y < 32 else 'bottom') if horizontal else ('left' if x < 32 else 'right')
            # The rounded outside keeps its outline: the first pixel in from it, either way
            t = 0 if a - 1 < inset(b) or b - 1 < inset(a) else (b if horizontal else a)
            img.putpixel((x, y), sides[side][min(t, 11)])
    return img


Rows = list[list[int]]
SIZE = 24  # the game font's cell, and its pixel size
ATLAS_WIDTH = 1024  # an atlas wraps into rows: one strip of Japanese would pass browsers' 32767px canvas limit


def glyph_rows(glyphs: bytes, i: int) -> Rows:
    """Glyph i of a 24x24 1bpp font (72 bytes each), as rows of 0/1."""
    g = glyphs[72 * i : 72 * i + 72]
    return [[g[3 * y + x // 8] >> (7 - x % 8) & 1 for x in range(SIZE)] for y in range(SIZE)]


def ascii_glyphs(glyphs: bytes, codes: bytes) -> dict[str, Rows]:
    """The printable ASCII of a game font: glyph i has the 2-byte code codes[2i:2i+2], and 0x20 XX is ASCII XX."""
    bits = {}
    for i in range(len(codes) // 2):
        hi, lo = codes[2 * i], codes[2 * i + 1]
        if hi == 0x20 and 0x20 <= lo < 0x7F:
            bits['\u00a5' if lo == 0x5C else chr(lo)] = glyph_rows(glyphs, i)  # its backslash slot draws a yen sign
    return bits


# The PC's French and German font (title_data/gr2f24m.frde.dat) is the English one with these glyphs, from 235 on,
# redrawn as accented letters and punctuation (read off the glyphs by eye; the slots' codes are unrelated)
FRDE = 'ÀÂÄÇÈÉÊÎÏÔÖÙÛÜßàâäçèéêëîïôöùûüŒœ–„…'


def accented_glyphs(pc: Path) -> dict[str, Rows]:
    glyphs = (pc / 'content' / 'data' / 'afs' / 'title_data' / 'gr2f24m.frde.dat').read_bytes()
    return {ch: glyph_rows(glyphs, 235 + i) for i, ch in enumerate(FRDE)}


def japanese_glyphs(pc: Path) -> dict[str, Rows]:
    """The PC's Japanese font (title_data/gr2f24m.ja.dat, the Japan disc's too): glyph i has the little-endian Shift-JIS
    code at zfont.ja.dat[2i], so each is a Unicode character. Not ASCII, which stays the English font's."""
    td = pc / 'content' / 'data' / 'afs' / 'title_data'
    glyphs, codes, bits = (td / 'gr2f24m.ja.dat').read_bytes(), (td / 'zfont.ja.dat').read_bytes(), {}
    for i in range(len(codes) // 2):
        code = struct.unpack_from('<H', codes, 2 * i)[0]
        try:
            ch = bytes([code >> 8, code & 0xFF]).decode('shift_jis')
        except UnicodeDecodeError:
            continue
        if len(ch) == 1 and ord(ch) > 0x7F and ch not in bits:
            bits[ch] = glyph_rows(glyphs, i)
    return bits


def font(bits: dict[str, Rows], base: int, out: Path, woff: str, atlas_name: str, fixed: bool = False) -> None:
    """Writes the glyphs as a WOFF (woff) and, for src/bitmapText.ts, an atlas (atlas_name.png/.json): white glyphs in
    rows up to ATLAS_WIDTH wide plus {ascent, descent, glyphs: {code: [x, y, width, height, left, ascent, advance]}} in
    font pixels, laid out exactly like the WOFF so the overlay lands on the browser's layout of it. Proportional glyphs
    are trimmed to their ink plus 1px each side; fixed ones (Japanese) keep their full cell, as the game spaces them.
    base is the baseline row, the same for every font so they share line metrics. The no-break space and curly
    apostrophes reuse the space and ' glyphs.
    ponytail: pixel-square outlines, so the WOFF only looks right at multiples of 24px."""
    size = SIZE
    for alias, ch in (('\u00a0', ' '), ('\u2019', "'"), ('\u2018', "'")):
        if ch in bits:
            bits.setdefault(alias, bits[ch])
    px = 100
    order, cmap, outlines, metrics = ['.notdef'], {}, {}, {}
    strip, atlas = Image.new('RGBA', (ATLAS_WIDTH, -(-len(bits) * (size + 1) // ATLAS_WIDTH + 1) * (size + 1))), {}
    ax = ay = 0
    for ch, rows in bits.items():
        name = f'u{ord(ch):04X}'
        ink = [x for row in rows for x in range(size) if row[x]]
        # Proportional glyphs sit centred in fixed cells: trim to the ink plus 1px each side
        dx = 0 if fixed else min(ink, default=1) - 1
        pen = TTGlyphPen(None)
        for y, row in enumerate(rows):
            x = 0
            while x < size:  # one rectangle per horizontal run of lit pixels
                if not row[x]:
                    x += 1
                    continue
                x0 = x
                while x < size and row[x]:
                    x += 1
                top, left, right = (base - y) * px, (x0 - dx) * px, (x - dx) * px
                pen.moveTo((left, top))
                for pt in ((right, top), (right, top - px), (left, top - px)):
                    pen.lineTo(pt)
                pen.closePath()
        order.append(name)
        cmap[ord(ch)] = name
        outlines[name] = pen.glyph()
        advance = size if fixed else max(ink) - dx + 2 if ink else size // 3
        # The left side bearing must be where the ink starts (1px when trimmed): FreeType places outlines by it, so a
        # wrong one shifts the WOFF's glyphs off the atlas's, which shows as a twitch while scrolling swaps them
        metrics[name] = (advance * px, (min(ink) - dx) * px if ink else 0)
        ys = [y for y, row in enumerate(rows) if any(row)]
        if ink:
            x0, x1, y0, y1 = min(ink), max(ink) + 1, ys[0], ys[-1] + 1
            if ax + x1 - x0 > ATLAS_WIDTH:
                ax, ay = 0, ay + size + 1
            for y in range(y0, y1):
                for x in range(x0, x1):
                    if rows[y][x]:
                        strip.putpixel((ax + x - x0, ay + y - y0), (255, 255, 255, 255))
            atlas[ord(ch)] = [ax, ay, x1 - x0, y1 - y0, x0 - dx, base - y0, advance]
            ax += x1 - x0 + 1
        else:
            atlas[ord(ch)] = [0, 0, 0, 0, 0, 0, advance]
    outlines['.notdef'], metrics['.notdef'] = TTGlyphPen(None).glyph(), (size // 2 * px, 0)
    fb = FontBuilder(size * px, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(outlines)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=base * px, descent=(base - size) * px)
    fb.setupNameTable({'familyName': 'Grandia', 'styleName': 'Regular'})
    fb.setupOS2(
        sTypoAscender=base * px,
        sTypoDescender=(base - size) * px,
        usWinAscent=base * px,
        usWinDescent=(size - base) * px,
    )
    fb.setupPost()
    fb.font.flavor = 'woff2'
    fb.save(str(out / woff))
    strip.crop((0, 0, ATLAS_WIDTH if ay else ax, ay + size)).save(out / f'{atlas_name}.png')
    meta = {'ascent': base, 'descent': size - base, 'glyphs': {str(k): v for k, v in atlas.items()}}
    (out / f'{atlas_name}.json').write_text(json.dumps(meta, separators=(',', ':')))


def save_icon(entry: bytes) -> Image.Image:
    """A VMS-style icon as /WINDOW/SAVEICON.AFS stores it: 16 ARGB4444 palette entries, then 32x32 at 4bpp, the high
    nibble being the left pixel. The game copies one into each save's header (save.ts icon() reads that copy)."""
    pal = [color(2, v) for v in struct.unpack_from('<16H', entry)]
    img = Image.new('RGBA', (32, 32))
    img.putdata([pal[b >> 4 if i % 2 == 0 else b & 15] for b in entry[32:544] for i in range(2)])
    return img


# Each character's portrait in /WINDOW/F_FACE_G.AFS: (entry, PVRT chunk). The entries are party lineups, two faces
# per member; entry 0 is from before Tio joins (Ryudo again in her slot, 8), so hers comes from entry 3, and King Roan's,
# in Roan's slot once he's back, from entry 16
FACES = {
    'ryudo': (0, 0),
    'elena': (0, 2),
    'millenia': (0, 4),
    'roan': (0, 6),
    'tio': (3, 8),
    'mareg': (0, 10),
    'king-roan': (16, 6),
}


ITEM_TABLE = 7  # /WINDOW/XLS_DATA.AFS entry holding the item table
ITEM_SAVE = 0xAB4  # save offset of the table's record 0: each item's count sits at ITEM_SAVE + its record number
ITEM_LAST = 0xDD2  # the table's last item; other data follows
ITEM_ICONS = 10  # /WINDOW/F_WINTEX.AFS entry whose top left holds the menu's item icons: 26px cells, 9 to a row


def items(disc: Disc) -> dict[str, dict]:
    """The item table: 80-byte records of an 18-byte right-aligned name, a 40-byte description ('|' is a line break),
    6 bytes: the item type, then icon numbers (the last the item's own, see ITEM_ICONS), then price, a stats pointer
    and ids. Keyed by save offset, for src/items.json. A character's equipment slots hold record numbers."""
    table = afs(disc.file('/WINDOW/XLS_DATA.AFS'))[ITEM_TABLE]
    out = {}
    for offset in range(ITEM_SAVE + 1, ITEM_LAST + 1):
        r = table[(offset - ITEM_SAVE) * 80 :][:80]
        text = lambda b: b.replace(b'\0', b' ').decode('latin1').strip()
        name, desc = text(r[:18]), re.sub(r'\s*\|\s*', ' ', text(r[18:58]))
        if name.isascii() and name.isprintable() and name:  # skips the one junk record (0xAC2)
            item = {'name': name, 'description': desc, 'type': r[58], 'icon': r[62]}
            # Equipment (types 4-9) points (offset into this file, at 68) to a 28-byte stats record whose first byte
            # is who can equip it: bit n for the save's character n (Ryudo 1 ... King Roan 64)
            stats = struct.unpack_from('<I', r, 68)[0]
            if 4 <= r[58] <= 9 and stats != 0xFFFFFFFF:
                item['equip'] = table[stats]
            out[f'0x{offset:x}'] = item
    return out


MAGIC_TABLE = 4  # /WINDOW/XLS_DATA.AFS entry holding magic and special moves
SKILL_TABLE = 6  # and the one holding skills


def magic(disc: Disc) -> dict[str, dict]:
    """Magic (records 1-40) and special moves (61-101: six records per character from 61, in the save's character
    order), for src/magic.json: 108-byte records of an id, a byte, an 18-byte right-aligned name, stats, and a 40-byte
    description at +68. Keyed by record number, which is what a Mana Egg's spell slots and a character's move slots
    hold."""
    return named_records(afs(disc.file('/WINDOW/XLS_DATA.AFS'))[MAGIC_TABLE], 108, 2, 68)


def skills(disc: Disc) -> dict[str, dict]:
    """Skills, for src/skills.json: 104-byte records of an 18-byte right-aligned name, stats, and a 40-byte description
    at +64. Keyed by record number, which is what a skill book's slots hold."""
    return named_records(afs(disc.file('/WINDOW/XLS_DATA.AFS'))[SKILL_TABLE], 104, 0, 64)


def starting_abilities(disc: Disc) -> dict[str, list[list[int]]]:
    """What a new game puts in every ability slot, for src/abilities.json: XLS_DATA entries 3 (moves: 24 bytes a
    character, CHARACTERS order), 2 (Mana Egg magic: 72 bytes an egg) and 5 (skill books: 24 bytes a book), each the
    save's own layout of 4-byte slots (ability, level, unlock, ?), from row 1. The game only ever raises levels, so a
    slot's ability is fixed."""
    e = afs(disc.file('/WINDOW/XLS_DATA.AFS'))
    rows = lambda table, size, count: [list(table[size * i : size * (i + 1)]) for i in range(1, count + 1)]
    return {'moves': rows(e[3], 24, 7), 'magic': rows(e[2], 72, 10), 'skills': rows(e[5], 24, 9)}


def level_gains(disc: Disc) -> list[list[list[int]]]:
    """What each level gives each character, for src/level-gains.json: XLS_DATA entry 1 (TB_LVUP.BIN), 99 24-byte rows a
    character, CHARACTERS order: total exp (u32), then as u16s what the level adds to max HP, MP and SP and the six
    stats, in the save's order (level 1's row is what they start with), and to skill slots (left out here)."""
    table = afs(disc.file('/WINDOW/XLS_DATA.AFS'))[1]
    return [[list(struct.unpack_from('<9H', table, 24 * (99 * c + n) + 4)) for n in range(99)] for c in range(7)]


def named_records(table: bytes, size: int, name: int, description: int) -> dict[str, dict]:
    """The named records of an XLS_DATA table: name (18 bytes) and description (40 bytes), space or null padded."""
    text = lambda b: re.sub(r'\s{2,}', '  ', b.replace(b'\0', b' ').decode('latin1')).strip()
    out = {}
    for i in range(len(table) // size):
        r = table[i * size : (i + 1) * size]
        if n := text(r[name : name + 18]):
            out[str(i)] = {'name': n, 'description': text(r[description : description + 40])}
    return out


def maps(disc: Disc) -> dict[str, list[int]]:
    """Every room in every area, for src/maps.json: /MAP holds one AREA ROOM.AFS per map, both bytes in hex, as the
    save stores them (area at 0xEB9, room at 0xEB8)."""
    root = disc.sector(HD_START + 16)[156:190]
    top = disc.ls(struct.unpack_from('<I', root, 2)[0], struct.unpack_from('<I', root, 10)[0])
    out: dict[str, list[int]] = {}
    for name in sorted(disc.ls(*top['MAP'][:2])):
        if re.fullmatch(r'[0-9A-F]{4}\.AFS', name):
            out.setdefault(f'0x{int(name[:2], 16):x}', []).append(int(name[2:4], 16))
    return out


def room_names(pc: Path) -> dict[str, str]:
    """Each room's location name, for src/room-names.json, from the PC (Anniversary Edition) install: its maps are
    uncompressed (data/afs/map/AARR/AARR.mdt), where the Dreamcast's are compressed. A map's script names the map
    first, as \\x17\\x80 ?? 20|21 NAME \\x17\\x00\\x02, then its exits ("to ...", BACK, FORWARD); item messages end
    \\x17\\x00\\x0b instead. That name is what the game writes as the save point name. Area 0x10 is the world map,
    whose script lists every town. A few cutscene rooms have no name."""
    out = {}
    for mdt in sorted((pc / 'data' / 'afs' / 'map').glob('*/*.mdt')):
        key = mdt.stem.upper()
        if not re.fullmatch(r'[0-9A-F]{4}', key):
            continue
        if key.startswith('10'):
            out[key] = 'WORLD MAP'
            continue
        for m in re.finditer(rb'\x17\x80.[\x20\x21]([\x20-\x7e]{2,40}?)\x17\x00\x02', mdt.read_bytes(), re.S):
            name = m.group(1).decode()
            # A message can come first, also ending 02: '"Poff Nut" acquired.' in Agear, St. Heim and Cyrum
            if not name.startswith('to ') and name not in ('BACK', 'FORWARD') and '"' not in name:
                out[key] = name
                break
    return out


STORY = re.compile(rb'\x09\x08\x00(..)', re.S)  # map script op: story progress (script variable 8) = u16
GUIDE = Path(__file__).parent.parent / 'dump' / 'other_steam_save_guide.txt'  # Cofeiini's Steam guide, gitignored


def story_points(pc: Path) -> list[dict]:
    """Every story point, for src/story.json: the story is one counter (save 0xEBC, big endian), script variable 8,
    which map scripts set with 09 08 00 <u16> and test as ranges (09 08 a0 <from> 09 08 c0 <to>: from <= it < to). Each
    value with the rooms whose scripts set it (nearly always one), and the description Cofeiini's guide gives for some
    of them ("Plot Events"), if dump/other_steam_save_guide.txt is there."""
    rooms: dict[int, set[str]] = {}
    for mdt in sorted((pc / 'data' / 'afs' / 'map').glob('*/*.mdt')):
        if re.fullmatch(r'[0-9A-F]{4}', mdt.stem.upper()):
            for m in STORY.finditer(mdt.read_bytes()):
                rooms.setdefault(struct.unpack('<H', m.group(1))[0], set()).add(mdt.stem.upper())
    events = {}
    if GUIDE.exists():
        text = GUIDE.read_text()
        section = text[text.index('Data - Plot Events\n') : text.index('Data - Party Members\n')]
        events = {int(a + b, 16): e for a, b, e in re.findall(r'^    ([0-9A-F]{2}) ([0-9A-F]{2}) = (.*)$', section, re.M)}
    return [{'at': v, 'rooms': sorted(rooms[v])} | ({'event': events[v]} if v in events else {}) for v in sorted(rooms)]


PLACED = 19  # map script header slot (count, offset) of its placed objects: 32 bytes each, u16 id, u16 kind, x y z
SAVE_POINT = 6  # the placed-object kind of a save point


def save_points(pc: Path) -> dict[str, list[float]]:
    """Each room's save point (x, y, z), for src/save-points.json, from the PC map scripts. Their header is (count,
    offset) pairs; slot PLACED lists objects, and kind SAVE_POINT is in exactly the 52 rooms whose script has the save
    point menu ("Save Game") and no others, once each. The other 9 rooms with that menu are inns: the innkeeper saves."""
    out = {}
    for mdt in sorted((pc / 'data' / 'afs' / 'map').glob('*/*.mdt')):
        key, data = mdt.stem.upper(), mdt.read_bytes()
        if not re.fullmatch(r'[0-9A-F]{4}', key) or len(data) < 0x100:
            continue
        count, at = struct.unpack_from('<2I', data, PLACED * 8)
        for k in range(count):
            _, kind, *xyz = struct.unpack_from('<HH3f', data, at + 32 * k)
            if kind == SAVE_POINT:
                out[key] = xyz
    return out


ENTRANCES = 1  # map script header slot of its entrances: 32 bytes each, see entrances()


def entrances(pc: Path) -> dict[str, list[float]]:
    """A spot to stand in each room, for src/entrances.json: where its first door puts you. Slot ENTRANCES records are
    u16 source room (where you came from, or a warp number), u16 0, f32 x y z, f32 facing, f32 camera, then i16 i16 i32
    flags. Doors end in flags (<0, 0|1, -1); the rest look like cutscene spawns (some below the floor), so only a door
    is taken, and not one at the origin (only unnamed cutscene rooms have those). No world map rooms."""
    out = {}
    for mdt in sorted((pc / 'data' / 'afs' / 'map').glob('*/*.mdt')):
        key, data = mdt.stem.upper(), mdt.read_bytes()
        if not re.fullmatch(r'[0-9A-F]{4}', key) or len(data) < 0x100:
            continue
        count, at = struct.unpack_from('<2I', data, ENTRANCES * 8)
        for k in range(count):
            _, _, x, y, z, _, _, kind, _, end = struct.unpack_from('<HHfffffhhi', data, at + 32 * k)
            if kind < 0 and end == -1 and (x, y, z) != (0, 0, 0):
                out[key] = [x, y, z]
                break
    return out


LANGUAGES = {'fr': 'utf-8-sig', 'de': 'utf-8-sig', 'ja': 'shift_jis'}  # PC text folders we can read, and encoding
# ponytail: kr, sc and tc are in the PC install too, but as codes into their own fonts with no Unicode mapping


def fnv1a(b: bytes) -> str:
    h = 0x811C9DC5
    for c in b:
        h = (h ^ c) * 0x01000193 & 0xFFFFFFFF
    return f'{h:x}'


def strings_txt(pc: Path, lang: str, encoding: str) -> dict[str, str]:
    """A language's content/data/text/<lang>/strings.txt: `id=text` lines, * starts a comment."""
    raw = (pc / 'content' / 'data' / 'text' / lang / 'strings.txt').read_bytes().decode(encoding)
    return {k.strip(): v for k, _, v in (line.partition('=') for line in raw.splitlines() if '=' in line and line[0] != '*')}


def translations(disc: Disc, pc: Path) -> dict[str, dict[str, str]]:
    """Each language's game text, for src/i18n/<lang>.json: {English as the editor shows it: translation}, which
    strings.ts merges into t(). The PC's strings.txt keys item, magic and skill names and descriptions by FNV-1a of the
    English text as stored (trimmed, '|' line breaks and all), and room names by mapid_AARR; a room or area translates
    only where the PC's own English for that id is ours (ignoring case), which skips the rooms room_names() couldn't
    name properly. Translations get the same spacing as their English (items(), named_records())."""
    xls = afs(disc.file('/WINDOW/XLS_DATA.AFS'))
    trim = lambda b: b.replace(b'\0', b' ').strip()
    item_text = lambda s: re.sub(r'\s*\|\s*', ' ', s.replace('\u3000', ' ')).strip()
    named_text = lambda s: re.sub(r'\s{2,}', '  ', s.replace('\u3000', ' ')).strip()
    pairs = []  # (English as stored, how the editor shows text from that table)
    for offset in range(ITEM_SAVE + 1, ITEM_LAST + 1):
        r = xls[ITEM_TABLE][(offset - ITEM_SAVE) * 80 :][:80]
        pairs += [(trim(r[:18]), item_text), (trim(r[18:58]), item_text)]
    for table, size, name, desc in ((MAGIC_TABLE, 108, 2, 68), (SKILL_TABLE, 104, 0, 64)):
        t = xls[table]
        for i in range(len(t) // size):
            r = t[i * size : (i + 1) * size]
            pairs += [(trim(r[name : name + 18]), named_text), (trim(r[desc : desc + 40]), named_text)]
    rooms = json.loads((Path(__file__).parent.parent / 'src' / 'room-names.json').read_text())
    save_ts = (Path(__file__).parent.parent / 'src' / 'save.ts').read_text()
    areas = save_ts[save_ts.index('export const AREAS') :]
    areas = dict(re.findall(r"^\s+(\d+): ['\"](.+?)['\"],$", areas[: areas.index('}')], re.M))
    en = strings_txt(pc, 'en', 'utf-8-sig')
    out = {}
    for lang, encoding in LANGUAGES.items():
        text, table = strings_txt(pc, lang, encoding), {}
        for b, show in pairs:
            if b and fnv1a(b) in text:
                table[show(b.decode('latin1'))] = show(text[fnv1a(b)])
        for key, name in rooms.items():
            if en.get(f'mapid_{key}', '').strip().lower() == name.lower() and f'mapid_{key}' in text:
                table[name] = text[f'mapid_{key}'].strip()
        for area, name in areas.items():
            # A room named as the area, else one named "AREA, PART" (Japanese "AREA・PART") or "AREA 2", less the part
            mine = [(k, v.strip()) for k, v in en.items() if k.startswith(f'mapid_{int(area):02X}') and k in text]
            whole = [text[k].strip() for k, v in mine if v.lower() == name.lower()]
            parts = [
                re.sub(r'\s*[0-9０-９]+$', '', re.split(', |・', text[k].strip())[0]).strip()
                for k, v in mine
                if re.sub(' [0-9]+$', '', v.split(', ')[0]).lower() == name.lower()
            ]
            if whole or parts:
                table[name] = (whole or parts)[0]
        out[lang] = dict(sorted(table.items()))
    return out


def assets(disc: Disc, out: Path, pc: Path | None = None) -> None:
    win = afs(disc.file('/WINDOW/F_WINTEX.AFS'))
    tex = lambda k, pal=None: pvr(win[k][win[k].find(b'PVRT') :], pal)
    atlas = tex(2, palette(win[1]))
    tube = atlas.crop((64, 16, 80, 28))
    # The lit tiles for the top and left, the plain ones (tube, and its upright twin) for the bottom and right
    frame(atlas.crop((80, 4, 96, 16)), atlas.crop((116, 0, 128, 16)), tube, atlas.crop((48, 16, 60, 32))).save(
        out / 'frame.png'
    )
    tube.save(out / 'tube.png')  # the bar under a window's title
    # The menus' background, an embossed emblem on purple stone, laid like bricks as the game does: each row half a tile
    # along. One tile then the next row's two halves, so CSS can repeat it
    tile = tex(6)
    bricks = Image.new('RGBA', (tile.width, tile.height * 2))
    bricks.paste(tile, (0, 0))
    for x in (-tile.width // 2, tile.width // 2):
        bricks.paste(tile, (x, tile.height))
    bricks.save(out / 'window.png')
    tex(ITEM_ICONS, palette(win[0])).crop((0, 0, 26 * 9, 26 * 6)).save(out / 'items.png')
    # The yellow arrows the menus put on a list's top and bottom edge while it has more above or below
    menu = tex(9, palette(win[0]))
    menu.crop((217, 70, 248, 100)).save(out / 'arrow-up.png')
    menu.crop((149, 103, 180, 133)).save(out / 'arrow-down.png')
    # The status screen's HP, MP and SP in red, blue and green: before a character's pair of values (style.css .stat)
    for name, (x0, x1) in {'hp': (1, 29), 'mp': (33, 65), 'sp': (70, 95)}.items():
        menu.crop((x0, 187, x1, 205)).save(out / f'stat-{name}.png')
    # The tall grey digits the menus draw numbers in ("x99", "9999/9999"), 12px cells 23px tall: the item menu's small x
    # (from the row above, sat on their baseline), then 0 to 9, + - and /. The rows just above and below each crop must
    # be empty, or it cuts a glyph
    def glyphs(box: tuple[int, int, int, int]) -> Image.Image:
        x0, y0, x1, y1 = box
        for y in (y0 - 1, y1):
            assert not any(menu.getpixel((x, y))[3] for x in range(x0, x1)), f'{box} cuts a glyph at row {y}'
        return menu.crop(box)

    digits = Image.new('RGBA', (12 * 14, 23))
    digits.paste(glyphs((77, 207, 89, 222)), (0, 8))
    digits.paste(glyphs((89, 225, 233, 248)), (12, 0))
    # The slash touches the minus: a column in, as the others sit
    digits.paste(glyphs((233, 225, 244, 248)), (12 * 13 + 1, 0))
    digits.save(out / 'digits.png')
    # The star the magic and skill menus count a level in, and their "★MAX" for the last (ui/number.tsx Digits)
    glyphs((2, 207, 17, 222)).save(out / 'star.png')
    glyphs((2, 207, 66, 222)).save(out / 'star-max.png')
    # The characters' names as the menus draw them: 24px rows in CHARACTERS order (Ryudo to Mareg), beside the battle
    # tactics' words
    tex(8, palette(win[0])).crop((128, 0, 224, 144)).save(out / 'names.png')
    # The menu's VMU, marking the rooms in the location search whose save point gives a position
    tex(7, palette(win[0])).crop((4, 209, 22, 233)).save(out / 'save-point.png')
    # The confusion status icon's spiral, spun while the dev server's SAVES list reads each save (ui/local-saves.tsx)
    tex(7, palette(win[0])).crop((78, 156, 104, 182)).save(out / 'loading.png')
    # and its figure on a pad, marking those placed at an entrance instead
    tex(7, palette(win[0])).crop((206, 1, 234, 33)).save(out / 'entrance.png')
    # The main menu's Items bag, by the save whose items /maps shows collected
    tex(7, palette(win[0])).crop((106, 1, 134, 33)).save(out / 'bag.png')
    # and its scroll, on /maps' Names button (Reset view's is the figure on a pad)
    tex(7, palette(win[0])).crop((137, 35, 169, 67)).save(out / 'scroll.png')
    # The battle action meter's chibi heads: /BTL/SYS.AFS entry 16 (the PC's sys/2d_icon.dat) carries its own palette,
    # and its fourth PVRT holds them at the top right, 3 by 2 on a 34px pitch (Ryudo, Elena, Millenia; Roan, Tio,
    # Mareg), each within 26px. One strip in CHARACTERS order for the Saves window's More info (saves-list.tsx); King Roan has
    # no head of his own, so he gets Roan's
    icons = afs(disc.file('/BTL/SYS.AFS'))[16]
    sheet = pvr(icons[chunks(icons, b'PVRT')[3] :], palette(icons[chunks(icons, b'PVPL')[0] :]))
    heads = Image.new('RGBA', (26 * 7, 26))
    for n, cell in enumerate([0, 1, 2, 3, 4, 5, 3]):
        x, y = 147 + 34 * (cell % 3), 34 * (cell // 3)
        heads.paste(sheet.crop((x, y, x + 26, y + 26)), (26 * n, 0))
    heads.save(out / 'party-icons.png')
    # Below them, the battle results' money labels, 24px tall like the font: after an amount in More info
    for name, box in {'g': (158, 137, 176, 161), 'sc': (131, 137, 155, 161), 'mc': (105, 137, 129, 161)}.items():
        sheet.crop(box).save(out / f'money-{name}.png')
    faces = afs(disc.file('/WINDOW/F_FACE_G.AFS'))
    for name, (k, n) in FACES.items():
        e = faces[k]
        pvr(e[chunks(e, b'PVRT')[n] :], None).crop((0, 0, 96, 96)).save(out / f'face-{name}.png')
    # The game's font: its ASCII, with the PC's French and German letters, and on its own (fetched only for Japanese
    # text, style.css unicode-range) the PC's Japanese
    title = afs(disc.file('/WINDOW/TITLE_DATA.AFS'))
    # The feather quill (/WINDOW/TITLE_DATA.AFS entry 8, the title screen's), centred in a 26px item icon cell: the
    # Saves button's icon (index.html)
    quill = Image.new('RGBA', (26, 26))
    pal = palette(next(e for e in title if e[:4] == b'PVPL'))
    quill.paste(pvr(title[8][chunks(title[8], b'PVRT')[0] :], pal).crop((106, 132, 128, 154)), (2, 2))
    quill.save(out / 'saves.png')
    # The hand pointing up (entry 5): the VMU window's pointer from a slot's Replace options up at the slot (.card-into)
    pvr(title[5][chunks(title[5], b'PVRT')[0] :], pal).crop((31, 210, 48, 232)).save(out / 'hand-up.png')
    latin = ascii_glyphs(title[0], title[1])
    base = max(y for y, row in enumerate(latin['H']) if any(row)) + 1
    if pc:
        latin |= accented_glyphs(pc)
        font(japanese_glyphs(pc), base, out, 'grandia-ja.woff2', 'Grandia24-ja', fixed=True)
    font(latin, base, out, 'grandia.woff2', 'Grandia24')
    # Ryudo's save icon: native 32px for browser tabs, 512px with hard pixel edges for the web app manifest
    ryudo = save_icon(afs(disc.file('/WINDOW/SAVEICON.AFS'))[0])
    ryudo.save(out.parent / 'favicon.png')
    ryudo.resize((512, 512), Image.NEAREST).save(out.parent / 'icon-512.png')
    items_json = out.parent.parent / 'src' / 'items.json'
    items_json.write_text(json.dumps(items(disc), indent=1) + '\n')
    (out.parent.parent / 'src' / 'maps.json').write_text(json.dumps(maps(disc)) + '\n')
    (out.parent.parent / 'src' / 'magic.json').write_text(json.dumps(magic(disc), indent=1) + '\n')
    (out.parent.parent / 'src' / 'skills.json').write_text(json.dumps(skills(disc), indent=1) + '\n')
    (out.parent.parent / 'src' / 'abilities.json').write_text(json.dumps(starting_abilities(disc)) + '\n')
    (out.parent.parent / 'src' / 'level-gains.json').write_text(json.dumps(level_gains(disc)) + '\n')


if __name__ == '__main__':
    disc = Disc(Path(sys.argv[1]))
    if sys.argv[2:3] == ['--all']:
        out = Path(sys.argv[3])
        out.mkdir(parents=True, exist_ok=True)
        for f in ('F_WINTEX', 'F_FACE_G', 'TITLE_DATA'):
            dump(disc, f'/WINDOW/{f}.AFS', out)
        dump(disc, '/BTL/SYS.AFS', out)  # the battle screen's art (the action meter's icons)
    else:
        out = Path(__file__).parent.parent / 'public' / 'ui'
        out.mkdir(parents=True, exist_ok=True)
        assets(disc, out, Path(sys.argv[2]) if len(sys.argv) > 2 else None)
        if len(sys.argv) > 2:
            names = room_names(Path(sys.argv[2]))
            (out.parent.parent / 'src' / 'room-names.json').write_text(json.dumps(names, indent=1) + '\n')
            points = save_points(Path(sys.argv[2]))
            (out.parent.parent / 'src' / 'save-points.json').write_text(json.dumps(points) + '\n')
            doors = entrances(Path(sys.argv[2]))
            (out.parent.parent / 'src' / 'entrances.json').write_text(json.dumps(doors) + '\n')
            story = story_points(Path(sys.argv[2]))
            (out.parent.parent / 'src' / 'story.json').write_text(json.dumps(story, indent=1) + '\n')
            i18n = out.parent.parent / 'src' / 'i18n'
            i18n.mkdir(exist_ok=True)
            for lang, table in translations(disc, Path(sys.argv[2])).items():
                (i18n / f'{lang}.json').write_text(json.dumps(table, indent=1, ensure_ascii=False) + '\n')
