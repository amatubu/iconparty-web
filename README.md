# IconParty Web版

macOS 向けのドット絵ツール [IconParty](https://github.com/amatubu/iconparty) を、ブラウザで動くように作り直したものです。
元のコードは移植せず、仕様だけを引き継いでいます。
対象はパソコンとタブレットです。

## 動かし方

ビルドも追加パッケージも要りません。ES モジュールを使うため、ファイルを直接開くのではなく Web サーバーを通して開きます。

```sh
npm start        # python3 -m http.server 8000 と同じ
```

ブラウザで <http://localhost:8000/> を開きます。テストは `npm test` (Node.js 22 以降) です。

## マニュアル

使い方は [manual/](manual/index.html)、オリジナルとの違いは [manual/differences.html](manual/differences.html)、30年の歩みは [manual/history.html](manual/history.html) にあり、画面の「?」から開けます。
機能を足したり変えたりしたら、マニュアルも直します。画面を変えたら、`npm start` で動かしたまま `node tools/make_manual_images.mjs` で絵を撮り直します (Playwright が要ります)。

## 仕様のメモ

マニュアルに書かない細かい決まりです。

- 1ドットは CSS の 1px です。高解像度の画面でも、倍率 100% の表示は Web ページに置いた画像と同じ大きさに見えます。
- 取り消しは 200 回まで (メモリーが 64MB を超えると、古いものから捨てます)。
- 新しく作れる大きさは縦横 2048 ドットまで、開ける PNG は 4096×4096 相当までです。
- なげなわは、なぞった線の上のドットも選びます。
- 回転と「絵ごと拡大、縮小する」は、いちばん近いドットをそのまま使います。「明るく」「暗く」は、赤、緑、青を 34 ずつ変えます。
- 減色では、不透明度だけが違う色を同じ色と数えます。グレーと白黒は、見た目の明るさで決めます。半透明の画素は、不透明度を変えません。
- ほかのアプリで作った `.ora` のグループ、通常以外の重ね方、画像の外にはみ出した絵は、開くときに省いて知らせます。
- クリップボードを使えるのは、https か `localhost` で開いたときだけです。使えないときも、IconParty の中ではコピーと貼り付けができます。
- 半透明の画素は、PNG 以外の画像を開いたときや、ほかのアプリに渡したときに、色がわずかにずれることがあります。
- ブレンドパレットのファイルには、今の前景色と1つ前の前景色を残します。ロックしているときは、ロックした中身を残します。
- マウスのホイールとトラックパッドは、ブラウザから届く値の特徴で見分けています。Magic Mouse はトラックパッドと同じ形で届くため、スクロールは表示の移動になります。
- `Tab` は、マウス、ペン、指を使ったあとは色を戻すキー、それまではボタンの間を移動するキーです。`Shift` + `Tab` を押すと、次に画面を押すまで移動のキーに戻ります。
- ページを開いた直後の絵は、最後に「新規」で使った大きさと背景で始めます。「背景色」を選んでいたら、今の背景色で塗ります。まだ「新規」を使っていなければ、96×64 の白です。
- 倍率は、自分で最後に選んだものを覚えます。ページを開いたときは、96×64 までの絵ならその倍率のまま始め、それより大きい絵は収まるまで縮小します。画像を開いたときも、収まらなければ縮小します。縮小した倍率は覚えません。

## 画面の配置

左に道具とその設定、中央に絵、下に色を置きます。色の並べ方は画面の幅と、マウスか指かで変わります (`css/app.css`)。

- 幅の広いパソコン: 全部の色を1段に並べる
- 横に持ったタブレット、狭いウィンドウ: お気に入りと「RGBとグレー」を切り替える。タブレットではブレンドパレットを右に置く
- 縦に持ったタブレット、さらに狭いウィンドウ: 216色の下に残りの色を並べる

プレビューとレイヤーの一覧は、画面の上に浮かぶ小窓です。初めは中央の絵の右上に置きます。横に持ったタブレットでは、レイヤーの一覧をブレンドパレットの下に固定します。

不透明度は前景色とブレンドパレットの間、くり返す形は左の「大きさ」の下、塗りの模様も左、図形、ぼかし、減色、点描、風は上の「効果」メニュー、文字は上のボタンに置きます。低い画面では、メニューを2列にします。

## 構成

- `src/bitmap.js`、`src/drawing.js`、`src/history.js`、`src/editor.js`: 画面に依存しない編集の処理
- `src/layers.js`: レイヤーと、その重ね合わせ
- `src/selection.js`: 選択範囲の形
- `src/patterns.js`、`src/pattern-picker.js`: 塗りの模様と、それを選ぶマス目。元の模様は `assets/patterns.json`
- `src/repeat.js`、`src/shape-picker.js`、`src/shape-dialog.js`: くり返し線と、形を選ぶマス目、形を作る画面
- `src/figure.js`、`src/figure-dialog.js`: 図形の線と、図形を決める画面
- `src/blur.js`: ぼかし
- `src/reduce.js`、`src/reduce-dialog.js`: 減色と、その種類を決める画面。絵に合わせて色を選ぶ処理は `src/adaptive-palette.js`
- `src/pointillize.js`、`src/wind.js`、`src/choice-dialog.js`: 点描と風と、その選び方を決める画面
- `src/text.js`、`src/text-dialog.js`: 文字を絵にする処理と、文字を入れる画面
- `src/transform.js`、`src/rotate-dialog.js`: 反転と回転と、角度を決める画面
- `src/resize.js`、`src/size-dialogs.js`: 画像サイズの変更と、新規作成と画像サイズの画面
- `src/view.js`、`src/wheel.js`: 表示と、マウス、ペン、指の入力
- `src/preview.js`、`src/layer-panel.js`: プレビューとレイヤーの一覧の小窓。動かす処理は `src/floating-window.js`
- `src/palette/`: カラーパレット、ブレンドパレット、お気に入り
- `src/png/`、`src/ora/`: PNG と OpenRaster の読み込みと保存
- `src/image-file.js`、`src/image-size.js`、`src/shrink-dialog.js`、`src/animation.js`: PNG 以外の画像の読み込みと、大きい画像を縮小して開く画面
- `src/file-access.js`: ファイルの選択、上書き保存、ダウンロード
- `src/system-clipboard.js`: ほかのアプリとの、クリップボードのやりとり
- `src/settings.js`、`src/storage.js`: 設定の保存
- `src/main.js`: 画面の部品とのつなぎ込み

色は `{r, g, b}`、透明は `null` で、不透明度 (1〜255) は色と分けて持ちます。画像は ImageData と同じ並びです。

## バージョン

画面の右上に番号を出します。版ごとの内容は [CHANGELOG.md](CHANGELOG.md) にまとめます。
番号を変えるときは、`package.json`、`index.html`、`CHANGELOG.md` の 3 か所を直します。そろっていないとテストが失敗します。

## ライセンス

元の IconParty と同じ、2条項 BSD 型のライセンスです。条文は [LICENSE](LICENSE) にあります。
