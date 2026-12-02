import "./style.css";
import { api } from "./api.js";
import { parseVoterAddresses, permissions, voteSummary } from "./state.js";
import { friendlyError, isAddress, requestAccountSelection, sameAddress, sendTransaction, switchOrAddGanacheNetwork, walletProvider, walletSession } from "./wallet.js";

const $ = (id) => document.getElementById(id);
const phaseLabels = { Setup: "Đang chuẩn bị", Open: "Đang mở bỏ phiếu", Closed: "Đã kết thúc" };
const phaseDescriptions = {
  Setup: "Người tổ chức đang đăng ký cử tri và ứng viên. Phiếu bầu sẽ được nhận sau khi mở.",
  Open: "Cuộc bầu cử đang nhận phiếu từ các địa chỉ đã được đăng ký.",
  Closed: "Cuộc bầu cử đã đóng. Bạn có thể tiếp tục xem kết quả cuối cùng.",
};
const voterLabels = { Eligible: "Đủ điều kiện bỏ phiếu", Voted: "Đã bỏ phiếu", Unregistered: "Chưa được đăng ký" };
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
  selected: null,
  generation: 0,
  updatedAt: null,
  activeTab: "events",
};
let connected = false;
let refreshPromise = null;
let refreshAgain = false;
let listenedProvider = null;
let candidateSignature = "";
let ledgerSignature = "";

function shortHash(value) {
  if (!value || value.length < 14) return value ?? "";
  return `${value.slice(0, 8)}…${value.slice(-6)}`;
}

function transactionMessage(message, kind = "", hash = null) {
  $("transaction-message").textContent = message;
  $("transaction-message").className = kind;
  $("transaction-hash").hidden = !hash;
  $("transaction-hash").textContent = hash ? `Mã giao dịch: ${hash}` : "";
}

function connectionMessage(message) {
  $("connection-message").textContent = message;
  $("connection-message").hidden = !message;
}

function node(tag, className, content) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (content !== undefined) item.textContent = content;
  return item;
}

function renderStatusChip(target, text, tone) {
  target.replaceChildren(node("span", `status-chip ${tone}`, text));
}

function renderCandidates(canVote) {
  const data = state.data;
  const signature = JSON.stringify([data?.candidates, canVote, state.selected]);
  if (signature === candidateSignature) return;
  candidateSignature = signature;
  const list = $("candidates");
  list.replaceChildren();
  if (!data?.candidates.length) {
    list.append(node("p", "empty", data ? "Chưa có ứng viên. Người tổ chức sẽ thêm danh sách trong giai đoạn chuẩn bị." : "Chưa tải được danh sách. Hãy kiểm tra Ganache và kết nối hệ thống."));
    return;
  }
  const summary = voteSummary(data.candidates);
  const maxVotes = data.candidates.reduce((max, item) => (BigInt(item.votes) > max ? BigInt(item.votes) : max), 0n);
  const leaders = maxVotes > 0n ? data.candidates.filter((item) => BigInt(item.votes) === maxVotes).length : 0;

  for (const [index, candidate] of data.candidates.entries()) {
    const votesBig = BigInt(candidate.votes);
    const isLeading = maxVotes > 0n && votesBig === maxVotes;
    const label = node("label", `candidate${canVote ? "" : " radio-disabled"}${state.selected === candidate.id ? " selected" : ""}`);
    const input = node("input");
    input.type = "radio";
    input.name = "candidate";
    input.value = candidate.id;
    input.disabled = !canVote;
    input.checked = state.selected === candidate.id;
    input.setAttribute("aria-label", `Chọn ${candidate.name}, mã ${candidate.id}`);
    input.addEventListener("change", () => {
      state.selected = candidate.id;
      for (const other of list.children) other.classList.toggle("selected", other.querySelector("input")?.checked === true);
      $("vote").disabled = !permissions(state).vote;
    });

    const identity = node("div", "identity");
    const nameWrap = node("div");
    const titleRow = node("div", "candidate-title-row");
    titleRow.append(node("span", "candidate-name", candidate.name));
    if (isLeading) {
      titleRow.append(node("span", "lead-badge", leaders > 1 ? "Đồng hạng nhất" : data.phase === "Closed" ? "Đắc cử" : "Đang dẫn đầu"));
    }
    nameWrap.append(titleRow, node("span", "candidate-id", `Mã ứng viên #${candidate.id}`));
    identity.append(node("span", "avatar", candidate.name.trim().slice(0, 1).toLocaleUpperCase("vi")), nameWrap);

    const tally = node("div", "tally");
    tally.append(
      node("strong", "", votesBig.toLocaleString("vi-VN")),
      node("small", "", `phiếu · ${summary.percentages[index]}%`),
    );

    const progress = node("div", "candidate-progress");
    progress.setAttribute("aria-hidden", "true");
    const fill = node("span");
    fill.style.width = `${summary.percentages[index]}%`;
    progress.append(fill);

    label.append(input, identity, tally, progress);
    list.append(label);
  }
}

function describeEvent(item) {
  const args = item.args ?? {};
  switch (item.event) {
    case "VoterRegistered":
      return `Đăng ký cử tri ${shortHash(args.voter)}`;
    case "CandidateAdded":
      return `Thêm ứng viên #${args.candidateId}: ${args.name ?? ""}`;
    case "VotingOpened":
      return "Admin đã mở bỏ phiếu (Setup → Open)";
    case "VoteCast":
      return `${shortHash(args.voter)} đã bỏ phiếu cho ứng viên #${args.candidateId}`;
    case "VotingClosed":
      return "Admin đã đóng bỏ phiếu (Open → Closed)";
    default:
      return item.event;
  }
}

function renderLedger() {
  const signature = JSON.stringify([state.activity, state.account, state.activeTab]);
  if (signature === ledgerSignature) return;
  ledgerSignature = signature;

  const events = state.activity?.events ?? [];
  const voters = state.activity?.voters ?? [];
  $("tab-voters-count").textContent = String(voters.length);

  const eventsList = $("events-list");
  eventsList.replaceChildren();
  if (!events.length) {
    eventsList.append(node("p", "empty", "Chưa có sự kiện nào được ghi nhận trên chuỗi."));
  } else {
    for (const item of events) {
      const row = node("div", "ledger-item");
      const left = node("div", "ledger-item-main");
      left.append(
        node("div", "ledger-item-title", describeEvent(item)),
        node("div", "ledger-item-meta hash", `Block #${item.blockNumber} · Tx ${shortHash(item.txHash)}`),
      );
      row.append(left, node("span", "status-chip neutral", item.event));
      eventsList.append(row);
    }
  }

  const votersList = $("voters-list");
  votersList.replaceChildren();
  if (!voters.length) {
    votersList.append(node("p", "empty", "Chưa có cử tri nào được đăng ký."));
  } else {
    for (const voter of voters) {
      const row = node("div", "ledger-item");
      const left = node("div", "ledger-item-main");
      const isMe = sameAddress(voter.address, state.account);
      left.append(
        node("div", "ledger-item-title hash", `${voter.address}${isMe ? " (Ví của bạn)" : ""}`),
        node("div", "ledger-item-meta", voter.status === "Voted" ? "Đã hoàn tất bỏ phiếu" : "Đã được cấp quyền bỏ phiếu"),
      );
      row.append(left, node("span", `status-chip ${voter.status === "Voted" ? "ok" : "warn"}`, voterLabels[voter.status] ?? voter.status));
      votersList.append(row);
    }
  }
}

function render() {
  const rights = permissions(state);
  const data = state.data;

  if (data) {
    $("phase").textContent = phaseLabels[data.phase];
    $("phase-badge").textContent = data.phase;
    $("phase-description").textContent = phaseDescriptions[data.phase];
    $("candidate-count").textContent = data.candidates.length;
    $("voter-count").textContent = data.eligibleVoterCount !== undefined
      ? BigInt(data.eligibleVoterCount).toLocaleString("vi-VN")
      : String(state.activity?.voters?.length ?? "—");
    $("vote-count").textContent = BigInt(voteSummary(data.candidates).total).toLocaleString("vi-VN");
    $("block-number").textContent = data.blockNumber.toLocaleString("vi-VN");
    $("updated-at").textContent = state.updatedAt ?? "Chưa tải";
    document.querySelectorAll("[data-phase]").forEach((item) => item.classList.toggle("active", item.dataset.phase === data.phase));
  } else if (state.stale) {
    $("phase").textContent = "Chưa có kết nối";
    $("phase-badge").textContent = "Offline";
    $("phase-description").textContent = "Mở Ganache Desktop và triển khai hợp đồng để bắt đầu.";
  }

  if (state.deployment && !state.stale) {
    $("network-pill").classList.remove("is-offline");
    $("network-pill-text").textContent = `Ganache Chain ${state.deployment.chainId} · Đang hoạt động`;
  } else {
    $("network-pill").classList.add("is-offline");
    $("network-pill-text").textContent = "Chưa kết nối Ganache";
  }

  $("wallet-address").textContent = state.account ?? "Chưa kết nối";
  if (state.chainId) {
    renderStatusChip(
      $("wallet-network"),
      `Chain ${state.chainId} · ${state.correctNetwork ? "Đúng mạng" : "Sai mạng"}`,
      state.correctNetwork ? "ok" : "warn",
    );
  } else {
    $("wallet-network").textContent = "—";
  }

  $("wallet-role").textContent = rights.admin ? "Admin / Người tổ chức" : state.account ? "Cử tri" : "Người xem công khai";
  if (state.account && !state.stale) {
    const label = voterLabels[data?.voterStatus] ?? "Đang kiểm tra…";
    const tone = data?.voterStatus === "Voted" ? "ok" : data?.voterStatus === "Eligible" ? "warn" : "bad";
    renderStatusChip($("voter-status"), label, tone);
  } else {
    $("voter-status").textContent = "—";
  }

  // Keep the connect button actionable so clicking it surfaces missing Ganache or MetaMask guidance immediately.
  $("connect").disabled = state.busy || state.connecting;
  $("connect").textContent = state.connecting ? "Đang kết nối…" : state.account ? "Cập nhật kết nối ví" : "Kết nối MetaMask";
  $("switch-account").hidden = !state.account;
  $("switch-account").disabled = state.busy || state.connecting;
  $("switch-network").hidden = !(state.account && !state.correctNetwork && state.deployment);
  $("switch-network").disabled = state.busy || state.connecting;

  $("wallet-hint").textContent = !window.ethereum
    ? "Chưa phát hiện tiện ích MetaMask trên trình duyệt này. Cài extension MetaMask bằng Chrome/Edge để ký giao dịch."
    : !state.deployment
      ? "Backend chưa thấy hợp đồng trên Ganache. Mở Ganache và chạy npm run deploy:ganache."
      : state.account && !state.correctNetwork
        ? `Ví đang ở Chain ID ${state.chainId}. Bấm "Chuyển sang mạng Ganache" bên dưới để chuyển về Chain ID ${state.deployment.chainId}.`
        : state.account
          ? "Bấm “Chọn tài khoản khác” để yêu cầu MetaMask mở lại quyền chọn ví; hoặc đổi ví trong MetaMask."
          : "Dùng MetaMask để xác nhận giao dịch quản trị hoặc bỏ phiếu.";

  if (!rights.vote) state.selected = null;
  renderCandidates(rights.vote);
  renderLedger();

  $("vote").disabled = !rights.vote || state.selected === null;
  $("voter-help").textContent = state.busy ? "Đang xử lý giao dịch. Hãy theo dõi trạng thái ở khung bên cạnh."
    : state.stale ? "Dữ liệu chưa sẵn sàng hoặc đã cũ. Tạm khóa giao dịch đến khi kết nối được khôi phục."
    : !state.account ? "Kết nối ví để kiểm tra quyền bỏ phiếu."
    : !state.correctNetwork ? `Hãy chuyển MetaMask sang đúng mạng Ganache (Chain ID ${state.deployment.chainId}).`
    : data.phase === "Setup" ? "Cuộc bầu cử chưa mở. Hãy chờ người tổ chức."
    : data.phase === "Closed" ? "Cuộc bầu cử đã kết thúc và không nhận thêm phiếu."
    : data.voterStatus === "Voted" ? "Phiếu của ví này đã được ghi nhận. Mỗi ví chỉ được bỏ phiếu một lần."
    : data.voterStatus === "Unregistered" ? "Ví này chưa có trong danh sách cử tri. Liên hệ người tổ chức."
    : "Chọn một ứng viên ở trên, sau đó bấm bỏ phiếu và xác nhận trên MetaMask.";

  $("admin-panel").hidden = !rights.admin;
  $("setup-controls").hidden = data?.phase !== "Setup";
  $("close-controls").hidden = data?.phase !== "Open";
  $("admin-help").textContent = data?.phase === "Closed"
    ? "Cuộc bầu cử đã kết thúc. Để tổ chức cuộc mới, chạy deploy lại hợp đồng."
    : "Các thao tác quản trị được ký từ ví admin. Nếu admin muốn bỏ phiếu, cần đăng ký cả địa chỉ của mình trong giai đoạn Chuẩn bị.";
  $("admin-panel").querySelectorAll("#setup-controls button, #setup-controls input, #setup-controls textarea").forEach((item) => { item.disabled = !rights.setup; });
  $("close").disabled = !rights.close;
  if ($("open-checklist") && data) {
    const voterCount = data.eligibleVoterCount !== undefined ? Number(data.eligibleVoterCount) : (state.activity?.voters?.length ?? 0);
    const candCount = data.candidates.length;
    $("open-checklist").textContent = voterCount > 0 && candCount > 0
      ? `Sẵn sàng mở: ${voterCount} cử tri, ${candCount} ứng viên. Sau khi mở, danh sách bị khóa.`
      : `Cần ít nhất 1 cử tri (${voterCount}/1) và 1 ứng viên (${candCount}/1) trước khi mở.`;
  }

  if (state.deployment) {
    $("deployment-info").textContent = `Chain ${state.deployment.chainId} · ${state.deployment.address}`;
    $("hero-contract-address").textContent = state.deployment.address;
    $("copy-contract").hidden = false;
  } else {
    $("deployment-info").textContent = "Đang chờ cấu hình hợp đồng";
    $("hero-contract-address").textContent = "Đang chờ triển khai…";
    $("copy-contract").hidden = true;
  }
}

async function refresh() {
  if (refreshPromise) { refreshAgain = true; return refreshPromise; }
  refreshPromise = (async () => {
    do {
      refreshAgain = false;
      const generation = state.generation;
      try {
        if (!state.deployment) state.deployment = await api("deployment");
        const session = connected ? await walletSession(state.deployment) : { account: null, chainId: null, correctNetwork: false };
        const [data, activity] = await Promise.all([
          api(`results${session.account ? `?voter=${encodeURIComponent(session.account)}` : ""}`),
          api("activity").catch(() => state.activity),
        ]);
        if (generation !== state.generation) { refreshAgain = true; continue; }
        if (data.contractAddress && !sameAddress(state.deployment.address, data.contractAddress)) {
          state.deployment = await api("deployment");
        }
        Object.assign(state, session, { data, activity, stale: false, updatedAt: new Date().toLocaleTimeString("vi-VN") });
        connectionMessage("");
      } catch (error) {
        if (generation === state.generation) {
          state.deployment = null;
          state.stale = true;
          connectionMessage(`${state.data ? "Dữ liệu đang hiển thị có thể đã cũ. " : ""}${friendlyError(error)}`);
        } else refreshAgain = true;
      }
      render();
    } while (refreshAgain);
  })();
  try { await refreshPromise; } finally { refreshPromise = null; }
}

function invalidateWallet() {
  state.generation += 1;
  state.account = null;
  state.correctNetwork = false;
  state.chainId = null;
  state.selected = null;
  state.stale = true;
  render();
  void refresh();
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

function disconnected() { connected = false; invalidateWallet(); }

$("connect").addEventListener("click", async () => {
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
    if (!session.correctNetwork) {
      transactionMessage(`Ví đang ở sai mạng (Chain ${session.chainId}). Bấm "Chuyển sang mạng Ganache" hoặc chọn Chain ID ${state.deployment.chainId} trong MetaMask.`, "error");
    } else {
      transactionMessage("Đã kết nối MetaMask thành công.", "success");
    }
  } catch (error) {
    transactionMessage(friendlyError(error), "error");
  } finally {
    state.connecting = false;
    render();
  }
});

$("switch-account").addEventListener("click", async () => {
  const previousAccount = state.account;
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
    transactionMessage(
      sameAddress(previousAccount, session.account)
        ? "MetaMask vẫn đang chọn ví hiện tại. Hãy chọn ví khác trong MetaMask rồi bấm “Cập nhật kết nối ví”."
        : `Đã đổi sang ví ${session.account}.`,
      sameAddress(previousAccount, session.account) ? "error" : "success",
    );
  } catch (error) {
    transactionMessage(friendlyError(error), "error");
  } finally {
    state.connecting = false;
    render();
  }
});

$("switch-network").addEventListener("click", async () => {
  if (!state.deployment) return;
  state.connecting = true;
  render();
  try {
    await switchOrAddGanacheNetwork(state.deployment.chainId);
    state.generation += 1;
    await refresh();
    transactionMessage(`Đã chuyển sang mạng Ganache (Chain ID ${state.deployment.chainId}).`, "success");
  } catch (error) {
    transactionMessage(friendlyError(error), "error");
  } finally {
    state.connecting = false;
    render();
  }
});

$("copy-contract").addEventListener("click", async () => {
  if (!state.deployment?.address) return;
  try {
    await navigator.clipboard.writeText(state.deployment.address);
    $("copy-contract").textContent = "Đã chép";
    window.setTimeout(() => { $("copy-contract").textContent = "Sao chép"; }, 1600);
  } catch { /* clipboard unavailable */ }
});

function selectTab(tab) {
  state.activeTab = tab;
  const isEvents = tab === "events";
  $("tab-events").classList.toggle("active", isEvents);
  $("tab-voters").classList.toggle("active", !isEvents);
  $("tab-events").setAttribute("aria-selected", String(isEvents));
  $("tab-voters").setAttribute("aria-selected", String(!isEvents));
  $("panel-events").hidden = !isEvents;
  $("panel-voters").hidden = isEvents;
  renderLedger();
}
$("tab-events").addEventListener("click", () => selectTab("events"));
$("tab-voters").addEventListener("click", () => selectTab("voters"));

async function transact(method, args, requiredRight, form = null) {
  if (!permissions(state)[requiredRight]) return;
  const deployment = state.deployment;
  const account = state.account;
  const generation = state.generation;
  state.busy = true;
  transactionMessage("Đang chờ bạn xác nhận trên MetaMask…");
  render();
  try {
    const receipt = await sendTransaction(deployment, account, method, args,
      (hash) => transactionMessage("Đã gửi. Đang chờ blockchain xác nhận…", "", hash),
      () => generation === state.generation);
    transactionMessage("Giao dịch thành công. Dữ liệu đang được cập nhật.", "success", receipt.hash);
    form?.reset();
  } catch (error) { transactionMessage(friendlyError(error), "error"); }
  finally {
    state.selected = null;
    await refresh();
    state.busy = false;
    render();
  }
}

$("vote-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (state.selected !== null) void transact("vote", [state.selected], "vote");
});

$("voter-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!permissions(state).setup) return;
  const { valid, invalid } = parseVoterAddresses($("voter-input").value, isAddress);
  if (invalid.length) {
    transactionMessage(`Địa chỉ không hợp lệ: ${invalid[0]}. Hãy kiểm tra lại.`, "error");
    return;
  }
  if (!valid.length) {
    transactionMessage("Hãy nhập ít nhất một địa chỉ ví Ethereum hợp lệ.", "error");
    return;
  }

  const deployment = state.deployment;
  const account = state.account;
  const generation = state.generation;
  const form = event.currentTarget;
  state.busy = true;
  render();
  let lastHash = null;
  try {
    for (const [index, address] of valid.entries()) {
      const prefix = valid.length > 1 ? `(${index + 1}/${valid.length}) ` : "";
      transactionMessage(`${prefix}Đang chờ bạn xác nhận đăng ký ${shortHash(address)} trên MetaMask…`, "", lastHash);
      const receipt = await sendTransaction(
        deployment,
        account,
        "registerVoter",
        [address],
        (hash) => {
          lastHash = hash;
          transactionMessage(`${prefix}Đã gửi. Đang chờ blockchain xác nhận…`, "", hash);
        },
        () => generation === state.generation,
      );
      lastHash = receipt.hash;
    }
    transactionMessage(`Đã đăng ký thành công ${valid.length} cử tri.`, "success", lastHash);
    form.reset();
  } catch (error) {
    transactionMessage(friendlyError(error), "error");
  } finally {
    await refresh();
    state.busy = false;
    render();
  }
});

$("candidate-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("candidate-input").value.trim();
  if (!name) { transactionMessage("Hãy nhập tên ứng viên.", "error"); return; }
  void transact("addCandidate", [name], "setup", event.currentTarget);
});

$("open").addEventListener("click", () => void transact("openVoting", [], "setup"));
$("close").addEventListener("click", () => void transact("closeVoting", [], "close"));
$("refresh").addEventListener("click", () => void refresh());

async function poll() { await refresh(); window.setTimeout(poll, 3000); }
void poll();
