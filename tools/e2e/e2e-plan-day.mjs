// End-to-end run of "Složi trening" against the test backend: the API's rules for plans, a plan
// made from Početna for tomorrow, sets planned without a weight, the plan moved to today, a set
// without a weight ticked off, and a day with two workouts or more: a plan moved onto a day that
// has one, the tabs above them, one more started from ⋯ or +, and an empty one that Trening in
// the menu takes away.
// Usage: node e2e-plan-day.mjs [--phone]
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
import { API, daysAgo, today } from "./seed-ponovi.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes("--phone");
const shots = join(here, "shots", `e2e-plan-day${phone ? "-phone" : ""}`);
mkdirSync(shots, { recursive: true });
const APP = process.env.E2E_APP ?? "http://localhost:5199";
const inDays = (n) => daysAgo(-n);
const tomorrow = inDays(1);

// The API's answer, or { status, error } when it refuses.
async function call(path, method = "GET", json) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: json ? { "Content-Type": "application/json" } : undefined,
    body: json ? JSON.stringify(json) : undefined,
  });
  const body = await response.json();
  return response.ok ? body : { status: response.status, error: body.error };
}
const workoutsOf = (date) => call(`/api/workouts?date=${date}`);
const workoutOf = async (date) => (await workoutsOf(date))[0] ?? null;
const clearAll = async () => {
  for (const workout of await call("/api/workouts?limit=1000")) {
    await call(`/api/workouts/${workout.id}`, "DELETE");
  }
  for (const program of await call("/api/programs")) await call(`/api/programs/${program.id}`, "DELETE");
};

const q = (text) => JSON.stringify(text);
const button = (text) => `__e2e.byText('button', ${q(text)})`;
const sheet = "document.querySelector('section[role=dialog]')";
const sheetRows = `[...(${sheet})?.querySelectorAll('li button') ?? []]`;
const pageText = "document.body.innerText";
const card = (name) => `__e2e.card(${q(name)})`;
const cardField = (name, field) => `${card(name)}?.querySelector('[data-field=${field}] input')`;
const tabs = `[...document.querySelectorAll('[role=group][aria-label="Treninzi ovog dana"] button')]`;
const tabTexts = `${tabs}.map((tab) => (tab.getAttribute('aria-label') ?? tab.innerText).trim() + (tab.getAttribute('aria-pressed') === 'true' ? ' *' : ''))`;
const ticks = (name) => `[...(${card(name)}?.querySelectorAll('button[aria-pressed]') ?? [])]`;
const setTexts = (name) =>
  `[...(${card(name)}?.querySelectorAll('ol li') ?? [])].map((row) => row.innerText.replace(/\\s+/g, ' ').trim())`;

const results = [];
function expect(condition, message) {
  if (!condition) throw new Error(message);
}
const browser = await launch({
  port: 9362,
  profile: join(here, "chrome-profile-e2e-plan-day"),
  width: phone ? 390 : 1280,
  height: phone ? 1400 : 1900,
  mobile: phone,
});
const { waitFor, click, type } = browser;

async function step(name, run) {
  try {
    await run();
    results.push(`PASS  ${name}`);
  } catch (err) {
    results.push(`FAIL  ${name}\n        ${String(err.message).split("\n")[0]}`);
    await browser.screenshot(join(shots, `FAIL-${results.length}.png`)).catch(() => {});
  }
}
const shot = (name) => browser.screenshot(join(shots, `${name}.png`));

async function openLog(date) {
  await browser.navigate(`${APP}/log?date=${date}`);
  await waitFor(
    `document.querySelector('input[placeholder="Pretraži ili upiši vježbu"]') || ${button("Složi trening")} || ${button("Započni trening")}`,
    "Trening",
    15000,
  );
}
async function openMenuItem(text) {
  await click(`document.querySelector('button[aria-label="Opcije treninga"]')`, "the ⋯ menu");
  await waitFor(button(text), text);
  await click(button(text), text);
}
// Toasts sit over the top of a phone screen for a while: closed before the next click there.
async function closeToasts() {
  await browser.evaluate(
    `[...document.querySelectorAll('[class*=toast] button')].forEach((closeButton) => closeButton.click())`,
  );
  await sleep(300);
}

try {
  await call("/api/settings", "PUT", { language: "hr", theme: "auto", template: "moderna", showWorkoutWidget: true });
  await clearAll();

  await step("API: a plan's set may have no weight, a done set may not", async () => {
    const plan = await call("/api/workouts", "POST", { date: inDays(3), isPlan: true });
    expect(plan.isPlan === true, `isPlan: ${plan.isPlan}`);
    const exercise = await call(`/api/workouts/${plan.id}/exercises`, "POST", { name: "Čučanj" });
    const planned = await call(`/api/workouts/exercises/${exercise.id}/sets`, "POST", { weight: "", reps: "5", isDone: false });
    expect(planned.weight === null && planned.isDone === false, `planned: ${JSON.stringify(planned)}`);
    const done = await call(`/api/workouts/exercises/${exercise.id}/sets`, "POST", { weight: "", reps: "5" });
    expect(done.status === 400 && done.error === "A done set needs a weight", `done: ${JSON.stringify(done)}`);
    const ticked = await call(`/api/workouts/sets/${planned.id}`, "PATCH", { isDone: true });
    expect(ticked.status === 400 && ticked.error === "A done set needs a weight", `ticked: ${JSON.stringify(ticked)}`);
    const withWeight = await call(`/api/workouts/sets/${planned.id}`, "PATCH", { weight: "60", isDone: true });
    expect(withWeight.weight === 60 && withWeight.isDone === true, `with weight: ${JSON.stringify(withWeight)}`);
    const cleared = await call(`/api/workouts/sets/${planned.id}`, "PATCH", { weight: null });
    expect(cleared.status === 400, `a done set's weight was cleared: ${JSON.stringify(cleared)}`);
  });

  await step("API: a started workout doesn't move; a plan moves beside a day's workout, after it", async () => {
    const started = await workoutOf(inDays(3));
    const refused = await call(`/api/workouts/${started.id}/move`, "POST", { date: inDays(5) });
    expect(refused.status === 409 && refused.error === "A workout that has started can't be moved", JSON.stringify(refused));
    const plan = await call("/api/workouts", "POST", { date: inDays(4), isPlan: true });
    const beside = await call(`/api/workouts/${plan.id}/move`, "POST", { date: inDays(3) });
    expect(beside.date.startsWith(inDays(3)), JSON.stringify(beside));
    const ids = (await workoutsOf(inDays(3))).map((workout) => workout.id);
    expect(ids.join() === [started.id, plan.id].join(), `the day's workouts: ${ids}`);
    const moved = await call(`/api/workouts/${plan.id}/move`, "POST", { date: inDays(6) });
    expect(moved.date.startsWith(inDays(6)) && moved.isPlan === true, JSON.stringify(moved));
    const bad = await call(`/api/workouts/${plan.id}/move`, "POST", { date: "sutra" });
    expect(bad.status === 400, JSON.stringify(bad));
    await clearAll();
  });

  await step("Početna offers Složi trening, and its list starts with today and tomorrow", async () => {
    await browser.navigate(`${APP}/`);
    await waitFor(button("Složi trening"), "the Složi trening button", 15000);
    await shot("01-pocetna");
    await click(button("Složi trening"));
    await waitFor(`${sheetRows}.length === 7`, "seven days");
    const rows = await browser.evaluate(`${sheetRows}.map((row) => row.innerText.replace(/\\s+/g, ' ').trim())`);
    expect(rows[0].endsWith("danas") && rows[1].endsWith("sutra"), `rows: ${JSON.stringify(rows)}`);
    expect(!rows[2].endsWith("sutra") && !rows[2].endsWith("danas"), `third row: ${rows[2]}`);
    await shot("02-slozi-dan");
  });

  await step("picking tomorrow makes a plan there and opens it in Trening, with the plan hint", async () => {
    await click(`${sheetRows}[1]`, "tomorrow");
    await waitFor(`location.search.includes(${q(tomorrow)}) && ${pageText}.includes('Ovo je plan.')`, "tomorrow's plan", 15000);
    const saved = await workoutOf(tomorrow);
    expect(saved?.isPlan === true && saved.startedAt === null, `tomorrow: ${JSON.stringify(saved)}`);
    expect((await workoutOf(today)) === null, "today got a workout");
  });

  await step("a set is planned with reps only, and shows a dash for its weight", async () => {
    await type(`document.querySelector('input[placeholder="Pretraži ili upiši vježbu"]')`, "Bench press");
    await click(button("Dodaj vježbu"));
    await waitFor(card("Bench press"), "the Bench press card");
    const disabledBefore = await browser.evaluate(`${card("Bench press")}.querySelector('[data-action=add-set]').disabled`);
    expect(disabledBefore, "Dodaj set is enabled with nothing typed");
    await type(cardField("Bench press", "reps"), "8");
    await waitFor(`!${card("Bench press")}.querySelector('[data-action=add-set]').disabled`, "Dodaj set to allow reps only");
    await click(`${card("Bench press")}.querySelector('[data-action=add-set]')`, "Dodaj set 1");
    await waitFor(`${setTexts("Bench press")}.length === 1`, "the planned set");
    const rows = await browser.evaluate(setTexts("Bench press"));
    expect(rows[0].includes("— kg × 8"), `row: ${rows[0]}`);
    const saved = await workoutOf(tomorrow);
    const [set] = saved.exercises[0].sets;
    expect(set.weight === null && set.reps === 8 && set.isDone === false, `set: ${JSON.stringify(set)}`);
    expect(saved.startedAt === null, "the plan started");
  });

  await step("a set with a weight is a plan too, and the form stays for the next one", async () => {
    await type(cardField("Bench press", "weight"), "80");
    await type(cardField("Bench press", "reps"), "5");
    await click(`${card("Bench press")}.querySelector('[data-action=add-set]')`, "Dodaj set 2");
    await waitFor(`${setTexts("Bench press")}.length === 2`, "the second set");
    const sets = (await workoutOf(tomorrow)).exercises[0].sets;
    expect(sets[1].weight === 80 && sets[1].isDone === false, `set 2: ${JSON.stringify(sets[1])}`);
    expect(await browser.evaluate(`!!${cardField("Bench press", "reps")}`), "the form is gone");
    await shot("03-plan-sutra");
  });

  await step("Prebaci na drugi dan lists the days without tomorrow, and moves the plan to today", async () => {
    await closeToasts();
    await openMenuItem("Prebaci na drugi dan");
    await waitFor(`${sheetRows}.length === 6`, "six days");
    const rows = await browser.evaluate(`${sheetRows}.map((row) => row.innerText.replace(/\\s+/g, ' ').trim())`);
    expect(rows[0].endsWith("danas") && !rows.some((row) => row.endsWith("sutra")), `rows: ${JSON.stringify(rows)}`);
    await shot("04-prebaci");
    await click(`${sheetRows}[0]`, "today");
    await waitFor(`!location.search.includes(${q(tomorrow)}) && ${pageText}.includes('Trening je prebačen na')`, "the move", 15000);
    expect((await workoutOf(tomorrow)) === null, "tomorrow still has it");
    const moved = await workoutOf(today);
    expect(moved?.isPlan === true && moved.exercises[0].sets.length === 2, `today: ${JSON.stringify(moved)}`);
    await waitFor(card("Bench press"), "the plan on today's page");
  });

  await step("Početna shows today's plan as a plan, to be started", async () => {
    await browser.navigate(`${APP}/`);
    await waitFor(`${pageText}.includes('Bench press')`, "today's plan on Početna", 15000);
    const text = await browser.evaluate(pageText);
    expect(text.includes("Plan") && text.includes("Složi trening za drugi dan"), "no Plan chip or other-day button");
    expect(await browser.evaluate(`!!__e2e.byText('a', 'Započni trening')`), "no Započni trening link");
    expect(!(await browser.evaluate(`!!__e2e.byText('a', 'Nastavi trening')`)), "it says Nastavi trening");
    await shot("05-pocetna-plan");
  });

  await step("ticking off the set without a weight asks for one, and Gotovo marks it done", async () => {
    await click(`__e2e.byText('a', 'Započni trening')`);
    await waitFor(card("Bench press"), "Trening", 15000);
    await click(`${ticks("Bench press")}[0]`, "the first tick");
    await waitFor(`${sheet}?.innerText.includes('Upiši kilažu')`, "the sheet asking for the weight");
    const doneButton = `__e2e.byText('button', 'Gotovo', ${sheet})`;
    expect(await browser.evaluate(`${doneButton}.disabled`), "Gotovo is enabled without a weight");
    await shot("06-kilaza-za-set");
    await type(`${sheet}.querySelector('input[inputmode=decimal]')`, "60");
    await waitFor(`!${doneButton}.disabled`, "Gotovo to allow it");
    await click(doneButton, "Gotovo");
    await waitFor(`!${sheet}`, "the sheet to close");
    await waitFor(`${ticks("Bench press")}[0].getAttribute('aria-pressed') === 'true'`, "the set ticked off");
    const saved = await workoutOf(today);
    const [set] = saved.exercises[0].sets;
    expect(set.weight === 60 && set.isDone === true, `set: ${JSON.stringify(set)}`);
    await waitFor(`${pageText}.includes('Završi')`, "Finish, with a set done");
    expect((await workoutOf(today)).startedAt === null, "the tick started the clock");
  });

  await step("a started workout no longer offers to move", async () => {
    await closeToasts();
    await click(`document.querySelector('button[aria-label="Opcije treninga"]')`, "the ⋯ menu");
    await waitFor(button("Obriši trening"), "the menu");
    expect(!(await browser.evaluate(`!!${button("Prebaci na drugi dan")}`)), "Prebaci is still there");
    await click(`document.querySelector('button[aria-label="Opcije treninga"]')`, "the ⋯ menu, to close it");
    await waitFor(`!${button("Obriši trening")}`, "the menu to close");
  });

  await step("⋯ Još jedan trening opens an empty page under tabs; Započni trening makes the second", async () => {
    await closeToasts();
    await openMenuItem("Još jedan trening");
    await waitFor(`${pageText}.includes('Još jedan trening za ovaj dan.')`, "the empty page for one more");
    expect(!(await browser.evaluate(card("Bench press"))), "the first workout is still on screen");
    let shown = await browser.evaluate(tabTexts);
    expect(shown.join() === "Trening 1,Još jedan trening *", `tabs: ${shown}`);
    await shot("07-jos-jedan");
    await click(button("Započni trening"));
    await waitFor(`${tabs}.length === 3`, "a tab for the second workout");
    shown = await browser.evaluate(tabTexts);
    expect(shown.join() === "Trening 1,Trening 2 *,Još jedan trening", `tabs: ${shown}`);
    expect((await workoutsOf(today)).length === 2, "today hasn't two workouts");
    await click(`${tabs}[0]`, "Trening 1");
    await waitFor(card("Bench press"), "the first workout again");
    await shot("08-dva-treninga");
  });

  await step("a plan moved onto a day that has a workout is its second there, and opens", async () => {
    await call("/api/workouts", "POST", { date: inDays(3), name: "Jutro" });
    const plan = await call("/api/workouts", "POST", { date: inDays(2), isPlan: true, name: "Večer" });
    const exercise = await call(`/api/workouts/${plan.id}/exercises`, "POST", { name: "Zgibovi" });
    await call(`/api/workouts/exercises/${exercise.id}/sets`, "POST", { weight: "", reps: "8", isDone: false });
    await openLog(inDays(2));
    await closeToasts();
    await openMenuItem("Prebaci na drugi dan");
    await waitFor(`${sheetRows}.length === 6`, "the days");
    // Today, tomorrow, then in 3 days: the third row.
    await click(`${sheetRows}[2]`, "in 3 days");
    await waitFor(`location.search.includes(${q(inDays(3))}) && !!${card("Zgibovi")}`, "the plan on its new day", 15000);
    const shown = await browser.evaluate(tabTexts);
    expect(shown.join() === "Jutro,Večer *,Još jedan trening", `tabs: ${shown}`);
    expect((await workoutOf(inDays(2))) === null, "the plan stayed on its old day");
    await shot("09-premjesten-uz-trening");
  });

  await step("+ on a day to come offers only Složi trening, and the plan made is a third tab", async () => {
    await click(`${tabs}.at(-1)`, "+");
    await waitFor(button("Složi trening"), "Složi trening");
    expect(!(await browser.evaluate(`!!${button("Započni trening")}`)), "a day to come offers Započni trening");
    await click(button("Složi trening"));
    await waitFor(`${tabs}.length === 4`, "a third tab");
    const shown = await browser.evaluate(tabTexts);
    expect(shown.join() === "Jutro,Večer,Trening 3 *,Još jedan trening", `tabs: ${shown}`);
    expect(await browser.evaluate(`${pageText}.includes('Ovo je plan.')`), "the third is no plan");
    const third = (await workoutsOf(inDays(3)))[2];
    expect(third?.isPlan === true, `the third: ${JSON.stringify(third)}`);
  });

  await step("Trening picked in the menu takes away today's workout that nothing was put into", async () => {
    expect((await workoutsOf(today)).length === 2, "today hasn't its empty second workout");
    await openLog(today);
    const menuTrening = `[...document.querySelectorAll('nav a[href="/log"]')].find((link) => link.offsetParent !== null)`;
    await click(menuTrening, "Trening in the menu");
    await waitFor(`${tabs}.length === 0 && !!${card("Bench press")}`, "today's one workout, without tabs");
    const left = await workoutsOf(today);
    expect(left.length === 1 && left[0].exercises.length === 1, `today: ${JSON.stringify(left.map((workout) => workout.id))}`);
  });

  await step("an empty day to come offers only Složi trening, a day gone by only Započni trening", async () => {
    await closeToasts();
    await browser.press("Escape", "Escape", 27);
    await openLog(inDays(5));
    await waitFor(button("Složi trening"), "Složi trening");
    expect(!(await browser.evaluate(`!!${button("Započni trening")}`)), "a day to come offers Započni trening");
    await openLog(daysAgo(5));
    await waitFor(button("Započni trening"), "Započni trening");
    expect(!(await browser.evaluate(`!!${button("Složi trening")}`)), "a day gone by offers Složi trening");
  });

  await step("the page made no errors of its own", async () => {
    const ours = browser.problems.filter((problem) => !problem.includes("chrome-extension://"));
    expect(ours.length === 0, ours.join(" || "));
  });
} finally {
  await clearAll().catch(() => {});
  console.log(results.join("\n"));
  const failed = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed (plan day${phone ? ", phone" : ""})`);
  await browser.close();
  await sleep(100);
}
