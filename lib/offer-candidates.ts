import type { Project } from "./types";

/**
 * 「今日の候補」— オファーをかける案件を毎日選ぶためのルール。
 *
 * オーナー方針（2026-11-28）:
 *   ・日本で売れなさそうなものは扱わない → 調達額（実施中は着地見込み）で足切り
 *   ・責任が生じるもの（PSE）は扱わない。技適は扱ってよい
 *   ・食品も扱わない（食品衛生法の責任が自社にかかるため）
 *   ・連絡が取れる案件だけを出す（Kickstarterは「質問する」で未支援でも送れる）
 *   ・最終判断はオーナーが商品ページを見て行う。ここでは候補を絞るだけ
 *
 * 費用: AIも有料APIも使わない（キーワードと数値だけで判定）。
 */

/** 終了済み案件の足切り（USD）。約1,500万円 */
export const MIN_RAISED_ENDED_USD = 100_000;
/** 実施中案件の足切り（着地見込み、USD） */
export const MIN_PROJECTED_ACTIVE_USD = 100_000;
/** 「日本のほうが売れる」カテゴリは基準を半分に緩める */
export const RELAXED_FACTOR = 0.5;
/** 着地見込みを出すのに必要な最低経過日数（開始直後は数字が暴れる） */
export const MIN_ELAPSED_DAYS = 7;
/** 1日に出す候補数 */
export const DAILY_CANDIDATES = 10;

/**
 * 日本のほうが売れた実績がある／売れやすいカテゴリ。
 * 例: セキュリティカメラは米国より日本で売れた事例がある（オーナー談）。
 * 増やすときはここに足す。
 */
const RELAXED_KEYWORDS: RegExp[] = [
  /security cam/i,
  /surveillance/i,
  /doorbell cam/i,
  /dash ?cam/i,
  /防犯カメラ/,
  /見守りカメラ/,
  /ドライブレコーダー/,
];

/**
 * PSE（電気用品安全法）で自社に責任が生じるもの。
 * 本体がコンセント直結の家電、モバイルバッテリー、充電器・ACアダプター、大型電池。
 * USB給電の小物（充電器は別売り）は対象外として残す。
 * 電動モビリティもPSEではないが事故時の責任が重いため同じ扱いにする。
 */
const PSE_RULES: { label: string; pattern: RegExp; titleOnly?: boolean }[] = [
  { label: "モバイルバッテリー", pattern: /power ?bank|モバイルバッテリー/i },
  { label: "ポータブル電源・大型電池", pattern: /power station|portable power|solar generator|battery generator|home battery|\bv2l\b|ev charger|ポータブル電源|蓄電池/i },
  { label: "充電器・ACアダプター", pattern: /\bcharger\b|charging station|charging dock|\bgan\b|\b\d{2,3}w\b.*charg|充電器|ACアダプター/i },
  { label: "加熱・調理家電", titleOnly: true, pattern: /\bheaters?\b|heating (?:element|pad|system|coil)|(?<!dutch )\boven\b(?![- ]?(?:safe|proof))|air ?fryer|fryer|cooker|\bstoves?\b|induction (?:cooktop|cooker|hob|stove|heater|burner)|kettle|toaster|grill\b|(?<!portable )espresso machine|coffee (?:maker|machine)|heat press|sauna|hot tub|cools?,? (?:and |& )?heats?|heats?,? (?:and |& )?cools?|electric blanket|heating pad|climate (?:mattress|cover|cushion)|mattress cover|ヒーター|(?<!ダッチ)オーブン(?!対応|可|使用|OK|ＯＫ|でも)|電気ケトル|調理家電/i },
  { label: "洗浄・乾燥家電", pattern: /dishwasher|washing machine|\bwasher\b|dryer|食洗機|洗濯機|乾燥機/i },
  { label: "冷却・空調家電", pattern: /\b(?:refrigerator|fridge|freezer)\b(?!\s*(?:calendar|magnet|organi[sz]er))|ice maker|air ?conditioner|\bac unit\b|dehumidifier|humidifier|air purifier|冷蔵庫(?!カレンダー)|冷凍庫|エアコン|除湿機|加湿器|空気清浄機/i },
  {
    label: "大型家電・電動工具",
    pattern:
      /(?:3d|uv|apparel|dtf|inkjet|sublimation|resin|full-color|colou?r|photo)\b[^|:]{0,20}printer|embroidery machine|sewing machine|laser (?:engraver|cutter|welder|cleaner|machine|tv)|(?:desktop|portable|\d-axis|industrial|ai)\s+(?:\w+\s+)?cnc|cnc\s+(?:machine|mill|router|lathe|carver|power)|\bcnc\s*:|\bcnc with\b|\blathe\b|sander\b|electric (?:\w+ )?(?:drill|saw)\b|welder|soldering station|projector|\btv\b|television|vacuum (?:cleaner|steamer|sealer)|robot vacuum|cordless vacuum|blender|juicer|stand mixer|home gym|\bnas\b|swim jet|pool pump|mower|3Dプリンター|レーザー加工機|溶接機|プロジェクター|掃除機|芝刈り/i,
  },
  { label: "電動モビリティ", pattern: /e-?bike|electric bike|e-?scooter|electric scooter|electric skateboard|onewheel|電動自転車|電動キックボード|電動スクーター/i },
];

/**
 * 日本法人・正規代理店を持つ大手ブランド。
 * 独占権を渡す相手ではなく、日本参入チェックでも親ブランドを見落としやすい
 * （eufyMake は Anker、xTool Apparel Printer は xTool の製品）。増やすときはここに足す。
 */
const BIG_BRANDS =
  /\b(?:anker|eufy|eufymake|soundcore|xtool|snapmaker|creality|bambu ?lab|elegoo|anycubic|ugreen|xgimi|keychron|dreame|roborock|ecovacs|dji|insta360|ecoflow|jackery|bluetti|xiaomi|segway|ninebot|baseus|cosori|govee|wyze|reolink|samsung|lenovo|sony|razer|logitech|8bitdo|flipper|tcl|hisense|philips|garmin|fitbit|amazfit|withings|oura)\b/i;

/** 扱わないカテゴリ（食品・飲食店・農園・書籍など、輸入販売の対象外） */
const EXCLUDED_CATEGORY = /^(food|飲食|食品)|restaurant|farms?\b|cookbook|publishing|film|music|theater|dance|journalism|comics|art\b/i;

export type ContactKind = "ks_message" | "wholesale" | "business" | "email" | "contact" | "none";

export interface CandidateEvaluation {
  eligible: boolean;
  /** 除外理由（eligible=false のとき） */
  excludeReason: string | null;
  /** 判定に使った金額（終了済み=調達額、実施中=着地見込み） */
  basisUsd: number;
  basisLabel: string;
  /** 「日本のほうが売れる」カテゴリとして基準を緩めたか */
  relaxed: boolean;
  /** 一番に使う連絡経路 */
  contact: { kind: ContactKind; label: string; url: string | null };
  /** 並べ替え用の点数（高いほど上） */
  rank: number;
  isEnded: boolean;
  /** 終了から何か月か（実施中は null） */
  monthsSinceEnd: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function textOf(p: Project): string {
  return [p.title, p.subtitle, p.title_ja, p.subtitle_ja].filter(Boolean).join(" \n ");
}

export function isEnded(p: Project, now = Date.now()): boolean {
  if (p.status === "ended" || p.status === "archived") return true;
  if (p.deadline_at) {
    const end = new Date(p.deadline_at).getTime();
    if (!Number.isNaN(end) && end < now) return true;
  }
  return false;
}

/**
 * 着地見込み額 = 現在の調達額 ÷ 経過日数 × 全期間日数。
 * Kickstarterは終盤に伸びるため控えめな数字になる（=甘く判定しない）。
 * 経過日数が短すぎるとき・日付が無いときは null。
 */
export function projectedFinalUsd(p: Project, now = Date.now()): number | null {
  if (!p.launched_at || !p.deadline_at) return null;
  const start = new Date(p.launched_at).getTime();
  const end = new Date(p.deadline_at).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
  const elapsedDays = (Math.min(now, end) - start) / DAY_MS;
  if (elapsedDays < MIN_ELAPSED_DAYS) return null;
  const totalDays = (end - start) / DAY_MS;
  return (p.raised_usd / elapsedDays) * totalDays;
}

export function isRelaxedCategory(p: Project): boolean {
  const text = textOf(p);
  return RELAXED_KEYWORDS.some((re) => re.test(text));
}

/** PSE等で扱わない理由。該当しなければ null */
export function pseRisk(p: Project): string | null {
  const text = textOf(p);
  // 加熱・調理は説明文に「オーブン対応」「均一に加熱」等が頻出するため、商品名だけで判定する
  const title = [p.title, p.title_ja].filter(Boolean).join(" \n ");
  const hit = PSE_RULES.find((rule) => rule.pattern.test(rule.titleOnly ? title : text));
  return hit ? hit.label : null;
}

/** 大手ブランド名。該当しなければ null（タイトルだけで見る。説明文は他社名が混ざるため） */
export function bigBrand(p: Project): string | null {
  const m = (p.title ?? "").match(BIG_BRANDS);
  return m ? m[0] : null;
}

/** Kickstarterの「質問する」があるFAQページのURL */
export function kickstarterFaqUrl(originalUrl: string): string | null {
  const m = originalUrl.match(/^(https?:\/\/(?:www\.)?kickstarter\.com\/projects\/[^/?#]+\/[^/?#]+)/);
  return m ? `${m[1]}/faqs` : null;
}

/** Kickstarterの作成者タブ（最終ログイン日が見える） */
export function kickstarterCreatorUrl(originalUrl: string): string | null {
  const m = originalUrl.match(/^(https?:\/\/(?:www\.)?kickstarter\.com\/projects\/[^/?#]+\/[^/?#]+)/);
  return m ? `${m[1]}/creator` : null;
}

/**
 * 連絡経路を決める。
 * 先方が用意した卸・法人窓口 → メール → Kickstarterのメッセージ → 一般問い合わせ の順。
 * Kickstarter案件はメッセージがあるので必ず経路がある。
 */
export function pickContact(p: Project): CandidateEvaluation["contact"] {
  const best = p.contact_routes?.best ?? null;
  if (best && (best.kind === "wholesale" || best.kind === "business")) {
    return { kind: best.kind, label: best.label || "卸・法人窓口", url: best.url };
  }
  if (p.maker_email) {
    return { kind: "email", label: p.maker_email, url: `mailto:${p.maker_email}` };
  }
  if (p.platform === "kickstarter" && p.original_url) {
    const faq = kickstarterFaqUrl(p.original_url);
    if (faq) return { kind: "ks_message", label: "Kickstarterのメッセージ（FAQ →「質問する」）", url: faq };
  }
  if (best) {
    return { kind: "contact", label: best.label || "問い合わせ窓口", url: best.url };
  }
  if (p.maker_contact_form) {
    return { kind: "contact", label: "問い合わせフォーム", url: p.maker_contact_form };
  }
  return { kind: "none", label: "連絡経路なし", url: null };
}

function monthsBetween(fromMs: number, toMs: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / (30.44 * DAY_MS)));
}

/** 古い終了案件ほど相手が動いていない可能性が高いので点数を下げる */
function freshnessFactor(monthsSinceEnd: number | null): number {
  if (monthsSinceEnd == null) return 1.1; // 実施中は今が一番話を聞いてもらいやすい
  if (monthsSinceEnd <= 6) return 1;
  if (monthsSinceEnd <= 12) return 0.8;
  if (monthsSinceEnd <= 24) return 0.6;
  return 0.4;
}

export function evaluateCandidate(p: Project, now = Date.now()): CandidateEvaluation {
  const ended = isEnded(p, now);
  const relaxed = isRelaxedCategory(p);
  const factor = relaxed ? RELAXED_FACTOR : 1;
  const contact = pickContact(p);

  let monthsSinceEnd: number | null = null;
  if (ended && p.deadline_at) {
    const end = new Date(p.deadline_at).getTime();
    if (!Number.isNaN(end)) monthsSinceEnd = monthsBetween(end, now);
  }

  let basisUsd: number;
  let basisLabel: string;
  if (ended) {
    basisUsd = p.raised_usd ?? 0;
    basisLabel = "調達額";
  } else {
    const projected = projectedFinalUsd(p, now);
    // 見込みが出せないとき（開始直後など）は、すでに集まった額だけで判定する
    basisUsd = Math.max(projected ?? 0, p.raised_usd ?? 0);
    basisLabel = projected != null ? "着地見込み" : "現在の調達額";
  }

  const result = (excludeReason: string | null): CandidateEvaluation => ({
    eligible: excludeReason == null,
    excludeReason,
    basisUsd,
    basisLabel,
    relaxed,
    contact,
    rank: excludeReason == null ? basisUsd * freshnessFactor(monthsSinceEnd) : 0,
    isEnded: ended,
    monthsSinceEnd,
  });

  if (p.offer_status !== "未接触" && p.offer_status !== "ウォッチ中") {
    return result(`オファー状況: ${p.offer_status}`);
  }
  if (p.category && EXCLUDED_CATEGORY.test(p.category)) {
    return result(`扱わないカテゴリ（${p.category}）`);
  }
  const pse = pseRisk(p);
  if (pse) return result(`PSE等で責任が生じる（${pse}）`);
  const brand = bigBrand(p);
  if (brand) return result(`大手ブランド（${brand}）`);

  const threshold = (ended ? MIN_RAISED_ENDED_USD : MIN_PROJECTED_ACTIVE_USD) * factor;
  if (basisUsd < threshold) {
    return result(`${basisLabel}が基準未満（$${Math.round(basisUsd).toLocaleString()} < $${threshold.toLocaleString()}）`);
  }

  if (p.japan_presence_verdict === "entered") return result("日本参入済み");
  if (contact.kind === "none") return result("連絡経路なし");
  if (p.site_alive === false) return result("公式サイトが落ちている");

  return result(null);
}

export interface CandidatePick {
  project: Project;
  evaluation: CandidateEvaluation;
}

export interface CandidateSummary {
  /** 今日の候補（日本参入チェック済みで「未参入」だったもの） */
  today: CandidatePick[];
  /** 条件は満たすが日本参入チェックがまだのもの（夜間チェック待ち） */
  awaitingCheck: CandidatePick[];
  /** 「要注意」判定（系列ブランドが日本で販売中など）。オーナーが個別に判断する */
  caution: CandidatePick[];
  /** 条件を満たす全件数（参入チェック前後を問わず） */
  poolSize: number;
  /** 除外理由の内訳（多い順） */
  excludedBreakdown: { reason: string; count: number }[];
}

/** 除外理由を集計用に丸める（金額の数字を落とす） */
function reasonKey(reason: string): string {
  return reason.replace(/（.*）$/, "").replace(/が基準未満.*/, "が基準未満");
}

export function selectCandidates(projects: Project[], now = Date.now(), limit = DAILY_CANDIDATES): CandidateSummary {
  const eligible: CandidatePick[] = [];
  const excluded = new Map<string, number>();

  for (const project of projects) {
    const evaluation = evaluateCandidate(project, now);
    if (evaluation.eligible) {
      eligible.push({ project, evaluation });
    } else if (evaluation.excludeReason) {
      const key = reasonKey(evaluation.excludeReason);
      excluded.set(key, (excluded.get(key) ?? 0) + 1);
    }
  }

  eligible.sort((a, b) => b.evaluation.rank - a.evaluation.rank);

  const verdict = (c: CandidatePick) => c.project.japan_presence_verdict as string | null | undefined;
  const checked = eligible.filter((c) => verdict(c) === "clear");
  const caution = eligible.filter((c) => verdict(c) === "caution");
  const awaitingCheck = eligible.filter((c) => !verdict(c) || verdict(c) === "unknown");

  return {
    today: checked.slice(0, limit),
    awaitingCheck,
    caution,
    poolSize: eligible.length,
    excludedBreakdown: Array.from(excluded.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
  };
}
