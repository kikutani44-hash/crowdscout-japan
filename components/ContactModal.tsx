"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { OfferStatus, Project } from "@/lib/types";
import {
  getJapanCfBadgeLabel,
  getJapanCfBadgeVariant,
  getJapanCfDisplayStatus,
  matchesJapanUnenteredOnlyFilter,
} from "@/lib/japan-cf-status";
import { contactRouteKindLabel, type ContactRouteResult } from "@/lib/contact-route";
import { formatUsd } from "@/lib/utils";
import { getDisplayTitle } from "@/lib/project-translation";
import { kickstarterFaqUrl } from "@/lib/offer-candidates";

/** KSメッセージを送るFAQページ（Kickstarter以外は null） */
function ksFaqUrl(project: Project): string | null {
  return project.platform === "kickstarter" && project.original_url ? kickstarterFaqUrl(project.original_url) : null;
}
import { ClipboardCheck, Copy, DoorOpen, Eye, FileText, Globe, Instagram, Loader2, Mail, MessageSquare, Send, Twitter } from "lucide-react";

export type TabId = "email" | "ks-message" | "sns" | "dm-log" | "japan-page";

interface ContactModalProps {
  project: Project | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent?: (projectId: string, offerStatus: OfferStatus) => void;
  /** 開いたときに表示するタブ（「今日の候補」からはKSメッセージを開く） */
  initialTab?: TabId;
}

interface LetterPreview {
  subject: string;
  text: string;
  text_translated?: string | null;
  text_ja?: string;
  lang?: { code: string; label: string; nativeLabel: string };
}

interface MarketReport {
  html: string;
  text: string;
}

interface SnsDmResult {
  platform: "instagram" | "twitter" | "facebook";
  text: string;
  lang: string;
  charCount: number;
  langInfo?: { code: string; label: string; nativeLabel: string };
}

interface JapanPageContent {
  catchcopy: string;
  intro: string;
  features: string[];
  targetDescription: string;
  faq: Array<{ q: string; a: string }>;
  callToAction: string;
}

interface DmLogEntry {
  id: string;
  platform: string;
  direction: "sent" | "received";
  text: string;
  date: string;
}

// ローカルストレージ DM ログ
function loadDmLog(projectId: string): DmLogEntry[] {
  try {
    const raw = localStorage.getItem(`dm_log_${projectId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveDmLog(projectId: string, log: DmLogEntry[]) {
  localStorage.setItem(`dm_log_${projectId}`, JSON.stringify(log));
}

export function ContactModal({ project, open, onOpenChange, onSent, initialTab }: ContactModalProps) {
  const [activeTab, setActiveTab] = useState<TabId>(initialTab ?? "email");
  const [ksRecording, setKsRecording] = useState(false);

  // Email tab
  const [email, setEmail] = useState("");
  const [customNote, setCustomNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [preview, setPreview] = useState<LetterPreview | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [emailSending, setEmailSending] = useState(false);
  const [emailSendMessage, setEmailSendMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [emailFetching, setEmailFetching] = useState(false);
  // 公式サイトの生存チェック（過去案件では会社が畳まれていることがある）
  const [siteCheck, setSiteCheck] = useState<{
    alive: boolean;
    reason: string;
    cached?: boolean;
  } | null>(null);
  const [siteChecking, setSiteChecking] = useState(false);
  // 公式サイトURL。未取得の案件は「取得」実行時に判明するため state で持つ。
  const [siteUrl, setSiteUrl] = useState<string | null>(null);
  const [contactFormUrl, setContactFormUrl] = useState<string | null>(null);
  // 公式サイトから探した連絡窓口（卸申込フォームが見つかれば最優先で使う）
  const [routes, setRoutes] = useState<ContactRouteResult | null>(null);
  const [routesLoading, setRoutesLoading] = useState(false);
  // 送信の記録（フォームからの手動送信を1クリックで残す）
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordVia, setRecordVia] = useState("");
  const [recordText, setRecordText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordedAt, setRecordedAt] = useState<string | null>(null);
  const [emailType, setEmailType] = useState<"first" | "second">("first");

  // KS message tab
  const [ksMessage, setKsMessage] = useState<{ text: string; charCount: number; text_ja?: string } | null>(null);
  const [ksLoading, setKsLoading] = useState(false);
  const [ksCopied, setKsCopied] = useState(false);

  // SNS DM tab
  const [snsPlatform, setSnsPlatform] = useState<"instagram" | "twitter">("instagram");
  const [snsDm, setSnsDm] = useState<SnsDmResult | null>(null);
  const [snsLoading, setSnsLoading] = useState(false);
  const [snsCopied, setSnsCopied] = useState(false);

  // Japan Page tab
  const [jpPlatform, setJpPlatform] = useState<"makuake" | "campfire" | "greenfunding">("makuake");
  const [jpContent, setJpContent] = useState<JapanPageContent | null>(null);
  const [jpLoading, setJpLoading] = useState(false);

  // DM Log tab
  const [dmLog, setDmLog] = useState<DmLogEntry[]>([]);
  const [dmInput, setDmInput] = useState("");
  const [dmDirection, setDmDirection] = useState<"sent" | "received">("received");
  const [dmPlatform, setDmPlatform] = useState("instagram");

  // 実際に送ったことを記録する。
  // Kickstarterのメッセージが送れずメールも取れないため、送信は公式サイトの
  // フォームから手作業で行っている。日時・窓口・本文が残らないと
  // 返信待ちの管理ができず、2通目を書くときに1通目と矛盾する。
  const handleRecordSend = async () => {
    if (!project) return;
    setRecording(true);
    try {
      const sentAt = new Date().toISOString();
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offer_status: "交渉中",
          offer_sent_at: sentAt,
          offer_sent_via: recordVia || null,
          offer_sent_text: recordText || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setRecordedAt(sentAt);
      setRecordOpen(false);
    } catch (err) {
      window.alert(`記録に失敗しました: ${err instanceof Error ? err.message : err}`);
    } finally {
      setRecording(false);
    }
  };

  // KSメッセージを送ったことを記録する。本文は2通目で矛盾しないよう保存する
  const handleRecordKsSend = async () => {
    if (!project || !ksMessage) return;
    setKsRecording(true);
    try {
      const sentAt = new Date().toISOString();
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offer_status: "交渉中",
          offer_sent_at: sentAt,
          offer_sent_via: ksFaqUrl(project) ?? project.original_url,
          offer_sent_text: ksMessage.text,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setRecordedAt(sentAt);
      onSent?.(project.id, "交渉中");
    } catch (err) {
      window.alert(`記録に失敗しました: ${err instanceof Error ? err.message : err}`);
    } finally {
      setKsRecording(false);
    }
  };

  // 公式サイトを開いて「先方に届く窓口」を探す。
  // Kickstarterのメッセージは送れず、メールも窓口とは限らないため、
  // 卸申込フォームのように先方が用意した受付導線を優先して見つける。
  const handleFindRoutes = async (force = false, urlOverride?: string) => {
    const target = urlOverride ?? siteUrl;
    if (!project || !target) return;
    setRoutesLoading(true);
    try {
      const res = await fetch("/api/contact-route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, siteUrl: target, force }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setRoutes(data as ContactRouteResult);
    } catch (err) {
      setRoutes({
        siteUrl: target,
        routes: [],
        best: null,
        summary: err instanceof Error ? err.message : "窓口の探索に失敗しました",
        failure: "request_failed",
      });
    } finally {
      setRoutesLoading(false);
    }
  };

  // regenerate=true のときだけAIを再実行する。
  // 通常はサーバー側のキャッシュを使い、Anthropicクレジットを消費しない。
  const loadPreview = useCallback(async (regenerate = false) => {
    if (!project) return;
    setPreviewLoading(true);
    try {
      const res = await fetch("/api/send-offer/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, customNote, emailType, regenerate }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setPreview(data.letter);
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : "プレビュー取得に失敗しました" });
    } finally {
      setPreviewLoading(false);
    }
  }, [project, customNote, emailType]);


  const generateSnsDm = async () => {
    if (!project) return;
    setSnsLoading(true);
    setSnsDm(null);
    try {
      const res = await fetch("/api/sns-dm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project, platform: snsPlatform }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setSnsDm(data);
    } catch {
      // silently handle
    } finally {
      setSnsLoading(false);
    }
  };

  // 公式サイトが今も生きているかを確認する。
  // AIは使わずHTTPリクエストのみ。結果はDBに保存し、2回目以降は再取得しない。
  const handleCheckSite = async (force = false, urlOverride?: string) => {
    const target = urlOverride ?? siteUrl;
    if (!project || !target) return;
    setSiteChecking(true);
    try {
      const res = await fetch("/api/site-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, url: target, force }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setSiteCheck({ alive: data.alive, reason: data.reason, cached: data.cached });
    } catch (err) {
      setSiteCheck({ alive: false, reason: err instanceof Error ? err.message : "チェックに失敗しました" });
    } finally {
      setSiteChecking(false);
    }
  };

  // regenerate=true のときだけAIを再実行する。
  // 通常はサーバー側のキャッシュを使い、Anthropicクレジットを消費しない。
  const handleGenerateKsMessage = async (regenerate = false) => {
    if (!project) return;
    setKsLoading(true);
    setKsMessage(null);
    try {
      const res = await fetch("/api/ks-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project, regenerate }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setKsMessage({ text: data.text, charCount: data.charCount, text_ja: data.text_ja });
    } catch (err) {
      alert(err instanceof Error ? err.message : "生成に失敗しました");
    } finally {
      setKsLoading(false);
    }
  };

  const generateJpPage = async () => {
    if (!project) return;
    setJpLoading(true);
    setJpContent(null);
    try {
      const res = await fetch("/api/japan-page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project, platform: jpPlatform }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setJpContent(data.content);
    } catch {
      // silently handle
    } finally {
      setJpLoading(false);
    }
  };

  const addDmLog = () => {
    if (!project || !dmInput.trim()) return;
    const entry: DmLogEntry = {
      id: Date.now().toString(),
      platform: dmPlatform,
      direction: dmDirection,
      text: dmInput.trim(),
      date: new Date().toISOString(),
    };
    const newLog = [...dmLog, entry];
    setDmLog(newLog);
    saveDmLog(project.id, newLog);
    setDmInput("");
  };

  const deleteDmLog = (id: string) => {
    if (!project) return;
    const newLog = dmLog.filter((e) => e.id !== id);
    setDmLog(newLog);
    saveDmLog(project.id, newLog);
  };

  const handleFetchEmail = async () => {
    if (!project) return;
    setEmailFetching(true);
    setContactFormUrl(null);
    try {
      const res = await fetch("/api/contact-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          title: project.title,
          existingWebsite: project.maker_website ?? null,
          campaignUrl: project.original_url ?? null,
        }),
      });
      const data = await res.json();
      // 公式サイトが判明したら、そのまま生存チェックまで済ませる（HTTPのみで無料）
      const found = data.result?.officialUrl as string | undefined;
      if (found) {
        setSiteUrl(found);
        void handleCheckSite(false, found);
      }
      if (data.result?.email) {
        setEmail(data.result.email);
      } else if (data.result?.contactFormUrl) {
        setContactFormUrl(data.result.contactFormUrl);
      } else {
        alert("メールアドレスが見つかりませんでした");
      }
    } catch {
      alert("取得に失敗しました");
    } finally {
      setEmailFetching(false);
    }
  };

  useEffect(() => {
    if (open && project) {
      setEmail(project.maker_email ?? "");
      setSiteUrl(project.maker_website ?? null);
      setRoutes(project.contact_routes ?? null);
      setRecordedAt(project.offer_sent_at ?? null);
      setRecordVia(project.offer_sent_via ?? project.contact_routes?.best?.url ?? "");
      setRecordText(project.offer_sent_text ?? "");
      setRecordOpen(false);
      setSiteCheck(null);
      setContactFormUrl(project.maker_email ? null : (project.maker_contact_form ?? null));
      setCustomNote("");
      setMessage(null);
      setEmailSendMessage(null);
      setShowPreview(false);
      setPreview(null);

      setSnsDm(null);
      setKsMessage(null);
      setJpContent(null);
      setActiveTab(initialTab ?? "email");
      setEmailType("first");
      setDmLog(loadDmLog(project.id));
    }
  }, [open, project, initialTab]);

  if (!project) return null;

  const handlePreview = async () => {
    setShowPreview(true);
    await loadPreview();
  };

  const handleRegeneratePreview = async () => {
    setShowPreview(true);
    await loadPreview(true);
  };

  const handleSendEmail = async () => {
    if (!preview || !email.trim()) return;
    setEmailSending(true);
    setEmailSendMessage(null);
    try {
      const res = await fetch("/api/send-offer-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: email.trim(),
          subject: preview.subject,
          body: preview.text_translated ?? preview.text,
          projectTitle: getDisplayTitle(project),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "メール送信に失敗しました");
      setEmailSendMessage({ type: "success", text: "送信しました！" });
    } catch (err) {
      setEmailSendMessage({ type: "error", text: err instanceof Error ? err.message : "メール送信に失敗しました" });
    } finally {
      setEmailSending(false);
    }
  };

  // プレビューで確認した文面をそのまま送る（サーバー側で保存済みの文面と照合する）
  const handleSend = async () => {
    if (!preview) {
      setMessage({ type: "error", text: "先に「メールプレビュー」で文面を確認してから送信してください" });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch("/api/send-offer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          to: email.trim(),
          customNote: customNote.trim() || undefined,
          emailType,
          previewText: preview.text_translated || preview.text,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "送信に失敗しました");
      setMessage({ type: "success", text: data.message });
      onSent?.(project.id, data.offer_status ?? "交渉中");
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : "送信に失敗しました" });
    } finally {
      setLoading(false);
    }
  };

  const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: "email", label: "メール", icon: <Mail className="h-3.5 w-3.5" /> },
    { id: "ks-message", label: "KSメッセージ", icon: <Send className="h-3.5 w-3.5" /> },
    { id: "sns", label: "SNS DM", icon: <Instagram className="h-3.5 w-3.5" /> },
    { id: "dm-log", label: "DM記録", icon: <MessageSquare className="h-3.5 w-3.5" /> },
    { id: "japan-page", label: "日本ページ", icon: <FileText className="h-3.5 w-3.5" /> },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {getDisplayTitle(project).slice(0, 50)}
          </DialogTitle>
        </DialogHeader>

        {/* プロジェクト概要 */}
        <div className="rounded-lg border border-border bg-secondary/20 px-3 py-2">
          <p className="text-xs text-muted-foreground">
            {project.platform} · 調達額 {formatUsd(project.raised_usd)} · 支援者 {project.backers.toLocaleString()}人 · スコア {project.score}
          </p>
          {matchesJapanUnenteredOnlyFilter(project) && (
            <Badge variant={getJapanCfBadgeVariant(getJapanCfDisplayStatus(project))} className="mt-1 text-[10px]">
              {getJapanCfBadgeLabel(getJapanCfDisplayStatus(project))}
            </Badge>
          )}
        </div>

        {/* タブ */}
        <div className="flex gap-1 rounded-lg border border-border bg-secondary/20 p-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium transition ${
                activeTab === tab.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        {/* ─── タブ: メール ─── */}
        {activeTab === "email" && (
          <div className="space-y-4">
            {/* 1通目 / 2通目 トグル */}
            <div className="flex rounded-md border border-border overflow-hidden">
              <button
                onClick={() => { setEmailType("first"); setShowPreview(false); setPreview(null); }}
                className={`flex-1 py-1.5 text-xs font-medium transition ${emailType === "first" ? "bg-primary text-primary-foreground" : "bg-secondary/30 text-muted-foreground hover:bg-secondary/60"}`}
              >
                1通目：フックメール
              </button>
              <button
                onClick={() => { setEmailType("second"); setShowPreview(false); setPreview(null); }}
                className={`flex-1 py-1.5 text-xs font-medium transition ${emailType === "second" ? "bg-primary text-primary-foreground" : "bg-secondary/30 text-muted-foreground hover:bg-secondary/60"}`}
              >
                2通目：提案書メール
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              {emailType === "first"
                ? "🎣 日本市場への関心を引くフックメール。AIが商品に合わせてパーソナライズします。"
                : "📊 日本市場レポートを提示する具体的な提案メール。返信なしの場合3日後に送信。"}
            </p>
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">送信先メール</label>
              <div className="flex gap-2">
                <Input type="email" placeholder="partner@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleFetchEmail}
                  disabled={emailFetching}
                  title="公式サイトからメールアドレスを自動取得"
                  className="shrink-0"
                >
                  {emailFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                  {emailFetching ? "取得中" : "取得"}
                </Button>
              </div>
              {!siteUrl && (
                <p className="text-[11px] text-muted-foreground">
                  公式サイトは未取得です。「取得」を押すとサイトを特定し、生存チェックまで自動で行います。
                </p>
              )}

              {siteUrl && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleCheckSite(false)}
                    disabled={siteChecking}
                    title="公式サイトが今も生きているか確認します（AIは使いません）"
                  >
                    {siteChecking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                    {siteChecking ? "確認中" : "サイト生存チェック"}
                  </Button>
                  {siteCheck && (
                    <span className={siteCheck.alive ? "text-emerald-400" : "text-red-400"}>
                      {siteCheck.alive ? "✅" : "⚠️"} {siteCheck.reason}
                      {siteCheck.cached && (
                        <button
                          onClick={() => handleCheckSite(true)}
                          className="ml-2 underline text-muted-foreground hover:text-foreground"
                        >
                          再チェック
                        </button>
                      )}
                    </span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleFindRoutes(false)}
                    disabled={routesLoading}
                    className="border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
                    title="公式サイトから卸申込・問い合わせなどの窓口を探します（AIは使いません）"
                  >
                    {routesLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <DoorOpen className="h-3.5 w-3.5" />}
                    {routesLoading ? "探索中" : "連絡窓口を探す"}
                  </Button>
                </div>
              )}

              {routes && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                  <p className="mb-2 font-semibold text-emerald-300">{routes.summary}</p>
                  {routes.routes.length > 0 ? (
                    <ul className="space-y-1.5">
                      {routes.routes.map((route, index) => (
                        <li key={route.url} className="flex flex-wrap items-baseline gap-2">
                          <span
                            className={
                              index === 0
                                ? "rounded bg-emerald-500/25 px-1.5 py-0.5 font-semibold text-emerald-200"
                                : "rounded bg-muted px-1.5 py-0.5 text-muted-foreground"
                            }
                          >
                            {contactRouteKindLabel(route.kind)}
                          </span>
                          <a
                            href={route.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-2 hover:text-emerald-200"
                          >
                            {route.label}
                          </a>
                          {route.hasForm ? (
                            <span className="text-emerald-400">入力フォームあり</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <button
                    onClick={() => handleFindRoutes(true)}
                    className="mt-2 underline text-muted-foreground hover:text-foreground"
                  >
                    再探索
                  </button>
                </div>
              )}

              {/* 送信の記録 — フォームから手で送ったことを1クリックで残す */}
              <div className="rounded-lg border border-blue-500/30 bg-blue-500/5 p-3 text-xs">
                {recordedAt ? (
                  <p className="text-blue-300">
                    ✅ 送信済みとして記録されています（
                    {new Date(recordedAt).toLocaleString("ja-JP")}）
                    {routes?.best?.url || recordVia ? (
                      <span className="block truncate text-blue-200/70">
                        窓口: {recordVia || routes?.best?.url}
                      </span>
                    ) : null}
                    <button
                      onClick={() => setRecordOpen(true)}
                      className="mt-1 underline text-muted-foreground hover:text-foreground"
                    >
                      記録を更新する
                    </button>
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-blue-300">
                      フォームから送信したら、ここに記録してください
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setRecordOpen(true)}
                      className="border-blue-500/40 text-blue-300 hover:bg-blue-500/10"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      送信を記録
                    </Button>
                  </div>
                )}

                {recordOpen && (
                  <div className="mt-3 space-y-2">
                    <label className="block">
                      <span className="text-muted-foreground">送信に使った窓口のURL</span>
                      <input
                        value={recordVia}
                        onChange={(e) => setRecordVia(e.target.value)}
                        placeholder="https://example.com/pages/become-a-wholesaler"
                        className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-muted-foreground">
                        実際に送った本文（2通目を書くときに参照します）
                      </span>
                      <textarea
                        value={recordText}
                        onChange={(e) => setRecordText(e.target.value)}
                        rows={6}
                        placeholder="送った文面をそのまま貼り付けてください"
                        className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-[11px]"
                      />
                    </label>
                    <div className="flex items-center gap-2">
                      <Button size="sm" onClick={handleRecordSend} disabled={recording}>
                        {recording ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        {recording ? "保存中" : "この内容で記録する"}
                      </Button>
                      <button
                        onClick={() => setRecordOpen(false)}
                        className="text-muted-foreground underline hover:text-foreground"
                      >
                        やめる
                      </button>
                      <span className="text-muted-foreground">
                        記録すると「交渉中」になり、返信待ち一覧に並びます
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {contactFormUrl && !email && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                  <p className="mb-2 text-amber-400">
                    ⚠️ メールアドレスは見つかりませんでした。公式サイトの問い合わせフォームから送信してください。
                  </p>
                  <a
                    href={contactFormUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-amber-500/40 px-2 py-1 text-amber-300 hover:bg-amber-500/10"
                  >
                    問い合わせフォームを開く →
                  </a>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">追加メッセージ（任意）</label>
              <textarea
                className="flex min-h-[72px] w-full rounded-md border border-border bg-secondary/50 px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="例: We are interested in an exclusive partnership for Q4 2026 launch in Japan."
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={handlePreview} disabled={previewLoading}>
                <Eye className="h-4 w-4" />
                {previewLoading ? "読込中..." : "メールプレビュー"}
              </Button>
              {showPreview && preview && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRegeneratePreview}
                  disabled={previewLoading}
                  title="AIで文面を作り直します（Anthropicクレジットを消費します）"
                >
                  <Loader2 className={`h-4 w-4 ${previewLoading ? "animate-spin" : ""}`} />
                  文面を再生成
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.open(`/report/${project.id}`, "_blank")}
                className="border-blue-500/30 text-blue-400 hover:bg-blue-500/10"
              >
                <FileText className="h-4 w-4" />
                日本市場レポートを開く
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {emailType === "first" ? "✨ AIがこの商品に最適化したフックメールを生成します" : "📎 日本市場データを含む具体的な提案メールを生成します"}
            </p>

            {showPreview && preview && (
              <>
                <div className="max-h-80 space-y-3 overflow-y-auto rounded-md border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold text-primary">Subject: {preview.subject}</p>
                    {preview.lang && (
                      <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">
                        {preview.lang.label}（{preview.lang.nativeLabel}）
                      </span>
                    )}
                  </div>
                  {preview.text_translated && (
                    <div>
                      <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-emerald-400">
                        {preview.lang?.nativeLabel ?? "翻訳"}（送信文）
                      </p>
                      <pre className="whitespace-pre-wrap text-xs leading-relaxed">{preview.text_translated}</pre>
                    </div>
                  )}
                  <div className={preview.text_translated ? "border-t border-border pt-3" : ""}>
                    <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      {preview.text_translated ? "English（原文）" : "English（送信文）"}
                    </p>
                    <pre className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{preview.text}</pre>
                  </div>
                  {preview.text_ja && (
                    <div className="border-t border-border pt-3">
                      <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">日本語訳（参考）</p>
                      <pre className="whitespace-pre-wrap text-xs leading-relaxed">{preview.text_ja}</pre>
                    </div>
                  )}
                </div>
                <div className="space-y-2 rounded-md border border-border bg-secondary/20 p-3">
                  <Input type="email" placeholder="partner@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <Button onClick={handleSendEmail} disabled={emailSending || !email.trim()} className="w-full">
                    <Send className="h-4 w-4" />
                    {emailSending ? "送信中..." : "メールを送信"}
                  </Button>
                  {emailSendMessage && (
                    <p className={`text-sm ${emailSendMessage.type === "success" ? "text-emerald-400" : "text-red-400"}`}>
                      {emailSendMessage.text}
                    </p>
                  )}
                </div>
              </>
            )}


            {message && (
              <p className={`text-sm ${message.type === "success" ? "text-emerald-400" : "text-red-400"}`}>
                {message.text}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button variant="outline" onClick={() => onOpenChange(false)}>キャンセル</Button>
              <Button onClick={handleSend} disabled={loading || !email.trim()}>
                <Send className="h-4 w-4" />
                {loading ? "送信中..." : "送信する"}
              </Button>
            </div>
          </div>
        )}

        {/* ─── タブ: SNS DM ─── */}
        {/* ─── タブ: KSメッセージ ─── */}
        {activeTab === "ks-message" && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              📨 メールアドレスが取得できない案件向け。{project.platform === "indiegogo" ? "Indiegogo" : "Kickstarter"}の「クリエイターに連絡」機能に貼り付ける短文フックを生成します。返信が来たらメールアドレスを聞き出し、メールでの本格提案に切り替えます。
            </p>

            <Button onClick={() => handleGenerateKsMessage()} disabled={ksLoading} className="w-full">
              {ksLoading ? <><Loader2 className="h-4 w-4 animate-spin" />生成中...</> : "メッセージ文を自動生成"}
            </Button>

            {ksMessage && (
              <div className="space-y-3">
                <div className="rounded-lg border border-border bg-card p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{ksMessage.charCount}文字</span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(ksMessage.text);
                        setKsCopied(true);
                        setTimeout(() => setKsCopied(false), 2000);
                      }}
                      className="flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      <Copy className="h-3 w-3" />
                      {ksCopied ? "コピー済み ✓" : "コピー"}
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap text-sm leading-relaxed">{ksMessage.text}</pre>
                </div>

                {ksMessage.text_ja && (
                  <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 p-4">
                    <p className="mb-2 text-[11px] font-medium text-blue-400">🇯🇵 日本語訳（内容確認用）</p>
                    <pre className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{ksMessage.text_ja}</pre>
                  </div>
                )}

                <a
                  href={ksFaqUrl(project) ?? project.original_url}
                  target="_blank"
                  rel="noreferrer"
                  className="block w-full rounded-lg border border-emerald-500/30 bg-emerald-500/5 py-2 text-center text-sm text-emerald-400 hover:bg-emerald-500/10"
                >
                  {project.platform === "indiegogo" ? "Indiegogo" : "Kickstarter"}のFAQページを開く →
                </a>
                <p className="text-[11px] text-muted-foreground">
                  💡 FAQページ下の「質問への回答が見当たらないですか？」→「<b>質問する</b>」で、未支援でもクリエイターに直接送れます（要ログイン・2026-11-28 確認）。
                  上の文面をコピーして貼り付け、送信してください。
                </p>
                {recordedAt ? (
                  <p className="rounded border border-emerald-500/30 bg-emerald-500/5 p-2 text-[11px] text-emerald-400">
                    ✓ 送信を記録済み（{new Date(recordedAt).toLocaleString("ja-JP")}）
                  </p>
                ) : (
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={ksRecording}
                    onClick={() => handleRecordKsSend()}
                  >
                    {ksRecording ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}
                    送ったので記録する（交渉中にして返信待ちに入れる）
                  </Button>
                )}
                <button
                  onClick={() => handleGenerateKsMessage(true)}
                  disabled={ksLoading}
                  className="text-[11px] text-muted-foreground underline hover:text-foreground disabled:opacity-50"
                  title="AIで文面を作り直します（Anthropicクレジットを消費します）"
                >
                  文面が気に入らない場合はこちらで再生成
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === "sns" && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm text-muted-foreground">プラットフォーム:</span>
              {(["instagram", "twitter"] as const).map((pl) => (
                <button
                  key={pl}
                  onClick={() => { setSnsPlatform(pl); setSnsDm(null); }}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
                    snsPlatform === pl ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {pl === "instagram" ? <Instagram className="h-3 w-3" /> : <Twitter className="h-3 w-3" />}
                  {pl === "instagram" ? "Instagram DM" : "X (Twitter) DM"}
                </button>
              ))}
            </div>

            {/* SNS アカウント リンク */}
            {(project.maker_instagram || project.maker_twitter) && (
              <div className="rounded-lg border border-border bg-secondary/10 px-3 py-2 text-xs">
                <p className="text-muted-foreground mb-1">メーカーのSNSアカウント:</p>
                <div className="flex flex-wrap gap-2">
                  {project.maker_instagram && (
                    <a href={project.maker_instagram} target="_blank" rel="noreferrer" className="text-pink-400 hover:underline flex items-center gap-1">
                      <Instagram className="h-3 w-3" /> Instagram
                    </a>
                  )}
                  {project.maker_twitter && (
                    <a href={project.maker_twitter} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline flex items-center gap-1">
                      <Twitter className="h-3 w-3" /> X / Twitter
                    </a>
                  )}
                </div>
              </div>
            )}

            <Button onClick={generateSnsDm} disabled={snsLoading} className="w-full">
              {snsLoading ? <><Loader2 className="h-4 w-4 animate-spin" />生成中...</> : "DM文を自動生成"}
            </Button>

            {snsDm && (
              <div className="space-y-3">
                <div className="rounded-lg border border-border bg-card p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        {snsDm.charCount}文字
                        {snsPlatform === "twitter" && (
                          <span className={snsDm.charCount > 140 ? " text-red-400" : " text-emerald-400"}>
                            {snsDm.charCount > 140 ? " ⚠️超過" : " ✓"}
                          </span>
                        )}
                      </span>
                      {snsDm.langInfo && (
                        <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">
                          {snsDm.langInfo.nativeLabel}
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(snsDm.text);
                        setSnsCopied(true);
                        setTimeout(() => setSnsCopied(false), 2000);
                      }}
                      className="flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      <Copy className="h-3 w-3" />
                      {snsCopied ? "コピー済み ✓" : "コピー"}
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap text-sm leading-relaxed">{snsDm.text}</pre>
                </div>

                {(snsPlatform === "instagram" ? project.maker_instagram : project.maker_twitter) && (
                  <a
                    href={snsPlatform === "instagram" ? project.maker_instagram! : project.maker_twitter!}
                    target="_blank"
                    rel="noreferrer"
                    className="block w-full rounded-lg border border-pink-500/30 bg-pink-500/5 py-2 text-center text-sm text-pink-400 hover:bg-pink-500/10"
                  >
                    {snsPlatform === "instagram" ? "Instagram" : "X (Twitter)"}を開いてDMを送る →
                  </a>
                )}
              </div>
            )}
          </div>
        )}

        {/* ─── タブ: DM記録 ─── */}
        {activeTab === "dm-log" && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Instagram・XなどSNSでのやり取りを手動で記録できます。履歴はブラウザに保存されます。
            </p>

            {/* 入力欄 */}
            <div className="space-y-2 rounded-lg border border-border bg-secondary/10 p-3">
              <div className="flex gap-2">
                <select
                  value={dmPlatform}
                  onChange={(e) => setDmPlatform(e.target.value)}
                  className="rounded border border-border bg-background px-2 py-1 text-xs"
                >
                  <option value="instagram">Instagram</option>
                  <option value="twitter">X / Twitter</option>
                  <option value="email">メール</option>
                  <option value="other">その他</option>
                </select>
                <div className="flex gap-1">
                  {(["sent", "received"] as const).map((d) => (
                    <button
                      key={d}
                      onClick={() => setDmDirection(d)}
                      className={`rounded px-2 py-1 text-xs transition ${
                        dmDirection === d ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      {d === "sent" ? "📤 送信" : "📨 受信"}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                className="flex min-h-[80px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                placeholder="DMの内容を貼り付けてください..."
                value={dmInput}
                onChange={(e) => setDmInput(e.target.value)}
              />
              <Button size="sm" onClick={addDmLog} disabled={!dmInput.trim()}>
                記録する
              </Button>
            </div>

            {/* ログ一覧 */}
            {dmLog.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground py-4">まだ記録がありません</p>
            ) : (
              <div className="space-y-2">
                {[...dmLog].reverse().map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-lg border px-3 py-2 ${
                      entry.direction === "received"
                        ? "border-emerald-500/20 bg-emerald-500/5"
                        : "border-border bg-secondary/10"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                        <span>{entry.direction === "sent" ? "📤" : "📨"}</span>
                        <span className="capitalize">{entry.platform}</span>
                        <span>{new Date(entry.date).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                      </div>
                      <button onClick={() => deleteDmLog(entry.id)} className="text-[10px] text-muted-foreground hover:text-red-400">
                        削除
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed">{entry.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── タブ: 日本向けページ ─── */}
        {activeTab === "japan-page" && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              海外クラファン商品を日本向けに紹介するページのテキストを自動生成します。
            </p>

            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">掲載先:</span>
              {(["makuake", "campfire", "greenfunding"] as const).map((pl) => (
                <button
                  key={pl}
                  onClick={() => setJpPlatform(pl)}
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    jpPlatform === pl ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {pl === "makuake" ? "Makuake" : pl === "campfire" ? "CAMPFIRE" : "Green Funding"}
                </button>
              ))}
            </div>

            <Button onClick={generateJpPage} disabled={jpLoading} className="w-full">
              {jpLoading ? <><Loader2 className="h-4 w-4 animate-spin" />生成中...</> : "日本向けページコンテンツを生成"}
            </Button>

            {jpContent && (
              <div className="space-y-4 rounded-lg border border-border bg-card p-4">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground mb-1">キャッチコピー</p>
                  <p className="text-lg font-bold text-primary">{jpContent.catchcopy}</p>
                </div>
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground mb-1">導入文</p>
                  <p className="text-sm leading-relaxed">{jpContent.intro}</p>
                </div>
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground mb-1">特徴</p>
                  <ul className="space-y-1">
                    {jpContent.features.map((f, i) => (
                      <li key={i} className="flex gap-2 text-sm">
                        <span className="text-primary shrink-0">✓</span>
                        {f}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground mb-1">ターゲット</p>
                  <p className="text-sm">{jpContent.targetDescription}</p>
                </div>
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground mb-2">よくある質問</p>
                  <div className="space-y-2">
                    {jpContent.faq.map((item, i) => (
                      <div key={i} className="rounded-md bg-secondary/20 p-2">
                        <p className="text-xs font-medium">Q: {item.q}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">A: {item.a}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground mb-1">CTA</p>
                  <p className="text-sm font-bold text-emerald-400">{jpContent.callToAction}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    const text = `【キャッチコピー】\n${jpContent.catchcopy}\n\n【導入文】\n${jpContent.intro}\n\n【特徴】\n${jpContent.features.map((f) => `・${f}`).join("\n")}\n\n【ターゲット】\n${jpContent.targetDescription}\n\n【よくある質問】\n${jpContent.faq.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n")}\n\n【CTA】\n${jpContent.callToAction}`;
                    navigator.clipboard.writeText(text);
                  }}
                >
                  <Copy className="h-4 w-4" />
                  全文コピー
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
