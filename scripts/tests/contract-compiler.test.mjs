import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  compileDnaProfileSubset,
  compileHandoverSubset,
  buildGlobalHandoverRouting,
} from "../lib/contract-compiler.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("Declarative contract_scope compiler (M2)", () => {
  const masterDna = JSON.parse(
    readFileSync(
      join(root, "student/general/xiaozhi-learning-dna/schemas/dna-profile.schema.json"),
      "utf8"
    )
  );
  const masterHandover = JSON.parse(
    readFileSync(
      join(root, "student/general/xiaozhi-skill-coordinator/schemas/handover-protocol.schema.json"),
      "utf8"
    )
  );

  it("prunes dna-profile top-level keys and subjectExtensions deterministically", () => {
    const scope = {
      dna_profile: {
        read: ["basicInfo", "errorPatterns"],
        write: [],
        subject_extensions: ["math"],
      },
    };
    const sub = compileDnaProfileSubset(masterDna, scope, "xiaozhi-math-coach");
    assert.deepEqual(Object.keys(sub.properties).sort(), ["basicInfo", "errorPatterns", "meta"]);
    assert.deepEqual(sub["x-skill-scope"].read, ["basicInfo", "errorPatterns"]);
    assert.deepEqual(sub["x-skill-scope"].write, []);
  });

  it("builds dynamic routing table and prunes handover types without hardcoded receiver lists", () => {
    const scopes = new Map([
      [
        "xiaozhi-correction-notebook",
        { handover: { emit: ["wrong_answer_handover"], receive: ["wrong_answer_handover", "deep_analysis_writeback"] } },
      ],
      [
        "xiaozhi-chinese-grammar-tracker",
        { handover: { emit: ["deep_analysis_writeback"], receive: ["wrong_answer_handover"], error_hub_role: "embedded_error_tracker" } },
      ],
    ]);
    const routing = buildGlobalHandoverRouting(scopes);
    assert.deepEqual(routing.wrong_answer_handover, [
      "xiaozhi-chinese-grammar-tracker",
      "xiaozhi-correction-notebook",
    ]);

    const sub = compileHandoverSubset(
      masterHandover,
      scopes.get("xiaozhi-chinese-grammar-tracker"),
      "xiaozhi-chinese-grammar-tracker",
      routing
    );
    assert.deepEqual(sub.properties.handoverType.enum.sort(), [
      "deep_analysis_writeback",
      "wrong_answer_handover",
    ]);
    assert.equal(sub["x-skill-scope"].errorHubRole, "embedded_error_tracker");
  });
});
