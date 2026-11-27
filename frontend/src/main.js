import "./style.css";
import { api } from "./api.js";
import { permissions, voteSummary } from "./state.js";
import { friendlyError, isAddress, sameAddress, sendTransaction, walletProvider, walletSession } from "./wallet.js";

const $ = (id) => document.getElementById(id);
const phaseLabels = { Setup: "Đang chuẩn bị", Open: "Đang mở bỏ phiếu", Closed: "Đã kết thúc" };
const phaseDescriptions = {
  Setup: "Người tổ chức đang đăng ký cử tri và ứng viên. Phiếu bầu sẽ được nhận sau khi mở.",
  Open: "Cuộc bầu cử đang nhận phiếu từ các địa chỉ đã được đăng ký.",
  Closed: "Cuộc bầu cử đã đóng. Bạn có thể tiếp tục xem kết quả cuối cùng.",
};
const voterLabels = { Eligible: "Đủ điều kiện bỏ phiếu", Voted: "Đã bỏ phiếu", Unregistered: "Chưa được đăng ký" };
const state = { deployment: null, data: null, account: null, correctNetwork: false, chainId: null, stale: true, busy: false, connecting: false, selected: null, generation: 0, updatedAt: null };
let connected = false;
let refreshPromise = null;
let refreshAgain = false;
let listenedProvider = null;
let candidateSignature = "";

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
function renderCandidates(canVote) {
  const data = state.data;
  const signature = JSON.stringify([data?.candidates, canVote]);
  if (signature === candidateSignature) return;
  candidateSignature = signature;
  const list = $("candidates");
  list.replaceChildren();
  if (!data?.candidates.length) {
    list.append(node("p", "empty", data ? "Chưa có ứng viên. Người tổ chức sẽ thêm danh sách trong giai đoạn chuẩn bị." : "Chưa tải được danh sách. Hãy kiểm tra kết nối hệ thống."));
    return;
  }
  const summary = voteSummary(data.candidates);
  for (const [index, candidate] of data.candidates.entries()) {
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
    const name = node("div");
    name.append(node("span", "candidate-name", candidate.name), node("span", "candidate-id", `Mã ứng viên ${candidate.id}`));
    identity.append(node("span", "avatar", candidate.name.trim().slice(0, 1).toLocaleUpperCase("vi")), name);
    const tally = node("div", "tally");
    tally.append(node("strong", "", BigInt(candidate.votes).toLocaleString("vi-VN")), node("small", "", "phiếu"));
    const progress = node("div", "candidate-progress");
    progress.setAttribute("aria-hidden", "true");
    const fill = node("span");
    fill.style.width = `${summary.percentages[index]}%`;
    progress.append(fill);
    label.append(input, identity, tally, progress);
    list.append(label);
  }
}
function render() {
  const rights = permissions(state);
  const data = state.data;
  if (data) {
    $("phase").textContent = phaseLabels[data.phase];
    $("phase-description").textContent = phaseDescriptions[data.phase];
    $("candidate-count").textContent = data.candidates.length;
    $("vote-count").textContent = BigInt(voteSummary(data.candidates).total).toLocaleString("vi-VN");
    $("block-number").textContent = data.blockNumber.toLocaleString("vi-VN");
    $("updated-at").textContent = state.updatedAt ?? "Chưa tải";
    document.querySelectorAll("[data-phase]").forEach((item) => item.classList.toggle("active", item.dataset.phase === data.phase));
  } else if (state.stale) {
    $("phase").textContent = "Chưa có kết nối";
    $("phase-description").textContent = "Mở Ganache và triển khai hợp đồng để bắt đầu.";
  }
  $("wallet-address").textContent = state.account ?? "Chưa kết nối";
  $("wallet-network").textContent = state.chainId ? `Chain ID ${state.chainId} · ${state.correctNetwork ? "Đúng mạng" : "Sai mạng"}` : "—";
  $("wallet-role").textContent = rights.admin ? "Admin / Người tổ chức" : state.account ? "Cử tri" : "Người xem công khai";
  $("voter-status").textContent = state.account && !state.stale ? voterLabels[data?.voterStatus] ?? "Đang kiểm tra…" : "—";
  $("connect").disabled = state.busy || state.connecting || !state.deployment;
  $("connect").textContent = state.connecting ? "Đang kết nối…" : state.account ? "Cập nhật kết nối ví" : "Kết nối MetaMask";
  $("wallet-hint").textContent = state.account && !state.correctNetwork
    ? `Chuyển MetaMask sang RPC Ganache của lớp (Chain ID ${state.deployment?.chainId}).`
    : window.ethereum ? "Dùng MetaMask để xác nhận các thao tác của bạn." : "Chưa phát hiện MetaMask. Cài tiện ích MetaMask để tham gia; kết quả vẫn xem được ở bên cạnh.";
  if (!rights.vote) state.selected = null;
  renderCandidates(rights.vote);
  $("vote").disabled = !rights.vote || state.selected === null;
  $("voter-help").textContent = state.busy ? "Đang xử lý giao dịch. Hãy theo dõi trạng thái bên dưới."
    : state.stale ? "Dữ liệu chưa sẵn sàng hoặc đã cũ. Tạm khóa giao dịch đến khi kết nối được khôi phục."
    : !state.account ? "Kết nối ví để kiểm tra quyền bỏ phiếu."
    : !state.correctNetwork ? `Hãy chuyển MetaMask sang đúng mạng Ganache (Chain ID ${state.deployment.chainId}).`
    : data.phase === "Setup" ? "Cuộc bầu cử chưa mở. Hãy chờ người tổ chức."
    : data.phase === "Closed" ? "Cuộc bầu cử đã kết thúc và không nhận thêm phiếu."
    : data.voterStatus === "Voted" ? "Phiếu của ví này đã được ghi nhận. Mỗi ví chỉ được bỏ phiếu một lần."
    : data.voterStatus === "Unregistered" ? "Ví này chưa có trong danh sách cử tri. Liên hệ người tổ chức."
    : "Chọn một ứng viên, sau đó bấm bỏ phiếu và xác nhận trên MetaMask.";
  $("admin-panel").hidden = !rights.admin;
  $("setup-controls").hidden = data?.phase !== "Setup";
  $("close-controls").hidden = data?.phase !== "Open";
  $("admin-help").textContent = data?.phase === "Closed" ? "Cuộc bầu cử đã kết thúc. Để tổ chức cuộc mới, triển khai một hợp đồng mới." : "Các thao tác quản trị được ký từ ví admin. Nếu admin muốn bỏ phiếu, cần đăng ký cả địa chỉ của mình.";
  $("admin-panel").querySelectorAll("#setup-controls button, #setup-controls input").forEach((item) => { item.disabled = !rights.setup; });
  $("close").disabled = !rights.close;
  if (state.deployment) $("deployment-info").textContent = `Chain ${state.deployment.chainId} · ${state.deployment.address}`;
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
        const data = await api(`results${session.account ? `?voter=${encodeURIComponent(session.account)}` : ""}`);
        if (generation !== state.generation) { refreshAgain = true; continue; }
        Object.assign(state, session, { data, stale: false, updatedAt: new Date().toLocaleTimeString("vi-VN") });
        connectionMessage("");
      } catch (error) {
        if (generation === state.generation) {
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
    const session = await walletSession(state.deployment, true);
    connected = Boolean(session.account);
    listenForWallet();
    state.generation += 1;
    state.stale = true;
    await refresh();
    if (!session.correctNetwork) transactionMessage(`Ví đang ở sai mạng. Chọn Ganache với Chain ID ${state.deployment.chainId}.`, "error");
  } catch (error) { transactionMessage(friendlyError(error), "error"); }
  finally { state.connecting = false; render(); }
});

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
$("vote-form").addEventListener("submit", (event) => { event.preventDefault(); if (state.selected !== null) void transact("vote", [state.selected], "vote"); });
$("voter-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const address = $("voter-input").value.trim();
  if (!isAddress(address) || /^0x0{40}$/i.test(address)) { transactionMessage("Hãy nhập một địa chỉ ví Ethereum hợp lệ, khác địa chỉ zero.", "error"); return; }
  void transact("registerVoter", [address], "setup", event.currentTarget);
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
// A recursive timer waits for each request; polling cannot pile up while RPC is slow.
async function poll() { await refresh(); window.setTimeout(poll, 3000); }
void poll();
