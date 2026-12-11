"use client";

import { Download, ExternalLink, FileCheck2, PenLine } from "lucide-react";
import { useState } from "react";
import { whoFills } from "@/lib/form-fill";
import { formatDate } from "@/lib/format";
import type { BidDocument, Deal, FilledForm } from "@/lib/types";
import { api, flushSaves, useApp, useIsTracked } from "../state";
import { Badge, Button, Card, ErrorNote, Note, Section } from "../ui";

const isPdf = (name: string) => /\.pdf$/i.test(name);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The notice's forms to send back, as read from its documents. */
export function dealForms(deal: Deal): BidDocument[] {
  const d = deal.details?.noticeId === deal.opportunity.id ? deal.details : null;
  if (!d) return [];
  return d.documents.filter((x) => d.forms.includes(x.name));
}

export const fileUrl = (deal: Deal, f: Pick<FilledForm, "docId" | "name">) =>
  `/api/forms/file?deal=${encodeURIComponent(deal.id)}&doc=${encodeURIComponent(f.docId)}&name=${encodeURIComponent(f.name)}`;

/** Proposal tab: the agency's forms, filled from the company profile where Kontract can. */
export function ProposalForms({ deal }: { deal: Deal }) {
  const docs = useApp((s) => Boolean(s.status?.docs));
  const tracked = useIsTracked(deal.id);
  const track = useApp((s) => s.track);
  const updateDeal = useApp((s) => s.updateDeal);
  const setTab = useApp((s) => s.setTab);
  const setView = useApp((s) => s.setView);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [previews, setPreviews] = useState<Record<string, string[]>>({});
  const forms = dealForms(deal);
  const read = deal.details?.noticeId === deal.opportunity.id;

  async function fill(doc: BidDocument) {
    setBusy(doc.id);
    setErrors((e) => ({ ...e, [doc.id]: "" }));
    try {
      // The server fills forms of tracked bids only, so save the bid first.
      if (!tracked) track(deal.id);
      await flushSaves();
      const out = await api<{ form: FilledForm; previews: string[] }>("/api/forms/fill", {
        method: "POST",
        body: JSON.stringify({ dealId: deal.id, docId: doc.id, date: today() }),
      });
      updateDeal(deal.id, (d) => ({ ...d, filledForms: [...(d.filledForms ?? []).filter((f) => f.docId !== doc.id), out.form] }));
      setPreviews((p) => ({ ...p, [doc.id]: out.previews }));
    } catch (err) {
      setErrors((e) => ({ ...e, [doc.id]: (err as Error).message }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section
      title="Forms to send back"
      subtitle={docs ? "Kontract fills in your company details from your profile. You check them, sign, and add your prices." : "Download each form, fill it in and send it with your proposal."}
    >
      {!read ? (
        <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <p className="flex-1 text-[13px] text-ink-2">Read the bid documents first, and the forms they ask for show up here.</p>
          <Button size="sm" onClick={() => setTab("overview")}>
            Read the documents
          </Button>
        </Card>
      ) : forms.length === 0 ? (
        <Card className="p-4 text-[13px] text-ink-2">No forms found in the documents. Check the instructions for any the agency wants back.</Card>
      ) : (
        <Card className="divide-y divide-line">
          {forms.map((doc) => {
            const done = deal.filledForms?.find((f) => f.docId === doc.id);
            const who = whoFills(doc.name);
            const pdf = isPdf(doc.name) && who === "you";
            return (
              <div key={doc.id} className="space-y-2.5 px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
                      <span className="min-w-0 break-words">{doc.name}</span>
                      {done && (
                        <Badge tone="good">
                          <FileCheck2 className="size-3" aria-hidden /> Filled {formatDate(done.filledAt, { year: undefined })}
                        </Badge>
                      )}
                    </div>
                    {!done && (
                      <div className="text-xs text-ink-3">
                        {who === "sub"
                          ? "For your subcontractor to fill in and sign: send it to them."
                          : who === "reference"
                            ? "For a past client to fill in as your reference: send it to them."
                            : pdf
                              ? docs
                                ? "Your company details can go in automatically."
                                : "Fill it in by hand."
                              : "Not a PDF: fill it in by hand."}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {done && (
                      <a href={fileUrl(deal, done)} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-on-accent shadow-xs hover:bg-accent-ink pointer-coarse:h-10">
                        <Download className="size-3.5" aria-hidden /> Filled form
                      </a>
                    )}
                    {pdf && docs && (
                      <Button size="sm" variant={done ? "ghost" : "primary"} busy={busy === doc.id} disabled={Boolean(busy) && busy !== doc.id} onClick={() => void fill(doc)}>
                        <PenLine className="size-3.5" aria-hidden /> {done ? "Fill again" : "Fill from your profile"}
                      </Button>
                    )}
                    <a href={doc.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium text-ink-2 hover:bg-panel-2 hover:text-ink pointer-coarse:h-10">
                      <ExternalLink className="size-3.5" aria-hidden /> Original
                    </a>
                  </div>
                </div>
                {errors[doc.id] && <ErrorNote>{errors[doc.id]}</ErrorNote>}
                {done && (
                  <div className="grid gap-3 text-xs sm:grid-cols-2">
                    <div>
                      <div className="mb-1 font-medium text-ink">Filled in</div>
                      <ul className="space-y-0.5 text-ink-2">
                        {done.placed.map((p, i) => (
                          <li key={i}>
                            <span className="text-ink-3">{p.what}:</span> {p.value.replace(/\n/g, ", ")}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="mb-1 font-medium text-ink">Left for you</div>
                      <ul className="list-disc space-y-0.5 pl-4 text-ink-2">
                        {done.leftForYou.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                        <li>Check every entry before you send it</li>
                      </ul>
                      {done.missing.length > 0 && (
                        <p className="mt-2 text-warn">
                          Not in your profile: {done.missing.join(", ")}.{" "}
                          <button type="button" className="underline underline-offset-2" onClick={() => setView("settings")}>
                            Add them
                          </button>
                          , then fill it again.
                        </p>
                      )}
                    </div>
                  </div>
                )}
                {previews[doc.id]?.length ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {previews[doc.id]!.map((src, i) => (
                      // eslint-disable-next-line @next/next/no-img-element -- a data: URL from the server, not an optimisable asset
                      <img key={i} src={src} alt={`Page ${i + 1} of ${doc.name}, filled`} className="w-full rounded-md border border-line bg-white" />
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </Card>
      )}
      {docs && forms.some((f) => isPdf(f.name)) && <Note>Kontract places your name, UEI, CAGE code, address, phone and the signer and date. It never signs and never adds prices.</Note>}
    </Section>
  );
}
