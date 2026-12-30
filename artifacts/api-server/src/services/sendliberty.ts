export type EmailNotificationStatus = "sent" | "not_configured" | "failed";

type SendLibertyEmailInput = {
  fromName: string;
  fromEmail: string | null;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
};

const SENDLIBERTY_ENDPOINT = "https://sendliberty.com/api/send";

export function isSendLibertyConfigured(): boolean {
  return Boolean(process.env.SENDLIBERTY_API_KEY?.trim());
}

export async function sendLibertyEmail(
  input: SendLibertyEmailInput,
): Promise<EmailNotificationStatus> {
  const apiKey = process.env.SENDLIBERTY_API_KEY?.trim();
  if (!apiKey) return "not_configured";

  const fromName = input.fromName.replace(/[\r\n"<>]/g, "").trim() || "Gadget Store";
  const fromEmail = input.fromEmail?.trim().toLowerCase();
  const subject = input.subject.replace(/[\r\n]/g, " ").trim().slice(0, 180);

  try {
    const response = await fetch(SENDLIBERTY_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        // Without a saved sender, SendLiberty uses the Gmail account tied to the API key.
        ...(fromEmail ? { from: `"${fromName}" <${fromEmail}>` } : {}),
        to: input.to,
        subject,
        html: input.html,
        text: input.text,
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!response.ok) {
      console.warn("SendLiberty rejected an email request", { status: response.status });
      return "failed";
    }
    return "sent";
  } catch {
    console.warn("SendLiberty email request failed before delivery confirmation");
    return "failed";
  }
}

export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;",
    };
    return entities[character] ?? character;
  });
}
