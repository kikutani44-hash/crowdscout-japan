/**
 * 「今日の候補」を Chatwork 用の文面にする。
 *
 *   npm run today-candidates                 -- 文面を表示するだけ（投稿しない）
 *   npm run today-candidates -- --post       -- Chatwork「日本参入チェック」ルームに投稿
 *
 * 投稿には .env.local の CHATWORK_API_TOKEN が必要。
 * 投稿先は CHATWORK_TODAY_ROOM_ID（既定: 454268225 =「日本参入チェック」、2026-11-28 作成）。
 * トークンが無いときは文面を表示するだけ（毎朝のスケジュール実行では、表示された文面を
 * Chatwork コネクタで投稿している）。
 *
 * 費用: Anthropic API も有料APIも使わない。
 */

import { readFileSync } from "node:fs";
import { selectCandidates, kickstarterFaqUrl } from "../lib/offer-candidates";
import type { Project } from "../lib/types";

for (const line of readFileSync(".env.local", "utf-8").split("\n")) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
  const index = trimmed.indexOf("=");
  const key = trimmed.slice(0, index);
  if (!process.env[key]) process.env[key] = trimmed.slice(index + 1).replace(/^"|"$/g, "");
}

const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const AUTH = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const ROOM_ID = process.env.CHATWORK_TODAY_ROOM_ID ?? "454268225";
const APP_URL = "https://crowdjarvis.netlify.app/dashboard/today";
const JPY_RATE = 150;

async function fetchAllProjects(): Promise<Project[]> {
  const rows: Project[] = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${BASE}/rest/v1/projects?select=*&limit=1000&offset=${offset}`, { headers: AUTH });
    if (!res.ok) throw new Error(`案件の取得に失敗: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as Project[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

function manYen(usd: number): string {
  const man = Math.round((usd * JPY_RATE) / 10_000);
  // 1億円以上は「16.7億円」のように書く（「167,118万円」だと読みにくい）
  return man >= 10_000 ? `約${(man / 10_000).toFixed(1)}億円` : `約${man.toLocaleString()}万円`;
}

const CONTACT_LABEL: Record<string, string> = {
  ks_message: "KSメッセージ",
  wholesale: "卸申込フォーム",
  business: "法人窓口",
  email: "メール",
  contact: "問い合わせフォーム",
  none: "経路なし",
};

const projects = await fetchAllProjects();
const summary = selectCandidates(projects);
const today = new Date().toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" });

const lines = summary.today.map(({ project, evaluation }, i) => {
  const name = (project.title_ja ?? "").trim() || project.title;
  const when = evaluation.isEnded
    ? evaluation.monthsSinceEnd == null
      ? "終了済み"
      : `終了${evaluation.monthsSinceEnd}か月前`
    : `実施中${project.days_remaining != null ? `・残り${project.days_remaining}日` : ""}`;
  const contactUrl =
    evaluation.contact.kind === "ks_message"
      ? kickstarterFaqUrl(project.original_url)
      : evaluation.contact.url;
  return [
    `${i + 1}. ${name}`,
    `　${evaluation.basisLabel} $${Math.round(evaluation.basisUsd).toLocaleString()}（${manYen(evaluation.basisUsd)}）・${when}・${CONTACT_LABEL[evaluation.contact.kind]}`,
    `　商品: ${project.original_url}`,
    contactUrl && contactUrl !== project.original_url ? `　連絡: ${contactUrl}` : null,
  ]
    .filter(Boolean)
    .join("\n");
});

const body =
  summary.today.length === 0
    ? `[info][title]🎯 今日の候補（${today}）[/title]今日の候補はありません。日本参入チェック待ち ${summary.awaitingCheck.length}件[/info]`
    : `[info][title]🎯 今日の候補 ${summary.today.length}件（${today}）[/title]` +
      lines.join("\n\n") +
      `[hr]条件を満たす ${summary.poolSize}件 / 日本参入チェック待ち ${summary.awaitingCheck.length}件\n` +
      `送る・見送りの記録はこちら: ${APP_URL}[/info]`;

if (process.argv.includes("--post")) {
  const token = process.env.CHATWORK_API_TOKEN;
  if (!token) {
    console.error("CHATWORK_API_TOKEN が .env.local にありません。文面だけ表示します。\n");
    console.log(body);
    process.exit(0);
  }
  const res = await fetch(`https://api.chatwork.com/v2/rooms/${ROOM_ID}/messages`, {
    method: "POST",
    headers: { "X-ChatWorkToken": token, "Content-Type": "application/x-www-form-urlencoded" },
    body: `body=${encodeURIComponent(body)}`,
  });
  if (!res.ok) throw new Error(`Chatwork への投稿に失敗: ${res.status} ${await res.text()}`);
  console.log(`Chatwork（ルーム ${ROOM_ID}）に投稿しました: ${summary.today.length}件`);
} else {
  console.log(body);
}
