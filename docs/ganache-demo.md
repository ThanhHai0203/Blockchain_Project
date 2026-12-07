# Ten-minute live Ganache demo

Use the [README](../README.md) to install and build the web app. Before the session, open Ganache Desktop and Flask, prepare the owner wallet and two funded voter wallets in MetaMask, and open a second browser window for public results. Keep the owner address and both voter addresses ready. Use test accounts and a fresh election for the demo.

| Time | Presenter | Action and expected result |
| --- | --- | --- |
| 0:00–2:00 | Tuyên | Show the Ganache workspace. Run `npm.cmd run deploy:ganache`, then point out the owner, contract address and deployment transaction. Open the public page and confirm Setup. |
| 2:00–4:00 | Hải | Open `/ui2.html` with the owner wallet. Register the two voter addresses and add two candidates, such as Alex and Jamie. Sign the transactions in MetaMask and open voting. Confirm that the page shows Open. |
| 4:00–6:00 | Hải | Switch to voter A on `/ui1.html`. Vote for Alex and show the confirmed transaction and updated public tally. Switch to voter B, vote for Jamie, and point out the 1–1 tie. |
| 6:00–8:00 | Tuyên | Point out the voted status and disabled vote action for voter B. Run `npx.cmd hardhat test mocha --grep "rejects a second vote"` to show contract-level enforcement. Explain that the test runs on Hardhat and the live votes run on Ganache. |
| 8:00–9:00 | Hải | Switch back to the owner and close voting. Confirm Closed and the final 1–1 result in the public window. |
| 9:00–10:00 | Tuyên | Show the report and explain the gas comparison. One status mapping saved 19,196 gas on the first vote, about 25.9%. Mention that wallet addresses and choices are public. |

Suggested opening: “We will run a full election, from setting up candidates to checking the final result.”

Suggested explanation after the first vote: “MetaMask signs the vote. The contract checks the wallet and counts the vote. This second window shows the new result without a wallet.”

If a write is unavailable, check that Ganache is running, the wallet uses the same RPC and chain ID, and the owner account matches the address printed at deployment. If the workspace was reset, deploy again and refresh the browser.

During rehearsal, record the deploy, opening, vote and closing transaction IDs. A successful run shows two valid votes, a rejected repeat vote in the automated test, and a final tally that remains visible after closing.
