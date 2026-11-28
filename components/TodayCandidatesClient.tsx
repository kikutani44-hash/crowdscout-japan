"use client";

import { useState } from "react";
import type { Project } from "@/lib/types";
import type { CandidatePick } from "@/lib/offer-candidates";
import { kickstarterCreatorUrl } from "@/lib/offer-candidates";
import { ContactModal, type TabId } from "@/components/ContactModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatJpy, formatUsd, usdToJpy } from "@/lib/utils";
import { getDisplayTitle } from "@/lib/project-translation";
import { ExternalLink, Send, UserRound, X } from "lucide-react";

const CONTACT_LABEL: Record<string, string> = {
  ks_message: "KSメッセージ",
  wholesale: "卸申込フォーム",
  business: "法人窓口",
  email: "メール",
  contact: "問い合わせフォーム",
  none: "経路なし",
};

function contactTab(pick: CandidatePick): TabId {
  return pick.evaluation.contact.kind === "ks_message" ? "ks-message" : "email";
}

function whenLabel(pick: CandidatePick): string {
  const { evaluation, project } = pick;
  if (!evaluation.isEnded) {
    return project.days_remaining != null ? `実施中・残り${project.days_remaining}日` : "実施中";
  }
  if (evaluation.monthsSinceEnd == null) return "終了済み";
  return evaluation.monthsSinceEnd === 0 ? "今月終了" : `終了${evaluation.monthsSinceEnd}か月前`;
}

function CandidateCard({
  pick,
  index,
  onContact,
  onSkip,
  cautionNote,
}: {
  pick: CandidatePick;
  index: number;
  onContact: (pick: CandidatePick) => void;
  onSkip: (project: Project) => void;
  cautionNote?: boolean;
}) {
  const { project, evaluation } = pick;
  const creatorUrl = project.platform === "kickstarter" ? kickstarterCreatorUrl(project.original_url) : null;
  const presence = project.japan_presence_result?.summary;

  return (
    <li className="flex gap-4 rounded-xl border border-border bg-card p-4">
      <div className="hidden w-28 shrink-0 sm:block">
        {project.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={project.image_url} alt="" className="h-20 w-28 rounded-md object-cover" />
        ) : (
          <div className="h-20 w-28 rounded-md bg-secondary" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">#{index + 1}</span>
          <Badge variant="secondary">{whenLabel(pick)}</Badge>
          <Badge variant="outline">{CONTACT_LABEL[evaluation.contact.kind]}</Badge>
          {evaluation.relaxed && <Badge variant="outline">日本で売れやすいカテゴリ</Badge>}
          {cautionNote && <Badge variant="warning">要注意（系列ブランド等）</Badge>}
        </div>
        <div>
          <p className="font-medium leading-snug">{getDisplayTitle(project)}</p>
          <p className="truncate text-xs text-muted-foreground">{project.title}</p>
        </div>
        <p className="text-sm">
          {evaluation.basisLabel}{" "}
          <span className="font-semibold text-primary">{formatUsd(evaluation.basisUsd)}</span>
          <span className="text-muted-foreground">（約{formatJpy(usdToJpy(evaluation.basisUsd))}）</span>
          {project.backers ? <span className="text-muted-foreground"> · 支援者 {project.backers.toLocaleString()}人</span> : null}
          {project.category ? <span className="text-muted-foreground"> · {project.category}</span> : null}
        </p>
        {presence && <p className="text-xs text-muted-foreground">🇯🇵 {presence}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <a
            href={project.original_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-secondary"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            商品ページを見る
          </a>
          {creatorUrl && (
            <a
              href={creatorUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-secondary"
              title="作成者の最終ログイン日が見られます。長く来ていない相手はKSメッセージを読まない可能性が高い"
            >
              <UserRound className="h-3.5 w-3.5" />
              作成者（最終ログイン）
            </a>
          )}
          <Button size="sm" onClick={() => onContact(pick)}>
            <Send className="h-3.5 w-3.5" />
            送る（文面を作る）
          </Button>
          <Button size="sm" variant="outline" onClick={() => onSkip(project)}>
            <X className="h-3.5 w-3.5" />
            見送り
          </Button>
        </div>
      </div>
    </li>
  );
}

export function TodayCandidatesClient({
  candidates,
  caution,
}: {
  candidates: CandidatePick[];
  caution: CandidatePick[];
}) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<CandidatePick | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const hide = (id: string) => setHidden((prev) => new Set(Array.from(prev).concat(id)));

  const handleContact = (pick: CandidatePick) => {
    setSelected(pick);
    setModalOpen(true);
  };

  // 見送りは「却下」にして候補から外す。理由は2回目以降の判断材料として残す
  const handleSkip = async (project: Project) => {
    const reason = window.prompt("見送りの理由（任意）: 例）日本で売れなさそう / 既に日本で販売中 / PSE対象", "");
    if (reason === null) return;
    setBusy(project.id);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const note = `${stamp} 見送り（今日の候補）${reason ? `: ${reason}` : ""}`;
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offer_status: "却下",
          offer_note: project.offer_note ? `${project.offer_note}\n${note}` : note,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      hide(project.id);
    } catch (err) {
      window.alert(`見送りの記録に失敗しました: ${err instanceof Error ? err.message : err}`);
    } finally {
      setBusy(null);
    }
  };

  const visible = candidates.filter((c) => !hidden.has(c.project.id));
  const visibleCaution = caution.filter((c) => !hidden.has(c.project.id));

  return (
    <>
      <section className="space-y-3">
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-muted-foreground">
          手順: ①「商品ページを見る」で中身を確認 → ②よければ「送る」で文面を作ってコピー →
          ③Kickstarterの FAQ →「質問する」に貼って送信 → ④「送ったので記録する」。
          合わなければ「見送り」（候補から外れます）。
        </div>
        {visible.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
            今日の候補はありません。日本参入チェック待ちの案件を夜間にチェックすると補充されます。
          </p>
        ) : (
          <ol className="space-y-3">
            {visible.map((pick, i) => (
              <CandidateCard
                key={pick.project.id}
                pick={pick}
                index={i}
                onContact={handleContact}
                onSkip={busy ? () => undefined : handleSkip}
              />
            ))}
          </ol>
        )}
      </section>

      {visibleCaution.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium">🟡 要注意（系列ブランドが日本で販売中など。個別に判断）</h2>
          <ol className="space-y-3">
            {visibleCaution.map((pick, i) => (
              <CandidateCard
                key={pick.project.id}
                pick={pick}
                index={i}
                onContact={handleContact}
                onSkip={busy ? () => undefined : handleSkip}
                cautionNote
              />
            ))}
          </ol>
        </section>
      )}

      <ContactModal
        project={selected?.project ?? null}
        open={modalOpen}
        onOpenChange={setModalOpen}
        initialTab={selected ? contactTab(selected) : undefined}
        onSent={(projectId) => hide(projectId)}
      />
    </>
  );
}
