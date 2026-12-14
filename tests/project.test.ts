import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { Project, Conflict } from "../src/project.js";
import { examples } from "../web/examples.js";
import { editPlan } from "../src/tools.js";
import { compile } from "../src/blueprint.js";

test("snapshots survive restart and reject stale writes from competing clients", async () => {
  const home = await mkdtemp(join(tmpdir(), "BuildMC history "));
  try {
    const a = new Project(home),
      b = new Project(home);
    const first = a.publish({ baseRevision: 0, source: "MCP", plan: examples[1].plan });
    const stale = { baseRevision: 0, source: "MCP", plan: examples[2].plan };
    expect(() => a.publish(stale)).toThrow(Conflict);
    expect(() => b.publish(stale)).toThrow(Conflict);
    expect(() =>
      a.publish({ ...stale, baseRevision: 1, plan: { ...examples[2].plan, size: [1, 1, 1] } }),
    ).toThrow(/越界/);
    const reopened = new Project(home);
    expect(reopened.current).toEqual(first);
    reopened.publish({ ...stale, baseRevision: 1 });
    const restored = new Project(home);
    expect(restored.recent().map((r) => r.revision)).toEqual([2, 1]);
    expect(restored.read(1)).toEqual(first);
    expect(restored.read(0).plan).toEqual(examples[0].plan);
    expect(() => restored.read(-1)).toThrow();
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("replacing a roof preserves the lower layers and leaves the original immutable", () => {
  const plan = compile({
    name: "屋顶",
    size: [7, 7, 7],
    ops: [
      { op: "walls", from: [1, 0, 1], to: [6, 4, 6], block: "oak_planks" },
      { op: "gableZ", from: [0, 4, 0], to: [7, 7, 7], block: "deepslate_tiles" },
    ],
  }).plan;
  const next = editPlan(plan, {
    baseRevision: 1,
    replace: [{ index: 1, operation: { ...plan.ops[1], block: "brick_block" } }],
  });
  const old = compile(plan),
    changed = compile(next);
  expect(old.counts.deepslate_tiles).toBe(49);
  expect(changed.counts.brick_block).toBe(49);
  expect(old.volume.blockLayersBottomToTop.slice(0, 4)).toEqual(
    changed.volume.blockLayersBottomToTop.slice(0, 4),
  );
  expect(() => editPlan(plan, { baseRevision: 1, remove: [1, 1] })).toThrow(/重复/);
  expect(() => editPlan(plan, { baseRevision: 1 })).toThrow(/变化/);
});

test("同名项目独立，重新打开后只更新对应项目，并拦截过期打开请求", () => {
  const p = new Project();
  const commit = (source: string, index: number) =>
    p.publish({ source, baseRevision: p.current.revision, plan: { ...examples[index].plan, name: "测试" } });
  commit("新建", 0);
  commit("对话修改", 1);
  commit("新建", 2);
  expect(p.files().files.map((f) => f.revision)).toEqual([3, 2]);
  p.open({ revision: 2, baseRevision: 3 });
  expect(p.current.plan.size).toEqual(examples[1].plan.size);
  commit("调整尺寸", 0);
  expect(p.files().files.map((f) => f.revision)).toEqual([5, 3]);
  expect(() => p.open({ revision: 2, baseRevision: 5 })).toThrow(Conflict);
  expect(() => p.open({ revision: 3, baseRevision: 4 })).toThrow(Conflict);
});
