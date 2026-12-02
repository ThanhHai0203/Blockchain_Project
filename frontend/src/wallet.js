import { BrowserProvider, Contract, getAddress, isAddress } from "ethers";

export const sameAddress = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
export { isAddress };

export function walletProvider() {
  const injected = window.ethereum?.providers?.find((provider) => provider.isMetaMask) ?? window.ethereum;
  if (!injected) throw new Error("Hãy cài MetaMask để kết nối ví. Bạn vẫn có thể xem kết quả công khai.");
  return injected;
}

export async function walletSession(deployment, requestAccess = false) {
  const injected = walletProvider();
  const accounts = await injected.request({ method: requestAccess ? "eth_requestAccounts" : "eth_accounts" });
  const chain = await injected.request({ method: "eth_chainId" });
  return { account: accounts[0] ? getAddress(accounts[0]) : null, chainId: BigInt(chain).toString(), correctNetwork: BigInt(chain) === BigInt(deployment.chainId) };
}

export async function requestAccountSelection() {
  const injected = walletProvider();
  await injected.request({
    method: "wallet_requestPermissions",
    params: [{ eth_accounts: {} }],
  });
}

export async function switchOrAddGanacheNetwork(chainId, rpcUrl = "http://127.0.0.1:7545") {
  const injected = walletProvider();
  const hexChainId = `0x${BigInt(chainId).toString(16)}`;
  try {
    await injected.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexChainId }] });
  } catch (error) {
    const notAdded = error?.code === 4902 || error?.data?.originalError?.code === 4902 || String(error?.message ?? "").includes("4902");
    if (!notAdded) throw error;
    await injected.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: hexChainId,
        chainName: "Ganache Local",
        rpcUrls: [rpcUrl],
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      }],
    });
  }
}

export async function sendTransaction(deployment, account, method, args, onSubmitted, isCurrent = () => true) {
  const injected = walletProvider();
  const session = await walletSession(deployment);
  if (!session.correctNetwork) throw new Error(`Hãy chuyển MetaMask sang mạng Ganache (Chain ID ${deployment.chainId}).`);
  if (!sameAddress(session.account, account) || !isCurrent()) throw new Error("Tài khoản đã thay đổi. Hãy kiểm tra ví và thử lại.");
  const provider = new BrowserProvider(injected);
  if ((await provider.getCode(deployment.address)) === "0x") throw new Error("Không tìm thấy hợp đồng trên mạng của ví. Kiểm tra RPC Ganache trong MetaMask.");
  const signer = await provider.getSigner();
  if (!sameAddress(await signer.getAddress(), account) || !isCurrent()) throw new Error("Phiên ví đã thay đổi. Hãy thử lại.");
  const contract = new Contract(deployment.address, deployment.abi, signer);
  const transaction = await contract[method](...args);
  onSubmitted(transaction.hash);
  const receipt = await transaction.wait();
  if (receipt.status !== 1) throw new Error("Giao dịch không thành công.");
  return receipt;
}

export function friendlyError(error) {
  if (error.code === 4001 || error.code === "ACTION_REJECTED" || error.info?.error?.code === 4001) return "Bạn đã hủy yêu cầu ký trên MetaMask.";
  const messages = {
    Unauthorized: "Chỉ admin được thực hiện thao tác này.", WrongPhase: "Cuộc bầu cử đã chuyển giai đoạn. Hãy kiểm tra lại.",
    InvalidVoter: "Địa chỉ cử tri không hợp lệ.", VoterAlreadyRegistered: "Địa chỉ này đã được đăng ký.",
    EmptyCandidateName: "Hãy nhập tên ứng viên.", NoVoters: "Cần đăng ký ít nhất một cử tri trước khi mở.",
    NoCandidates: "Cần thêm ít nhất một ứng viên trước khi mở.", InvalidCandidate: "Ứng viên không tồn tại.",
    NotRegistered: "Ví này chưa được đăng ký bỏ phiếu.", AlreadyVoted: "Ví này đã bỏ phiếu rồi.",
  };
  const description = `${error.revert?.name ?? ""} ${error.reason ?? ""} ${error.shortMessage ?? ""} ${error.message ?? ""}`;
  for (const [name, message] of Object.entries(messages)) if (description.includes(name)) return message;
  if (error.code === "INSUFFICIENT_FUNDS") return "Ví không đủ ETH thử nghiệm để trả phí giao dịch.";
  return error.shortMessage || error.message || "Không thực hiện được thao tác. Hãy thử lại.";
}
