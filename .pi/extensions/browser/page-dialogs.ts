import type { Dialog, Frame, Page } from "playwright";

export type DialogAction = "accept" | "dismiss" | "status" | "cancel";
export interface DialogStatus {
  readonly state: "idle" | "armed" | "handled" | "not-observed" | "cancelled" | "failed";
  readonly armed: boolean;
  readonly handled: boolean;
  readonly action?: "accept" | "dismiss";
  readonly dialogType?: string;
  readonly message?: string;
  readonly source?: "policy" | "default";
  readonly replaced?: boolean;
}
interface Policy {
  readonly page: Page;
  readonly action: "accept" | "dismiss";
  readonly promptText?: string;
  readonly signal?: AbortSignal;
  readonly abort: () => void;
  /** Owner-supplied live custody/grant check; never serialized or treated as a grant. */
  readonly authorize?: () => void;
}
interface PageState {
  status: DialogStatus;
  readonly listener: (dialog: Dialog) => void;
  readonly navigation: (frame: Frame) => void;
  readonly close: () => void;
}

// Lifecycle operations withdraw old authority before entering their callback. Every other
// callback on the exact Page nominates its first dialog, including form/coordinate actions.
// This is a lifecycle boundary, not a heuristic list of dialog-producing interactions.
const boundaries = new Set([
  "browser_navigate",
  "browser_navigate_back",
  "browser_navigate_forward",
  "browser_reload",
  "browser_new_page",
  "browser_switch_tab",
  "browser_close_page",
  "browser_close",
]);

/** One caller/attachment scope. An arm is data, not a waiting callback or a timer.
 * Actual dialog work stays inside the triggering callback's settlement boundary.
 */
export class PageDialogs {
  private readonly pages = new Map<Page, PageState>();
  private policy: Policy | null = null;
  private active: Policy | null = null;
  private callbacks = 0;
  private retired = false;
  private readonly work = new Set<Promise<void>>();
  private failures: unknown[] = [];

  add(page: Page): void {
    if (this.pages.has(page)) return;
    const state: PageState = {
      status: { state: "idle", armed: false, handled: false },
      listener: (dialog) => this.observe(page, state, dialog),
      navigation: (frame) => {
        if (frame !== page.mainFrame()) return;
        if (this.policy?.page === page) this.cancel();
        if (this.active?.page === page) this.active = null;
      },
      close: () => this.detach(page),
    };
    this.pages.set(page, state);
    page.on("dialog", state.listener);
    page.on("framenavigated", state.navigation);
    page.once("close", state.close);
  }

  /** Synchronous custody withdrawal. Already-sent acknowledgments remain tracked here. */
  detach(page: Page): void {
    const state = this.pages.get(page);
    if (state === undefined) return;
    if (this.policy?.page === page) this.cancel();
    if (this.active?.page === page) this.active = null;
    page.off("dialog", state.listener);
    page.off("framenavigated", state.navigation);
    page.off("close", state.close);
    this.pages.delete(page);
  }

  /** Withdraw only exact-page authority on a refused/pre-aborted owner callback. */
  withdraw(page: Page | undefined): void {
    if (page === undefined || this.policy?.page === page) this.cancel();
    if (page === undefined || this.active?.page === page) this.active = null;
  }

  private authorized(policy: Policy): boolean {
    if (policy.signal?.aborted) return false;
    try {
      policy.authorize?.();
      return true;
    } catch {
      return false; // A past arm cannot override current grants or target custody.
    }
  }

  private cancel(): void {
    const policy = this.policy;
    this.policy = null;
    if (policy === null) return;
    policy.signal?.removeEventListener("abort", policy.abort);
    const state = this.pages.get(policy.page);
    if (state !== undefined) state.status = { state: "cancelled", armed: false, handled: false };
  }

  async control(
    page: Page,
    action: DialogAction,
    promptText?: string,
    signal?: AbortSignal,
    authorize?: () => void
  ) {
    if (this.retired) throw new Error("Dialog scope is retired");
    if (this.callbacks !== 0) throw new Error("Dialog control requires sequential browser calls");
    await this.settle();
    if (this.retired || this.callbacks !== 0) throw new Error("Dialog scope is busy or retired");
    const state = this.pages.get(page);
    if (state === undefined || page.isClosed()) throw new Error("Dialog page is unavailable");
    if (signal?.aborted) {
      this.cancel();
      throw new Error("Dialog control cancelled");
    }
    if (action === "status") return state.status;
    if (action === "cancel") {
      this.cancel();
      state.status = { state: "cancelled", armed: false, handled: false };
      return state.status;
    }
    const replaced = this.policy !== null;
    this.cancel();
    const policy: Policy = {
      page,
      action,
      promptText,
      signal,
      authorize,
      abort: () => {
        if (this.policy === policy) this.cancel();
      },
    };
    this.policy = policy;
    signal?.addEventListener("abort", policy.abort, { once: true });
    state.status = { state: "armed", armed: true, handled: false, action, replaced };
    return state.status;
  }

  private observe(page: Page, state: PageState, dialog: Dialog): void {
    // An unsolicited dialog cannot leave an unused accepting arm behind.
    if (this.policy?.page === page) this.cancel();
    const policy = this.active?.page === page ? this.active : null;
    // Consume synchronously, before any await: chained dialogs cannot accept twice.
    if (policy !== null) this.active = null;
    const usePolicy = policy !== null && !this.retired && this.authorized(policy);
    const action = usePolicy ? policy.action : "dismiss";
    const info = {
      action,
      dialogType: dialog.type(),
      message: dialog.message(),
      source: usePolicy ? "policy" : "default",
    } satisfies Partial<DialogStatus>;
    const work = (async () => {
      if (action === "accept") await dialog.accept(policy?.promptText ?? "");
      else await dialog.dismiss();
      state.status = { ...info, state: "handled", armed: false, handled: true };
    })().catch((error: unknown) => {
      state.status = { ...info, state: "failed", armed: false, handled: false };
      this.failures.push(error);
    });
    this.work.add(work);
    void work.then(() => this.work.delete(work));
  }

  private async settle(): Promise<void> {
    // Concurrent callback/cleanup observers of the same live work must both retain
    // its failures; neither may consume the other's acknowledgment error.
    const failures = this.failures;
    while (this.work.size !== 0) await Promise.all([...this.work]);
    if (this.failures === failures) this.failures = [];
    if (failures.length !== 0) throw new AggregateError(failures, "Browser dialog handling failed");
  }

  async run<T>(
    page: Page | undefined,
    name: string,
    signal: AbortSignal | undefined,
    operation: () => Promise<T>,
    authorize?: () => void
  ): Promise<T> {
    if (this.retired) throw new Error("Dialog scope is retired");
    if (this.active !== null || (this.policy !== null && this.callbacks !== 0))
      throw new Error("Dialog-armed interactions require sequential browser calls");
    const policy = this.policy;
    this.cancel();
    if (
      policy !== null &&
      policy.page === page &&
      !boundaries.has(name) &&
      !signal?.aborted &&
      this.authorized(policy)
    ) {
      this.active = {
        ...policy,
        authorize: () => {
          policy.authorize?.();
          authorize?.();
        },
        signal:
          policy.signal === undefined
            ? signal
            : signal === undefined
              ? policy.signal
              : AbortSignal.any([policy.signal, signal]),
      };
      const state = this.pages.get(policy.page);
      if (state !== undefined)
        state.status = { state: "not-observed", armed: false, handled: false };
    }
    this.callbacks++;
    const errors: unknown[] = [];
    let result: { value: T } | undefined;
    try {
      if (signal?.aborted) throw new Error("Browser dialog interaction cancelled");
      result = { value: await operation() };
    } catch (error) {
      errors.push(error);
    }
    // End accepting authority before draining actual acknowledgments. Never race-return.
    this.active = null;
    try {
      await this.settle();
    } catch (error) {
      errors.push(error);
    } finally {
      this.callbacks--;
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1)
      throw new AggregateError(errors, "Browser action and dialog handling failed");
    if (result === undefined) throw new Error("Browser callback did not settle");
    return result.value;
  }

  retire(): void {
    this.retired = true;
    this.cancel();
    this.active = null;
  }

  async dispose(): Promise<void> {
    this.retire();
    for (const page of this.pages.keys()) this.detach(page);
    await this.settle();
  }
}
