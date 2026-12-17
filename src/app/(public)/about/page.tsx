import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Container } from "@/components/site/container";
import { SectionHeading } from "@/components/site/section-heading";
import { FeatureCard } from "@/components/site/feature-card";
import { Reveal } from "@/components/site/reveal";
import { CtaSection } from "@/components/site/cta-section";
import { buildMetadata } from "@/lib/seo";
import { Cross, MapPin, Users, HeartHandshake, ShieldCheck, Zap } from "lucide-react";

export const metadata: Metadata = buildMetadata({
  title: "About",
  description:
    "MediFlow IQ is a modern pharmacy and drug-shop management platform built to help pharmacy businesses in Uganda and across Africa run their daily operations from one connected system.",
  path: "/about",
  keywords: ["about MediFlow IQ", "pharmacy software company", "drug shop software Uganda"],
});

const VALUES = [
  {
    icon: Cross,
    title: "Pharmacy-first",
    description:
      "We design around how pharmacies actually work — batches, expiry dates, counter sales and controlled stock.",
  },
  {
    icon: Users,
    title: "For real pharmacy teams",
    description:
      "From the owner to the cashier, every role gets an experience that matches their job.",
  },
  {
    icon: HeartHandshake,
    title: "Honest & practical",
    description:
      "No hype, no fake features — just reliable software that helps you run a better pharmacy.",
  },
  {
    icon: ShieldCheck,
    title: "Built on trust",
    description:
      "Roles, permissions and audit trails keep your business data protected and accountable.",
  },
  {
    icon: Zap,
    title: "Simple to use",
    description:
      "A pharmacy owner should understand MediFlow IQ in seconds — not after weeks of training.",
  },
];

export default function AboutPage() {
  return (
    <>
      <section className="border-b border-slate-200 bg-gradient-to-b from-teal-50 to-white py-16 dark:from-teal-950/30 dark:to-slate-950 dark:border-slate-800">
        <Container className="mx-auto max-w-3xl text-center">
          <SectionHeading
            eyebrow="About MediFlow IQ"
            title="MediFlow IQ is a modern pharmacy management platform."
            description="We build software that helps pharmacy businesses — in Uganda, across Africa and beyond — manage sales, stock, purchasing, customers, suppliers, expenses and reports from one connected system."
          />
        </Container>
      </section>

      <section className="py-16 lg:py-20">
        <Container>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {VALUES.map((v, i) => (
              <FeatureCard key={v.title} icon={v.icon} title={v.title} description={v.description} delay={i * 60} />
            ))}
          </div>
        </Container>
      </section>

      <section className="border-y border-slate-200 bg-slate-50/70 py-16 dark:border-slate-800 dark:bg-slate-900/40 lg:py-20">
        <Container>
          <div className="mx-auto grid max-w-5xl items-center gap-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-8 md:grid-cols-[280px_1fr] lg:gap-12 lg:p-10">
            <div className="relative mx-auto aspect-[4/5] w-full max-w-[280px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
              <Image
                src="/bruno-ewo.png"
                alt="Ewo Bruno, Founder and Software Engineer of MediFlow IQ"
                fill
                sizes="(max-width: 767px) 280px, 280px"
                className="object-cover"
                priority
              />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-teal-700 dark:text-teal-400">
                Founder &amp; Software Engineer
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Ewo Bruno
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-400">
                Ewo Bruno created and develops MediFlow IQ, shaping the product and building the software used to help
                pharmacies and drug shops manage sales, stock, purchasing and reporting from one connected system.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/docs/about-mediflow-iq/meet-the-founder-ewo-bruno"
                  className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
                >
                  Read founder profile
                </Link>
                <Link
                  href="/docs/about-mediflow-iq"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  About MediFlow IQ docs
                </Link>
              </div>
            </div>
          </div>
        </Container>
      </section>

      <section className="bg-slate-50/70 py-16 dark:bg-slate-900/40">
        <Container className="grid gap-10 md:grid-cols-3">
          <Reveal className="md:col-span-2">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              One connected system for running your pharmacy.
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-slate-600 dark:text-slate-400">
              MediFlow IQ exists because pharmacy operations are too often split across paper, spreadsheets and
              disconnected tools. Stock is recorded in one place, sales in another, and nobody has a clear view
              of the whole business.
            </p>
            <p className="mt-4 text-lg leading-relaxed text-slate-600 dark:text-slate-400">
              We bring the important parts together — products, inventory, purchasing, sales, payments, customers,
              expenses, reports and audit — so the people running a pharmacy can see everything and stay in control.
            </p>
          </Reveal>
          <Reveal delay={100}>
            <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                <MapPin className="h-7 w-7" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">Built for local pharmacy businesses</p>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Designed with Ugandan drug shops and pharmacies in mind — including UGX pricing and local business
                workflows.
              </p>
            </div>
          </Reveal>
        </Container>
      </section>

      <CtaSection />
    </>
  );
}