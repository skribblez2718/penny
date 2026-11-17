import { createHash, randomUUID } from "node:crypto";
import {
  constants,
  openSync,
  closeSync,
  fstatSync,
  lstatSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { Type, type Static } from "typebox";
import { parseFrontmatter } from "@earendil-works/pi-coding-agent";
import { OwnerSqliteDatabase } from "../../../apps/orchestration/dist/state/owner-sqlite.js";
import { resolvePennyStateRoot } from "../../../apps/orchestration/dist/state/paths.js";
import { discoverAgents } from "../subagent/agents.js";
import { OwnerId, ProfileOwnerError, assertPrivateDirectory, ownerData } from "./owner-state.js";
import { BrowserRoleSchema, type BrowserRole } from "./trusted-context.js";
import { BROWSER_CORE_TOOLS, BROWSER_TOOL_GROUPS } from "./tool-loading.js";

const browserTools = new Set([...BROWSER_CORE_TOOLS, ...Object.values(BROWSER_TOOL_GROUPS).flat()]);
const BindingSchema = Type.Object(
  {
    version: Type.Literal(1),
    namespace: OwnerId,
    role: BrowserRoleSchema,
    memberIdentity: Type.String({ pattern: "^[a-f0-9]{64}$" }),
  },
  { additionalProperties: false }
);
export type ProvisionedBrowserRole = Static<typeof BindingSchema>;
export interface BrowserRoleProvisioningOptions {
  readonly stateRoot?: string;
  readonly namespace: string;
  /** Trusted host-selected discovery location. Never the worker cwd or a message field. */
  readonly catalogCwd: string;
  /** Actual primary surface supplied by the trusted primary host, never inferred from env. */
  readonly primaryTools: readonly string[];
}
function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function eligible(tools: readonly string[]): void {
  if (
    tools.length === 0 ||
    new Set(tools).size !== tools.length ||
    !tools.some((tool) => browserTools.has(tool))
  )
    throw new ProfileOwnerError("BROWSER_ROLE_INELIGIBLE");
}
/** Authentication custody only. YAML/discovery remains the sole tool authority; no roster is stored. */
export class BrowserRoleBindings implements Disposable {
  private readonly sql: OwnerSqliteDatabase;
  private readonly options: BrowserRoleProvisioningOptions;
  constructor(
    options: BrowserRoleProvisioningOptions,
    mode: "provision" | "existing" = "existing"
  ) {
    if (
      !ownerData(Type.Object({ namespace: OwnerId }, { additionalProperties: false }), {
        namespace: options.namespace,
      })
    )
      throw new ProfileOwnerError("BROWSER_PROFILE_IDENTITY_INVALID");
    this.options = Object.freeze({
      ...options,
      primaryTools: Object.freeze([...options.primaryTools]),
    });
    try {
      const root = options.stateRoot ?? resolvePennyStateRoot();
      assertPrivateDirectory(root);
      this.sql = new OwnerSqliteDatabase({
        directory: root,
        databaseName: "browser-bindings.db",
        label: "Browser authentication bindings",
        mode,
      });
      if (mode === "provision")
        this.sql.db.exec(
          "CREATE TABLE IF NOT EXISTS browser_bindings (namespace TEXT NOT NULL, selector TEXT NOT NULL, record TEXT NOT NULL, PRIMARY KEY(namespace, selector)) STRICT"
        );
    } catch {
      throw new ProfileOwnerError("BROWSER_BINDING_STATE_UNAVAILABLE");
    }
  }
  private member(
    selector: { readonly kind: "primary" } | { readonly kind: "catalog"; readonly name: string }
  ): { identity: string; tools: readonly string[]; filePath?: string } {
    try {
      if (selector.kind === "primary") {
        eligible(this.options.primaryTools);
        // The explicit namespace is the primary identity, not absence of a worker label.
        return {
          identity: digest(["primary", this.options.namespace]),
          tools: this.options.primaryTools,
        };
      }
      const discovered = discoverAgents(this.options.catalogCwd, "project");
      const member = discovered.agents.find((agent) => agent.name === selector.name);
      if (
        member === undefined ||
        discovered.projectAgentsDir === null ||
        member.source !== "project"
      )
        throw new Error("Missing member");
      eligible(member.tools);
      const directory = realpathSync(discovered.projectAgentsDir);
      const file = join(directory, `${member.name}.md`);
      // Do not silently adopt symlink retargeting or a different selected namespace.
      if (realpathSync(member.filePath) !== file || lstatSync(member.filePath).isSymbolicLink())
        throw new Error("Changed member");
      const parent = lstatSync(directory, { bigint: true });
      const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stat = fstatSync(fd, { bigint: true });
        if (!stat.isFile() || stat.nlink !== 1n) throw new Error("Invalid member");
        const content = readFileSync(fd, "utf8");
        const { frontmatter } = parseFrontmatter<Record<string, unknown>>(content);
        const rawTools: unknown = frontmatter.tools;
        const parsedTools =
          typeof rawTools === "string" ? rawTools.split(",").map((tool) => tool.trim()) : rawTools;
        if (
          frontmatter.name !== member.name ||
          !Array.isArray(parsedTools) ||
          parsedTools.length !== member.tools.length ||
          parsedTools.some((tool: unknown, index: number) => tool !== member.tools[index])
        )
          throw new Error("Concurrent catalog change");
        const after = fstatSync(fd, { bigint: true });
        if (stat.ctimeNs !== after.ctimeNs || stat.size !== after.size)
          throw new Error("Concurrent catalog change");
        // Conservative generation: ANY edit/replacement requires explicit operator assessment.
        // dev/ino + birth/ctime detect remove/recreate even when identical text is restored.
        const identity = digest([
          directory,
          String(parent.dev),
          String(parent.ino),
          String(parent.birthtimeNs),
          file,
          String(stat.dev),
          String(stat.ino),
          String(stat.birthtimeNs),
          String(stat.ctimeNs),
          digest(content),
        ]);
        return { identity, tools: Object.freeze([...member.tools]), filePath: file };
      } finally {
        closeSync(fd);
      }
    } catch (error) {
      if (error instanceof ProfileOwnerError) throw error;
      throw new ProfileOwnerError("BROWSER_ROLE_UNAVAILABLE");
    }
  }
  private selector(
    role: { readonly kind: "primary" } | { readonly kind: "catalog"; readonly name: string }
  ): string {
    return role.kind === "primary" ? "primary" : `catalog:${role.name}`;
  }
  private read(selector: string): ProvisionedBrowserRole | null {
    this.sql.assertCustody();
    const row = this.sql.db
      .prepare("SELECT record FROM browser_bindings WHERE namespace=? AND selector=?")
      .get(this.options.namespace, selector);
    if (row === undefined) return null;
    const value: unknown = typeof row.record === "string" ? JSON.parse(row.record) : null;
    if (!ownerData(BindingSchema, value) || value.namespace !== this.options.namespace)
      throw new ProfileOwnerError("BROWSER_BINDING_STATE_INVALID");
    return value;
  }
  provision(
    selector: { readonly kind: "primary" } | { readonly kind: "catalog"; readonly name: string }
  ): ProvisionedBrowserRole {
    const member = this.member(selector);
    return this.sql.transaction(() => {
      const old = this.read(this.selector(selector));
      if (old !== null) {
        if (old.memberIdentity !== member.identity)
          throw new ProfileOwnerError("BROWSER_MEMBER_GENERATION_CHANGED");
        return old;
      }
      const role: BrowserRole =
        selector.kind === "primary"
          ? { kind: "primary", bindingId: randomUUID() }
          : { kind: "catalog", name: selector.name, bindingId: randomUUID() };
      const value: ProvisionedBrowserRole = {
        version: 1,
        namespace: this.options.namespace,
        role,
        memberIdentity: member.identity,
      };
      if (!ownerData(BindingSchema, value))
        throw new ProfileOwnerError("BROWSER_PROFILE_IDENTITY_INVALID");
      this.sql.db
        .prepare("INSERT INTO browser_bindings VALUES (?, ?, ?)")
        .run(this.options.namespace, this.selector(selector), JSON.stringify(value));
      return value;
    });
  }
  /** Read-only current-selector lookup. Never mints or reassigns a binding. */
  lookup(
    selector: { readonly kind: "primary" } | { readonly kind: "catalog"; readonly name: string },
    catalogFile?: string
  ): {
    readonly role: BrowserRole;
    readonly tools: readonly string[];
  } {
    if (catalogFile !== undefined && this.member(selector).filePath !== realpathSync(catalogFile))
      throw new ProfileOwnerError("BROWSER_PROFILE_FOREIGN");
    const binding = this.read(this.selector(selector));
    if (binding === null) throw new ProfileOwnerError("BROWSER_ROLE_BINDING_MISSING");
    return this.resolve(binding.role);
  }
  resolve(role: Readonly<BrowserRole>): {
    readonly role: BrowserRole;
    readonly tools: readonly string[];
  } {
    const member = this.member(role);
    const binding = this.read(this.selector(role));
    if (binding === null) throw new ProfileOwnerError("BROWSER_ROLE_BINDING_MISSING");
    if (
      binding.memberIdentity !== member.identity ||
      binding.role.kind !== role.kind ||
      binding.role.bindingId !== role.bindingId ||
      (binding.role.kind === "catalog" &&
        (role.kind !== "catalog" || binding.role.name !== role.name))
    )
      throw new ProfileOwnerError("BROWSER_MEMBER_GENERATION_CHANGED");
    return { role: binding.role, tools: member.tools };
  }
  close(): void {
    this.sql.close();
  }
  [Symbol.dispose](): void {
    this.close();
  }
}
