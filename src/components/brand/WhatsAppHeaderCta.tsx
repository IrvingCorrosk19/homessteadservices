"use client";

import { WhatsAppIcon } from "@/components/brand/WhatsAppIcon";
import { isOfficialWhatsAppEnabled, whatsappDefaultMessage, whatsappHref } from "@/lib/site";
import { getDictionary } from "@/i18n/get-dictionary";

export function WhatsAppHeaderCta({
  placement = "header",
}: {
  placement?: "header" | "menu" | "hero" | "banner";
}) {
  const dictionary = getDictionary();
  if (!isOfficialWhatsAppEnabled()) return null;
  const href = whatsappHref(whatsappDefaultMessage());
  if (!href) return null;

  const fullLabel = dictionary.common.writeWhatsApp;
  const className =
    placement === "hero"
      ? "wa-cta wa-cta-hero"
      : placement === "banner"
        ? "wa-cta wa-cta-banner"
        : placement === "menu"
          ? "wa-cta wa-cta-menu"
          : "wa-cta wa-cta-header";

  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={fullLabel}
    >
      <WhatsAppIcon className="wa-cta-glyph" />
      {placement === "header" ? (
        <>
          <span className="header-wa-label-short">{dictionary.whatsapp.label}</span>
          <span className="header-wa-label-full">{fullLabel}</span>
        </>
      ) : (
        <span>{fullLabel}</span>
      )}
    </a>
  );
}
