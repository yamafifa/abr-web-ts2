[← README に戻る](../README.md)

# CSV の用意（手で置く）

検索に使う CSV（住居表示-住居マスター、東京都）は、自動では取ってきません。ブラウザで取ってきて、手で置きます。

- サーバー（AWS の EC2）からデジタル庁のサイトの CSV を取ろうとすると、403 で断られました（手元の PC からは取れます）。そのため、取ってくるスクリプトはやめて、どこでも同じ手順で置く形にしました
- CSV が変わったとき（デジタル庁が更新したとき）も、同じ手順で置き直します

## 1. CSV を取ってくる（手元の PC）

1. ブラウザで「[アドレス・ベース・レジストリ](https://www.digital.go.jp/policies/base_registry_address)」（デジタル庁）を開き、住居表示-住居マスターの東京都（`mt_rsdtdsp_rsdt_pref13.csv.zip`、約 11 MB）を保存します
   - ファイルの URL：https://data.address-br.digital.go.jp/mt_rsdtdsp_rsdt/pref/mt_rsdtdsp_rsdt_pref13.csv.zip （2026-12-07 に、この URL から取れました）
2. リポジトリの `data/` に置いて、展開します

```bash
cd ~/work/abr-web-ts2
mkdir -p data
cp /mnt/c/Users/<ユーザー名>/Downloads/mt_rsdtdsp_rsdt_pref13.csv.zip data/   # 保存した場所に合わせる
unzip -o data/mt_rsdtdsp_rsdt_pref13.csv.zip -d data
```

3. SQLite のファイルを作ります（約 24 秒）

```bash
npm run db:import
```

- abr-batch の `data/` に CSV があれば、`npm run db:import -- ../abr-batch/data/mt_rsdtdsp_rsdt_pref13.csv` で、取り直さずに使えます
- 別のファイル（`data/abr.db.tmp-<番号>`）に作り、うまくいったときだけ `data/abr.db` と入れ替えます。CSV が壊れている・データの行が無い・オプションの書き間違いなどで失敗したら、前の `data/abr.db` がそのまま残ります
  - 作っている間は、今の DB のほかに、最大で DB 3 つ分くらい（約 810 MB）の空き容量が要ります（作りかけのファイル、その控えの `-journal`、最後に詰め直すときの一時ファイル。一時ファイルは `/var/tmp` にできます）
  - 強制終了（`kill -9` や電源断）のときだけ、作りかけの `data/abr.db.tmp-<番号>`（`-journal` が付いたものも）が残ることがあります。消してかまいません
- 動いているアプリは、入れ替えたあとも前の DB を開いたままです。動かし直すと新しい DB になります
- `data/` は `.gitignore` で外しています（SQLite のファイルが約 263 MB で、GitHub の 1 ファイルの上限 100 MB を超えるため）

## 2. サーバー（EC2）に置く

サーバーには SSH で入れないので、非公開の S3 バケットを通して送ります。

- バケットが無いときは、先に作ります（`aws s3 mb s3://<バケット名> --region ap-southeast-2`。新しく作るバケットは、最初から一般公開がブロックされています）。名前は世界で 1 つだけのものにします

1. 手元の PC で、zip を S3 に上げ、15 分で切れる URL（署名付き URL）を作ります。zip の SHA256（中身の指紋）も控えておきます

```bash
aws s3 cp data/mt_rsdtdsp_rsdt_pref13.csv.zip s3://<バケット名>/ --region ap-southeast-2
aws s3 presign s3://<バケット名>/mt_rsdtdsp_rsdt_pref13.csv.zip --expires-in 900 --region ap-southeast-2
sha256sum data/mt_rsdtdsp_rsdt_pref13.csv.zip
```

2. サーバーで、次のコマンドを動かします（SSM の `aws ssm send-command`（`AWS-RunShellScript`）で送ります）。`<署名付き URL>` と `<SHA256>` は、上で作ったものに置き換えます

```bash
set -eu   # どれか 1 つでも失敗したら、そこで止める（SSM は失敗しても次の行に進むため）
cd /home/abr/abr-web-ts2
sudo -u abr mkdir -p data
sudo -u abr curl -fsSL -o data/mt_rsdtdsp_rsdt_pref13.csv.zip '<署名付き URL>'
echo '<SHA256>  data/mt_rsdtdsp_rsdt_pref13.csv.zip' | sha256sum -c -
sudo -u abr unzip -o data/mt_rsdtdsp_rsdt_pref13.csv.zip -d data
# 動いているアプリが使う abr.db はそのままにして、別の名前で作ってから入れ替える
sudo -u abr env PATH=/opt/node/bin:/usr/bin:/bin npm run db:import -- --out data/abr.db.new
sudo -u abr mv data/abr.db.new data/abr.db
systemctl restart abr-web-ts2   # 入れ替えた DB を開き直す
```

- 取り込みは、t3.small で約 51 秒でした
- 作っている間も、アプリは前の DB で検索できます。入れ替えたあとに動かし直します
- 自動デプロイ（[docs/deploy.md](deploy.md)）では、`data/` には触りません。DB はこの手順で作ったものを使い続けます
