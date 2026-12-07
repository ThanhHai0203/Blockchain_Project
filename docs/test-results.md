# ChainVote test results

## Automated verification

The suites below were rerun on December 7, 2026, using the Windows project workspace.

| Check | Command | Result |
| --- | --- | --- |
| Solidity contract | `npm.cmd test` | **12 passed** |
| JavaScript frontend | `npm.cmd run test:web` | **14 passed** |
| Flask backend | `.\.venv\Scripts\python.exe -m unittest discover -s backend/tests` | **17 passed** |
| Frontend build | `npm.cmd run build:web` | Production build passed |

The contract suite verifies setup, authorization, events, public counts and the open-to-closed lifecycle. Revert cases include an unauthorized caller, an unregistered wallet, a second vote, an invalid candidate and voting outside Open. The second-vote test also checks that both candidate totals stay the same.

Backend tests cover deployment validation, API responses and failures reading Ganache. Frontend tests cover vote eligibility, wallet changes, the wrong network, error messages and tied or large totals.

## Integration and benchmark evidence

Earlier project runs recorded **16 API and blockchain integration checks** and **9 wallet-provider checks** on a local Hardhat RPC. The wallet checks used a test provider. Ganache Desktop was used for the contract deployment and for the gas transactions in the report.

The live browser run with the MetaMask extension and Ganache Desktop is the presentation acceptance step. Use the [demo runbook](ganache-demo.md) and record the transaction IDs and final result when the team performs it.
