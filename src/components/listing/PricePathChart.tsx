"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { useI18n } from "@/lib/i18n";
import type { Lang } from "@/lib/copy";
import {
  formatFull,
  formatShort,
  seasonGuideBand,
  winterGuideSteps,
  type ResolvedOffer,
} from "@/lib/pricingConfig";

/** Narrative anchors before the winter floor. December steps come from the pricing engine. */
const OPENING_HUF = 40_000_000;
const STABLE_HUF = 38_000_000;

const HEIGHT = 214;
const PAD_L = 36;
const PAD_R = 8;
const PAD_T = 14;
const PAD_B = 26;
const Y_MIN = 25_000_000;
const Y_MAX = 42_000_000;
const GRID = [25_000_000, 30_000_000, 35_000_000, 40_000_000];

const MONTHS: Record<Lang, readonly string[]> = {
  hu: ["január", "február", "március", "április", "május", "június", "július", "augusztus", "szeptember", "október", "november", "december"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
};

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

type Kind = "history" | "current" | "forecast";

type Point = {
  id: string;
  weight: number;
  huf: number;
  kind: Kind;
  /** Hold this price until the next point, then step. Used for the 2026 monthly decline. */
  stepToNext: boolean;
  period: string;
  tick: string;
  note: string;
  price: string | null;
  kicker: string | null;
  priority: number;
  x: number;
  y: number;
  showTick: boolean;
};

type Copy = {
  summary: string;
  yUnit: string;
  legendActual: string;
  legendCurrent: string;
  legendForecast: string;
  kicker: string;
  openPeriod: string;
  openTick: string;
  openTickNarrow: string;
  openNote: string;
  stablePeriod: string;
  stableTick: string;
  stableTickNarrow: string;
  stableNote: string;
  stairsTick: string;
  stairsTickNarrow: string;
  stairsNote: string;
  sepPeriod: string;
  sepTick: string;
  sepTickNarrow: string;
  sepNote: string;
  troughPeriod: string;
  troughTick: string;
  troughTickNarrow: string;
  troughNote: string;
  stallPeriod: string;
  stallTick: string;
  stallTickNarrow: string;
  stallNote: string;
  seasonPeriod: string;
  seasonTick: string;
  seasonTickNarrow: string;
  seasonNote: string;
  boundary: string;
  pastNote: string;
  currentNote: (step: string) => string;
  futureNote: (step: string) => string;
};

const TEXT: Record<Lang, Copy> = {
  hu: {
    summary: "Irányár alakulása 2025 elejétől a 2027-es szezonkezdetig",
    yUnit: "M Ft",
    legendActual: "Tény irányár",
    legendCurrent: "Aktuális hét",
    legendForecast: "Ütemezett heti emelés",
    kicker: "Aktuális irányár",
    openPeriod: "2025 eleje",
    openTick: "2025. Q1",
    openTickNarrow: "Q1",
    openNote: "Induló piaci megjelenés.",
    stablePeriod: "2025 tavasz – 2026. február",
    stableTick: "2025–26.02",
    stableTickNarrow: "’25–02",
    stableNote: "2025 tavaszától 2026 februárjáig 38 M Ft körül tartó irányársáv.",
    stairsTick: "2026.03–08",
    stairsTickNarrow: "03–08",
    stairsNote: "2026 márciusától augusztusig hónapról hónapra, havi lépcsőkben csökkent a 38 M Ft-os sávtól a szeptemberi 30 M Ft felé.",
    sepPeriod: "2026. szeptember",
    sepTick: "2026.09 (30M)",
    sepTickNarrow: "30M",
    sepNote: "A havi lépcsőzés szeptemberre elérte a 30 M Ft-ot.",
    troughPeriod: "2026. november 3. hete",
    troughTick: "nov. 3. hét",
    troughTickNarrow: "nov.3",
    troughNote:
      "Mélypont a november 3. hetében, amikor a környező telkeket érintő visszaminősítési és tilalmi rendeleti hír megjelent; ez az Lke-4 telek mentes alóla.",
    stallPeriod: "A november 3. hete utáni hét",
    stallTick: "stagnálás",
    stallTickNarrow: "stagn.",
    stallNote: "A mélypont után körülbelül egy hétig vízszintesen stagnált, és nem mozdult el azonnal.",
    seasonPeriod: "2027. január 1.",
    seasonTick: "2027. jan.",
    seasonTickNarrow: "jan.",
    seasonNote: "Innentől csak azonnali birtokbaadás van, egy összegben történő utalással, külön +600 000 Ft-os felár nélkül.",
    boundary: "Csak azonnali átadás, 1 összegben (+600k felár nélkül)",
    pastNote: "A stagnálás utáni emelkedés egyik heti lépcsője.",
    currentNote: (step) => `Aktuális heti lépcső: keddenként 0:01-kor +${step}.`,
    futureNote: (step) => `Ütemezett heti emelés: kedden 0:01-kor +${step}.`,
  },
  en: {
    summary: "Guide price from early 2025 to the 2027 season start",
    yUnit: "M HUF",
    legendActual: "Actual guide price",
    legendCurrent: "Current week",
    legendForecast: "Scheduled weekly rise",
    kicker: "Current guide price",
    openPeriod: "Early 2025",
    openTick: "2025 Q1",
    openTickNarrow: "Q1",
    openNote: "Opening market appearance.",
    stablePeriod: "Spring 2025 – February 2026",
    stableTick: "2025–Feb ’26",
    stableTickNarrow: "’25–02",
    stableNote: "From spring 2025 through February 2026 the guide price held around 38 million HUF.",
    stairsTick: "Mar–Aug ’26",
    stairsTickNarrow: "Mar–Aug",
    stairsNote: "From March through August 2026 the price stepped down month by month, from the 38 million band toward 30 million in September.",
    sepPeriod: "September 2026",
    sepTick: "Sep ’26 (30M)",
    sepTickNarrow: "30M",
    sepNote: "The monthly steps reached 30 million HUF in September.",
    troughPeriod: "3rd week of November 2026",
    troughTick: "Nov wk 3",
    troughTickNarrow: "Nov3",
    troughNote:
      "The low in the 3rd week of November, when decree news on downzoning and a moratorium affected nearby plots; this Lke-4 plot is exempt.",
    stallPeriod: "The week after the 3rd week of November",
    stallTick: "flat week",
    stallTickNarrow: "flat",
    stallNote: "After the low it stayed flat for about a week and did not move at once.",
    seasonPeriod: "1 January 2027",
    seasonTick: "Jan ’27",
    seasonTickNarrow: "Jan",
    seasonNote: "From this date there is only immediate handover, paid as a lump sum, with no separate HUF 600,000 surcharge.",
    boundary: "Immediate handover only, lump sum (no +600k surcharge)",
    pastNote: "One weekly step of the rise after the flat week.",
    currentNote: (step) => `Current weekly step: ${step} every Tuesday at 00:01.`,
    futureNote: (step) => `Scheduled weekly rise of ${step}, on Tuesday at 00:01.`,
  },
  de: {
    summary: "Richtpreis von Anfang 2025 bis zum Saisonstart 2027",
    yUnit: "Mio.",
    legendActual: "Bisheriger Richtpreis",
    legendCurrent: "Aktuelle Woche",
    legendForecast: "Geplante Wochenanhebung",
    kicker: "Aktueller Richtpreis",
    openPeriod: "Anfang 2025",
    openTick: "Q1 2025",
    openTickNarrow: "Q1",
    openNote: "Erster Marktauftritt.",
    stablePeriod: "Frühjahr 2025 – Februar 2026",
    stableTick: "2025–02.26",
    stableTickNarrow: "’25–02",
    stableNote: "Vom Frühjahr 2025 bis Februar 2026 hielt der Richtpreis um 38 Mio. HUF.",
    stairsTick: "03.–08.26",
    stairsTickNarrow: "03–08",
    stairsNote: "Von März bis August 2026 sank der Richtpreis monatlich, in Stufen, von der 38-Mio.-Spanne auf 30 Mio. im September.",
    sepPeriod: "September 2026",
    sepTick: "09.26 (30M)",
    sepTickNarrow: "30M",
    sepNote: "Die monatlichen Stufen erreichten im September 30 Mio. HUF.",
    troughPeriod: "3. Novemberwoche 2026",
    troughTick: "Nov. 3. Wo.",
    troughTickNarrow: "3.Wo.",
    troughNote:
      "Das Tief in der 3. Novemberwoche, als Verordnungsnachrichten zu Rückstufung und Sperre die Nachbargrundstücke betrafen; dieses Lke-4-Grundstück ist davon ausgenommen.",
    stallPeriod: "Die Woche nach der 3. Novemberwoche",
    stallTick: "Stillstand",
    stallTickNarrow: "Stillst.",
    stallNote: "Nach dem Tief blieb der Preis etwa eine Woche waagerecht und bewegte sich nicht sofort.",
    seasonPeriod: "1. Januar 2027",
    seasonTick: "Jan. ’27",
    seasonTickNarrow: "Jan.",
    seasonNote: "Ab diesem Datum gibt es nur die Sofortübergabe, als Einmalzahlung, ohne separaten Aufschlag von 600.000 HUF.",
    boundary: "Nur Sofortübergabe, Einmalzahlung (ohne +600k Aufschlag)",
    pastNote: "Eine Wochenstufe des Anstiegs nach dem Stillstand.",
    currentNote: (step) => `Aktuelle Wochenstufe: jeden Dienstag um 0:01 Uhr +${step}.`,
    futureNote: (step) => `Geplante Wochenanhebung: dienstags um 0:01 Uhr +${step}.`,
  },
};

function civilParts(civil: string): { year: number; month: number; day: number } {
  const [year, month, day] = civil.split("-").map(Number);
  return { year, month, day };
}

function civilPeriod(lang: Lang, civil: string): string {
  const { year, month, day } = civilParts(civil);
  const name = MONTHS[lang][month - 1];
  if (lang === "hu") return `${year}. ${name} ${day}.`;
  if (lang === "de") return `${day}. ${name} ${year}`;
  return `${name} ${day}, ${year}`;
}

function civilTick(lang: Lang, civil: string): string {
  const { month, day } = civilParts(civil);
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  if (lang === "en") return `${MONTHS_SHORT[month - 1]} ${day}`;
  if (lang === "de") return `${dd}.${mm}.`;
  return `${mm}.${dd}.`;
}

function glance(lang: Lang, huf: number): string {
  const short = formatShort(lang, huf);
  if (lang === "en") return short.replace(" million HUF", "M");
  return short;
}

function yOf(huf: number, plotTop: number, plotH: number): number {
  return plotTop + ((Y_MAX - huf) / (Y_MAX - Y_MIN)) * plotH;
}

function linePath(pts: { x: number; y: number }[]): string {
  return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
}

/** Horizontal hold, then a vertical step, for the monthly decline. */
function ribbon(pts: Point[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const prev = i > 0 ? pts[i - 1] : null;
    if (prev?.stepToNext && prev.y !== pts[i].y) out.push({ x: pts[i].x, y: prev.y });
    out.push({ x: pts[i].x, y: pts[i].y });
  }
  return out;
}

function areaPath(pts: { x: number; y: number }[], base: number): string {
  if (pts.length < 2) return "";
  const last = pts[pts.length - 1];
  const first = pts[0];
  return `${linePath(pts)} L${last.x.toFixed(1)} ${base} L${first.x.toFixed(1)} ${base} Z`;
}

function nearestPoint(points: Point[], x: number, y: number): string | null {
  let bestId: string | null = null;
  let best = 24;
  for (const p of points) {
    const dist = Math.hypot(p.x - x, p.y - y);
    if (dist < best) {
      best = dist;
      bestId = p.id;
    }
  }
  let segId: string | null = null;
  let segBest = 14;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const legs =
      a.stepToNext && a.y !== b.y
        ? [
            { x1: a.x, y1: a.y, x2: b.x, y2: a.y, id: a.id },
            { x1: b.x, y1: a.y, x2: b.x, y2: b.y, id: b.id },
          ]
        : [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y, id: "" }];
    for (const leg of legs) {
      const dx = leg.x2 - leg.x1;
      const dy = leg.y2 - leg.y1;
      const len2 = dx * dx + dy * dy;
      if (len2 === 0) continue;
      const t = Math.max(0, Math.min(1, ((x - leg.x1) * dx + (y - leg.y1) * dy) / len2));
      const px = leg.x1 + t * dx;
      const py = leg.y1 + t * dy;
      const dist = Math.hypot(x - px, y - py);
      if (dist >= segBest) continue;
      segBest = dist;
      segId = leg.id || (t < 0.5 ? a.id : b.id);
    }
  }
  if (bestId && best <= 18) return bestId;
  return segId ?? bestId;
}

/** Even monthly steps from the 38 M Ft band down to exactly 30 M Ft in September. */
const MONTHS_OF_DECLINE = [3, 4, 5, 6, 7, 8, 9] as const;
const SEPTEMBER_HUF = 30_000_000;

function monthlyStepHuf(index: number): number {
  if (index === MONTHS_OF_DECLINE.length - 1) return SEPTEMBER_HUF;
  const raw = STABLE_HUF - ((index + 1) * (STABLE_HUF - SEPTEMBER_HUF)) / MONTHS_OF_DECLINE.length;
  return Math.round(raw / 100_000) * 100_000;
}

function buildPoints(lang: Lang, offer: ResolvedOffer, width: number): Point[] {
  const copy = TEXT[lang];
  const steps = winterGuideSteps();
  const floor = steps[0];
  const climbs = steps.filter((step) => step.weekIndex > 0);
  const band = seasonGuideBand();
  const stepLabel = formatFull(lang, offer.weeklyStepHuf);
  const floorIsCurrent = offer.phase === "winter" && offer.weekIndex <= 0;
  const seasonIsCurrent = offer.phase === "season";
  const narrow = width < 520;
  const tick = (full: string, compact: string) => (narrow ? compact : full);

  const monthStart = 2.85;
  const monthGap = 0.5;
  const sepWeight = monthStart + (MONTHS_OF_DECLINE.length - 1) * monthGap;
  const troughWeight = sepWeight + (narrow ? 2.05 : 1.9);
  const stallWeight = troughWeight + (narrow ? 2.2 : 1.65);
  const weekStart = stallWeight + (narrow ? 2.55 : 1.25);
  const weekGap = 0.7;

  const draft: Omit<Point, "x" | "y" | "showTick">[] = [
    {
      id: "open",
      weight: 0,
      huf: OPENING_HUF,
      kind: "history",
      stepToNext: false,
      period: copy.openPeriod,
      tick: tick(copy.openTick, copy.openTickNarrow),
      note: copy.openNote,
      price: formatShort(lang, OPENING_HUF),
      kicker: null,
      priority: 4,
    },
    {
      id: "band",
      weight: 0.7,
      huf: STABLE_HUF,
      kind: "history",
      stepToNext: false,
      period: copy.stablePeriod,
      tick: "",
      note: copy.stableNote,
      price: formatShort(lang, STABLE_HUF),
      kicker: null,
      priority: 0,
    },
    {
      id: "feb",
      weight: 2.15,
      huf: STABLE_HUF,
      kind: "history",
      stepToNext: true,
      period: copy.stablePeriod,
      tick: tick(copy.stableTick, copy.stableTickNarrow),
      note: copy.stableNote,
      price: formatShort(lang, STABLE_HUF),
      kicker: null,
      priority: narrow ? 1 : 3,
    },
  ];

  MONTHS_OF_DECLINE.forEach((month, index) => {
    const huf = monthlyStepHuf(index);
    const isSeptember = month === 9;
    const name = MONTHS[lang][month - 1];
    const period = lang === "hu" ? `2026. ${name}` : `${name} 2026`;
    draft.push({
      id: `m${String(month).padStart(2, "0")}`,
      weight: monthStart + index * monthGap,
      huf,
      kind: "history",
      stepToNext: !isSeptember,
      period: isSeptember ? copy.sepPeriod : period,
      tick: isSeptember
        ? tick(copy.sepTick, copy.sepTickNarrow)
        : month === 5
          ? tick(copy.stairsTick, copy.stairsTickNarrow)
          : "",
      note: isSeptember ? copy.sepNote : copy.stairsNote,
      price: formatShort(lang, huf),
      kicker: null,
      priority: isSeptember ? 5 : month === 5 ? 3 : 0,
    });
  });

  draft.push({
    id: "trough",
    weight: troughWeight,
    huf: floor.deferredHuf,
    kind: "history",
    stepToNext: false,
    period: copy.troughPeriod,
    tick: tick(copy.troughTick, copy.troughTickNarrow),
    note: copy.troughNote,
    price: formatShort(lang, floor.deferredHuf),
    kicker: null,
    priority: 5,
  });
  draft.push({
    id: "stall",
    weight: stallWeight,
    huf: floor.deferredHuf,
    kind: floorIsCurrent ? "current" : "history",
    stepToNext: false,
    period: copy.stallPeriod,
    tick: tick(copy.stallTick, copy.stallTickNarrow),
    note: copy.stallNote,
    price: formatShort(lang, floor.deferredHuf),
    kicker: floorIsCurrent ? copy.kicker : null,
    priority: floorIsCurrent ? 6 : 4,
  });

  climbs.forEach((step, index) => {
    const isCurrent = offer.phase === "winter" && step.weekIndex === offer.weekIndex;
    const huf = isCurrent && offer.deferred ? offer.deferred.totalHuf : step.deferredHuf;
    const kind: Kind = seasonIsCurrent ? "history" : isCurrent ? "current" : step.weekIndex < offer.weekIndex ? "history" : "forecast";
    draft.push({
      id: `week-${step.weekIndex}`,
      weight: weekStart + index * weekGap,
      huf,
      kind,
      stepToNext: false,
      period: civilPeriod(lang, step.on),
      tick: civilTick(lang, step.on),
      note: isCurrent ? copy.currentNote(stepLabel) : kind === "forecast" ? copy.futureNote(stepLabel) : copy.pastNote,
      price: formatShort(lang, huf),
      kicker: isCurrent ? copy.kicker : null,
      priority: isCurrent ? 6 : 2,
    });
  });

  draft.push({
    id: "season",
    weight: weekStart + climbs.length * weekGap + 0.55,
    huf: band.deferredHuf,
    kind: seasonIsCurrent ? "current" : "forecast",
    stepToNext: false,
    period: copy.seasonPeriod,
    tick: tick(copy.seasonTick, copy.seasonTickNarrow),
    note: copy.seasonNote,
    price: formatShort(lang, band.deferredHuf),
    kicker: seasonIsCurrent ? copy.kicker : null,
    priority: seasonIsCurrent ? 6 : 5,
  });

  const plotTop = PAD_T;
  const plotBottom = HEIGHT - PAD_B;
  const plotH = plotBottom - plotTop;
  const innerL = PAD_L + 16;
  const innerR = Math.max(innerL + 40, width - 28);
  const minW = draft[0].weight;
  const maxW = draft[draft.length - 1].weight;
  const span = maxW - minW || 1;

  const placed: Point[] = draft.map((point) => ({
    ...point,
    x: innerL + ((point.weight - minW) / span) * (innerR - innerL),
    y: yOf(point.huf, plotTop, plotH),
    showTick: false,
  }));

  const ranked = [...placed].sort((a, b) => b.priority - a.priority || a.x - b.x);
  const taken: { left: number; right: number }[] = [];
  const shown = new Set<string>();
  for (const point of ranked) {
    if (!point.tick) continue;
    const textW = point.tick.length * 4.5 + 8;
    const half = textW / 2;
    const left = point.x - half < 2 ? 2 : point.x + half > width - 2 ? width - 2 - textW : point.x - half;
    const span = { left, right: left + textW };
    if (taken.some((slot) => span.left < slot.right && slot.left < span.right)) continue;
    taken.push(span);
    shown.add(point.id);
  }
  return placed.map((point) => ({ ...point, showTick: shown.has(point.id) }));
}

function tipStyle(point: Point, width: number): { left: number; top: number; width: number } {
  const tipW = Math.min(228, Math.max(160, width - 12));
  const tipH = 118;
  let left = point.x + 12;
  if (left + tipW > width - 4) left = point.x - tipW - 12;
  if (left < 4) left = 4;
  let top = point.y - tipH / 2;
  if (top < 4) top = 4;
  if (top + tipH > HEIGHT - 4) top = HEIGHT - tipH - 4;
  return { left, top, width: tipW };
}

export function PricePathChart() {
  const { lang, offer } = useI18n();
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const gradRaw = useId();
  const gradId = `price-path-${gradRaw.replace(/:/g, "")}`;

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const apply = () => {
      const next = Math.round(el.clientWidth);
      if (next > 0) setWidth(next);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const points = useMemo(() => (width > 0 ? buildPoints(lang, offer, width) : []), [lang, offer, width]);
  const active = points.find((point) => point.id === activeId) ?? null;
  const copy = TEXT[lang];

  const plotBottom = HEIGHT - PAD_B;
  const actual = points.filter((point) => point.kind !== "forecast");
  const forecast = points.filter((point) => point.kind === "forecast");
  const forecastLine = actual.length > 0 && forecast.length > 0 ? [actual[actual.length - 1], ...forecast] : forecast;
  const actualPath = ribbon(actual);
  const forecastPath = ribbon(forecastLine);
  const current = points.find((point) => point.kind === "current") ?? null;
  const boundaryPoint = points.find((point) => point.id === "season") ?? null;
  const drawOrder = [...points.filter((point) => point.kind !== "current"), ...(current ? [current] : [])];

  function onPlotMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.pointerType !== "mouse" || width <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * width;
    const y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
    setActiveId(nearestPoint(points, x, y));
  }

  const chipLabel = current && active?.id !== current.id ? glance(lang, current.huf) : null;

  return (
    <figure
      className="rounded-xl border border-[#d4c9b5] bg-[#fffdf8] px-2 pb-2 pt-2 sm:px-3"
      aria-label={copy.summary}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse") return;
        const target = event.target as Element | null;
        if (!target?.closest?.("[data-point]")) setActiveId(null);
      }}
      onMouseLeave={() => setActiveId(null)}
      onKeyDown={(event) => {
        if (event.key === "Escape") setActiveId(null);
      }}
    >
      <div ref={boxRef} className="relative h-[214px]">
        {width > 0 && points.length > 0 ? (
          <svg
            width={width}
            height={HEIGHT}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            role="group"
            className="block max-w-full touch-manipulation"
            style={{ fontFamily: "inherit" }}
            onPointerMove={onPlotMove}
          >
            <defs>
              <linearGradient id={`${gradId}-actual`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1a4530" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#1a4530" stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id={`${gradId}-forecast`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#e8b84a" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#e8b84a" stopOpacity="0.03" />
              </linearGradient>
            </defs>
            <text x={2} y={11} fill="#6b6154" fontSize={10}>
              {copy.yUnit}
            </text>
            {GRID.map((huf) => {
              const y = yOf(huf, PAD_T, plotBottom - PAD_T);
              return (
                <text key={`label-${huf}`} x={PAD_L - 6} y={y} dy="0.32em" textAnchor="end" fill="#6b6154" fontSize={10}>
                  {String(huf / 1_000_000)}
                </text>
              );
            })}
            {actualPath.length > 1 ? <path d={areaPath(actualPath, plotBottom)} fill={`url(#${gradId}-actual)`} /> : null}
            {forecastPath.length > 1 ? <path d={areaPath(forecastPath, plotBottom)} fill={`url(#${gradId}-forecast)`} /> : null}
            {GRID.map((huf) => {
              const y = yOf(huf, PAD_T, plotBottom - PAD_T);
              return (
                <line
                  key={`grid-${huf}`}
                  x1={PAD_L}
                  x2={width - PAD_R}
                  y1={y}
                  y2={y}
                  stroke={huf === Y_MIN ? "#d4c9b5" : "#eadfce"}
                  strokeWidth={1}
                />
              );
            })}
            {actualPath.length > 1 ? (
              <path d={linePath(actualPath)} fill="none" stroke="#1a4530" strokeWidth={2.25} strokeLinejoin="miter" strokeMiterlimit={2} strokeLinecap="butt" />
            ) : null}
            {forecastPath.length > 1 ? (
              <path
                d={linePath(forecastPath)}
                fill="none"
                stroke="#b8862f"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray="5 4"
              />
            ) : null}
            {boundaryPoint ? (
              <line
                x1={boundaryPoint.x}
                x2={boundaryPoint.x}
                y1={PAD_T}
                y2={plotBottom}
                stroke="#0f2e1f"
                strokeWidth={1.5}
                strokeDasharray="3 3"
              />
            ) : null}
            {current ? (
              <line
                x1={current.x}
                x2={current.x}
                y1={current.y}
                y2={plotBottom}
                stroke="#e8b84a"
                strokeWidth={1}
                strokeDasharray="2 3"
              />
            ) : null}
            {points.map((point) => {
              if (!point.showTick) return null;
              const half = (point.tick.length * 4.5 + 8) / 2;
              const anchor = point.x - half < 2 ? "start" : point.x + half > width - 2 ? "end" : "middle";
              const x = anchor === "start" ? 2 : anchor === "end" ? width - 2 : point.x;
              return (
                <text
                  key={`${point.id}-tick`}
                  x={x}
                  y={HEIGHT - 8}
                  textAnchor={anchor}
                  fill={point.kind === "current" ? "#0f2e1f" : "#6b6154"}
                  fontSize={10}
                  fontWeight={point.kind === "current" ? 600 : 500}
                >
                  {point.tick}
                </text>
              );
            })}
            {drawOrder.map((point) => {
              const on = activeId === point.id;
              return (
                <g
                  key={point.id}
                  data-point={point.id}
                  tabIndex={0}
                  role="button"
                  aria-label={[point.kicker, point.period, point.price, point.note].filter(Boolean).join(". ")}
                  className="cursor-pointer outline-none"
                  onFocus={() => setActiveId(point.id)}
                  onBlur={() => setActiveId((cur) => (cur === point.id ? null : cur))}
                  onPointerUp={(event) => {
                    if (event.pointerType === "mouse") return;
                    event.stopPropagation();
                    setActiveId((cur) => (cur === point.id ? null : point.id));
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    setActiveId((cur) => (cur === point.id ? null : point.id));
                  }}
                >
                  <circle
                    cx={point.x}
                    cy={point.y}
                    r={point.id.startsWith("m") && point.id !== "m09" ? 8 : width < 480 ? 12 : 15}
                    fill="transparent"
                  />
                  {on ? <circle cx={point.x} cy={point.y} r={10} fill="none" stroke="#e8b84a" strokeWidth={1.5} /> : null}
                  {point.kind === "current" ? (
                    <>
                      <circle cx={point.x} cy={point.y} r={11} fill="#e8b84a" opacity={0.28} />
                      <circle cx={point.x} cy={point.y} r={6.5} fill="#e8b84a" stroke="#0f2e1f" strokeWidth={2} />
                    </>
                  ) : (
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r={3.6}
                      fill="#fffdf8"
                      stroke={point.kind === "forecast" ? "#b8862f" : "#1a4530"}
                      strokeWidth={2}
                    />
                  )}
                </g>
              );
            })}
            {current && chipLabel ? (
              <g pointerEvents="none">
                <Chip x={current.x} y={current.y} label={chipLabel} width={width} />
              </g>
            ) : null}
          </svg>
        ) : null}
        {boundaryPoint ? <BoundaryNote x={boundaryPoint.x} width={width} text={copy.boundary} /> : null}
        {active ? <Tooltip point={active} width={width} /> : null}
      </div>
      <ul className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-[11px] leading-none text-[#5a5146]">
        <li className="inline-flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden className="shrink-0">
            <line x1="0" y1="4" x2="22" y2="4" stroke="#1a4530" strokeWidth="2" />
            <circle cx="11" cy="4" r="2.4" fill="#fffdf8" stroke="#1a4530" strokeWidth="1.5" />
          </svg>
          {copy.legendActual}
        </li>
        <li className="inline-flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden className="shrink-0">
            <circle cx="6" cy="6" r="4.5" fill="#e8b84a" stroke="#0f2e1f" strokeWidth="1.4" />
          </svg>
          {copy.legendCurrent}
        </li>
        <li className="inline-flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden className="shrink-0">
            <line x1="0" y1="4" x2="22" y2="4" stroke="#b8862f" strokeWidth="2" strokeDasharray="4 3" />
          </svg>
          {copy.legendForecast}
        </li>
      </ul>
    </figure>
  );
}

function Chip({ x, y, label, width }: { x: number; y: number; label: string; width: number }) {
  const chipW = Math.ceil(label.length * 6.15 + 14);
  const chipH = 16;
  let left = x - chipW / 2;
  left = Math.max(2, Math.min(left, width - chipW - 2));
  let top = y - 24;
  if (top < 2) top = y + 12;
  return (
    <g>
      <rect x={left} y={top} width={chipW} height={chipH} rx={4} fill="#fffdf8" stroke="#e8b84a" strokeWidth={1} />
      <text x={left + chipW / 2} y={top + 11.5} textAnchor="middle" fill="#0f2e1f" fontSize={10} fontWeight={600}>
        {label}
      </text>
    </g>
  );
}

function BoundaryNote({ x, width, text }: { x: number; width: number; text: string }) {
  const boxW = width < 520 ? Math.min(150, Math.max(112, x - 48)) : Math.min(224, Math.max(160, x - 12));
  const left = Math.max(4, Math.min(x - boxW - 6, width - boxW - 4));
  return (
    <div
      className="pointer-events-none absolute z-[1] rounded-md border border-[#1a4530]/35 bg-[#fffdf8] px-1.5 py-1 text-[10px] leading-snug text-[#241f18]"
      style={{ left, top: 2, width: boxW }}
    >
      <p className="font-semibold text-[#0f2e1f]">2027.01.01.</p>
      <p>{text}</p>
    </div>
  );
}

function Tooltip({ point, width }: { point: Point; width: number }) {
  const box = tipStyle(point, width);
  return (
    <div
      className="pointer-events-none absolute z-10 rounded-md border border-[#d4c9b5] bg-[#fffdf8] px-2.5 py-2 shadow-[0_8px_24px_rgba(36,31,24,0.14)]"
      style={{ left: box.left, top: box.top, width: box.width }}
      role="tooltip"
    >
      {point.kicker ? <p className="text-[11px] font-semibold text-[#8a6416]">{point.kicker}</p> : null}
      <p className={`text-[11px] font-medium text-[#5a5146] ${point.kicker ? "mt-0.5" : ""}`}>{point.period}</p>
      {point.price ? <p className="mt-0.5 text-sm font-semibold leading-snug text-[#0f2e1f]">{point.price}</p> : null}
      <p className="mt-1 text-[11px] leading-snug text-[#241f18]">{point.note}</p>
    </div>
  );
}
