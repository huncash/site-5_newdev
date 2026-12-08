import type { Copy, Lang } from "@/lib/copy";

/**
 * Single source of truth for the public price.
 * Civil dates are Europe/Budapest.
 *
 * November introductory tier: closed.
 * Current winter floor (week of Tuesday 2026-12-01): deferred 27.1 M / immediate 27.7 M.
 * From that week the guide price steps up every Tuesday at 00:01 (Europe/Budapest)
 * by exactly WEEKLY_STEP_HUF toward the seasonal band (~29.5 M deferred / ~30.2 M immediate).
 * From 1 Jan 2027: immediate only at the seasonal immediate band.
 *
 * ?previewDate=YYYY-MM-DD overrides the clock for testing.
 * Nyilvános copy: tilos SZJA, adó, „év végi akció”, „fix ár”, alku-tiltás.
 */

export const PLOT_SQM = 1046;
export const BUILDABLE_SQM = 313;

const WINTER_LAST = "2026-12-31";
/** Tuesday after November closed — week 0 floor prices apply until the next Tuesday 00:01. */
const ESCALATION_START = "2026-12-01";
const BASE_DEFERRED_HUF = 27_100_000;
const BASE_IMMEDIATE_HUF = 27_700_000;
/** Exact weekly step, applied Tuesdays at 00:01 Europe/Budapest. */
const WEEKLY_STEP_HUF = 450_000;
const CAP_DEFERRED_HUF = 29_500_000;
const CAP_IMMEDIATE_HUF = 30_200_000;
const SEASON_IMMEDIATE_HUF = 30_200_000;

export type Phase = "winter" | "season";

export type ResolvedOffer = {
  phase: Phase;
  asOf: string;
  countdownDeadline: string | null;
  weekIndex: number;
  weeklyStepHuf: number;
  immediateHuf: number;
  immediateHandoverYear: 2026 | 2027;
  deferred: null | {
    totalHuf: number;
    depositHuf: number;
    balanceHuf: number;
    discountHuf: number;
    signBy: "2026-12-31";
  };
};

function budapestParts(input: Date): { civil: string; minutesOfDay: number } {
  const bag: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(input)) {
    bag[part.type] = part.value;
  }
  return {
    civil: `${bag.year}-${bag.month}-${bag.day}`,
    minutesOfDay: Number(bag.hour) * 60 + Number(bag.minute),
  };
}

export function budapestCivilDate(input: Date): string {
  return budapestParts(input).civil;
}

/** Noon UTC on a real civil day, so the Budapest date cannot slip. */
export function parsePreviewDate(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (budapestCivilDate(probe) !== value) return null;
  return probe;
}

function civilToUtcNoonMs(civil: string): number {
  const [y, m, d] = civil.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0);
}

function addCivilDays(civil: string, days: number): string {
  const ms = civilToUtcNoonMs(civil) + days * 86_400_000;
  return budapestCivilDate(new Date(ms));
}

/** Whole weeks since Tuesday 2026-12-01. The 00:01 hold is applied in weekIndexAt. */
export function winterWeekIndex(asOf: string): number {
  if (asOf < ESCALATION_START) return 0;
  const days = Math.floor((civilToUtcNoonMs(asOf) - civilToUtcNoonMs(ESCALATION_START)) / 86_400_000);
  return Math.max(0, Math.floor(days / 7));
}

/** New week starts Tuesday 00:01, so 00:00 still belongs to the previous week. */
function weekIndexAt(civil: string, minutesOfDay: number): number {
  const index = winterWeekIndex(civil);
  if (civil <= ESCALATION_START) return index;
  const days = Math.floor((civilToUtcNoonMs(civil) - civilToUtcNoonMs(ESCALATION_START)) / 86_400_000);
  if (days > 0 && days % 7 === 0 && minutesOfDay < 1) return index - 1;
  return index;
}

function cappedPrices(weekIndex: number): { deferred: number; immediate: number } {
  return {
    deferred: Math.min(BASE_DEFERRED_HUF + weekIndex * WEEKLY_STEP_HUF, CAP_DEFERRED_HUF),
    immediate: Math.min(BASE_IMMEDIATE_HUF + weekIndex * WEEKLY_STEP_HUF, CAP_IMMEDIATE_HUF),
  };
}

export type WinterGuideStep = {
  weekIndex: number;
  /** Civil Tuesday this step is in force. Week 0 is the 2026-12-01 floor. */
  on: string;
  deferredHuf: number;
  immediateHuf: number;
};

/** December Tuesdays from the winter floor through the last step still inside 2026. */
export function winterGuideSteps(): WinterGuideStep[] {
  const steps: WinterGuideStep[] = [];
  for (let weekIndex = 0; weekIndex < 8; weekIndex += 1) {
    const on = addCivilDays(ESCALATION_START, weekIndex * 7);
    if (on > WINTER_LAST) break;
    const prices = cappedPrices(weekIndex);
    steps.push({
      weekIndex,
      on,
      deferredHuf: prices.deferred,
      immediateHuf: prices.immediate,
    });
  }
  return steps;
}

/** Season-opening band the winter steps climb toward: deferred cap / immediate cap. */
export function seasonGuideBand(): { deferredHuf: number; immediateHuf: number } {
  return { deferredHuf: CAP_DEFERRED_HUF, immediateHuf: SEASON_IMMEDIATE_HUF };
}

/** Next Tuesday 00:01 Europe/Budapest while still in winter escalation; else the season flip. */
function nextEscalationDeadline(asOf: string, weekIndex: number): string | null {
  if (asOf > WINTER_LAST) return null;
  const nextTuesday = addCivilDays(ESCALATION_START, (weekIndex + 1) * 7);
  if (nextTuesday <= WINTER_LAST) {
    return `${nextTuesday}T00:01:00+01:00`;
  }
  return "2027-01-01T00:00:00+01:00";
}

export function resolvePricing(input: Date = new Date()): ResolvedOffer {
  const { civil: asOf, minutesOfDay } = budapestParts(input);
  if (asOf <= WINTER_LAST) {
    const weekIndex = weekIndexAt(asOf, minutesOfDay);
    const { deferred, immediate } = cappedPrices(weekIndex);
    const depositHuf = Math.round(deferred / 10);
    const balanceHuf = deferred - depositHuf;
    return {
      phase: "winter",
      asOf,
      countdownDeadline: nextEscalationDeadline(asOf, weekIndex),
      weekIndex,
      weeklyStepHuf: WEEKLY_STEP_HUF,
      immediateHuf: immediate,
      immediateHandoverYear: 2026,
      deferred: {
        totalHuf: deferred,
        depositHuf,
        balanceHuf,
        discountHuf: immediate - deferred,
        signBy: "2026-12-31",
      },
    };
  }
  return {
    phase: "season",
    asOf,
    countdownDeadline: null,
    weekIndex: 0,
    weeklyStepHuf: WEEKLY_STEP_HUF,
    immediateHuf: SEASON_IMMEDIATE_HUF,
    immediateHandoverYear: 2027,
    deferred: null,
  };
}

function grouped(huf: number, separator: string): string {
  return Math.round(huf)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

export function formatFull(lang: Lang, huf: number): string {
  if (lang === "en") return `HUF ${grouped(huf, ",")}`;
  if (lang === "de") return `${grouped(huf, ".")} HUF`;
  return `${grouped(huf, ".")} Ft`;
}

/** Surcharge inside the “already included” clause. Hungarian uses a space, not a second price. */
function surchargeMark(lang: Lang, huf: number): string {
  if (lang === "hu") return `+${grouped(huf, " ")} Ft`;
  return `+${formatFull(lang, huf)}`;
}

/** Millions to 2 decimal places, trailing zeros removed: 27,1 · 27,55 · 28. */
export function formatShort(lang: Lang, huf: number): string {
  const whole = Math.round(huf);
  let millions = Math.floor(whole / 1_000_000);
  let hundredths = Math.round((whole % 1_000_000) / 10_000);
  if (hundredths === 100) {
    millions += 1;
    hundredths = 0;
  }
  const fraction =
    hundredths === 0 ? "" : hundredths % 10 === 0 ? String(hundredths / 10) : String(hundredths).padStart(2, "0");
  const raw = fraction ? `${millions}.${fraction}` : String(millions);
  if (lang === "en") return `${raw} million HUF`;
  const local = raw.replace(".", ",");
  if (lang === "de") return `${local} Mio. HUF`;
  return `${local} M Ft`;
}

const BADGE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Week 0 keeps the introductory label; later weeks name the Tuesday the previous price ended. */
function previousStepBadge(lang: Lang, weekIndex: number): string {
  if (weekIndex <= 0) {
    if (lang === "hu") return "Bevezető sáv · heti lépés";
    if (lang === "de") return "Einführungsstufe · wöchentlicher Schritt";
    return "Introductory tier · weekly step";
  }
  const steppedOn = addCivilDays(ESCALATION_START, weekIndex * 7);
  const [year, month, day] = steppedOn.split("-");
  const previous = formatShort(lang, cappedPrices(weekIndex - 1).deferred);
  if (lang === "hu") return `Előző váltás: ${year}. ${month}. ${day}. (${previous}) · heti lépés`;
  if (lang === "de") return `Letzter Schritt: ${day}.${month}.${year} (${previous}) · wöchentlicher Schritt`;
  const compact = formatShort("en", cappedPrices(weekIndex - 1).deferred).replace(" million HUF", "M");
  return `Last step: ${BADGE_MONTHS[Number(month) - 1]} ${Number(day)}, ${year} (HUF ${compact}) · weekly step`;
}

function untilPhrase(lang: Lang): string {
  if (lang === "hu") return "2026. december 31-ig";
  if (lang === "de") return "bis 31. Dezember 2026";
  return "until 31 December 2026";
}

function balancePhrase(lang: Lang): string {
  if (lang === "hu") return "2027. január 4–8. között";
  if (lang === "de") return "zwischen dem 4. und 8. Januar 2027";
  return "between 4 and 8 January 2027";
}

function weeklyEscalationNote(lang: Lang): string {
  const step = formatFull(lang, WEEKLY_STEP_HUF);
  if (lang === "hu") {
    return `A novemberi bevezető sáv lezárult — a jelenlegi irányár a legalacsonyabb belépő a következő szezonig. Az irányár keddenként 0:01-kor hetente pontosan ${step}-tal emelkedik, a ~29,5–30,2 M Ft szezonális sáv felé; a mentett hirdetés követői átlátható értesítést kapnak a menetrendről.`;
  }
  if (lang === "de") {
    return `Die November-Einführungsstufe ist geschlossen — der aktuelle Richtpreis ist der niedrigste Einstieg bis zur nächsten Saison. Der Richtpreis steigt jeden Dienstag um 0:01 Uhr um genau ${step}, Richtung ~29,5–30,2 Mio. HUF Saisonband; wer die Anzeige speichert, erhält transparente Benachrichtigungen zum Zeitplan.`;
  }
  return `The November introductory tier has closed — the current guide price is the lowest entry point until the next season. The guide price rises by exactly ${step} every week, on Tuesdays at 00:01, toward the ~29.5–30.2 million HUF seasonal band; saved-listing followers receive transparent schedule notifications.`;
}

function winterNote(lang: Lang): string {
  if (lang === "hu") {
    return `${weeklyEscalationNote(lang)} A kedvezményes irányár 2026-os szerződéskötésre és 2027. januári átadásra szól; 2027. januártól azonnali birtokbaadás jár a szezonális sávon.`;
  }
  if (lang === "de") {
    return `${weeklyEscalationNote(lang)} Der Vorzugsrichtpreis gilt für Vertrag 2026 und Übergabe im Januar 2027; ab Januar 2027 gilt die sofortige Übergabe im Saisonband.`;
  }
  return `${weeklyEscalationNote(lang)} The preferential guide price is for a 2026 contract with January 2027 handover; from January 2027, handover is immediate at the seasonal band.`;
}

function metaDescription(lang: Lang, offer: ResolvedOffer): string {
  const immediate = formatShort(lang, offer.immediateHuf);
  const house =
    lang === "hu"
      ? "Kismaros-Börzsönyliget, belterületi Lke-4 építési telek, 1046 m². Azonnal használható, közműves 28 m²-es faház. Vezetékes ivóvíz."
      : lang === "de"
        ? "Kismaros-Börzsönyliget, Wohnbaugrundstück im Innenbereich, Lke-4, 1046 m². Sofort nutzbares, voll erschlossenes 28-m²-Holzhaus. Leitungswasser."
        : "Kismaros-Börzsönyliget, in-settlement Lke-4 building plot, 1046 m². Immediately usable, fully serviced 28 m² wooden house. Mains drinking water.";
  if (!offer.deferred) {
    if (lang === "hu") return `${house} Azonnali irányár ${immediate}.`;
    if (lang === "de") return `${house} Sofort-Richtpreis ${immediate}.`;
    return `${house} Immediate guide price ${immediate}.`;
  }
  const deferred = formatShort(lang, offer.deferred.totalHuf);
  const until = untilPhrase(lang);
  if (lang === "hu") return `${house} Azonnali irányár ${immediate}; kedvezményes irányár ${until} ${deferred}.`;
  if (lang === "de") return `${house} Sofort-Richtpreis ${immediate}; Vorzugsrichtpreis ${until} ${deferred}.`;
  return `${house} Immediate guide price ${immediate}; preferential guide price ${deferred} ${until}.`;
}

export function applyOffer(base: Copy, lang: Lang, offer: ResolvedOffer): Copy {
  const next = structuredClone(base);
  const immediate = formatShort(lang, offer.immediateHuf);
  const immediateFull = formatFull(lang, offer.immediateHuf);
  const year = offer.immediateHandoverYear;
  const deferred = offer.deferred;
  const weekly = weeklyEscalationNote(lang);

  next.metaDescription = metaDescription(lang, offer);

  next.hero.immediatePrice = immediate;
  next.hero.immediateLabel =
    lang === "hu"
      ? `Azonnali, ${year}-os birtokbaadással`
      : lang === "de"
        ? `Sofortige Übergabe ${year}`
        : `Immediate handover in ${year}`;
  next.hero.premiumDelta = "";
  next.pricing.standardPrice = immediate;
  next.pricing.standardFull = immediateFull;
  next.variants.b.short = immediate;
  next.variants.b.price = immediateFull;
  next.variants.b.title =
    lang === "hu"
      ? `Azonnali irányár — ${immediateFull}`
      : lang === "de"
        ? `Sofort-Richtpreis — ${immediateFull}`
        : `Immediate guide price — ${immediateFull}`;
  next.variants.b.note =
    lang === "hu"
      ? "Használati korlátozás nélkül, a jelenlegi szerény berendezéssel együtt"
      : lang === "de"
        ? "Ohne Nutzungsbeschränkung, einschließlich der vorhandenen bescheidenen Einrichtung"
        : "Without use restrictions, including the current modest furnishings";
  next.variants.b.possession =
    lang === "hu"
      ? `Azonnali, ${year}-os birtokbaadás`
      : lang === "de"
        ? `Sofortige Übergabe ${year}`
        : `Immediate handover in ${year}`;
  next.variants.b.summary =
    lang === "hu"
      ? `A birtokbaadás ${year}-ban kérhető.`
      : lang === "de"
        ? `Die Übergabe kann ${year} erfolgen.`
        : `Possession can be taken in ${year}.`;
  next.variants.b.cta =
    lang === "hu"
      ? `Érdeklődöm a ${immediate} irányárról`
      : lang === "de"
        ? `Ich frage den Richtpreis von ${immediate} an`
        : `I am interested in the ${immediate} guide price`;
  next.variants.b.email =
    lang === "hu"
      ? `Azonnali irányár (${immediateFull}, ${year}-os birtokbaadás)`
      : lang === "de"
        ? `Sofort-Richtpreis (${immediateFull}, Übergabe ${year})`
        : `Immediate guide price (${immediateFull}, handover in ${year})`;
  next.pricing.standardLabel =
    lang === "hu"
      ? `Azonnali irányár, ${year}`
      : lang === "de"
        ? `Sofort-Richtpreis, ${year}`
        : `Immediate guide price, ${year}`;

  if (!deferred) {
    next.hero.badge =
      lang === "hu" ? "Azonnali birtokbaadás" : lang === "de" ? "Sofortige Übergabe" : "Immediate handover";
    next.hero.specialLabel = "";
    next.hero.specialPrice = "";
    next.countdown.until = "";
    next.countdown.expired = "";
    next.pricing.intro =
      lang === "hu"
        ? `Közvetlenül tőlem, 1/1 tulajdonostól — jutalék és közvetítői díj nincs. Az irányár a jelenlegi szerény berendezéssel együtt értendő. Azonnali birtokbaadás: ${immediate}.`
        : lang === "de"
          ? `Direkt von mir, dem Alleineigentümer — ohne Provision und ohne Vermittlergebühr. Der Richtpreis versteht sich einschließlich der vorhandenen bescheidenen Einrichtung. Sofortige Übergabe: ${immediate}.`
          : `Directly from me, the sole owner — no commission and no intermediary fee. The guide price includes the current modest furnishings. Immediate handover: ${immediate}.`;
    next.pricing.specialLabel = "";
    next.pricing.specialPrice = "";
    next.pricing.specialFull = "";
    next.pricing.specialNote = "";
    next.pricing.scheduleTitle = "";
    next.pricing.schedule = [];
    next.pricing.cardTitle = "";
    next.pricing.cardBody = "";
    next.pricing.market =
      lang === "hu"
        ? `A ház tehermentes és lakható. Az aktuális irányár ${immediate}, azonnali birtokbaadással.`
        : lang === "de"
          ? `Das Haus ist lastenfrei und bewohnbar. Der aktuelle Richtpreis beträgt ${immediate} mit sofortiger Übergabe.`
          : `The house is unencumbered and livable. The current guide price is ${immediate} with immediate handover.`;
    next.pricing.fixtures =
      lang === "hu"
        ? "Az irányár a jelenlegi szerény berendezéssel együtt értendő. A további részleteket az ügyvéd által készített adásvételi szerződés rögzíti."
        : lang === "de"
          ? "Der Richtpreis versteht sich einschließlich der vorhandenen bescheidenen Einrichtung. Weitere Details regelt der notarielle Kaufvertrag."
          : "The guide price includes the current modest furnishings. Further details are set out in the attorney-drafted sale contract.";
    next.pricing.fixedNote = next.pricing.fixtures;
    next.variants.a.label = "";
    next.variants.a.title = "";
    next.variants.a.price = "";
    next.variants.a.short = "";
    next.variants.a.note = "";
    next.variants.a.possession = "";
    next.variants.a.summary =
      lang === "hu"
        ? `Az aktuális irányár ${immediateFull}, azonnali birtokbaadással.`
        : lang === "de"
          ? `Der aktuelle Richtpreis beträgt ${immediateFull} mit sofortiger Übergabe.`
          : `The current guide price is ${immediateFull} with immediate handover.`;
    next.variants.a.cta = "";
    next.variants.a.email = "";
    next.process.steps[1].body =
      lang === "hu"
        ? `Az aktuális irányár ${immediateFull}, azonnali birtokbaadással.`
        : lang === "de"
          ? `Der aktuelle Richtpreis beträgt ${immediateFull} mit sofortiger Übergabe.`
          : `The current guide price is ${immediateFull} with immediate handover.`;
    next.process.steps[2].body =
      lang === "hu"
        ? "Ügyvéd előtt, az aktuális azonnali irányáron."
        : lang === "de"
          ? "Vor dem Anwalt zum aktuellen Sofort-Richtpreis."
          : "Before an attorney at the current immediate guide price.";
    next.process.steps[3].body =
      lang === "hu"
        ? `A birtokbaadás ${year}-ban, az azonnali irányáron történik.`
        : lang === "de"
          ? `Die Übergabe erfolgt ${year} zum Sofort-Richtpreis.`
          : `Handover takes place in ${year} at the immediate guide price.`;
    next.faq.items[0].a =
      lang === "hu"
        ? "Nincs. Sem jutalék, sem közvetítői díj — közvetlenül tőlem, 1/1 tulajdonostól veszed."
        : lang === "de"
          ? "Nein. Weder Provision noch Vermittlergebühr — du kaufst direkt von mir als Alleineigentümer."
          : "No. Neither commission nor intermediary fee — you buy directly from me, the sole owner.";
    next.faq.items[2].q =
      lang === "hu"
        ? "Miért emelkedik hetente az irányár?"
        : lang === "de"
          ? "Warum steigt der Richtpreis wöchentlich?"
          : "Why does the guide price rise every week?";
    next.faq.items[2].a = weekly;
    next.faq.items[3].a =
      lang === "hu"
        ? `Igen. A ${immediate} irányárnál a birtokbaadás ${year}-ban kérhető. A felső teraszon álló 28 m²-es faház azonnal használható bázis az építkezés idejére. A megépülő új ház saját otthonként vagy hosszú távra kiadható lakóházként hasznosítható.`
        : lang === "de"
          ? `Ja. Beim Richtpreis von ${immediate} kann die Übergabe ${year} erfolgen. Das 28-m²-Holzhaus auf der oberen Terrasse ist sofort nutzbare Basis für die Bauzeit. Das neue Haus ist Eigenheim oder langfristige Vermietung.`
          : `Yes. At the ${immediate} guide price, possession can be taken in ${year}. The 28 m² wooden house on the upper terrace is an immediately usable base during construction. The new house is a lasting home or a long-term rental.`;
    next.contact.lead =
      lang === "hu"
        ? "Írj vagy hívd — adatkezelés elfogadása után — a védett számot, és egyeztetünk személyes megtekintést. Az aktuális irányár azonnali birtokbaadással jár."
        : lang === "de"
          ? "Schreib oder ruf an — nach Einwilligung zur Datenverarbeitung — die geschützte Nummer, und wir vereinbaren eine Besichtigung vor Ort. Der aktuelle Richtpreis gilt mit sofortiger Übergabe."
          : "Write or call — after accepting data processing — the protected number, and we will arrange an on-site viewing. The current guide price includes immediate handover.";
    next.interest.both = lang === "hu" ? "Az aktuális irányár" : lang === "de" ? "Der aktuelle Richtpreis" : "The current guide price";
    return next;
  }

  const deferredShort = formatShort(lang, deferred.totalHuf);
  const deferredFull = formatFull(lang, deferred.totalHuf);
  const deposit = formatFull(lang, deferred.depositHuf);
  const balance = formatFull(lang, deferred.balanceHuf);
  const discount = formatFull(lang, deferred.discountHuf);
  const surcharge = surchargeMark(lang, deferred.discountHuf);
  const until = untilPhrase(lang);
  const balanceWhen = balancePhrase(lang);
  const tierLabel =
    lang === "hu" ? "Kedvezményes irányár" : lang === "de" ? "Vorzugsrichtpreis" : "Preferential guide price";

  next.hero.badge = previousStepBadge(lang, offer.weekIndex);
  next.hero.specialLabel =
    lang === "hu"
      ? "Kedvezményes irányár (2026-os szerződéskötés, 2027. januári átadás)"
      : lang === "de"
        ? "Vorzugsrichtpreis (Vertrag 2026, Übergabe Januar 2027)"
        : "Preferential guide price (2026 contract, January 2027 handover)";
  next.hero.specialPrice = deferredShort;
  next.hero.premiumDelta =
    lang === "hu"
      ? `már tartalmazza a ${surcharge} felárat`
      : lang === "de"
        ? `enthält bereits den Aufschlag von ${surcharge}`
        : `already includes the ${surcharge} surcharge`;
  next.countdown.until =
    lang === "hu"
      ? "A következő heti irányár-emelésig"
      : lang === "de"
        ? "Bis zur nächsten wöchentlichen Richtpreis-Erhöhung"
        : "Until the next weekly guide-price step";
  next.countdown.expired =
    lang === "hu"
      ? "A 2026-os téli irányársáv lezárult. Az aktuális irányár azonnali birtokbaadással jár."
      : lang === "de"
        ? "Die Winter-Richtpreisstufe 2026 ist geschlossen. Der aktuelle Richtpreis gilt mit sofortiger Übergabe."
        : "The 2026 winter guide-price tier has closed. The current guide price includes immediate handover.";

  next.pricing.intro =
    lang === "hu"
      ? `Közvetlenül tőlem, 1/1 tulajdonostól — jutalék és közvetítői díj nincs. Az irányár a jelenlegi szerény berendezéssel együtt értendő. ${weekly} Kedvezményes irányár (2027. januári átadás, 2026-os szerződés): ${deferredShort} — foglaló ${deposit} (10%) aláíráskor; maradék ${balance} ${balanceWhen}, a földhivatali benyújtással és a birtokbaadással együtt. Azonnali, ${year}-os birtokbaadás: ${immediate}.`
      : lang === "de"
        ? `Direkt von mir, dem Alleineigentümer — ohne Provision und ohne Vermittlergebühr. Der Richtpreis versteht sich einschließlich der vorhandenen bescheidenen Einrichtung. ${weekly} Vorzugsrichtpreis (Übergabe Januar 2027, Vertrag 2026): ${deferredShort} — Anzahlung ${deposit} (10 %) bei Unterschrift; Rest ${balance} ${balanceWhen}, zusammen mit Grundbuch-Einreichung und Besitzübergabe. Sofortige Übergabe ${year}: ${immediate}.`
        : `Directly from me, the sole owner — no commission and no intermediary fee. The guide price includes the current modest furnishings. ${weekly} Preferential guide price (January 2027 handover, 2026 contract): ${deferredShort} — deposit ${deposit} (10%) on signing; remaining ${balance} ${balanceWhen}, alongside Land Registry filing and possession handover. Immediate ${year} handover: ${immediate}.`;

  next.pricing.specialLabel = tierLabel;
  next.pricing.specialPrice = deferredShort;
  next.pricing.specialFull = deferredFull;
  next.pricing.specialNote = winterNote(lang);
  next.pricing.scheduleTitle =
    lang === "hu"
      ? `A ${deferredShort} kedvezményes irányár feltétele:`
      : lang === "de"
        ? `Bedingungen für den Vorzugsrichtpreis von ${deferredShort}:`
        : `Terms for the ${deferredShort} preferential guide price:`;
  next.pricing.schedule =
    lang === "hu"
      ? [
          `10% utalás szerződéskötéskor (${deposit}, legkésőbb ${until})`,
          `90% utalás ${balanceWhen}, a földhivatali benyújtással és a birtokbaadással együtt (${balance})`,
          "A jelenlegi szerény berendezéssel együtt értendő",
        ]
      : lang === "de"
        ? [
            `10 % Überweisung bei Vertragsschluss (${deposit}, spätestens ${until})`,
            `90 % Überweisung ${balanceWhen}, zusammen mit Grundbuch-Einreichung und Besitzübergabe (${balance})`,
            "Einschließlich der vorhandenen bescheidenen Einrichtung",
          ]
        : [
            `10% transfer on signing (${deposit}, ${until})`,
            `90% transfer ${balanceWhen}, together with Land Registry filing and possession handover (${balance})`,
            "Includes the current modest furnishings",
          ];
  next.pricing.cardTitle =
    lang === "hu"
      ? `Kedvezményes irányár: ${deferredShort}`
      : lang === "de"
        ? `Vorzugsrichtpreis: ${deferredShort}`
        : `Preferential guide price: ${deferredShort}`;
  next.pricing.cardBody =
    lang === "hu"
      ? `${discount} kedvezmény az azonnali irányárhoz képest, ha a foglaló az aláíráskor megérkezik, a maradék pedig ${balanceWhen}.`
      : lang === "de"
        ? `${discount} weniger als der Sofort-Richtpreis, wenn die Anzahlung bei der Unterschrift eingeht und der Rest ${balanceWhen} überwiesen wird.`
        : `${discount} less than the immediate guide price if the deposit arrives on signing and the balance is paid ${balanceWhen}.`;
  next.pricing.market =
    lang === "hu"
      ? `A telek tehermentes. A ${immediate} azonnali, ${year}-os átadás. A ${deferredShort} irányárnál a birtokbaadás ${balanceWhen} esedékes. ${weekly}`
      : lang === "de"
        ? `Das Grundstück ist lastenfrei. ${immediate} bedeuten die Übergabe ${year}. Bei ${deferredShort} erfolgt die Besitzübergabe ${balanceWhen}. ${weekly}`
        : `The plot is unencumbered. ${immediate} means ${year} handover. At ${deferredShort}, possession is due ${balanceWhen}. ${weekly}`;
  next.pricing.fixtures =
    lang === "hu"
      ? "Az irányár a jelenlegi berendezéssel együtt értendő."
      : lang === "de"
        ? "Der Richtpreis versteht sich einschließlich der vorhandenen Einrichtung."
        : "The guide price includes the current furnishings.";
  next.pricing.fixedNote =
    lang === "hu"
      ? "Az irányár a jelenlegi szerény berendezéssel együtt értendő. A további részleteket az ügyvéd által készített adásvételi szerződés rögzíti."
      : lang === "de"
        ? "Der Richtpreis versteht sich einschließlich der vorhandenen bescheidenen Einrichtung. Weitere Details regelt der notarielle Kaufvertrag."
        : "The guide price includes the current modest furnishings. Further details are set out in the attorney-drafted sale contract.";

  next.variants.a.label = tierLabel;
  next.variants.a.title =
    lang === "hu"
      ? `Kedvezményes irányár — ${deferredFull}`
      : lang === "de"
        ? `Vorzugsrichtpreis — ${deferredFull}`
        : `Preferential guide price — ${deferredFull}`;
  next.variants.a.price = deferredFull;
  next.variants.a.short = deferredShort;
  next.variants.a.note =
    lang === "hu"
      ? `${until} történő szerződéskötés és ${balanceWhen} birtokbaadás esetén`
      : lang === "de"
        ? `Bei Vertrag ${until} und Besitzübergabe ${balanceWhen}`
        : `If the contract is signed ${until} and possession is ${balanceWhen}`;
  next.variants.a.possession =
    lang === "hu"
      ? `Birtokbaadás ${balanceWhen}`
      : lang === "de"
        ? `Besitzübergabe ${balanceWhen}`
        : `Possession ${balanceWhen}`;
  next.variants.a.deposit =
    lang === "hu"
      ? `10% utalás szerződéskötéskor: ${deposit}, legkésőbb ${until}`
      : lang === "de"
        ? `10 % Überweisung bei Vertragsschluss: ${deposit}, spätestens ${until}`
        : `10% transfer on signing: ${deposit}, ${until}`;
  next.variants.b.note =
    lang === "hu"
      ? `Már tartalmazza a ${surcharge} felárat. Használati korlátozás nélkül, a jelenlegi szerény berendezéssel együtt.`
      : lang === "de"
        ? `Enthält bereits den Aufschlag von ${surcharge}. Ohne Nutzungsbeschränkung, einschließlich der vorhandenen bescheidenen Einrichtung.`
        : `Already includes the ${surcharge} surcharge. Without use restrictions, including the current modest furnishings.`;
  next.variants.a.summary =
    lang === "hu"
      ? `10% utalás szerződéskötéskor (${deposit}, legkésőbb ${until}). 90% utalás ${balanceWhen}, a földhivatali benyújtással és a birtokbaadással együtt (${balance}). A jelenlegi szerény berendezéssel együtt értendő.`
      : lang === "de"
        ? `10 % Überweisung bei Vertragsschluss (${deposit}, spätestens ${until}). 90 % Überweisung ${balanceWhen}, zusammen mit Grundbuch-Einreichung und Besitzübergabe (${balance}). Einschließlich der vorhandenen bescheidenen Einrichtung.`
        : `10% transfer on signing (${deposit}, ${until}). 90% transfer ${balanceWhen}, together with Land Registry filing and possession handover (${balance}). Includes the current modest furnishings.`;
  next.variants.a.cta =
    lang === "hu"
      ? `Érdeklődöm a ${deferredShort} irányárról`
      : lang === "de"
        ? `Ich frage den Richtpreis von ${deferredShort} an`
        : `I am interested in the ${deferredShort} guide price`;
  next.variants.a.email =
    lang === "hu"
      ? `Kedvezményes irányár (${deferredFull})`
      : lang === "de"
        ? `Vorzugsrichtpreis (${deferredFull})`
        : `Preferential guide price (${deferredFull})`;

  next.process.steps[1].body =
    lang === "hu"
      ? `Választás a két ütemezés között: kedvezményes irányár (${deferredShort}) vagy azonnali, ${year}-os átadás (${immediate}).`
      : lang === "de"
        ? `Wahl zwischen den beiden Zeitplänen: Vorzugsrichtpreis (${deferredShort}) oder sofortige Übergabe ${year} (${immediate}).`
        : `Choose between the two schedules: preferential guide price (${deferredShort}) or immediate ${year} handover (${immediate}).`;
  next.process.steps[2].body =
    lang === "hu"
      ? `Ügyvéd előtt. A ${deferredShort}-os kedvezményes irányár érvényesítéséhez a szerződéskötés és a 10% utalás legkésőbb ${until} esedékes.`
      : lang === "de"
        ? `Vor dem Anwalt. Für den Vorzugsrichtpreis von ${deferredShort} sind Vertrag und die 10-%-Überweisung spätestens ${until} fällig.`
        : `Before an attorney. For the ${deferredShort} preferential guide price, the contract and the 10% transfer are due ${until}.`;
  next.process.steps[3].body =
    lang === "hu"
      ? `A ${deferredShort} irányárnál a fennmaradó 90% ${balanceWhen} esedékes, a földhivatali benyújtással és a birtokbaadással együtt. Azonnali irányárnál a birtokbaadás ${year}-ban történik.`
      : lang === "de"
        ? `Beim Vorzugsrichtpreis von ${deferredShort} sind die restlichen 90 % ${balanceWhen} fällig, zusammen mit Grundbuch-Einreichung und Besitzübergabe. Beim Sofort-Richtpreis erfolgt die Übergabe ${year}.`
        : `At the ${deferredShort} preferential guide price, the remaining 90% is due ${balanceWhen}, together with Land Registry filing and possession handover. At the immediate guide price, handover is in ${year}.`;

  next.faq.items[0].a =
    lang === "hu"
      ? "Nincs. Sem jutalék, sem közvetítői díj — közvetlenül tőlem, 1/1 tulajdonostól veszed. A kedvezményes irányár 2026-os szerződéskötéshez és 2027. januári átadáshoz kötött."
      : lang === "de"
        ? "Nein. Weder Provision noch Vermittlergebühr — du kaufst direkt von mir als Alleineigentümer. Der Vorzugsrichtpreis gilt für Vertrag 2026 und Übergabe im Januar 2027."
        : "No. Neither commission nor intermediary fee — you buy directly from me, the sole owner. The preferential guide price is tied to a 2026 contract and January 2027 handover.";
  next.faq.items[2].q =
    lang === "hu"
      ? `Hogyan épül fel a ${deferredShort}, és miért emelkedik hetente?`
      : lang === "de"
        ? `Wie setzt sich ${deferredShort} zusammen, und warum der Wochenschritt?`
        : `How is ${deferredShort} structured, and why the weekly step?`;
  next.faq.items[2].a =
    lang === "hu"
      ? `${weekly} ${until.charAt(0).toUpperCase()}${until.slice(1)} megkötött szerződésnél a kedvezményes irányár jelenleg ${deferredFull}. A foglaló ${deposit} (10%) aláíráskor fizetendő. A második részlet ${balance} ${balanceWhen} esedékes, a földhivatali benyújtással és a birtokbaadással egyidejűleg. Az azonnali, 2026-os birtokbaadás ${immediateFull}. Az irányár a jelenlegi berendezéssel együtt értendő.`
      : lang === "de"
        ? `${weekly} Bei einem Vertrag ${until} beträgt der Vorzugsrichtpreis derzeit ${deferredFull}. Die Anzahlung ${deposit} (10 %) ist bei der Unterschrift fällig. Die zweite Rate ${balance} ist ${balanceWhen} fällig, zusammen mit Grundbuch-Einreichung und Besitzübergabe. Sofortige Übergabe 2026: ${immediateFull}. Der Richtpreis versteht sich einschließlich der vorhandenen Einrichtung.`
        : `${weekly} With a contract signed ${until}, the preferential guide price is currently ${deferredFull}. The deposit ${deposit} (10%) is paid on signing. The second instalment ${balance} is due ${balanceWhen}, together with Land Registry filing and possession handover. Immediate 2026 handover: ${immediateFull}. The guide price includes the current furnishings.`;
  next.faq.items[3].a =
    lang === "hu"
      ? `A ${immediate} irányárnál a birtokbaadás ${year}-ban kérhető. A ${deferredShort} irányárnál a birtokbaadás ${balanceWhen} esedékes. A felső teraszon álló 28 m²-es faház azonnal használható bázis az építkezés idejére. A megépülő új ház saját otthonként vagy hosszú távra kiadható lakóházként hasznosítható.`
      : lang === "de"
        ? `Beim Richtpreis von ${immediate} kann die Übergabe ${year} erfolgen. Bei ${deferredShort} liegt sie ${balanceWhen}. Das 28-m²-Holzhaus auf der oberen Terrasse ist sofort nutzbare Basis für die Bauzeit. Das neue Haus ist Eigenheim oder langfristige Vermietung.`
        : `At the ${immediate} guide price, possession can be taken in ${year}. At ${deferredShort}, possession is due ${balanceWhen}. The 28 m² wooden house on the upper terrace is an immediately usable base during construction. The new house is a lasting home or a long-term rental.`;
  next.contact.lead =
    lang === "hu"
      ? "Írj vagy hívd — adatkezelés elfogadása után — a védett számot, és egyeztetünk személyes megtekintést. Ha a kedvezményes vagy az azonnali irányár érdekel, jelezd az üzenetben."
      : lang === "de"
        ? "Schreib oder ruf an — nach Einwilligung zur Datenverarbeitung — die geschützte Nummer, und wir vereinbaren eine Besichtigung vor Ort. Wenn dich der Vorzugs- oder der Sofort-Richtpreis interessiert, nenne es in der Nachricht."
        : "Write or call — after accepting data processing — the protected number, and we will arrange an on-site viewing. If the preferential or immediate guide price interests you, mention it in the message.";

  return next;
}
