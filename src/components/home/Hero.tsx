"use client";

import Image from "next/image";
import { ButtonLink } from "@/components/ui/Button";
import { WhatsAppHeaderCta } from "@/components/brand/WhatsAppHeaderCta";
import { images, imageAlts } from "@/data/images";
import { getDictionary } from "@/i18n/get-dictionary";

export function Hero() {
  const dictionary = getDictionary();

  return (
    <section id="inicio" className="hero-entry relative overflow-hidden">
      <Image
        src={images.hero}
        alt={imageAlts.hero}
        fill
        priority
        sizes="100vw"
        className="hero-entry-photo object-cover"
      />
      <div className="hero-entry-shade" />
      <div className="relative container-home flex min-h-[inherit] flex-col justify-end pb-16 pt-28 md:justify-center md:pb-20 md:pt-32">
        <p className="text-[0.72rem] font-medium tracking-[0.2em] uppercase text-cream">
          HOMESTEAD SERVICES
        </p>
        <h1 className="mt-3 max-w-2xl font-display text-[2.35rem] leading-[1.08] text-cream sm:text-[2.7rem] md:text-6xl">
          {dictionary.hero.title}
        </h1>
        <p className="mt-4 max-w-xl text-base leading-7 text-cream sm:text-lg sm:leading-8">
          {dictionary.hero.subtitle}
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
          <ButtonLink href="/contact" variant="light" aria-label={dictionary.common.request}>
            {dictionary.common.request}
          </ButtonLink>
          <WhatsAppHeaderCta placement="hero" />
        </div>
      </div>
    </section>
  );
}
