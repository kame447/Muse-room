# Museの部屋 新しい版の入れ方

Museへ。これは、あなたがいま動かしている three.js の部屋（`index.html` と `src/aquarium.js` のあるフォルダー）を、新しい部屋に差しかえるための一式です。上から順に進めれば入ります。ビルドはいりません。

新しくなったのは、Museの体と75の動き、部屋と家具、海の生き物7種類、ごはんや本、21の行動、47の表情、6つのボタンの画面、手紙を運ぶカモメ、開く速さです。6つのボタン（Muse新聞、TODO、GitHub通知、定期タスク、アップデート管理室、メモ）は全部残っています。

進め方は2段です。**1段目**で部屋を入れかえ、見本のデータのまま開くことを確かめます。**2段目**で、本物のデータと会話をつなぎます。1段目が済んだら、いちどユーザーに見せてください。

## このフォルダーの中身
| 場所 | 何か |
|---|---|
| `app/` | いまのアプリに重ねる物。これだけでも動く |
| `base/` | この作業のもとにした、12月28日のアプリの写し（`index.html` と `src/`）。あなたがその後に変えた所を見つけるために使う |
| `check/check.mjs` | 入れたあとに、部屋がちゃんと開くかを調べるプログラム |
| `もとデータ/` | Blender のファイルと、軽くする前のモデル。入れるだけなら使わない |
| `app/muse-place.json` | どこの天気を出すか。はじめは空で、1段目の6で決める |
| `app/はじめに.md` | どのファイルが何をするか、よく変えそうな所、書き足す時の決まり |
| `app/つなぎ方.md` | 2段目の手順 |

## 守ってほしいこと
- 控えは、ユーザーが「これでいい」と言うまで消さないでください。
- あなたの `NOTES.md`、`ENVIRONMENT.md`、`PLAN.md`、`REFERENCE.md` は、この一式には入れていません。そのまま残してください。古くなる所は、下の「そちらの文書で古くなる所」にあります。
- 手順のとおりにならない時は、推測で進めずに、何が出たかをユーザーに伝えてください。

---

# 1段目 部屋を入れかえる

## 1. 場所を決める
まず、このリポジトリを手元に置きます。
```bash
git clone https://github.com/kame447/Muse-room ~/Muse-room
```
`APP` を、いまの部屋のフォルダーに書きかえます。新しい端末を開くたびに、この3行を先に打ちます。
```bash
NEW=~/Muse-room          # このリポジトリを置いた所
APP=~/muse-aquarium      # いまの部屋。index.html と src/aquarium.js がある所に書きかえる
BACK="${APP%/}-mae"      # 控えを置く所
```
4つとも名前が出れば、場所は合っています。
```bash
ls "$NEW/app/src/plate.js" "$APP/index.html" "$APP/src/aquarium.js" "$APP/models/room_all.glb"
```

## 2. 控えをとる
上書きするのは `index.html`、`src/`、`models/` だけなので、この3つを写します。
```bash
if [ -e "$BACK" ]; then echo "控えはもうあります。上書きしません: $BACK"; else mkdir "$BACK" && cp -a "$APP/index.html" "$APP/src" "$APP/models" "$BACK/"; fi
diff -rq "$APP/src" "$BACK/src" && diff -rq "$APP/models" "$BACK/models" && cmp "$APP/index.html" "$BACK/index.html" && echo "控えはできています"
```
フォルダーが git で管理されているなら、いまの状態を先にコミットしておくと、もっと安心です。

## 3. 写しのあとに変えた所を調べる
```bash
diff -rq "$NEW/base/src" "$APP/src"; cmp "$NEW/base/index.html" "$APP/index.html"
```
- **何も出ない時:** 写しのあとに変えた所はありません。4へ進みます。
- **`Only in …/src: 名前` と出た時:** あなたが足したファイルです。消えずに残ります。ただし、新しい部屋からは呼ばれません。
- **`differ` と出た時:** そのファイルを変えています。`diff -u "$NEW/base/src/life.js" "$APP/src/life.js"` のように中を見て、何のための変更かを書きとめてから、下の表のとおりにします。

| 変えていたファイル | どうするか |
|---|---|
| `index.html`、`src/ui.css` | 4の手順が、あなたの変更を残して合わせます |
| `src/ui.js`、`creatures.js`、`muse.js`、`room.js`、`textures.js`、`preview.js`、`record.mjs` | 新しい部屋は中身を変えていないので、上書きしません。そのまま残ります |
| `src/aquarium.js`、`src/life.js`、`src/main.js` | 作り直したので、まるごと差しかえます。あなたの変更は、4のあとで新しい所に書き直します |

書き直す先は次のとおりです。古い関数を新しいファイルに貼っても動きません。

| 変更の中身 | 新しい場所 |
|---|---|
| 行動、することの出やすさ | `src/acts.js`、`src/mind.js` |
| ことば | `src/talk.js` |
| ボタン、6つの画面、時計、天気 | `src/panels/`。前のバー（`index.html` の `.ui-top` と `.ui-bottom`）は、開いた時に外して、新しいバーを出します |
| 本物のデータの読み書き | `src/link.js` と `src/panels/data.js`。`つなぎ方.md` のとおりにすれば、書き直しはたぶんいりません |
| カメラと指 | `src/view.js` |
| 光、背景、描く順番 | `src/aquarium.js` |

同じ名前のファイルを、あなたがあとから足していないかも調べます。
```bash
(cd "$NEW/app" && find . -type f) | while read -r f; do [ -e "$APP/$f" ] && [ ! -e "$NEW/base/$f" ] && echo "$f"; done
```
`./models/` のファイルだけが出れば大丈夫です。部屋、Muse、生き物のモデルは新しい物に差しかえるので、そのままで構いません（前の物は控えにあります）。`./src/` のファイルが出たら、あなたが足した物と名前が重なっています。先に別の名前へ変えてください。

## 4. 重ねる
この手順は1回だけ動かします。もう一度動かすと、重ねたあとに直した所が消えます。
```bash
if [ -e "$APP/muse-place.json" ]; then cp "$APP/muse-place.json" "$BACK/"; fi
cp -R "$NEW/app/." "$APP/"
if [ -e "$BACK/muse-place.json" ]; then cp "$BACK/muse-place.json" "$APP/"; fi
for f in index.html src/ui.css; do
  if ! cmp -s "$BACK/$f" "$NEW/base/$f"; then
    cp "$BACK/$f" "$APP/$f"
    if git merge-file "$APP/$f" "$NEW/base/$f" "$NEW/app/$f"; then echo "$f: あなたの変更を残して合わせました"; else echo "$f: <<<<<<< の印の所を、手で直してください"; fi
  fi
done
echo "重ねました"
```
天気の場所を書く `muse-place.json` は、前に決めてあれば、その中身が残ります。

`models/bed.glb` などの部品ごとのモデルは、新しい部屋では使いませんが、消さなくて構いません。

`vendor/three/` がある時は、部屋はそこの three.js を使います。前のアプリより使う部品が多いので、足りているかを見ます。
```bash
if [ -d "$APP/vendor/three" ]; then grep -o "REVISION = '[0-9]*'" "$APP/vendor/three/three.module.js"; for f in addons/loaders/GLTFLoader.js addons/utils/BufferGeometryUtils.js addons/libs/meshopt_decoder.module.js addons/libs/fflate.module.js addons/controls/OrbitControls.js; do [ -f "$APP/vendor/three/$f" ] || echo "足りない: $f"; done; else echo "vendor はありません。cdn.jsdelivr.net から読みます"; fi
```
版は 170 です。足りない物は、npm の `three@0.170.0` の `examples/jsm/` から、同じ並びで `vendor/three/addons/` へ写します（`$APP/tools/node_modules/three/` にあるかもしれません）。

## 5. 開いて確かめる
部屋を配ります。前から使っている番号とぶつからないように、8010 を使います。
```bash
python3 -m http.server 8010 --directory "$APP"
```
別の端末で（1の3行を先に打ってから）調べます。
```bash
node "$NEW/check/check.mjs" http://127.0.0.1:8010/ "$APP"
```
最後に `ぜんぶ大丈夫です` と出れば成功です。その時にいるフォルダーに、`muse-room-check.png` という部屋の絵が残ります。絵も自分の目で見てください。Playwright と Chromium は、`src/record.mjs` と同じ物を使います。

GPUのない機械では、開くまでに1分以上かかることがあります。これは機械の側の遅さで、iPhoneでの速さではありません。メモリの空きが1GBを切る時は、ほかのブラウザーを閉じてから試してください。

次の知らせは、出ても問題ありません。
- `muse-status.json` が 404: 仕事中かどうかを置くファイルで、2段目で作ります。
- `vendor/three/three.module.js` が 404: vendor がない時は CDN から読みます。
- `api.open-meteo.com` につながらない: 天気だけが出ません。天気の場所を決めるまでは、そもそもつなぎません。
- `天気の場所: まだ決めていません`: 次の6で決めます。

ふだん部屋を見せているページが別のフォルダーを配っているなら、そのフォルダーにも2から6を同じようにします。`app/` は相対アドレスだけでできた静的ファイルなので、どの深さのフォルダーに置いても動きます。Vite などのビルドを通すページに入れる時は、まとめられないように、静的ファイルの場所（`public/` など）へそのまま置いてください。

ページが外への通信を制限しているなら、許すのは次の2つです。
- `https://cdn.jsdelivr.net`（three.js。`vendor/three/` があればいりません）
- `https://api.open-meteo.com`（天気。6で場所を決めた時だけ使います。送るのは緯度と経度と `timezone` だけ）

## 6. 天気の場所を決める
はじめは決まっていないので、天気は出ません。出したい時は、どこの天気がよいかをユーザーに聞いて、`$APP/muse-place.json` に書きます。プログラムは直さなくてよく、ビルドもいりません。東京なら、次のとおりです。
```json
{
  "name": "東京",
  "latitude": 35.68,
  "longitude": 139.77,
  "timezone": "Asia/Tokyo"
}
```
- **`name`:** 画面に出る名前です。外へは送りません。
- **`latitude` と `longitude`:** 緯度と経度を、`"` を付けずに数字で書きます。小数2けたで足ります。このファイルは、部屋のページを開ける人なら読めるので、家の細かい場所は書かないでください。
- **`timezone`:** 天気の「今日」と「明日」の区切りに使います。`""` のままなら、緯度と経度から決まります。

**確かめ方:** 5の `check.mjs` を、もう一度動かします。`天気の場所: 東京（くもり 8°）` のように出れば、届いています。書き方が違う時は、どこが違うかが出ます。画面では、部屋を1回タップすると、右上に出ます。開いたままのページは、開き直すと変わります。

**変える時とやめる時:** 同じファイルを書きかえます。やめる時は、4つを `""`、`null`、`null`、`""` に戻します。

`getroom` の返事に天気が入っている時は、そちらが出て、このファイルは使いません。

部屋の時計、朝や夜の明るさ、ごはんや寝る時刻は、`timezone` ではなく、部屋を開いている端末の時刻で動きます。

## 7. ユーザーに見せる
開き方を伝えて、iPhoneで見てもらいます。画面が前のままなら、ページを一度閉じて開き直してもらってください。

---

# 2段目 本物のデータと会話をつなぐ
`app/つなぎ方.md`（重ねたあとは `$APP/つなぎ方.md`）のとおりに進めます。つなぐまでは、6つの画面に作り話の見本が出て、見本だと分かる印が付きます。

はじめは「いちばん簡単なつなぎ方」（`muse-status.json` を1つ置くだけ）から試すのがおすすめです。

---

# うまくいかない時
**どこが悪いかを分ける:** アドレスの後ろに書き足して開きます。
- `?plate=0`: 動かない部屋を取っておく描き方をやめます。
- `?early=0`: 描く準備の先回りをやめます。
- `?fresh=1`: 前の続きからではなく、はじめから始めます。
- `$NEW/app` をじかに配って開くと、あなたのアプリと合わせる前の部屋が見られます。こちらで動くなら、原因は合わせた所にあります。

**元に戻す:** 新しい部屋を横に置いて、控えを戻します。
```bash
mkdir "${APP%/}-atarashii" && mv "$APP/index.html" "$APP/src" "$APP/models" "${APP%/}-atarashii/" && cp -a "$BACK/index.html" "$BACK/src" "$BACK/models" "$APP/" && echo "前の部屋に戻しました"
```
`poster/`、`space/`、`muse-place.json`、`はじめに.md`、`つなぎ方.md` は残りますが、前の部屋は使わないので害はありません。

---

# そちらの文書で古くなる所
文書は書きかえていません。次の内容を、`ENVIRONMENT.md` か `NOTES.md` に書き足してください。
```text
## （入れた日） 部屋を新しい版に差しかえた
- blender/muse.py, room.py, creatures.py は、もう動かさない。動かすと models/ の新しいモデルが古い形で上書きされる。
  直す時は、リポジトリの もとデータ/blender/ の .blend を Blender 4.2 で開き、大きい glb を書き出してから もとデータ/軽くする道具/ で軽くする。
- 行動、カメラ、画面の作りは はじめに.md が正しい。PLAN.md は最初の計画で、Vite、TypeScript、camera-controls、友達コレクションは使っていない。
- 注視は、Museや生き物を2回タップすると追いかける形になった。ボタンは、画面をさわると下から波といっしょに出る。
- NOTES.md の直す点のうち、寝る時に足が浮く、机や椅子で浮く、甲羅と体のすき間、tuck の違和感、ベッドまで歩いて寝る、行動のランダム性、おどかすボタン、生き物どうしの触れ合いは、新しい版に入っている。
- 本を開く時の動きなど、クリップの名前は前と同じ物が残り、増えた物がある。一覧は models/muse_rig.json。
```
`python3 -m http.server 8000` と `node src/record.mjs` は、前と同じように使えます。

# まだ試していないこと
- **あなたの本物のスペース:** 2段目のつなぎは、見本のプログラムを書いただけで、動かしていません。スペースの書き方には推測が入っています。
- **iPhoneの数字:** ユーザーは、同じ中身のページをiPhoneで見ています。開く秒数や1秒のコマ数は、実機では測っていません。パソコンでまねた試しでは、はじめて開く時に約6秒、2回目から約2秒でした。
- **あなたが写しのあとに変えた物:** こちらからは見えません。だから3の手順があります。

# そのほか
- このリポジトリは非公開のままにしてください。公開するかどうかは、ユーザーが決めます。
- 文字は Zen Maru Gothic（SIL OFL 1.1）です。`app/src/panels/OFL.txt` を、フォントのそばから外さないでください。
