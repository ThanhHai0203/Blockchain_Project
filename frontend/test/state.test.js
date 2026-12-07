import test from "node:test";
import assert from "node:assert/strict";
import { parseVoterAddresses, permissions, voteSummary } from "../src/state.js";
import { friendlyError, isAddress, requestAccountSelection, sameAddress, switchOrAddGanacheNetwork, walletSession } from "../src/wallet.js";
const owner = "0x0000000000000000000000000000000000000001";
const voter = "0x0000000000000000000000000000000000000002";
const base = { data: { owner, phase: "Open", voterStatus: "Eligible" }, account: voter, correctNetwork: true, stale: false, busy: false };

test("only eligible voter on correct network and phase can vote", () => {
  assert.equal(permissions(base).vote, true);
  for (const patch of [{ correctNetwork: false }, { stale: true }, { busy: true }, { account: null }, { data: null }]) assert.equal(permissions({ ...base, ...patch }).vote, false);
  for (const phase of ["Setup", "Closed"]) assert.equal(permissions({ ...base, data: { ...base.data, phase } }).vote, false);
  for (const voterStatus of ["Unregistered", "Voted", null]) assert.equal(permissions({ ...base, data: { ...base.data, voterStatus } }).vote, false);
});
test("only owner gets admin controls in the appropriate phase", () => {
  assert.equal(permissions(base).admin, false);
  assert.equal(permissions({ ...base, account: owner }).close, true);
  assert.equal(permissions({ ...base, account: owner }).setup, false);
  assert.equal(permissions({ ...base, account: owner, data: { ...base.data, phase: "Setup" } }).setup, true);
  assert.equal(permissions({ ...base, account: owner, stale: true }).close, false);
});
test("large vote counts and ties are calculated without precision loss", () => {
  const summary = voteSummary([{ votes: "9007199254740993" }, { votes: "9007199254740993" }]);
  assert.equal(summary.total, "18014398509481986");
  assert.deepEqual(summary.percentages, [50, 50]);
  assert.deepEqual(voteSummary([{ votes: "0" }]).percentages, [0]);
});
test("public view needs no account", () => {
  assert.deepEqual(permissions({ ...base, account: null }), { admin: false, setup: false, close: false, vote: false });
});
test("wallet messages explain cancellation and common contract reverts", () => {
  assert.match(friendlyError({ code: 4001 }), /rejected/i);
  assert.match(friendlyError({ code: "ACTION_REJECTED" }), /rejected/i);
  assert.match(friendlyError({ revert: { name: "AlreadyVoted" } }), /already voted/i);
  assert.match(friendlyError({ revert: { name: "WrongPhase" } }), /phase/i);
  assert.match(friendlyError({ code: "INSUFFICIENT_FUNDS" }), /insufficient/i);
});
test("walletSession requests access only on explicit connect", async () => {
  const methods = [];
  globalThis.window = { ethereum: { request: async ({ method }) => { methods.push(method); return method === "eth_chainId" ? "0x539" : [voter]; } } };
  const session = await walletSession({ chainId: 1337 });
  assert.equal(session.correctNetwork, true);
  assert.equal(session.account, voter);
  assert.deepEqual(methods, ["eth_accounts", "eth_chainId"]);
  await walletSession({ chainId: 1337 }, true);
  assert.equal(methods[2], "eth_requestAccounts");
});
test("account selection asks MetaMask to request eth_accounts permission", async () => {
  const requests = [];
  globalThis.window = {
    ethereum: {
      request: async (request) => {
        requests.push(request);
        return [];
      },
    },
  };
  await requestAccountSelection();
  assert.deepEqual(requests, [{
    method: "wallet_requestPermissions",
    params: [{ eth_accounts: {} }],
  }]);
});
test("wrong chain and account disconnection are reflected in wallet session", async () => {
  globalThis.window = { ethereum: { request: async ({ method }) => method === "eth_chainId" ? "0x1" : [] } };
  const session = await walletSession({ chainId: 1337 });
  assert.equal(session.correctNetwork, false);
  assert.equal(session.account, null);
});
test("missing MetaMask has actionable error", async () => {
  globalThis.window = {};
  await assert.rejects(walletSession({ chainId: 1337 }), /install MetaMask/i);
  assert.equal(sameAddress(owner, owner.toUpperCase()), true);
  assert.equal(sameAddress(null, owner), false);
});
test("parseVoterAddresses splits, deduplicates, and rejects invalid or zero addresses", () => {
  const result = parseVoterAddresses(`${owner}, ${voter}\n${owner.toUpperCase()}; bad-addr 0x0000000000000000000000000000000000000000`, isAddress);
  assert.deepEqual(result.valid, [owner, voter]);
  assert.deepEqual(result.invalid, ["bad-addr", "0x0000000000000000000000000000000000000000"]);
});
test("switchOrAddGanacheNetwork switches or falls back to adding Ganache chain on 4902", async () => {
  const calls = [];
  globalThis.window = {
    ethereum: {
      request: async ({ method, params }) => {
        calls.push({ method, params });
        if (method === "wallet_switchEthereumChain") throw Object.assign(new Error("Unrecognized chain"), { code: 4902 });
        return null;
      },
    },
  };
  await switchOrAddGanacheNetwork(1337);
  assert.equal(calls[0].method, "wallet_switchEthereumChain");
  assert.deepEqual(calls[0].params, [{ chainId: "0x539" }]);
  assert.equal(calls[1].method, "wallet_addEthereumChain");
  assert.equal(calls[1].params[0].chainId, "0x539");
});
