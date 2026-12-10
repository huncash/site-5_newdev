import type { Copy, Lang } from "@/lib/copy";

/**
 * Single source of truth for the public price.
 * Civil dates are Europe/Budapest.
 *
 * Off-season close: one guide price, 26.15 M Ft, with immediate handover available.
 * The earlier weekly step and the January surcharge band are no longer offered.
 *
 * ?previewDate=YYYY-MM-DD overrides the clock for testing.
 * Nyilvános copy: tilos SZJA, adó, „év végi akció”, „fix ár”, alku-tiltás.
 */

export const PLOT_SQM = 1046;
export const BUILDABLE_SQM = 313;

/** One public guide price for the off-season close. */
const GUIDE_HUF = 26_150_000;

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

export function resolvePricing(input: Date = new Date()): ResolvedOffer {
  const { civil: asOf } = budapestParts(input);
  return {
    phase: "winter",
    asOf,
    countdownDeadline: null,
    weekIndex: 0,
    weeklyStepHuf: 0,
    immediateHuf: GUIDE_HUF,
    immediateHandoverYear: 2026,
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

/** Millions to 2 decimal places, trailing zeros removed: 26,15 · 27,1 · 30. */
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

function offSeasonNote(lang: Lang, price: string): string {
  if (lang === "hu") {
    return `A korábbi heti emelkedési ütemezés helyett, a gyors holtszezon-lezárás érdekében az irányár most ${price}, azonnali birtokbaadási lehetőséggel. A mentett hirdetés követői ezt az összeget látják.`;
  }
  if (lang === "de") {
    return `Anstelle des früheren wöchentlichen Anstiegs liegt der Richtpreis jetzt bei ${price}, für einen schnellen Abschluss in der Nebensaison, mit möglicher Sofortübergabe. Wer die Anzeige gespeichert hat, sieht diesen Betrag.`;
  }
  return `Instead of the earlier weekly rise, the guide price is now ${price} for a quick off-season close, with immediate handover available. Saved-listing followers see this amount.`;
}

function metaDescription(lang: Lang, price: string): string {
  const house =
    lang === "hu"
      ? "Kismaros-Börzsönyliget, belterületi Lke-4 építési telek, 1046 m². Azonnal használható, közműves 28 m²-es faház. Vezetékes ivóvíz."
      : lang === "de"
        ? "Kismaros-Börzsönyliget, Wohnbaugrundstück im Innenbereich, Lke-4, 1046 m². Sofort nutzbares, voll erschlossenes 28-m²-Holzhaus. Leitungswasser."
        : "Kismaros-Börzsönyliget, in-settlement Lke-4 building plot, 1046 m². Immediately usable, fully serviced 28 m² wooden house. Mains drinking water.";
  if (lang === "hu") return `${house} Irányár ${price}, azonnali birtokbaadási lehetőséggel.`;
  if (lang === "de") return `${house} Richtpreis ${price}, mit möglicher Sofortübergabe.`;
  return `${house} Guide price ${price}, with immediate handover available.`;
}

export function applyOffer(base: Copy, lang: Lang, offer: ResolvedOffer): Copy {
  const next = structuredClone(base);
  const price = formatShort(lang, offer.immediateHuf);
  const full = formatFull(lang, offer.immediateHuf);
  const note = offSeasonNote(lang, price);
  const label =
    lang === "hu" ? "Irányár" : lang === "de" ? "Richtpreis" : "Guide price";
  const handover =
    lang === "hu"
      ? "Irányár, azonnali birtokbaadási lehetőséggel"
      : lang === "de"
        ? "Richtpreis, mit möglicher Sofortübergabe"
        : "Guide price, with immediate handover available";
  const plain =
    lang === "hu"
      ? "Azonnali birtokbaadási lehetőséggel, külön felár nélkül. A jelenlegi szerény berendezéssel együtt értendő."
      : lang === "de"
        ? "Mit möglicher Sofortübergabe, ohne separaten Aufschlag. Einschließlich der vorhandenen bescheidenen Einrichtung."
        : "Immediate handover is available, with no separate surcharge. Includes the current modest furnishings.";

  next.metaDescription = metaDescription(lang, price);
  next.hero.badge =
    lang === "hu"
      ? "Holtszezon · azonnali birtokbaadás"
      : lang === "de"
        ? "Nebensaison · Sofortübergabe"
        : "Off-season · immediate handover";
  next.hero.immediateLabel = handover;
  next.hero.immediatePrice = price;
  next.hero.premiumDelta = "";
  next.hero.specialLabel = "";
  next.hero.specialPrice = "";
  next.countdown.until = note;
  next.countdown.expired = "";

  next.pricing.heading = label;
  next.pricing.intro =
    lang === "hu"
      ? `Közvetlenül tőlem, 1/1 tulajdonostól — jutalék és közvetítői díj nincs. Az irányár a jelenlegi szerény berendezéssel együtt értendő. ${note}`
      : lang === "de"
        ? `Direkt von mir, dem Alleineigentümer — ohne Provision und ohne Vermittlergebühr. Der Richtpreis versteht sich einschließlich der vorhandenen bescheidenen Einrichtung. ${note}`
        : `Directly from me, the sole owner — no commission and no intermediary fee. The guide price includes the current modest furnishings. ${note}`;
  next.pricing.standardLabel = label;
  next.pricing.standardPrice = price;
  next.pricing.standardFull = full;
  next.pricing.standardNote = plain;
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
      ? `A telek tehermentes és lakható. Az irányár ${price}, azonnali birtokbaadási lehetőséggel, külön felár nélkül.`
      : lang === "de"
        ? `Das Grundstück ist lastenfrei und bewohnbar. Der Richtpreis beträgt ${price}, mit möglicher Sofortübergabe und ohne separaten Aufschlag.`
        : `The plot is unencumbered and livable. The guide price is ${price}, with immediate handover available and no separate surcharge.`;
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
  next.variants.a.deposit = "";
  next.variants.a.possession = "";
  next.variants.a.summary = "";
  next.variants.a.cta = "";
  next.variants.a.email = "";
  next.variants.b.label = label;
  next.variants.b.title =
    lang === "hu" ? `Irányár — ${full}` : lang === "de" ? `Richtpreis — ${full}` : `Guide price — ${full}`;
  next.variants.b.price = full;
  next.variants.b.short = price;
  next.variants.b.note = plain;
  next.variants.b.deposit =
    lang === "hu" ? "Szerződés szerint" : lang === "de" ? "Nach dem Vertrag" : "As set out in the contract";
  next.variants.b.possession =
    lang === "hu"
      ? "Azonnali birtokbaadás kérhető"
      : lang === "de"
        ? "Sofortübergabe ist möglich"
        : "Immediate handover is available";
  next.variants.b.summary =
    lang === "hu"
      ? `Az irányár ${full}, azonnali birtokbaadási lehetőséggel, külön felár nélkül.`
      : lang === "de"
        ? `Der Richtpreis beträgt ${full}, mit möglicher Sofortübergabe und ohne separaten Aufschlag.`
        : `The guide price is ${full}, with immediate handover available and no separate surcharge.`;
  next.variants.b.cta =
    lang === "hu"
      ? `Érdeklődöm a ${price} irányárról`
      : lang === "de"
        ? `Ich frage den Richtpreis von ${price} an`
        : `I am interested in the ${price} guide price`;
  next.variants.b.email =
    lang === "hu"
      ? `Irányár (${full}, azonnali birtokbaadási lehetőség)`
      : lang === "de"
        ? `Richtpreis (${full}, mögliche Sofortübergabe)`
        : `Guide price (${full}, immediate handover available)`;

  next.process.steps[1].body =
    lang === "hu"
      ? `Az irányár ${full}, azonnali birtokbaadási lehetőséggel.`
      : lang === "de"
        ? `Der Richtpreis beträgt ${full}, mit möglicher Sofortübergabe.`
        : `The guide price is ${full}, with immediate handover available.`;
  next.process.steps[2].body =
    lang === "hu"
      ? "Ügyvéd előtt, az aktuális irányáron."
      : lang === "de"
        ? "Vor dem Anwalt zum aktuellen Richtpreis."
        : "Before an attorney at the current guide price.";
  next.process.steps[3].body =
    lang === "hu"
      ? "A birtokbaadás azonnal kérhető, külön felár és januári ütemezés nélkül."
      : lang === "de"
        ? "Die Übergabe kann sofort erfolgen, ohne separaten Aufschlag und ohne Januar-Staffelung."
        : "Handover can be taken immediately, with no separate surcharge and no January schedule.";

  next.faq.items[0].a =
    lang === "hu"
      ? "Nincs. Sem jutalék, sem közvetítői díj — közvetlenül tőlem, 1/1 tulajdonostól veszed."
      : lang === "de"
        ? "Nein. Weder Provision noch Vermittlergebühr — du kaufst direkt von mir als Alleineigentümer."
        : "No. Neither commission nor intermediary fee — you buy directly from me, the sole owner.";
  next.faq.items[2].q =
    lang === "hu"
      ? `Miért ${price} az irányár?`
      : lang === "de"
        ? `Warum liegt der Richtpreis bei ${price}?`
        : `Why is the guide price ${price}?`;
  next.faq.items[2].a = note;
  next.faq.items[3].a =
    lang === "hu"
      ? `Igen. A ${price} irányár azonnali birtokbaadási lehetőséggel érvényes, külön felár nélkül. A felső teraszon álló 28 m²-es faház azonnal használható bázis az építkezés idejére. A megépülő új ház saját otthonként vagy hosszú távra kiadható lakóházként hasznosítható.`
      : lang === "de"
        ? `Ja. Der Richtpreis von ${price} gilt mit möglicher Sofortübergabe, ohne separaten Aufschlag. Das 28-m²-Holzhaus auf der oberen Terrasse ist sofort nutzbare Basis für die Bauzeit. Das neue Haus ist Eigenheim oder langfristige Vermietung.`
        : `Yes. The ${price} guide price includes immediate handover, with no separate surcharge. The 28 m² wooden house on the upper terrace is an immediately usable base during construction. The new house is a lasting home or a long-term rental.`;
  next.contact.lead =
    lang === "hu"
      ? `Írj vagy hívd — adatkezelés elfogadása után — a védett számot, és egyeztetünk személyes megtekintést. Az irányár ${price}, azonnali birtokbaadási lehetőséggel.`
      : lang === "de"
        ? `Schreib oder ruf an — nach Einwilligung zur Datenverarbeitung — die geschützte Nummer, und wir vereinbaren eine Besichtigung vor Ort. Der Richtpreis beträgt ${price}, mit möglicher Sofortübergabe.`
        : `Write or call — after accepting data processing — the protected number, and we will arrange an on-site viewing. The guide price is ${price}, with immediate handover available.`;
  next.interest.both = label;
  return next;
}
