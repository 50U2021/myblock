# MyBlock — 自家製の広告ブロッカー（パソコンのChrome用）

**入れ方は [INSTALL.md](INSTALL.md)（Mac / Windows）**

更新: 2026-11-29

パソコン（Mac / Windows）のChromeに入れる、自分専用の拡張機能。

## 中身
| 機能 | しくみ |
|---|---|
| 広告ドメインのブロック | MyDNSと同じリスト（HaGeZi Pro・AdGuard DNS filter、計約43万ドメイン）を、Chromeの標準のブロック機能（declarativeNetRequest）のルールに変換。広告・トラッカーの読み込みをChromeの中で止める |
| サイトごとの広告対策（v4.0〜） | AdGuard の Base filter と日本語フィルタの「ページの中のルール」をそのまま使う。約3.6万サイト向けの広告枠の非表示・スタイル、サイトごとのスクリプト（広告ブロッカー検知の無効化など）、どのサイトにも使う広告枠（ページにある class / id のぶんだけ）。1時間ごとに AdGuard の新しい版を確認して取り込む。スクリプトの実行には「ユーザー スクリプトを許可」が必要 |
| AdGuard の通信のルール（v4.1〜） | AdGuard が自分で Chrome 用に変換した Base filter・日本語フィルタの通信のルール（約7.8万本。広告の取り口の住所、例外、広告スクリプトの代わりに空の部品を返す redirect など）。`node scripts/build-dnr.mjs` で取り込む |
| 別タブで開く広告（v4.1〜） | ページが開いた新しいタブの行き先が AdGuard の $popup ルールか、ブロックリストの広告ドメインなら、開いて10秒以内の転送も含めて閉じる |
| YouTube | AdGuard の公開ルール（AdGuard Base filter, GPL-3.0）の YouTube 向けの部分を、そのまま動かす。動画を開く通信を書き換えて広告そのものを付けさせない、再生前の待ちを縮める、広告ブロッカー検知を空にする、など。同梱の版で動き、1時間ごとに AdGuard の新しい版を確認して、YouTube の分が変わっていたら取り込む |
| Twitch | 広告の区間を「Android アプリ向け（mobile_feed）」の広告なし・高画質の映像で埋める。画面上の広告は Twitch 自身の広告係に断らせる（scamorza/TwitchAdBlock の vaft 2.2.4 を組み込み。MITライセンス） |
| ポップアップ | 今いるサイトの状態（保護中／OFF）と、このページ・今日・累計で止めた数。サイトごとのOFF（切り替えたら「読み込み直す」ボタンが出る）、YouTube・Twitch・広告枠の対策と各リストのON/OFF |
| アイコン | 「止まれ」の八角形に斜線。OFFにしたサイトでは灰色になる。数字はそのタブで止めた数 |

## YouTube: AdGuard の新しい版だけを見張る（v3.0〜）
YouTube が広告ブロッカーへの対策を変えると、AdGuard のチームが公開ルールを直す（過去1年で YouTube 関連の変更は61回）。
MyBlock は YouTube の様子を見張らない。見張るのは **AdGuard の新しい版が出たかどうか** だけ。

- **同梱の版:** MyBlock を作った日の AdGuard のルール（`src/yt-adguard.js`）。拡張機能の中のファイルなので、何もしなくても動く
- **新しい版の確認:** 1時間ごと。変わっていなければ「変わっていません」(304) が返るだけで、本文はダウンロードしない
- **取り込み:** AdGuard の版が上がっても、YouTube の分は同じことが多い。YouTube の分が同梱と違う時だけ、新しい版に切り替わる
- **取り込みには許可が1回だけ必要:** `chrome://extensions` → MyBlock の「詳細」→ **「ユーザー スクリプトを許可」をON**。OFFの間も同梱の版で動く（ポップアップに案内が出る）
- **ページには AdGuard のルール以外で手を出さない（v3.0.1〜）:** 広告枠を自前で隠す・流れた広告を早送りする、はやめた（AdGuard はどちらもしない。YouTube はおとりの広告枠が隠されたかを調べて検知する）。共通の「広告枠を隠す」も YouTube では動かさない（AdGuard の `@@||www.youtube.com^$generichide` と同じ）
- **数えるだけ:** ルールをすり抜けて広告が流れた回数と、広告ブロッカーの警告が出た回数をポップアップに出す

ポップアップの「YouTube（AdGuard のルール）」で、使っている版（同梱／取り込んだ最新）、最新との差、最後の確認、すり抜けた広告の回数が見られる。「今すぐ確認」でその場で確認できる。

### AdGuard と同じにしたこと（v2 までとの違い）
| | v2 まで | v3 |
|---|---|---|
| ページの中のルール | 内蔵の自作版（「ユーザー スクリプトを許可」がOFFの時）。書き換えが YouTube から見抜ける作りで、YouTube が JSON.parse を書き換え禁止にすると広告を消せなかった | AdGuard のルールそのもの（許可がなくても同梱の版） |
| 広告の映像の通信 | 止めていた（`ctier=L`） | 止めない。AdGuard がこれを止めるのは、ページの中のルールが使えない iPhone の Safari などだけ |
| YouTube から Google の広告サーバーへの通信 | doubleclick・googlesyndication などを広く許可 | AdGuard と同じく止める。`ad_status.js` など AdGuard が例外にしているものだけ通す |
| 遅い・広告が出た時 | 過去の世代に切り替え・ページを自動で読み込み直し | しない（AdGuard の新しい版を待つ） |
| 流れた広告・広告枠 | 最後まで早送り、自前の一覧で広告枠を隠す | 何もしない（AdGuard と同じ）。回数を数えるだけ |

### 同梱の版を作り直す（MyBlock を新しく配る時）
```bash
cd myblock-chrome
node scripts/build-yt-bundle.mjs
```
AdGuard の最新のフィルタ（`FiltersRegistry/platforms/extension/chromium-mv3/filters/2.txt`）から YouTube 向けのルールを取り出して、`src/yt-adguard.js` と `rules/yt-adguard.json` を作り直す。

## 自動更新（v3.1〜、Mac）
MyBlock 本体の修正も、手で入れ替えずに入るようにする仕組み。
1. 新しい版は GitHub の置き場所（公開リポジトリ）に置く
2. Mac の「更新係」（`updater/myblock-update.sh`、launchd で1時間ごと＋ログイン時）が、置き場所の `manifest.json` の版を見る。手元と違えば丸ごとダウンロードして `myblock-chrome` フォルダを差し替える（`_metadata` は残す）。記録は `~/Library/Logs/myblock-updater.log`
3. MyBlock は1分ごとに自分のフォルダの版を見て、変わっていたら自分で読み込み直す（🔄 と同じ）

入れ方（1回だけ。ターミナルで）:
```bash
bash ~/（MyBlockを置いた場所）/myblock-chrome/updater/install-updater.sh あなたのGitHub名/myblock
```
外す時: `bash .../updater/uninstall-updater.sh`

### Windows の場合
1. https://github.com/50U2021/myblock の「Code」→「Download ZIP」。展開した `myblock-main` を `MyBlock` に名前を変えて、ユーザーフォルダ（`C:\Users\名前\MyBlock`）に置く
2. Chrome の `chrome://extensions` → デベロッパーモードON →「パッケージ化されていない拡張機能を読み込む」で `MyBlock` を選ぶ →「詳細」で「ユーザー スクリプトを許可」をON
3. `MyBlock\updater\install-updater-windows.cmd` をダブルクリック（タスク スケジューラに1時間ごとの確認を登録。管理者の権限は不要）。記録は `%LOCALAPPDATA%\MyBlock\updater.log`
外す時: `uninstall-updater-windows.cmd` をダブルクリック

## 更新する時（v1.0 → v1.1 など）
新しいフォルダで古い `myblock-chrome` を置き換え → `chrome://extensions` で MyBlock の 🔄 を押す。設定と数はそのまま残る

## 入れ方（3分）
1. このフォルダ（`myblock-chrome`）をパソコンの好きな場所に置く（`myblock-chrome.zip` なら展開する）
2. Chromeのアドレス欄に `chrome://extensions` と入れて開く
3. 右上の **デベロッパーモード** をON
4. **「パッケージ化されていない拡張機能を読み込む」** → `myblock-chrome` フォルダを選ぶ
5. 右上のパズルのアイコン → MyBlock の📌でツールバーに固定
6. Twitch・YouTubeを開いていたタブは読み込み直す

## 使い方
- 普段は何もしなくていい。アイコンの数字がそのタブで止めた数
- 表示が崩れる・動かないサイトがあったら: アイコン → 一番上のスイッチをOFF → ページを読み込み直す
- Twitchで映像がおかしくなる時: アイコン →「Twitch」をOFF（広告は出るようになる）

## リストの更新（月1回くらい）
```bash
cd myblock-chrome
node scripts/build-rules.mjs
```
そのあと `chrome://extensions` で MyBlock の 🔄（再読み込み）を押す。Node.js（nodejs.org）が必要。

## 正直な限界
- **YouTube:** AdGuard のルールと同じ強さ。AdGuard が直すまでの数時間は、広告や遅れが出ることがある。「ユーザー スクリプトを許可」がOFFだと、新しい版は MyBlock を作り直すまで入らない
- **Twitch:** 組み込んだ vaft は、元のプロジェクトが 2026-03-05 に開発を終えている。今の Twitch で効くかは、実際の配信では確かめられていない。広告の間、映像が少し止まる・画質が下がることがある
- **広告枠の非表示** は、誤爆しにくい共通のものだけ。サイト独自の広告枠は残ることがある
- 自分で入れた拡張機能なので、Chrome 自身は更新しない。自動更新は Mac の更新係（上の「自動更新」）が受け持つ

## 確認したこと（Chromium に実際に読み込んで自動テスト）
- Google広告・nend（国内）の読み込みが「拡張機能によってブロック」になり、普通の画像は通る
- 広告枠は隠れて、本文は見える
- YouTube（本物そっくりの試験ページ。本物の YouTube ではない）: 最初の動画情報・動画を開く通信・JSONの読み込みから広告の項目が消える。17秒待ちが縮む。広告ブロッカー検知の処理が呼ばれない。書き換えた fetch・JSON.parse が「元のまま」に見える。おすすめ欄の広告枠が隠れる
- YouTube の通信: `ad_status.js` は通り、doubleclick・googlesyndication・YouTube 自身の広告用の通信（/pagead/・途中広告の取得）は止まる。動画の映像は止まらない
- AdGuard の新しい版: 1回目は取り込み、2回目以降で変わっていなければ本文をダウンロードしない（304）。YouTube の分が違う版が出たら、許可がONなら切り替わり、OFFなら同梱のまま案内が出る
- Twitch: 対策のスクリプトがエラーなく読み込まれる（本物の配信での効果は未確認）
- サイトごとのOFF、リストのOFF、YouTube対策のOFFが、それぞれ正しく効く

## ファイル
```
manifest.json            拡張機能の設定
rules/                   ブロックリストから作ったルール（scripts/build-rules.mjs で作り直す）と、同梱の AdGuard ルールの情報
src/background.js        ON/OFF に合わせてルールとスクリプトを切り替える
src/cosmetic.js          ページにある class / id を知らせる（どのサイトにも使う広告枠のため）
src/sites.js             サイトごとの広告対策（ページを開いた瞬間にルールを入れる・新しい版の確認）
src/adguard-sites.js     AdGuard のフィルタからページの中のルールを取り出す・引く
rules/sites.json         同梱のサイトごとのルール（scripts/build-sites.mjs で作る）
src/yt-adguard.js        YouTube: 同梱の AdGuard ルール（scripts/build-yt-bundle.mjs で作る）
src/adguard-yt.js        YouTube: AdGuard のフィルタから YouTube 向けを取り出す・組み立てる
src/youtube-page.js      YouTube: 残った広告枠を隠す・すり抜けた広告の保険
src/twitch-vaft.js       Twitch: vaft（MIT、LICENSES/ に全文）
src/vendor/scriptlets.js AdGuard のルールを動かす部品 @adguard/scriptlets（GPL-3.0、LICENSES/ に全文）
src/popup.*              ポップアップ
```
