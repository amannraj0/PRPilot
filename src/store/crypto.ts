/** AES-256-GCM for secrets at rest (the App's private key and webhook secret). */
import crypto from "node:crypto";

function key(secret = process.env.PRPILOT_SECRET): Buffer {
  if (!secret || secret.length < 16) throw new Error("PRPILOT_SECRET must be set (at least 16 characters) to store GitHub App credentials");
  return crypto.createHash("sha256").update(secret).digest();
}

export function encrypt(plain: string, secret?: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(secret), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function decrypt(token: string, secret?: string): string {
  const [v, iv, tag, data] = token.split(".");
  if (v !== "v1") throw new Error("unknown ciphertext version");
  const d = crypto.createDecipheriv("aes-256-gcm", key(secret), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}
