import test from "node:test";
import assert from "node:assert/strict";
import { api } from "../src/api.js";

test("API requests skip caches and preserve server error messages", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/results");
    assert.equal(options.cache, "no-store");
    return { ok: false, json: async () => ({ error: { message: "Ganache đang tắt" } }) };
  };
  await assert.rejects(api("results"), /Ganache đang tắt/);
});
test("proxy and network failures have readable recovery messages", async () => {
  globalThis.fetch = async () => ({ ok: false, json: async () => { throw new Error("Unexpected end of JSON"); } });
  await assert.rejects(api("results"), /check that Flask is running/);
  globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(api("results"), /make sure Flask is running/);
});
test("API timeout has a meaningful message", async () => {
  globalThis.fetch = async () => { throw Object.assign(new Error("timeout"), { name: "TimeoutError" }); };
  await assert.rejects(api("results"), /timed out.*Flask and Ganache/);
});
