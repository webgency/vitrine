"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { toDisplayScore, type StandingSummary } from "@/lib/scoring";
import { DIMENSION_LABELS } from "@/lib/rubrics";
import { movementNote } from "@/lib/movement-notes";
import { WISHLIST_TIER_LABELS, type Watch, type WishlistTier } from "@/lib/types";
import { formatAgeDays, formatMoney, formatOrdinal } from "@/lib/format";
import { targetStatus } from "@/lib/price-history";
import { bestOffer, bestOfferTargetStatus, type BestOffer, type FreshnessTier } from "@/lib/valuation";
import { offerNews } from "@/lib/offer-news";
import EvidenceCoverage from "./EvidenceCoverage";
import FreshnessBadge from "./FreshnessBadge";
import StatusBadge from "./StatusBadge";
import PriorityMenu from "./PriorityMenu";
import FinalistToggle from "./FinalistToggle";
import { CloseIcon, CompareIcon, EyeIcon, FlagIcon, StarIcon, iconButtonClass } from "./icons";
import { canBeFinalist } from "@/lib/finalists";
import { IS_STATIC } from "@/lib/config";

function initials(watch: Watch): string {
  const a = watch.brand?.trim()?.[0] ?? "?";
  const b = watch.model?.trim()?.[0] ?? "";
  return (a + b).toUpperCase();
}

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Size, movement, water resistance: the three specs a buyer filters on first.
 * Anything unrecorded is left out of the line rather than shown as a dash. */
function specLine(watch: Watch): string {
  const { specs } = watch;
  return [
    specs.caseDiameterMm ? `${specs.caseDiameterMm}mm` : null,
    specs.movement ? sentenceCase(specs.movement) : null,
    specs.waterResistanceM ? `${specs.waterResistanceM}m` : null,
  ].filter(Boolean).join(" · ");
}

// The dot beside the price is the best offer's freshness, in the same hues as
// FreshnessBadge, so a glance down a row shows which prices are still current.
const DOT: Record<FreshnessTier | "none", string> = {
  fresh: "bg-emerald-500",
  aging: "bg-blue-500",
  stale: "bg-amber-500",
  expired: "bg-rose-500",
  none: "bg-cocoa-300",
};

function offerDot(offer: BestOffer): { tone: string; label: string } {
  if (offer.status !== "available") {
    return {
      tone: DOT.none,
      label: offer.undatedOfferCount
        ? `No dated offers · ${offer.undatedOfferCount} undated price${offer.undatedOfferCount === 1 ? "" : "s"} excluded`
        : "No dated offers",
    };
  }
  const { freshness, ageDays } = offer.offer;
  return { tone: DOT[freshness], label: `Best offer ${freshness}, checked ${formatAgeDays(ageDays)}` };
}

export default function WatchCard({
  watch,
  selected,
  selectionDisabled,
  scoreSummary,
  onToggleSelect,
  onChangeWishlistTier,
}: {
  watch: Watch;
  selected: boolean;
  selectionDisabled?: boolean;
  scoreSummary?: StandingSummary;
  onToggleSelect: (id: string) => void;
  onChangeWishlistTier?: (id: string, next: WishlistTier | "") => Promise<boolean>;
}) {
  const target = targetStatus(watch);
  const offer = bestOffer(watch);
  const offerTarget = bestOfferTargetStatus(watch, offer);
  const news = offerNews(watch, offer, offerTarget, target?.met ?? false);
  const href = `/watch/${watch.id}`;
  const name = `${watch.brand} ${watch.model}`;
  const specs = specLine(watch);
  const dot = offerDot(offer);
  const pricedLinks = watch.links.filter((link) => link.price).length;
  const note = movementNote(watch);
  const frictions = scoreSummary?.standing.frictions ?? [];
  const hero = scoreSummary ? heroScore(scoreSummary) : null;

  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();
  const eyeButton = useRef<HTMLButtonElement>(null);

  return (
    <article
      className={`group relative flex flex-col overflow-hidden rounded-2xl bg-white sm:rounded-3xl shadow-[0_1px_2px_rgba(40,30,28,0.05),0_10px_30px_-14px_rgba(40,30,28,0.22)] transition duration-200 hover:shadow-[0_1px_2px_rgba(40,30,28,0.06),0_18px_40px_-16px_rgba(40,30,28,0.32)] motion-safe:hover:-translate-y-0.5 ${
        selected ? "ring-2 ring-cocoa-900" : ""
      }`}
    >
      {/* A soft studio gradient behind a contained image. Multiply makes a
          packshot's white background take the gradient, so watches sit on one
          surface at one scale instead of each photo bringing its own backdrop
          and getting cropped by `object-cover`. */}
      <div className="relative aspect-square bg-gradient-to-b from-cocoa-100 via-cocoa-50 to-white sm:aspect-[5/4]">
        {/* Image and title are the navigation. A stretched overlay link would
            cover the rail buttons, which then need z-index and click-stopping
            to claw their way back out. */}
        <Link href={href} tabIndex={-1} aria-hidden className="absolute inset-0 flex items-center justify-center px-9 py-3 sm:px-14 sm:py-4">
          {watch.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={watch.imageUrl} alt="" loading="lazy" className="h-full w-full object-contain mix-blend-multiply" />
          ) : (
            <span className="text-3xl font-bold text-cocoa-300">{initials(watch)}</span>
          )}
        </Link>

        <StatusBadgeCorner status={watch.status} />

        {/* The rail: every action that changes the card without leaving it. */}
        <div className="absolute right-2 top-2 flex flex-col gap-1.5 sm:right-3 sm:top-3 sm:gap-2">
          {canBeFinalist(watch) && (IS_STATIC ? (
            watch.finalist && (
              <span title="Finalist" className={`${iconButtonClass()} !text-azalea-500`}>
                <StarIcon filled />
                <span className="sr-only">Finalist</span>
              </span>
            )
          ) : (
            <FinalistToggle variant="icon" watchId={watch.id} watchName={name} finalist={Boolean(watch.finalist)} />
          ))}
          <button
            type="button"
            aria-pressed={selected}
            aria-label={`Compare ${name}`}
            aria-describedby={selectionDisabled ? "comparison-limit" : undefined}
            title={selected ? "In comparison · click to remove" : selectionDisabled ? "Comparison is full (4)" : "Add to comparison"}
            disabled={selectionDisabled}
            onClick={() => onToggleSelect(watch.id)}
            className={iconButtonClass(selected)}
          >
            <CompareIcon filled={selected} />
          </button>
          {onChangeWishlistTier ? (
            <PriorityMenu
              variant="icon"
              tier={watch.wishlistTier}
              watchName={name}
              onChange={(next) => onChangeWishlistTier(watch.id, next)}
              allowNone={watch.status !== "wishlist"}
            />
          ) : watch.wishlistTier === "shortlist" && (
            <span title={WISHLIST_TIER_LABELS.shortlist} className={iconButtonClass()}>
              <FlagIcon filled />
              <span className="sr-only">{WISHLIST_TIER_LABELS.shortlist}</span>
            </span>
          )}
          {scoreSummary && (
            <button
              ref={eyeButton}
              type="button"
              aria-expanded={detailsOpen}
              aria-controls={detailsOpen ? detailsId : undefined}
              aria-label={`Score details for ${name}`}
              title="Score details"
              onClick={() => setDetailsOpen(true)}
              // Hidden in the phone's two-up grid, where the overlay would be a
              // 165px square; the detail page carries the full standing there.
              className={`${iconButtonClass(detailsOpen)} max-sm:hidden`}
            >
              <EyeIcon />
            </button>
          )}
        </div>

        {/* One number is the card's score; the details behind it are a click
            away rather than four more rows on every card. */}
        {scoreSummary && <HeroBadge hero={hero} peerLabel={scoreSummary.standing.peerLabel} />}

        {scoreSummary && detailsOpen && (
          <ScoreDetails
            id={detailsId}
            summary={scoreSummary}
            watch={watch}
            hero={hero}
            onClose={() => {
              setDetailsOpen(false);
              eyeButton.current?.focus();
            }}
          />
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 px-3 pb-3 pt-2.5 sm:gap-3 sm:px-5 sm:pb-5 sm:pt-4">
        <div className="min-w-0">
          <p className="truncate text-xs text-cocoa-500 sm:text-sm" title={watch.referenceNumber ? `Ref. ${watch.referenceNumber}` : undefined}>
            {watch.brand}
            {watch.referenceNumber && <span className="text-cocoa-400 max-sm:hidden"> · Ref. {watch.referenceNumber}</span>}
          </p>
          {/* Full width and up to two lines: the model is what tells similarly
              named variants apart, so nothing shares its row. */}
          <Link href={href} title={watch.model} className="mt-0.5 line-clamp-2 text-sm font-semibold sm:text-lg leading-snug tracking-tight text-cocoa-950 hover:underline">
            {watch.model}
          </Link>
        </div>

        {specs && <p className="text-xs text-cocoa-600 sm:text-sm">{specs}</p>}

        {/* Frictions are text, never a score, and they are rare — a card that has
            one is saying something the price and score cannot, so they stay on
            the card. A movement note shares the row but not the amber: it
            describes the watch rather than warning about buying it. */}
        {(frictions.length > 0 || note) && (
          <div className="flex flex-wrap gap-1 text-xs">
            {note && (
              <span title={note.detail} className="rounded-full bg-cocoa-100 px-2 py-0.5 font-medium text-cocoa-600">
                {note.label}
              </span>
            )}
            {frictions.map((friction) => (
              <span key={friction} className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                {friction}
              </span>
            ))}
          </div>
        )}

        {/* Shown only when it differs from what the card already says: another
            price, an offer gone stale, a non-new condition, or an offer at
            target. Restating the headline price on every card buried those. */}
        {offer.status === "available" && news.length > 0 && (
          <div className="rounded-xl bg-cocoa-50 px-2 py-1.5 text-xs sm:px-3 sm:py-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <p className="min-w-0 flex-1 truncate font-medium text-cocoa-700">
                Best offer {formatMoney(offer.offer.price)} · {offer.offer.source}
              </p>
              {news.includes("not-fresh") && (
                <FreshnessBadge tier={offer.offer.freshness} ageDays={offer.offer.ageDays} compact />
              )}
            </div>
            {(news.includes("condition") || news.includes("at-target")) && (
              <div className="mt-1 flex flex-wrap items-center gap-1 text-cocoa-500">
                {news.includes("condition") && (
                  <span className="capitalize">{offer.offer.condition ?? "condition unknown"}</span>
                )}
                {offer.conditionMatch === "fallback" && <span>· condition fallback</span>}
                {offer.conditionMatch === "unknown" && <span>· unverified condition</span>}
                {news.includes("at-target") && (
                  <span
                    className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800"
                    title="Listed price only; shipping and duty are not recorded for this retailer offer"
                  >
                    offer at target before extras
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* mt-auto pins the price to the card's foot, so prices line up across
            a row however many lines sit above them. */}
        <div className="mt-auto flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-1 sm:gap-x-2.5 sm:gap-y-1">
          <span title={dot.label} className={`h-2 w-2 shrink-0 rounded-full sm:h-2.5 sm:w-2.5 ${dot.tone}`}>
            <span className="sr-only">{dot.label}</span>
          </span>
          <span className="text-base font-bold tracking-tight text-cocoa-950 sm:text-xl">{formatMoney(watch.price)}</span>
          {target?.met && (
            <span
              className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700"
              title={`At or below your ${formatMoney(target.target)} target`}
            >
              at target
            </span>
          )}
          {offer.status === "available" ? (
            pricedLinks > 0 && (
              <Link href={`${href}#market`} className="text-xs font-medium text-cocoa-700 underline-offset-4 sm:text-sm hover:text-cocoa-950 hover:underline">
                {pricedLinks} {pricedLinks === 1 ? "offer" : "offers"}
              </Link>
            )
          ) : (
            <span className="text-xs text-cocoa-500 sm:text-sm">No dated offers</span>
          )}
        </div>
      </div>
    </article>
  );
}

function StatusBadgeCorner({ status }: { status: Watch["status"] }) {
  // StatusBadge renders nothing for wishlist, the default, so only owned and
  // sold watches get a corner label.
  if (status === "wishlist") return null;
  return (
    <div className="absolute left-2 top-2 sm:left-3 sm:top-3">
      <StatusBadge status={status} />
    </div>
  );
}

type HeroScore = { key: "value" | "design"; label: string; short: string; value: number };

/**
 * One number gets to be the card's score. Rubric value answers the question the
 * collection is for — is this watch worth its price — so it leads whenever it is
 * rated; design appeal is the fallback because it is the other score the user
 * enters by hand. Everything else is context and reads as context.
 */
function heroScore(summary: StandingSummary): HeroScore | null {
  const { valueScore } = summary.standing;
  if (valueScore !== undefined) {
    return { key: "value", label: "Rubric value", short: "Value", value: Math.round(toDisplayScore(valueScore)) };
  }
  if (summary.designScore !== null) {
    return { key: "design", label: "Design", short: "Design", value: Math.round(summary.designScore) };
  }
  return null;
}

function heroTitle(hero: HeroScore, peerLabel: string): string {
  return hero.key === "value"
    ? `Rubric value: movement, case profile and durability against par at this price, the same for every category. 50 is par. Peer label: ${peerLabel}.`
    : "Your design-appeal score. Rubric value is unrated for this watch.";
}

function HeroBadge({ hero, peerLabel }: { hero: HeroScore | null; peerLabel: string }) {
  // "Unrated" stays visible rather than the badge disappearing: an empty corner
  // would read as nothing to report, when the truth is missing inputs.
  return (
    <div className="absolute bottom-2 left-2 sm:bottom-3 sm:left-3">
      {hero ? (
        <span title={heroTitle(hero, peerLabel)} className="inline-flex items-baseline gap-1 rounded-full bg-cocoa-900 px-2 py-0.5 text-xs font-medium sm:px-2.5 sm:py-1 text-white/80 shadow-sm">
          {hero.short} <span className="text-sm font-bold text-white">{hero.value}</span>
        </span>
      ) : (
        <span
          title="Neither a rubric value nor a design rating has enough recorded input to score"
          className="inline-flex rounded-full bg-white/90 px-2 py-0.5 text-xs sm:px-2.5 sm:py-1 font-medium text-cocoa-500 shadow-sm"
        >
          Unrated
        </span>
      )}
    </div>
  );
}

function ScoreDetails({ id, summary, watch, hero, onClose }: {
  id: string;
  summary: StandingSummary;
  watch: Watch;
  hero: HeroScore | null;
  onClose: () => void;
}) {
  const { standing } = summary;
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeButton.current?.focus(); }, []);

  const dimensionList = (dimensions: typeof standing.beats) =>
    dimensions.map((dimension) => DIMENSION_LABELS[dimension]).join(", ");

  const context: { key: string; text: string; title: string }[] = [];
  if (standing.qualityScore !== undefined) {
    context.push({ key: "quality", text: `Quality ${Math.round(toDisplayScore(standing.qualityScore))}`, title: "Composite of the rated dimensions" });
  }
  if (summary.designScore !== null && hero?.key !== "design") {
    context.push({ key: "design", text: `Design ${Math.round(summary.designScore)}`, title: "Your design-appeal score" });
  }
  if (watch.personalFit) {
    context.push({ key: "fit", text: `Fit ${watch.personalFit}/5`, title: "Your personal-fit rating" });
  }

  return (
    // Non-modal: it covers only this card's image, so the rest of the page
    // stays usable. Escape and the close button both return focus to the eye.
    <div
      id={id}
      role="group"
      aria-label={`Score details for ${watch.brand} ${watch.model}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className="absolute inset-0 z-10 overflow-y-auto bg-white p-4 text-xs text-cocoa-600"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold uppercase tracking-wide text-cocoa-500">Score details</p>
          <p className="mt-1 text-sm font-semibold text-cocoa-950">
            {hero ? `${hero.label} ${hero.value}` : "Scores unrated"}
          </p>
        </div>
        <button ref={closeButton} type="button" aria-label="Close score details" onClick={onClose} className={iconButtonClass()}>
          <CloseIcon />
        </button>
      </div>
      {context.length > 0 && (
        <p className="mt-1 text-cocoa-500">
          {context.map((chip, index) => (
            <span key={chip.key} title={chip.title}>
              {index > 0 && <span className="text-cocoa-300"> · </span>}
              {chip.text}
            </span>
          ))}
        </p>
      )}
      <div className="mt-3 space-y-1">
        <p className="text-cocoa-500">
          {standing.peerLabel}
          {standing.qualityPercentile !== undefined &&
            ` · ${formatOrdinal(standing.qualityPercentile * 100)} percentile of ${standing.peerCount} peers`}
        </p>
        {standing.beats.length > 0 && <p className="text-emerald-700">Above expectations: {dimensionList(standing.beats)}</p>}
        {standing.trails.length > 0 && <p className="text-amber-700">Below expectations: {dimensionList(standing.trails)}</p>}
        {standing.unrated.length > 0 && (
          <p className="text-cocoa-400" title="No source data recorded for these dimensions, so they are excluded from the scores">
            Unrated: {dimensionList(standing.unrated)}
          </p>
        )}
      </div>
      <EvidenceCoverage watch={watch} standing={standing} />
      <Link href={`/watch/${watch.id}`} className="font-medium text-cocoa-800 underline-offset-4 hover:underline">
        Full standing →
      </Link>
    </div>
  );
}
