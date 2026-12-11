import { fillForm, formFailure } from "@/lib/forms";
import { fail, json, readBody, withUser } from "@/lib/http";
import { getDeal, getProfile } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** Fill one of a tracked bid's agency forms from the company profile. Body: { dealId, docId, date?: "YYYY-MM-DD" (the user's today) }. */
export const POST = withUser(async (req, user) => {
  const body = await readBody<{ dealId?: string; docId?: string; date?: string }>(req);
  if (!body?.dealId || !body.docId) return fail("Which bid and which form?");
  const deal = await getDeal(user.id, body.dealId);
  if (!deal) return fail("Track this bid first, then fill its forms.", 404);
  // The date signed is the user's today, not the server's.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(body.date ?? "");
  const now = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : new Date();
  try {
    return json(await fillForm(user.id, deal, body.docId, await getProfile(user.id), now));
  } catch (err) {
    const e = formFailure(err);
    return fail(e.message, e.status);
  }
});
