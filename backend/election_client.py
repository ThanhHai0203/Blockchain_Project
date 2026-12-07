from __future__ import annotations

import json
import logging
from pathlib import Path
from urllib.parse import urlparse

from eth_utils.abi import event_abi_to_log_topic
from requests.exceptions import RequestException
from web3 import Web3

LOG = logging.getLogger(__name__)
PHASES = ("Setup", "Open", "Closed")
VOTER_STATES = ("Unregistered", "Eligible", "Voted")


class ElectionError(Exception):
    def __init__(self, code, message, status=503):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


class ElectionClient:
    def __init__(self, deployment_path, web3_factory=None):
        try:
            data = json.loads(Path(deployment_path).read_text(encoding="utf-8-sig"))
            if not isinstance(data, dict):
                raise ValueError("Deployment must be an object")
            rpc = data["rpcUrl"]
            if not isinstance(rpc, str):
                raise ValueError("RPC URL must be a string")
            parsed = urlparse(rpc)
            if parsed.scheme not in ("http", "https") or not parsed.hostname:
                raise ValueError("Invalid RPC URL")
            chain_id = data["chainId"]
            if type(chain_id) is not int or chain_id <= 0 or chain_id > 2**53 - 1:
                raise ValueError("Invalid Chain ID")
            if not Web3.is_address(data["address"]) or int(data["address"], 16) == 0:
                raise ValueError("Invalid contract address")
            abi = data["abi"]
            if not isinstance(abi, list) or not abi:
                raise ValueError("ABI must be a nonempty array")
            function_names = {item.get("name") for item in abi if isinstance(item, dict) and item.get("type") == "function"}
            required = {"owner", "phase", "candidateCount", "getCandidate", "voterStatus"}
            if not required.issubset(function_names):
                raise ValueError("Missing Election read functions")
            self._has_eligible_voter_count = "eligibleVoterCount" in function_names
            self._event_abis = {
                f"0x{event_abi_to_log_topic(item).hex()}".lower(): item.get("name")
                for item in abi
                if isinstance(item, dict) and item.get("type") == "event" and item.get("name")
            }
            self.rpc_url = rpc
            self.deployment = {"chainId": chain_id, "address": Web3.to_checksum_address(data["address"]), "abi": abi}
            self.w3 = web3_factory(rpc) if web3_factory else Web3(Web3.HTTPProvider(rpc, request_kwargs={"timeout": 5}, exception_retry_configuration=None))
            self.contract = self.w3.eth.contract(address=self.deployment["address"], abi=abi)
        except (OSError, ValueError, TypeError, KeyError) as exc:
            LOG.warning("Deployment configuration error: %s", exc)
            raise ElectionError("DEPLOYMENT_UNAVAILABLE", "No valid contract deployment configuration found. Run npm run deploy:ganache.") from exc

    def _ready(self):
        try:
            actual_chain = self.w3.eth.chain_id
            if actual_chain != self.deployment["chainId"]:
                raise ElectionError("CHAIN_MISMATCH", "Ganache Chain ID does not match the deployment configuration.")
            if not self.w3.eth.get_code(self.deployment["address"]):
                raise ElectionError("DEPLOYMENT_UNAVAILABLE", "Contract not found at the deployed address. Check your Ganache workspace or redeploy.")
        except ElectionError:
            raise
        except Exception as exc:
            LOG.warning("RPC connection failed: %s", exc)
            raise ElectionError("GANACHE_UNAVAILABLE", "Unable to connect to Ganache. Check the RPC URL and make sure Ganache is running.") from exc

    def results(self, voter=None):
        if voter is not None and not Web3.is_address(voter):
            raise ElectionError("INVALID_VOTER", "Invalid voter address.", 400)
        self._ready()
        try:
            block = self.w3.eth.block_number
            functions = self.contract.functions
            def read(name, *args):
                return getattr(functions, name)(*args).call(block_identifier=block)
            owner = read("owner")
            phase = PHASES[read("phase")]
            count = read("candidateCount")
            candidates = []
            for candidate_id in range(count):
                name, votes = read("getCandidate", candidate_id)
                candidates.append({"id": candidate_id, "name": name, "votes": str(votes)})
            status = None if voter is None else VOTER_STATES[read("voterStatus", Web3.to_checksum_address(voter))]
            payload = {
                "blockNumber": block,
                "contractAddress": self.deployment["address"],
                "owner": owner,
                "phase": phase,
                "candidates": candidates,
                "voterStatus": status,
            }
            if self._has_eligible_voter_count:
                eligible_count = read("eligibleVoterCount")
                if isinstance(eligible_count, int):
                    payload["eligibleVoterCount"] = str(eligible_count)
            return payload
        except (RequestException, ConnectionError, TimeoutError) as exc:
            raise ElectionError("GANACHE_UNAVAILABLE", "Lost connection to Ganache while reading election results.") from exc
        except Exception as exc:
            LOG.exception("Contract read failed")
            raise ElectionError("CONTRACT_READ_FAILED", "Failed to read the contract. Check the ABI and deployed address.", 502) from exc

    def activity(self):
        self._ready()
        if not self._event_abis:
            return {"voters": [], "events": []}
        try:
            block = self.w3.eth.block_number
            raw_logs = self.w3.eth.get_logs({
                "address": self.deployment["address"],
                "fromBlock": 0,
                "toBlock": block,
            })
            events = []
            voter_addresses = []
            seen_voters = set()
            for raw_log in raw_logs:
                topics = raw_log.get("topics") or []
                if not topics:
                    continue
                first_topic = topics[0]
                topic_hex = first_topic.hex() if hasattr(first_topic, "hex") else str(first_topic)
                if not topic_hex.startswith("0x"):
                    topic_hex = f"0x{topic_hex}"
                event_name = self._event_abis.get(topic_hex.lower())
                if not event_name:
                    continue
                decoded = getattr(self.contract.events, event_name)().process_log(raw_log)
                args = {}
                for key, value in decoded["args"].items():
                    args[key] = str(value) if isinstance(value, int) else value
                tx_hash = decoded["transactionHash"]
                tx_hex = tx_hash.hex() if hasattr(tx_hash, "hex") else str(tx_hash)
                if not tx_hex.startswith("0x"):
                    tx_hex = f"0x{tx_hex}"
                entry = {
                    "event": event_name,
                    "blockNumber": int(decoded["blockNumber"]),
                    "logIndex": int(decoded["logIndex"]),
                    "txHash": tx_hex,
                    "args": args,
                }
                events.append(entry)
                if event_name == "VoterRegistered" and "voter" in args:
                    addr = Web3.to_checksum_address(args["voter"])
                    if addr not in seen_voters:
                        seen_voters.add(addr)
                        voter_addresses.append(addr)

            voters = []
            for addr in voter_addresses:
                status_idx = self.contract.functions.voterStatus(addr).call(block_identifier=block)
                voters.append({"address": addr, "status": VOTER_STATES[status_idx]})

            events.sort(key=lambda item: (item["blockNumber"], item["logIndex"]), reverse=True)
            return {"blockNumber": block, "voters": voters, "events": events}
        except (RequestException, ConnectionError, TimeoutError) as exc:
            raise ElectionError("GANACHE_UNAVAILABLE", "Lost connection to Ganache while reading contract events.") from exc
        except Exception as exc:
            LOG.exception("Contract activity read failed")
            raise ElectionError("CONTRACT_READ_FAILED", "Failed to read contract events.", 502) from exc

    def health(self):
        # Read the contract as well as the RPC to catch wrong ABI/contract addresses.
        self.results()
        return {"status": "ok", "chainId": self.deployment["chainId"], "address": self.deployment["address"]}


