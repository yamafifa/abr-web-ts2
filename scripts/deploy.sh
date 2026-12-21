#!/usr/bin/env bash
# サーバー（EC2）で、root で動かすデプロイの手順
# GitHub Actions が SSM ドキュメント abr-web-ts2-deploy を送り、そのドキュメントが
# main のコミットに切り替えてから、このファイルを呼ぶ（くわしくは docs/deploy.md）
# 失敗したら、前に出せたコミットに戻してビルドし直す
set -euo pipefail

APP_DIR=/home/abr/abr-web-ts2
SERVICE=abr-web-ts2
# 最後に出せたコミットを覚えておく場所（戻すときに使う）
STATE_FILE=/var/lib/abr-web-ts2/deployed-commit

# 部品を入れる・ビルドするのは、アプリ専用のユーザー abr で（root で作ったファイルを残さない）
as_abr() {
  sudo -u abr env HOME=/home/abr PATH=/opt/node/bin:/usr/local/bin:/usr/bin:/bin "$@"
}

# 立ち上がって、検索の結果が出るまで待つ（2 秒おきに 30 回。返事が終わらないときに待ち続けないよう、1 回は 10 秒まで）
# DB を読めなくても / は 200 を返す（画面の枠を先に送るため）。検索できたときだけ出る「件目」の文字で見分ける
wait_ready() {
  local body responded=
  for _ in $(seq 1 30); do
    if body=$(curl -fsS --max-time 10 http://127.0.0.1:3000/); then
      responded=1
      if grep -qF '件目' <<<"$body"; then
        return 0
      fi
    fi
    sleep 2
  done
  if [ -n "$responded" ]; then
    echo "deploy: 画面は返りますが、検索の結果が出ません。data/abr.db を読めているか確かめてください（作り方は docs/data.md、ログは journalctl -u $SERVICE）" >&2
  else
    echo "deploy: アプリが応答しません（journalctl -u $SERVICE で確かめる）" >&2
  fi
  return 1
}

# if の中で呼ぶと set -e が効かないので、1 つずつ失敗を確かめる
build_and_restart() {
  as_abr npm ci --no-audit --no-fund || return 1
  as_abr npm run build || return 1
  systemctl restart "$SERVICE" || return 1 # 動かし直すのだけ root で
  wait_ready
}

main() {
  cd "$APP_DIR"
  local target prev
  target=$(as_abr git rev-parse HEAD)
  prev=$(cat "$STATE_FILE" 2>/dev/null || true)
  echo "deploy: ${target:0:7} を出します（前に出せたもの：${prev:0:7}）"

  if build_and_restart; then
    mkdir -p "$(dirname "$STATE_FILE")"
    echo "$target" >"$STATE_FILE"
    echo "deploy: 完了（http://127.0.0.1:3000/ で検索の結果が出た）"
    return 0
  fi

  echo "deploy: ${target:0:7} を出せませんでした" >&2
  if [ -n "$prev" ] && [ "$prev" != "$target" ]; then
    echo "deploy: ${prev:0:7} に戻します" >&2
    if as_abr git checkout --quiet --detach "$prev" && build_and_restart; then
      echo "deploy: ${prev:0:7} に戻しました" >&2
    else
      echo "deploy: 戻すのにも失敗しました。サーバーを手で直してください" >&2
    fi
  fi
  return 1
}

# 全体を関数にしてから呼ぶ（動いている途中で git checkout がこのファイルを書き換えても、読み終えた中身で動く）
main "$@"; exit $?
