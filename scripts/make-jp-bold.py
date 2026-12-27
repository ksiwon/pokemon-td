"""일본어용 굵은 도트 글꼴을 만든다: Galmuri11.woff2 → Galmuri11-JP-Bold.woff2

굵은 Galmuri11 에는 가나와 한자가 없고, 브라우저가 만들어 내는 굵은 글은 작은 크기에서 획 사이가
메워진다. 여기서는 칸(1px = 100 units) 단위로 획을 오른쪽에 한 칸 넓히되, 획 사이 한 칸은 비워 둔다.

    pip install fonttools brotli
    python scripts/make-jp-bold.py
"""
import sys
from pathlib import Path
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

FONTS = Path(__file__).resolve().parent.parent / 'public' / 'fonts'
SRC, OUT = FONTS / 'Galmuri11.woff2', FONTS / 'Galmuri11-JP-Bold.woff2'
PX = 100
RANGES = [(0x3000, 0x30FF), (0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0xF900, 0xFAFF), (0xFF01, 0xFF60)]


def pixels(glyph, table):
    """윤곽선을 칸 단위 그림으로. 점은 (열, 행), 행은 아래에서 위로."""
    pts, ends, _ = glyph.getCoordinates(table)
    edges, start = [], 0
    for end in ends:
        ring = [tuple(p) for p in pts[start:end + 1]]
        for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
            if x0 == x1 and y0 != y1:
                edges.append((x0, min(y0, y1), max(y0, y1), 1 if y1 > y0 else -1))
            elif x0 != x1 and y0 != y1:
                raise ValueError('비스듬한 선')
        start = end + 1
    on = set()
    for row in range(glyph.yMin // PX, -(-glyph.yMax // PX)):
        y = row * PX + PX // 2
        for col in range(glyph.xMin // PX, -(-glyph.xMax // PX)):
            x = col * PX + PX // 2
            if sum(d for ex, lo, hi, d in edges if ex > x and lo < y < hi):
                on.add((col, row))
    return on


def embolden(on, cols):
    """오른쪽 한 칸을 채운다. 그 너머가 다른 획이면 비워 두고, 글자의 맨 끝 칸이면 왼쪽을 채운다."""
    out = set(on)
    for x, y in on:
        if (x + 1, y) in on:
            continue
        if x + 1 < cols - 1:
            if (x + 2, y) not in on:
                out.add((x + 1, y))
        elif (x - 1, y) not in on and (x - 2, y) not in on and x > 1:
            out.add((x - 1, y))
    return out


def outline(on, pen):
    """칸들의 바깥 선을 하나로 잇는다(칸마다 네모를 두면 확대할 때 사이가 갈라져 보인다)."""
    nxt = {}
    for x, y in on:
        for side, a, b in (((x, y - 1), (x + 1, y), (x, y)), ((x - 1, y), (x, y), (x, y + 1)),
                           ((x, y + 1), (x, y + 1), (x + 1, y + 1)), ((x + 1, y), (x + 1, y + 1), (x + 1, y))):
            if side not in on:
                nxt.setdefault(a, []).append(b)
    while nxt:
        first = next(iter(nxt))
        ring, at, prev = [first], first, None
        while True:
            opts = nxt[at]
            if len(opts) > 1 and prev:  # 모서리만 닿은 칸: 오른쪽으로 돌아 두 칸을 나눈다
                dx, dy = at[0] - prev[0], at[1] - prev[1]
                opts.sort(key=lambda b: (b[0] - at[0], b[1] - at[1]) != (dy, -dx))
            b = opts.pop(0)
            if not opts:
                del nxt[at]
            prev, at = at, b
            if at == first:
                break
            ring.append(at)
        n = len(ring)
        ring = [p for i, p in enumerate(ring)
                if not (ring[i - 1][0] == p[0] == ring[(i + 1) % n][0] or ring[i - 1][1] == p[1] == ring[(i + 1) % n][1])]
        pen.moveTo((ring[0][0] * PX, ring[0][1] * PX))
        for p in ring[1:]:
            pen.lineTo((p[0] * PX, p[1] * PX))
        pen.closePath()


def main(out=OUT):
    font = TTFont(SRC)
    chars = [c for c in font.getBestCmap() if any(a <= c <= b for a, b in RANGES)]
    opt = Options()
    opt.layout_features, opt.hinting, opt.name_IDs, opt.notdef_outline = [], False, ['*'], True
    sub = Subsetter(opt)
    sub.populate(unicodes=chars)
    sub.subset(font)
    table = font['glyf']
    for name in set(font.getBestCmap().values()):
        glyph = table[name]
        if not glyph.numberOfContours:
            continue
        pen = TTGlyphPen(None)
        width = font['hmtx'][name][0]
        outline(embolden(pixels(glyph, table), width // PX), pen)
        table[name] = pen.glyph()
        table[name].recalcBounds(table)
        font['hmtx'][name] = (width, table[name].xMin)
    font['OS/2'].usWeightClass, font['OS/2'].fsSelection = 700, 0x20
    font['head'].macStyle = 1
    for rec in font['name'].names:
        if rec.nameID in (1, 3, 4, 6, 16, 17):
            rec.string = {1: 'Galmuri11 JP', 16: 'Galmuri11 JP', 17: 'Bold', 6: 'Galmuri11JP-Bold'}.get(rec.nameID, 'Galmuri11 JP Bold')
        if rec.nameID == 2:
            rec.string = 'Bold'
    font.flavor = 'woff2'
    font.save(out)
    print(f'{len(chars)}자, {Path(out).stat().st_size // 1024}KB')


main(*sys.argv[1:2])
