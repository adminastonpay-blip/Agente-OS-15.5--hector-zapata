import test from "node:test";
import assert from "node:assert/strict";
import { consumeMissions } from "../src/queue/consumer.ts";

function makeMessage(body = { id: "mission-1" }) {
  const calls = { ack: 0, retry: 0 };
  return {
    body,
    ack() { calls.ack++; },
    retry() { calls.retry++; },
    calls,
  };
}

function makeEnv(fetchImpl: () => Promise<Response>) {
  return {
    SUPERVISOR: {
      idFromName(name: string) {
        assert.equal(name, "global-recovery");
        return "supervisor-id";
      },
      get(id: string) {
        assert.equal(id, "supervisor-id");
        return { fetch: fetchImpl };
      },
    },
  } as any;
}

test("queue consumer acknowledges only after Supervisor accepts the mission", async () => {
  const message = makeMessage();
  let requestUrl = "";
  let requestBody = "";
  const env = makeEnv(async (url, init) => {
    requestUrl = url;
    requestBody = String(init?.body);
    return new Response(null, { status: 202 });
  });

  await consumeMissions({ messages: [message] } as any, env);

  assert.equal(requestUrl, "https://do/assign-mission");
  assert.deepEqual(JSON.parse(requestBody), message.body);
  assert.deepEqual(message.calls, { ack: 1, retry: 0 });
});

test("queue consumer retries when Supervisor returns a non-success status", async () => {
  const message = makeMessage();
  await consumeMissions(
    { messages: [message] } as any,
    makeEnv(async () => new Response("unavailable", { status: 503 })),
  );
  assert.deepEqual(message.calls, { ack: 0, retry: 1 });
});

test("queue consumer retries when the Supervisor binding is absent", async () => {
  const message = makeMessage();
  await consumeMissions({ messages: [message] } as any, {} as any);
  assert.deepEqual(message.calls, { ack: 0, retry: 1 });
});

test("queue consumer retries when Supervisor fetch throws", async () => {
  const message = makeMessage();
  await consumeMissions(
    { messages: [message] } as any,
    makeEnv(async () => { throw new Error("temporary transport failure"); }),
  );
  assert.deepEqual(message.calls, { ack: 0, retry: 1 });
});
