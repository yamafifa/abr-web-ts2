[← README に戻る](../README.md)

# 自動デプロイ（CD）

main に push すると、GitHub Actions が検査（lint・型・テスト・ビルド）を動かし、通ったときだけ AWS の EC2 に自動で出します。

## 流れ

```
main に push
  └ GitHub Actions（.github/workflows/ci.yml）
      ├ test：npm ci → lint → 型の検査 → npm test → ビルド
      └ deploy（test が通り、main への push のときだけ）
          1. GitHub の身分証（OIDC トークン）を AWS に見せて、15 分で切れる一時的な鍵をもらう
          2. SSM（AWS からサーバーに命令を送る仕組み）で、EC2 に「このコミットを出して」と頼む
          3. EC2 の中で：そのコミットに切り替える → scripts/deploy.sh（npm ci → build → 動かし直す）
             動かし直したあと、画面に検索の結果が出るかを見る。DB（data/abr.db）を読めないときも失敗にする
             失敗したら、前に出せたコミットに戻してビルドし直す
          4. 終わるまで待ち、失敗したら job も失敗にする
```

- test のどれか 1 つでも失敗したら、deploy は動きません
- pull request やほかのブランチへの push では、deploy は動きません

## AWS 側に用意したもの（リージョン ap-southeast-2）

| もの | 名前 | 役割 |
|---|---|---|
| OIDC プロバイダー | `token.actions.githubusercontent.com` | GitHub の身分証を AWS が信じるための登録。受け取る相手は `sts.amazonaws.com` だけ |
| IAM ロール | `abr-web-ts2-github-deploy` | GitHub Actions がもらう権限。入れるのは `repo:yamafifa@111264564/abr-web-ts2@1487010255:ref:refs/heads/main`（このリポジトリの main）だけ |
| SSM ドキュメント | `abr-web-ts2-deploy` | サーバーで動かす決まった命令。引数はコミットの SHA（40 桁の 16 進数）だけ |
| EC2 | `abr-web-ts2`（t3.small、Ubuntu 24.04） | アプリを動かすサーバー。SSH は開けず、SSM だけで操作する |

IAM ロールでできるのは、次の 2 つだけです。

- `ssm:SendCommand`：この EC2 に、`abr-web-ts2-deploy` の命令を送る
- `ssm:GetCommandInvocation`：送った命令の結果を読む

AWS の鍵はリポジトリにも GitHub の Secrets にも置いていません。

- 入れる相手（OIDC トークンの `sub`）は、名前だけでなく番号（ユーザー ID・リポジトリ ID）の入った形です。このリポジトリは GitHub の設定で immutable subject（名前を変えたり、同じ名前で作り直されたりしても、取り違えない形）になっていて、`repo:yamafifa/abr-web-ts2:…` の形で書くと、AWS に入れませんでした（2026-12-09）
- 自分のリポジトリの形は `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` で確かめられます（`sub_claim_prefix` に出ます）

中身は [deploy/aws/](../deploy/aws/) にあります（`ACCOUNT_ID`・`INSTANCE_ID` は、自分のものに置き換えて使います。ほかのリポジトリで使うときは、`github-deploy-trust.json` の `sub` も、そのリポジトリの `sub_claim_prefix` に置き換えます）。作ったときのコマンドは次のとおりです。

```bash
cd deploy/aws
ACCOUNT_ID=123456789012 INSTANCE_ID=i-xxxxxxxxxxxxxxxxx   # 自分のものに置き換える
sed "s/ACCOUNT_ID/$ACCOUNT_ID/g" github-deploy-trust.json > /tmp/trust.json
sed "s/ACCOUNT_ID/$ACCOUNT_ID/g; s/INSTANCE_ID/$INSTANCE_ID/g" github-deploy-policy.json > /tmp/policy.json

aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com
aws iam create-role --role-name abr-web-ts2-github-deploy --assume-role-policy-document file:///tmp/trust.json
aws iam put-role-policy --role-name abr-web-ts2-github-deploy --policy-name deploy-via-ssm --policy-document file:///tmp/policy.json
aws ssm create-document --region ap-southeast-2 --name abr-web-ts2-deploy --document-type Command --document-format JSON --content file://ssm-deploy-document.json
```

## 守りの工夫

- **鍵を置かない**：OIDC で、そのつど 15 分で切れる鍵をもらいます
- **万一鍵が漏れても、できることを小さくする**：好きなコマンドを送れる `AWS-RunShellScript` ではなく、決まったことしかしない専用の SSM ドキュメントを使います。漏れた鍵でできるのは「main にあるコミットを出し直す」ことだけです
- **main にあるコミットしか出さない**：SSM ドキュメントの中で `git merge-base --is-ancestor` を使い、main に含まれないコミットなら止めます
- **鍵を持つ job では npm の部品を入れない**：npm の部品に悪いコードが混じっても、鍵に届かないように、test と deploy を分けています
- **action はコミットの SHA で固定する**：`aws-actions/configure-aws-credentials` は、版の番号ではなく SHA で指定しています（版の番号は付け替えられるため）

## GitHub 側の設定

リポジトリの Settings → Secrets and variables → Actions → Variables に、次の 2 つを入れます（どちらも秘密ではありませんが、ファイルに直接書かないようにしています）。

| 名前 | 中身 |
|---|---|
| `AWS_DEPLOY_ROLE_ARN` | IAM ロール `abr-web-ts2-github-deploy` の ARN |
| `AWS_INSTANCE_ID` | EC2 のインスタンス ID |

## サーバー（EC2）の準備

最初に 1 回だけ、手で行いました。

- Node.js を `/opt/node` に入れる
- アプリ専用のユーザー `abr` を作り、`/home/abr/abr-web-ts2` に clone する
- CSV を S3 経由で手で置き、`data/abr.db` を作る（手順は [docs/data.md](data.md)）
- `deploy/abr-web-ts2.service` を `/etc/systemd/system/` に、`deploy/nginx-abr-web-ts2.conf` を `/etc/nginx/sites-available/abr-web-ts2` に置いて有効にする
  - Next.js は `127.0.0.1:3000` で待ち受け、外からは nginx（80 番）を通して開きます

`deploy/` の設定ファイルを変えても、自動では反映されません。変えたら、サーバーに置き直します。

## 注意

- ビルドはサーバー（t3.small）でするので、1 回に数分かかります。ビルド中と動かし直す間は、画面が遅くなったり、短い間エラーになったりします
- 失敗したときは、`/var/lib/abr-web-ts2/deployed-commit` に書いてある「前に出せたコミット」に戻してビルドし直します。このファイルが無い（まだ1回も出せていない）ときは戻しません
- `data/abr.db` が無い・壊れているときは、前のコミットに戻しても直りません。[docs/data.md](data.md) の手順で DB を作り直してから、もう一度デプロイします
- デプロイのあと、サーバーの `/home/abr/abr-web-ts2` はブランチに乗っていない状態（detached HEAD）になります。手で更新するときは、先に `sudo -u abr git checkout main` をしてから `git pull` します
- EC2 を止めているときに main に push すると、deploy は失敗します（SSM の命令がサーバーに届かないため）
- EC2 を止めて起動し直すと、公開 IP が変わります
