// Shared Claude client setup and helpers for the API routes.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.QUOTIENT_MODEL || "claude-sonnet-5-5";
export { Anthropic };

export function client() {
  return new Anthropic({ maxRetries: 2, timeout: 280_000 });
}

export async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

export function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

export function noKey(res) {
  return send(res, 503, { error: "The AI key is not configured on this deployment yet. You can still load the last recorded run." });
}

// USD cost estimate for Sonnet 5.5 ($2 in / $10 out per MTok; cache reads $0.10, writes 1.25x).
export function costUsd(u = {}) {
  const inp = (u.input_tokens || 0) * 2 + (u.cache_creation_input_tokens || 0) * 2.5 + (u.cache_read_input_tokens || 0) * 0.1;
  return Math.round(((inp + (u.output_tokens || 0) * 10) / 1e6) * 10000) / 10000;
}

export function addUsage(total, u = {}) {
  for (const k of ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"]) total[k] = (total[k] || 0) + (u[k] || 0);
  return total;
}

export function apiError(res, err) {
  const msg = err?.message || "";
  if (/credit|billing|spend|usage limit|balance/i.test(msg)) return send(res, 503, { error: "The API budget for this demo is used up." });
  if (err instanceof Anthropic.RateLimitError) return send(res, 429, { error: "Rate limited by the model API. Try again in a minute." });
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return send(res, 503, { error: "The AI key on this deployment is not valid." });
  if (err instanceof Anthropic.BadRequestError) { console.error("bad request", msg); return send(res, 500, { error: "Model request rejected: " + msg.slice(0, 300) }); }
  if (err instanceof Anthropic.APIError) { console.error("api error", err.status, msg); return send(res, 503, { error: "The model API is busy. Try again shortly." }); }
  console.error(err);
  return send(res, 500, { error: "Something went wrong on our side: " + msg.slice(0, 200) });
}
