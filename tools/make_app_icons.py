#!/usr/bin/env python3
"""パソコンの Chrome などで、アプリとしてインストールしたときのアイコンを作る (Pillow が必要)。

    python3 tools/make_app_icons.py

assets/icons/iconparty-128.png (Mac 版のアイコン) を、縁がぎざぎざにもぼやけもしないように、512×512 に描き直す。
丸は元の絵から測った半径で描き、文字は元の濃淡から輪郭を求める。
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ICONS = Path(__file__).resolve().parent.parent / 'assets/icons'
RED = (221, 0, 0, 255)
WHITE = (255, 255, 255, 255)
SIZE = 512
WORK = SIZE * 4  # この大きさで描いてから縮め、縁をなめらかにする
# 元の 128×128 の絵での、黒いふちの外側と内側の半径
OUTER = 61.53
INNER = 58.36


def draw(source, canvas, background):
    """元の絵の 128 ドットを canvas ドットの正方形の中央に置いた、SIZE の大きさの絵を返す。"""
    scale = WORK / canvas
    icon = Image.new('RGBA', (WORK, WORK), background)
    pen = ImageDraw.Draw(icon)
    for radius, color in ((OUTER, (0, 0, 0, 255)), (INNER, RED)):
        pen.ellipse([WORK / 2 - radius * scale, WORK / 2 - radius * scale,
                     WORK / 2 + radius * scale, WORK / 2 + radius * scale], fill=color)
    # 緑の成分は、白い文字の所だけにある
    side = round(source.width * scale)
    letters = source.getchannel('G').resize((side, side), Image.Resampling.BICUBIC)
    # 元のドットの段が輪郭に残らないように、1 ドット分ならしてから境目を決める
    letters = letters.filter(ImageFilter.GaussianBlur(scale)).point(lambda value: 255 if value >= 128 else 0)
    icon.paste(WHITE, ((WORK - side) // 2, (WORK - side) // 2), letters)
    return icon.resize((SIZE, SIZE), Image.Resampling.BOX)


def main():
    source = Image.open(ICONS / 'iconparty-128.png').convert('RGBA')
    draw(source, 128, (0, 0, 0, 0)).save(ICONS / 'iconparty-512.png', optimize=True)
    # 角を丸く切られる所で使う。iPad のホーム画面と同じ、白い地と余白
    draw(source, 160, WHITE).convert('RGB').save(ICONS / 'iconparty-maskable-512.png', optimize=True)


if __name__ == '__main__':
    main()
