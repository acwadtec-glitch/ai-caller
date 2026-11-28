import express from "express";
import twilio from "twilio";
import Anthropic from "@anthropic-ai/sdk";
import page from "./page.js";
import voicePage from "./voicepage.js";

const {
  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER,
  ANTHROPIC_API_KEY, APP_PASSWORD,
  ALLOWED_NUMBERS = "", CLAUDE_MODEL = "claude-haiku-5-5",
  VOICE = "Google.ar-XA-Wavenet-B", PORT = 3000,
} = process.env;

const allowed = ALLOWED_NUMBERS.split(",").map((s) => s.trim()).filter(Boolean);
const SYSTEM = `إنت مساعد صوتي ذكي بتتكلم مع المستخدم في مكالمة تليفون.
- اتكلم بالعامية المصرية بشكل ودود وطبيعي.
- ردودك قصيرة جدًا (جملة أو اتنين) لأن الكلام بيتنطق في تليفون.
- من غير ماركداون ولا رموز ولا إيموجي ولا قوائم.
- لو المستخدم قال إنه عايز يقفل أو سلام، رد بتحية قصيرة وضيف [END] في آخر الرد.`;

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.get("/", (req, res) => res.type("html").send(voicePage));
app.get("/phone", (req, res) => res.type("html").send(page));

app.post("/api/chat", async (req, res) => {
  const { password, messages } = req.body;
  if (!APP_PASSWORD || password !== APP_PASSWORD) return res.status(401).json({ error: "الباسورد غلط" });
  if (!ANTHROPIC_API_KEY) return res.status(500).json({ error: "مفتاح Anthropic مش متضبط على السيرفر" });
  const msgs = (Array.isArray(messages) ? messages : []).filter((m) => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string").slice(-12);
  if (!msgs.length || msgs[0].role !== "user") return res.status(400).json({ error: "رسالة غير صالحة" });
  try {
    const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    const r = await anthropic.messages.create({ model: CLAUDE_MODEL, max_tokens: 300, system: SYSTEM, messages: msgs });
    res.json({ reply: r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim() });
  } catch (e) { console.error(e.message); res.status(500).json({ error: "حصلت مشكلة في الاتصال بالذكاء الاصطناعي" }); }
});

const sayOpts = { voice: VOICE, language: "ar-XA" };
const baseUrl = (req) => `https://${req.get("x-forwarded-host") || req.get("host")}`;

// السياق بيتشال في الـ URL (stateless) — آخر كام دور بس عشان حد الطول
const encodeHist = (h) => {
  let list = h.slice(-8);
  let s = Buffer.from(JSON.stringify(list)).toString("base64url");
  while (s.length > 1800 && list.length > 2) {
    list = list.slice(2);
    s = Buffer.from(JSON.stringify(list)).toString("base64url");
  }
  return s;
};
const decodeHist = (s) => {
  try { const a = JSON.parse(Buffer.from(String(s || ""), "base64url").toString()); return Array.isArray(a) ? a : []; }
  catch { return []; }
};
const gather = (vr, base, hist, miss = 0) =>
  vr.gather({
    input: "speech", language: "ar-EG", speechTimeout: "auto", method: "POST", actionOnEmptyResult: true,
    action: `${base}/respond?h=${encodeHist(hist)}&m=${miss}`,
  });

const verifyTwilio = (req, res, next) => {
  const sig = req.get("X-Twilio-Signature") || "";
  const ok = twilio.validateRequest(TWILIO_AUTH_TOKEN, sig, `${baseUrl(req)}${req.originalUrl}`, req.body);
  return ok ? next() : res.status(403).send("Forbidden");
};

app.post("/api/call", async (req, res) => {
  const { to, password } = req.body;
  if (!APP_PASSWORD || password !== APP_PASSWORD) return res.status(401).json({ error: "الباسورد غلط" });
  const number = String(to || "").replace(/\s|-/g, "");
  if (!/^\+\d{8,15}$/.test(number)) return res.status(400).json({ error: "اكتب الرقم بالصيغة الدولية، مثال: +201062003745" });
  if (allowed.length && !allowed.includes(number)) return res.status(403).json({ error: "الرقم ده مش في القايمة المسموحة" });
  try {
    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    const call = await client.calls.create({ to: number, from: TWILIO_PHONE_NUMBER, url: `${baseUrl(req)}/voice`, method: "POST" });
    res.json({ ok: true, sid: call.sid });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/voice", verifyTwilio, (req, res) => {
  const vr = new twilio.twiml.VoiceResponse();
  gather(vr, baseUrl(req), []).say(sayOpts, "أهلاً! أنا مساعدك الذكي. اتفضل، أقدر أساعدك في إيه؟");
  vr.say(sayOpts, "مسمعتش حاجة. هقفل دلوقتي، سلام.");
  res.type("text/xml").send(vr.toString());
});

app.post("/respond", verifyTwilio, async (req, res) => {
  const vr = new twilio.twiml.VoiceResponse();
  const base = baseUrl(req);
  const heard = (req.body.SpeechResult || "").trim();
  const history = decodeHist(req.query.h);
  const misses = Number(req.query.m) || 0;

  if (!heard) {
    if (misses >= 1) { vr.say(sayOpts, "تمام، هقفل دلوقتي. سلام."); vr.hangup(); }
    else gather(vr, base, history, misses + 1).say(sayOpts, "معلش، مسمعتكش. ممكن تعيد؟");
    return res.type("text/xml").send(vr.toString());
  }

  history.push({ role: "user", content: heard });
  let reply = "حصلت مشكلة صغيرة، ممكن تعيد تاني؟";
  try {
    const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    const msgs = history[0]?.role === "user" ? history : history.slice(1);
    const r = await anthropic.messages.create({ model: CLAUDE_MODEL, max_tokens: 300, system: SYSTEM, messages: msgs });
    reply = r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim() || reply;
  } catch (e) { console.error(e.message); history.pop(); }

  const end = reply.includes("[END]");
  reply = reply.replace("[END]", "").trim();
  if (end) { vr.say(sayOpts, reply); vr.hangup(); }
  else { history.push({ role: "assistant", content: reply }); gather(vr, base, history).say(sayOpts, reply); vr.say(sayOpts, "لسه معايا؟ سلام."); }
  res.type("text/xml").send(vr.toString());
});

if (!process.env.VERCEL) app.listen(PORT, () => console.log(`Running on :${PORT}`));
export default app;
