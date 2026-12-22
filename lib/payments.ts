import "server-only";
import { autopayEnabled } from "./autopay";
import { stripeEnabled } from "./stripe";

/** Online payment provider in use. Autopay replaces Stripe as soon as its keys are set. */
export function onlineProvider(): "autopay" | "stripe" | null {
  if (autopayEnabled()) return "autopay";
  if (stripeEnabled()) return "stripe";
  return null;
}
