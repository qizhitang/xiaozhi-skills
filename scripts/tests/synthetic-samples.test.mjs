// 离线合成样本：和真实录制分开寻址，改技能正文不影响回放；样本里不许冒充真实录制
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { VcrCassetteStore, computeSyntheticRequestKey, computeVcrRequestKey } from "../lib/vcr-cassette.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sampleDir = join(root, "evals", "synthetic-samples");

const req = ({ name = "xiaozhi-demo", body = "正文一", env = "学生学段：初中。", user = "这道题怎么做？", read = "文件一", ...rest } = {}) => ({
  role: "subject",
  provider: "deepseek",
  model: "m1",
  system: [
    { type: "text", text: `环境写在最后的 <环境> 段。\n\n<SKILL>\n---\nname: ${name}\n---\n${body}\n</SKILL>` },
    { type: "text", text: `<环境>\n${env}\n</环境>` },
  ],
  messages: [
    { role: "user", content: user },
    { role: "assistant", content: [{ type: "tool_use", id: "a", name: "read_file", input: { path: "references/x.md" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: read }] },
  ],
  ...rest,
});

test("合成样本的键不看技能正文、读到的文件和模型名；看技能、环境和用户的话", () => {
  const base = computeSyntheticRequestKey(req());
  for (const same of [{ body: "改过的正文" }, { read: "改过的参考资料" }, { model: "m2" }]) {
    assert.equal(computeSyntheticRequestKey(req(same)), base, JSON.stringify(same));
  }
  for (const diff of [{ name: "xiaozhi-other" }, { env: "学生学段：高中。" }, { user: "换一句话" }, { role: "judge" }, { provider: "qwen" }]) {
    assert.notEqual(computeSyntheticRequestKey(req(diff)), base, JSON.stringify(diff));
  }
  // 真实录制仍按全文寻址：正文一改就要重录
  assert.notEqual(computeVcrRequestKey(req({ body: "改过的正文" })), computeVcrRequestKey(req()));
});

test("合成样本只能回放：不接受录制；没有的请求报出要补的键", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "xz-synth-"));
  try {
    const cassetteFile = join(tmp, "a.sample.json");
    writeFileSync(cassetteFile, JSON.stringify({ synthetic: true, entries: { [computeSyntheticRequestKey(req())]: { response: { text: "好" } } } }));
    for (const mode of ["record", "auto"]) assert.throws(() => new VcrCassetteStore({ mode, cassetteFile }), /只能 --vcr=replay/);

    const store = new VcrCassetteStore({ mode: "replay", cassetteFile });
    assert.equal(store.synthetic, true);
    const live = async () => assert.fail("回放不该调用真实接口");
    assert.deepEqual(await store.intercept(req({ body: "改过的正文" }), live), { text: "好" });
    const missing = req({ user: "样本里没有的话" });
    await assert.rejects(store.intercept(missing, live), (e) => e.code === "VCR_CACHE_MISS" && e.message.includes(computeSyntheticRequestKey(missing)));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("入库的样本都标明 synthetic，不带录制时间、用量和模型名", () => {
  const files = readdirSync(sampleDir).filter((f) => f.endsWith(".sample.json"));
  assert.ok(files.length > 0);
  for (const f of files) {
    const doc = JSON.parse(readFileSync(join(sampleDir, f), "utf-8"));
    assert.equal(doc.synthetic, true, f);
    assert.equal(doc.entryCount, Object.keys(doc.entries).length, f);
    for (const [key, { meta, response }] of Object.entries(doc.entries)) {
      for (const k of ["recordedAt", "model"]) assert.ok(!(k in meta), `${f} ${key.slice(0, 8)} 的 meta 不该有 ${k}`);
      assert.ok(!("usage" in response), `${f} ${key.slice(0, 8)} 不该有编出来的 usage`);
    }
  }
});
