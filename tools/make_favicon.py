#!/usr/bin/env python3
"""favicon.ico と apple-touch-icon.png を作る (Pillow が必要)。

    python3 tools/make_favicon.py

favicon.ico は assets/redrawn/ip.png から作る。中間色を作らないように、1 ドットごとに赤、白、透明のどれかに決めて縮める。
apple-touch-icon.png は iPad などのホーム画面用で、assets/icons/iconparty-128.png から作る。
角は iPadOS が丸く切るので、四角いまま作る。
"""
from collections import Counter
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RED = (222, 0, 0, 255)
WHITE = (255, 255, 255, 255)
CLEAR = (0, 0, 0, 0)
SAMPLES = 8
HOME_SIZE = 160


def shrink(source, size):
    """高さを size に合わせて縮め、左右に透明な余白を足して正方形にする。"""
    width = round(size * source.width / source.height)
    left = (size - width) // 2
    icon = Image.new('RGBA', (size, size), CLEAR)
    steps = [(i + 0.5) / SAMPLES for i in range(SAMPLES)]
    for y in range(size):
        for x in range(width):
            count = Counter(
                source.getpixel((int((x + dx) * source.width / width),
                                 int((y + dy) * source.height / size)))
                for dy in steps for dx in steps)
            if count[CLEAR] * 2 >= SAMPLES ** 2:
                continue
            # 細い文字が消えないように、白を少し優先する
            icon.putpixel((left + x, y), WHITE if count[WHITE] > count[RED] * 0.85 else RED)
    return icon


def home_icon(source):
    """Mac 版のアイコンを、拡大も縮小もせずに白い地の中央に置く。透明のままだと、地が黒くなる。"""
    icon = Image.new('RGBA', (HOME_SIZE, HOME_SIZE), WHITE)
    icon.alpha_composite(source, ((HOME_SIZE - source.width) // 2, (HOME_SIZE - source.height) // 2))
    return icon.convert('RGB')


def main():
    source = Image.open(ROOT / 'assets/redrawn/ip.png').convert('RGBA')
    icons = [shrink(source, size) for size in (48, 32, 16)]
    icons[0].save(ROOT / 'favicon.ico', sizes=[icon.size for icon in icons], append_images=icons[1:])
    mac_icon = Image.open(ROOT / 'assets/icons/iconparty-128.png').convert('RGBA')
    home_icon(mac_icon).save(ROOT / 'apple-touch-icon.png', optimize=True)


if __name__ == '__main__':
    main()
