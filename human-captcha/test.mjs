import assert from "node:assert/strict";
import worker from "./worker.js";

const savedRows = [];
const mockEnv = {
  HMAC_SECRET: "test-secret-key-123",
  ADMIN_KEY: "admin-123",
  BRAND_NAME: "Igor",
  BRAND_URL: "https://igor-berroteran.pages.dev",
  DB: {
    prepare(sql) {
      if (sql.includes("INSERT INTO validations")) {
        return {
          bind(...args) {
            return {
              async run() {
                savedRows.push(args);
                return { success: true };
              }
            };
          }
        };
      }
      if (sql.includes("SELECT id, prompt")) {
        return {
          async first() {
            return { id: "ocr-99", prompt: "Verify word: CARACAS", options_json: '["Correct","Unclear"]' };
          }
        };
      }
      return {
        async all() {
          return { results: savedRows.map(([task_id, answer]) => ({ task_id, answer, votes: 1 })) };
        }
      };
    }
  }
};

// 1. Get challenge
const chRes = await worker.fetch(new Request("https://human-gate.test/challenge"), mockEnv);
assert.equal(chRes.status, 200);
const ch = await chRes.json();
assert.ok(ch.challengeToken && ch.svg.includes("<svg") && ch.task.id === "ocr-99");

// Extract ground-truth code from SVG text nodes to simulate a human reading it
const expectedCode = [...ch.svg.matchAll(/>([A-Z2-9])<\/text>/g)].map((m) => m[1]).join("");
assert.equal(expectedCode.length, 5);

// 2. Wrong code rejected
const badRes = await worker.fetch(
  new Request("https://human-gate.test/verify", {
    method: "POST",
    body: JSON.stringify({ challengeToken: ch.challengeToken, controlAnswer: "WRONG", datasetAnswer: "Correct", site: "blog.test" })
  }),
  mockEnv
);
assert.equal(badRes.status, 400);
assert.equal(savedRows.length, 0);

// 3. Correct code verified + dataset label stored in D1
const okRes = await worker.fetch(
  new Request("https://human-gate.test/verify", {
    method: "POST",
    body: JSON.stringify({ challengeToken: ch.challengeToken, controlAnswer: expectedCode.toLowerCase(), datasetAnswer: "Correct", site: "blog.test" })
  }),
  mockEnv
);
const okData = await okRes.json();
assert.equal(okData.ok, true);
assert.ok(okData.passToken);
assert.equal(savedRows.length, 1);
assert.equal(savedRows[0][0], "ocr-99");
assert.equal(savedRows[0][1], "Correct");

// 4. Backend /check accepts valid passToken & rejects tampered token
const chk1 = await (await worker.fetch(
  new Request("https://human-gate.test/check", { method: "POST", body: JSON.stringify({ token: okData.passToken }) }),
  mockEnv
)).json();
assert.equal(chk1.valid, true);

const chk2 = await (await worker.fetch(
  new Request("https://human-gate.test/check", { method: "POST", body: JSON.stringify({ token: okData.passToken + "x" }) }),
  mockEnv
)).json();
assert.equal(chk2.valid, false);

// 5. /stats requires X-Admin-Key
const st401 = await worker.fetch(new Request("https://human-gate.test/stats"), mockEnv);
assert.equal(st401.status, 401);
const st200 = await worker.fetch(
  new Request("https://human-gate.test/stats", { headers: { "X-Admin-Key": "admin-123" } }),
  mockEnv
);
assert.equal(st200.status, 200);
const stData = await st200.json();
assert.equal(stData.rows.length, 1);

console.log("HUMANGATE_ALL_TESTS_PASSED");
