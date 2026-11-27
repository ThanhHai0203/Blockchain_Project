from __future__ import annotations

import json
import logging
from pathlib import Path
from urllib.parse import urlparse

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
            required = {"owner", "phase", "candidateCount", "getCandidate", "voterStatus"}
            if not required.issubset({item.get("name") for item in abi if isinstance(item, dict) and item.get("type") == "function"}):
                raise ValueError("Missing Election read functions")
            self.deployment = {"chainId": chain_id, "address": Web3.to_checksum_address(data["address"]), "abi": abi}
            self.w3 = web3_factory(rpc) if web3_factory else Web3(Web3.HTTPProvider(rpc, request_kwargs={"timeout": 5}, exception_retry_configuration=None))
            self.contract = self.w3.eth.contract(address=self.deployment["address"], abi=abi)
        except (OSError, ValueError, TypeError, KeyError) as exc:
            LOG.warning("Deployment configuration error: %s", exc)
            raise ElectionError("DEPLOYMENT_UNAVAILABLE", "Chưa có cấu hình hợp đồng hợp lệ. Hãy chạy npm run deploy:ganache.") from exc

    def _ready(self):
        try:
            actual_chain = self.w3.eth.chain_id
            if actual_chain != self.deployment["chainId"]:
                raise ElectionError("CHAIN_MISMATCH", "Chain ID của Ganache khác cấu hình deployment.")
            if not self.w3.eth.get_code(self.deployment["address"]):
                raise ElectionError("DEPLOYMENT_UNAVAILABLE", "Không tìm thấy hợp đồng. Hãy kiểm tra workspace Ganache hoặc triển khai lại.")
        except ElectionError:
            raise
        except Exception as exc:
            LOG.warning("RPC connection failed: %s", exc)
            raise ElectionError("GANACHE_UNAVAILABLE", "Không kết nối được Ganache. Hãy kiểm tra RPC và mở Ganache.") from exc

    def results(self, voter=None):
        if voter is not None and not Web3.is_address(voter):
            raise ElectionError("INVALID_VOTER", "Địa chỉ cử tri không hợp lệ.", 400)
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
            return {"blockNumber": block, "owner": owner, "phase": phase, "candidates": candidates, "voterStatus": status}
        except (RequestException, ConnectionError, TimeoutError) as exc:
            raise ElectionError("GANACHE_UNAVAILABLE", "Mất kết nối Ganache trong khi đọc kết quả.") from exc
        except Exception as exc:
            LOG.exception("Contract read failed")
            raise ElectionError("CONTRACT_READ_FAILED", "Không đọc được hợp đồng. Hãy kiểm tra ABI và địa chỉ triển khai.", 502) from exc

    def health(self):
        # Read the contract as well as the RPC to catch wrong ABI/contract addresses.
        self.results()
        return {"status": "ok", "chainId": self.deployment["chainId"], "address": self.deployment["address"]}


