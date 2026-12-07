import { BrowserProvider, Contract, getAddress, isAddress } from "ethers";

export const sameAddress = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
export { isAddress };

export function walletProvider() {
  const injected = window.ethereum?.providers?.find((provider) => provider.isMetaMask) ?? window.ethereum;
  if (!injected) throw new Error("Please install MetaMask to connect a wallet. You can still view public results.");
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
  if (!session.correctNetwork) throw new Error(`Please switch MetaMask to the Ganache network (Chain ID ${deployment.chainId}).`);
  if (!sameAddress(session.account, account) || !isCurrent()) throw new Error("Account changed. Please check your wallet and try again.");
  const provider = new BrowserProvider(injected);
  if ((await provider.getCode(deployment.address)) === "0x") throw new Error("Contract not found on the wallet network. Check your Ganache RPC in MetaMask.");
  const signer = await provider.getSigner();
  if (!sameAddress(await signer.getAddress(), account) || !isCurrent()) throw new Error("Wallet session changed. Please try again.");
  const contract = new Contract(deployment.address, deployment.abi, signer);
  const transaction = await contract[method](...args);
  onSubmitted(transaction.hash);
  const receipt = await transaction.wait();
  if (receipt.status !== 1) throw new Error("Transaction failed.");
  return receipt;
}

export function friendlyError(error) {
  if (error.code === 4001 || error.code === "ACTION_REJECTED" || error.info?.error?.code === 4001) return "You rejected the signature request in MetaMask.";
  const messages = {
    Unauthorized: "Only the administrator can perform this action.", WrongPhase: "The election has moved to a different phase. Please refresh.",
    InvalidVoter: "Invalid voter address.", VoterAlreadyRegistered: "This address is already registered.",
    EmptyCandidateName: "Please enter a candidate name.", NoVoters: "At least one voter must be registered before opening.",
    NoCandidates: "At least one candidate must be added before opening.", InvalidCandidate: "Candidate does not exist.",
    NotRegistered: "This wallet is not registered to vote.", AlreadyVoted: "This wallet has already voted.",
  };
  const description = `${error.revert?.name ?? ""} ${error.reason ?? ""} ${error.shortMessage ?? ""} ${error.message ?? ""}`;
  for (const [name, message] of Object.entries(messages)) if (description.includes(name)) return message;
  if (error.code === "INSUFFICIENT_FUNDS") return "Insufficient test ETH to pay for transaction gas.";
  return error.shortMessage || error.message || "Action failed. Please try again.";
}
