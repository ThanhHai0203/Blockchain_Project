import { api } from "./api.js";
import { parseVoterAddresses, permissions, voteSummary } from "./state.js";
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
  initialized: false,
  generation: 0,
  updatedAt: null,
  notice: null,
  connectionError: "",
  alertDismissed: false,
};

let refreshPromise = null;
let refreshAgain = false;
let listenedProvider = null;
let candidateSignature = "";
let eventsSignature = "";
let votersSignature = "";
let adminCandidatesSignature = "";

const PHASES = {
  Setup: { label: "Setup", title: "Setup Phase" },
  Open: { label: "Open", title: "Voting Active" },
  Closed: { label: "Closed", title: "Closed" },
};

const TONE_STYLES = {
  info: {
    box: "bg-slate-50 border-slate-200 text-slate-700",
    icon: "info",
    iconColor: "text-indigo-600",
  },
  pending: {
    box: "bg-amber-50 border-amber-200 text-amber-800",
    icon: "hourglass_top",
    iconColor: "text-amber-600",
  },
  success: {
    box: "bg-emerald-50 border-emerald-200 text-emerald-800",
    icon: "check_circle",
    iconColor: "text-emerald-600",
  },
  error: {
    box: "bg-red-50 border-red-200 text-red-800",
    icon: "error",
    iconColor: "text-red-600",
  },
};

const EVENT_BADGES = {
  VoteCast: "bg-indigo-50 border-indigo-200 text-indigo-700",
  VotingOpened: "bg-emerald-50 border-emerald-200 text-emerald-700",
  VotingClosed: "bg-red-50 border-red-200 text-red-700",
  VoterRegistered: "bg-sky-50 border-sky-200 text-sky-700",
  CandidateAdded: "bg-violet-50 border-violet-200 text-violet-700",
};

function shortAddress(value) {
  if (!value) return "Connect wallet";
  if (value.length <= 14) return value;
  return `${value.slice(0, 7)}…${value.slice(-5)}`;
}

function setText(id, value) {
  const target = $(id);
  if (target) target.textContent = value;
}

function element(tag, className, value) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (value !== undefined) result.textContent = value;
  return result;
}

function initialsOf(name) {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "CD";
  return parts.slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("en-US");
}

function notify(text, tone = "info") {
  state.notice = text ? { text, tone } : null;
  state.alertDismissed = false;
  renderBanners();
}

async function copyText(text, label) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    notify(`Copied ${label}: ${shortAddress(text)}`, "success");
  } catch {
    notify(`Could not access clipboard. Value: ${text}`, "info");
  }
}

function activeBannerContent() {
  if (state.connectionError) {
    return {
      text: `${state.data ? "Showing cached data (may be stale). " : ""}${state.connectionError}`,
      tone: "error",
    };
  }
  if (state.notice) return state.notice;

  const data = state.data;
  const rights = permissions(state);
  const chainLabel = state.deployment?.chainId ?? "Ganache";

  if (page === "admin") {
    if (!data) return { text: "Waiting for Ganache and contract deployment.", tone: "info" };
    if (!window.ethereum) return { text: "MetaMask extension not detected. Install MetaMask to manage this election.", tone: "error" };
    if (!state.account) return { text: "Connect the owner wallet on Ganache to manage this election.", tone: "info" };
    if (!state.correctNetwork) return { text: `Wrong network (Chain ${state.chainId}). Switch MetaMask to Chain ID ${chainLabel}.`, tone: "error" };
    if (!rights.admin) return { text: `Connected wallet is not the contract owner (${shortAddress(data.owner)}). Switch to the admin wallet.`, tone: "error" };
    if (data.phase === "Setup") return { text: "Admin connected. Register voters, add candidates, then open voting.", tone: "info" };
    if (data.phase === "Open") return { text: "Voting is live. Voter and candidate lists are locked until you close voting.", tone: "success" };
    return { text: "This election is closed. Deploy a new contract to start another election.", tone: "info" };
  }

  if (!data) return { text: "Election data is unavailable. Check Flask and Ganache.", tone: "info" };
  if (data.phase === "Setup") return { text: "Voting has not opened yet. Wait for the administrator to open the ballot.", tone: "info" };
  if (data.phase === "Closed") return { text: "Voting is closed. Final results remain publicly verifiable.", tone: "info" };
  if (!window.ethereum) return { text: "Viewing public results. Install MetaMask in Chrome or Edge to cast a vote.", tone: "info" };
  if (!state.account) return { text: "Connect MetaMask to check your voting eligibility and cast a ballot.", tone: "info" };
  if (!state.correctNetwork) return { text: `Wrong network (Chain ${state.chainId}). Switch MetaMask to Ganache Chain ID ${chainLabel}.`, tone: "error" };
  if (data.voterStatus === "Voted") return { text: "Your vote has been recorded on-chain. Each registered wallet can vote once.", tone: "success" };
  if (data.voterStatus === "Unregistered") return { text: "This wallet is not registered in the voter whitelist. Contact the administrator.", tone: "error" };
  return { text: "Ready to vote: select a candidate below and confirm the transaction in MetaMask.", tone: "info" };
}

function renderBanners() {
  const banner = activeBannerContent();
  const style = TONE_STYLES[banner.tone] ?? TONE_STYLES.info;

  const voterBar = $("tx-alert-bar");
  if (voterBar) {
    voterBar.className = `${state.alertDismissed ? "hidden " : "flex "}items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs md:text-sm ${style.box}`;
    const icon = $("tx-alert-icon");
    if (icon) {
      icon.textContent = style.icon;
      icon.className = `material-symbols-outlined text-[18px] shrink-0 ${style.iconColor}`;
    }
    setText("tx-alert-text", banner.text);
  }

  const adminBar = $("admin-message");
  if (adminBar) {
    adminBar.className = `mt-3 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${style.box}`;
    const icon = $("admin-message-icon");
    if (icon) {
      icon.textContent = style.icon;
      icon.className = `material-symbols-outlined text-[17px] shrink-0 ${style.iconColor}`;
    }
    setText("admin-message-text", banner.text);
  }

  const gateError = $("admin-gate-error");
  if (gateError) {
    const showNotice = Boolean(state.notice && state.notice.tone === "error");
    gateError.hidden = !showNotice;
    gateError.textContent = showNotice ? state.notice.text : "";
  }
}

function setNetworkDots(online) {
  const ping = $("network-dot-ping");
  const dot = $("network-dot");
  if (ping) {
    ping.className = online
      ? "animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"
      : "hidden";
  }
  if (dot) {
    dot.className = online
      ? "relative inline-flex rounded-full h-2 w-2 bg-emerald-500"
      : "relative inline-flex rounded-full h-2 w-2 bg-red-500";
  }
}

function renderCommon() {
  const online = Boolean(state.deployment && !state.stale);
  const chainId = state.deployment?.chainId;
  setNetworkDots(online);

  setText("network-text", online ? `Ganache Local · Chain ID ${chainId}` : "Ganache unavailable");
  setText("network-name", "Ganache Local");
  setText("network-chain", online ? `Chain ID ${chainId}` : "Offline");
  setText("events-network-label", chainId ? `Ganache Local · Chain ID ${chainId}` : "Ganache Local");
  setText("header-wallet-addr", shortAddress(state.account));
  setText("contract-address", state.deployment?.address ?? "Not deployed");
  setText("session-wallet", state.account ?? "Not connected");

  const copyContract = $("copy-contract");
  if (copyContract) copyContract.disabled = !state.deployment?.address;

  const walletDot = $("header-wallet-dot");
  if (walletDot) {
    walletDot.className = !state.account
      ? "w-2 h-2 rounded-full bg-slate-400"
      : state.correctNetwork
        ? "w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"
        : "w-2 h-2 rounded-full bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.5)]";
  }

  const sessionNetwork = $("session-network");
  if (sessionNetwork) {
    if (state.chainId) {
      sessionNetwork.textContent = `Chain ${state.chainId} · ${state.correctNetwork ? "Correct network" : "Wrong network"}`;
      sessionNetwork.className = state.correctNetwork
        ? "px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-mono text-[11px] font-medium"
        : "px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-mono text-[11px] font-medium";
    } else {
      sessionNetwork.textContent = "—";
      sessionNetwork.className = "px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 font-mono text-[11px] font-medium";
    }
  }

  const rights = permissions(state);
  const adminNavLink = $("nav-admin-link");
  if (adminNavLink) adminNavLink.hidden = !rights.admin;

  setText(
    "session-subtitle",
    !state.account
      ? "Public View · Connect MetaMask to check voting eligibility"
      : !state.correctNetwork
        ? `Wrong Network · Switch MetaMask to Ganache Chain ID ${chainId ?? "1337"}`
        : rights.admin
          ? "MetaMask Connected · Admin / Owner Wallet"
          : "MetaMask Connected · Real-time Session Sync",
  );

  const connect = $("connect");
  if (connect) {
    connect.disabled = state.busy || state.connecting;
    connect.title = state.account
      ? `Connected: ${state.account}. Click to sync MetaMask.`
      : "Connect MetaMask";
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

  const adminAvatar = $("admin-avatar");
  if (adminAvatar) {
    adminAvatar.className = rights.admin
      ? "hidden sm:flex w-8 h-8 rounded-full bg-emerald-50 border border-emerald-300 items-center justify-center text-emerald-600 shadow-sm"
      : "hidden sm:flex w-8 h-8 rounded-full bg-slate-100 border border-slate-200 items-center justify-center text-slate-400 shadow-sm";
    adminAvatar.title = rights.admin
      ? "Connected as contract owner (Admin)"
      : "Connect the owner wallet to manage this election";
  }

  const walletAvatar = $("wallet-avatar");
  if (walletAvatar) {
    walletAvatar.title = rights.admin ? "Admin / Owner" : state.account ? "Connected Voter" : "Public Viewer";
  }
}

function renderVoterStepper(phase) {
  const stepOrder = { Setup: 1, Open: 2, Closed: 3 };
  const current = stepOrder[phase] ?? 0;

  const steps = [
    { idx: 1, circle: "step-setup-circle", label: "step-setup", name: "Setup" },
    { idx: 2, circle: "step-open-circle", label: "step-open", name: "Open" },
    { idx: 3, circle: "step-closed-circle", label: "step-closed", name: "Closed" },
  ];

  for (const step of steps) {
    const circle = $(step.circle);
    const label = $(step.label);
    if (!circle || !label) continue;
    circle.replaceChildren();

    if (current > step.idx) {
      circle.className = "w-6 h-6 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-700 flex items-center justify-center text-[12px] font-semibold transition-all";
      circle.append(element("span", "material-symbols-outlined text-[14px]", "check"));
      label.className = "text-xs font-medium text-slate-600 transition-colors";
      label.textContent = step.name;
    } else if (current === step.idx) {
      const isClosed = step.idx === 3;
      circle.className = isClosed
        ? "w-6 h-6 rounded-full bg-slate-700 text-white flex items-center justify-center text-[11px] font-bold shadow-sm ring-2 ring-slate-200 transition-all"
        : "w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[11px] font-bold shadow-md shadow-indigo-500/30 ring-2 ring-indigo-200 transition-all";
      circle.textContent = String(step.idx);
      label.className = "text-xs font-semibold text-slate-900 transition-colors";
      label.textContent = step.idx === 2 ? "Open (Active)" : step.name;
    } else {
      circle.className = "w-6 h-6 rounded-full bg-slate-100 text-slate-400 border border-slate-200 flex items-center justify-center text-[11px] font-semibold transition-all";
      circle.textContent = String(step.idx);
      label.className = "text-xs font-medium text-slate-400 transition-colors";
      label.textContent = step.name;
    }
  }

  const line1 = $("step-line-1");
  const line2 = $("step-line-2");
  if (line1) {
    line1.className = current >= 2
      ? "w-8 md:w-12 h-[2px] bg-gradient-to-r from-emerald-400 to-indigo-500 rounded-full transition-colors"
      : "w-8 md:w-12 h-[2px] bg-slate-200 rounded-full transition-colors";
  }
  if (line2) {
    line2.className = current >= 3
      ? "w-8 md:w-12 h-[2px] bg-gradient-to-r from-emerald-400 to-slate-600 rounded-full transition-colors"
      : "w-8 md:w-12 h-[2px] bg-slate-200 rounded-full transition-colors";
  }
}

function renderVoterPhaseBadges(phase) {
  const styles = {
    Setup: {
      pill: "bg-amber-50 border-amber-200 text-amber-800",
      dot: "bg-amber-500",
      ping: false,
      header: "Setup Phase",
      session: "Setup · Preparing Election",
    },
    Open: {
      pill: "bg-emerald-50 border-emerald-200 text-emerald-700",
      dot: "bg-emerald-500",
      ping: true,
      header: "Voting Active",
      session: "Open · Voting Session Active",
    },
    Closed: {
      pill: "bg-slate-100 border-slate-300 text-slate-700",
      dot: "bg-slate-500",
      ping: false,
      header: "Closed",
      session: "Closed · Final Results",
    },
  };
  const current = styles[phase] ?? {
    pill: "bg-red-50 border-red-200 text-red-700",
    dot: "bg-red-500",
    ping: false,
    header: "Unavailable",
    session: "Election Unavailable",
  };

  const headerBadge = $("header-phase-badge");
  if (headerBadge) headerBadge.className = `hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold ${current.pill}`;
  const headerDot = $("header-phase-dot");
  if (headerDot) headerDot.className = `w-1.5 h-1.5 rounded-full ${current.dot}`;
  setText("header-phase", current.header);

  const sessionBadge = $("session-status");
  if (sessionBadge) sessionBadge.className = `inline-flex items-center gap-2 px-3 py-1 rounded-full border font-semibold text-xs tracking-wide ${current.pill}`;
  const sessionPing = $("session-status-ping");
  if (sessionPing) sessionPing.className = current.ping ? "animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" : "hidden";
  const sessionDot = $("session-status-dot");
  if (sessionDot) sessionDot.className = `relative inline-flex rounded-full h-2 w-2 ${current.dot}`;
  setText("session-status-text", current.session);
}

function renderVoterEligibilityBadges(data) {
  const eligibilityBadge = $("eligibility-badge");
  const eligibilityIcon = $("eligibility-icon");
  const statusBadge = $("voter-status-badge");
  const statusDot = $("voter-status-dot");
  const status = data?.voterStatus;

  let eligStyle = "bg-slate-100 border-slate-200 text-slate-600";
  let eligIcon = "account_balance_wallet";
  let eligLabel = "Connect Wallet";

  let statStyle = "bg-slate-100 border-slate-200 text-slate-600";
  let statDot = "bg-slate-400";
  let statLabel = "Wallet Not Connected";

  if (state.account) {
    if (!state.correctNetwork) {
      eligStyle = "bg-amber-50 border-amber-200 text-amber-800";
      eligIcon = "warning";
      eligLabel = "Wrong Network";
      statStyle = "bg-amber-50 border-amber-200 text-amber-800";
      statDot = "bg-amber-500";
      statLabel = "Switch to Ganache";
    } else if (status === "Eligible") {
      eligStyle = "bg-emerald-50 border-emerald-200 text-emerald-700";
      eligIcon = "verified_user";
      eligLabel = "Eligible to Vote";
      statStyle = "bg-amber-50 border-amber-200 text-amber-700";
      statDot = "bg-amber-500 animate-pulse";
      statLabel = "Has Not Voted";
    } else if (status === "Voted") {
      eligStyle = "bg-indigo-50 border-indigo-200 text-indigo-700";
      eligIcon = "task_alt";
      eligLabel = "Ballot Recorded";
      statStyle = "bg-emerald-50 border-emerald-200 text-emerald-700";
      statDot = "bg-emerald-500";
      statLabel = "Has Voted";
    } else if (status === "Unregistered") {
      eligStyle = "bg-red-50 border-red-200 text-red-700";
      eligIcon = "gpp_bad";
      eligLabel = "Not Registered";
      statStyle = "bg-red-50 border-red-200 text-red-700";
      statDot = "bg-red-500";
      statLabel = "Ineligible";
    } else {
      eligLabel = "Checking…";
      statLabel = "Syncing…";
    }
  }

  if (eligibilityBadge) eligibilityBadge.className = `inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-semibold text-xs ${eligStyle}`;
  if (eligibilityIcon) eligibilityIcon.textContent = eligIcon;
  setText("eligibility-text", eligLabel);

  if (statusBadge) statusBadge.className = `inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-semibold text-xs ${statStyle}`;
  if (statusDot) statusDot.className = `w-2 h-2 rounded-full ${statDot}`;
  setText("voter-status-text", statLabel);
}

function voteButtonLabel(canVote) {
  if (canVote) return { icon: "how_to_vote", text: "Cast Vote" };
  if (state.busy) return { icon: "hourglass_top", text: "Processing…" };
  if (state.stale || !state.data) return { icon: "cloud_off", text: "Connection Unavailable" };
  if (state.data.phase === "Setup") return { icon: "schedule", text: "Voting Not Open Yet" };
  if (state.data.phase === "Closed") return { icon: "lock", text: "Voting Closed" };
  if (!state.account) return { icon: "account_balance_wallet", text: "Connect Wallet to Vote" };
  if (!state.correctNetwork) return { icon: "swap_horiz", text: "Switch to Ganache" };
  if (state.data.voterStatus === "Voted") return { icon: "task_alt", text: "Already Voted" };
  if (state.data.voterStatus === "Unregistered") return { icon: "block", text: "Not Registered" };
  return { icon: "block", text: "Unavailable" };
}

function renderVoter() {
  if (page !== "voter" || !$("candidates-grid")) return;
  const data = state.data;
  const candidates = data?.candidates ?? [];
  const summary = voteSummary(candidates);
  const voterCount = BigInt(data?.eligibleVoterCount ?? state.activity?.voters?.length ?? 0);
  const totalVotes = BigInt(summary.total);
  const rawTurnout = voterCount > 0n ? Number((totalVotes * 1000n) / voterCount) / 10 : 0;
  const clampedTurnout = Math.min(100, Math.max(0, rawTurnout));

  renderVoterPhaseBadges(data?.phase);
  renderVoterStepper(data?.phase);
  renderVoterEligibilityBadges(data);

  setText("stat-total-voters", voterCount.toLocaleString("en-US"));
  setText("stat-votes-cast", totalVotes.toLocaleString("en-US"));
  setText("stat-candidate-count", String(candidates.length));
  setText("turnout-percent", `${rawTurnout.toFixed(1)}%`);

  const ring = $("turnout-ring");
  if (ring) ring.setAttribute("stroke-dashoffset", String((97.4 * (1 - clampedTurnout / 100)).toFixed(1)));

  const syncDot = $("live-sync-dot");
  if (syncDot) syncDot.className = !state.stale && data ? "w-2 h-2 rounded-full bg-emerald-500" : "w-2 h-2 rounded-full bg-amber-500";
  setText(
    "live-sync-text",
    data
      ? `Block #${data.blockNumber}${state.updatedAt ? ` · ${state.updatedAt}` : ""}${state.stale ? " (Stale)" : ""}`
      : "Offline",
  );

  const canVote = permissions(state).vote;
  const signature = JSON.stringify([
    candidates,
    canVote,
    state.busy,
    data?.phase,
    data?.voterStatus,
    Boolean(state.account),
    state.correctNetwork,
    state.stale,
  ]);

  if (signature !== candidateSignature) {
    candidateSignature = signature;
    const grid = $("candidates-grid");
    grid.replaceChildren();
    if (!candidates.length) {
      grid.append(
        element(
          "p",
          "col-span-full rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500",
          data
            ? "No candidates have been added yet."
            : "Election data is unavailable. Check Flask and Ganache.",
        ),
      );
    } else {
      const maxVotes = candidates.reduce((max, item) => (BigInt(item.votes) > max ? BigInt(item.votes) : max), 0n);
      const leaderCount = maxVotes > 0n ? candidates.filter((item) => BigInt(item.votes) === maxVotes).length : 0;
      const btnMeta = voteButtonLabel(canVote);

      for (const [index, candidate] of candidates.entries()) {
        const votesBig = BigInt(candidate.votes);
        const isLeading = maxVotes > 0n && votesBig === maxVotes;

        const card = element(
          "article",
          `candidate-card card-glass rounded-2xl p-6 flex flex-col justify-between gap-6 transition-all duration-300 hover:-translate-y-1 group${isLeading ? " ring-1 ring-indigo-300" : ""}`,
        );
        card.dataset.id = String(candidate.id);

        const header = element("div", "flex items-center justify-between gap-2");
        const leftTags = element("div", "flex items-center gap-2");
        leftTags.append(
          element("span", "px-2.5 py-1 rounded-lg bg-slate-100 font-mono text-xs font-semibold text-slate-600 border border-slate-200", `ID #${candidate.id}`),
        );
        if (isLeading) {
          leftTags.append(
            element(
              "span",
              "px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold",
              leaderCount > 1 ? "Tied" : data?.phase === "Closed" ? "Winner" : "Leading",
            ),
          );
        }
        header.append(
          leftTags,
          element(
            "span",
            "vote-share font-mono text-sm font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200 tabular-nums",
            `${summary.percentages[index].toFixed(1)}%`,
          ),
        );

        const identity = element("div", "flex flex-col gap-1.5");
        identity.append(
          element("h3", "text-lg font-bold text-slate-900 group-hover:text-indigo-600 transition-colors break-words", candidate.name),
          element("p", "text-xs text-slate-500 leading-relaxed font-normal", `Ballot Candidate #${candidate.id}`),
        );
        const top = element("div", "flex flex-col gap-4");
        top.append(header, identity);

        const tally = element("div", "flex flex-col gap-4 pt-2");
        const tallyLine = element("div", "flex items-center justify-between text-xs font-medium");
        tallyLine.append(
          element("span", "text-slate-500", "Current tally"),
          element("span", "vote-count font-mono font-semibold text-slate-800 tabular-nums", `${votesBig.toLocaleString("en-US")} votes`),
        );
        const meter = element("div", "w-full h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200/60 p-[1px]");
        const fill = element("div", "vote-bar h-full rounded-full bg-gradient-to-r from-indigo-500 to-indigo-600 shadow-xs transition-all duration-700");
        fill.style.width = `${summary.percentages[index]}%`;
        meter.append(fill);
        const tallyGroup = element("div", "flex flex-col gap-2");
        tallyGroup.append(tallyLine, meter);

        const button = element(
          "button",
          canVote
            ? "vote-btn shimmer-btn w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-700 hover:to-indigo-600 text-white font-semibold text-xs tracking-wide shadow-md shadow-indigo-500/20 transition-all flex items-center justify-center gap-2 border border-indigo-600/30"
            : "vote-btn w-full py-2.5 px-4 rounded-xl bg-slate-100 text-slate-400 font-semibold text-xs tracking-wide border border-slate-200 cursor-not-allowed flex items-center justify-center gap-2",
        );
        button.type = "button";
        button.disabled = !canVote;
        button.append(
          element("span", "material-symbols-outlined text-[16px]", btnMeta.icon),
          element("span", "", btnMeta.text),
        );
        button.addEventListener("click", () => void transact("vote", [candidate.id], "vote"));

        tally.append(tallyGroup, button);
        card.append(top, tally);
        grid.append(card);
      }
    }
  }

  renderEvents("events-tbody");
}

function formatEvent(event) {
  const args = event.args ?? {};
  if (event.event === "VoterRegistered") return `Voter ${args.voter ?? ""} registered`;
  if (event.event === "CandidateAdded") return `Candidate #${args.candidateId ?? ""}: ${args.name ?? ""}`;
  if (event.event === "VoteCast") return `Voter ${args.voter ?? ""} voted for Candidate #${args.candidateId ?? ""}`;
  if (event.event === "VotingOpened") return "Administrator opened voting (Setup → Open)";
  if (event.event === "VotingClosed") return "Administrator closed voting (Open → Closed)";
  return event.event;
}

function renderEvents(bodyId) {
  const body = $(bodyId);
  if (!body) return;
  const events = state.activity?.events ?? [];
  const signature = JSON.stringify([bodyId, events]);
  if (signature === eventsSignature) return;
  eventsSignature = signature;

  body.replaceChildren();
  if (!events.length) {
    const row = element("tr");
    const cell = element("td", "py-5 px-4 text-center text-slate-500 font-sans", "No blockchain events recorded yet.");
    cell.colSpan = 5;
    row.append(cell);
    body.append(row);
    return;
  }

  for (const event of events.slice(0, 25)) {
    const row = element("tr", "hover:bg-slate-50/70 transition-colors");
    const badgeTone = EVENT_BADGES[event.event] ?? "bg-slate-100 border-slate-200 text-slate-700";

    const eventCell = element("td", "py-3.5 px-4 sm:px-6 whitespace-nowrap");
    eventCell.append(
      element("span", `inline-flex items-center px-2.5 py-1 rounded-full border font-mono font-medium text-[11px] ${badgeTone}`, event.event),
    );
    row.append(eventCell);

    row.append(element("td", "py-3.5 px-4 sm:px-6 text-slate-700 font-sans font-medium break-words", formatEvent(event)));
    row.append(element("td", "py-3.5 px-4 sm:px-6 font-mono text-slate-500 tabular-nums whitespace-nowrap", `#${event.blockNumber}`));

    const txCell = element("td", "py-3.5 px-4 sm:px-6 font-mono whitespace-nowrap");
    const txBtn = element("button", "inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 hover:underline font-medium", shortAddress(event.txHash));
    txBtn.type = "button";
    txBtn.title = `Copy transaction hash: ${event.txHash}`;
    txBtn.addEventListener("click", () => void copyText(event.txHash, "transaction hash"));
    txCell.append(txBtn);
    row.append(txCell);

    row.append(element("td", "py-3.5 px-4 sm:px-6 text-right text-slate-500 font-mono tabular-nums whitespace-nowrap", `#${event.logIndex}`));
    body.append(row);
  }
}

function renderAdminLifecycle(phase) {
  const styles = {
    Setup: {
      pill: "bg-amber-50 border-amber-200 text-amber-800",
      dot: "bg-amber-500",
      navText: "Setup Phase",
      heroText: "Current Stage: 1. Setup",
    },
    Open: {
      pill: "bg-emerald-50 border-emerald-200 text-emerald-700",
      dot: "bg-emerald-500",
      navText: "Voting Active",
      heroText: "Current Stage: 2. Open (Active)",
    },
    Closed: {
      pill: "bg-slate-100 border-slate-300 text-slate-700",
      dot: "bg-slate-500",
      navText: "Closed",
      heroText: "Current Stage: 3. Closed (Finalized)",
    },
  };
  const current = styles[phase] ?? {
    pill: "bg-red-50 border-red-200 text-red-700",
    dot: "bg-red-500",
    navText: "Unavailable",
    heroText: "Contract unavailable",
  };

  const navBadge = $("nav-phase-badge");
  if (navBadge) navBadge.className = `hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold shadow-subtle ${current.pill}`;
  const navDot = $("nav-phase-dot");
  if (navDot) navDot.className = `w-2 h-2 rounded-full ${current.dot}`;
  setText("nav-phase-text", current.navText);

  const heroBadge = $("phase-badge");
  if (heroBadge) heroBadge.className = `inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs font-semibold ${current.pill}`;
  const heroDot = $("phase-badge-dot");
  if (heroDot) heroDot.className = `w-1.5 h-1.5 rounded-full ${current.dot}`;
  setText("phase-badge-text", current.heroText);

  const inactive = "flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-slate-50 text-slate-500 border border-slate-200 text-xs font-medium transition-all";
  const stepStyles = {
    "step-setup": phase === "Setup"
      ? "flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-semibold shadow-subtle transition-all"
      : inactive,
    "step-open": phase === "Open"
      ? "flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold shadow-subtle transition-all"
      : inactive,
    "step-closed": phase === "Closed"
      ? "flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold shadow-subtle transition-all"
      : inactive,
  };
  for (const [id, cls] of Object.entries(stepStyles)) {
    const step = $(id);
    if (step) step.className = cls;
  }
}

function renderAdminGate(rights) {
  const gate = $("admin-gate");
  const content = $("admin-content");
  if (!gate || !content) return false;

  if (rights.admin) {
    gate.hidden = true;
    content.hidden = false;
    return true;
  }

  gate.hidden = false;
  content.hidden = true;

  const iconWrap = $("admin-gate-icon-wrap");
  const icon = $("admin-gate-icon");
  const gateConnect = $("gate-connect");
  const gateSwitch = $("gate-switch-account");
  if (gateConnect) gateConnect.disabled = state.busy || state.connecting;
  if (gateSwitch) gateSwitch.disabled = state.busy || state.connecting;

  if (!state.initialized) {
    if (iconWrap) iconWrap.className = "w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center";
    if (icon) icon.textContent = "hourglass_top";
    setText("admin-gate-title", "Verifying Administrator Access…");
    setText("admin-gate-desc", "Checking your MetaMask wallet against the contract owner.");
    if (gateConnect) gateConnect.hidden = true;
    if (gateSwitch) gateSwitch.hidden = true;
  } else if (!state.data) {
    if (iconWrap) iconWrap.className = "w-14 h-14 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center";
    if (icon) icon.textContent = "cloud_off";
    setText("admin-gate-title", "Election Contract Unavailable");
    setText("admin-gate-desc", state.connectionError || "Unable to connect to Flask or Ganache. Check your local node and deployment.");
    if (gateConnect) gateConnect.hidden = true;
    if (gateSwitch) gateSwitch.hidden = true;
  } else if (!window.ethereum) {
    if (iconWrap) iconWrap.className = "w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center";
    if (icon) icon.textContent = "extension_off";
    setText("admin-gate-title", "MetaMask Required");
    setText("admin-gate-desc", "Install the MetaMask extension in Chrome or Edge and connect the contract owner wallet to access the Admin Dashboard.");
    if (gateConnect) gateConnect.hidden = true;
    if (gateSwitch) gateSwitch.hidden = true;
  } else if (!state.account) {
    if (iconWrap) iconWrap.className = "w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center";
    if (icon) icon.textContent = "admin_panel_settings";
    setText("admin-gate-title", "Administrator Access Only");
    setText("admin-gate-desc", "Connect the contract owner wallet in MetaMask to manage voters, candidates, and election stages.");
    if (gateConnect) gateConnect.hidden = false;
    if (gateSwitch) gateSwitch.hidden = true;
  } else {
    if (iconWrap) iconWrap.className = "w-14 h-14 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center";
    if (icon) icon.textContent = "lock";
    setText("admin-gate-title", "Access Denied — Owner Wallet Required");
    setText("admin-gate-desc", `Connected wallet (${shortAddress(state.account)}) is not the contract owner. Switch to the owner wallet in MetaMask to open the Admin Dashboard.`);
    if (gateConnect) gateConnect.hidden = true;
    if (gateSwitch) gateSwitch.hidden = false;
  }

  return false;
}

function renderAdmin() {
  if (page !== "admin" || !$("form-register-voter")) return;
  const data = state.data;
  const rights = permissions(state);
  renderAdminLifecycle(data?.phase);
  if (!renderAdminGate(rights)) return;

  const voters = state.activity?.voters ?? [];
  const candidates = data?.candidates ?? [];
  const voterCount = BigInt(data?.eligibleVoterCount ?? voters.length);

  const blockDot = $("live-block-dot");
  if (blockDot) {
    blockDot.className = !state.stale && data
      ? "w-2 h-2 rounded-full bg-emerald-500 animate-pulse"
      : "w-2 h-2 rounded-full bg-amber-500";
  }
  setText(
    "live-block-text",
    data
      ? `Live Block #${data.blockNumber}${state.updatedAt ? ` · ${state.updatedAt}` : ""}${state.stale ? " (Stale)" : ""}`
      : "Block unavailable",
  );

  setText("summary-voter-count", `${voterCount.toLocaleString("en-US")} Voters`);
  setText("summary-candidate-count", `${candidates.length} Candidates`);
  setText("voter-badge-count", `${voterCount.toLocaleString("en-US")} Whitelisted`);
  setText("candidate-badge-count", `${candidates.length} Nominated`);

  setText(
    "precondition-text",
    data?.phase === "Open"
      ? "Election is currently open. Voter and candidate registration is locked."
      : data?.phase === "Closed"
        ? "Election is permanently closed. Final tallies are preserved on-chain."
        : voterCount > 0n && candidates.length > 0
          ? `Ready to open: ${voterCount.toLocaleString("en-US")} voters and ${candidates.length} candidates registered.`
          : `Requires at least one voter (${voterCount}/1) and one candidate (${candidates.length}/1) before opening.`,
  );

  const canOpen = rights.setup && voterCount > 0n && candidates.length > 0;
  const openButton = $("btn-open-voting");
  const closeButton = $("btn-close-voting");
  if (openButton) openButton.disabled = !canOpen;
  if (closeButton) closeButton.disabled = !rights.close;

  for (const id of ["input-voter-address", "input-candidate-name"]) {
    const field = $(id);
    if (field) field.disabled = !rights.setup;
  }
  for (const formId of ["form-register-voter", "form-add-candidate"]) {
    const form = $(formId);
    const submit = form?.querySelector("button[type=submit]");
    if (submit) submit.disabled = !rights.setup;
  }

  const nextVotersSig = JSON.stringify([voters, state.account]);
  if (nextVotersSig !== votersSignature) {
    votersSignature = nextVotersSig;
    const voterBody = $("voter-table-body");
    voterBody.replaceChildren();
    if (!voters.length) {
      const row = element("tr");
      const cell = element("td", "py-4 px-4 text-center text-slate-500", "No registered voters yet.");
      cell.colSpan = 2;
      row.append(cell);
      voterBody.append(row);
    } else {
      for (const voter of voters) {
        const row = element("tr", "hover:bg-slate-50/70 transition-colors");
        const isMe = sameAddress(voter.address, state.account);
        const addrCell = element("td", "py-3 px-4 font-mono text-slate-800 font-medium break-all");
        addrCell.append(document.createTextNode(voter.address));
        if (isMe) {
          addrCell.append(
            element("span", "ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-sans text-[10px] font-semibold", "You"),
          );
        }
        row.append(addrCell);

        const voted = voter.status === "Voted";
        const badge = element(
          "span",
          voted
            ? "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold whitespace-nowrap"
            : "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-medium whitespace-nowrap",
        );
        badge.append(
          element("span", `w-1.5 h-1.5 rounded-full ${voted ? "bg-emerald-500" : "bg-slate-400"}`),
          element("span", "", voted ? "Vote Cast" : "Not Voted"),
        );
        const statusCell = element("td", "py-3 px-4 text-right");
        statusCell.append(badge);
        row.append(statusCell);
        voterBody.append(row);
      }
    }
  }

  const nextCandidatesSig = JSON.stringify(candidates);
  if (nextCandidatesSig !== adminCandidatesSignature) {
    adminCandidatesSignature = nextCandidatesSig;
    const candidateBody = $("candidate-table-body");
    candidateBody.replaceChildren();
    if (!candidates.length) {
      const row = element("tr");
      const cell = element("td", "py-4 px-4 text-center text-slate-500", "No candidates nominated yet.");
      cell.colSpan = 3;
      row.append(cell);
      candidateBody.append(row);
    } else {
      for (const candidate of candidates) {
        const row = element("tr", "hover:bg-slate-50/70 transition-colors");
        row.append(element("td", "py-3 px-4 font-mono font-semibold text-indigo-600 whitespace-nowrap", `#${candidate.id}`));

        const nameCell = element("td", "py-3 px-4 font-semibold text-slate-900");
        const wrap = element("div", "flex items-center gap-2 min-w-0");
        wrap.append(
          element("span", "w-6 h-6 rounded-full bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[10px] font-bold text-indigo-700 shrink-0", initialsOf(candidate.name)),
          element("span", "break-words", candidate.name),
        );
        nameCell.append(wrap);
        row.append(nameCell);

        row.append(element("td", "py-3 px-4 text-right font-mono font-bold text-emerald-600 text-sm tabular-nums", BigInt(candidate.votes).toLocaleString("en-US")));
        candidateBody.append(row);
      }
    }
  }

  renderEvents("event-log-body");
}

function render() {
  renderCommon();
  renderVoter();
  renderAdmin();
  renderBanners();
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
        let session = { account: null, chainId: null, correctNetwork: false };
        if (window.ethereum) {
          try {
            listenForWallet();
            session = await walletSession(state.deployment, false);
          } catch {
            session = {
              account: state.account,
              chainId: state.chainId,
              correctNetwork: state.correctNetwork,
            };
          }
        }
        const [data, activity] = await Promise.all([
          api(`results${session.account ? `?voter=${encodeURIComponent(session.account)}` : ""}`),
          api("activity").catch(() => state.activity),
        ]);
        if (generation !== state.generation) {
          refreshAgain = true;
          continue;
        }
        if (data.contractAddress && !sameAddress(state.deployment.address, data.contractAddress)) {
          state.deployment = await api("deployment");
          if (window.ethereum) {
            try {
              session = await walletSession(state.deployment, false);
            } catch {
              /* keep existing session */
            }
          }
        }
        Object.assign(state, session, {
          data,
          activity,
          stale: false,
          initialized: true,
          connectionError: "",
          updatedAt: new Date().toLocaleTimeString("en-US"),
        });
      } catch (error) {
        if (generation === state.generation) {
          state.stale = true;
          state.initialized = true;
          state.deployment = null;
          state.connectionError = friendlyError(error);
          state.alertDismissed = false;
        } else {
          refreshAgain = true;
        }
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
  state.notice = null;
  state.alertDismissed = false;
  render();
  void refresh();
}

function disconnected() {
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
    listenForWallet();
    state.generation += 1;
    state.stale = true;
    await refresh();
    notify(
      session.correctNetwork
        ? `MetaMask connected (${shortAddress(session.account)}).`
        : `Switch MetaMask to Ganache Chain ID ${state.deployment.chainId}.`,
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
    if (!state.deployment) state.deployment = await api("deployment");
    await requestAccountSelection();
    const session = await walletSession(state.deployment, false);
    listenForWallet();
    state.generation += 1;
    state.stale = true;
    await refresh();
    notify(
      sameAddress(previous, session.account)
        ? "MetaMask still has the same account selected. Switch accounts in MetaMask, then click Connect to sync."
        : `Switched to ${shortAddress(session.account)}.`,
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
  const deployment = state.deployment;
  const account = state.account;
  const generation = state.generation;
  state.busy = true;
  notify("Confirm the transaction in MetaMask…", "pending");
  render();
  try {
    const receipt = await sendTransaction(
      deployment,
      account,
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
    await refresh();
    state.busy = false;
    render();
  }
}

async function registerVoters(addresses, form) {
  if (!permissions(state).setup) return;
  const deployment = state.deployment;
  const account = state.account;
  const generation = state.generation;
  state.busy = true;
  render();
  let lastHash = null;
  try {
    for (const [index, address] of addresses.entries()) {
      const prefix = addresses.length > 1 ? `(${index + 1}/${addresses.length}) ` : "";
      notify(`${prefix}Confirm registration for ${shortAddress(address)} in MetaMask…`, "pending");
      const receipt = await sendTransaction(
        deployment,
        account,
        "registerVoter",
        [address],
        (hash) => {
          lastHash = hash;
          notify(`${prefix}Transaction submitted: ${hash}`, "pending");
        },
        () => generation === state.generation,
      );
      lastHash = receipt.hash;
    }
    form?.reset();
    notify(
      addresses.length > 1
        ? `Registered ${addresses.length} voters. Last tx: ${lastHash}`
        : `Voter registered. Tx: ${lastHash}`,
      "success",
    );
  } catch (error) {
    notify(friendlyError(error), "error");
  } finally {
    await refresh();
    state.busy = false;
    render();
  }
}

function bindPageActions() {
  $("connect")?.addEventListener("click", () => void connectWallet());
  $("gate-connect")?.addEventListener("click", () => void connectWallet());
  $("switch-account")?.addEventListener("click", () => void changeWallet());
  $("gate-switch-account")?.addEventListener("click", () => void changeWallet());
  $("btn-refresh")?.addEventListener("click", () => void refresh());
  $("copy-contract")?.addEventListener("click", () => void copyText(state.deployment?.address, "contract address"));

  window.addEventListener("ethereum#initialized", () => void refresh(), { once: true });

  $("dismiss-alert")?.addEventListener("click", () => {
    state.alertDismissed = true;
    renderBanners();
  });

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
    if (!permissions(state).setup) return;
    const raw = $("input-voter-address").value;
    const { valid, invalid } = parseVoterAddresses(raw, isAddress);
    if (invalid.length) {
      notify(`Invalid or zero Ethereum address: ${invalid[0]}`, "error");
      return;
    }
    if (!valid.length) {
      notify("Enter at least one valid, non-zero Ethereum address.", "error");
      return;
    }
    const existing = state.activity?.voters ?? [];
    const duplicate = valid.find((addr) => existing.some((voter) => sameAddress(voter.address, addr)));
    if (duplicate) {
      notify(`Address is already registered: ${duplicate}`, "error");
      return;
    }
    void registerVoters(valid, event.currentTarget);
  });

  $("form-add-candidate")?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!permissions(state).setup) return;
    const name = $("input-candidate-name").value.trim();
    if (!name) {
      notify("Candidate name cannot be empty.", "error");
      return;
    }
    void transact("addCandidate", [name], "setup", event.currentTarget);
  });

  $("btn-open-voting")?.addEventListener("click", () => {
    const voterCount = BigInt(state.data?.eligibleVoterCount ?? state.activity?.voters?.length ?? 0);
    const candidateCount = state.data?.candidates?.length ?? 0;
    if (voterCount === 0n || candidateCount === 0) {
      notify("Register at least one voter and add at least one candidate before opening.", "error");
      return;
    }
    void transact("openVoting", [], "setup");
  });

  $("btn-close-voting")?.addEventListener("click", () => void transact("closeVoting", [], "close"));
}

bindPageActions();
render();

async function poll() {
  await refresh();
  window.setTimeout(poll, 3000);
}

void poll();
