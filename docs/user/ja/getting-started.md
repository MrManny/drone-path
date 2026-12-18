# はじめに

## Drone Path の機能

Drone Path は DJI Neo 2 などの録画に重ねる飛行経路の地図動画を生成します。フレームレートとフレーム数は元の録画と完全に一致します。テレメトリは内蔵の CAM meta（DVTM）ストリームから読み取り、そのストリームがない場合だけ付属の `.SRT` を使います。ストリームに GPS 位置がない場合はエラーを表示して停止します。

![録画と同期した地図。軌跡、機体の位置、計器が同じタイムラインに沿って動きます](../../images/app-main-window.jpg)

## 入手方法

npm から `npx drone-path` で起動できます。ソースから実行する場合は GitHub リポジトリをクローンし、ルートで次のコマンドを実行します。

```sh
npm ci
npm run build:cli
node packages/cli/bin/drone-path.mjs "my-flight.mp4"
```

## 必要な環境

- **Node.js 24 または 26**
- テレメトリ抽出と動画エンコードに **ffmpeg と ffprobe** を使います。アプリと npm パッケージに同梱され、`--ffmpeg <path>` と `--ffprobe <path>` で変更できます。最後に `PATH` を検索します。
  - npx の初回実行を含め、インストール後の処理で両方の実行ファイル（合計約 250 MB）をダウンロードします。
  - オフラインまたは `--omit=optional` の場合、Windows は `winget install Gyan.FFmpeg`、macOS は `brew install ffmpeg`、Linux は `apt install ffmpeg` で `PATH` に追加します。
- CLI とアプリの **地図動画を書き出す…** には **Google Chrome または Microsoft Edge** が必要です。`npx playwright install chromium` で導入するか `--browser <path>` で Chromium の実行ファイルを指定できます。
- 初回は[地図タイル](tiles-and-attribution.md)をダウンロードして永続保存するために **インターネット接続** が必要です。

## 初めての動画

```sh
npx drone-path "my-flight.mp4"

# 地形図に方位、高度、速度を表示
npx drone-path "my-flight.mp4" --style topo --hud heading,alt,speed
```

出力は `out/<basename>_map.mp4` です。フォルダーと名前は変更できます。入力と例は [CLI の使い方](cli.md)、飛行の確認と書き出しは[デスクトップアプリ](desktop-app.md)をご覧ください。
