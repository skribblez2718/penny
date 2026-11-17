import { Socket } from "node:net";
import { Type } from "typebox";
import {
  BrowserOwnerFrames,
  validateBrowserOwnerChannelPolicy,
  OwnerSecretSchema,
} from "../../../apps/orchestration/dist/browser-owner-wire.js";
import { BrowserOwnerHost } from "./owner-host.js";
import { ProfileOwnerError, OwnerId, ownerData } from "./owner-state.js";

const LifecycleRequest = Type.Union([
  Type.Object(
    {
      id: OwnerId,
      command: Type.Literal("launch"),
      config: Type.Unknown(),
      controllerSecret: OwnerSecretSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      id: OwnerId,
      command: Type.Union([
        Type.Literal("stop"),
        Type.Literal("status"),
        Type.Literal("reconcile"),
      ]),
    },
    { additionalProperties: false }
  ),
]);
/** Executed only by the private launcher. No settings/env/.env lookup or automatic state creation. */
async function main(): Promise<void> {
  const text = process.argv[2];
  const policy: unknown = text === undefined ? null : JSON.parse(text);
  validateBrowserOwnerChannelPolicy(policy);
  const socket = new Socket({ fd: 3, readable: true, writable: true });
  let host: BrowserOwnerHost | null = null;
  let starting = false;
  const frames = new BrowserOwnerFrames(
    socket,
    policy,
    (value) => {
      if (!ownerData(LifecycleRequest, value)) {
        frames.close();
        return;
      }
      const id = value.id;
      const reply = (body: object) => {
        try {
          frames.send({ id, ...body });
        } catch {
          frames.close();
        }
      };
      if (value.command === "launch" && !starting) {
        starting = true;
        const secret = value.controllerSecret;
        void (async () => {
          try {
            host = new BrowserOwnerHost(value.config, secret);
            await host.start();
            reply({ code: "OK", endpoint: host.endpoint(), status: host.status() });
          } catch (error) {
            reply({
              code:
                error instanceof ProfileOwnerError ? error.code : "BROWSER_HOST_START_UNCONFIRMED",
            });
            // Retain the host on failure. The operator can explicitly reconcile/stop exact resources.
          }
        })();
      } else if (value.command === "stop" && host !== null) {
        const owned = host;
        void owned.stop().then(
          () => {
            reply({ code: "STOPPED" });
            socket.end();
          },
          () => reply({ code: "BROWSER_HOST_STOP_UNCONFIRMED" })
        );
      } else if (value.command === "reconcile" && host !== null) {
        void host.reconcileRetired().then(
          (result) => reply({ code: "OK", ...result }),
          () => reply({ code: "BROWSER_HOST_CLEANUP_UNCONFIRMED" })
        );
      } else if (value.command === "status" && host !== null) {
        try {
          reply({ code: "OK", status: host.status() });
        } catch {
          reply({ code: "BROWSER_HOST_STATUS_UNCONFIRMED" });
        }
      } else if (value.command === "stop" && starting && host === null) {
        reply({ code: "STOPPED" });
        socket.end();
      } else frames.close();
    },
    () => {
      /* Bootstrap/controller process loss is not operator stop. Owner custody remains. */
    }
  );
}
void main().catch(() => {
  process.exitCode = 1;
});
