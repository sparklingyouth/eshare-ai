import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function aiVisitor(request: Request, secret: string, secure: boolean) {
  const name = secure ? "__Host-eshare_ai" : "eshare_ai";
  const sign = (id: string) => createHmac("sha256", secret).update("eshare-ai-visitor:" + id).digest("base64url");
  const cookie = request.headers.get("cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(name + "="))?.slice(name.length + 1);
  if (cookie) {
    const match = /^([A-Za-z0-9_-]{24})\.([A-Za-z0-9_-]{43})$/u.exec(cookie);
    if (match && timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(match[1])))) return { id: match[1] };
  }
  const id = randomBytes(18).toString("base64url");
  return {
    id,
    cookie: `${name}=${id}.${sign(id)}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  };
}
