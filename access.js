// Password sign-in for the published site. The copy on your own computer doesn't use it.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "session";
const DAYS = 30;
const MIN_PASSWORD_LENGTH = 12;
const MAX_TRIES = 10; // wrong passwords per visitor address
const TRY_WINDOW = 15 * 60 * 1000;

const same = (a, b) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export function createAccess(password = "") {
  // Without a long enough password nobody gets in, rather than everybody.
  const configured = password.length >= MIN_PASSWORD_LENGTH;
  // Signing with the password means that changing it signs everyone out.
  const sign = (expires) => createHmac("sha256", `session:${password}`).update(String(expires)).digest("base64url");
  const failures = new Map(); // visitor address -> { count, until }

  function isSignedIn(req) {
    if (!configured) return false;
    const value = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const [expires, signature = ""] = value.split(".");
    return Number(expires) > Date.now() && same(signature, sign(expires));
  }

  return {
    configured,
    isSignedIn,
    require(req, res, next) {
      if (isSignedIn(req)) return next();
      res.status(401).json({ error: "Enter the password to search." });
    },
    signIn(req, res) {
      const now = Date.now();
      // Vercel sets this header itself, so visitors can't fake it.
      const visitor = String(req.headers["x-real-ip"] ?? req.socket?.remoteAddress);
      for (const [key, { until }] of failures) if (until < now) failures.delete(key);
      const tries = failures.get(visitor) ?? { count: 0, until: now + TRY_WINDOW };
      if (tries.count >= MAX_TRIES) {
        return res.status(429).json({ error: "Too many wrong passwords. Try again in 15 minutes." });
      }
      const attempt = req.body?.password;
      if (!configured || typeof attempt !== "string" || !same(attempt, password)) {
        failures.set(visitor, { ...tries, count: tries.count + 1 });
        return res.status(401).json({ error: "That password isn't right." });
      }
      failures.delete(visitor);
      const expires = now + DAYS * 24 * 60 * 60 * 1000;
      res.cookie(COOKIE, `${expires}.${sign(expires)}`, {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        maxAge: expires - now,
      });
      res.json({ ok: true });
    },
  };
}
