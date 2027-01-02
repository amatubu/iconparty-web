# IconParty から取り出した素材

元の [IconParty](https://github.com/amatubu/iconparty) (コミット ec81762) のリソースを
`tools/extract_assets.py` で変換したもの。手では編集せず、スクリプトで作り直す。

    python3 tools/extract_assets.py <元の iconparty リポジトリの場所>

元の IconParty は Copyright (c) 1997-2013 Naoki IIMURA (2 条項 BSD 型ライセンス)。条文は [LICENSE](../LICENSE)。

## 一覧

| ファイル | 中身 | 元 |
| --- | --- | --- |
| `palettes.json` | 横と縦のカラーパレット、お気に入りの初期値、減色用の色 | `clut` 128-131 と `source/Window.c` |
| `patterns.json` | 塗りパターン (24 種と HyperCard 風の 40 種)、グリッド、選択枠 | `PAT#`、`PAT ` |
| `menus.json` | メニュー 42 個の文言 (日本語、英語) とショートカット、状態で変わる文言 | `MENU`、`STR#`、`source/Menus.c` |
| `cursors.json`、`cursors/` | カーソル 15 個とホットスポット | `CURS` |
| `images/tools-*.png`、`images/tools/` | ツールパレット全体と、ツール 5 個の切り抜き (日英で絵が違う) | `PICT` 132 |
| `images/color-palette-*.png` | カラーパレットの絵 | `PICT` 128、129 |
| `images/opacity-*.png`、`layer-*.png` | 情報ウィンドウの絵 | `PICT` 134-137、145-147 |
| `images/blend-*.png` | ブレンドパレットの絵 | `PICT` 152-154、`cicn` 1000-1002 |
| `images/dot-mode-palette.png`、`popup-disabled.png` | 描画点パレットの絵 | `PICT` 148、133 |
| `images/title-ip.png` | `title.png` の上の「ip」だけを切り抜き、丸の外を透明にしたもの | `PICT` 139 |
| `images/title.png`、`palette-mark.png`、`dot-speed-*.png` | タイトル、色につける印、速度の目印 (英語版) | `PICT` 139、131、143、144 |

`*.rsrc.r` のうち `Localized.rsrc.r` は Xcode プロジェクトから使われていない古い版なので、
実際に使われている `IconParty.rsrc.r` から取り出した。

## 描き直した絵

`redrawn/` には、元の絵をもとに描き直したものを置く。スクリプトは触らないので、手で編集してよい。

| ファイル | 中身 | 元の絵 |
| --- | --- | --- |
| `redrawn/ip.png` | 画面左上の「ip」。50×52 ドットで、そのままの大きさで表示する | `images/title-ip.png` (25×26) |
| `redrawn/30th.png` | README の「30周年!」。240×68 ドットの絵を6倍にしたもの | `redrawn/ip.png` と新しく描いた文字 |
| `redrawn/share.png` | リンクを SNS などに貼ったときに出る絵。240×126 ドットの絵を5倍にした 1200×630 | `redrawn/30th.png` と新しく描いた文字 |

リポジトリのいちばん上の `favicon.ico` は、`redrawn/ip.png` から `tools/make_favicon.py` で作る。
「ip」の絵を直したら作り直す。

## アプリのアイコン

`icons/iconparty-128.png` は、元のリポジトリの `resource/IconParty.icns` から取り出した 128×128 の絵。
ホーム画面用の `apple-touch-icon.png` は、これから `tools/make_favicon.py` で作る。

`manifest.webmanifest` で指定する次の2枚は、これから `tools/make_app_icons.py` で 512×512 に描き直したもの。
パソコンの Chrome などで、アプリとしてインストールしたときに使われる。

- `icons/iconparty-512.png`: 丸の外が透明
- `icons/iconparty-maskable-512.png`: 角を丸く切られる所のためのもの。白い地で、`apple-touch-icon.png` と同じ余白

## 使うときの注意

- 色は元の 16 ビット値の上位 8 ビット。`colorPalette2` の `null` は透明色。
- カーソルの「背景を反転する点」は PNG で表せないので黒にした。数は `invertedPixels`。
- メニューの文言は原文のまま (`Flip Hirozontal` も元のつづり)。桁揃えの行頭の空白だけ除いた。
  タイトルの `-sub`、`(popup)` などは元の開発用の名前で、画面に出すものではない。
- ショートカットの `command` は Mac のキー。ブラウザが先に使うもの (N、W、T など) は割り当て直しが要る。
- `submenu` の `penSize` と `eraserSize` は形を絵で選ぶメニューで、元のリソースに文言が無い。
- `titlePopup`、`font`、`dotCommandPopup` は元でも空で、実行時に中身が作られる。
- メニュー項目の使用可否は、元のアプリが実行時に切り替えるので入れていない。

## 取り出していないもの

- Mac のアイコン編集専用の画像 (`PICT` 140-142、155、`ICN#`、`icl8` など) とメニュー
  (139、154、156、157、172、174、180)。Web 版の対象外のため。
- 日本語版の速度の目印 (`PICT` 143、144)。画像ではなく、Osaka フォントで書く「速」「遅」の文字。
- `PICT` 130、138 (灰色の枠と線)。古いダイアログの飾りで、CSS で描ける単純な図形。
- `crsr` 128。ペンの大きさと色に合わせて実行時に描き直す土台で、絵としての中身が無い。
- ダイアログの文言と配置、エラーメッセージ、バルーンヘルプ、アプリのアイコン (`.icns`)。今回の対象外。
