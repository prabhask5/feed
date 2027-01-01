// Screen-wide invariants: what must be true of any screen, whatever the test was about
// (spec 19). They are checked at the end of every e2e test by the `page` fixture.
//
//   console       nothing is logged as an error and nothing throws (the API refusing a
//                 caller is not an error: see `refusal`)
//   third-party   no request leaves for an origin that is not the instance or its Supabase
//   axe           no accessibility violation
//   long-task     once the page has loaded, the main thread never runs one task for longer
//                 than the budget (starting the framework is bounded by time to cursor);
//                 one pause in which the page neither ran nor drew anything is the machine's
//   layout-shift  nothing on screen moves after it is painted
//
// The last two are measured with the Long Tasks and Layout Instability APIs, which only
// Chromium implements; the other engines run the first three.
import { readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { type Page } from "@playwright/test";
import { fromRoot } from "../../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  frames: { longTaskMs: number };
  layout: { cls: number };
};

interface Measured {
  /** When the `load` event fired, on the timeline of the entries below. */
  loaded: number;
  /** Each long task: when it started, and how long it ran, in milliseconds. */
  longTasks: { start: number; ms: number }[];
  /** What each long frame was made of (Chromium's long animation frames), for saying why. */
  frames: { start: number; ms: number; made: string; idle: boolean }[];
  shift: number;
  /** The elements that moved, as tag and class. */
  moved: string[];
}

/** Runs in the page before any of its scripts. */
function observe(): void {
  const measured: Measured = { loaded: Infinity, longTasks: [], frames: [], shift: 0, moved: [] };
  // The event's own time stamp: it is on the entries' timeline even when a test fakes the clock.
  addEventListener("load", (event) => (measured.loaded = event.timeStamp), { once: true });
  (window as unknown as { __invariants: Measured }).__invariants = measured;
  const supported = PerformanceObserver.supportedEntryTypes ?? [];
  if (supported.includes("longtask")) {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        measured.longTasks.push({ start: entry.startTime, ms: Math.round(entry.duration) });
      }
    }).observe({ type: "longtask", buffered: true });
  }
  if (supported.includes("long-animation-frame")) {
    type Script = {
      invoker: string;
      sourceURL: string;
      sourceFunctionName: string;
      duration: number;
    };
    type Frame = PerformanceEntry & {
      scripts: Script[];
      renderStart: number;
      styleAndLayoutStart: number;
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Frame[]) {
        if (measured.frames.length >= 20) return;
        // The scripts that ran in it, the longest first: who called, in which file, for how long.
        const scripts = [...entry.scripts]
          .sort((a, b) => b.duration - a.duration)
          .slice(0, 3)
          .map(
            (script) =>
              `${script.invoker.split("/").pop()}>${script.sourceURL.split("/").pop()}:${script.sourceFunctionName} ${Math.round(script.duration)}ms`,
          );
        const layout = entry.styleAndLayoutStart
          ? Math.round(entry.startTime + entry.duration - entry.styleAndLayoutStart)
          : 0;
        measured.frames.push({
          start: entry.startTime,
          ms: Math.round(entry.duration),
          made: `${scripts.join(", ") || "no script"}; style and layout ${layout}ms`,
          idle: !entry.scripts.length && !entry.renderStart,
        });
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  }
  if (supported.includes("layout-shift")) {
    // A shift is excused only by something the person did in the half second before it. The
    // entry's own `hadRecentInput` is not used: it is also set after the viewport is sized,
    // which device emulation does on every navigation, and would hide the shifts of a load.
    let lastInput = -Infinity;
    for (const type of ["pointerdown", "keydown", "input", "wheel", "touchstart"]) {
      addEventListener(type, (event) => (lastInput = event.timeStamp), {
        capture: true,
        passive: true,
      });
    }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[]) {
        if (entry.startTime - lastInput <= 500) continue;
        type Source = {
          node?: Node | null;
          previousRect: DOMRectReadOnly;
          currentRect: DOMRectReadOnly;
        };
        const sources = (entry as unknown as { sources?: Source[] }).sources ?? [];
        // What is laid out elsewhere and glides there from where it was has not jumped. Chromium
        // counts it all the same (ARCHITECTURE.md, Outside programs).
        const glides = ({ node }: Source) =>
          node instanceof Element &&
          !node.matches("body, main, .stage, .view") &&
          node.getAnimations({ subtree: true }).some((each) => {
            const effect = each.effect as KeyframeEffect | null;
            return effect
              ?.getKeyframes()
              .some((frame) => /translate/.test(String(frame.transform)));
          });
        if (sources.length > 0 && sources.every(glides)) continue;
        measured.shift += entry.value;
        // What moved, for whoever has to find out why.
        for (const { node, previousRect: was, currentRect: is } of sources) {
          const el = node instanceof Element ? node : node?.parentElement;
          if (!el || measured.moved.length >= 6) continue;
          // What it was, what it says, how far it went (and whether it changed height), when,
          // and where the page was scrolled to: enough to find out why from a log alone.
          const words = (el.textContent ?? "").trim().slice(0, 24);
          measured.moved.push(
            `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 40) +
              ` "${words}" ${Math.round(is.y - was.y)}px (height ${Math.round(was.height)} to ${Math.round(is.height)})` +
              ` ${Math.round(entry.startTime - measured.loaded)} ms after load, at scroll ${Math.round(scrollY)}`,
          );
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  }
}

const loopback = (url: URL) => url.hostname === "127.0.0.1" || url.hostname === "localhost";

export interface Watch {
  /**
   * This test makes the server at this address fail, so what the browser says of a request to it is
   * the failure that was asked for. What it says of any other is still a problem.
   */
  fails(address: string): void;
  /** One line per broken invariant, each starting with the invariant's name. */
  problems(): Promise<string[]>;
}

/**
 * The API saying no to a caller (a wrong passcode, a field that is not right, a wait) is an
 * answer, not a fault, and the page shows it. Chromium writes every such answer to the
 * console all the same. A failure of the server (5xx), a missing file, or a refusal from
 * anything but the API is still a problem.
 */
function refusal(text: string, url: string): boolean {
  const status = /^Failed to load resource: the server responded with a status of (\d{3})/.exec(
    text,
  )?.[1];
  return (
    ["400", "401", "403", "423", "429"].includes(status ?? "") &&
    new URL(url, "http://127.0.0.1").pathname.startsWith("/api/v1/")
  );
}

/** Starts watching a page. Call before it navigates. */
export async function watch(page: Page): Promise<Watch> {
  const seen: string[] = [];
  // When the test takes the network away, a request that was on its way fails, and the
  // browser says so in the console. That is the network's doing, not the app's: such a
  // message is let through while the network is off and for a moment after it changes.
  const context = page.context();
  let cut = 0;
  let off = false;
  const setOffline = context.setOffline.bind(context);
  context.setOffline = async (offline: boolean) => {
    off = offline;
    cut = Date.now();
    await setOffline(offline);
    cut = Date.now();
  };
  const networkCut = (text: string) =>
    (off || Date.now() - cut < 3000) &&
    /^Failed to load resource: (WebKit encountered an internal error|net::ERR_(INTERNET_DISCONNECTED|NETWORK_CHANGED|FAILED))/.test(
      text,
    );
  // WebKit's words for a request to the Supabase that was still on its way when the page
  // was reloaded or closed, and its worker with it. (A Supabase that really refused the
  // app's origin would say the same, and the sync tests would then fail for want of data.)
  // The same words for the app's own API (`/api/v1/auth/session` as a page moved on, seen in
  // explore.spec.ts on webkit-iphone, 2026-12-08): a request to the page's own origin is never
  // refused by access control, so for it they can only mean a request cut off.
  const leftBehind = (text: string) =>
    /^Fetch API cannot load http:\/\/127\.0\.0\.1:\d+\/((rest|auth)\/v1|api\/v1)\/\S+ due to access control checks\.$/.test(
      text,
    ) &&
    (!/\/api\/v1\//.test(text) || sameOrigin(text));
  const sameOrigin = (text: string) => {
    const at = /http:\/\/127\.0\.0\.1:\d+/.exec(text)?.[0];
    try {
      return at !== undefined && new URL(page.url()).origin === at;
    } catch {
      return false;
    }
  };
  // Firefox's words for a file of the app's own (the page's icons, a script, a worker) that was being
  // fetched through the service worker when the page moved on to another address, and Playwright's
  // own for a worker it was about to watch in a page that is gone. Seen only in tests that go from
  // page to page quickly; the same worker is watched in the other two engines, which would say if
  // it really failed.
  const cutOff = (text: string) =>
    /Failed to load ‘http:\/\/127\.0\.0\.1:\d+\/(demo\/)?(icons|_next\/static|workers)\/\S+’\. A ServiceWorker intercepted the request and encountered an unexpected error/.test(
      text,
    ) || /"NS_BINDING_ABORTED: " \{file: "chrome:\/\/juggler\//.test(text);
  // A failure that the test plays. Each of these names the server that was asked, except Firefox's
  // about an answer that ended in the middle, which names nothing.
  let failing: string | undefined;
  const played = (text: string, url: string) =>
    failing !== undefined &&
    (url.startsWith(`${failing}/`)
      ? text.startsWith("Failed to load resource: ")
      : url === "" && text.includes("Failed to read data from the ReadableStream"));
  page.on("console", (message) => {
    const text = message.text();
    const { url } = message.location();
    if (
      message.type() !== "error" ||
      refusal(text, url) ||
      played(text, url) ||
      networkCut(text) ||
      leftBehind(text) ||
      cutOff(text)
    )
      return;
    seen.push(`console: ${text}`);
  });
  // Where it was thrown is worth more than what was: a build has no names to go by.
  page.on("pageerror", (error) => {
    const at =
      error.stack
        ?.split("\n")
        .find((line) => /:\d+:\d+/.test(line))
        ?.trim() ?? "";
    seen.push(`console: uncaught ${error.message} ${at}`.trim());
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && !loopback(url)) seen.push(`third-party: ${url.origin}`);
  });
  await page.addInitScript(observe);

  return {
    fails(address) {
      failing = address;
    },
    async problems() {
      const found = [...seen];
      const measured = await page.evaluate(async () => {
        // Let the observers deliver what they have buffered.
        await new Promise((resolve) => setTimeout(resolve, 50));
        const { __invariants: all } = window as unknown as { __invariants?: Measured };
        return all && { ...all, longTasks: all.longTasks.filter((t) => t.start >= all.loaded) };
      });
      let pauses = 0;
      for (const { ms, start } of measured?.longTasks ?? []) {
        // When it was, for whoever has to find out why: how long after the page had loaded.
        if (ms > budgets.frames.longTaskMs) {
          // And what the frame it was in was made of, where the browser says.
          const frame = measured?.frames.find(
            (each) => each.start <= start + 1 && each.start + each.ms >= start + ms - 1,
          );
          // Neither a script nor anything drawn: the page did nothing in it, the machine gave the
          // browser no time. Once in a test that is chance; twice, something makes it happen.
          if (frame?.idle && ++pauses < 2) continue;
          found.push(
            `long-task: ${ms} ms, ${Math.round(start - (measured?.loaded ?? 0))} ms after load` +
              (frame ? ` (${frame.made})` : ""),
          );
        }
      }
      if ((measured?.shift ?? 0) > budgets.layout.cls) {
        found.push(
          `layout-shift: ${measured?.shift.toFixed(4)} (${[...new Set(measured?.moved)].join(", ")})`,
        );
      }
      // In the page itself. The checker's other way opens a second page to put its results together,
      // which sends the page under test behind it (the app then puts its cover on), and in Firefox now
      // and then never comes back. That way is for frames of another origin, and there are none.
      const axe = await new AxeBuilder({ page })
        .setLegacyMode()
        // The page is not zoomed, on purpose (upright.spec.ts).
        .disableRules(["meta-viewport"])
        .analyze();
      for (const violation of axe.violations) {
        found.push(`axe: ${violation.id} (${violation.nodes.length})`);
      }
      return [...new Set(found)];
    },
  };
}
