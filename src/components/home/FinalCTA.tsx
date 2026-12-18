"use client";

import Image from "next/image";
import { ButtonLink } from "@/components/ui/Button";
import { WhatsAppHeaderCta } from "@/components/brand/WhatsAppHeaderCta";
import { images, imageAlts } from "@/data/images";
import { getDictionary } from "@/i18n/get-dictionary";

export function FinalCTA() {
  const dictionary = getDictionary();

  return (
    <section className="relative overflow-hidden py-24 md:py-32">
      <Image
        src={images.cta}
        alt={imageAlts.cta}
        fill
        sizes="100vw"
        className="object-cover"
      />
      <div className="absolute inset-0 bg-navy/68" />
      <div className="relative container-home text-center text-cream">
        <h2 className="font-display text-4xl md:text-5xl">{dictionary.cta.title}</h2>
        <p className="mx-auto mt-5 max-w-xl text-lg leading-8 text-cream/90">
          {dictionary.cta.body}
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <ButtonLink href="/contact" variant="light" aria-label={dictionary.cta.request}>
            {dictionary.cta.request}
          </ButtonLink>
          <WhatsAppHeaderCta placement="banner" />
        </div>
      </div>
    </section>
  );
}
