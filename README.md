# Decentralized Student Voting System


ChainVote is a public voting app for classes and clubs. The election owner registers voters and candidates, opens voting, and closes it. Each registered wallet can cast one vote. Anyone can view the results.

## Setup on Windows

Use Node.js 22.13 or newer, Python 3.11, Ganache Desktop, and Chrome or Edge with MetaMask. Run these commands in PowerShell from the repository root.

```powershell
npm.cmd ci
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd run build
npm.cmd run build:web
```

### Deploy the contract to Ganache

Open an Ethereum workspace in Ganache Desktop with Automine on and at least three funded test accounts. The default RPC is `http://127.0.0.1:7545` and the expected chain ID is `1337`. If your workspace differs, set `GANACHE_RPC_URL` and `GANACHE_CHAIN_ID` before deploying. Check the chain ID with `eth_chainId` because Ganache's Network ID is a separate value.

With Ganache running, execute this command from the repository root.

```powershell
npm.cmd run deploy:ganache
```

Hardhat prints the owner and contract addresses and writes the active network, contract address, and ABI to `deployments/local.json`. The new election starts in Setup. Deploy again whenever you need a fresh election or reset the Ganache workspace.

### Start the web app

In MetaMask, add the Ganache network using the same RPC URL and chain ID. Import the Ganache test accounts for the owner and two voters. Use these keys only for the local demo.

Start Flask with the following command.

```powershell
.\.venv\Scripts\python.exe -m flask --app backend.app run --host 127.0.0.1 --port 5000
```

Open <http://127.0.0.1:5000/> for voting and results or <http://127.0.0.1:5000/ui2.html> for the admin page.

Flask serves the built JavaScript pages and reads the chain with Web3.py. The browser uses ethers.js and MetaMask to sign and submit write transactions. When developing the frontend, keep Flask running, run `npm.cmd run dev:web` in a second terminal, and open <http://127.0.0.1:5173/ui1.html>.

## Verify the project

```powershell
npm.cmd test
npm.cmd run test:web
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests
npm.cmd run build:web
npm.cmd run gas:ganache
```

The gas script uses separate benchmark contracts. For a Remix walkthrough, open `contracts/Election.sol` and choose Solidity 0.8.24, EVM Paris, and optimizer 200 runs. Use Remix VM for an isolated trial or connect Remix to the local Ganache RPC.

## Submission materials

- [Test results](docs/test-results.md)
- [Technical report](docs/chainvote-report.pdf)
- [Ten-minute Ganache demo](docs/ganache-demo.md)
- [Demo slides with English speaker notes](docs/chainvote-demo-slides.pptx)
