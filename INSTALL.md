# MyBlock の入れ方（Mac / Windows・パソコンの Chrome 用）

広告ブロッカーの拡張機能です。1回入れれば、あとは1時間ごとに自動で新しくなります。
所要時間: 5〜10分

---

## Mac

### 1. ダウンロードして置く
1. このページの上にある緑の **「Code」** →「**Download ZIP**」
2. ダウンロードした zip をダブルクリックして展開
3. 出てきた `myblock-main` フォルダの名前を **`MyBlock`** に変える
4. Finder で **ホームフォルダ**（家のマーク。`Command＋Shift＋H` で開く）に移す
   - 「ダウンロード」「デスクトップ」「書類」には置かないでください（自動更新が動かなくなります）

### 2. Chrome に入れる
1. Chrome のアドレス欄に `chrome://extensions` と入れて開く
2. 右上の **「デベロッパー モード」** を ON
3. 左上の **「パッケージ化されていない拡張機能を読み込む」** → ホームフォルダの `MyBlock` を選ぶ
4. MyBlock の **「詳細」** を開いて、次の2つを ON
   - **「ユーザー スクリプトを許可」**（YouTube・Twitch・各サイトの対策に必要）
   - **「シークレット モードでの実行を許可する」**（シークレットでも使う場合）
5. 右上のパズルのアイコン → MyBlock の 📌 でツールバーに固定

### 3. 自動更新を入れる（1回だけ）
1. 「ターミナル」を開く（`Command＋Space` で「ターミナル」と入力）
2. 次の1行を貼り付けて Enter
   ```
   bash ~/MyBlock/updater/install-updater.sh 50U2021/myblock
   ```
3. 「入れました。」と出れば完了

---

## Windows

### 1. ダウンロードして置く
1. このページの上にある緑の **「Code」** →「**Download ZIP**」
2. ダウンロードした zip を右クリック →「**すべて展開**」
3. 出てきた `myblock-main` フォルダの名前を **`MyBlock`** に変える
4. `C:\Users\（自分の名前）\` の中に移す（エクスプローラーのアドレス欄に `%USERPROFILE%` と入れると開けます）

### 2. Chrome に入れる
Mac の「2. Chrome に入れる」と同じです（選ぶフォルダは `C:\Users\（自分の名前）\MyBlock`）。

### 3. 自動更新を入れる（1回だけ）
1. `MyBlock` → `updater` フォルダを開く
2. **`install-updater-windows.cmd`** をダブルクリック
   - 「Windows によって PC が保護されました」と出たら「**詳細情報**」→「**実行**」
3. 黒い画面に「**Installed.**」と出たら完了。何かキーを押して閉じる
   - 1時間に1回、黒い画面が一瞬出ることがあります（更新の確認です）

---

## 使い方
- 普段は何もしなくて大丈夫です
- ツールバーの MyBlock のアイコンを押すと、止めた数や設定が見られます
- 表示が崩れるサイトがあったら: アイコン → 一番上のスイッチを OFF → ページを読み込み直す

## やめる時
- Chrome: `chrome://extensions` で MyBlock を「削除」
- 自動更新: Mac は `bash ~/MyBlock/updater/uninstall-updater.sh`、Windows は `updater` の `uninstall-updater-windows.cmd` をダブルクリック
- 最後に `MyBlock` フォルダを削除
