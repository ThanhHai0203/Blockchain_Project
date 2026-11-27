/** Wallet adapter integration against an explicitly supplied disposable Hardhat RPC.
 * The EIP-1193 shim forwards to unlocked TEST accounts; it is not a MetaMask extension.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ContractFactory, JsonRpcProvider } from "ethers";
import { friendlyError, sendTransaction, walletSession } from "../frontend/src/wallet.js";
const rpc = process.argv[2];
if (!rpc || !["localhost", "127.0.0.1"].includes(new URL(rpc).hostname)) throw new Error("Pass a disposable loopback Hardhat RPC URL.");
const provider = new JsonRpcProvider(rpc);
assert.equal((await provider.getNetwork()).chainId, 31337n, "Only disposable Hardhat chain 31337 is allowed");
const admin = await provider.getSigner(0);
const voter = await provider.getSigner(1);
const adminAddress = await admin.getAddress();
const voterAddress = await voter.getAddress();
const artifact = JSON.parse(await readFile(new URL("../artifacts/contracts/Election.sol/Election.json", import.meta.url), "utf8"));
const contract = await new ContractFactory(artifact.abi, artifact.bytecode, admin).deploy();
await contract.waitForDeployment();
const deployment = { chainId: 31337, address: await contract.getAddress(), abi: artifact.abi };
let active = adminAddress;
let rejected = false;
let wrongNetwork = false;
let nextId = 1;
const requests = [];
globalThis.window = { ethereum: {
  request: async ({ method, params = [] }) => {
    requests.push(method);
    if (method === "eth_accounts" || method === "eth_requestAccounts") return [active];
    if (method === "eth_chainId" && wrongNetwork) return "0x1";
    if (method === "eth_sendTransaction" && rejected) throw Object.assign(new Error("User rejected request"), { code: 4001 });
    const response = await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }) });
    const data = await response.json();
    if (data.error) throw Object.assign(new Error(data.error.message), data.error);
    return data.result;
  }, on() {}, removeListener() {},
} };
let count = 0;
const check = (name, condition) => { assert.ok(condition, name); count++; console.log(`PASS: ${name}`); };
try {
  check("EIP-1193 session recognizes test wallet and chain", (await walletSession(deployment)).account === adminAddress);
  const observedHashes = [];
  const send = (method, args, account = active) => sendTransaction(deployment, account, method, args, (hash) => observedHashes.push(hash));
  await send("registerVoter", [voterAddress]);
  await send("addCandidate", ["An"]);
  await send("openVoting", []);
  check("wallet adapter signs all admin setup transactions", await contract.phase() === 1n && await contract.voterStatus(voterAddress) === 1n);
  wrongNetwork = true;
  await assert.rejects(send("closeVoting", []), /chuyển MetaMask/);
  check("wrong network is rejected before a transaction is sent", await contract.phase() === 1n);
  wrongNetwork = false;
  await assert.rejects(send("closeVoting", [], voterAddress), /Tài khoản đã thay đổi/);
  check("changed account is rejected before signing", await contract.phase() === 1n);
  await assert.rejects(sendTransaction(deployment, active, "closeVoting", [], () => {}, () => false), /Tài khoản đã thay đổi/);
  check("expired UI wallet session is rejected before signing", await contract.phase() === 1n);
  active = voterAddress;
  rejected = true;
  try { await send("vote", [0]); throw new Error("Expected wallet rejection"); }
  catch (error) { assert.match(friendlyError(error), /hủy/); }
  check("wallet cancellation leaves the vote untouched", (await contract.getCandidate(0))[1] === 0n);
  rejected = false;
  const receipt = await send("vote", [0]);
  check("wallet vote returns confirmed receipt and hash", receipt.status === 1 && observedHashes.includes(receipt.hash));
  check("confirmed wallet vote changes candidate tally and voter state", (await contract.getCandidate(0))[1] === 1n && await contract.voterStatus(voterAddress) === 2n);
  check("writes use EIP-1193 eth_sendTransaction", requests.includes("eth_sendTransaction"));
  console.log(`\n${count} wallet adapter integration checks passed (EIP-1193 shim, not MetaMask).`);
} finally { provider.destroy(); }
