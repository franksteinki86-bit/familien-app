// Morgen-Briefing: stellt die Termine, das Essen, das Wetter und die Geburtstage des Tages zusammen
// und verschickt sie als Push-Nachricht. Aufruf täglich per pg_cron (mit Geheimwort)
// oder von einem angemeldeten Familienmitglied als Test (nur an die eigenen Geräte).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const TZ = "Europe/Berlin";
const ymdTZ = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const hourTZ = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(d));
const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
const dayDiff = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5);
const mondayOf = (d: Date) => addDays(d, -((d.getUTCDay() + 6) % 7));
const WD: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const DAYNAMES = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

type Ev = { id: string; title: string; date: string; end?: string; endTime?: string; time?: string; note?: string; persons?: string[]; rrule?: string; exdates?: string[]; car?: boolean; virtual?: boolean };

function rule(r?: string) { const o: Record<string, string> = {}; String(r || "").replace(/^RRULE:/i, "").split(";").forEach((p) => { const [k, v] = p.split("="); if (k && v) o[k.toUpperCase()] = v.toUpperCase(); }); return o; }
function startsOn(e: Ev, d: string): boolean {
  if (!e.rrule) return e.date === d;
  if (d < e.date || (e.exdates || []).includes(d)) return false;
  const r = rule(e.rrule), iv = Math.max(1, Number(r.INTERVAL) || 1);
  if (r.UNTIL) { const m = r.UNTIL.match(/^(\d{4})(\d{2})(\d{2})/); if (m && d > `${m[1]}-${m[2]}-${m[3]}`) return false; }
  const s = parse(e.date), t = parse(d);
  switch (r.FREQ) {
    case "DAILY": return dayDiff(e.date, d) % iv === 0;
    case "WEEKLY": {
      const days = r.BYDAY ? r.BYDAY.split(",").map((x) => WD[x.slice(-2)]).filter((x) => x !== undefined) : [s.getUTCDay()];
      const wk = Math.round((mondayOf(t).getTime() - mondayOf(s).getTime()) / (7 * 864e5));
      return wk % iv === 0 && days.includes(t.getUTCDay());
    }
    case "MONTHLY": { const md = (t.getUTCFullYear() - s.getUTCFullYear()) * 12 + t.getUTCMonth() - s.getUTCMonth(); return t.getUTCDate() === s.getUTCDate() && md % iv === 0; }
    case "YEARLY": return t.getUTCMonth() === s.getUTCMonth() && t.getUTCDate() === s.getUTCDate() && (t.getUTCFullYear() - s.getUTCFullYear()) % iv === 0;
  }
  return false;
}
// Mehrtägige Termine: end = letzter Tag (einschließlich). Liefert den wievielten Tag (0 = erster) oder -1.
const spanOf = (e: Ev) => (e.end && e.end > e.date ? dayDiff(e.date, e.end) : 0);
function dayIndex(e: Ev, d: string): number {
  const span = spanOf(e);
  if (!e.rrule) { const i = dayDiff(e.date, d); return i >= 0 && i <= span ? i : -1; }
  for (let i = 0; i <= span; i++) if (startsOn(e, ymd(addDays(parse(d), -i)))) return i;
  return -1;
}
const occursOn = (e: Ev, d: string) => dayIndex(e, d) >= 0;
function timeText(e: Ev, d: string): string {
  const span = spanOf(e), i = dayIndex(e, d);
  if (!span || i === 0) return e.time || "ganztägig";
  return i === span && e.endTime ? `bis ${e.endTime}` : "ganztägig";
}
const isBday = (e: Ev) => !!(e.virtual || (/FREQ=YEARLY/i.test(e.rrule || "") && !spanOf(e)));
const bkey = (e: Ev, year: string) => (e.virtual ? "bd-" + ((e.persons || [])[0] || "") : e.id) + "_" + year;

const WMO: Record<number, string> = { 0: "sonnig", 1: "überwiegend sonnig", 2: "teils bewölkt", 3: "bewölkt", 45: "Nebel", 48: "Nebel", 51: "leichter Niesel", 53: "Niesel", 55: "starker Niesel", 61: "leichter Regen", 63: "Regen", 65: "starker Regen", 66: "gefrierender Regen", 67: "gefrierender Regen", 71: "leichter Schnee", 73: "Schnee", 75: "starker Schnee", 77: "Schneegriesel", 80: "Regenschauer", 81: "kräftige Schauer", 82: "heftige Schauer", 85: "Schneeschauer", 86: "Schneeschauer", 95: "Gewitter", 96: "Gewitter", 99: "Gewitter" };
async function weather(lat: number, lon: number) {
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum&hourly=precipitation_probability&timezone=Europe%2FBerlin&forecast_days=1`;
    const j = await (await fetch(u)).json(); const d = j.daily; if (!d) return "";
    const code = d.weather_code[0], tmin = d.temperature_2m_min[0], tmax = d.temperature_2m_max[0], rain = d.precipitation_probability_max[0] ?? 0, mm = d.precipitation_sum[0] ?? 0;
    let when = ""; const hp: number[] = j.hourly?.precipitation_probability || []; for (let h = 7; h < 22 && h < hp.length; h++) if (hp[h] >= 50) { when = ` ab ${h} Uhr`; break; }
    const snow = [71, 73, 75, 77, 85, 86].includes(code);
    let tip = tmin <= 3 ? "Winterjacke, Mütze, Handschuhe" : tmin <= 9 ? "warme Jacke, Mütze" : tmax <= 17 ? "Übergangsjacke" : tmax >= 25 ? "Sonnenhut, Sonnencreme" : "Pulli";
    if (snow) tip += ", Schneehose"; else if (rain >= 50 || mm >= 1) tip += ", Matschhose, Gummistiefel"; else if (rain >= 30) tip += ", Regenjacke";
    return `${WMO[code] || ""}, ${Math.round(tmin)}–${Math.round(tmax)}°, Regen ${rain} %${when}. Kinder: ${tip}`;
  } catch { return ""; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: cfg, error: cfgErr } = await sb.rpc("get_push_config");
  if (cfgErr || !cfg) return json({ error: "config" }, 500);

  const url = new URL(req.url);
  let onlyEmail: string | null = null;
  const now = new Date();
  if (req.headers.get("x-cron-secret") === cfg.cron_secret) {
    if (hourTZ(now) !== 7 && url.searchParams.get("force") !== "1") return json({ skipped: "not 7 o'clock in Berlin" });
  } else {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
    const { data: u } = await sb.auth.getUser(token);
    const email = (u?.user?.email || "").toLowerCase();
    if (!email) return json({ error: "unauthorized" }, 401);
    const { data: m } = await sb.from("fam_members").select("email").eq("email", email).maybeSingle();
    if (!m) return json({ error: "forbidden" }, 403);
    onlyEmail = email;
  }

  // Daten laden
  const all: { col: string; id: string; data: any }[] = [];
  for (let from = 0; ; from += 1000) { const { data, error } = await sb.from("fam_docs").select("col,id,data").range(from, from + 999); if (error) return json({ error: error.message }, 500); all.push(...data); if (data.length < 1000) break; }
  const by = (c: string) => all.filter((r) => r.col === c);
  const doc = (c: string, id: string) => all.find((r) => r.col === c && r.id === id)?.data;
  const fam = doc("settings", "family") || {};
  const diet = doc("settings", "diet");
  const bdone = new Set(by("bdone").map((r) => r.id));
  const bgift = new Set(by("bgift").map((r) => r.id));

  const today = ymdTZ(now), year = today.slice(0, 4), t = parse(today);
  const events: Ev[] = by("events").map((r) => ({ id: r.id, ...r.data })).filter((e) => e && typeof e.date === "string" && e.title);
  for (const p of fam.people || []) if (p.birthday) { const [by_, bm, bd] = p.birthday.split("-"); events.push({ id: "bd-" + p.name, title: `${p.name} wird ${Number(year) - Number(by_)}`, date: `${by_}-${bm}-${bd}`, rrule: "FREQ=YEARLY", persons: [p.name], virtual: true }); }

  const todays = events.filter((e) => occursOn(e, today));
  const vNames = new Set(todays.filter((e) => e.virtual).map((e) => (e.persons || [])[0]));
  const bdays = todays.filter((e) => isBday(e) && !bdone.has(bkey(e, year)) && (e.virtual || !(e.persons || []).some((p) => vNames.has(p))));
  const appts = todays.filter((e) => !isBday(e)).sort((a, b) => (dayIndex(a, today) ? "" : a.time || "").localeCompare(dayIndex(b, today) ? "" : b.time || ""));
  // Geschenk fehlt: Geburtstage in 1–7 Tagen ohne Geschenk
  const soon: string[] = [], soonSeen = new Set<string>();
  for (let i = 1; i <= 7; i++) { const d = ymd(addDays(t, i)); for (const e of events) if (isBday(e) && occursOn(e, d) && !bgift.has(bkey(e, d.slice(0, 4))) && !(!e.virtual && (e.persons || []).some((p) => events.some((v) => v.virtual && (v.persons || [])[0] === p && occursOn(v, d)))) && !soonSeen.has(e.id) && soonSeen.add(e.id)) soon.push(`${e.title.replace(/ ?Geburtstag ?/i, " ").replace(/[🎁❤️]/gu, "").trim()} (in ${i} ${i === 1 ? "Tag" : "Tagen"})`); }

  const meal = doc("meals", ymd(mondayOf(t)) + "_" + ((t.getUTCDay() + 6) % 7));
  const wx = fam.lat != null ? await weather(fam.lat, fam.lon) : "";
  const dk = doc("dietdays", today)?.k;

  const { data: members } = await sb.from("fam_members").select("email,name");
  const nameOf: Record<string, string> = {}; (members || []).forEach((m: any) => (nameOf[m.email.toLowerCase()] = m.name));

  let q = sb.from("push_subs").select("endpoint,email,sub,persons");
  if (onlyEmail) q = q.eq("email", onlyEmail);
  const { data: subs } = await q;
  if (!subs?.length) return json({ sent: 0, note: "keine Geräte angemeldet" });

  webpush.setVapidDetails(cfg.vapid_subject, cfg.vapid_public, cfg.vapid_private);
  let sent = 0, removed = 0;
  for (const s of subs) {
    const name = nameOf[(s.email || "").toLowerCase()] || "";
    const filt: string[] = s.persons || [];
    const match = (e: Ev) => !filt.length || (e.persons || []).some((p) => filt.includes(p) || p === "Familie");
    const lines: string[] = [];
    const ap = appts.filter(match);
    lines.push(ap.length ? "📅 " + ap.map((e) => `${timeText(e, today)} ${e.title}${e.car ? " 🚗" : ""}`).join(" · ") : "📅 Keine Termine heute");
    if (bdays.length) lines.push("🎂 " + bdays.map((e) => e.title).join(", ") + " – gratulieren!");
    if (meal?.title) lines.push("🍽 " + meal.title);
    if (diet && name && name === diet.owner && dk && diet.concepts?.[dk - 1]) lines.push("🥗 Dein Plan: " + diet.concepts[dk - 1].name);
    if (wx) lines.push("🌦 " + wx);
    if (soon.length) lines.push("🎁 Geschenk fehlt: " + soon.slice(0, 3).join(", "));
    const payload = JSON.stringify({ title: `Guten Morgen${name ? " " + name : ""}! ${DAYNAMES[t.getUTCDay()]}, ${t.getUTCDate()}.${t.getUTCMonth() + 1}.`, body: lines.join("\n"), url: "./#pinnwand", tag: "briefing-" + today });
    try { await webpush.sendNotification(s.sub, payload, { TTL: 6 * 3600 }); sent++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) { await sb.from("push_subs").delete().eq("endpoint", s.endpoint); removed++; } }
  }
  return json({ sent, removed });
});
