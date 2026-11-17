// Controlled trusted-host fixture only. Not a primary/direct/registered adapter or production dispatcher.
import { PersistentLaunchError } from "../../persistent-launch.js";
import { Type } from "typebox";
import { ownerData, ProfileOwnerError } from "../../owner-state.js";
import {
  startOrReconnectProfileOwner,
  ProfileOwnerStartError,
  type PersistentProfileOwner,
} from "../../profile-owner.js";
import {
  listenProfileOwner,
  requestProfileOwner,
  type OwnerTransport,
  type OwnerClientCredential,
} from "../../owner-transport.js";
import {
  ownerHostFixture,
  ownerFixtureTransportPolicy,
  ownerFixtureIdentity,
} from "./owner-host-fixture.js";

const Boot = Type.Object(
  {
    id: Type.Integer(),
    action: Type.Literal("boot"),
    root: Type.String(),
    browserPath: Type.String(),
  },
  { additionalProperties: false }
);
const Command = Type.Object(
  {
    id: Type.Integer(),
    action: Type.Union([
      Type.Literal("status"),
      Type.Literal("login"),
      Type.Literal("auth"),
      Type.Literal("crash-browser"),
      Type.Literal("stop"),
      Type.Literal("close-exposure"),
      Type.Literal("reopen-exposure"),
      Type.Literal("revoke"),
    ]),
    origin: Type.Optional(Type.String()),
  },
  { additionalProperties: false }
);
const Client = Type.Object(
  {
    id: Type.Integer(),
    action: Type.Literal("client"),
    credential: Type.Object(
      { generation: Type.String(), token: Type.String() },
      { additionalProperties: false }
    ),
    operation: Type.Union([Type.Literal("status"), Type.Literal("attach"), Type.Literal("detach")]),
    attachmentId: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false }
);
let fixture: ReturnType<typeof ownerHostFixture> | null = null;
let owner: PersistentProfileOwner | null = null,
  transport: OwnerTransport | null = null;
let credentials: OwnerClientCredential[] = [];
function send(id: number, result: unknown): void {
  process.send?.({ id, result });
}
process.on("message", (message: unknown) => {
  void (async () => {
    let id = -1;
    try {
      if (ownerData(Boot, message)) {
        id = message.id;
        if (fixture !== null) throw new Error("Already booted");
        fixture = ownerHostFixture(message.root, {
          browserPath: message.browserPath,
          headless: true,
          timeout: 5000,
          ignoreHTTPSErrors: false,
        });
        const result = await startOrReconnectProfileOwner(fixture.options);
        if (result.kind === "existing") {
          send(id, {
            kind: result.kind,
            generation: result.discovery.generation,
            phase: result.lastKnownPhase,
          });
          return;
        }
        owner = result.owner;
        transport = await listenProfileOwner(owner, ownerFixtureTransportPolicy);
        credentials = fixture.authorities.map((authority) => {
          if (transport === null) throw new Error("No transport");
          return transport.grant(authority);
        });
        send(id, { kind: "owner", status: owner.status(), credentials });
        return;
      }
      if (ownerData(Client, message)) {
        id = message.id;
        if (fixture === null) throw new Error("Not booted");
        const result = await requestProfileOwner(
          { stateRoot: fixture.options.stateRoot, identity: ownerFixtureIdentity },
          message.credential,
          ownerFixtureTransportPolicy,
          message.operation,
          message.attachmentId
        );
        send(id, result);
        return;
      }
      if (!ownerData(Command, message)) throw new Error("Invalid fixture request");
      id = message.id;
      if (owner === null || fixture === null) throw new Error("Not owner");
      if (message.action === "status") send(id, owner.status());
      else if (message.action === "close-exposure") {
        await transport?.close();
        transport = null;
        send(id, owner.status());
      } else if (message.action === "reopen-exposure") {
        transport = await listenProfileOwner(owner, ownerFixtureTransportPolicy);
        credentials = fixture.authorities.map((authority) => {
          if (transport === null) throw new Error("No transport");
          return transport.grant(authority);
        });
        send(id, { status: owner.status(), credentials });
      } else if (message.action === "revoke") {
        fixture.revoke(0);
        send(id, { revoked: true });
      } else if (message.action === "crash-browser") {
        owner.browserFor(fixture.options.authority).process.kill("SIGKILL");
        send(id, { signaled: true });
      } else if (message.action === "stop") {
        const exit = await owner.stop();
        await transport?.close();
        transport = null;
        owner.disposeStopped();
        owner = null;
        send(id, { exit });
      } else {
        const url = new URL(message.origin ?? "invalid");
        if (
          url.protocol !== "http:" ||
          url.hostname !== "127.0.0.1" ||
          url.username ||
          url.password ||
          url.pathname !== "/"
        )
          throw new Error("Not controlled loopback");
        const browser = owner.browserFor(fixture.options.authority);
        const page = browser.initialPage;
        const response = await page.goto(`${url.origin}/${message.action}`);
        if (message.action === "login")
          await page.evaluate(() => localStorage.setItem("ownerPreference", "synthetic-dark"));
        send(id, {
          status: response?.status(),
          preference: await page.evaluate(() => localStorage.getItem("ownerPreference")),
          browserPid: browser.process.pid,
        });
      }
    } catch (error) {
      if (error instanceof ProfileOwnerStartError) owner = error.owner;
      send(id, {
        error:
          error instanceof ProfileOwnerError || error instanceof PersistentLaunchError
            ? error.code
            : "FIXTURE_OPERATION_FAILED",
      });
    }
  })();
});
process.on("disconnect", () => {
  void (async () => {
    if (owner !== null) {
      try {
        await owner.stop();
        await transport?.close();
        owner.disposeStopped();
      } catch {
        process.exitCode = 1;
      }
    }
  })();
});
