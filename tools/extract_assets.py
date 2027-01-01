#!/usr/bin/env python3
"""元の IconParty の Rez ソース (*.rsrc.r) から、Web 版で使う素材を取り出す。

使い方: python3 tools/extract_assets.py <元の iconparty リポジトリの場所>
出力先: このスクリプトの親フォルダの隣の assets/ (画像は PNG、そのほかは JSON)

標準ライブラリだけで動く。元のファイルは読むだけで変更しない。
知らない形式のデータに出会ったときは、黙って飛ばさずに例外で止まる。
"""
import argparse
import json
import re
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "assets"

COMMON = "resource/Icon Party.rsrc.r"
# Localized.rsrc.r は Xcode プロジェクトから参照されていない古い版なので、
# 実際にビルドに使われている IconParty.rsrc.r を読む。
LOCALES = {
    "ja": ("Japanese.lproj/IconParty.rsrc.r", "cp932"),
    "en": ("English.lproj/IconParty.rsrc.r", "mac_roman"),
}

TOOLS = ["pencil", "eraser", "marquee", "spoit", "bucket"]  # Definition.h の並び

# 名前は source/Headers/MenuRoutines.h の定数と、GetMenu() の呼び出し箇所による。
# 一覧に無い 139, 154, 156, 157, 172, 174, 180 は Mac のアイコン編集専用なので対象外。
MENUS = {
    128: "apple", 129: "file", 130: "edit", 131: "effect", 132: "tool",
    133: "penOpacity", 135: "penColor", 136: "foregroundOpacityPopup",
    137: "foregroundOpacity", 138: "colorMode", 140: "palettes", 141: "zoomPopup",
    142: "opacityPopup", 143: "titlePopup", 144: "zoom", 145: "units", 149: "window",
    150: "figureOpacity", 151: "paletteMark", 152: "selection", 153: "fileType",
    155: "paletteMarkPopup", 158: "font", 159: "zoomControl", 160: "layerPopup",
    161: "figureType", 162: "dotLibraryPopup", 163: "dotCommandPopup",
    164: "recordedCommandPopup", 165: "inputCommandPopup", 166: "pngTransparentColor",
    167: "startup", 168: "paintBackground", 169: "blendPalette",
    170: "blendPalettePopup", 171: "dotLibraryName", 173: "pngCompression",
    175: "gridType", 176: "iconGridType", 177: "gridColor", 178: "iconGridColor",
    179: "colorDepth",
}
# リソースではなく source/Menus.c の InitMenu 部分で付けているショートカット
CODE_SHORTCUTS = {
    (129, 5): ("S", "shift"), (129, 9): ("O", "shift"),
    (130, 14): ("B", "shift"), (130, 20): ("H", "shift"),
    (152, 4): ("H", "option"),
}
# 状態によって差し替わるメニュー文言 (STR#)
MENU_STRINGS = {128: "undo", 129: "redo", 137: "new", 142: "selectionEdges", 148: "layers"}


# ---- Rez ソースの読み込み -------------------------------------------------

def load_resources(root, path):
    """data 'TYPE' (id, ...) { $"16進" ... }; を {(type, id): bytes} にする。

    注釈は Shift_JIS などの生のバイト列なので、ファイル全体は復号しない。
    """
    src = (root / path).read_bytes().replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    res = {}
    for m in re.finditer(rb"^data '(.{4})' \((-?\d+)[^\n]*\) \{\n(.*?)^\};", src, re.S | re.M):
        digits = b"".join(re.findall(rb'^\s*\$"([0-9A-Fa-f ]*)"', m[3], re.M))
        res[m[1].decode("ascii"), int(m[2])] = bytes.fromhex(digits.decode("ascii"))
    if len(res) != len(re.findall(rb"^data '", src, re.M)):
        raise ValueError(f"{path}: 読み取れなかった data 文がある")
    return res


class Reader:
    def __init__(self, data, pos=0):
        self.data, self.pos = data, pos

    def take(self, n):
        if self.pos + n > len(self.data):
            raise ValueError("データが途中で終わっている")
        self.pos += n
        return self.data[self.pos - n:self.pos]

    def unpack(self, fmt):
        v = struct.unpack(">" + fmt, self.take(struct.calcsize(">" + fmt)))
        return v[0] if len(v) == 1 else v

    def pstring(self):
        return self.take(self.unpack("B"))


# ---- 画像 -----------------------------------------------------------------

class Canvas:
    """左上が (left, top) の RGBA 画像。最初はすべて透明。"""

    def __init__(self, rect):
        self.top, self.left, bottom, right = rect
        self.w, self.h = right - self.left, bottom - self.top
        self.px = [[(0, 0, 0, 0)] * self.w for _ in range(self.h)]
        self.clip = rect

    def put(self, x, y, rgb):
        top, left, bottom, right = self.clip
        if not (left <= x < right and top <= y < bottom):
            return
        x, y = x - self.left, y - self.top
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y][x] = (*rgb, 255)

    def crop(self, x, y, w, h):
        c = Canvas((0, 0, h, w))
        c.px = [row[x:x + w] for row in self.px[y:y + h]]
        return c

    def save(self, path):
        def chunk(kind, body):
            return (struct.pack(">I", len(body)) + kind + body
                    + struct.pack(">I", zlib.crc32(kind + body)))
        raw = b"".join(b"\0" + bytes(v for p in row for v in p) for row in self.px)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", self.w, self.h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def unpack_bits(data, unit=1):
    out, r = bytearray(), Reader(data)
    while r.pos < len(data):
        n = r.unpack("b")
        if n >= 0:
            out += r.take((n + 1) * unit)
        elif n != -128:
            out += r.take(unit) * (1 - n)
    return bytes(out)


def read_color_table(r):
    """ColorTable を {ピクセル値: (r, g, b)} にする。16 ビット値は上位 8 ビットを使う。"""
    _seed, flags, last = r.unpack("IHH")
    table = {}
    for i in range(last + 1):
        value, *rgb = r.unpack("4H")
        table[i if flags & 0x8000 else value] = tuple(c >> 8 for c in rgb)
    return table


def read_region(r):
    """QuickDraw の Region を (矩形, 含まれる点の集合か None=矩形全体) にする。"""
    size, *rect = r.unpack("H4h")
    body = Reader(r.take(size - 10))
    if size == 10:
        return rect, None
    top, left, bottom, right = rect
    points, edges, y = set(), set(), top
    while True:
        next_y = body.unpack("h")
        if next_y == 0x7FFF:
            break
        xs = sorted(edges)
        for row in range(y, next_y):
            for a, b in zip(xs[::2], xs[1::2]):
                points.update((x, row) for x in range(a, b))
        y = next_y
        while (x := body.unpack("h")) != 0x7FFF:
            edges ^= {x}
    return rect, points


def row_indices(row, depth, width):
    return [row[x * depth // 8] >> (8 - depth - x * depth % 8) & ((1 << depth) - 1)
            for x in range(width)]


def draw_bits(r, op, canvas, origin):
    """PackBitsRect/Rgn (98/99) と DirectBitsRect/Rgn (9A/9B)"""
    direct = op in (0x9A, 0x9B)
    if direct:
        r.take(4)
    row_bytes = r.unpack("H")
    if not row_bytes & 0x8000:
        raise ValueError("白黒 BitMap の PICT は未対応")
    row_bytes &= 0x3FFF
    top, left, bottom, right = r.unpack("4h")
    _ver, pack, _size, _hres, _vres, _ptype, depth, comps, _csize, *_ = r.unpack("HHIIIHHHHIII")
    table = None if direct else read_color_table(r)
    src, dst = r.unpack("4h"), r.unpack("4h")
    r.take(2)  # 転送モード
    if (src[2] - src[0], src[3] - src[1]) != (dst[2] - dst[0], dst[3] - dst[1]):
        raise ValueError("拡大縮小つきの PICT は未対応")
    mask = read_region(r)[1] if op in (0x99, 0x9B) else None
    width = right - left
    for y in range(top, bottom):
        if row_bytes < 8:
            row = r.take(row_bytes)
        else:
            packed = r.take(r.unpack("H" if row_bytes > 250 else "B"))
            if direct and pack not in (3, 4):
                raise ValueError(f"packType {pack} は未対応")
            row = unpack_bits(packed, 2 if direct and pack == 3 else 1)
        if not direct:
            colors = [table[i] for i in row_indices(row, depth, width)]
        elif depth == 32 and row_bytes >= 8:
            planes = [row[i * width:(i + 1) * width] for i in range(comps)][-3:]
            colors = list(zip(*planes))
        elif depth == 16:
            vals = struct.unpack(f">{width}H", row[:width * 2])
            colors = [tuple((v >> s & 31) * 255 // 31 for s in (10, 5, 0)) for v in vals]
        else:
            raise ValueError(f"{depth} ビットの直接色は未対応")
        if len(colors) != width:
            raise ValueError("1 行の長さが合わない")
        if src[0] <= y < src[2]:
            for x in range(src[1], src[3]):
                dx, dy = x - src[1] + dst[1], y - src[0] + dst[0]
                if mask is None or (dx, dy) in mask:
                    canvas.put(dx - origin[0], dy - origin[1], colors[x - left])


def decode_pict(data):
    """このアプリの PICT (version 2) で使われている命令だけを解釈する。"""
    r = Reader(data)
    r.take(2)
    canvas = Canvas(r.unpack("4h"))
    origin, color, pattern, rect = (0, 0), (0, 0, 0), b"\xff" * 8, None
    pen = (1, 1)
    clip = canvas.clip
    drawn = False

    def set_clip():  # クリップは原点と一緒に動く座標で指定されている
        y0, x0, y1, x1 = clip
        canvas.clip = (y0 - origin[1], x0 - origin[0], y1 - origin[1], x1 - origin[0])

    def fill(x0, y0, x1, y1):
        for y in range(y0, y1):
            for x in range(x0, x1):
                on = pattern[y % 8] >> (7 - x % 8) & 1
                canvas.put(x - origin[0], y - origin[1], color if on else (255, 255, 255))

    while True:
        r.pos += r.pos & 1
        op = r.unpack("H")
        if op == 0xFF:
            break
        elif op == 0x11:
            if r.unpack("H") != 0x02FF:
                raise ValueError("PICT version 2 ではない")
        elif op == 0x0C00:
            r.take(24)
        elif op == 0x01:  # クリップ
            (y0, x0, y1, x1), points = read_region(r)
            if points is not None:
                raise ValueError("矩形でないクリップは未対応")
            clip = (y0, x0, y1, x1)
            set_clip()
        elif op == 0x1E:  # DefHilite
            pass
        elif op == 0x07:
            pen = r.unpack("2h")
        elif op == 0x09:
            pattern = r.take(8)
        elif op == 0x0C:
            dh, dv = r.unpack("2h")
            origin = (origin[0] + dh, origin[1] + dv)
            set_clip()
        elif op == 0x1A:
            color = tuple(c >> 8 for c in r.unpack("3H"))
        elif op in (0x22, 0x23):  # 直前の位置からの短い線。長さかペンが 0 のものだけ
            if op == 0x22:
                r.take(4)
            if r.unpack("2b") != (0, 0) or pen != (0, 0):
                raise ValueError("線の描画は未対応")
        elif op in (0x31, 0x38):  # paintRect, frameSameRect
            if op == 0x31:
                rect = r.unpack("4h")
            y0, x0, y1, x1 = rect
            if op == 0x31:
                fill(x0, y0, x1, y1)
            else:
                ph, pw = pen
                fill(x0, y0, x1, y0 + ph)
                fill(x0, y1 - ph, x1, y1)
                fill(x0, y0, x0 + pw, y1)
                fill(x1 - pw, y0, x1, y1)
            drawn = True
        elif op == 0xA0:
            r.take(2)
        elif op == 0xA1:
            r.take(2)
            r.take(r.unpack("H"))
        elif op in (0x98, 0x99, 0x9A, 0x9B):
            draw_bits(r, op, canvas, origin)
            drawn = True
        else:
            raise ValueError(f"PICT の命令 {op:#x} は未対応")
    if not drawn:
        raise ValueError("何も描かれない PICT")
    return canvas


def decode_cicn(data):
    r = Reader(data)
    r.take(4)
    row_bytes = r.unpack("H") & 0x3FFF
    top, left, bottom, right = r.unpack("4h")
    r.take(18)
    depth = r.unpack("H")
    r.take(16)

    def bitmap_header():
        r.take(4)
        return r.unpack("H"), r.unpack("4h")
    mask_rb, _ = bitmap_header()
    bw_rb, _ = bitmap_header()
    r.take(4)
    w, h = right - left, bottom - top
    mask = [row_indices(r.take(mask_rb), 1, w) for _ in range(h)]
    r.take(bw_rb * h)
    table = read_color_table(r)
    canvas = Canvas((0, 0, h, w))
    for y in range(h):
        for x, v in enumerate(row_indices(r.take(row_bytes), depth, w)):
            if mask[y][x]:
                canvas.put(x, y, table[v])
    if r.pos != len(data):
        raise ValueError("cicn の長さが合わない")
    return canvas


def decode_cursor(data):
    """CURS。マスク外の黒は元は「反転」なので、黒で描いて数を返す。"""
    canvas, inverted = Canvas((0, 0, 16, 16)), 0
    for y in range(16):
        bits = row_indices(data[y * 2:y * 2 + 2], 1, 16)
        mask = row_indices(data[32 + y * 2:34 + y * 2], 1, 16)
        for x in range(16):
            if bits[x] or mask[x]:
                canvas.put(x, y, (0, 0, 0) if bits[x] else (255, 255, 255))
                inverted += bits[x] and not mask[x]
    hot_y, hot_x = struct.unpack(">2h", data[64:68])
    return canvas, hot_x, hot_y, inverted


# ---- 各素材の書き出し -----------------------------------------------------

def write_json(name, value):
    text = json.dumps(value, ensure_ascii=False, indent=2)
    # 数値や短い文字列だけの配列は 1 行にまとめて読みやすくする
    text = re.sub(r"\[\s*([^\[\]{}]*?)\s*\]",
                  lambda m: "[" + re.sub(r"\s*\n\s*", " ", m[1]) + "]", text)
    (OUT / name).write_text(text + "\n", encoding="utf-8")


def hex_color(rgb):
    return "#%02x%02x%02x" % tuple(rgb)


def export_palettes(res):
    def clut(rid):
        table = read_color_table(Reader(res["clut", rid]))
        return [hex_color(table[i]) for i in range(len(table))]
    icon_colors = clut(130)
    # 横パレット: source/Window.c の ClickColorPalette1 の計算式。36 列 x 6 行
    wide = [[hex_color(((5 - c // 6) * 51, (5 - row) * 51, (5 - c % 6) * 51))
             for c in range(36)] for row in range(6)]
    # 縦パレット: 同 ClickColorPalette2。赤・緑・青・グレーの 4 列 x 16 行
    tall = []
    for row in range(16):
        v = (15 - row) * 17
        tall.append([hex_color(c) for c in ((v, 0, 0), (0, v, 0), (0, 0, v), (v, v, v))])
    tall[15][0] = None  # 左下は透明色
    write_json("palettes.json", {
        "colorPalette1": {"columns": 36, "rows": wide},
        "colorPalette2": {"columns": 4, "rows": tall, "transparent": {"row": 15, "column": 0}},
        # Preferences.c は clut 130 の先頭 34 色だけを使う。残りは黒の詰め物
        "favoriteDefault": {"columns": 16, "colors": icon_colors[:34]},
        "colorModes": {
            "web216": clut(129)[:216],  # 残り 40 個は黒の詰め物
            "appleIcon": icon_colors[:34],
            "color16": clut(131), "gray16": clut(128),
        },
    })


def export_patterns(res):
    def patterns(rid):
        d = res["PAT#", rid]
        n = struct.unpack(">H", d[:2])[0]
        if len(d) != 2 + n * 8:
            raise ValueError("PAT# の長さが合わない")
        return [d[2 + i * 8:10 + i * 8].hex() for i in range(n)]
    write_json("patterns.json", {
        "format": "8x8。1 行 1 バイトを上から 16 進 2 桁ずつ。左端が最上位ビット、1 が前景色",
        "fill": {"columns": 6, "patterns": patterns(200)},
        "fillHyperCard": {"columns": 10, "patterns": patterns(201)},
        "grid": {"zoom400": patterns(128), "zoom800": patterns(129)},
        "iconGrid": {"zoom100and200": patterns(132), "zoom400": patterns(130),
                     "zoom800": patterns(131)},
        "marquee": res["PAT ", 128].hex(),
    })


def export_images(common, localized):
    img = OUT / "images"
    names = {
        128: "color-palette-1", 129: "color-palette-2", 131: "palette-mark",
        133: "popup-disabled", 134: "opacity-100", 135: "opacity-75", 136: "opacity-50",
        137: "opacity-25", 145: "layer-foreground", 146: "layer-background",
        147: "layer-none", 148: "dot-mode-palette", 152: "blend-unlocked",
        153: "blend-locked", 154: "blend-exchange",
    }
    for rid, name in names.items():
        decode_pict(common["PICT", rid]).save(img / f"{name}.png")
    for rid, name in {1000: "transparent", 1001: "pencil", 1002: "eraser"}.items():
        decode_cicn(common["cicn", rid]).save(img / f"blend-{name}.png")
    for lang, res in localized.items():
        sheet = decode_pict(res["PICT", 132])
        sheet.save(img / f"tools-{lang}.png")
        for i, tool in enumerate(TOOLS):  # 位置は Tools.c の ToolSelect による
            sheet.crop(3, 3 + i * 25, 29, 22).save(img / "tools" / lang / f"{tool}.png")
    if localized["ja"]["PICT", 139] != localized["en"]["PICT", 139]:
        raise ValueError("タイトル画像が日英で異なる")
    title = decode_pict(localized["ja"]["PICT", 139])
    title.save(img / "title.png")
    logo = title.crop(5, 2, 25, 26)  # 上の丸い「ip」だけ。丸の外の地色は透明にする
    ground = title.px[0][0]
    logo.px = [[(0, 0, 0, 0) if p == ground else p for p in row] for row in logo.px]
    logo.save(img / "title-ip.png")
    for rid, name in {143: "fast", 144: "slow"}.items():
        decode_pict(localized["en"]["PICT", rid]).save(img / f"dot-speed-{name}.png")


def export_cursors(res):
    names = {
        128: "pencil", 129: "eraser", 130: "marquee", 131: "spoit", 132: "bucket",
        133: "hand-open", 134: "hand-closed", 135: "hand-open-plus",
        136: "hand-closed-plus", 137: "dot-mode", 138: "cursor-138", 139: "spoit-2",
        140: "grab-open", 141: "grab-closed", 142: "cursor-142",
    }
    out = {}
    for rid, name in names.items():
        canvas, x, y, inverted = decode_cursor(res["CURS", rid])
        canvas.save(OUT / "cursors" / f"{name}.png")
        out[name] = {"resourceId": rid, "hotspot": [x, y], "invertedPixels": inverted}
    write_json("cursors.json", out)


def decode_menu(data, encoding):
    r = Reader(data)
    r.take(14)  # 使用可否の初期値もここにあるが、実行時に付け替えられるので取り出さない
    title = r.pstring().decode(encoding)
    items = []
    while (raw := r.pstring()):
        _icon, key, mark, _style = r.unpack("4B")
        item = {"text": raw.decode(encoding).strip()}
        if item["text"] == "-":
            item = {"separator": True}
        elif key == 0x1B:
            item["submenu"] = mark
        else:
            if key:
                item["key"] = chr(key)
            if mark:
                item["checked"] = True
        items.append(item)
    if r.pos != len(data):
        raise ValueError("MENU の長さが合わない")
    if items and "separator" in items[-1]:  # 英語版のアップルメニューは末尾に区切り線がある
        items.pop()
    return title, items


def decode_strings(data, encoding):
    r = Reader(data)
    return [r.pstring().decode(encoding) for _ in range(r.unpack("H"))]


def export_menus(localized):
    menus = {}
    for rid, name in MENUS.items():
        (ja_title, ja), (en_title, en) = (
            decode_menu(localized[lang]["MENU", rid], LOCALES[lang][1]) for lang in ("ja", "en"))

        def shape(items):
            return [{k: v for k, v in i.items() if k != "text"} for i in items]
        if shape(ja) != shape(en):
            raise ValueError(f"MENU {rid} の構造が日英で異なる")
        items = []
        for n, (j, e) in enumerate(zip(ja, en), 1):
            item = {k: v for k, v in j.items() if k not in ("text", "key")}
            if "text" in j:
                item = {"ja": j["text"], "en": e["text"], **item}
            key = (j["key"],) if "key" in j else CODE_SHORTCUTS.get((rid, n))
            if key:
                item["shortcut"] = "+".join(["command", *key[1:], key[0]])
            if "submenu" in item:  # 147, 148 はペンの形を絵で選ぶメニューで、文言は無い
                item["submenu"] = {147: "penSize", 148: "eraserSize"}.get(
                    item["submenu"]) or MENUS[item["submenu"]]
            items.append(item)
        if rid == 128:  # タイトルはりんごマーク
            ja_title = en_title = ""
        menus[name] = {"resourceId": rid, "title": {"ja": ja_title, "en": en_title},
                       "items": items}
    strings = {
        name: {lang: decode_strings(res["STR#", rid], LOCALES[lang][1])
               for lang, res in localized.items()}
        for rid, name in MENU_STRINGS.items()
    }
    write_json("menus.json", {"menus": menus, "dynamicItems": strings})


def main():
    parser = argparse.ArgumentParser(description="IconParty の素材を Web 用に取り出す")
    parser.add_argument("source", type=Path, help="元の iconparty リポジトリの場所")
    root = parser.parse_args().source
    OUT.mkdir(parents=True, exist_ok=True)
    common = load_resources(root, COMMON)
    localized = {lang: load_resources(root, path) for lang, (path, _) in LOCALES.items()}
    export_palettes(common)
    export_patterns(common)
    export_images(common, localized)
    export_cursors(common)
    export_menus(localized)


if __name__ == "__main__":
    main()
