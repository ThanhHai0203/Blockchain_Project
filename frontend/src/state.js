export function permissions({ data, account, correctNetwork, stale, busy }) {
  const admin = Boolean(data && account && data.owner.toLowerCase() === account.toLowerCase());
  const writable = Boolean(data && account && correctNetwork && !stale && !busy);
  return { admin, setup: writable && admin && data.phase === "Setup", close: writable && admin && data.phase === "Open", vote: writable && data.phase === "Open" && data.voterStatus === "Eligible" };
}
export function voteSummary(candidates) {
  const total = candidates.reduce((sum, item) => sum + BigInt(item.votes), 0n);
  return { total: total.toString(), percentages: candidates.map((item) => total ? Number(BigInt(item.votes) * 10000n / total) / 100 : 0) };
}
