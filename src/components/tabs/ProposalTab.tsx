"use client";

import type { Editor } from "@tiptap/react";
import { Copy, FileDown, Files, FileText, Loader2, Printer, Send, Sparkles, Square, ThumbsDown, Trophy } from "lucide-react";
import { useCallback, useState } from "react";
import { bidTotals } from "@/lib/bid-math";
import { stageLabel } from "@/lib/deal";
import { daysUntil, formatDate, money } from "@/lib/format";
import type { Level } from "@/lib/fit-score";
import { whoFills } from "@/lib/form-fill";
import { findPlaceholders } from "@/lib/placeholders";
import type { Deal } from "@/lib/types";
import { Markdown } from "../Markdown";
import { DocEditor } from "../DocEditor";
import { flushSaves, useApp, useIsTracked, type Tab } from "../state";
import { useDraft } from "../useDraft";
import { Badge, Button, Card, Empty, ErrorNote, LevelIcon, Note, Section } from "../ui";
import { copyDoc, downloadPackage, downloadPdf, downloadWord as wordFile, printHtml, slug } from "../doc-actions";
import { downloadText } from "./SubsTab";
import { dealForms, ProposalForms } from "./ProposalForms";

interface Check {
  level: Level;
  label: string;
  detail: string;
  fix?: { label: string; tab?: Tab; settings?: boolean };
}

function useReadiness(deal: Deal): Check[] {
  const profile = useApp((s) => s.profile);
  const docs = useApp((s) => Boolean(s.status?.docs));
  const t = bidTotals(deal.pricing);
  const days = daysUntil(deal.opportunity.responseDeadline);
  const selected = deal.subs.find((s) => s.status === "selected");
  const quoted = deal.subs.some((s) => s.quote);
  const attachments = deal.opportunity.attachments?.length ?? 0;
  const amendments = (deal.opportunity.versions ?? 1) - 1;
  const blanks = findPlaceholders(deal.proposal ?? "");
  const details = deal.details?.noticeId === deal.opportunity.id ? deal.details : null;
  const forms = details?.forms ?? [];
  // Only the forms that are yours to fill: a sub's consent form or a reference's questionnaire isn't.
  const pdfForms = dealForms(deal).filter((d) => /\.pdf$/i.test(d.name) && whoFills(d.name) === "you");
  const filled = pdfForms.filter((d) => deal.filledForms?.some((f) => f.docId === d.id)).length;
  const limit = details?.pageLimit?.value ?? null;
  const missing = [
    !profile?.companyName && "company name",
    !profile?.uei && "UEI",
    !profile?.cage && "CAGE code",
    !profile?.email && "email",
  ].filter(Boolean) as string[];
  return [
    t.pricePerPeriod > 0 && t.profitPerPeriod > 0
      ? { level: "good", label: "Price is set", detail: `${money(t.priceTotal)} total, ${money(t.profitTotal)} profit` }
      : t.pricePerPeriod > 0
        ? { level: "ok", label: "Price set, but no profit", detail: "Your price doesn't cover the sub's cost plus a margin.", fix: { label: "Fix price", tab: "pricing" } }
        : { level: "bad", label: "No price yet", detail: "Add your sub's quote and put your price on top.", fix: { label: "Build price", tab: "pricing" } },
    selected
      ? { level: "good", label: "Subcontractor selected", detail: selected.name }
      : quoted
        ? { level: "ok", label: "Quote in, nobody selected", detail: "Mark the sub you're going with as Selected.", fix: { label: "Pick one", tab: "subs" } }
        : { level: "bad", label: "No subcontractor lined up", detail: "Never submit without someone who will do the work.", fix: { label: "Find subs", tab: "subs" } },
    missing.length === 0
      ? { level: "good", label: "Company info complete", detail: `UEI ${profile!.uei} · CAGE ${profile!.cage}` }
      : { level: "bad", label: "Company info missing", detail: `Add your ${missing.join(", ")}.`, fix: { label: "Edit profile", settings: true } },
    deal.subs.some((s) => s.vetting.pastPerformance) || profile?.capabilities
      ? { level: "good", label: "Past performance ready", detail: "Use your sub's similar jobs if this is your first contract." }
      : { level: "ok", label: "Past performance", detail: "Ask your sub for 2–3 similar jobs you can list.", fix: { label: "Subs", tab: "subs" } },
    days == null
      ? { level: "ok", label: "Check the deadline", detail: "No response date on the notice." }
      : days < 0
        ? { level: "bad", label: "Deadline passed", detail: formatDate(deal.opportunity.responseDeadline) }
        : { level: days >= 2 ? "good" : "ok", label: `Due ${formatDate(deal.opportunity.responseDeadline)}`, detail: days === 0 ? "Today. Submit early, portals get slow." : `${days} day${days === 1 ? "" : "s"} left. Submit a day early.` },
    ...(amendments > 0
      ? [
          {
            level: "ok" as const,
            label: `Acknowledge ${amendments} amendment${amendments === 1 ? "" : "s"}`,
            detail: "List each amendment number and date in your proposal (or sign the SF-30). Read them: they can change the scope or deadline.",
          },
        ]
      : []),
    ...(deal.proposal
      ? [
          blanks.length
            ? { level: "bad" as const, label: `${blanks.length} blank${blanks.length === 1 ? "" : "s"} left in the proposal`, detail: `${blanks.slice(0, 4).join(", ")}${blanks.length > 4 ? "…" : ""}. They're highlighted below.` }
            : { level: "good" as const, label: "No blanks left", detail: "Every [placeholder] is filled in." },
        ]
      : []),
    ...(limit
      ? [
          deal.proposalPages == null
            ? { level: "ok" as const, label: `Page limit: ${limit}`, detail: `"${details!.pageLimit!.quote}" Make the PDF to count your pages.` }
            : deal.proposalPages > limit
              ? { level: "bad" as const, label: `${deal.proposalPages} pages, over the ${limit}-page limit`, detail: `"${details!.pageLimit!.quote}" Cut it down before you send it.` }
              : { level: "good" as const, label: `${deal.proposalPages} of ${limit} pages`, detail: "Within the page limit." },
        ]
      : []),
    ...(docs && pdfForms.length
      ? [
          filled === pdfForms.length
            ? { level: "good" as const, label: `${filled} form${filled === 1 ? "" : "s"} filled`, detail: "Sign each one and add your prices where it asks." }
            : { level: "ok" as const, label: `${filled} of ${pdfForms.length} forms filled`, detail: "Fill the rest from your profile below." },
        ]
      : []),
    {
      level: "ok",
      label: docs && pdfForms.length ? "Follow the submission instructions" : forms.length ? `Fill in ${forms.length} form${forms.length === 1 ? "" : "s"}` : "Follow the instructions",
      detail: docs && pdfForms.length
        ? "Check the notice for how to submit (email or portal) and how to name the files."
        : forms.length
        ? `${forms.slice(0, 4).join(", ")}${forms.length > 4 ? "…" : ""}. Check the notice for page limits and how to submit.`
        : `Check ${attachments ? `all ${attachments} attachment${attachments === 1 ? "" : "s"}` : "the notice"} for required forms, page limits and how to submit (email or portal).`,
    },
  ];
}

export function ProposalTab({ deal }: { deal: Deal }) {
  const updateDeal = useApp((s) => s.updateDeal);
  const setTab = useApp((s) => s.setTab);
  const setView = useApp((s) => s.setView);
  const say = useApp((s) => s.say);
  const claude = useApp((s) => Boolean(s.status?.claude));
  const draft = useDraft();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [exporting, setExporting] = useState(false);
  const [making, setMaking] = useState<"pdf" | "package" | null>(null);
  const docs = useApp((s) => Boolean(s.status?.docs));
  const track = useApp((s) => s.track);
  const tracked = useIsTracked(deal.id);
  const checks = useReadiness(deal);
  const onReady = useCallback((e: Editor | null) => setEditor(e), []);
  const save = useCallback((md: string) => updateDeal(deal.id, (d) => ({ ...d, proposal: md })), [deal.id, updateDeal]);

  async function downloadWord() {
    if (!editor) return;
    setExporting(true);
    try {
      await wordFile(editor, `proposal-${slug(deal.opportunity.title)}.docx`, deal.opportunity.title);
    } catch (err) {
      say(`Couldn't make the Word file: ${(err as Error).message}`);
    } finally {
      setExporting(false);
    }
  }
  // A real PDF from the docs service (page numbers, a header, the page count for the limit check); printing otherwise.
  async function makePdf() {
    if (!editor) return;
    if (!docs) {
      if (!printHtml(editor.getHTML(), deal.opportunity.title)) say("Allow pop-ups to print or save as PDF.");
      return;
    }
    setMaking("pdf");
    try {
      if (!tracked) track(deal.id);
      await flushSaves();
      const pages = await downloadPdf(editor, deal.id, "proposal", `proposal-${slug(deal.opportunity.title)}.pdf`);
      if (pages) updateDeal(deal.id, (d) => ({ ...d, proposalPages: pages }));
    } catch (err) {
      say(`Couldn't make the PDF: ${(err as Error).message}`);
    } finally {
      setMaking(null);
    }
  }

  async function makePackage() {
    if (!editor) return;
    setMaking("package");
    try {
      if (!tracked) track(deal.id);
      await flushSaves();
      const formIds = dealForms(deal)
        .filter((d) => deal.filledForms?.some((f) => f.docId === d.id))
        .map((d) => d.id);
      const out = await downloadPackage(editor, deal.id, formIds, `submission-${slug(deal.opportunity.title)}.pdf`);
      if (out.proposalPages) updateDeal(deal.id, (d) => ({ ...d, proposalPages: out.proposalPages }));
      say(out.forms ? `Downloaded: the proposal and ${out.forms} filled form${out.forms === 1 ? "" : "s"} in one PDF.` : "Downloaded: the proposal. Fill the forms above to add them.");
    } catch (err) {
      say(`Couldn't put the package together: ${(err as Error).message}`);
    } finally {
      setMaking(null);
    }
  }

  const text = draft.busy ? draft.text : (deal.proposal ?? "");
  const submitted = deal.stage === "submitted" || deal.stage === "won" || deal.stage === "lost";

  async function generate() {
    const out = await draft.run("proposal", deal);
    if (out) updateDeal(deal.id, (d) => ({ ...d, proposal: out }));
  }

  return (
    <div className="space-y-10">
      <Section title="Before you submit" subtitle="A quick check so nothing gets you disqualified.">
        <Card className="divide-y divide-line">
          {checks.map((c) => (
            <div key={c.label} className="flex items-start gap-3 px-3.5 py-2.5">
              <LevelIcon level={c.level} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-ink">{c.label}</div>
                <div className="text-xs text-ink-2">{c.detail}</div>
              </div>
              {c.fix && (
                <Button size="sm" variant="ghost" onClick={() => (c.fix!.settings ? setView("settings") : setTab(c.fix!.tab!))}>
                  {c.fix.label}
                </Button>
              )}
            </div>
          ))}
        </Card>
      </Section>

      <ProposalForms deal={deal} />

      <Section
        title="Proposal"
        subtitle={claude ? "Claude drafts it from the notice, your price and your company profile. Edit before sending." : "A fill-in-the-blanks draft from your price and profile (AI drafting is off on this site). Fill in each highlighted [blank] before sending."}
        actions={
          <>
            {draft.busy ? (
              <Button size="sm" onClick={draft.stop}>
                <Square className="size-3.5" /> Stop
              </Button>
            ) : (
              <Button size="sm" variant={deal.proposal ? "secondary" : "primary"} onClick={() => void generate()}>
                <Sparkles className="size-3.5" /> {deal.proposal ? "Rewrite" : claude ? "Draft with Claude" : "Fill in a template"}
              </Button>
            )}
            {deal.proposal && !draft.busy && (
              <>
                <Button size="sm" onClick={() => void downloadWord()} busy={exporting} disabled={!editor}>
                  <FileDown className="size-3.5" /> Word
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!editor || Boolean(making)}
                  busy={making === "pdf"}
                  onClick={() => void makePdf()}
                  aria-label={docs ? "Download as PDF" : "Print or save as PDF"}
                  title={docs ? "Download as PDF, with page numbers" : "Print or save as PDF"}
                >
                  {docs ? <FileDown className="size-3.5" /> : <Printer className="size-3.5" />} PDF
                </Button>
                {docs && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!editor || Boolean(making)}
                    busy={making === "package"}
                    onClick={() => void makePackage()}
                    aria-label="Download the submission package"
                    title="One PDF: the proposal, then the filled forms"
                  >
                    <Files className="size-3.5" /> Package
                  </Button>
                )}
                <Button size="sm" variant="ghost" disabled={!editor} onClick={() => editor && void copyDoc(editor).then((ok) => say(ok ? "Copied with formatting" : "Couldn't copy. Select the text and copy it instead."))} aria-label="Copy proposal" title="Copy (pastes formatted into email or Word)">
                  <Copy className="size-3.5" /> Copy
                </Button>
                <Button size="sm" variant="ghost" onClick={() => downloadText(`proposal-${slug(deal.opportunity.title)}.md`, deal.proposal!)} aria-label="Download as Markdown" title="Download as Markdown (.md)">
                  <FileText className="size-3.5" /> .md
                </Button>
              </>
            )}
          </>
        }
      >
        {draft.error && <ErrorNote>{draft.error}</ErrorNote>}
        {!text && !draft.busy ? (
          <Empty title="No proposal yet">Set your price and pick a subcontractor first, then draft the proposal here.</Empty>
        ) : !draft.busy ? (
          <DocEditor markdown={deal.proposal ?? ""} onChange={save} onReady={onReady} label="Proposal" />
        ) : (
          <div className="rounded-xl border border-line bg-panel px-6 py-6 text-[13.5px] text-ink shadow-xs sm:px-10 sm:py-8">
            {draft.busy && !text && (
              <div className="flex items-center gap-2 text-ink-3">
                <Loader2 className="size-4 animate-spin" /> Drafting… this can take a minute.
              </div>
            )}
            <Markdown source={text} />
          </div>
        )}
        {deal.proposal && !draft.busy && <Note>
            Edit it right here. Read it start to finish and replace every highlighted [placeholder] before you send it.{" "}
            {docs ? "Word downloads a .docx, PDF a numbered PDF, and Package one PDF with the filled forms after it." : "Word downloads a .docx; the printer icon saves a PDF."}
          </Note>}
      </Section>

      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex-1">
          <div className="text-sm font-semibold text-ink">
            {submitted ? "Submitted" : "Ready to send?"} {submitted && <Badge tone={deal.stage === "won" ? "good" : deal.stage === "lost" ? "bad" : "accent"}>{stageLabel(deal.stage)}</Badge>}
          </div>
          <div className="text-xs text-ink-2">
            {submitted
              ? deal.submittedAt
                ? `Sent ${formatDate(deal.submittedAt)}. Record the result when you hear back.`
                : "Record the result when you hear back."
              : "Submit the way the notice says (usually email to the contracting officer or a portal), then mark it here."}
          </div>
        </div>
        {submitted ? (
          <div className="flex gap-2">
            <Button size="sm" variant={deal.stage === "won" ? "primary" : "secondary"} onClick={() => updateDeal(deal.id, (d) => ({ ...d, stage: "won" }))}>
              <Trophy className="size-3.5" /> Won
            </Button>
            <Button size="sm" variant={deal.stage === "lost" ? "danger" : "secondary"} onClick={() => updateDeal(deal.id, (d) => ({ ...d, stage: "lost" }))}>
              <ThumbsDown className="size-3.5" /> Lost
            </Button>
          </div>
        ) : (
          <Button
            variant="primary"
            onClick={() => {
              const open = checks.filter((c) => c.level === "bad").map((c) => `• ${c.label}`);
              if (open.length && !window.confirm(`These aren't done yet:\n${open.join("\n")}\n\nMark it submitted anyway?`)) return;
              updateDeal(deal.id, (d) => ({ ...d, stage: "submitted", submittedAt: new Date().toISOString() }));
            }}
          >
            <Send className="size-4" /> Mark as submitted
          </Button>
        )}
      </Card>
    </div>
  );
}
