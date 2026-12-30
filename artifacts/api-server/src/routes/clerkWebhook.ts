import express, { Router, type IRouter } from "express";
import { verifyWebhook } from "@clerk/express/webhooks";
import { sendLibertyEmail } from "../services/sendliberty";

// Clerk hands us its sign-up and password emails here so SendLiberty sends them.
// Each template needs "Delivered by Clerk" switched off in the Clerk dashboard.
const router: IRouter = Router();

router.post("/", express.raw({ type: "application/json" }), async (req, res): Promise<void> => {
  let event: Awaited<ReturnType<typeof verifyWebhook>>;
  try {
    // Reads CLERK_WEBHOOK_SIGNING_SECRET and rejects anything Clerk did not sign.
    event = await verifyWebhook(req);
  } catch {
    res.status(400).json({ error: "Invalid webhook signature" });
    return;
  }

  // Skipping templates Clerk still delivers avoids sending those twice.
  if (event.type !== "email.created" || event.data.delivered_by_clerk) {
    res.sendStatus(204);
    return;
  }

  const { to_email_address: to, subject, body, body_plain: text } = event.data;
  const status = to
    ? await sendLibertyEmail({
        fromName: "Gadget Store",
        fromEmail: null,
        to,
        subject: subject ?? "Your Gadget Store code",
        html: body ?? "",
        text: text ?? "",
      })
    : "failed";
  // A non-2xx answer makes Clerk retry.
  res.sendStatus(status === "sent" ? 204 : 502);
});

export default router;
