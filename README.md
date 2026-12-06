# live-streaming-app

YouTubeのライブ配信と、このアプリ上で行う独自のライブ配信を、1つのサイトでまとめて探して視聴できるライブ配信プラットフォームです。

配信者はOBSなどの配信ソフトを使わず、ブラウザだけでカメラとマイクを使ったライブ配信を始められます。映像はWebRTC(SFU方式)でサーバーが中継し、複数の視聴者にリアルタイムで届けます。

<!--
  スクリーンショット(ここに画像を追加してください)
  例: docs/images/ フォルダに画像を置き、次のように書く
  ![トップページ](docs/images/top.png)
  ![配信画面](docs/images/live.png)
-->

## 主な機能

**視聴者向け**
- 配信中・配信予定の一覧表示(YouTube配信と独自配信をまとめて表示)
- 配信詳細ページ(タイトル・配信者情報・リアルタイム視聴者数)
- ライブ映像の視聴(独自配信はWebRTC、YouTube配信は埋め込みプレイヤー)
- 会員登録・ログイン・プロフィール編集(アイコン画像のアップロード)

**配信者向け**
- チャンネルの作成・編集(チャンネル名・アイコン・紹介文)
- 配信設定(タイトル・カテゴリ・使用デバイス)と配信開始
- ブラウザからのライブ配信(マイク・カメラのON/OFF、配信終了)
- PC・スマートフォン両対応のレイアウト

## 使用技術

| 区分 | 技術 |
| - | - |
| フロントエンド | Next.js 16 (App Router) / React 19 / TypeScript / Tailwind CSS 4 |
| バックエンド | Node.js / Express 4 / TypeScript |
| リアルタイム通信 | Socket.IO 4 |
| 映像配信 | mediasoup 3(SFU) / mediasoup-client |
| データベース | MySQL / Prisma 5 |
| 認証 | JWT(httpOnly Cookie) / bcrypt |
| 外部API | YouTube Data API v3 |
| その他 | multer(画像アップロード) / framer-motion / lucide-react |

## システム構成

```mermaid
flowchart LR
    subgraph Browser["ブラウザ"]
        V["視聴者"]
        S["配信者<br/>(カメラ・マイク)"]
    end

    subgraph Front["フロントエンド (Next.js :3000)"]
        UI["画面<br/>mediasoup-client / socket.io-client"]
    end

    subgraph Back["バックエンド (Express :3001)"]
        API["REST API<br/>認証・ユーザー・チャンネル・配信"]
        IO["Socket.IO<br/>シグナリング・視聴者数"]
        SFU["mediasoup<br/>(SFU)"]
        SYNC["YouTube同期<br/>(3分ごと)"]
    end

    DB[("MySQL")]
    YT["YouTube Data API"]

    V --> UI
    S --> UI
    UI -- "HTTP (/api, /auth)" --> API
    UI -- "WebSocket" --> IO
    S -. "映像・音声 (WebRTC)" .-> SFU
    SFU -. "映像・音声 (WebRTC)" .-> V
    IO --- SFU
    API --> DB
    SYNC --> YT
    SYNC --> DB
```

## 技術的なポイント

- **SFU方式のライブ配信**:配信者の映像をmediasoupが受け取り、各視聴者に中継します。配信者がすべての視聴者に直接送るP2P方式と違い、視聴者が増えても配信者側の負荷が増えません。
- **ストリームキーによる配信者の確認**:配信開始時にUUIDのストリームキーを発行し、映像を送る際にキーと配信者本人であることを確認します。配信終了時と配信者の切断時にキーを無効化します。
- **リアルタイム視聴者数**:Socket.IOのルーム参加者数から算出します。配信者本人や、配信詳細ページを見ているだけの人は人数から除外しています。
- **YouTube APIの利用量対策**:1日の利用回数に厳しい上限がある検索API(search.list)を使わず、チャンネルのアップロード一覧(playlistItems.list)と動画詳細(videos.list)の組み合わせで配信中・配信予定を判定しています。1チャンネルあたり1回2ユニットで済み、取得結果は3分間メモリにキャッシュします。
- **安全な認証**:JWTをJavaScriptから読めないhttpOnly Cookieに保存し、パスワードはbcryptでハッシュ化します。APIのレスポンスにはパスワードを含めません。

<!--
  開発で苦労した点・工夫した点を、自分の言葉で書くと面接で話しやすくなります。
  例: 視聴者数のカウントで配信者を除外する方法、モバイルでの配信画面のレイアウト など
-->

## ディレクトリ構成

```
live-streaming-app/
├── backend/                 # バックエンド (Express + Socket.IO + mediasoup)
│   ├── prisma/              # DBスキーマ・マイグレーション
│   ├── src/
│   │   ├── lib/             # JWT・Prisma・YouTube APIなどの共通処理
│   │   ├── mediasoup/       # mediasoupのWorker・Router
│   │   ├── middlewares/     # 認証・画像アップロード
│   │   ├── routes/          # REST API (auth / users / channels / streams)
│   │   ├── services/        # 配信一覧の取得・YouTube同期
│   │   ├── socket/          # Socket.IO (SFUシグナリング・視聴者数)
│   │   └── server.ts        # エントリーポイント
│   └── .env.example
├── frontend/                # フロントエンド (Next.js)
│   ├── app/                 # 画面 (App Router)
│   ├── components/          # UIコンポーネント
│   ├── src/hooks/           # 配信送受信・視聴者数などのカスタムフック
│   └── .env.example
└── 要件定義書.md
```

## セットアップ

### 必要な環境

- Node.js 20.9以上(Next.js 16の要件)
- MySQL 8系
- (任意)YouTube Data API v3 のAPIキー

### 1. リポジトリを取得

```bash
git clone https://github.com/daiki4525-cyber/live-streaming-app.git
cd live-streaming-app
```

### 2. バックエンド

```bash
cd backend
npm install
cp .env.example .env      # .env を開いて値を設定する
npx prisma migrate dev    # テーブルを作成
npm run dev               # http://localhost:3001 で起動
```

YouTube APIキーがない場合は、`.env` で `USE_MOCK=true` にするとYouTube連携をスキップして起動できます。

### 3. フロントエンド

別のターミナルで実行します。

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev               # http://localhost:3000 で起動
```

ブラウザで http://localhost:3000 を開きます。配信を試す場合は、カメラ・マイクの使用を許可してください。

### 環境変数

**backend/.env**

| 変数名 | 内容 |
| - | - |
| `PORT` | バックエンドのポート(既定: 3001) |
| `DATABASE_URL` | MySQLの接続先 |
| `JWT_SECRET` | JWTの署名に使う秘密鍵 |
| `YOUTUBE_API_KEY` | YouTube Data APIのキー |
| `YOUTUBE_CHANNEL_IDS` | 配信を取得するYouTubeチャンネルID(カンマ区切り) |
| `USE_MOCK` | `true` にするとYouTube同期をスキップ |
| `YOUTUBE_SYNC_INTERVAL_MINUTES` | YouTube同期の間隔(分、既定: 3) |
| `SYNC_API_KEY` | YouTube同期API(手動実行用)の管理キー |
| `ANNOUNCED_IP` | WebRTCで通知するIPアドレス(ローカルでは 127.0.0.1) |

**frontend/.env.local**

| 変数名 | 内容 |
| - | - |
| `NEXT_PUBLIC_SOCKET_URL` | Socket.IO(バックエンド)の接続先 |

## ドキュメント

- [要件定義書](./要件定義書.md):目的・機能要件・データ構成・非機能要件

## 今後の予定

- AWSへのデプロイ
- 独自配信のチャット機能(サーバー側の実装)
- 配信カテゴリの保存
- アバター画像のオブジェクトストレージ(S3など)への移行
