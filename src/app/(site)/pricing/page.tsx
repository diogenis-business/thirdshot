import Link from "next/link";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { CLUB_PLANS, PLAN_ORDER, type PlanKey } from "@/lib/constants";
import { money } from "@/lib/format";
import { getCurrentUser } from "@/lib/auth";
import { getManagedClubs } from "@/lib/rbac";

export const metadata = {
  title: "Pricing",
  description: "Simple ThirdShot pricing: free player accounts and clear monthly plans for clubs and organizers.",
};

const FAQS = [
  {
    q: "Is it free for players?",
    a: "Yes. Creating an account, registering for events, following brackets, viewing standings and keeping your match history are always free for players. Organizers set their own entry fees.",
  },
  {
    q: "What counts as a club?",
    a: "A club is any organizer with a venue or a regular group of players. One account can run a club page, publish events and invite staff. You choose a plan when you set up the club; Club Starter is free.",
  },
  {
    q: "Can I change plans later?",
    a: "Yes. Club owners and admins can switch plans from the club settings page. Upgrades take effect immediately; downgrades keep your data and simply limit new events that exceed the lower plan.",
  },
  {
    q: "How are registration payments handled?",
    a: "ThirdShot records every registration fee, payment state and refund in the club ledger. This demo environment uses a clearly labelled demo checkout so you can test the full flow without a real card. A Stripe checkout path is built in for deployments that provide their own Stripe keys and webhook secret.",
  },
  {
    q: "Can staff have different permissions?",
    a: "Yes. Club admins can invite staff and choose exactly which areas they can manage: courts, members, events, tournaments or leagues. Every server action checks those permissions again, so the controls are real, not just hidden buttons.",
  },
];

export default async function PricingPage() {
  const user = await getCurrentUser();
  const managed = user ? await getManagedClubs(user) : [];
  const hasClub = managed.length > 0;
  const startHref = hasClub ? "/manage/club/settings" : "/signup?next=%2Fmanage%2Fclubs%2Fnew";

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <span className="eyebrow">Pricing</span>
          <h1>Fair pricing for every court.</h1>
          <p>Free for players. Simple plans for clubs. Start with the free tier, run your first event this week, and upgrade when your calendar fills up.</p>
        </div>
      </section>

      <div className="wrap overlap-top">
        <div className="grid grid-3">
          {PLAN_ORDER.map((key: PlanKey) => {
            const plan = CLUB_PLANS[key];
            const featured = key === "PRO";
            const isAssociation = key === "ASSOCIATION";
            const href = isAssociation && !hasClub ? "/contact?plan=association" : startHref;
            const label = isAssociation && !hasClub ? "Talk to us" : key === "STARTER" ? "Start free" : hasClub ? "Choose plan" : "Get started";
            return (
              <div key={key} className={`pricing-card${featured ? " featured" : ""}`}>
                {featured ? (
                  <span className="badge badge-lime plan-badge">
                    <Sparkles size={12} /> Most popular
                  </span>
                ) : null}
                <h3>{plan.name}</h3>
                <p className="plan-blurb">{plan.blurb}</p>
                <div className="plan-price">
                  <span className="price">{plan.priceCents === 0 ? "$0" : money(plan.priceCents)}</span>
                  <small>{plan.priceCents === 0 ? "forever" : "/ month"}</small>
                </div>
                <div className="plan-billing">
                  {plan.yearlyCents > 0 ? `or ${money(plan.yearlyCents)} billed yearly — two months free` : "No card needed to start"}
                </div>
                <ul className="plan-features">
                  {plan.features.map((feature) => (
                    <li key={feature}>
                      <Check /> {feature}
                    </li>
                  ))}
                </ul>
                <Link href={href} className={`btn ${featured ? "btn-lime" : key === "STARTER" ? "btn-primary" : "btn-outline"} btn-block`}>
                  {label} <ArrowRight size={15} />
                </Link>
              </div>
            );
          })}
        </div>

        <div className="card card-pad-lg mt-4" style={{ display: "flex", gap: 20, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <div style={{ maxWidth: 620 }}>
            <span className="eyebrow">Players play free</span>
            <h2 style={{ fontSize: 28, margin: "5px 0 7px" }}>Your profile, results and rankings never cost a thing.</h2>
            <p className="muted" style={{ fontSize: 14 }}>
              Create a free player account to register for events, join leagues, follow live brackets and build a match history you can share.
            </p>
          </div>
          <div className="row-wrap">
            <Link href={user ? "/dashboard" : "/signup"} className="btn btn-primary btn-lg">
              {user ? "Open dashboard" : "Create player account"} <ArrowRight size={16} />
            </Link>
            <Link href="/tournaments" className="btn btn-outline btn-lg">
              Browse events
            </Link>
          </div>
        </div>

        <div className="grid grid-2-1 mt-4" style={{ alignItems: "start" }}>
          <div>
            <span className="eyebrow">Questions</span>
            <h2 style={{ fontSize: 30, margin: "5px 0 16px" }}>Before you pick a plan.</h2>
            <div className="faq-list">
              {FAQS.map((faq) => (
                <details className="faq-item" key={faq.q}>
                  <summary>{faq.q}</summary>
                  <p>{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
          <div className="card-dark card card-pad-lg">
            <span className="eyebrow eyebrow-lime">Need a hand?</span>
            <h3 style={{ fontSize: 24, margin: "6px 0 8px" }}>Moving a real event onto ThirdShot?</h3>
            <p style={{ color: "#b9d0c0", fontSize: 13.5, lineHeight: 1.6 }}>
              Tell us how many teams, divisions and match days you run. We will help you set up the club, map your divisions and test a draw before
              registration opens.
            </p>
            <div className="stack-sm mt-3">
              <Link href="/contact?plan=association" className="btn btn-lime">
                Talk to the team <ArrowRight size={15} />
              </Link>
              <Link href="/manage/clubs/new" className="btn btn-ghost-light">
                Create a club instead
              </Link>
            </div>
          </div>
        </div>
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
