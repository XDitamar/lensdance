import React, { useState, useEffect } from "react";
import { doc, getDoc, setDoc, addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db, auth } from "../firebase";
import { Link } from "react-router-dom";
import { useAuthState } from "react-firebase-hooks/auth";
import { useTranslation } from "react-i18next";
import { useGeoPrice } from "../hooks/useGeoPrice";
import { ADMIN_EMAIL } from "../constants";
import {
  PRIORITY_FULL,
  PRIORITY_PACKAGE_ID,
  claimPrioritySlot,
  watchPrioritySlots,
} from "../lib/priority";
import {
  competitionDays,
  competitionLabel,
  fetchCompetitions,
  fetchMyRegistrations,
  formatRange,
  visibleCompetitions,
} from "../lib/competitions";
import { detectCountry } from "../hooks/useGeoPrice";
import { notifyNewRegistration } from "../lib/notify";
import PrizeCodeApply from "../components/PrizeCodeApply";
import ReferralApply from "../components/ReferralApply";
import { clearRef } from "../lib/referral";
import { getWhatsAppInternational } from "../config/contact";
import { PRIZE_WHEEL } from "../config/features";
import { PRIZE_WHEEL_UNTIL, dmy, wheelOpen } from "../config/prizes";
import { SECOND_SHOOTER_PACKAGE_IDS, SECOND_SHOOTER_SCOPE, formatMoney } from "../config/pricing";
import {
  REGULAR_PACKAGE_IDS, buildOrder, featuresFor, packagePrice, priorityAmount, registrationFields,
} from "../lib/signupOrder";
import GrandPrixFields from "../components/GrandPrixFields";
import SignupSummary from "../components/SignupSummary";
import "../components/SignupExtras.css";

// The packages come from useGeoPrice: amounts/currency per the visitor's
// country (src/config/pricing.js), wording per their language
// (src/locales/*.json → "pricing.packages"). The ids — photos / video / short —
// are a data contract with AdminRegistrationsPage; never rename them.

// The terms live in src/locales/*.json ("competition.terms"). Hebrew is the
// binding version; the English one is a convenience translation and says so.

/* Fallback days, used only when there are no competition records yet.
   Once Alina creates a competition the options come from its date range
   instead — see competitionDays() in src/lib/competitions.js. A show's days
   change with every event, so hardcoding three names was right by coincidence
   at best. The stored value stays the Hebrew day name here, because that is
   what every registration made before this change already contains. */
/* Each regular package's short name is its price card's title. */
const CARD_OF = {
  photos: "perEntry",
  extended: "extendedEntry",
  video: "videoPackage",
  short: "shortVideo",
  obstacle: "obstacleVideo",
};

/* The regular packages whose contents each two-photographer package has. The
   extra-horse and extra-photo prices on those lists apply to it as well. */
const SHOOTER_CONTENTS = {
  photos: ["photos"],
  extended: ["extended"],
  short_extended: ["short", "extended"],
  video: ["video"],
};

/** Only the entries of a { day: packageId } map whose package is on `list`. */
const onList = (dayPackages, list) =>
  Object.fromEntries(Object.entries(dayPackages).filter(([, id]) => list.includes(id)));

const FALLBACK_DAYS = [
  { value: "חמישי", key: "thursday" },
  { value: "שישי",  key: "friday" },
  { value: "רביעי", key: "wednesday" },
];

export default function CompetitionPage() {
  const { t, i18n } = useTranslation();
  const [user, authLoading] = useAuthState(auth);
  const isAdmin = user?.email === ADMIN_EMAIL;
  const { prices } = useGeoPrice();
  // Priority is not a package you tick alongside the others — it is capped per
  // competition, so it gets its own field below with a live count of what is
  // left. Everything else stays a plain checkbox list.
  const packages = prices.packages.filter((pkg) => pkg.id !== PRIORITY_PACKAGE_ID);
  const priorityPackage = prices.packages.find((pkg) => pkg.id === PRIORITY_PACKAGE_ID);

  // Competition title state
  const [title, setTitle] = useState("…");
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  // Terms state
  const [termsRead, setTermsRead] = useState(false);
  const [termsApproved, setTermsApproved] = useState(false);
  const [showForm, setShowForm] = useState(false);

  // Form state
  const [comps, setComps] = useState([]);
  /* How many competition records exist at all, regardless of date or country.
     This distinguishes two states that look identical from `comps` alone:
     "nothing is coming up right now" — which deserves a friendly note — and
     "competitions were never set up here", where the page must keep working
     the way it did before this feature existed. null while unknown. */
  const [compsTotal, setCompsTotal] = useState(null);

  /* The competitions this rider has already signed up to, by title.
     One entry per rider per competition: a second sign-up for the same event
     is almost always somebody trying to CHANGE the first one, and since a
     registration is immutable by design that has to go through Alina. Two
     entries would instead leave her with contradictory instructions and no way
     to tell which is current.
     Signing up to a DIFFERENT competition stays open — that is a new booking,
     not a correction. */
  const [myTitles, setMyTitles] = useState(() => new Set());
  // The rider's most recent sign-up, used by the "fill in my details" button.
  const [lastReg, setLastReg] = useState(null);
  /* A prize code the customer attached to THIS order (see PrizeCodeApply). It is
     written on the registration as a HINT for Alina, who redeems it herself once
     the deposit is paid; it is never proof of anything. */
  const [appliedPrize, setAppliedPrize] = useState(null);
  // Codes already written on this customer's other orders: one prize, one order.
  const [myPrizeCodes, setMyPrizeCodes] = useState([]);
  /* The code of the friend who sent this customer here (the ?ref= link, or typed).
     A HINT written on the registration as `referredBy`: grantReferral re-checks
     everything on the server when the admin marks the deposit paid. Only a NEW
     customer can be referred, so the control waits for the list of their own
     sign-ups and stays hidden when there already is one. */
  const [referredBy, setReferredBy] = useState(null);
  const [regsLoaded, setRegsLoaded] = useState(false);

  useEffect(() => {
    if (!user?.uid) { setMyTitles(new Set()); setLastReg(null); setMyPrizeCodes([]); setRegsLoaded(false); return undefined; }
    let alive = true;
    fetchMyRegistrations(user.uid)
      .then((rows) => {
        if (!alive) return;
        setMyTitles(new Set(rows.map((r) => r.competitionTitle).filter(Boolean)));
        setLastReg(rows[0] || null); // newest first
        setMyPrizeCodes(rows.map((r) => r.prizeCode).filter(Boolean));
        setRegsLoaded(true);
      })
      .catch((e) => console.warn("Could not load my registrations:", e?.code || e));
    return () => { alive = false; };
  }, [user]);
  const [form, setForm] = useState({
    competitionId: "",
    /* Days are a LIST. A rider who competes on both days of a show wants to be
       photographed on both, and a single choice quietly made that impossible —
       they had to book twice, which the duplicate guard then refused.
       Written back to the registration as one string so the admin list, the
       archive and every existing record keep reading exactly as before; the
       list is a fact about the form, not a change to the record. */
    day: [],
    /* Which package was chosen for which day, keyed by the day's value.
       Only used when more than one day is picked; a single-day sign-up keeps
       using `packages` alone, so nothing about the common case changes. */
    dayPackages: {},
    riderName: "",
    horseName: "",
    classEntry: "",
    packages: [],
    contact: "",
    receiptWanted: "",
    publishPermission: "",
    underAge: false,
  });
  const [wantsPriority, setWantsPriority] = useState(false);
  /* Grand Prix and second photographer, for competitions that switch them on.
     Kept apart from `form`, which is written to the registration as it is. What
     is actually priced and stored is decided by buildOrder(). */
  const [choices, setChoices] = useState({}); // by day: grandPrix, grandPrixClass, secondRound, secondShooter
  const [secondShooter, setSecondShooter] = useState(false); // used only with SECOND_SHOOTER_SCOPE "order"
  /** Which package's "?" is open. One at a time — this is a form, not a menu. */
  const [openPkg, setOpenPkg] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  /* The id of the registration just made: the wheel is one spin per order, and
     the thank-you screen links to the spin for exactly this one. */
  const [orderId, setOrderId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // How many priority places this competition has left. Null until the first
  // snapshot arrives, so the field can stay quiet rather than flash "5 left"
  // and correct itself a moment later.
  const [slots, setSlots] = useState(null);

  // Load competition title from Firestore
  useEffect(() => {
    getDoc(doc(db, "settings", "competition")).then(snap => {
      if (snap.exists()) {
        setTitle(snap.data().title || t("competition.pageTitle"));
        setTitleDraft(snap.data().title || "");
      }
    });
  }, [t]);

  /* The competitions this visitor can actually sign up to.
     Filtered to their country and to dates that have not passed — see
     visibleCompetitions() in src/lib/competitions.js, which deliberately shows
     everything rather than nothing when the country lookup fails. */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [all, country] = await Promise.all([fetchCompetitions(), detectCountry()]);
        if (!alive) return;
        const list = visibleCompetitions(all, country);
        setCompsTotal(all.length);
        setComps(list);
        // One option is not a choice — preselect it so nobody has to click a
        // dropdown with a single entry.
        if (list.length === 1) setForm((f) => ({ ...f, competitionId: list[0].id }));
      } catch (err) {
        console.warn("Failed to load competitions:", err);
        // A failed read must not look like "no competitions" — that would show
        // the closed notice to everyone over a network blip. Leaving the total
        // unknown keeps the form available.
        if (alive) setCompsTotal(null);
      }
    })();
    return () => { alive = false; };
  }, []);

  /** The competition record the rider picked, if any exist to pick from. */
  const chosenComp = comps.find((c) => c.id === form.competitionId);
  /* What the sign-up is filed under, and what the priority tally is keyed on.
     A chosen competition wins; otherwise fall back to the single title in
     settings/competition, which is how every registration was filed before
     competitions became records of their own.
     Declared above the effects below because they read it — a `const` used
     before its line throws rather than reading as undefined. */
  const filedUnder = chosenComp ? competitionLabel(chosenComp) : title;

  /* The days on offer. Real dates from the chosen competition; the old fixed
     three only when no competition exists to read them from. Both shapes are
     { value, label } so the radio list below does not care which it got. */
  const dayOptions = chosenComp
    ? competitionDays(chosenComp, i18n.language).map((d) => ({
        value: `${d.label} · ${d.date}`,
        label: d.label,
      }))
    : FALLBACK_DAYS.map(({ value, key }) => ({
        value,
        label: t(`competition.days.${key}`),
      }));

  /* Switching competition invalidates whatever day was picked — the dates
     belong to the other event. Clearing it is better than silently submitting
     a day that is not in this competition at all. */
  useEffect(() => {
    setForm((f) => {
      /* A package that only the second photographer sells must not travel to
         another competition either. */
      const packages = f.packages.filter((id) => REGULAR_PACKAGE_IDS.includes(id));
      const dayPackages = onList(f.dayPackages, REGULAR_PACKAGE_IDS);
      const same = !f.day.length && packages.length === f.packages.length
        && Object.keys(dayPackages).length === Object.keys(f.dayPackages).length;
      return same ? f : { ...f, day: [], packages, dayPackages };
    });
    setChoices({});
    setSecondShooter(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.competitionId]);

  // Live priority count for the competition on screen. A subscription rather
  // than a one-off read: someone else can take the last place while this form
  // is open, and the rider should see that before they submit, not after.
  useEffect(() => {
    if (!filedUnder || filedUnder === "…") return undefined;
    return watchPrioritySlots(filedUnder, setSlots);
  }, [filedUnder]);

  // Places ran out while the box was ticked — untick it rather than let the
  // rider submit something that is going to be refused.
  useEffect(() => {
    if (slots?.full) setWantsPriority(false);
  }, [slots?.full]);

  // Admin: save new title
  const saveTitle = async () => {
    await setDoc(doc(db, "settings", "competition"), { title: titleDraft }, { merge: true });
    setTitle(titleDraft);
    setEditingTitle(false);
  };

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  // Fill the personal details from the previous sign-up. Only the details that
  // do not change between competitions — never the day, package or class.
  const autofill = () => {
    if (!lastReg) return;
    setForm(f => ({
      ...f,
      riderName: lastReg.riderName || f.riderName,
      horseName: lastReg.horseName || f.horseName,
      contact: lastReg.contact || f.contact,
      receiptWanted: lastReg.receiptWanted || f.receiptWanted,
      publishPermission: lastReg.publishPermission || f.publishPermission,
    }));
  };
  /* One package per sign-up. Picking a second replaces the first rather than
     adding to it, and picking the chosen one again clears it — otherwise the
     only way out of a wrong choice would be to reload the form.
     Still stored as an array: every reader of a registration (the admin list,
     the deposit maths, the priority tally) expects `packages` to be a list,
     and the add-on is appended to it at submit time. A single choice is a
     rule about the form, not a change to the record's shape. */
  /* Unticking a day also forgets its Grand Prix choices. */
  const toggleDay = value => {
    if (form.day.includes(value)) {
      setChoices(c => {
        const next = { ...c };
        delete next[value];
        return next;
      });
    }
    pickDay(value);
  };
  const pickDay = value => setForm(f => {
    const on = f.day.includes(value);
    // Unticking a day takes its package with it, so a choice cannot survive
    // for a day nobody is attending.
    const dayPackages = { ...f.dayPackages };
    if (on) delete dayPackages[value];
    return {
      ...f,
      day: on ? f.day.filter(d => d !== value) : [...f.day, value],
      dayPackages,
    };
  });

  const setDayPackage = (dayValue, pkg) => setForm(f => ({
    ...f,
    dayPackages: {
      ...f.dayPackages,
      // Clicking the chosen one again clears it, exactly as the single-day
      // list behaves.
      [dayValue]: f.dayPackages[dayValue] === pkg ? "" : pkg,
    },
  }));
  const togglePkg = pkg => setForm(f => ({
    ...f,
    packages: f.packages.includes(pkg) ? [] : [pkg],
  }));

  /** Already signed up to the competition currently selected. */
  const alreadyRegistered = !!filedUnder && myTitles.has(filedUnder);

  /* With several competitions on offer, the rider picks one before being shown
     anything else. Every question below it — which day, which packages, how
     many priority places are left — is an answer ABOUT a specific event, so
     asking them next to an unanswered "which competition?" is asking someone
     to fill in a form whose subject has not been settled.
     A single competition is preselected when the list loads, so this never
     stands between anyone and a form they could have filled in straight away. */
  const awaitingChoice = comps.length > 1 && !form.competitionId;

  /** Two days or more: the packages are asked per day rather than once. */
  const multiDay = form.day.length > 1;

  /* What actually gets stored in `packages`. Every reader downstream — the
     admin list, the deposit maths, the priority tally — expects a flat list of
     package ids, so a per-day order is flattened to the distinct packages it
     contains. The day-by-day detail rides along separately in `dayPackages`
     and nothing is forced to understand it. */
  const features = featuresFor(chosenComp, prices.setName);
  /* What is being ordered and what it costs: the one function behind the list
     below, the summary, the deposit and the stored record. */
  const order = buildOrder({
    days: form.day,
    choices: Object.fromEntries(form.day.map((d) => [
      d, { ...choices[d], packageId: multiDay ? form.dayPackages[d] : form.packages[0] },
    ])),
    secondShooter,
    priority: wantsPriority,
    features,
    setName: prices.setName,
  });
  const orderedPackages = [...new Set(order.items.map((i) => i.packageId).filter(Boolean))];

  const setChoice = (day, patch) => setChoices(c => ({ ...c, [day]: { ...c[day], ...patch } }));

  /** Is the second photographer's list the one on offer for this day? */
  const shooterFor = (day) => features.secondShooter
    && (SECOND_SHOOTER_SCOPE === "day" ? !!choices[day]?.secondShooter : secondShooter);

  /** A second-photographer package as the list prints it, price included. */
  const shooterLabel = (id) => t("competition.secondShooter.priced", {
    name: t(`competition.secondShooter.names.${id}`),
    price: formatMoney(packagePrice(prices.setName, id, true), prices.currencyCode),
  });
  /** The "?" of a two-photographer package: the note, then the regular contents. */
  const shooterIncludes = (id) => [
    t(`competition.secondShooter.includes.${id}`),
    ...new Set(SHOOTER_CONTENTS[id].flatMap(
      (regular) => prices.packages.find((p) => p.id === regular)?.includes || []
    )),
  ];
  const listFor = (day) => (shooterFor(day)
    ? SECOND_SHOOTER_PACKAGE_IDS.map((id) => ({
        id,
        label: shooterLabel(id),
        includes: shooterIncludes(id),
      }))
    : packages);

  /** The label stored per day and sent to Alina: what the rider saw. */
  const labelFor = (item) => {
    if (!item.packageId) return "";
    if (item.secondShooter) return shooterLabel(item.packageId);
    return prices.packages.find((p) => p.id === item.packageId)?.label || item.packageId;
  };
  const nameOf = (item) => (item.secondShooter
    ? t(`competition.secondShooter.names.${item.packageId}`)
    : prices[CARD_OF[item.packageId]]?.title || item.packageId);

  /* Ticking or unticking the second photographer changes the price list. A
     choice that is on both lists stays; any other is cleared. */
  const toggleShooter = (on, day) => {
    const perDay = SECOND_SHOOTER_SCOPE === "day";
    const list = on ? SECOND_SHOOTER_PACKAGE_IDS : REGULAR_PACKAGE_IDS;
    if (perDay) setChoice(day, { secondShooter: on });
    else setSecondShooter(on);
    setForm(f => {
      const dayPackages = perDay
        ? { ...f.dayPackages, ...(list.includes(f.dayPackages[day]) ? {} : { [day]: "" }) }
        : onList(f.dayPackages, list);
      const single = !perDay || f.day.length < 2;
      return { ...f, dayPackages, packages: single ? f.packages.filter((id) => list.includes(id)) : f.packages };
    });
  };
  const shooterBox = (day) => (
    <div className="sx-shooter">
      <label className="sx-row">
        <input
          type="checkbox"
          checked={!!shooterFor(day)}
          onChange={(e) => toggleShooter(e.target.checked, day)}
        />
        <span>{t("competition.secondShooter.toggle")}</span>
      </label>
      <p className="sx-hint">{t("competition.secondShooter.hint")}</p>
    </div>
  );

  const validate = () => {
    if (comps.length > 0 && !form.competitionId) return t("competition.errors.choose");
    // Checked here as well as in the UI: the list of the rider's own sign-ups
    // arrives asynchronously, so on a slow connection the form can be filled in
    // and submitted before it lands.
    if (alreadyRegistered) return t("competition.errors.already");
    if (form.day.length === 0) return t("competition.errors.day");
    if (!form.riderName.trim()) return t("competition.errors.rider");
    if (!form.horseName.trim()) return t("competition.errors.horse");
    /* With several days, every day needs an answer — a rider who filled in
       Friday and scrolled past Saturday has not finished, and finding that out
       from Alina two days later is worse than finding it out here. */
    if (order.missingClass.length) return t("competition.errors.grandPrixClass");
    if (order.items.some((i) => !i.packageId)) {
      return t(multiDay ? "competition.errors.packagesPerDay" : "competition.errors.packages");
    }
    if (!form.contact.trim())   return t("competition.errors.contact");
    if (!form.receiptWanted)    return t("competition.errors.receipt");
    if (!form.publishPermission) return t("competition.errors.publish");
    if (!termsApproved)         return t("competition.errors.terms");
    return null;
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setError("");
    const err = validate();
    if (err) { setError(err); return; }
    setLoading(true);
    try {
      // Take the priority place FIRST. The transaction is what stops two riders
      // being promised the same last slot, and claiming before writing means a
      // failure leaves a place held rather than double-booked. The admin page
      // recounts from the registrations and repairs any drift — see
      // src/lib/priority.js.
      if (wantsPriority) {
        try {
          await claimPrioritySlot(filedUnder);
        } catch (claimErr) {
          if (claimErr?.message === PRIORITY_FULL) {
            setWantsPriority(false);
            setError(t("competition.errors.priorityTaken"));
            setLoading(false);
            return;
          }
          // Anything else — the counter collection unreachable, rules not
          // deployed, network — is a bookkeeping problem, not the rider's.
          // Let the sign-up through: the registration is what matters, and
          // /admin/registrations recomputes the tally from the registrations
          // themselves. Failing here instead would lose a booking over a
          // number only the admin ever acts on.
          console.warn("Priority slot claim failed, continuing:", claimErr);
        }
      }

      // Empty for a competition with no switch on: its record is unchanged.
      const { fields, dayExtras } = registrationFields(order);

      const created = await addDoc(collection(db, "registrations"), {
        ...form,
        /* Days go in as one string, the way every registration ever written
           has stored them, so the admin list, the archive and the Telegram
           alert keep reading them without knowing anything changed. The array
           also goes in as `days` for anything that later wants them apart. */
        /* The readable labels, joined. The raw values carry an ISO date after
           a "·", which would make a two-day sign-up read as four things; the
           dates are kept intact in `days` for anything that needs to compute
           with them. */
        day: form.day.map((v) => v.split(" · ")[0]).join(" + "),
        days: form.day,
        // Priority is stored as a package id like any other, so the admin list
        // and the deposit maths keep working unchanged.
        packages: wantsPriority
          ? [...orderedPackages, PRIORITY_PACKAGE_ID]
          : orderedPackages,
        /* The day-by-day breakdown, as readable labels rather than ids, so the
           admin list can print it without consulting the pricing catalogue.
           Empty on a one-day sign-up. */
        dayPackages: multiDay
          ? order.items.map((item, i) => ({
              day: item.day.split(" · ")[0],
              package: labelFor(item),
              ...dayExtras[i],
            }))
          : [],
        // The title is what the admin list groups by, and it is written once
        // at submit time so the archive keeps reading correctly even after the
        // competition itself is removed from the list.
        competitionTitle: filedUnder,
        competitionCountry: chosenComp?.country || null,
        // Only when a code was applied, so every other sign-up is stored exactly as before.
        ...(appliedPrize ? { prizeCode: appliedPrize.code } : {}),
        // Only when the customer came through a friend, so every other sign-up is stored exactly as before.
        ...(referredBy ? { referredBy } : {}),
        // Grand Prix, second photographer, total and deposit, when they apply.
        ...fields,
        userId: user?.uid || null,
        userEmail: user?.email || null,
        userName: user?.displayName || null,
        submittedAt: serverTimestamp(),
      });
      setOrderId(created.id);
      setSubmitted(true);
      if (referredBy) clearRef(); // used: the next sign-up starts clean

      /* Ping Alina's phone. Deliberately after setSubmitted and deliberately
         not awaited: the rider's confirmation must not wait on Telegram, and
         a notification that fails to send is not a sign-up that failed to
         register. See src/lib/notify.js. */
      notifyNewRegistration({
        rider: form.riderName,
        competition: filedUnder,
        horse: form.horseName,
        classEntry: form.classEntry,
        // Each value carries an ISO date after a "·"; the label in front of it
        // is the part a person reads, and a rider may have picked several.
        day: form.day.map((v) => v.split(" · ")[0]).join(" + "),
        contact: form.contact,
        prizeCode: appliedPrize ? appliedPrize.code : "",
        // Labels rather than ids, and priority appended the same way it is
        // stored on the registration itself.
        // Per day when there is more than one, so the alert says what was
        // ordered for which date rather than a bag of packages.
        packages: [
          ...order.items.map((item) => (multiDay
            ? `${item.day.split(" · ")[0]}: ${labelFor(item)}`
            : labelFor(item))),
          ...(wantsPriority ? [t("pricing.priority.title")] : []),
        ],
        ...(order.featured ? {
          grandPrix: order.items.filter((item) => item.grandPrixClass).map((item) => [
            multiDay && item.day.split(" · ")[0],
            t(`competition.grandPrix.classes.${item.grandPrixClass}`),
            item.secondRound && t("competition.summary.secondRound"),
          ].filter(Boolean).join(" · ")),
          secondShooter: order.items.some((item) => item.secondShooter),
          // With several days Alina needs to know which ones.
          ...(multiDay && order.items.some((item) => item.secondShooter) ? {
            secondShooterDays: order.items.filter((item) => item.secondShooter)
              .map((item) => item.day.split(" · ")[0]),
          } : {}),
          total: t("registrations.totalDeposit", {
            total: formatMoney(order.total, order.currency),
            deposit: formatMoney(order.deposit, order.currency),
          }),
        } : {}),
      });
    } catch (err) {
      if (err?.code === "permission-denied" || !user) {
        setError(t("competition.errors.needAccount"));
      } else {
        setError(t("common.errorWithCode", { detail: err?.code || "unknown" }));
      }
    } finally {
      setLoading(false);
    }
  };

  // ── AUTH GATE ──
  // Registrations require a signed-in user (Firestore rules). Show a clear
  // call-to-action instead of letting a logged-out visitor fill the whole
  // form and hit a silent failure.
  if (authLoading) {
    return (
      <Page>
        <div style={{ textAlign: "center", padding: "60px 0", direction: i18n.dir() }}>
          <span style={{ fontFamily: "Arial,sans-serif", fontSize: 11, color: "#B2967D", letterSpacing: ".14em" }}>
            {t("common.loading")}
          </span>
        </div>
      </Page>
    );
  }
  /* ── NOTHING COMING UP ──
     Competitions exist in the system but none of them is still ahead of the
     visitor's own date and country. Saying so plainly beats an empty dropdown
     over a form nobody can usefully fill in.
     Shown before the sign-in gate on purpose: "there is no competition right
     now" is more use to a visitor than being asked to create an account first.
     The admin is let through so she can still open the form to check it. */
  if (compsTotal !== null && compsTotal > 0 && comps.length === 0 && !isAdmin) {
    return (
      <Page>
        <div style={{ textAlign: "center", padding: "40px 0", direction: i18n.dir() }}>
          <div style={{ fontSize: 30, marginBottom: 16, color: "#B2967D" }}>✦</div>
          <h2 style={{ fontFamily: "Georgia,serif", fontSize: 22, fontWeight: 400, color: "#2C1E12", marginBottom: 14 }}>
            {t("competition.noneUpcomingTitle")}
          </h2>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 12, color: "#8A7868", lineHeight: 1.85, marginBottom: 24 }}>
            {t("competition.noneUpcomingBody")}
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <a
              href={`https://wa.me/${getWhatsAppInternational()}`}
              target="_blank" rel="noreferrer"
              style={{ ...s.btn, width: "auto", padding: "13px 28px", textDecoration: "none", display: "inline-block" }}
            >
              {t("competition.noneUpcomingCta")}
            </a>
            <a href="/pricing" style={{ fontFamily: "Arial,sans-serif", fontSize: 10, letterSpacing: ".22em", textTransform: "uppercase", color: "#4A3525", border: "1px solid #B2967D", padding: "13px 28px", textDecoration: "none", display: "inline-block" }}>
              {t("pricing.pageTitle")}
            </a>
          </div>
        </div>
      </Page>
    );
  }

  if (!user) {
    return (
      <Page>
        <div style={{ textAlign: "center", padding: "40px 0", direction: i18n.dir() }}>
          <div style={{ fontSize: 30, marginBottom: 16 }}>✦</div>
          <h2 style={{ fontFamily: "Georgia,serif", fontSize: 22, fontWeight: 400, color: "#2C1E12", marginBottom: 14 }}>
            {t("competition.needAccountTitle")}
          </h2>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 12, color: "#8A7868", lineHeight: 1.85, marginBottom: 24 }}>
            <span dangerouslySetInnerHTML={{ __html: t("competition.needAccountBody") }} />
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <a href="/login" style={{ ...s.btn, width: "auto", padding: "13px 28px", textDecoration: "none", display: "inline-block" }}>
              {t("competition.login")}
            </a>
            <a href="/signup" style={{ fontFamily: "Arial,sans-serif", fontSize: 10, letterSpacing: ".22em", textTransform: "uppercase", color: "#4A3525", border: "1px solid #B2967D", padding: "13px 28px", textDecoration: "none", display: "inline-block" }}>
              {t("competition.signup")}
            </a>
          </div>
        </div>
      </Page>
    );
  }

  // ── TERMS PAGE ──
  if (!showForm) {
    return (
      <Page>
        <TitleBlock title={title} isAdmin={isAdmin}
          editingTitle={editingTitle} titleDraft={titleDraft}
          setEditingTitle={setEditingTitle} setTitleDraft={setTitleDraft}
          saveTitle={saveTitle} />

        {/* Intro text */}
        <div style={{ background: "#FDFAF5", border: "1px solid #E2D9CE", padding: "28px 32px", marginBottom: 24, direction: i18n.dir(), lineHeight: 1.85 }}>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 12, color: "#4A3525", marginBottom: 14 }}>
            <span dangerouslySetInnerHTML={{ __html: t("competition.introA") + t("competition.introB") }} />
          </p>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 12, color: "#4A3525", marginBottom: 14 }}>
            {t("competition.depositNote")}
          </p>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 11, color: "#8A2A1F", fontWeight: 600 }}>
            <span dangerouslySetInnerHTML={{ __html: t("competition.warnings") }} />
          </p>
        </div>

        {/* Terms box */}
        <div style={{ marginBottom: 20 }}>
          <label style={s.label}>{t("competition.termsLabel")}</label>
          <div style={{
            background: "#F5F1EA", border: "1px solid #D7C9B8",
            padding: "16px 18px", height: 200, overflowY: "auto",
            fontFamily: "Arial,sans-serif", fontSize: 11, color: "#4A3525",
            lineHeight: 1.85, direction: i18n.dir(), whiteSpace: "pre-line",
          }}>
            {t("competition.terms")}
          </div>
        </div>

        {/* Terms checkboxes */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12, direction: i18n.dir(), marginBottom: 28 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontFamily: "Arial,sans-serif", fontSize: 12, color: "#4A3525" }}>
            <input type="checkbox" checked={termsRead} onChange={e => setTermsRead(e.target.checked)}
              style={{ accentColor: "#B2967D", width: 15, height: 15 }} />
            {t("competition.read")}
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontFamily: "Arial,sans-serif", fontSize: 12, color: "#4A3525" }}>
            <input type="checkbox" checked={termsApproved} onChange={e => setTermsApproved(e.target.checked)}
              style={{ accentColor: "#B2967D", width: 15, height: 15 }} />
            {t("competition.approve")}
          </label>
        </div>

        <button
          disabled={!termsRead || !termsApproved}
          onClick={() => setShowForm(true)}
          style={{ ...s.btn, opacity: (!termsRead || !termsApproved) ? 0.45 : 1, cursor: (!termsRead || !termsApproved) ? "not-allowed" : "pointer" }}
        >
          {t("competition.continue")}
        </button>
      </Page>
    );
  }

  // ── SUCCESS ──
  if (submitted) {
    return (
      <Page>
        <div style={{ textAlign: "center", padding: "40px 0", direction: i18n.dir() }}>
          <div style={{ fontSize: 32, marginBottom: 16 }}>✦</div>
          <h2 style={{ fontFamily: "Georgia,serif", fontSize: 22, fontWeight: 400, color: "#2C1E12", marginBottom: 14 }}>
            {t("competition.successTitle")}
          </h2>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 12, color: "#8A7868", lineHeight: 1.85, marginBottom: 10 }}>
            <span dangerouslySetInnerHTML={{ __html: t("competition.successBody") }} />
          </p>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 11, color: "#B2967D" }}>
            {t("competition.successFooter")}
          </p>

          {/* A gift for ordering, offered once and plainly: one spin for THIS
              order, no deposit needed to spin. Only shown when the spin can
              actually happen (signed in, so the order is theirs; before the
              wheel closes). The prize itself is spent on a later order. */}
          {PRIZE_WHEEL && orderId && user?.uid && wheelOpen() && (
            <div style={{ marginTop: 34, paddingTop: 26, borderTop: "1px solid #E2D9CE" }}>
              <p style={{ fontFamily: "Arial,sans-serif", fontSize: 13, color: "#6B5A4A", lineHeight: 1.8, margin: "0 auto 16px", maxWidth: 340 }}>
                {t("competition.wheelLine", { date: dmy(PRIZE_WHEEL_UNTIL) })}
              </p>
              <Link
                to={`/prize?order=${orderId}`}
                style={{
                  display: "inline-block", minHeight: 48, boxSizing: "border-box", padding: "15px 34px",
                  background: "#4A3525", color: "#F5F1EA", border: "1px solid #4A3525",
                  fontFamily: "Arial,sans-serif", fontSize: 12, letterSpacing: "0.18em",
                  textTransform: "uppercase", textDecoration: "none",
                }}
              >
                {t("competition.wheelButton")}
              </Link>
            </div>
          )}
        </div>
      </Page>
    );
  }

  // ── FORM ──
  return (
    <Page>
      <TitleBlock title={title} isAdmin={isAdmin}
        editingTitle={editingTitle} titleDraft={titleDraft}
        setEditingTitle={setEditingTitle} setTitleDraft={setTitleDraft}
        saveTitle={saveTitle} />

      <form onSubmit={handleSubmit} noValidate style={{ direction: i18n.dir() }}>

        {/* Which competition. Only shown once there are real competition
            records — before that the page is about the single event named in
            settings/competition, and a dropdown with nothing in it would be
            worse than no dropdown. */}
        {comps.length > 0 && (
          <Field label={t("competition.chooseLabel")}>
            <select
              style={{ ...s.input, background: "transparent" }}
              value={form.competitionId}
              onChange={set("competitionId")}
            >
              <option value="">—</option>
              {comps.map((c) => (
                <option key={c.id} value={c.id}>
                  {[competitionLabel(c), formatRange(c)].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </Field>
        )}

        {/* Picked a competition they are already signed up to. The rest of the
            form collapses into this: filling it in again would create a second
            entry for the same rider at the same event, and Alina would have no
            way to tell which one is current. Changes go through her because a
            sign-up is immutable once submitted (firestore.rules). */}
        {alreadyRegistered ? (
          <div style={{
            background: "#F7FBF1", border: "1px solid #C0DD97",
            padding: "22px 24px", textAlign: "center", marginTop: 4,
          }}>
            <div style={{ fontSize: 26, marginBottom: 10, color: "#3B6D11" }}>✓</div>
            <h2 style={{ fontFamily: "Georgia,serif", fontSize: 19, fontWeight: 400, color: "#2C1E12", margin: "0 0 10px" }}>
              {t("competition.alreadyTitle")}
            </h2>
            <p style={{ fontFamily: "Arial,sans-serif", fontSize: 12, color: "#4A3525", lineHeight: 1.85, margin: "0 0 20px" }}>
              {t("competition.alreadyBody", { name: filedUnder })}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <a
                href={`https://wa.me/${getWhatsAppInternational()}?text=${encodeURIComponent(
                  t("competition.alreadyWhatsappMessage", { name: filedUnder })
                )}`}
                target="_blank" rel="noreferrer"
                style={{ ...s.btn, width: "auto", padding: "13px 26px", textDecoration: "none", display: "inline-block" }}
              >
                {t("competition.alreadyWhatsapp")}
              </a>
              <a
                href="/my-competitions"
                style={{
                  fontFamily: "Arial,sans-serif", fontSize: 10, letterSpacing: ".22em",
                  textTransform: "uppercase", color: "#4A3525", border: "1px solid #B2967D",
                  padding: "13px 26px", textDecoration: "none", display: "inline-block",
                }}
              >
                {t("settings.myCompetitions")}
              </a>
            </div>
          </div>
        ) : awaitingChoice ? (
          /* Nothing else yet — the questions below all depend on which
             competition this is. */
          <p style={{
            fontFamily: "Arial,sans-serif", fontSize: 12, lineHeight: 1.8,
            color: "#8A7868", textAlign: "center",
            background: "#FDFAF5", border: "1px solid #E2D9CE",
            padding: "18px 20px", margin: "4px 0 0",
          }}>
            {t("competition.choosePrompt")}
          </p>
        ) : (
        <>

        {/* Day — the real dates of the chosen competition, or the old fixed
            list when no competition has been created yet. */}
        <Field label={t("competition.dayLabel")}>
          {/* Checkboxes, not radios: riders who compete on both days of a
              show want both photographed, and one choice forced them to
              either book twice or tell Alina separately. */}
          {dayOptions.map(({ value, label }) => (
            <label key={value} style={s.checkLabel}>
              <input type="checkbox" name="day" value={value}
                checked={form.day.includes(value)} onChange={() => toggleDay(value)}
                style={{ accentColor: "#B2967D", width: 15, height: 15 }} />
              {label}
            </label>
          ))}
          {dayOptions.length === 0 && (
            <p style={{ fontFamily: "Arial,sans-serif", fontSize: 11, color: "#8A7868" }}>
              {t("competition.noDays")}
            </p>
          )}
        </Field>

        {lastReg && (
          <button type="button" onClick={autofill}
            style={{ ...s.btn, background: "transparent", color: "#4A3525", border: "1px solid #B2967D", marginBottom: 24 }}>
            {t("competition.autofill")}
          </button>
        )}

        {/* Rider name */}
        <Field label={t("competition.riderLabel")}>
          <input style={s.input} type="text" value={form.riderName}
            placeholder={t("competition.riderPlaceholder")}
            onChange={set("riderName")} required />
        </Field>

        {/* The horse, and the class, are two different things. They used to
            share one box — "horse name + class number if known" — so answers
            came back as one run-on string that had to be read apart by hand on
            the day. Two fields, each asking one question. */}
        <Field label={t("competition.horseLabel")}>
          <input style={s.input} type="text" value={form.horseName}
            placeholder={t("competition.horsePlaceholder")}
            onChange={set("horseName")} required />
        </Field>

        {/* Optional: a rider often does not have the entry number yet when
            they sign up, and refusing the form over it would cost a booking. */}
        <Field label={t("competition.classLabel")}>
          <input style={s.input} type="text" value={form.classEntry}
            placeholder={t("competition.classPlaceholder")}
            onChange={set("classEntry")} />
          {features.grandPrix && (
            <GrandPrixFields
              items={order.items}
              choices={choices}
              offered={features}
              order={order}
              onChange={setChoice}
            />
          )}
        </Field>

        {/* The deposit amount used to be typed in here by the rider, which
            asked them to work out a number the site already knows. The rate
            lives in src/config/pricing.js and reaches this line through
            useGeoPrice, so the form, the pricing cards and the terms can never
            quote three different figures. */}
        <p style={{
          fontFamily: "Arial,sans-serif", fontSize: 11, lineHeight: 1.75,
          color: "#4A3525", background: "#F2F7EA", border: "1px solid #C0DD97",
          padding: "12px 16px", marginBottom: 24,
        }}>
          {t("competition.depositHint", { percent: prices.depositPercent })}
        </p>

        {/* Package selection. Each one carries a "?" that opens the same list
            of contents the pricing page shows — a name and a price alone did
            not tell anyone what they were actually ordering. */}
        <Field label={t("competition.packagesLabel")}>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 10, color: "#8A7868", marginBottom: 10, lineHeight: 1.65 }}>
            {t("competition.deliveryBody")}
          </p>
          {/* Said out loud as well as shown by the radios: someone scanning
              the form decides what to tick before noticing the control type. */}
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 10, color: "#B2967D", marginBottom: 10, letterSpacing: ".04em" }}>
            {t("competition.packagesOne")}
          </p>
          {/* ONE PACKAGE, OR ONE PER DAY.
              A rider entered on both days of a show is not necessarily buying
              the same thing twice — photos on Friday and a video on Saturday
              is an ordinary request, and until now it could only be made by
              messaging Alina after booking. With several days chosen the list
              repeats under each date; with one, it stays exactly as it was,
              because most sign-ups are one day and should not pay in clutter
              for the ones that are not. */}
          {multiDay && (
            <p style={{ fontFamily: "Arial,sans-serif", fontSize: 10.5, color: "#8A7868", marginBottom: 14, lineHeight: 1.7 }}>
              {t("competition.packagesPerDay")}
            </p>
          )}

          {features.secondShooter && SECOND_SHOOTER_SCOPE !== "day" && shooterBox()}

          {(multiDay ? form.day : [null]).map((dayValue) => (
            <div key={dayValue || "single"} style={multiDay ? {
              border: "1px solid #E2D9CE", padding: "14px 16px", marginBottom: 14, background: "#FDFAF5",
            } : undefined}>
              {multiDay && (
                <div style={{ fontFamily: "Georgia,serif", fontSize: 13, color: "#2C1E12", marginBottom: 10 }}>
                  {dayValue.split(" · ")[0]}
                </div>
              )}
              {features.secondShooter && SECOND_SHOOTER_SCOPE === "day" && (dayValue || form.day[0])
                && shooterBox(dayValue || form.day[0])}
              {listFor(dayValue || form.day[0]).map(pkg => {
            const open = openPkg === `${dayValue || ""}|${pkg.id}`;
            const lines = Array.isArray(pkg.includes) ? pkg.includes : [];
            const chosen = dayValue
              ? form.dayPackages[dayValue] === pkg.id
              : form.packages.includes(pkg.id);
            return (
              <div key={pkg.id}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                  <label style={{ ...s.checkLabel, flex: 1 }}>
                    {/* A radio, because only one may be chosen — a row of
                        checkboxes silently invites people to tick three and
                        then refuses them at submit.
                        Selection runs off onClick rather than onChange so that
                        clicking the chosen one again clears it: a radio never
                        fires change when it is already checked, which would
                        otherwise leave someone stuck with their first pick.
                        The name is per day, so the groups do not fight each
                        other — one name across all of them would let a rider
                        hold only a single choice for the whole competition. */}
                    <input type="radio"
                      name={dayValue ? `package-${dayValue}` : "package"}
                      checked={chosen}
                      onClick={() => (dayValue ? setDayPackage(dayValue, pkg.id) : togglePkg(pkg.id))}
                      onChange={() => {}}
                      style={{ accentColor: "#B2967D", width: 15, height: 15 }} />
                    {pkg.label}
                  </label>
                  {lines.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setOpenPkg(open ? null : `${dayValue || ""}|${pkg.id}`)}
                      aria-expanded={open}
                      aria-label={t("competition.whatsIncluded")}
                      title={t("competition.whatsIncluded")}
                      style={{
                        flexShrink: 0, width: 22, height: 22, borderRadius: "50%",
                        border: `1px solid ${open ? "#B2967D" : "#D7C9B8"}`,
                        background: open ? "#B2967D" : "transparent",
                        color: open ? "#FDFAF5" : "#B2967D",
                        fontFamily: "Arial,sans-serif", fontSize: 11, lineHeight: 1,
                        cursor: "pointer", padding: 0,
                      }}
                    >
                      ?
                    </button>
                  )}
                </div>
                {open && (
                  <ul style={{
                    listStyle: "none", margin: "6px 0 10px",
                    paddingInlineStart: 26, paddingBlock: 0,
                  }}>
                    {lines.map((line) => (
                      <li key={line} style={{
                        fontFamily: "Arial,sans-serif", fontSize: 11,
                        lineHeight: 1.8, color: "#6A5A50",
                      }}>
                        · {line}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
              })}
            </div>
          ))}
        </Field>

        {/* Priority — its own field, because unlike the packages above there is
            a limited number of them and the rider needs to see how many are
            left before they choose. The count is live: it drops as other
            riders claim places. */}
        <Field label={t("competition.priorityLabel")}>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 10, color: "#8A7868", marginBottom: 10, lineHeight: 1.65 }}>
            {order.items.some((i) => i.secondShooter)
              ? t("pricing.packages.priority", {
                  price: formatMoney(priorityAmount(prices.setName, true), prices.currencyCode),
                })
              : priorityPackage?.label || prices.priority.sub}
          </p>

          {slots && (
            <div style={{
              fontFamily: "Arial,sans-serif", fontSize: 10, lineHeight: 1.6,
              color: slots.full ? "#8A2A1F" : "#3B6D11",
              background: slots.full ? "#FFF0EE" : "#F2F7EA",
              border: `1px solid ${slots.full ? "#E8C4BC" : "#C0DD97"}`,
              padding: "8px 12px", marginBottom: 10, alignSelf: "flex-start",
            }}>
              {slots.full
                ? t("competition.priorityFull")
                : t("competition.priorityRemaining", {
                    remaining: slots.remaining,
                    total: slots.total,
                  })}
            </div>
          )}

          {[
            { v: true,  l: t("competition.priorityYes") },
            { v: false, l: t("competition.priorityNo") },
          ].map((o) => (
            <label
              key={String(o.v)}
              style={{
                ...s.radioLabel,
                opacity: o.v && slots?.full ? 0.45 : 1,
                cursor: o.v && slots?.full ? "not-allowed" : "pointer",
              }}
            >
              <input
                type="radio"
                name="priority"
                checked={wantsPriority === o.v}
                disabled={o.v && slots?.full}
                onChange={() => setWantsPriority(o.v)}
                style={{ accentColor: "#B2967D" }}
              />
              {o.l}
            </label>
          ))}
        </Field>

        {order.featured && order.items.length > 0 && (
          <SignupSummary order={order} nameOf={nameOf} giftAttached={!!appliedPrize} />
        )}

        {/* A prize won earlier, attached to this order. Directly under the
            packages (and the priority add-on), above contact and the submit
            button. See PrizeCodeApply for what it does and does not do. */}
        {PRIZE_WHEEL && user?.uid && (
          <PrizeCodeApply user={user} attachedCodes={myPrizeCodes} onChange={setAppliedPrize} />
        )}
        {PRIZE_WHEEL && user?.uid && regsLoaded && !lastReg && (
          <ReferralApply onChange={setReferredBy} />
        )}

        {/* Contact */}
        <Field label={t("competition.contactLabel")}>
          <input style={s.input} type="text" value={form.contact}
            placeholder={t("competition.contactPlaceholder")}
            onChange={set("contact")} required />
        </Field>

        {/* Receipt */}
        <Field label={t("competition.receiptLabel")}>
          {[{ v: "yes", l: t("competition.receiptYes") }, { v: "no", l: t("competition.receiptNo") }].map(o => (
            <label key={o.v} style={s.radioLabel}>
              <input type="radio" name="receipt" value={o.v}
                checked={form.receiptWanted === o.v} onChange={set("receiptWanted")}
                style={{ accentColor: "#B2967D" }} />
              {o.l}
            </label>
          ))}
        </Field>

        {/* Publish permission */}
        <Field label={t("competition.publishLabel")}>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 10, color: "#8A7868", marginBottom: 10, lineHeight: 1.65 }}>
            <span dangerouslySetInnerHTML={{ __html: t("competition.publishNote") }} />
          </p>
          {[
            { v: "yes",      l: t("competition.publishYes") },
            { v: "no",       l: t("competition.publishNo") },
            { v: "underage", l: t("competition.publishUnderage") },
          ].map(o => (
            <label key={o.v} style={s.checkLabel}>
              <input type="checkbox"
                checked={form.publishPermission === o.v}
                onChange={() => setForm(f => ({ ...f, publishPermission: o.v }))}
                style={{ accentColor: "#B2967D", width: 15, height: 15 }} />
              {o.l}
            </label>
          ))}
        </Field>

        {/* Terms reminder */}
        <div style={{ background: "#EDE8DF", border: "1px solid #D7C9B8", padding: "14px 18px", marginBottom: 22 }}>
          <p style={{ fontFamily: "Arial,sans-serif", fontSize: 11, color: "#4A3525", lineHeight: 1.7 }}>
            {t("competition.termsConfirmed")}
          </p>
        </div>

        {error && <div style={s.error}>{error}</div>}

        <button type="submit" disabled={loading}
          style={{ ...s.btn, opacity: loading ? 0.65 : 1, cursor: loading ? "not-allowed" : "pointer" }}>
          {loading ? t("competition.submitting") : t("competition.submit")}
        </button>

        </>
        )}

      </form>
    </Page>
  );
}

// ── Shared layout ──────────────────────────────
function Page({ children }) {
  return (
    <div style={{ background: "#F5F1EA", minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <div style={{ maxWidth: 620, margin: "0 auto", padding: "48px 24px", flex: 1, width: "100%" }}>
        {children}
      </div>
      <div style={{ background: "#2C1E12", padding: "14px 36px", textAlign: "center" }}>
        <span style={{ fontFamily: "Arial,sans-serif", fontSize: 9, letterSpacing: ".1em", color: "#4A3A28" }}>
          © 2025 Lens Dance Photography
        </span>
      </div>
    </div>
  );
}

function TitleBlock({ title, isAdmin, editingTitle, titleDraft, setEditingTitle, setTitleDraft, saveTitle }) {
  const { t, i18n } = useTranslation();
  return (
    <div style={{ textAlign: "center", marginBottom: 32, direction: i18n.dir() }}>
      <span style={{ fontFamily: "Arial,sans-serif", fontSize: 9, letterSpacing: ".22em", textTransform: "uppercase", color: "#B2967D", display: "block", marginBottom: 8 }}>
        {t("competition.pageTitle")}
      </span>
      {editingTitle ? (
        <div style={{ display: "flex", gap: 8, justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
          <input
            value={titleDraft}
            onChange={e => setTitleDraft(e.target.value)}
            style={{ fontFamily: "Georgia,serif", fontSize: 20, border: "none", borderBottom: "2px solid #B2967D", background: "transparent", outline: "none", color: "#2C1E12", textAlign: "center", minWidth: 260 }}
          />
          <button onClick={saveTitle} style={{ ...s.btn, padding: "8px 18px", fontSize: 10 }}>{t("common.save")}</button>
          <button onClick={() => setEditingTitle(false)} style={{ fontFamily: "Arial,sans-serif", fontSize: 10, color: "#B2967D", background: "none", border: "none", cursor: "pointer" }}>{t("common.cancel")}</button>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
          <h1 style={{ fontFamily: "Georgia,serif", fontSize: 24, fontWeight: 400, color: "#2C1E12", margin: 0 }}>{title}</h1>
          {isAdmin && (
            <button onClick={() => { setEditingTitle(true); setTitleDraft(title); }}
              title={t("competition.editTitle")}
              style={{ background: "none", border: "none", cursor: "pointer", color: "#B2967D", fontSize: 14 }}>
              ✏️
            </button>
          )}
        </div>
      )}

      {/* Admin link — only visible to admin */}
      {isAdmin && (
        <div style={{ textAlign: "center", marginTop: 12 }}>
          <a href="/admin/registrations" style={{
            fontFamily: "Arial, sans-serif",
            fontSize: 9,
            letterSpacing: ".16em",
            textTransform: "uppercase",
            color: "#B2967D",
            textDecoration: "none",
            borderBottom: "1px solid #B2967D",
            paddingBottom: 1,
          }}>
            {t("competition.viewRegistrations")}
          </a>
        </div>
      )}

      <div style={{ height: 1, width: 36, background: "#B2967D", margin: "14px auto 0" }} />
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 24 }}>
      <label style={s.label}>{label}</label>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>{children}</div>
    </div>
  );
}

const s = {
  label:      { display: "block", fontFamily: "Arial,sans-serif", fontSize: 9, letterSpacing: ".18em", textTransform: "uppercase", color: "#B2967D", marginBottom: 4 },
  input:      { width: "100%", background: "transparent", border: "none", borderBottom: "1px solid #D7C9B8", padding: "10px 0", fontFamily: "Georgia,serif", fontSize: 13, color: "#2C1E12", outline: "none", direction: "inherit", boxSizing: "border-box" },
  radioLabel: { display: "flex", alignItems: "center", gap: 10, fontFamily: "Arial,sans-serif", fontSize: 12, color: "#4A3525", cursor: "pointer" },
  checkLabel: { display: "flex", alignItems: "flex-start", gap: 10, fontFamily: "Arial,sans-serif", fontSize: 12, color: "#4A3525", cursor: "pointer", lineHeight: 1.6 },
  btn:        { width: "100%", background: "#4A3525", color: "#F5F1EA", border: "none", padding: "13px 0", fontFamily: "Arial,sans-serif", fontSize: 10, letterSpacing: ".22em", textTransform: "uppercase", cursor: "pointer", transition: "background .2s" },
  error:      { background: "#FFF0EE", border: "1px solid #E8C4BC", color: "#8A2A1F", padding: "10px 14px", fontFamily: "Arial,sans-serif", fontSize: 11, lineHeight: 1.6, marginBottom: 16 },
};