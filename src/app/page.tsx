import { connection } from "next/server";
import { Suspense } from "react";
import { searchRsdt } from "@/composition-root";
import { listHref, parseListQuery } from "@/presentation/search-params";
import { Pager } from "./pager";
import { RsdtTable } from "./rsdt-table";
import { SearchForm } from "./search-form";

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">住居の検索</h1>
        <p className="mt-1 text-sm text-slate-400">住居表示-住居マスター（東京都）を検索します。</p>
      </div>
      {/* URL のクエリ（searchParams）は、リクエストのときにしか分からないので Suspense で囲む */}
      <Suspense fallback={<ListSkeleton />}>
        <SearchResults searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function SearchResults({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  // 検索条件は URL で決まるので、先読み（prerender）では実行せず、リクエストのときに読む
  await connection();
  const sp = await searchParams;
  const query = parseListQuery(sp);
  const { rows, total, page, totalPages } = await searchRsdt.execute(query);
  // フォームを作り直すための key（検索条件とページが変わったら、入力欄を URL の値に戻す）
  const formKey = listHref({ ...query, page });
  const from = total === 0 ? 0 : (page - 1) * query.perPage + 1;
  const to = (page - 1) * query.perPage + rows.length;

  return (
    <>
      <section className="rounded-2xl border border-white/10 bg-slate-900/50 p-5 shadow-xl shadow-black/20 backdrop-blur">
        <SearchForm key={formKey} criteria={query.criteria} perPage={query.perPage} />
      </section>

      <section className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/50 shadow-xl shadow-black/20 backdrop-blur">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 px-5 py-3 text-sm">
          <p className="text-slate-400">
            <span className="font-mono text-lg font-semibold text-white">{total.toLocaleString()}</span> 件
          </p>
          {/* 「件目」は、scripts/deploy.sh が「DB を読めた」目印に使う。変えるときは一緒に直す */}
          <p className="font-mono text-xs text-slate-500">
            {from.toLocaleString()}–{to.toLocaleString()} 件目 ／ {page.toLocaleString()} / {totalPages.toLocaleString()} ページ
          </p>
        </div>

        {rows.length === 0 ? (
          <p className="px-5 py-16 text-center text-slate-500">該当する住居がありません</p>
        ) : (
          <RsdtTable rows={rows} />
        )}

        {totalPages > 1 && (
          <div className="border-t border-white/10 px-5 py-4">
            <Pager query={query} page={page} totalPages={totalPages} />
          </div>
        )}
      </section>
    </>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-24 animate-pulse rounded-2xl border border-white/10 bg-slate-900/50" />
      <div className="space-y-px overflow-hidden rounded-2xl border border-white/10 bg-slate-900/50 p-5">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="h-8 animate-pulse rounded bg-white/[0.03]" />
        ))}
      </div>
    </div>
  );
}
