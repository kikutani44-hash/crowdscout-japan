import { NextResponse } from "next/server";
import { detectLanguage, type LanguageInfo } from "@/lib/language-detect";
import { isSendGridConfigured, sendOfferLetterRaw } from "@/lib/mailer";
import { findLocalProject, updateLocalProject } from "@/lib/project-store";
import { createServerSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { isServerlessRuntime } from "@/lib/serverless-runtime";
import { getAiCache, hashVariant, type AiCacheKey } from "@/lib/ai-cache";

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** プレビュー（/api/send-offer/preview）が ai_cache に保存した文面 */
interface CachedPreview {
  subject: string;
  text: string;
  html: string;
  text_translated?: string | null;
  lang?: LanguageInfo;
}

/**
 * オファーメール送信。
 *
 * オーナーがプレビューで確認した文面をそのまま送る。ここではAIを一切呼ばない。
 * （送信時に再生成すると、確認していない文面が送られてしまう）
 * プレビューが保存されていなければ送信を拒否する。
 */
export async function POST(request: Request) {
  try {
    const { projectId, to, customNote, emailType = "first", previewText } = await request.json();

    if (!projectId) {
      return NextResponse.json({ error: "projectId が必要です" }, { status: 400 });
    }

    let project = await findLocalProject(projectId);

    if (isSupabaseConfigured()) {
      const supabase = createServerSupabase();
      const { data } = await supabase.from("projects").select("*").eq("id", projectId).single();
      if (data) project = data;
    }

    if (!project) {
      return NextResponse.json({ error: "案件が見つかりません" }, { status: 404 });
    }

    const recipient = (to ?? project.maker_email)?.trim();
    if (!recipient) {
      return NextResponse.json({ error: "送信先メールアドレスを入力してください" }, { status: 400 });
    }
    if (!isValidEmail(recipient)) {
      return NextResponse.json({ error: "メールアドレスの形式が正しくありません" }, { status: 400 });
    }

    // プレビュー時と同じキー（案件・1通目/2通目・追加メッセージ）で保存済みの文面を読む
    const cacheKey: AiCacheKey = {
      kind: emailType === "second" ? "offer_second" : "offer_first",
      projectId,
      variant: hashVariant(customNote?.trim()),
    };
    const cached = await getAiCache<CachedPreview>(cacheKey);

    if (!cached?.subject || !cached.text) {
      return NextResponse.json(
        {
          error: isSupabaseConfigured()
            ? "確認済みの文面が見つかりません。先に「メールプレビュー」で文面を確認してから送信してください（追加メッセージを変えた場合も、もう一度プレビューが必要です）。"
            : "Supabase が未設定のため、プレビューした文面を保存できず送信できません。",
        },
        { status: 409 },
      );
    }

    const sendText = cached.text_translated || cached.text;
    const sendHtml = cached.text_translated ? sendText.replace(/\n/g, "<br>") : cached.html;

    // 画面に表示中の文面と保存済みの文面が食い違っていたら送らない
    // （別タブで再生成した・追加メッセージを変えた等）
    if (typeof previewText === "string" && previewText !== sendText) {
      return NextResponse.json(
        { error: "画面のプレビューと保存済みの文面が一致しません。もう一度「メールプレビュー」を押して確認してから送信してください。" },
        { status: 409 },
      );
    }

    const langLabel =
      cached.lang?.label ?? detectLanguage({ platform: project.platform, country: project.country }).label;

    const result = await sendOfferLetterRaw({
      to: recipient,
      subject: cached.subject,
      text: sendText,
      html: sendHtml,
    });

    const now = new Date().toISOString();
    // 実際に送った本文を残す（2通目で1通目と矛盾しないため）。
    // 2通目の送信で1通目の本文を上書きしないよう、1通目のときだけ保存する。
    const updates: Record<string, unknown> = {
      offer_status: "交渉中" as const,
      maker_email: recipient,
      offer_sent_at: now,
      updated_at: now,
    };
    if (emailType !== "second" && !result.demo) {
      updates.offer_sent_text = `Subject: ${cached.subject}\n\n${sendText}`;
      updates.offer_sent_via = `email:${recipient}`;
    }

    if (isSupabaseConfigured()) {
      const supabase = createServerSupabase();
      await supabase.from("projects").update(updates).eq("id", projectId);
    } else {
      await updateLocalProject(projectId, updates);
    }

    return NextResponse.json({
      ok: true,
      demo: result.demo,
      configured: isSendGridConfigured(),
      to: result.to,
      subject: result.subject,
      lang: langLabel,
      offer_status: "交渉中",
      persisted: isSupabaseConfigured() || !isServerlessRuntime(),
      message: result.demo
        ? "デモ送信完了（SENDGRID_API_KEY 未設定のため実際のメールは送信されていません）"
        : `オファーメールを送信しました（${langLabel}）`,
      warning:
        isServerlessRuntime() && !isSupabaseConfigured()
          ? "本番環境では Supabase 未設定のため、オファー状況の保存はこのセッションのみ有効です"
          : undefined,
    });
  } catch (error) {
    const isSendGridError = error instanceof Error && "response" in error;
    const message = isSendGridError
      ? `メール送信に失敗しました（SendGridエラー）。SENDGRID_API_KEYを確認してください。`
      : error instanceof Error && error.message
        ? error.message
        : "送信に失敗しました。再試行してください。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
