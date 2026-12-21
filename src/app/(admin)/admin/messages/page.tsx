import Link from "next/link";
import { Mail, MailOpen, Trash2 } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/auth";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { Avatar, EmptyState, Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { deleteContactMessageAction, updateMessageStatusAction } from "@/app/actions/admin";

export const metadata = { title: "Admin · Messages" };

const STATUSES = ["NEW", "READ", "CLOSED"];

export default async function AdminMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  await requirePlatformAdmin();
  const status = firstParam(sp.status) || "";
  const where: Prisma.ContactMessageWhereInput = {};
  if (STATUSES.includes(status)) where.status = status;

  const [messages, grouped] = await Promise.all([
    prisma.contactMessage.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.contactMessage.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const counts = new Map(grouped.map((g) => [g.status, g._count._all]));
  const total = STATUSES.reduce((sum, s) => sum + (counts.get(s) || 0), 0);
  const hasFilter = STATUSES.includes(status);

  return (
    <>
      <PageHead
        eyebrow="Platform admin · Inbox"
        title="Contact messages"
        description={`${total} message${total === 1 ? "" : "s"} from the public contact form · ${counts.get("NEW") || 0} new · ${counts.get("READ") || 0} read · ${counts.get("CLOSED") || 0} closed. Mark messages as you work through them and delete spam permanently.`}
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="pill-row mb-3">
        <Link href="/admin/messages" className={`btn btn-sm ${!hasFilter ? "btn-primary" : "btn-outline"}`}>
          All ({total})
        </Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/messages?status=${s}`} className={`btn btn-sm ${status === s ? "btn-primary" : "btn-outline"}`}>
            {s === "NEW" ? "New" : s === "READ" ? "Read" : "Closed"} ({counts.get(s) || 0})
          </Link>
        ))}
      </div>

      {messages.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<MailOpen />}
            title={hasFilter ? `No ${status.toLowerCase()} messages` : "Inbox is empty"}
            action={hasFilter ? <Link href="/admin/messages" className="btn btn-outline btn-sm">View all messages</Link> : undefined}
          >
            {hasFilter ? "Try another status filter to see the rest of the inbox." : "Messages sent through the public contact form will land here."}
          </EmptyState>
        </div>
      ) : (
        <div className="stack">
          {messages.map((m) => {
            const firstName = m.name.split(/\s+/)[0] || m.name;
            return (
              <div className="card card-pad" key={m.id} style={{ borderLeft: m.status === "NEW" ? "4px solid var(--lime-2, #b9d93c)" : undefined }}>
                <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
                  <Avatar person={{ firstName }} size="md" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 7 }}>
                      <strong style={{ fontSize: 15 }}>{m.name}</strong>
                      <StatusBadge status={m.status} />
                      <span className="badge badge-outline">Contact form</span>
                    </div>
                    <div className="small muted mt-1">
                      <a href={`mailto:${m.email}`} className="link">{m.email}</a> · {fmtDateTime(m.createdAt)} ({timeAgo(m.createdAt)})
                    </div>
                    <h3 style={{ fontSize: 17, marginTop: 8 }}>{m.subject}</h3>
                    <p className="small mt-1" style={{ lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{m.message}</p>
                  </div>
                </div>

                <div className="divider" />

                <div className="row-wrap" style={{ gap: 12, alignItems: "center", justifyContent: "space-between" }}>
                  <div className="inline-action">
                    <ActionForm
                      action={updateMessageStatusAction}
                      submitLabel="Update status"
                      pendingText="Saving…"
                      submitClassName="btn btn-outline btn-sm"
                      actionsClassName=""
                    >
                      <input type="hidden" name="messageId" value={m.id} />
                      <select className="select" name="status" defaultValue={m.status} aria-label={`Status for message from ${m.name}`} style={{ width: 130, padding: "7px 9px", fontSize: 12.5 }}>
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>{s === "NEW" ? "New" : s === "READ" ? "Read" : "Closed"}</option>
                        ))}
                      </select>
                    </ActionForm>
                  </div>
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <a href={`mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.subject}`)}`} className="btn btn-primary btn-sm">
                      <Mail size={14} /> Reply by email
                    </a>
                    <form action={deleteContactMessageAction}>
                      <input type="hidden" name="messageId" value={m.id} />
                      <ConfirmSubmit
                        confirmTitle="Delete this message?"
                        confirmMessage={`The message from ${m.name} (${m.email}) will be removed permanently. This cannot be undone.`}
                        confirmLabel="Delete message"
                        className="btn btn-ghost btn-sm"
                      >
                        <Trash2 size={14} /> Delete
                      </ConfirmSubmit>
                    </form>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {messages.length === 100 ? <p className="tiny muted mt-2">Showing the 100 most recent messages.</p> : null}
    </>
  );
}
