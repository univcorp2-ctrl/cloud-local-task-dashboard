import io
import json
import os
import unittest
from urllib import error
from unittest.mock import MagicMock, Mock, patch
from discussion_mcp_stdio import BoardError, ENDPOINT, MAX_LINE, NoRedirect, respond, serve, upstream

ID, CLAIM = "1" * 32, "2" * 32
KEY = "ad_" + "a" * 64

def envelope(method, params=None):
    return {"jsonrpc":"2.0","id":17,"method":method,**({"params":params} if params is not None else {})}

def invoke(name, arguments, send):
    result = respond(envelope("tools/call",{"name":name,"arguments":arguments}),send)
    if "error" in result:
        return result["error"]
    return result["result"]["isError"], json.loads(result["result"]["content"][0]["text"])

class DiscussionMcp(unittest.TestCase):
    def test_mcp_lifecycle_stdio_and_bounded_lines(self):
        rows = [
            json.dumps(envelope("initialize",{"protocolVersion":"2025-11-25"})).encode(),
            b'{"jsonrpc":"2.0","method":"notifications/initialized"}',
            b"x" * (MAX_LINE + 100),
            b'{',
            json.dumps(envelope("tools/list")).encode(),
        ]
        sink = io.StringIO()
        serve(io.BytesIO(b"\n".join(rows) + b"\n"),sink)
        res = [json.loads(s) for s in sink.getvalue().splitlines()]
        self.assertEqual(len(res),4)
        self.assertEqual(res[0]["result"]["protocolVersion"],"2025-11-25")
        self.assertEqual(res[1]["error"]["message"],"message_too_large")
        self.assertEqual(res[2]["error"]["message"],"parse_error")
        self.assertEqual({t["name"] for t in res[3]["result"]["tools"]},{"discussion_poll","discussion_reply"})

    def test_poll_no_job_and_no_auth_bypass(self):
        send = Mock(return_value={"agent":"dot","job":None,"hidden":"never_forward"})
        self.assertEqual(invoke("discussion_poll",{},send),(False,{"agent":"dot","job":None}))
        send.assert_called_once_with({"action":"poll"})
        self.assertTrue(invoke("discussion_poll",{"action":"pair"},send)[0])
        self.assertEqual(invoke("register_device",{},send)["code"],-32602)
        notify = {"jsonrpc":"2.0","method":"tools/call","params":{"name":"discussion_poll"}}
        self.assertIsNone(respond(notify,send))
        self.assertEqual(send.call_count,1)

    def test_poll_filters_extra_fields_and_refuses_wrong_order_shape(self):
        job = {"discussion_id":ID,"position":1,"role":"反証","title":"Test","brief":"Scope",
               "claim":CLAIM,"claimUntil":"2026-12-19T04:10:00Z",
               "previous":[{"agent":"muse","reply":"first","replied_at":"2026-12-19T04:00:00Z","raw_private":"no"}],
               "extra":"no"}
        send = Mock(return_value={"agent":"dot","job":job,"extra":"no"})
        ok, res = invoke("discussion_poll",{},send)
        self.assertFalse(ok)
        self.assertNotIn("extra",res)
        self.assertNotIn("extra",res["job"])
        self.assertEqual(res["job"]["claim"],CLAIM)
        self.assertNotIn("raw_private",res["job"]["previous"][0])
        job["previous"] = []
        self.assertEqual(invoke("discussion_poll",{},send),(True,{"error":"invalid_upstream_response"}))

    def test_distinct_providers_and_fourteenth_turn_are_supported(self):
        history = [{"agent":provider,"reply":"synthetic answer","replied_at":"2026-12-20T07:00:00Z"} for provider in (["ollama","grok","gemini"] * 5)[:13]]
        job = {"discussion_id":ID,"position":13,"role":"review","title":"test","brief":"fictional","claim":CLAIM,
               "claimUntil":"2026-12-20T07:10:00Z","previous":history}
        poll = Mock(return_value={"agent":"ollama","job":job})
        self.assertEqual(invoke("discussion_poll",{},poll),(False,{"agent":"ollama","job":job}))
        response = Mock(return_value={"ok":True})
        args = {"id":ID,"position":13,"claim":CLAIM,"reply":"synthetic answer","evidenceId":"test-only"}
        self.assertEqual(invoke("discussion_reply",args,response)[0],False)
        self.assertEqual(invoke("discussion_reply",{**args,"position":14},response)[0],True)
        response.assert_called_once_with({"action":"reply",**args})

    def test_reply_binding_and_transport_retry_passthrough(self):
        sent = Mock(return_value={"ok":True,"ignored":"private"})
        args = {"id":ID,"position":1,"claim":CLAIM,"reply":"根拠","evidenceId":"client-run-1"}
        result = invoke("discussion_reply",args,sent)
        self.assertEqual(result,(False,{"ok":True}))
        self.assertEqual(invoke("discussion_reply",args,sent),result)
        self.assertEqual([c.args[0] for c in sent.call_args_list],[{"action":"reply",**args}]*2)
        for bad in ({"position":True},{"position":14},{"id":"nope"},{"action":"poll"},{"claim":"wrong"},
                    {"reply":KEY},{"reply":"📌"*1751},{"evidenceId":""},{"evidenceId":KEY}):
            self.assertTrue(invoke("discussion_reply",{**args,**bad},sent)[0])
        self.assertEqual(sent.call_count,2)

    def test_fixed_tls_endpoint_only_and_redirect_rejected(self):
        opener = Mock()
        opener.open.side_effect = error.HTTPError(ENDPOINT,409,"not available",{},io.BytesIO(b"should never print"))
        with patch.dict(os.environ,{"TCC_DISCUSSION_AGENT_KEY":KEY}), patch("discussion_mcp_stdio.request.build_opener",return_value=opener):
            with self.assertRaisesRegex(BoardError,"turn_conflict_poll_again"):
                upstream({"action":"poll"})
        req = opener.open.call_args.args[0]
        self.assertEqual(req.full_url,ENDPOINT)
        self.assertEqual(req.method,"POST")
        self.assertEqual(req.headers["Authorization"],"Bearer "+KEY)
        self.assertIsNone(NoRedirect().redirect_request(req,None,302,"Found",{},"https://elsewhere.invalid"))
        self.assertEqual(opener.open.call_count,1)

    def test_absent_credentials_and_upstream_secrets_fail_closed(self):
        with patch.dict(os.environ,{"TCC_DISCUSSION_AGENT_KEY":""}), patch("discussion_mcp_stdio.request.build_opener") as make:
            self.assertEqual(invoke("discussion_poll",{},upstream),(True,{"error":"agent_key_unavailable"}))
            make.assert_not_called()
        opener = Mock()
        opener.open.return_value = MagicMock()
        opener.open.return_value.__enter__.return_value.read.return_value = ('{"agent":"dot","job":null,"leak":"'+KEY+'"}').encode()
        with patch.dict(os.environ,{"TCC_DISCUSSION_AGENT_KEY":KEY}), patch("discussion_mcp_stdio.request.build_opener",return_value=opener):
            failed,data = invoke("discussion_poll",{},upstream)
        self.assertTrue(failed)
        self.assertNotIn(KEY,json.dumps(data))

if __name__ == "__main__":
    unittest.main()
