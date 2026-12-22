import { paymentForm } from "@/lib/autopay";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Auto-submitting form that hands the parent over to the Autopay payment page. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const form = /^[a-z0-9]{20,40}$/.test(id) ? await paymentForm(id).catch(() => null) : null;
  if (!form) return new Response("Ta płatność jest już zakończona lub nie istnieje.", { status: 410, headers: { "content-type": "text/plain; charset=utf-8" } });
  const inputs = form.fields.map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const html = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Przekierowanie do płatności</title>
<style>body{font-family:system-ui,sans-serif;background:#f7f5ef;color:#0b3d2e;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:16px}button{font:inherit;font-weight:600;background:#0b3d2e;color:#fff;border:0;border-radius:10px;padding:12px 22px;cursor:pointer}</style></head>
<body><form id="f" method="post" action="${esc(form.action)}">${inputs}<p>Przekierowujemy do bezpiecznej płatności Autopay…</p><noscript><p>Kliknij, aby przejść dalej.</p></noscript><button type="submit">Przejdź do płatności</button></form>
<script>document.getElementById("f").submit()</script></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
