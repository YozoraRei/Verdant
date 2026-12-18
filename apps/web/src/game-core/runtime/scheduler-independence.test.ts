import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CooperativeDroneScheduler, type CooperativeProgram } from "./cooperative-scheduler.ts";

function* act(name: string, times: number): CooperativeProgram {
  for (let i = 0; i < times; i += 1) yield { type: "api", name, args: [] };
  return null;
}

describe("independent Drone scheduling", () => {
  it("keeps other Drones acting while one Drone's action is pending", async () => {
    let fast = 0;
    const scheduler = new CooperativeDroneScheduler((_id, name, _args, signal) => {
      if (name === "slow") return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("stopped"))));
      fast += 1;
      return Promise.resolve(null);
    });
    scheduler.spawnRoot(act("slow", 1));
    scheduler.spawn(act("fast", 50));
    const run = scheduler.run();
    await new Promise(done => setTimeout(done, 100));
    assert.equal(fast, 50);
    scheduler.cancel();
    await run;
  });

  it("resumes Drones in simulated-tick order, not animation order", async () => {
    const order = async (delays: number[]) => {
      const log: number[] = [];
      const scheduler = new CooperativeDroneScheduler(async (id, name) => {
        if (name === "done") { log.push(id); return null; }
        await new Promise(done => setTimeout(done, delays[id]));
        scheduler.charge(id, id === 0 ? 200 : 100);
        return null;
      });
      const program = (): CooperativeProgram => (function* () {
        yield { type: "api", name: "act", args: [] };
        yield { type: "api", name: "done", args: [] };
        return null;
      })();
      scheduler.spawnRoot(program());
      scheduler.spawn(program());
      await scheduler.run();
      return log;
    };
    assert.deepEqual(await order([5, 30]), [1, 0]);
    assert.deepEqual(await order([30, 5]), [1, 0]);
  });

  it("lets a child finish after its parent fails", async () => {
    const scheduler = new CooperativeDroneScheduler(async () => null);
    scheduler.spawnRoot((function* (): CooperativeProgram {
      yield { type: "spawn", program: act("move", 5) };
      throw new Error("boom");
    })());
    await scheduler.run();
    assert.deepEqual(scheduler.snapshots().map(task => task.state), ["failed", "completed"]);
  });
});
