import type { FaqItem } from "@/components/site/faq-accordion";
import { PLANS, annualPrice, formatPlanPrice } from "@/lib/plans";

const PRICE_SUMMARY = PLANS.map(
  (plan) =>
    `${plan.name} at ${formatPlanPrice(plan.price)} per month or ${formatPlanPrice(annualPrice(plan.price))} per year`,
).join("; ");

export const FAQ_ITEMS: FaqItem[] = [
  {
    question: "How much does MediFlow IQ cost?",
    answer: `${PRICE_SUMMARY}. Annual payments are calculated as 12 monthly payments. Every plan currently unlocks the full system, with no hidden fees.`,
  },
  {
    question: "Is there a free trial?",
    answer:
      "You can open a free MediFlow IQ account with no payment needed today. Your account is free until the billing cycle on 01/01/2027, then on the 1st of every month. Settle your payment by that billing day to keep using the system.",
  },
  {
    question: "How do I create an account?",
    answer:
      "Click Open Free Account, submit your pharmacy details, and start using MediFlow IQ until the next billing cycle. Settle your monthly or annual payment by that billing day.",
  },
  {
    question: "When can I start using MediFlow IQ?",
    answer:
      "Your account is ready as soon as it is opened and remains free until the billing cycle on 01/01/2027, then on the 1st of every month. Settle your payment by that date to avoid interruption.",
  },
  {
    question: "Can I use MediFlow IQ for multiple branches?",
    answer:
      "Yes. MediFlow IQ supports branches, branch-level access and inter-branch stock transfers where enabled on your account.",
  },
  {
    question: "Does MediFlow IQ track expiry dates?",
    answer:
      "Yes. Batch and expiry tracking is built in, including expiry warnings and FEFO-aware stock selection.",
  },
  {
    question: "Can different staff have different permissions?",
    answer:
      "Yes. MediFlow IQ supports role-based user access and granular permissions, so each team member gets the right level of access.",
  },
  {
    question: "Can I manage purchases and suppliers?",
    answer:
      "Yes. MediFlow IQ covers suppliers, purchase requests, purchase orders, goods received, batch and expiry capture, purchase returns and supplier balances.",
  },
  {
    question: "Can I see business reports?",
    answer:
      "Yes. MediFlow IQ provides sales reports, gross profit, inventory valuation, expiry reports, purchasing, expense, customer and supplier reports.",
  },
  {
    question: "Can I cancel my account?",
    answer:
      "Contact the MediFlow IQ team to discuss account cancellation. Our team will confirm the current process and any applicable requirements.",
  },
];