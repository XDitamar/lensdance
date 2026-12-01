/**
 * @jest-environment node
 */
// The Telegram alert for a new sign-up: what the browser sends (lib/notify.js)
// and the message the server builds from it (api/notify-registration.js).
jest.mock("../firebase", () => ({ auth: { currentUser: { getIdToken: async () => "token" } } }));

const handler = require("../../api/notify-registration");
const { notifyNewRegistration } = require("./notify");

const TODAY = {
  rider: "דנה", competition: "גביע", horse: "ברק", classEntry: "מקצה 3 + 12", day: "יום שישי",
  packages: ["תמונות — 60 ₪ לאדם"], contact: "050", prizeCode: "",
};

let sent;
beforeEach(() => {
  sent = [];
  process.env.TELEGRAM_BOT_TOKEN = "bot";
  process.env.TELEGRAM_CHAT_ID = "1";
  global.fetch = jest.fn(async (url, options) => {
    sent.push({ url, body: JSON.parse(options.body) });
    return { ok: true, status: 200, json: async () => (String(url).includes("identitytoolkit") ? { users: [{}] } : { ok: true }) };
  });
});

async function messageFor(body) {
  const res = { status: () => res, json: () => res };
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, body }, res);
  return sent.find((s) => String(s.url).includes("sendMessage")).body.text;
}

test("a normal sign-up produces today's message, to the character", async () => {
  expect(await messageFor(TODAY)).toBe([
    "🐴 <b>הרשמה חדשה</b>",
    "דנה — גביע",
    "<blockquote expandable>🐎 ברק",
    "🏁 מקצה 3 + 12",
    "📅 יום שישי",
    "📦 תמונות — 60 ₪ לאדם",
    "📱 050</blockquote>",
    '<a href="https://www.lens-dance.com/admin/registrations">פתיחת רשימת ההרשמות</a>',
  ].join("\n"));
});

test("Grand Prix, second photographer and the money are added, escaped", async () => {
  const text = await messageFor({
    ...TODAY,
    grandPrix: ["יום שישי · <גראנד> · סיבוב שני", "יום שבת · 1.25"],
    secondShooter: true,
    total: "סה״כ 510 ₪ · מקדמה 204 ₪",
  });
  expect(text).toContain("🏆 יום שישי · &lt;גראנד&gt; · סיבוב שני\n🏆 יום שבת · 1.25");
  expect(text).toContain("📸 <b>שני צלמים (שתי זוויות)</b>");
  expect(text).toContain("💰 סה״כ 510 ₪ · מקדמה 204 ₪");
});

test("a long second-photographer package keeps its price", async () => {
  const label = "יום שישי, 1 במאי: סרטון קצר ותמונות בחבילה מורחבת — 370 ₪";
  expect(await messageFor({ ...TODAY, packages: [label], secondShooter: true })).toContain(label);
  sent = [];
  expect(await messageFor({ ...TODAY, packages: [label] })).not.toContain(label); // as today: cut at 40
});

test("two photographers on some days: one line per day, escaped", async () => {
  const text = await messageFor({ ...TODAY, secondShooter: true, secondShooterDays: ["יום שישי", "<שבת>"] });
  expect(text).toContain(
    "📸 <b>שני צלמים (שתי זוויות)</b> · יום שישי\n📸 <b>שני צלמים (שתי זוויות)</b> · &lt;שבת&gt;");
});

test("days without the two photographers flag say nothing", async () => {
  const plain = await messageFor(TODAY);
  sent = [];
  expect(await messageFor({ ...TODAY, secondShooterDays: ["יום שישי"] })).toBe(plain);
});

test("junk in the new fields is ignored", async () => {
  const plain = await messageFor(TODAY);
  sent = [];
  expect(await messageFor({ ...TODAY, grandPrix: "x", secondShooter: "yes", total: 5 })).toBe(plain);
});

test("the browser sends nothing new for a normal sign-up", async () => {
  await notifyNewRegistration(TODAY);
  expect(sent[0].body).toEqual(TODAY);
});

test("the browser passes the new details on when there are any", async () => {
  const extra = { grandPrix: ["x"], secondShooter: true, secondShooterDays: ["d"], total: "y" };
  await notifyNewRegistration({ ...TODAY, ...extra });
  expect(sent[0].body).toEqual({ ...TODAY, ...extra });
});
