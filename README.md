# abr-web-ts2

ABR（アドレス・ベース・レジストリ）の住居表示-住居マスター（`mt_rsdtdsp_rsdt`、東京都 1,752,573 件）を検索して、一覧を出す Web アプリです。
[abr-web-ts](https://github.com/yamafifa/abr-web-ts)（Next.js ＋ MySQL ＋ Elasticsearch）を元に、サーバー 1 台で動かせる形にしました。AWS（EC2 など）に公開して、CD（main に入ったら自動で本番に出す仕組み）を試すために作っています。

- Next.js 16（App Router）＋ Prisma 7 ＋ SQLite ＋ Tailwind CSS 4 ＋ Vitest 5
- クリーンアーキテクチャで、画面・ユースケース・ドメイン・DB の層に分けています

## abr-web-ts との違い

| | abr-web-ts | abr-web-ts2 |
|---|---|---|
| DB | MySQL（abr-batch の DB を共用） | SQLite（ファイル 1 つ。`data/abr.db`、約 263 MB） |
| Elasticsearch 検索（`/es`） | あり | なし |
| 編集・削除 | あり | なし（検索だけ。DB は読み取り専用で開く） |
| データの入れ方 | abr-batch で MySQL に入れる | このリポジトリの `npm run db:import` で CSV から作る（約 24 秒） |

## 検索の速さ

本番モード（`npm run build` のあと `npm run start`）で、画面全体を返すまでの時間（2026-12-07 に WSL で測った値）：

| 条件 | 件数 | 時間 |
|---|---|---|
| 市区町村「町田」＋町字「木曽」 | 8,871 件 | 0.439〜0.441 秒（3 回測った値） |
| 町字「西」 | 137,822 件 | 0.22 秒（1 回） |
| 条件なし | 1,752,573 件 | 0.03 秒（1 回） |

- 部分一致はインデックスが効かないので、毎回約 175 万行をすべて読みます
- 同じ条件の MySQL 版（abr-web-ts の DB 検索）は 2.03〜2.09 秒でした（abr-web-ts の README の値。測った日と条件が違うので、目安です）

## 動かし方

```bash
npm install          # prisma generate も実行されます
# CSV をブラウザで取ってきて data/ に置く（手順は docs/data.md）
npm run db:import    # CSV から data/abr.db を作る（約 24 秒）
npm run dev          # http://127.0.0.1:3000
```

- CSV（約 11 MB の zip）は、自動では取ってきません。デジタル庁のサイトからブラウザで取ってきて、手で置きます。取り方とサーバーへの置き方は [docs/data.md](docs/data.md) にあります
- abr-batch の `data/` に CSV があれば、`npm run db:import -- ../abr-batch/data/mt_rsdtdsp_rsdt_pref13.csv` で、取り直さずに使えます
- `npm run db:import -- --limit 1000 --out data/small.db` のように、件数を絞って別のファイルに作ることもできます（`--out` を書かないと、今の `data/abr.db` と入れ替わります）
- 取り込みに失敗したときは、前の `data/abr.db` がそのまま残ります
- DB のファイルの場所は `.env` の `DATABASE_URL` で変えられます（書かなければ `file:./data/abr.db`）
- 手元の PC からだけ開けるように、`127.0.0.1` で待ち受けます
- 起動と停止の詳しいやり方は [docs/start-stop.md](docs/start-stop.md) にあります

## 自動デプロイ（CD）

main に push すると、GitHub Actions が検査（lint・型・テスト・ビルド）を動かし、通ったときだけ AWS の EC2 に自動で出します。

- GitHub Actions から AWS へは OIDC で入ります（15 分で切れる一時的な鍵をもらう。AWS の鍵はどこにも置いていません）
- EC2 には SSM で「このコミットを出して」と頼み、サーバーの中で [scripts/deploy.sh](scripts/deploy.sh)（`npm ci` → `npm run build` → 動かし直す）が動きます
- サーバーは systemd（[deploy/abr-web-ts2.service](deploy/abr-web-ts2.service)）で動かし続け、nginx（[deploy/nginx-abr-web-ts2.conf](deploy/nginx-abr-web-ts2.conf)）を通して 80 番で公開します
- 流れ・AWS に用意したもの・守りの工夫は [docs/deploy.md](docs/deploy.md) にあります

## SQLite にしてみて分かったこと

- **文字のそろえ方を自分で持つ**：MySQL（`utf8mb4_unicode_ci`）は、全角と半角、ひらがなとカタカナ、濁点の有無などを同じ文字として扱います。SQLite の `LIKE` はそうしないので、検索用の列（`city_fold` など、末尾が `_fold` の 5 列）を作り、入れるときと探すときの両方で同じように文字をそろえています（[src/infrastructure/rsdt/fold.ts](src/infrastructure/rsdt/fold.ts)）。処理は abr-web-ts の Elasticsearch 検索と同じです
- **`LIKE` ではなく `instr` で探す**：Prisma の SQLite 版の `contains` は `LIKE` になり、`\%` のようなエスケープが効きませんでした（「%」で検索すると全件が出る）。そのため、SQL を自分で組み立てて `instr(列, 文字) > 0` で探しています。`%` や `_` も、ただの文字として探せます
- **日付は文字列で持つ**：SQLite には DATE 型が無いので、`efct_date`・`ablt_date` は `YYYY-MM-DD` の文字列のまま入れています
- **better-sqlite3 は 12.11.1 以上**：12.6.2 は Node.js 26 でビルドできませんでした
- **テーブルを作る SQL は Prisma のスキーマから作る**：`prisma/schema.sql` は `npm run db:schema` で作ったものです。`prisma/schema.prisma` を変えたら、作り直します

## 構成（クリーンアーキテクチャ）

依存の向きは「外 → 内」だけです。domain と application は、Next.js も Prisma も知りません。

```
presentation（Next.js の画面）
      ↓
application（ユースケース：検索）
      ↓
domain（エンティティ・リポジトリのインターフェース）
      ↑ 実装する
infrastructure（Prisma で SQLite を読む）
```

| 場所 | 内容 |
|---|---|
| `src/domain/rsdt/` | 住居の型（`rsdt.ts`）、主キー（`rsdt-key.ts`）、リポジトリのインターフェース（`rsdt-repository.ts`） |
| `src/application/rsdt/` | ユースケース：`SearchRsdt`（ページ番号の補正もここ） |
| `src/infrastructure/` | Prisma の接続、リポジトリの実装（`PrismaRsdtRepository`）、文字をそろえる処理（`rsdt/fold.ts`）、テーブルを作って CSV の行を入れる処理（`sqlite/rsdt-table.ts`・`sqlite/import-csv.ts`） |
| `src/presentation/` | 画面のための変換：URL ⇔ 検索条件、住所の表示形式 |
| `src/composition-root.ts` | リポジトリとユースケースを組み立てる場所 |
| `src/app/` | Next.js の画面。URL を読んで、ユースケースを呼んで、表示するだけ |
| `src/test/` | テスト用の部品（メモリ上で動くリポジトリ、テストデータ） |
| `prisma/` | テーブル定義（`schema.prisma`）と、そこから作った SQL（`schema.sql`） |
| `scripts/` | CSV から SQLite を作る（`import-csv.mts`）、サーバーで動かすデプロイの手順（`deploy.sh`） |
| `deploy/` | サーバーの設定（systemd・nginx）、AWS 側の定義（`aws/`：IAM ロール・SSM ドキュメント） |

## テスト

```bash
npm test
npm run lint
npm run typecheck   # 型の検査
```

- リポジトリのテストは、一時ファイルの SQLite に数件だけ入れて動かします。`data/abr.db` も外の DB も要らないので、GitHub Actions の CI でも全部のテストが動きます
- ユースケースのテストは、DB の代わりにメモリ上のリポジトリ（`src/test/in-memory-rsdt-repository.ts`）を渡して動かします

## 出典・ライセンス

このリポジトリのコードは [MIT License](LICENSE) です。

使うデータは次のとおりです。MIT License は、このデータには当てはまりません。

- 出典：「[アドレス・ベース・レジストリ](https://www.digital.go.jp/policies/base_registry_address)」（デジタル庁）
- 利用規約：[公共データ利用規約（第1.0版）（PDL1.0）](https://www.digital.go.jp/policies/base_registry_address_tos)
- データそのものはリポジトリに含めていません。SQLite の中身は、このデータを `npm run db:import` で加工して作ったものです（検索用の列を足しています）
- README に載せた件数・計測結果・例は、このデータをもとに yamafifa が作成したものです
