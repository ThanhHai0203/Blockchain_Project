"""Integration check on an explicitly supplied disposable local Hardhat RPC.

Deploys new test contracts; never uses the project's real deployment configuration.
"""
import argparse
import json
from pathlib import Path
import tempfile
from urllib.parse import urlparse

from web3 import Web3
from backend.app import create_app
from backend.election_client import ElectionClient

ROOT = Path(__file__).resolve().parents[1]


def run(rpc, preview_path=None):
    parsed = urlparse(rpc)
    if parsed.hostname not in ("127.0.0.1", "localhost"):
        raise ValueError("Only a disposable loopback RPC is permitted")
    w3 = Web3(Web3.HTTPProvider(rpc, request_kwargs={"timeout": 5}))
    if w3.eth.chain_id != 31337:
        raise ValueError("Expected disposable Hardhat chain 31337; refusing to write to another chain")
    admin, alice, bob, visitor = w3.eth.accounts[:4]
    artifact = json.loads((ROOT / "artifacts/contracts/Election.sol/Election.json").read_text(encoding="utf-8"))
    factory = w3.eth.contract(abi=artifact["abi"], bytecode=artifact["bytecode"])
    receipt = w3.eth.wait_for_transaction_receipt(factory.constructor().transact({"from": admin}))
    assert receipt.status == 1
    election = w3.eth.contract(address=receipt.contractAddress, abi=artifact["abi"])
    deployment = {"rpcUrl": rpc, "chainId": 31337, "address": receipt.contractAddress, "abi": artifact["abi"]}
    checks = []
    def check(name, condition):
        assert condition, name
        checks.append(name)
        print(f"PASS: {name}")
    def write(name, sender, *args):
        tx = getattr(election.functions, name)(*args).transact({"from": sender})
        result = w3.eth.wait_for_transaction_receipt(tx)
        assert result.status == 1
    def must_revert(name, sender, *args):
        try:
            getattr(election.functions, name)(*args).call({"from": sender})
        except Exception:
            return True
        return False
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "deployment.json"
        path.write_text(json.dumps(deployment), encoding="utf-8")
        http = create_app(ElectionClient(path)).test_client()
        result = lambda address=None: http.get("/api/results", query_string={"voter": address} if address else {}).json
        check("health validates real deployed contract", http.get("/api/health").json["status"] == "ok")
        check("new election is Setup with empty results", result()["phase"] == "Setup" and result()["candidates"] == [])
        write("registerVoter", admin, alice)
        write("registerVoter", admin, bob)
        write("addCandidate", admin, "Nguyen Van An")
        write("addCandidate", admin, "Tran Thi Binh")
        check("API sees both candidates before opening", len(result()["candidates"]) == 2)
        check("registered account is eligible", result(alice)["voterStatus"] == "Eligible")
        check("unregistered account has no eligibility", result(visitor)["voterStatus"] == "Unregistered")
        write("openVoting", admin)
        check("API sees Open after admin transaction", result()["phase"] == "Open")
        write("vote", alice, 0)
        check("API sees first confirmed vote", result()["candidates"][0]["votes"] == "1")
        check("voter state changes after vote", result(alice)["voterStatus"] == "Voted")
        check("duplicate vote reverts", must_revert("vote", alice, 1))
        check("unregistered voter reverts", must_revert("vote", visitor, 0))
        write("vote", bob, 1)
        check("public viewer sees tied results without a wallet", [c["votes"] for c in result()["candidates"]] == ["1", "1"] and result()["voterStatus"] is None)
        write("closeVoting", admin)
        check("Closed retains final results", result()["phase"] == "Closed" and [c["votes"] for c in result()["candidates"]] == ["1", "1"])
        check("votes after closing revert", must_revert("vote", visitor, 0))
        check("malformed voter returns 400 over API", http.get("/api/results?voter=invalid").status_code == 400)
        html = http.get("/")
        check("Flask serves built frontend", html.status_code == 200 and b"/assets/" in html.data)
        check("deployment endpoint matches real contract", http.get("/api/deployment").json["address"] == receipt.contractAddress)
    if preview_path:
        preview = Path(preview_path)
        preview.parent.mkdir(parents=True, exist_ok=True)
        preview.write_text(json.dumps(deployment, indent=2), encoding="utf-8")
    print(f"\n{len(checks)} integration checks passed on Hardhat RPC (chain 31337).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rpc", required=True, help="Disposable localhost Hardhat RPC, chain 31337")
    parser.add_argument("--preview-deployment", help="Optional ignored file for previewing this test election")
    options = parser.parse_args()
    run(options.rpc, options.preview_deployment)
