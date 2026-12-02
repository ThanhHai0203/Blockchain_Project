import { api } from "./api.js";
import { permissions, voteSummary } from "./state.js";
import {
  friendlyError,
  isAddress,
  requestAccountSelection,
  sameAddress,
  sendTransaction,
  switchOrAddGanacheNetwork,
  walletProvider,
  walletSession,
} from "./wallet.js";

const $ = (id) => document.getElementById(id);
const page = document.body.dataset.page;
const state = {
  deployment: null,
  data: null,
  activity: { voters: [], events: [] },
  account: null,
  correctNetwork: false,
  chainId: null,
  stale: true,
  busy: false,
  connecting: false,
  generation: 0,
  message: "",
  messageTone: "info",
};
let connected = false;
let refreshPromise = null;
let refreshAgain = false;
let listenedProvider = null;
let candidateSignature = "";

const phases = {
  Setup: { label: "Setup", title: "Setup Phase" },
  Open: { label: "Open", title: "Voting Active" },
  Closed: { label: "Closed", title: "Closed" },
};

function shortAddress(address) {
  return address ? `${address.slice(0, 7)}…${address.slice(-5)}` : "Connect wallet";
}

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function element(tag, className, value) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (value !== undefined) result.textContent = value;
  return result;
}

function notify(message, tone = "info") {
  state.message = message;
  state.messageTone = tone;
  const styles = {
    info: "bg-slate-50 border-slate-200 text-slate-700",
    pending: "bg-amber-50 border-amber-200 text-amber-800",
    success: "bg-emerald-50 border-emerald-200 text-emerald-800",
    error: "bg-red-50 border-red-200 text-red-800",
  };
  const voterNotice = $("tx-alert-bar");
  if (voterNotice) {
    voterNotice.className = `flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs md:text-sm ${styles[tone]}`;
    setText("tx-alert-text", message);
  }
  const adminNotice = $("admin-message");
  if (adminNotice) {
    adminNotice.className = `mt-3 rounded-xl border px-4 py-3 text-xs ${styles[tone]}`;
    adminNotice.textContent = message;
    adminNotice.hidden = false;
  }
}

function renderCommon() {
  const chainId = state.deployment?.chainId;
  const networkLabel = chainId ? `Ganache Local · Chain ID ${chainId}` : "Ganache chưa sẵn sàng";
  setText("network-text", networkLabel);
  setText("network-name", "Ganache Local");
  setText("network-chain", `Chain ID ${chainId ?? "—"}`);
  setText("header-wallet-addr", shortAddress(state.account));
  setText("contract-address", state.deployment?.address ?? "Chưa có contract");
  setText("session-wallet", state.account ?? "Chưa kết nối");
  setText("session-network", state.chainId ? `Chain ${state.chainId} · ${state.correctNetwork ? "Đúng mạng" : "Sai mạng"}` : "—");

  const connect = $("connect");
  if (connect) {
    connect.disabled = state.busy || state.connecting;
    connect.title = state.account ? `Ví hiện tại ${state.account}. Bấm để đồng bộ MetaMask.` : "Kết nối MetaMask";
  }
  const switchAccount = $("switch-account");
  if (switchAccount) {
    switchAccount.hidden = !state.account;
    switchAccount.disabled = state.busy || state.connecting;
  }
  const switchNetwork = $("switch-network");
  if (switchNetwork) {
    switchNetwork.hidden = !(state.account && !state.correctNetwork && state.deployment);
    switchNetwork.disabled = state.busy || state.connecting;
  }

  const admin = Boolean(state.data && state.account && sameAddress(state.data.owner, state.account));
  const avatar = $("admin-avatar");
  if (avatar) avatar.title = admin ? "Đang kết nối bằng ví owner/admin" : "Cần kết nối bằng ví owner để quản trị";
}

function renderVoter() {
  if (!$("candidates-grid")) return;
  const data = state.data;
  const candidates = data?.candidates ?? [];
  const summary = voteSummary(candidates);
  const voterCount = BigInt(data?.eligibleVoterCount ?? 0);
  const totalVotes = BigInt(summary.total);
  const turnout = voterCount ? Number(totalVotes * 1000n / voterCount) / 10 : 0;
  const turnoutText = `${turnout.toFixed(1)}%`;

  setText("header-phase", phases[data?.phase]?.title ?? "Chưa kết nối");
  setText("stat-total-voters", voterCount.toLocaleString("vi-VN"));
  setText("stat-votes-cast", totalVotes.toLocaleString("vi-VN"));
  setText("stat-candidate-count", String(candidates.length));
  setText("turnout-percent", turnoutText);
  const ring = $("turnout-ring");
  if (ring) ring.setAttribute("stroke-dashoffset", String((97.4 * (1 - turnout / 100)).toFixed(1)));

  const phaseLabel = phases[data?.phase]?.label ?? "Unavailable";
  setText("step-setup", "Setup");
  setText("step-open", data?.phase === "Open" ? "Open (Active)" : "Open");
  setText("step-closed", "Closed");
  setText("session-status", data ? `${phaseLabel} · ${phases[data.phase]?.title ?? ""}` : "Election unavailable");

  const eligibility = data?.voterStatus;
  setText("eligibility-badge", !state.account ? "Connect wallet" : eligibility === "Eligible" ? "Eligible to Vote" : eligibility === "Voted" ? "Vote Submitted" : "Not Registered");
  setText("voter-status-badge", eligibility === "Voted" ? "Has Voted" : eligibility === "Eligible" ? "Has Not Voted" : eligibility === "Unregistered" ? "Not Registered" : "Wallet Not Connected");
  setText("tx-alert-text", state.message || (
    !data ? "Election data is unavailable. Check Flask and Ganache."
      : data.phase === "Setup" ? "Voting has not opened yet. Wait for the administrator."
        : data.phase === "Closed" ? "Voting is closed. Final results remain available."
          : eligibility === "Voted" ? "Your vote has been recorded."
            : eligibility === "Unregistered" ? "This wallet is not registered to vote."
              : !state.account ? "Connect MetaMask to check voting eligibility."
                : !state.correctNetwork ? `Switch MetaMask to Chain ID ${data.chainId ?? state.deployment?.chainId}.`
                  : "Select a candidate and confirm the transaction in MetaMask."
  ));

  const canVote = permissions(state).vote;
  const signature = JSON.stringify([candidates, canVote, state.stale]);
  if (signature === candidateSignature) return;
  candidateSignature = signature;
  const grid = $("candidates-grid");
  grid.replaceChildren();
  if (!candidates.length) {
    grid.append(element("p", "col-span-full rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500", "No candidates have been added yet."));
    return;
  }

  for (const [index, candidate] of candidates.entries()) {
    const card = element("article", "candidate-card card-glass rounded-2xl p-6 flex flex-col justify-between gap-6 transition-all duration-300 hover:-translate-y-1 group");
    card.dataset.id = String(candidate.id);
    const header = element("div", "flex items-center justify-between");
    header.append(
      element("span", "px-2.5 py-1 rounded-lg bg-slate-100 font-mono text-xs font-semibold text-slate-600 border border-slate-200", `ID #${candidate.id}`),
      element("span", "vote-share font-mono text-sm font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200 tabular-nums", `${summary.percentages[index].toFixed(1)}%`),
    );
    const identity = element("div", "flex flex-col gap-1.5");
    identity.append(
      element("h3", "text-lg font-bold text-slate-900 group-hover:text-indigo-600 transition-colors", candidate.name),
      element("p", "text-xs text-slate-500 leading-relaxed font-normal", `Candidate ID #${candidate.id}`),
    );
    const top = element("div", "flex flex-col gap-4");
    top.append(header, identity);

    const tally = element("div", "flex flex-col gap-4 pt-2");
    const tallyLine = element("div", "flex items-center justify-between text-xs font-medium");
    tallyLine.append(element("span", "text-slate-500", "Current tally"), element("span", "vote-count font-mono font-semibold text-slate-800 tabular-nums", `${BigInt(candidate.votes).toLocaleString("vi-VN")} votes`));
    const meter = element("div", "w-full h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200/60 p-[1px]");
    const fill = element("div", "vote-bar h-full rounded-full bg-gradient-to-r from-indigo-500 to-indigo-600 shadow-xs transition-all duration-700");
    fill.style.width = `${summary.percentages[index]}%`;
    meter.append(fill);
    const tallyGroup = element("div", "flex flex-col gap-2");
    tallyGroup.append(tallyLine, meter);

    const button = element("button", "vote-btn shimmer-btn w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-700 hover:to-indigo-600 text-white font-semibold text-xs tracking-wide shadow-md shadow-indigo-500/20 transition-all flex items-center justify-center gap-2 border border-indigo-600/30", "Cast Vote");
    button.type = "button";
    button.disabled = !canVote;
    button.addEventListener("click", () => void transact("vote", [candidate.id], "vote"));
    tally.append(tallyGroup, button);
    card.append(top, tally);
    grid.append(card);
  }
}

function formatEvent(event) {
  const args = event.args ?? {};
  if (event.event === "VoterRegistered") return `Voter ${args.voter ?? ""} registered`;
  if (event.event === "CandidateAdded") return `Candidate #${args.candidateId ?? ""}: ${args.name ?? ""}`;
  if (event.event === "VoteCast") return `Voter ${args.voter ?? ""} voted for candidate #${args.candidateId ?? ""}`;
  return event.event === "VotingOpened" ? "Administrator opened voting" : "Administrator closed voting";
}

function renderEvents(bodyId, compact = false) {
  const body = $(bodyId);
  if (!body) return;
  body.replaceChildren();
  const events = state.activity?.events ?? [];
  if (!events.length) {
    const row = element("tr");
    const cell = element("td", "py-5 px-4 text-center text-slate-500", "No blockchain events recorded yet.");
    cell.colSpan = compact ? 4 : 5;
    row.append(cell);
    body.append(row);
    return;
  }
  for (const event of events.slice(0, 20)) {
    const row = element("tr", "hover:bg-slate-50/70 transition-colors");
    const eventCell = element("td", "py-3.5 px-6");
    eventCell.append(element("span", "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 font-mono font-medium text-[11px]", event.event));
    row.append(eventCell);
    row.append(element("td", compact ? "py-3 px-4 text-slate-600 font-sans" : "py-3.5 px-6 text-slate-700 font-medium", formatEvent(event)));
    if (compact) {
      row.append(element("td", "py-3 px-4 font-mono text-slate-500", `#${event.blockNumber}`));
      row.append(element("td", "py-3 px-4 font-mono text-indigo-600", shortAddress(event.txHash)));
    } else {
      row.append(element("td", "py-3.5 px-6 font-mono text-slate-500", `#${event.blockNumber}`));
      row.append(element("td", "py-3.5 px-6 font-mono text-indigo-600", shortAddress(event.txHash)));
      row.append(element("td", "py-3.5 px-6 text-right text-slate-500 font-mono", `#${event.logIndex}`));
    }
    body.append(row);
  }
}

function renderAdmin() {
  if (!$("form-register-voter")) return;
  const data = state.data;
  const rights = permissions(state);
  const voters = state.activity?.voters ?? [];
  const candidates = data?.candidates ?? [];

  setText("phase-badge-text", data ? `Current Stage: ${data.phase}` : "Contract unavailable");
  setText("nav-phase-text", phases[data?.phase]?.title ?? "Unavailable");
  setText("live-block-text", data ? `Live Block #${data.blockNumber}` : "Block unavailable");
  setText("summary-voter-count", `${data?.eligibleVoterCount ?? 0} Voters`);
  setText("summary-candidate-count", `${candidates.length} Candidates`);
  const voterBadge = $("voter-badge-count");
  if (voterBadge) voterBadge.textContent = `${voters.length} Whitelisted`;
  const candidateBadge = $("candidate-badge-count");
  if (candidateBadge) candidateBadge.textContent = `${candidates.length} Nominated`;
  const voterCount = BigInt(data?.eligibleVoterCount ?? 0);
  setText("precondition-text", voterCount > 0n && candidates.length > 0
    ? `Ready to open: ${voterCount} voters and ${candidates.length} candidates.`
    : `Requires at least one voter (${voterCount}/1) and one candidate (${candidates.length}/1) before opening.`);

  const setupButton = $("btn-open-voting");
  const closeButton = $("btn-close-voting");
  if (setupButton) setupButton.disabled = !rights.setup;
  if (closeButton) closeButton.disabled = !rights.close;
  for (const id of ["input-voter-address", "input-candidate-name"]) {
    const field = $(id);
    if (field) field.disabled = !rights.setup;
  }
  for (const formId of ["form-register-voter", "form-add-candidate"]) {
    const form = $(formId);
    if (form) form.querySelector("button[type=submit]").disabled = !rights.setup;
  }
  if (!rights.admin) {
    notify("Connect the owner wallet on Ganache to manage this election.", "error");
  } else if (data?.phase === "Closed") {
    notify("This election is closed. Deploy a new contract to create another election.", "info");
  }

  const voterBody = $("voter-table-body");
  voterBody.replaceChildren();
  if (!voters.length) {
    const row = element("tr");
    const cell = element("td", "py-3 px-4 text-center text-slate-500", "No registered voters yet.");
    cell.colSpan = 2;
    row.append(cell);
    voterBody.append(row);
  } else {
    for (const voter of voters) {
      const row = element("tr", "hover:bg-slate-50/70 transition-colors");
      row.append(element("td", "py-3 px-4 font-mono text-slate-800 font-medium", voter.address));
      const status = element("span", voter.status === "Voted"
        ? "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold"
        : "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-medium",
      voter.status === "Voted" ? "Vote Cast" : "Not Voted");
      const cell = element("td", "py-3 px-4 text-right");
      cell.append(status);
      row.append(cell);
      voterBody.append(row);
    }
  }

  const candidateBody = $("candidate-table-body");
  candidateBody.replaceChildren();
  if (!candidates.length) {
    const row = element("tr");
    const cell = element("td", "py-3 px-4 text-center text-slate-500", "No candidates nominated yet.");
    cell.colSpan = 3;
    row.append(cell);
    candidateBody.append(row);
  } else {
    for (const candidate of candidates) {
      const row = element("tr", "hover:bg-slate-50/70 transition-colors");
      row.append(element("td", "py-3 px-4 font-mono font-semibold text-indigo-600", `#${candidate.id}`));
      row.append(element("td", "py-3 px-4 font-semibold text-slate-900", candidate.name));
      row.append(element("td", "py-3 px-4 text-right font-mono font-bold text-emerald-600 text-sm", BigInt(candidate.votes).toLocaleString("vi-VN")));
      candidateBody.append(row);
    }
  }
  renderEvents("event-log-body", true);
}

function render() {
  renderCommon();
  renderVoter();
  renderAdmin();
}

async function refresh() {
  if (refreshPromise) {
    refreshAgain = true;
    return refreshPromise;
  }
  refreshPromise = (async () => {
    do {
      refreshAgain = false;
      const generation = state.generation;
      try {
        if (!state.deployment) state.deployment = await api("deployment");
        const session = connected
          ? await walletSession(state.deployment)
          : { account: null, chainId: null, correctNetwork: false };
        const [data, activity] = await Promise.all([
          api(`results${session.account ? `?voter=${encodeURIComponent(session.account)}` : ""}`),
          api("activity"),
        ]);
        if (generation !== state.generation) {
          refreshAgain = true;
          continue;
        }
        Object.assign(state, session, { data, activity, stale: false });
      } catch (error) {
        state.stale = true;
        if (!state.data) state.deployment = null;
        notify(friendlyError(error), "error");
      }
      render();
    } while (refreshAgain);
  })();
  try {
    await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

function invalidateWallet() {
  state.generation += 1;
  state.account = null;
  state.correctNetwork = false;
  state.chainId = null;
  state.stale = true;
  render();
  void refresh();
}

function disconnected() {
  connected = false;
  invalidateWallet();
}

function listenForWallet() {
  const injected = walletProvider();
  if (listenedProvider === injected) return;
  if (listenedProvider) {
    listenedProvider.removeListener?.("accountsChanged", invalidateWallet);
    listenedProvider.removeListener?.("chainChanged", invalidateWallet);
    listenedProvider.removeListener?.("disconnect", disconnected);
  }
  listenedProvider = injected;
  injected.on?.("accountsChanged", invalidateWallet);
  injected.on?.("chainChanged", invalidateWallet);
  injected.on?.("disconnect", disconnected);
}

async function connectWallet() {
  state.connecting = true;
  render();
  try {
    walletProvider();
    if (!state.deployment) state.deployment = await api("deployment");
    const session = await walletSession(state.deployment, true);
    connected = Boolean(session.account);
    listenForWallet();
    state.generation += 1;
    state.stale = true;
    await refresh();
    notify(
      session.correctNetwork ? "MetaMask connected." : `Switch MetaMask to Ganache Chain ID ${state.deployment.chainId}.`,
      session.correctNetwork ? "success" : "error",
    );
  } catch (error) {
    notify(friendlyError(error), "error");
  } finally {
    state.connecting = false;
    render();
  }
}

async function changeWallet() {
  const previous = state.account;
  state.connecting = true;
  render();
  try {
    await requestAccountSelection();
    const session = await walletSession(state.deployment);
    connected = Boolean(session.account);
    listenForWallet();
    state.generation += 1;
    state.stale = true;
    await refresh();
    notify(
      sameAddress(previous, session.account)
        ? "MetaMask still has the same account selected. Switch accounts in the MetaMask extension, then click Update Connection."
        : `Switched to ${session.account}.`,
      sameAddress(previous, session.account) ? "info" : "success",
    );
  } catch (error) {
    notify(friendlyError(error), "error");
  } finally {
    state.connecting = false;
    render();
  }
}

async function transact(method, args, requiredRight, form) {
  if (!permissions(state)[requiredRight]) return;
  const generation = state.generation;
  state.busy = true;
  notify("Confirm the transaction in MetaMask.", "pending");
  render();
  try {
    const receipt = await sendTransaction(
      state.deployment,
      state.account,
      method,
      args,
      (hash) => notify(`Transaction submitted: ${hash}`, "pending"),
      () => generation === state.generation,
    );
    form?.reset();
    notify(`Transaction confirmed: ${receipt.hash}`, "success");
  } catch (error) {
    notify(friendlyError(error), "error");
  } finally {
    state.busy = false;
    await refresh();
    render();
  }
}

function bindPageActions() {
  $("connect")?.addEventListener("click", () => void connectWallet());
  $("switch-account")?.addEventListener("click", () => void changeWallet());
  $("dismiss-alert")?.addEventListener("click", () => $("tx-alert-bar")?.classList.add("hidden"));
  $("switch-network")?.addEventListener("click", async () => {
    if (!state.deployment) return;
    state.connecting = true;
    render();
    try {
      await switchOrAddGanacheNetwork(state.deployment.chainId);
      state.generation += 1;
      await refresh();
      notify(`Switched to Ganache Chain ID ${state.deployment.chainId}.`, "success");
    } catch (error) {
      notify(friendlyError(error), "error");
    } finally {
      state.connecting = false;
      render();
    }
  });

  $("form-register-voter")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $("input-voter-address");
    const address = input.value.trim();
    if (!isAddress(address) || /^0x0{40}$/i.test(address)) {
      notify("Enter a valid, non-zero Ethereum address.", "error");
      return;
    }
    void transact("registerVoter", [address], "setup", event.currentTarget);
  });
  $("form-add-candidate")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $("input-candidate-name");
    const name = input.value.trim();
    if (!name) {
      notify("Candidate name cannot be empty.", "error");
      return;
    }
    void transact("addCandidate", [name], "setup", event.currentTarget);
  });
  $("btn-open-voting")?.addEventListener("click", () => void transact("openVoting", [], "setup"));
  $("btn-close-voting")?.addEventListener("click", () => void transact("closeVoting", [], "close"));
}

document.querySelectorAll("[onclick]").forEach((item) => item.removeAttribute("onclick"));
for (const id of ["voter-table-body", "candidate-table-body", "event-log-body", "events-tbody", "candidates-grid"]) {
  $(id)?.replaceChildren();
}
bindPageActions();
render();

async function poll() {
  await refresh();
  window.setTimeout(poll, 3000);
}

void poll();
