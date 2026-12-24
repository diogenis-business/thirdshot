import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { prisma } from "@/lib/db";
import { ActionForm } from "@/components/client/ActionForm";
import { firstParam } from "@/components/ui";
import { signWaiverAction } from "@/app/actions/waivers";
import { activeWaiverForClub, isMinorUser, isWaiverEventType, resolveWaiverEvent } from "@/lib/waivers";

export const metadata = { title: "Sign waiver" };

export default async function SignWaiverPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const type = firstParam(sp.type) || "";
  const id = firstParam(sp.id) || "";
  const next = firstParam(sp.next) || "";
  const selfPath = `/waivers/sign?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}${next ? `&next=${encodeURIComponent(next)}` : ""}`;
  const user = await requireUser(selfPath);
  if (!isWaiverEventType(type) || !id) notFound();

  const event = await resolveWaiverEvent(type, id);
  if (!event) notFound();
  const waiver = event.required ? await activeWaiverForClub(event.clubId) : null;

  const signature = waiver
    ? await prisma.waiverSignature.findUnique({
        where: {
          waiverId_version_userId_eventType_eventId: {
            waiverId: waiver.id,
            version: waiver.version,
            userId: user.id,
            eventType: type,
            eventId: id,
          },
        },
      })
    : null;
  const minor = waiver && !signature ? await isMinorUser(user.id) : false;

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="breadcrumb breadcrumb-light">
            <Link href={event.href}>{event.name}</Link>
            <span>/</span>
            <span className="current">Waiver</span>
          </div>
          <span className="eyebrow eyebrow-lime">Waiver</span>
          <h1>{event.name}.</h1>
          <p>{event.where}</p>
        </div>
      </section>

      <div className="wrap overlap-top">
        <div className="card card-pad-lg" style={{ maxWidth: 760 }}>
          {!waiver ? (
            <div className="alert alert-info">
              <ShieldCheck size={17} />
              <span>This event does not ask for a waiver right now. Nothing is needed from you.</span>
            </div>
          ) : signature ? (
            <>
              <div className="alert alert-success">
                <ShieldCheck size={17} />
                <span>
                  You signed the {waiver.title} (version {waiver.version}) as <strong>{signature.typedName}</strong>
                  {signature.guardianName ? ` with guardian ${signature.guardianName}` : ""} on {fmtDateTime(signature.createdAt)}.
                </span>
              </div>
              <Link href={event.href} className="btn btn-outline mt-3">
                <ArrowLeft size={15} /> Back to {event.name}
              </Link>
            </>
          ) : (
            <>
              <span className="eyebrow">Required before you play</span>
              <h2 style={{ fontSize: 25, margin: "4px 0 10px" }}>{waiver.title}</h2>
              <div className="waiver-box">
                <div className="waiver-text">{waiver.body}</div>
              </div>
              <p className="tiny muted mt-2">Version {waiver.version}</p>

              <ActionForm
                action={signWaiverAction}
                submitLabel="Sign waiver"
                pendingText="Saving…"
                submitClassName="btn btn-primary btn-lg mt-3"
              >
                <input type="hidden" name="eventType" value={type} />
                <input type="hidden" name="eventId" value={id} />
                <input type="hidden" name="next" value={next} />
                <div className="stack mt-3">
                  <div className="field">
                    <label className="label" htmlFor="waiverName">Type your full name to sign</label>
                    <input className="input" id="waiverName" name="waiverName" required minLength={2} maxLength={120} autoComplete="name" placeholder="Your full name" />
                  </div>
                  {minor ? (
                    <>
                      <div className="alert alert-info" style={{ fontSize: 12.5 }}>
                        Players under 18 need a parent or guardian to sign with them.
                      </div>
                      <div className="form-grid">
                        <div className="field">
                          <label className="label" htmlFor="guardianName">Parent or guardian name</label>
                          <input className="input" id="guardianName" name="guardianName" required maxLength={120} />
                        </div>
                        <div className="field">
                          <label className="label" htmlFor="guardianEmail">Parent or guardian email</label>
                          <input className="input" id="guardianEmail" name="guardianEmail" type="email" required maxLength={160} />
                        </div>
                      </div>
                    </>
                  ) : null}
                  <label className="check">
                    <input type="checkbox" name="waiverAgree" required />
                    <span>I have read the {waiver.title} and I agree to it.</span>
                  </label>
                </div>
              </ActionForm>
            </>
          )}
        </div>
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
