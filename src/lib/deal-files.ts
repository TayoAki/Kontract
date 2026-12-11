import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataPath } from "./data-dir";

// Files made for a bid (filled forms, the proposal PDF), kept on the server so
// a submission package can be put together from them. Folder and file names
// are hashes of the user, bid and key, so nothing a browser sends becomes a path.

const h = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);
const dirOf = (userId: string, dealId: string) => dataPath(path.join("bid-files", h(userId), h(dealId)));

export async function saveDealFile(userId: string, dealId: string, key: string, bytes: Uint8Array): Promise<void> {
  const dir = dirOf(userId, dealId);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${h(key)}.pdf`);
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, bytes);
  await rename(tmp, file);
}

export async function readDealFile(userId: string, dealId: string, key: string): Promise<Buffer | null> {
  try {
    return await readFile(path.join(dirOf(userId, dealId), `${h(key)}.pdf`));
  } catch {
    return null;
  }
}

/** The key a filled form is kept under. */
export const formKey = (docId: string) => `form:${docId}`;
export const PROPOSAL_KEY = "proposal";
