import assert from "node:assert/strict";
import test from "node:test";
import { CooperativeDroneScheduler, type CooperativeProgram } from "./cooperative-scheduler.ts";

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 5));

test("shared spawn executor assigns authoritative Drone IDs and wait_for returns task results", async () => {
  const dispatched: string[] = [];
  const scheduler = new CooperativeDroneScheduler(
    async (_droneId, name, args) => {
      dispatched.push(name);
      if (name === "wait_for") return args[0];
      return null;
    },
    8,
    async parentId => {
      assert.equal(parentId, 0);
      return 41;
    },
  );

  function* child(): CooperativeProgram {
    yield { type: "api", name: "move", args: [] };
    return "child-result";
  }
  function* root(): CooperativeProgram {
    const handle = yield { type: "spawn", program: child() };
    assert.equal(handle, 41);
    const result = yield { type: "wait-for", droneId: 41 };
    assert.equal(result, "child-result");
    return "root-result";
  }

  scheduler.spawnRoot(root());
  await scheduler.run();

  assert.deepEqual(dispatched, ["move", "wait_for"]);
  assert.deepEqual(
    scheduler.snapshots().map(task => [task.id, task.state]),
    [[0, "completed"], [41, "completed"]],
  );
});

test("API dispatch is serialized while ready tasks continue to receive turns", async () => {
  let inFlight = 0;
  let maximumInFlight = 0;
  const events: string[] = [];
  const scheduler = new CooperativeDroneScheduler(async (droneId, name) => {
    inFlight += 1;
    maximumInFlight = Math.max(maximumInFlight, inFlight);
    events.push("api-start:" + droneId + ":" + name);
    await tick();
    events.push("api-end:" + droneId + ":" + name);
    inFlight -= 1;
    return null;
  }, 8, async () => 7);

  function* child(): CooperativeProgram {
    events.push("child-ready");
    yield { type: "api", name: "child-action", args: [] };
    return null;
  }
  function* root(): CooperativeProgram {
    yield { type: "spawn", program: child() };
    events.push("root-ready");
    yield { type: "api", name: "root-action", args: [] };
    return null;
  }

  scheduler.spawnRoot(root());
  await scheduler.run();

  assert.equal(maximumInFlight, 1);
  assert.ok(events.indexOf("child-ready") >= 0);
  assert.ok(events.indexOf("root-ready") >= 0);
  assert.ok(events.indexOf("root-ready") < events.indexOf("api-end:7:child-action"));
  assert.ok(events.indexOf("child-ready") < events.indexOf("api-end:7:child-action"));
});

test("the root counts toward the total Drone cap and rejected child generators are closed", async () => {
  let closed = false;
  const scheduler = new CooperativeDroneScheduler(
    async () => null,
    1,
    async () => { throw new Error("Spawn executor must not be called at capacity."); },
  );

  const childProgram = {
    next: () => ({ done: false as const, value: { type: "checkpoint" as const } }),
    return: () => {
      closed = true;
      return { done: true as const, value: undefined };
    },
    throw: () => ({ done: true as const, value: undefined }),
    [Symbol.iterator]() { return this; },
  } as CooperativeProgram;
  function* root(): CooperativeProgram {
    const handle = yield { type: "spawn", program: childProgram };
    assert.equal(handle, null);
    return null;
  }

  scheduler.spawnRoot(root());
  await scheduler.run();
  assert.equal(closed, true);
  assert.equal(scheduler.count, 1);
});

test("cancellation waits for an in-flight spawn and closes its unstarted program", async () => {
  const spawnResolver: { current: ((id: number) => void) | null } = { current: null };
  let closed = false;
  const childProgram = {
    next: () => ({ done: false as const, value: { type: "checkpoint" as const } }),
    return: () => {
      closed = true;
      return { done: true as const, value: undefined };
    },
    throw: () => ({ done: true as const, value: undefined }),
    [Symbol.iterator]() { return this; },
  } as CooperativeProgram;
  const scheduler = new CooperativeDroneScheduler(
    async () => null,
    8,
    async () => new Promise<number>(resolve => { spawnResolver.current = resolve; }),
  );
  function* root(): CooperativeProgram {
    yield { type: "spawn", program: childProgram };
    return null;
  }

  scheduler.spawnRoot(root());
  const completion = scheduler.run();
  await tick();
  scheduler.cancel("test stop");
  spawnResolver.current?.(99);
  await completion;

  assert.equal(closed, true);
  assert.equal(scheduler.snapshots().find(task => task.id === 0)?.state, "cancelled");
  assert.equal(scheduler.snapshots().some(task => task.id === 99), false);
});

test("wait dependency cycles fail instead of deadlocking", async () => {
  const scheduler = new CooperativeDroneScheduler(
    async (_droneId, name, args) => name === "wait_for" ? args[0] : null,
    8,
    async () => 12,
  );

  function* child(): CooperativeProgram {
    yield { type: "wait-for", droneId: 0 };
    return null;
  }
  function* root(): CooperativeProgram {
    const childId = yield { type: "spawn", program: child() };
    yield { type: "wait-for", droneId: Number(childId) };
    return null;
  }

  scheduler.spawnRoot(root());
  await scheduler.run();
  assert.equal(scheduler.snapshots().find(task => task.id === 12)?.state, "cancelled");
  assert.equal(scheduler.snapshots().find(task => task.id === 0)?.state, "failed");
});


test("a failed parent does not cancel an independently running child", async () => {
  const scheduler = new CooperativeDroneScheduler(
    async () => {
      await tick();
      return "child-action-result";
    },
    8,
    async () => 17,
  );

  function* child(): CooperativeProgram {
    const result = yield { type: "api", name: "child-action", args: [] };
    assert.equal(result, "child-action-result");
    return "child-finished";
  }

  function* root(): CooperativeProgram {
    const childId = yield { type: "spawn", program: child() };
    assert.equal(childId, 17);
    throw new Error("parent failed after spawning");
  }

  scheduler.spawnRoot(root());
  await scheduler.run();

  assert.deepEqual(
    scheduler.snapshots().map(task => [task.id, task.state, task.error]),
    [
      [0, "failed", "parent failed after spawning"],
      [17, "completed", null],
    ],
  );
});
