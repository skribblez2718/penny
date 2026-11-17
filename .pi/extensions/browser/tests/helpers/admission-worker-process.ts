import { Socket } from "node:net";
import {
  BrowserOwnerClient,
  receiveBrowserOwnerBootstrap,
} from "../../../../../apps/orchestration/dist/browser-owner-client.js";
import { admissionChannelPolicy } from "./owner-admission-fixture.js";
import { Type } from "typebox";
import { Value } from "typebox/value";

const Command = Type.Object(
  {
    id: Type.Integer(),
    command: Type.String(),
    operation: Type.Optional(Type.String()),
    targetId: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    params: Type.Optional(Type.Unknown()),
    actionId: Type.Optional(Type.String()),
    correlationId: Type.Optional(Type.String()),
  },
  { additionalProperties: false }
);
async function main(): Promise<void> {
  const bootstrap = await receiveBrowserOwnerBootstrap(
    new Socket({ fd: 4, readable: true, writable: true }),
    admissionChannelPolicy
  );
  const client = await BrowserOwnerClient.connect(bootstrap);
  process.send?.({ id: 0, result: { ready: true, metadata: JSON.stringify(client) } });
  process.on("message", (value: unknown) => {
    if (!Value.Check(Command, value)) return;
    void (async () => {
      if (value.command === "close") {
        client.close();
        process.send?.({ id: value.id, result: { closed: true } });
        return;
      }
      if (value.command === "cancel" && value.actionId !== undefined)
        return client.cancel(value.actionId);
      if (value.command === "execute" && value.operation !== undefined)
        return client.execute(
          value.operation,
          value.targetId ?? null,
          value.params,
          value.correlationId
        );
      return client.request({ command: value.command });
    })().then(
      (result) => {
        if (result !== undefined) process.send?.({ id: value.id, result });
      },
      () =>
        process.send?.({
          id: value.id,
          result: { code: "BROWSER_HOST_RESPONSE_UNCONFIRMED", outcome: "ambiguous" },
        })
    );
  });
  process.once("disconnect", () => {
    client.close();
  });
}
void main().catch(() => {
  process.exitCode = 1;
  if (process.connected) process.disconnect?.();
});
