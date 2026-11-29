function decodeHtmlEntities(value) {
  const text = String(value || "").replace(/&nbsp;/gi, " ");
  if (typeof document === "undefined") {
    return text
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");
  }

  const textarea = document.createElement("textarea");
  textarea.innerHTML = text;
  return textarea.value;
}

function htmlToReadableText(html) {
  return decodeHtmlEntities(html)
    .replace(/<\s*(script|style|head|title)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*\/\s*(p|div|li|tr|h[1-6]|blockquote)\s*>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ");
}

function normalizeEmailText(value) {
  return decodeHtmlEntities(value)
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
    .join("\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function restoreOutlookLineBreaks(text) {
  return normalizeEmailText(text)
    .replace(/\s+(From:\s)/gi, "\n\n$1")
    .replace(/\s+(Sent:\s)/gi, "\n$1")
    .replace(/\s+(To:\s)/gi, "\n$1")
    .replace(/\s+(Cc:\s)/gi, "\n$1")
    .replace(/\s+(Subject:\s)/gi, "\n$1")
    .replace(/\s+(Original Message)/gi, "\n\n$1")
    .replace(/\s+(This email originated from outside (?:of )?the organization\.)/gi, "\n$1")
    .replace(/>\s+(Sent:|To:|Cc:|Subject:)/gi, ">\n$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function removeOutlookSecurityWarning(text) {
  return text
    .split("\n")
    .filter((line) => !/this email originated from outside (of )?the organization/i.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitQuotedThread(text) {
  const normalized = restoreOutlookLineBreaks(text);
  const outlookHeaderBlock = /(?:^|\n)(?=From:\s.+\n(?:Sent|To|Cc|Subject):)/i;
  const markers = [
    outlookHeaderBlock,
    /(?:^|\n)-{2,}\s*Original Message\s*-{2,}/i,
    /(?:^|\n)From:\s.+(?:\nSent:\s.+)?(?:\nTo:\s.+)?(?:\nSubject:\s.+)?/i,
    /(?:^|\n)On .+ wrote:/i,
    /(?:^|\n)_{5,}/
  ];
  const indexes = markers
    .map((marker) => {
      const match = normalized.match(marker);
      return match?.index ?? -1;
    })
    .filter((index) => index > 20);
  const splitIndex = indexes.length ? Math.min(...indexes) : -1;

  if (splitIndex === -1) {
    return { latestMessage: removeOutlookSecurityWarning(normalized), previousThread: "" };
  }

  const latestMessage = removeOutlookSecurityWarning(normalized.slice(0, splitIndex));
  const previousThread = removeOutlookSecurityWarning(normalized.slice(splitIndex));

  return {
    latestMessage: latestMessage || normalized.slice(0, splitIndex).trim(),
    previousThread
  };
}

function structureLatestEmailText(text) {
  return normalizeEmailText(text)
    .replace(/\s+,/g, ",")
    .replace(/\bp ay-as-you-go\b/gi, "pay-as-you-go")
    .replace(/(Dear [^\n,]+,?)\s+/i, "$1\n\n")
    .replace(/\s+(Please clarify:)/i, "\n\n$1")
    .replace(/\s+(Regarding\b)/i, "\n\n$1")
    .replace(/\s+(Regards,?\s*)/i, "\n\n$1\n")
    .replace(/\s+(Mahmoud Bani-Hani|Abdelrahman Mohamed|CogneraX AI|Sales Manager|Chief Executive Officer|KSA:|\+966|\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b|https?:\/\/\S+|Your transformation journey should be seamless\.)/gi, "\n$1")
    .replace(/(We are here to make it happen!)/gi, "\n$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function emailParagraphs(text) {
  return structureLatestEmailText(text)
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

function emailThreadSections(text) {
  const normalized = restoreOutlookLineBreaks(text);
  if (!normalized) return [];

  return normalized
    .split(/(?=\n?From:\s)/i)
    .map((section) => normalizeEmailText(section))
    .filter(Boolean)
    .map((section) => ({
      id: `thread-${section.slice(0, 48)}`,
      paragraphs: emailParagraphs(section)
    }))
    .filter((section) => section.paragraphs.length);
}

export function cleanEmailBody(htmlOrText) {
  const rawValue = typeof htmlOrText === "object" && htmlOrText !== null
    ? htmlOrText.content || htmlOrText.body || htmlOrText.bodyPreview || ""
    : htmlOrText;
  const raw = String(rawValue || "");
  const contentType = typeof htmlOrText === "object" && htmlOrText !== null
    ? String(htmlOrText.contentType || "").toLowerCase()
    : "";
  const looksLikeHtml = contentType === "html" || /<\/?[a-z][\s\S]*>/i.test(raw);
  const readable = restoreOutlookLineBreaks(looksLikeHtml ? htmlToReadableText(raw) : raw);
  const { latestMessage, previousThread } = splitQuotedThread(readable);
  const body = structureLatestEmailText(latestMessage || readable);

  return {
    body,
    latestMessage: body,
    previousThread,
    latestParagraphs: emailParagraphs(body),
    previousParagraphs: emailParagraphs(previousThread),
    previousSections: emailThreadSections(previousThread),
    hasPreviousThread: Boolean(previousThread)
  };
}

export function buildEmailReply(email) {
  return `Dear ${email.sender},\n\nThank you for your message regarding ${email.clientName}.\n\nWe have reviewed your note about "${email.subject}" and linked it to ${email.linkedProject}. Please proceed with the next available supporting information, and we will update the engagement file and follow up if anything else is required.\n\nFor timing, we will keep this item open until the requested documents or confirmations are received and reviewed.\n\nBest regards,\nKozman & Co.`;
}
