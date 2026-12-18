# Ultraviolet 最新版（3.2.10）→ Railway

**Ultraviolet の最新リリース 3.2.10** を Railway の 1 サービス / 1 ポートで動かす all-in-one 構成です。
`../ultraviolet-railway/` に置いてある **v3.2.8 固定版の最新版アップグレード**にあたります。

```
ブラウザ ──(1) Service Worker (/uv/sw.js) がリクエストを横取り
        ──(2) bare-mux SharedWorker → EpoxyTransport
        ──(3) EpoxyTransport がブラウザ内で TLS を終端（epoxy-tls / WASM）
        ──(4) 生 TCP を wss://<your-domain>/wisp/ へ
Railway ──(5) wisp-js が TCP を中継するだけ（HTTP は解析しない）
```

---

## 依存パッケージ（すべて最新）

| パッケージ | 版本 | 備考 |
| --- | --- | --- |
| `@titaniumnetwork-dev/ultraviolet` | **3.2.10** | 最新。3.2.8 / 3.2.9 の "broken" 指定が外れた版 |
| `@mercuryworkshop/bare-mux` | **2.1.9** | 最新。UV 3.2.10 は `^2.1.6` を要求 |
| `@mercuryworkshop/epoxy-transport` | **2.1.28** | bare-mux 2.x と使える最新（3.x は不可 → 下記） |
| `@mercuryworkshop/wisp-js` | **0.5.0** | `wisp-server-node` の公式後継（2026-09 リリース） |
| `express` | **5.2.1** | 最新メジャー |
| Node | **24** | `.nvmrc` / `.node-version` / `engines` の 3 箇所すべてで固定 |

### なぜ `epoxy-transport` は 3.0.1 ではなく 2.1.28 なのか

npm 上の latest は **3.0.1** ですが、これは bare-mux の後継である
[`@mercuryworkshop/proxy-transports`](https://www.npmjs.com/package/@mercuryworkshop/proxy-transports)
向けの API（`ProxyTransport` / `SetTransport`）で書かれています。
Ultraviolet 3.2.10 は内部的に `bare-mux@^2.1.6` の `BareClient` を使うため、
**epoxy 3.x を積むとトランスポート層の API が噛み合いません。**

実際、公式 `Ultraviolet-App`（2026-01-28 の "switch back to epoxy transport"）も
epoxy 3.x が出た後なのに `2.1.28` を明示ピンしています。
つまり **Ultraviolet 3.2.10 と組み合わせられる最新が 2.1.28** です。

> epoxy 3.x を使いたい場合は Ultraviolet ではなく
> Scramjet / Interceptor 系のプロキシに移る必要があります（別物になります）。

### なぜ `wisp-server-node` をやめて `wisp-js` にしたのか

`wisp-server-node` は npm 上で
**「security and stability issues のため deprecated、`@mercuryworkshop/wisp-js` を使え」**
と明示されています。実測でも差が出ました:

| 送信先 | `wisp-server-node@1.1.7` | `wisp-js@0.5.0` |
| --- | --- | --- |
| `127.0.0.1:8123`（ループバック） | ⚠️ ストリーム開放 | ✅ `CLOSE(HostBlocked)` |
| `10.0.0.5:80`（プライベート） | ⚠️ ストリーム開放 | ✅ `CLOSE(HostBlocked)` |
| `169.254.169.254:80`（クラウドのメタデータ IP） | ⚠️ ストリーム開放 | ✅ `CLOSE(HostBlocked)` |
| `example.com:80`（公開ホスト） | ✅ 中継 | ✅ 中継 |

旧実装は **SSRF の踏み台にできる**（Railway 内部ネットワークやインスタンスメタデータを
叩きに行ける）状態でした。wisp-js は既定で private / loopback を拒否します。

ワイヤプロトコルは同一（Wisp v1）なので、EpoxyTransport 側は何も変更不要です。
wisp-js は v2 も喋れます（`sec-websocket-protocol` の有無で接続ごとに自動判定）。

---

## v3.2.8 版との差分

| 項目 | `../ultraviolet-railway/` | このリポジトリ |
| --- | --- | --- |
| Ultraviolet | 3.2.8（npm が "broken" 指定） | **3.2.10** |
| CSS リライタ | 既知の不具合あり | **修正済み**（3.2.9 で修正） |
| bare-mux | 2.1.6 | **2.1.9** |
| epoxy-transport | 2.1.25 | **2.1.28** |
| Wisp サーバ | wisp-server-node 1.1.7（deprecated） | **wisp-js 0.5.0** |
| SSRF 防御 | なし | **private / loopback を既定で拒否** |
| HTTP フレームワーク | express 4.21.2 | **express 5.2.1** |
| Node | 20 | **24** |
| upgrade パスの検査 | `req.url.endsWith("/wisp/")` | `URL.pathname === "/wisp/"`（wsproxy 悪用防止） |
| ログレベル | 固定 | `WISP_LOG_LEVEL` で変更可能 |

---

## ファイル構成

```
ultraviolet-railway-latest/
├── package.json              # 最新バージョンを完全固定（caret なし）
├── package-lock.json         # npm ci 用（Railway のビルドを再現可能に）
├── railway.json              # Nixpacks / startCommand / 再起動ポリシー
├── Dockerfile                # 任意（node:24-alpine）
├── .nvmrc / .node-version    # Node 24
├── src/index.js              # Express 5 + wisp-js（唯一のサーバプロセス）
└── public/
    ├── index.html            # 検索ボックス + iframe
    ├── index.css             # 外部フォント/CDN 不使用（COEP 対策）
    ├── index.js              # SW 登録 → transport 設定 → iframe 表示
    ├── register-sw.js        # SW の activate 完了まで待つ登録処理
    ├── search.js             # 入力 → URL 変換
    ├── error.js              # 404 ページの復旧ボタン
    ├── 404.html              # SW 未登録時に叩かれたときの復旧ページ
    └── uv/uv.config.js       # prefix=/uv/service/（vendor 版を上書き）
```

`uv.bundle.js` / `uv.sw.js` / `sw.js` / `uv.client.js` / `uv.handler.js` は
npm パッケージ内の `dist/` を `express.static(uvPath)` で直接配信しています。
リポジトリにコピーしていないので、**バージョンを上げると自動で追随します。**

---

## Railway にデプロイする

### 方法 A: GitHub 経由（おすすめ）

```bash
cd ultraviolet-railway-latest
git init -b main
git add -A
git commit -m "Ultraviolet 3.2.10 for Railway"
git remote add origin git@github.com:<you>/<repo>.git
git push -u origin main
```

1. [railway.com](https://railway.com) → **New Project** → **Deploy from GitHub repo**
2. `railway.json` があるので **ビルド設定は不要**（Nixpacks が Node 24 を拾います）
3. **Settings → Networking → Generate Domain** で公開 URL を発行
4. （任意）**Healthcheck Path** に `/healthz`
5. `https://xxx.up.railway.app` を開いて検索

WebSocket は Railway の公開ドメインでそのまま通ります（追加設定不要）。

### 方法 B: Railway CLI

```bash
npm i -g @railway/cli
railway login
cd ultraviolet-railway-latest
railway init && railway up && railway domain && railway open
```

### 方法 C: Dockerfile

`railway.json` の `build.builder` を `"DOCKERFILE"` にするだけです。
`bufferutil`（wisp-js の依存）は musl 向けプリビルドが無いため、
Dockerfile 側で `python3 make g++` を入れています。

---

## ローカルで確認する

```bash
npm install
npm start
# -> http://localhost:8080
```

Service Worker は `localhost` なら http でも登録できるので、そのまま動きます。

### 検証済み（この環境で実行した結果）

| 確認内容 | 結果 |
| --- | --- |
| クリーンチェックアウトからの `npm ci --omit=dev` | ✅ 85 packages |
| 19 エンドポイント全て 200 + COOP/COEP 付与 | ✅ |
| `public/uv/uv.config.js` が vendor 版を上書き | ✅ 412B |
| `/wisp/` → TCP トンネル → `example.com:80` の実応答 | ✅ `HTTP/1.1 200 OK` + 868B 本文 |
| Wisp v1 互換（EpoxyTransport 2.x が使う版） | ✅ `setting up new wisp v1 connection` |
| SSRF: loopback / private / link-local を拒否 | ✅ `CLOSE(HostBlocked)` ×3 |
| `/wisp/` 以外の upgrade（`/wsproxy/host:80`）を拒否 | ✅ socket hang up |
| SIGTERM で graceful shutdown | ✅ |

---

## 環境変数

| 名前 | 既定値 | 説明 |
| --- | --- | --- |
| `PORT` | `8080` | Railway が自動注入。触らないでください |
| `WISP_LOG_LEVEL` | `INFO` | `DEBUG` / `INFO` / `WARN` / `ERROR` / `NONE` |

DB も API キーも不要です。

---

## カスタマイズ

### ストリーム数・接続先の制限

`src/index.js` の wisp 設定ブロックを編集します。

```js
wisp.options.stream_limit_per_host = 64;   // 1 クライアント IP あたりの同時トンネル数
wisp.options.stream_limit_total    = 512;  // サーバ全体
wisp.options.port_blacklist        = [25, 465, 587];  // SMTP を塞ぐ
wisp.options.hostname_blacklist    = ["example.com"];
wisp.options.allow_udp_streams     = false;           // UDP が要らないなら切る
```

既定は `stream_limit_* = -1`（無制限）です。身内向けならそのままで OK、
不特定多数に公開するなら上限を入れておくと Railway のリソースを守れます。

### prefix を変える（URL 難読化）

Service Worker が `/uv/sw.js` にあるので **スコープは `/uv/`**。
`prefix` はその配下に置いてください。

```js
// public/uv/uv.config.js
prefix: "/uv/~assets/svc/",
```

`/uv/` の外に出したい場合は SW 自体をルートへ移す必要があります:

1. `public/sw.js` を新規作成（`importScripts` は絶対パス）

   ```js
   importScripts("/uv/uv.bundle.js");
   importScripts("/uv/uv.config.js");
   importScripts("/uv/uv.sw.js");

   const uv = new UVServiceWorker();

   self.addEventListener("fetch", (event) => {
     event.respondWith(
       (async () => (uv.route(event) ? await uv.fetch(event) : await fetch(event.request)))()
     );
   });
   ```

2. `public/register-sw.js` の `const stockSW = "/uv/sw.js";` → `"/sw.js"`
3. `public/uv/uv.config.js` の `prefix` を `/~assets/svc/` に

### バージョンを上げる

```bash
npm install @titaniumnetwork-dev/ultraviolet@latest --save-exact
npm install @mercuryworkshop/bare-mux@latest --save-exact
npm install @mercuryworkshop/wisp-js@latest --save-exact
```

**`package-lock.json` も必ず一緒にコミット**してください（Railway は `npm ci` を使うため、
lock が無い／ずれているとビルドが落ちます）。

---

## トラブルシュート

| 症状 | 原因 / 対処 |
| --- | --- |
| `Failed to register service worker.` | https でアクセスしているか。`*.up.railway.app` は https なので通常 OK |
| 検索すると 404 ページが出る | SW の activate 前に iframe が遷移した。再読み込みで解消（`register-sw.js` に待機処理あり） |
| `SharedArrayBuffer is not defined` | COOP / COEP が消えている。前段に別のプロキシを挟んでいるなら headers を透過させる |
| EpoxyTransport が初期化されない | `/wisp/` の WebSocket が繋がっているか。Railway のログで `new connection on /wisp/` が出るか確認 |
| サイトに繋がらない / `CLOSE(HostBlocked)` | wisp-js が private・loopback を拒否しています（正常動作）。本当に必要なら `allow_private_ips = true` |
| ビルドで `npm ci` が失敗 | `package-lock.json` をコミメントし忘れている |
| ビルドで `bufferutil` のコンパイル失敗 | `railway.json` の builder を `DOCKERFILE` に切り替える |
| ログが多すぎる | `WISP_LOG_LEVEL=WARN`（または `ERROR`）を設定 |

---

## ライセンス / 免責

実際にインストールされる依存の license（`package.json` / `LICENSE` から確認）:

| パッケージ | ライセンス |
| --- | --- |
| `@titaniumnetwork-dev/ultraviolet@3.2.10` | MIT |
| `@mercuryworkshop/bare-mux@2.1.9` | MIT |
| `express@5.2.1` | MIT |
| `@mercuryworkshop/wisp-js@0.5.0` | LGPL-3.0-or-later |
| `@mercuryworkshop/epoxy-transport@2.1.28` | **AGPL-3.0-only** |
| `@mercuryworkshop/epoxy-tls@2.1.18-1` | **AGPL-3.0-only** |

epoxy が AGPL なので、これらをまとめて配信するこのプロジェクトは
`AGPL-3.0-or-later` にしてあります（`package.json` の `license`）。
**AGPL はネットワーク越しの利用も頒布とみなす**ため、公開ホスティングする場合は
ソース提供義務が発生します。

技術的な導入手順として提供しています。所属組織（学校・会社など）のネットワークポリシーや
利用規約、アクセス先サイトの規約、各地域の法令を遵守したうえで利用してください。
