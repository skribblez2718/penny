import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Page, CDPSession } from "playwright";
import type { BrowserToolManager } from "./browser.js";
import { normalizeNavigationUrl } from "./browser.js";
import { BrowserPolicyViolationError } from "./browser-guards.js";
import { authorizeNetworkUrl, type NetworkPolicy } from "./network-policy.js";
import { snapshotPage, screenshotPage } from "./page-operations.js";
import type { PersistentProfileOwner } from "./profile-owner.js";
import { PageDialogs } from "./page-dialogs.js";
import { ownerData } from "./owner-state.js";
import { BrowserContextRequestSchema } from "./trusted-context.js";
import type {
  BrowserAttachmentRecord,
  BrowserContextBoundary,
  BrowserContextRequest,
  BrowserTargetRecord,
  TrustedBrowserContext,
} from "./trusted-context.js";

export class OwnerTargetError extends Error {
  constructor(readonly code: string) {
    super(
      `${code}: Obtain current owned handles or ask the host to reconcile retained resources; no target was substituted.`
    );
  }
}
type AttachmentPhase = "active" | "retiring" | "retired" | "unresolved";
interface Attachment {
  readonly id: string;
  readonly authority: object;
  phase: AttachmentPhase;
  active: string | null;
  readonly targets: Set<Target>;
  readonly births: Set<Promise<unknown>>;
  readonly operations: Set<Invocation>;
  readonly dialogs: PageDialogs;
}
interface Target {
  readonly id: string;
  readonly page: Page;
  readonly groupId: string;
  readonly nativeId: string;
  attachment: Attachment | null;
  retained: string | null;
  ready: boolean;
}
export interface OwnerRetirement {
  readonly attachmentId: string;
  readonly reason: string;
  readonly cleanup: "confirmed" | "unresolved";
}
/** Reduced-authority host lease. Never serialize it or expose its cleanup closure as a tool. */
export interface OwnerAttachmentLease {
  readonly attachmentId: string;
  status(): AttachmentPhase;
  retire(reason: "detach" | "cancel" | "disconnect" | "complete"): Promise<OwnerRetirement>;
}
interface NativeTarget {
  attachment: Attachment | null;
  retained: string | null;
  readonly groupId: string;
}
interface Invocation {
  readonly authority: object;
  readonly request: Readonly<BrowserContextRequest>;
  readonly attachment: Attachment;
  readonly settled: Promise<void>;
  active: boolean;
}
interface Binding {
  readonly owner: PersistentProfileOwner;
  readonly boundary: BrowserContextBoundary;
}

async function observedWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.then(
        () => true,
        () => false
      ),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * One generation's authoritative target custody. Construct before the boundary and use its
 * typed resolvers in BrowserContextHost; pass the same instance in ProfileOwnerOptions.targets.
 * No browser launch, durable state, account snapshot, scheduler or worker-count limit lives here.
 */
export class OwnerTargetRegistry {
  private binding: Binding | null = null;
  private readonly attachments = new Map<string, Attachment>();
  private readonly byAuthority = new WeakMap<object, OwnerAttachmentLease>();
  private readonly targets = new Map<string, Target>();
  private readonly pages = new WeakMap<Page, Target>();
  private readonly retained = new Map<string, Set<Target>>();
  private readonly invocations = new AsyncLocalStorage<Invocation>();
  private readonly pendingCorrelations = new Map<string, Invocation>();
  private native: CDPSession | null = null;
  private readonly nativeTargets = new Map<string, NativeTarget>();
  private readonly adopting = new WeakMap<Page, Promise<void>>();

  constructor(private readonly retirementMs: number) {
    if (!Number.isSafeInteger(retirementMs) || retirementMs < 0)
      throw new OwnerTargetError("BROWSER_TARGET_POLICY_INVALID");
  }
  /** Owner construction only; a registry can never be rebound after stop/restart. */
  bind(owner: PersistentProfileOwner, boundary: BrowserContextBoundary): void {
    if (this.binding !== null) throw new OwnerTargetError("BROWSER_TARGET_REGISTRY_BOUND");
    this.binding = { owner, boundary };
  }
  private bound(): Binding {
    if (this.binding === null) throw new OwnerTargetError("BROWSER_TARGET_REGISTRY_UNBOUND");
    return this.binding;
  }
  resolveAttachment(id: string): BrowserAttachmentRecord | null {
    const attachment = this.attachments.get(id);
    return attachment === undefined
      ? null
      : {
          authority: attachment.authority,
          status: attachment.phase === "active" ? "active" : "stale",
        };
  }
  resolveTarget(id: string): BrowserTargetRecord | null {
    const target = this.targets.get(id);
    if (target?.attachment === null || target === undefined) return null;
    return {
      attachmentId: target.attachment.id,
      status:
        target.ready && !target.page.isClosed() && target.attachment.phase === "active"
          ? "active"
          : "stale",
    };
  }
  private attachment(authority: object, id: string): Attachment {
    this.bound().owner.admit(authority);
    const attachment = this.attachments.get(id);
    if (
      attachment === undefined ||
      attachment.authority !== authority ||
      attachment.phase !== "active"
    )
      throw new OwnerTargetError("BROWSER_ATTACHMENT_DENIED");
    return attachment;
  }
  attach(authority: object): OwnerAttachmentLease {
    const { owner } = this.bound();
    owner.admit(authority);
    if (this.retirementMs === 0) throw new OwnerTargetError("BROWSER_TARGET_POLICY_REQUIRED");
    const existing = this.byAuthority.get(authority);
    if (existing !== undefined && existing.status() === "active") return existing;
    if (existing !== undefined && existing.status() !== "retired")
      throw new OwnerTargetError("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
    const attachment: Attachment = {
      id: randomUUID(),
      authority,
      phase: "active",
      active: null,
      targets: new Set(),
      births: new Set(),
      operations: new Set(),
      dialogs: new PageDialogs(),
    };
    this.attachments.set(attachment.id, attachment);
    const lease: OwnerAttachmentLease = Object.freeze({
      attachmentId: attachment.id,
      status: () => attachment.phase,
      // Cleanup holds exact in-memory custody, not a claim in a JSON message. Revoking the
      // dispatch must not prevent the host from closing its already allocated resources.
      retire: (reason: "detach" | "cancel" | "disconnect" | "complete") =>
        this.retire(attachment, reason),
    });
    this.byAuthority.set(authority, lease);
    return lease;
  }
  activeTarget(authority: object, attachmentId: string): string | null {
    const attachment = this.attachment(authority, attachmentId);
    return attachment.active;
  }
  validate(authority: object, rawRequest: unknown): Readonly<BrowserContextRequest> {
    const { owner, boundary } = this.bound();
    owner.admit(authority);
    const { request } = boundary.authorize(authority, rawRequest);
    const attachment = this.attachment(authority, request.attachmentId);
    if (request.targetId !== null) this.target(attachment, request.targetId);
    return request;
  }
  private target(attachment: Attachment, id: string): Target {
    const target = this.targets.get(id);
    if (
      target === undefined ||
      target.attachment !== attachment ||
      !target.ready ||
      target.page.isClosed()
    )
      throw new OwnerTargetError("BROWSER_TARGET_DENIED");
    return target;
  }
  private async nativeSession(): Promise<CDPSession> {
    const owner = this.bound().owner;
    owner.assertTargetCustody();
    if (this.native === null) {
      const browser = owner.targetBrowser().context.browser();
      if (browser === null) throw new OwnerTargetError("BROWSER_TARGET_CUSTODY_UNAVAILABLE");
      const session = await browser.newBrowserCDPSession();
      if (this.native === null) {
        this.native = session;
        owner.targetBrowser().context.on("page", (page) => {
          void this.adoptPublished(page).catch(() => {});
        });
      } else await session.detach();
    }
    return this.native;
  }
  private async nativeInfo(page: Page) {
    const owner = this.bound().owner;
    owner.assertTargetCustody();
    const session = await owner.targetBrowser().context.newCDPSession(page);
    try {
      return (await session.send("Target.getTargetInfo")).targetInfo;
    } finally {
      await session.detach();
    }
  }
  private async refreshNative(): Promise<void> {
    const observed = new Map(this.nativeTargets);
    const response = await (await this.nativeSession()).send("Target.getTargets");
    // Iterate actual browser metadata to resolve nested opener ancestry. No guessed target,
    // array-position selection, profile-wide close, private Page fields or worker cap.
    let changed: boolean;
    do {
      changed = false;
      for (const info of response.targetInfos) {
        if (
          info.type !== "page" ||
          this.nativeTargets.has(info.targetId) ||
          info.openerId === undefined
        )
          continue;
        const parent = this.nativeTargets.get(info.openerId);
        if (parent === undefined) continue;
        this.nativeTargets.set(info.targetId, { ...parent });
        changed = true;
      }
    } while (changed);
    const live = new Set(response.targetInfos.map((info) => info.targetId));
    // A response predating a concurrently created/registered page cannot prune its alias.
    for (const [id, record] of observed)
      if (!live.has(id) && this.nativeTargets.get(id) === record) this.nativeTargets.delete(id);
  }
  private async closeNativeOrphans(attachment: Attachment): Promise<void> {
    const session = await this.nativeSession();
    const publicIds = new Set([...this.targets.values()].map((target) => target.nativeId));
    await Promise.all(
      [...this.nativeTargets]
        .filter(([id, target]) => target.attachment === attachment && !publicIds.has(id))
        .map(async ([id]) => {
          // The ID was resolved by actual opener ancestry in this exact owned browser.
          // A failed/absent close acknowledgment is reconciled by getTargets below, not replay.
          await session.send("Target.closeTarget", { targetId: id });
        })
    );
  }
  private correlationKey(request: Readonly<BrowserContextRequest>): string {
    return `${request.attachmentId}\0${request.correlationId}`;
  }
  /** Pending outcome inspection is NOT admission. It remains truthful after target retirement. */
  executionRequest(
    authority: object,
    rawRequest: unknown
  ): {
    readonly request: Readonly<BrowserContextRequest>;
    readonly pending: boolean;
  } {
    this.bound().owner.admit(authority);
    if (!ownerData(BrowserContextRequestSchema, rawRequest))
      throw new OwnerTargetError("BROWSER_CONTEXT_INVALID");
    const pending = this.pendingCorrelations.get(this.correlationKey(rawRequest));
    if (pending !== undefined && pending.authority === authority)
      return { request: pending.request, pending: true };
    return { request: this.validate(authority, rawRequest), pending: false };
  }
  /** No callback entry on pre-abort, but a valid own request must withdraw its old arm. */
  cancelDialogPolicy(authority: object, rawRequest: unknown): void {
    const request = this.validate(authority, rawRequest);
    const attachment = this.attachment(authority, request.attachmentId);
    attachment.dialogs.withdraw(
      request.targetId === null ? undefined : this.target(attachment, request.targetId).page
    );
  }
  /** Trusted callback scope: pass ACTUAL work, never a timeout/cancellation race wrapper. */
  async run<T>(
    authority: object,
    rawRequest: unknown,
    operation: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    const admission = this.executionRequest(authority, rawRequest);
    if (admission.pending) throw new OwnerTargetError("BROWSER_EXECUTION_DUPLICATE");
    const request = admission.request;
    let finish = () => {};
    const settled = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const invocation: Invocation = {
      authority,
      request,
      attachment: this.attachment(authority, request.attachmentId),
      settled,
      active: true,
    };
    const key = this.correlationKey(request);
    // Synchronous admission is registry-wide, including independently constructed executors.
    this.pendingCorrelations.set(key, invocation);
    invocation.attachment.operations.add(invocation);
    try {
      return await this.invocations.run(invocation, () => {
        if (request.operation === "browser_handle_dialog") return operation();
        const page =
          request.targetId === null
            ? undefined
            : this.target(invocation.attachment, request.targetId).page;
        // Inside actual registry work, not its timeout/cancellation response wrapper.
        return invocation.attachment.dialogs.run(page, request.operation, signal, operation, () => {
          this.validate(authority, request);
        });
      });
    } finally {
      invocation.active = false;
      invocation.attachment.operations.delete(invocation);
      this.pendingCorrelations.delete(key);
      finish();
    }
  }
  private current(pageRequired: boolean): {
    invocation: Invocation;
    context: TrustedBrowserContext;
    target: Target | null;
  } {
    const invocation = this.invocations.getStore();
    if (invocation === undefined || !invocation.active)
      throw new OwnerTargetError("BROWSER_EXECUTION_CONTEXT_REQUIRED");
    const { owner, boundary } = this.bound();
    owner.admit(invocation.authority);
    const { context } = boundary.authorize(invocation.authority, {
      ...invocation.request,
      targetId: pageRequired ? invocation.request.targetId : null,
    });
    this.attachment(invocation.authority, invocation.request.attachmentId);
    if (pageRequired && invocation.request.targetId === null)
      throw new OwnerTargetError("BROWSER_TARGET_REQUIRED");
    const target =
      pageRequired && invocation.request.targetId !== null
        ? this.target(invocation.attachment, invocation.request.targetId)
        : null;
    return { invocation, context, target };
  }
  private requireOperation(...operations: string[]): void {
    const { invocation } = this.current(false);
    if (!operations.includes(invocation.request.operation))
      throw new OwnerTargetError("BROWSER_OPERATION_DENIED");
  }
  private page(): Page {
    const { target } = this.current(true);
    if (target === null) throw new OwnerTargetError("BROWSER_TARGET_REQUIRED");
    return target.page;
  }
  private track(
    page: Page,
    attachment: Attachment | null,
    retained: string | null = null,
    groupId: string = randomUUID(),
    nativeId: string
  ): Target {
    if (this.pages.has(page)) throw new OwnerTargetError("BROWSER_TARGET_DUPLICATE");
    const target: Target = {
      id: randomUUID(),
      page,
      groupId,
      nativeId,
      attachment,
      retained,
      ready: false,
    };
    this.nativeTargets.set(nativeId, { attachment, retained, groupId });
    this.targets.set(target.id, target);
    this.pages.set(page, target);
    attachment?.targets.add(target);
    if (retained !== null) this.retained.get(retained)?.add(target);
    attachment?.dialogs.add(page);
    page.once("close", () => this.forget(target));
    return target;
  }
  private forget(target: Target): void {
    this.targets.delete(target.id);
    target.attachment?.dialogs.detach(target.page);
    target.attachment?.targets.delete(target);
    if (target.attachment?.active === target.id) target.attachment.active = null;
    if (target.retained !== null) {
      const group = this.retained.get(target.retained);
      group?.delete(target);
      if (group?.size === 0) this.retained.delete(target.retained);
    }
    target.ready = false;
  }
  private adoptPublished(page: Page): Promise<void> {
    const existing = this.adopting.get(page);
    if (existing !== undefined) return existing;
    const admission = (async () => {
      if (this.pages.has(page) || page.isClosed()) return;
      const info = await this.nativeInfo(page);
      // Explicit newPage/host pages have no opener and are never claimed by enumeration.
      if (info.openerId === undefined) return;
      await this.refreshNative();
      const native = this.nativeTargets.get(info.targetId);
      if (native === undefined || this.pages.has(page)) return;
      let target: Target | undefined;
      try {
        target = this.track(
          page,
          native.attachment,
          native.retained,
          native.groupId,
          info.targetId
        );
        if (native.attachment !== null)
          this.attachment(native.attachment.authority, native.attachment.id);
        const owner = this.bound().owner;
        owner.assertTargetCustody();
        const browser = owner.targetBrowser();
        await browser.guards.guardPage(page);
        owner.assertTargetCustody();
        if (target.attachment !== null)
          this.attachment(target.attachment.authority, target.attachment.id);
        browser.guards.markReady(page);
        target.ready = true;
      } catch {
        await page.close().catch(() => {});
        if (target !== undefined && page.isClosed()) this.forget(target);
      }
    })();
    this.adopting.set(page, admission);
    return admission;
  }
  /** Host admission only: exactly one initial blank target, without a new_page tool grant.
   * Never called as a stale-target repair or after close. */
  async initialize(authority: object, attachmentId: string): Promise<void> {
    const attachment = this.attachment(authority, attachmentId);
    if (attachment.targets.size !== 0 || attachment.births.size !== 0)
      throw new OwnerTargetError("BROWSER_TARGET_DUPLICATE");
    await this.allocatePage(authority, attachment, () => this.attachment(authority, attachmentId));
  }
  private async createPage(url?: string): Promise<{ pageId: string; url: string }> {
    this.requireOperation("browser_new_page");
    const { invocation, context } = this.current(false);
    const normalized = url === undefined ? undefined : this.navigation(context, url);
    return this.allocatePage(
      invocation.authority,
      invocation.attachment,
      () => this.current(false),
      normalized
    );
  }
  private async allocatePage(
    authority: object,
    attachment: Attachment,
    validate: () => unknown,
    normalized?: string
  ): Promise<{ pageId: string; url: string }> {
    const { owner } = this.bound();
    const browser = owner.browserFor(authority);
    const birth = (async () => {
      await this.nativeSession();
      validate();
      const page = await browser.context.newPage();
      try {
        const nativeId = (await this.nativeInfo(page)).targetId;
        const target = this.track(page, attachment, null, randomUUID(), nativeId);
        validate();
        await browser.guards.guardPage(page);
        validate();
        browser.guards.markReady(page);
        target.ready = true;
        attachment.active = target.id;
        if (normalized !== undefined)
          await page.goto(normalized, { waitUntil: "domcontentloaded" });
        validate();
        return { pageId: target.id, url: page.url() };
      } catch (error) {
        await page.close().catch(() => {});
        throw error;
      }
    })();
    attachment.births.add(birth);
    try {
      return await birth;
    } finally {
      attachment.births.delete(birth);
    }
  }
  private navigation(context: TrustedBrowserContext, url: string): string {
    const normalized = normalizeNavigationUrl(url);
    const decision = authorizeNetworkUrl(context.policy.policy, normalized);
    if (!decision.allowed) throw new OwnerTargetError(decision.reasonCode);
    return normalized;
  }
  private async closeTarget(
    id: string,
    allowLast: boolean
  ): Promise<{ closed: boolean; remainingPages: number }> {
    this.requireOperation(allowLast ? "browser_close" : "browser_close_page");
    const { invocation } = this.current(true);
    if (id !== invocation.request.targetId) throw new OwnerTargetError("BROWSER_TARGET_DENIED");
    const target = this.target(invocation.attachment, id);
    if (!allowLast && invocation.attachment.targets.size <= 1)
      throw new OwnerTargetError("BROWSER_LAST_TARGET");
    await target.page.close();
    if (!target.page.isClosed()) throw new OwnerTargetError("BROWSER_TARGET_CLOSE_UNCONFIRMED");
    this.forget(target);
    return { closed: true, remainingPages: invocation.attachment.targets.size };
  }
  captureRetirement(authority: object, attachmentId: string): OwnerAttachmentLease {
    const attachment = this.attachment(authority, attachmentId);
    return Object.freeze({
      attachmentId,
      status: () => attachment.phase,
      retire: (reason: "detach" | "cancel" | "disconnect" | "complete") =>
        this.retire(attachment, reason),
    });
  }
  retireAuthorized(
    authority: object,
    attachmentId: string,
    reason: "detach" | "cancel" | "disconnect" | "complete"
  ): Promise<OwnerRetirement> {
    return this.retire(this.attachment(authority, attachmentId), reason);
  }
  private async retire(
    attachment: Attachment,
    reason: OwnerRetirement["reason"]
  ): Promise<OwnerRetirement> {
    if (
      this.attachments.get(attachment.id) !== attachment ||
      attachment.phase === "retired" ||
      attachment.phase === "retiring"
    )
      throw new OwnerTargetError("BROWSER_ATTACHMENT_DENIED");
    const alreadyClosed =
      [...attachment.targets].every((target) => target.page.isClosed()) &&
      attachment.births.size === 0;
    attachment.phase = "retiring"; // fence first; later births/popups close rather than rebind
    attachment.dialogs.retire();
    attachment.active = null;
    const cleanup = (async () => {
      if (!alreadyClosed) this.bound().owner.assertTargetCustody();
      const settled = Promise.all([...attachment.operations].map((operation) => operation.settled));
      if (
        alreadyClosed &&
        (this.bound().owner.status().phase === "stopped" ||
          ![...this.nativeTargets.values()].some((native) => native.attachment === attachment))
      ) {
        await settled;
        await attachment.dialogs.dispose();
        return;
      }
      await this.refreshNative();
      await this.closeNativeOrphans(attachment);
      await Promise.all(
        [...attachment.targets].map(async (target) => {
          await target.page.close();
        })
      );
      await Promise.allSettled([...attachment.births]);
      // Closing a Page cannot stop a captured BrowserContext mutation. Observe the callback's
      // actual settlement before cleanup can be confirmed; timeout only stops waiting.
      await settled;
      await this.refreshNative();
      await this.closeNativeOrphans(attachment);
      await Promise.all(
        [...attachment.targets].map(async (target) => {
          await target.page.close();
        })
      );
      await this.refreshNative();
      if ([...this.nativeTargets.values()].some((target) => target.attachment === attachment))
        throw new OwnerTargetError("BROWSER_TARGET_CLOSE_UNCONFIRMED");
      if ([...attachment.targets].some((target) => !target.page.isClosed()))
        throw new OwnerTargetError("BROWSER_TARGET_CLOSE_UNCONFIRMED");
      await attachment.dialogs.dispose();
    })();
    const confirmed = await observedWithin(cleanup, this.retirementMs);
    attachment.phase = confirmed ? "retired" : "unresolved";
    if (confirmed) this.attachments.delete(attachment.id);
    return Object.freeze({
      attachmentId: attachment.id,
      reason,
      cleanup: confirmed ? "confirmed" : "unresolved",
    });
  }
  /** Host attention seam: removes worker access immediately, preserves the exact live page.
   * This is NOT a successful access observation or workflow-resume receipt. */
  async retain(authority: object, request: BrowserContextRequest): Promise<string> {
    const validated = this.validate(authority, request);
    const attachment = this.attachment(authority, validated.attachmentId);
    if (validated.targetId === null) throw new OwnerTargetError("BROWSER_TARGET_REQUIRED");
    const target = this.target(attachment, validated.targetId);
    await this.refreshNative();
    this.validate(authority, request);
    const group = [...attachment.targets].filter(
      (candidate) => candidate.groupId === target.groupId
    );
    // Related windows retain JS opener references. Move the complete opener group, and
    // refuse transfer while a callback or popup admission could still hold its old custody.
    if (
      group.some((candidate) => !candidate.ready) ||
      [...attachment.operations].some(
        (operation) =>
          operation.request.targetId !== null &&
          group.some((candidate) => candidate.id === operation.request.targetId)
      )
    )
      throw new OwnerTargetError("BROWSER_RETENTION_BUSY");
    if (
      attachment.births.size !== 0 ||
      [...this.nativeTargets.entries()].some(
        ([id, native]) =>
          native.groupId === target.groupId && !group.some((candidate) => candidate.nativeId === id)
      )
    )
      throw new OwnerTargetError("BROWSER_RETENTION_BUSY");
    const retentionId = randomUUID();
    for (const native of this.nativeTargets.values())
      if (native.groupId === target.groupId) {
        native.attachment = null;
        native.retained = retentionId;
      }
    this.retained.set(retentionId, new Set(group));
    for (const candidate of group) {
      attachment.dialogs.detach(candidate.page);
      attachment.targets.delete(candidate);
      if (attachment.active === candidate.id) attachment.active = null;
      candidate.attachment = null;
      candidate.retained = retentionId;
    }
    return retentionId;
  }
  /** Host-only transfer creates fresh target IDs. Caller still owes a fresh access observation. */
  transfer(retentionId: string, authority: object, attachmentId: string): readonly string[] {
    const attachment = this.attachment(authority, attachmentId);
    const retained = this.retained.get(retentionId);
    if (retained === undefined || retained.size === 0)
      throw new OwnerTargetError("BROWSER_RETENTION_DENIED");
    const live = [...retained];
    if (live.some((target) => target.page.isClosed() || !target.ready))
      throw new OwnerTargetError("BROWSER_RETENTION_DENIED");
    this.retained.delete(retentionId);
    for (const native of this.nativeTargets.values())
      if (native.retained === retentionId) {
        native.attachment = attachment;
        native.retained = null;
      }
    return live.map((old) => {
      this.targets.delete(old.id);
      const target: Target = { ...old, id: randomUUID(), attachment, retained: null };
      this.targets.set(target.id, target);
      this.pages.set(target.page, target);
      attachment.targets.add(target);
      attachment.dialogs.add(target.page);
      // The old close observer must not leave the new identity live after page closure.
      target.page.once("close", () => this.forget(target));
      return target.id;
    });
  }
  /** A typed manager view reuses every existing callback; it cannot select a sibling/global page. */
  view(outputDir: string, processCeilingMode: NetworkPolicy["mode"]): BrowserToolManager {
    return {
      controlDialog: async (action, promptText, signal) => {
        this.requireOperation("browser_handle_dialog");
        const { invocation, target } = this.current(true);
        if (target === null) throw new OwnerTargetError("BROWSER_TARGET_REQUIRED");
        const { authority, request, attachment } = invocation;
        return attachment.dialogs.control(target.page, action, promptText, signal, () => {
          this.validate(authority, request);
        });
      },
      getPage: async () => this.page(),
      navigate: async (url, waitUntil = "domcontentloaded", timeout) => {
        this.requireOperation("browser_navigate");
        const { context } = this.current(true);
        const normalized = this.navigation(context, url);
        const page = this.page(),
          start = Date.now();
        const response = await page.goto(normalized, {
          waitUntil,
          ...(timeout === undefined ? {} : { timeout }),
        });
        return {
          url: page.url(),
          title: await page.title(),
          status: response?.status() ?? 0,
          loadTimeMs: Date.now() - start,
        };
      },
      snapshot: async () => {
        this.requireOperation(
          "browser_snapshot",
          "browser_navigate",
          "browser_navigate_back",
          "browser_navigate_forward",
          "browser_reload"
        );
        return snapshotPage(this.page());
      },
      screenshot: async (options) => {
        this.requireOperation("browser_screenshot");
        return screenshotPage(this.page(), options, outputDir, "owned");
      },
      resize: async (width, height) => {
        this.requireOperation("browser_resize");
        await this.page().setViewportSize({ width, height });
      },
      newPage: (url) => this.createPage(url),
      closePage: (id) => this.closeTarget(id, false),
      close: async () => {
        const { invocation } = this.current(true);
        if (invocation.request.targetId === null)
          throw new OwnerTargetError("BROWSER_TARGET_REQUIRED");
        await this.closeTarget(invocation.request.targetId, true);
      },
      switchTab: (id) => {
        this.requireOperation("browser_switch_tab");
        const { invocation } = this.current(true);
        if (id !== invocation.request.targetId) throw new OwnerTargetError("BROWSER_TARGET_DENIED");
        const target = this.target(invocation.attachment, id);
        invocation.attachment.active = id;
        return { pageId: id, url: target.page.url(), title: "" };
      },
      listTabs: async () => {
        this.requireOperation("browser_list_tabs", "browser_close");
        const { invocation } = this.current(false);
        await this.refreshNative();
        await Promise.all(
          this.bound()
            .owner.targetBrowser()
            .context.pages()
            .map((page) => this.adoptPublished(page))
        );
        await Promise.allSettled([...invocation.attachment.births]);
        this.current(false);
        const tabs = await Promise.all(
          [...invocation.attachment.targets]
            .filter((target) => target.ready && !target.page.isClosed())
            .map(async (target) => ({
              pageId: target.id,
              url: target.page.url(),
              title: await target.page.title().catch(() => ""),
              isActive: target.id === invocation.attachment.active,
            }))
        );
        this.current(false);
        return { connected: true, tabs, activePageId: invocation.attachment.active };
      },
      safeErrorMessage: (error) =>
        error instanceof OwnerTargetError || error instanceof BrowserPolicyViolationError
          ? error.code
          : "BROWSER_OWNER_ACTION_FAILED: Observe the owned target before any further mutation; do not blindly retry.",
      getPolicyStatus: () => {
        const { context } = this.current(false);
        return {
          mode: context.policy.policy.mode,
          canonicalPatterns:
            context.policy.policy.mode === "allow"
              ? context.policy.policy.patterns.map((pattern) => pattern.canonical)
              : [],
          scopeTag: this.bound().owner.generation,
          invocationPolicyPresent: context.policy.invocationPolicyPresent,
          processCeilingMode,
        };
      },
      restrictedOperationDenial: (operation) => {
        const { invocation } = this.current(false);
        try {
          this.bound().owner.browserFor(invocation.authority).assertOperationAllowed(operation);
        } catch (error) {
          if (error instanceof BrowserPolicyViolationError) return error;
          throw error;
        }
        if (operation !== "page-request-routing")
          return new BrowserPolicyViolationError(
            "BROWSER_PERSISTENT_OPERATION_UNSUPPORTED",
            "Use an explicitly authorized disposable browser for this operation."
          );
        return null;
      },
      getRawBrowser: () => {
        throw new OwnerTargetError("BROWSER_PERSISTENT_OPERATION_UNSUPPORTED");
      },
    };
  }
}
