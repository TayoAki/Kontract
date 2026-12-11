import { formKey, readDealFile } from "@/lib/deal-files";
import { fail, withUser } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Download a filled form: ?deal=&doc=&name= (name only sets the file name). */
export const GET = withUser(async (req, user) => {
  const p = new URL(req.url).searchParams;
  const deal = p.get("deal");
  const doc = p.get("doc");
  if (!deal || !doc) return fail("Which form?");
  const bytes = await readDealFile(user.id, deal, formKey(doc));
  if (!bytes) return fail("Fill this form first.", 404);
  const base = (p.get("name") ?? "form").replace(/\.pdf$/i, "").replace(/[^A-Za-z0-9._ ()-]+/g, " ").trim().slice(0, 80) || "form";
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${base} (filled).pdf"`, "Cache-Control": "no-store" },
  });
});
