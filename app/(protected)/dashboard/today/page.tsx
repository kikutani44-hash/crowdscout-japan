import Link from "next/link";
import { fetchProjects } from "@/lib/supabase";
import {
  selectCandidates,
  MIN_RAISED_ENDED_USD,
  MIN_PROJECTED_ACTIVE_USD,
  RELAXED_FACTOR,
  DAILY_CANDIDATES,
} from "@/lib/offer-candidates";
import { TodayCandidatesClient } from "@/components/TodayCandidatesClient";
import { ArrowLeft } from "lucide-react";

export const revalidate = 0;

/**
 * 今日の候補。
 * 金額・PSE・大手ブランド・日本参入・連絡経路で機械的に絞った上位を毎日出し、
 * オーナーが商品ページを見て「送る／見送り」を決める（送信はオーナーが手で行う）。
 */
export default async function TodayPage() {
  const projects = await fetchProjects({ sortBy: "score", includeArchived: true });
  const summary = selectCandidates(projects);

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card/40 px-4 py-5">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">🎯 今日の候補</h1>
            <p className="text-sm text-muted-foreground">
              条件を満たす {summary.poolSize}件のうち、日本参入チェックで「形跡なし」の上位 {DAILY_CANDIDATES}件
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-secondary"
          >
            <ArrowLeft className="h-4 w-4" />
            一覧へ戻る
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <TodayCandidatesClient
          candidates={summary.today}
          caution={summary.caution.slice(0, 10)}
        />

        <section className="rounded-xl border border-border bg-card p-4 text-sm">
          <h2 className="mb-2 font-medium">選び方（自動）</h2>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>
              終了済みは調達額 ${MIN_RAISED_ENDED_USD.toLocaleString()} 以上、実施中は着地見込み $
              {MIN_PROJECTED_ACTIVE_USD.toLocaleString()} 以上（現在の調達額 ÷ 経過日数 × 全期間。7日経過後に判定）
            </li>
            <li>
              防犯カメラ等「日本のほうが売れる」カテゴリは基準を {RELAXED_FACTOR * 100}% に緩める
            </li>
            <li>PSE で責任が生じるもの（コンセント直結の家電・充電器・大型電池・電動モビリティ）、食品、大手ブランドは除外。技適品は扱う</li>
            <li>日本参入チェックで「形跡なし」のものだけを出す。連絡経路がないものは出さない</li>
            <li>並び順は金額順。終了から時間が経った案件ほど下げる（相手が動いていない可能性）</li>
          </ul>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">日本参入チェック待ち</p>
              <p className="text-lg font-semibold">{summary.awaitingCheck.length}件</p>
              <p className="text-[11px] text-muted-foreground">
                夜間に <code>npm run japan-presence -- --candidates --limit 100</code> で順次チェック
              </p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">除外の内訳（全案件）</p>
              <ul className="mt-1 space-y-0.5 text-[12px] text-muted-foreground">
                {summary.excludedBreakdown.slice(0, 8).map((row) => (
                  <li key={row.reason} className="flex justify-between gap-3">
                    <span>{row.reason}</span>
                    <span>{row.count}件</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
