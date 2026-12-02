import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from Backend.app import create_app
from Backend.election_client import ElectionClient, ElectionError

ADDRESS = "0x0000000000000000000000000000000000000001"
VOTER = "0x0000000000000000000000000000000000000002"
ABI = [{"type": "function", "name": name} for name in ["owner", "phase", "candidateCount", "getCandidate", "voterStatus"]]


class ElectionApiTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "local.json"
        self.config = {"rpcUrl": "http://127.0.0.1:7545", "chainId": 1337, "address": ADDRESS, "abi": ABI}
        self.path.write_text(json.dumps(self.config), encoding="utf-8")
        self.w3 = MagicMock()
        self.w3.eth.chain_id = 1337
        self.w3.eth.block_number = 17
        self.w3.eth.get_code.return_value = b"contract"
        self.functions = self.w3.eth.contract.return_value.functions
        self.functions.owner.return_value.call.return_value = ADDRESS
        self.functions.phase.return_value.call.return_value = 1
        self.functions.candidateCount.return_value.call.return_value = 1
        self.functions.getCandidate.return_value.call.return_value = ("An <script>", 2**100)
        self.functions.voterStatus.return_value.call.return_value = 1
        self.client = ElectionClient(self.path, lambda rpc: self.w3)
        self.http = create_app(self.client).test_client()

    def test_public_results_keep_large_votes_exact_and_need_no_wallet(self):
        response = self.http.get("/api/results")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["candidates"][0]["votes"], str(2**100))
        self.assertEqual(response.json["candidates"][0]["name"], "An <script>")
        self.assertIsNone(response.json["voterStatus"])
        self.assertEqual(response.json["phase"], "Open")
        self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_results_read_all_fields_at_one_block(self):
        response = self.http.get(f"/api/results?voter={VOTER}")
        self.assertEqual(response.json["voterStatus"], "Eligible")
        for name in ["owner", "phase", "candidateCount", "getCandidate", "voterStatus"]:
            getattr(self.functions, name).return_value.call.assert_called_once_with(block_identifier=17)

    def test_health_checks_rpc_and_contract(self):
        self.assertEqual(self.http.get("/api/health").json["status"], "ok")
        self.functions.owner.return_value.call.assert_called()

    def test_deployment_exposes_no_rpc_or_wallet_key(self):
        response = self.http.get("/api/deployment")
        self.assertEqual(set(response.json), {"chainId", "address", "abi"})
        self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_voter_and_admin_pages_are_served_from_build_output(self):
        root = Path(self.directory.name)
        dist = root / "dist"
        assets = dist / "assets"
        assets.mkdir(parents=True)
        (dist / "ui1.html").write_text("voter page", encoding="utf-8")
        (dist / "ui2.html").write_text("admin page", encoding="utf-8")
        (assets / "app.js").write_text("bundle", encoding="utf-8")

        with patch("Backend.app.ROOT", root):
            http = create_app(self.client).test_client()
            for path, content in [
                ("/", b"voter page"),
                ("/ui1.html", b"voter page"),
                ("/ui2.html", b"admin page"),
                ("/assets/app.js", b"bundle"),
            ]:
                self.assertEqual(http.get(path, buffered=True).data, content)

    def test_invalid_voter_rejected_before_rpc(self):
        for value in ["bad", "", "0x12"]:
            response = self.http.get("/api/results", query_string={"voter": value})
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json["error"]["code"], "INVALID_VOTER")
        self.w3.eth.get_code.assert_not_called()

    def test_rpc_unavailable_is_503(self):
        self.w3.eth.get_code.side_effect = ConnectionError("RPC stopped")
        response = self.http.get("/api/results")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["error"]["code"], "GANACHE_UNAVAILABLE")

    def test_chain_mismatch_is_503(self):
        self.w3.eth.chain_id = 1
        response = self.http.get("/api/health")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["error"]["code"], "CHAIN_MISMATCH")

    def test_missing_bytecode_is_503(self):
        self.w3.eth.get_code.return_value = b""
        response = self.http.get("/api/results")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["error"]["code"], "DEPLOYMENT_UNAVAILABLE")

    def test_wrong_abi_or_contract_read_is_502(self):
        self.functions.phase.return_value.call.side_effect = ValueError("decode failure")
        response = self.http.get("/api/results")
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json["error"]["code"], "CONTRACT_READ_FAILED")

    def test_missing_config_returns_json_and_can_recover(self):
        path = Path(self.directory.name) / "later.json"
        http = create_app(deployment_path=path).test_client()
        response = http.get("/api/results")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["error"]["code"], "DEPLOYMENT_UNAVAILABLE")
        self.assertIn("no-store", response.headers["Cache-Control"])

    def test_invalid_config_is_rejected(self):
        for key, value in [("chainId", True), ("chainId", 0), ("abi", []), ("abi", [{}]), ("address", "bad"), ("address", "0x" + "0" * 40), ("rpcUrl", "file:///tmp/test"), ("rpcUrl", 123)]:
            with self.subTest(key=key, value=value):
                self.path.write_text(json.dumps({**self.config, key: value}), encoding="utf-8")
                with self.assertRaises(ElectionError):
                    ElectionClient(self.path)

    def test_states_map_to_expected_names(self):
        for number, label in enumerate(["Setup", "Open", "Closed"]):
            self.functions.phase.return_value.call.return_value = number
            self.assertEqual(self.client.results()["phase"], label)
        for number, label in enumerate(["Unregistered", "Eligible", "Voted"]):
            self.functions.voterStatus.return_value.call.return_value = number
            self.assertEqual(self.client.results(VOTER)["voterStatus"], label)

    def test_api_is_read_only(self):
        self.assertEqual(self.http.post("/api/results", json={"vote": 0}).status_code, 405)

    def test_activity_returns_empty_lists_when_abi_has_no_events(self):
        response = self.http.get("/api/activity")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json, {"voters": [], "events": []})

    def test_results_includes_eligible_voter_count_when_in_abi(self):
        extended_abi = ABI + [{"type": "function", "name": "eligibleVoterCount"}]
        self.path.write_text(json.dumps({**self.config, "abi": extended_abi}), encoding="utf-8")
        self.functions.eligibleVoterCount.return_value.call.return_value = 3
        client = ElectionClient(self.path, lambda rpc: self.w3)
        payload = client.results()
        self.assertEqual(payload["eligibleVoterCount"], "3")
        self.assertEqual(payload["contractAddress"], ADDRESS)

    def test_app_reloads_client_when_deployment_file_changes(self):
        path = Path(self.directory.name) / "dynamic.json"
        http = create_app(deployment_path=path).test_client()
        self.assertEqual(http.get("/api/deployment").status_code, 503)

        first = MagicMock()
        first.deployment = {"chainId": 1337, "address": ADDRESS, "abi": ABI}
        second = MagicMock()
        second.deployment = {"chainId": 1337, "address": VOTER, "abi": ABI}

        with patch("Backend.app.ElectionClient", side_effect=[first, second]) as ctor:
            path.write_text("v1", encoding="utf-8")
            self.assertEqual(http.get("/api/deployment").json["address"], ADDRESS)
            path.write_text("v2-updated", encoding="utf-8")
            self.assertEqual(http.get("/api/deployment").json["address"], VOTER)
            self.assertEqual(ctor.call_count, 2)


if __name__ == "__main__":
    unittest.main()

