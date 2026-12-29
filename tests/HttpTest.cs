// Compile via build.cmd test-http. Use only the ephemeral loopback test listener.
// The only phone passed to the engine is a test double. No UI, account, or contact lookup.
using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Web.Script.Serialization;
using System.Collections.Generic;

namespace Asa
{
    public static class HttpTest
    {
        static int port;
        const string Id = "abcdefghijklmnopabcdefghijklmnop";
        const string Source = "chrome-extension://" + Id;
        const string Recipient = "テストの端末";
        static readonly string Token = LocalHttp.NewToken();
        static readonly Encoding Utf8 = new UTF8Encoding(false, true);
        static int count;

        sealed class FakePhone : IPhone
        {
            public int checks, calls;
            public void Check(string name)
            {
                if (name != Recipient) throw new Exception("Unexpected target");
                checks++;
            }
            public string Dial(string name, DateTime expiresUtc, Func<bool> cancelled)
            {
                calls++; throw new Exception("Dial must never be called");
            }
            public string Status(string name, string handle) { throw new Exception("Unexpected status"); }
            public void Hangup(string name, string handle) { throw new Exception("Unexpected hangup"); }
        }

        static void Verify(bool ok, string test)
        {
            if (!ok) throw new Exception("FAILED: " + test);
            count++;
        }

        static Dictionary<string,object> Request(int expect, string path, string body = "{}",
            string method = "POST", string origin = Source, string token = null, string host = null,
            string extra = "", string media = "application/json")
        {
            string request = method + " /" + path + " HTTP/1.1\r\nHost: " + (host ?? "127.0.0.1:" + port) + "\r\n"
                + (origin == "" ? "" : "Origin: " + origin + "\r\n")
                + (token == "" ? "" : "Authorization: Bearer " + (token ?? Token) + "\r\n")
                + "Content-Type: " + media + "\r\nContent-Length: " + Utf8.GetByteCount(body)
                + "\r\n" + extra + "\r\n" + body;
            using (var socket = new TcpClient(AddressFamily.InterNetwork))
            {
                socket.SendTimeout = socket.ReceiveTimeout = 5000;
                socket.Connect(IPAddress.Loopback, port);
                using (NetworkStream stream = socket.GetStream())
                {
                    byte[] data = Utf8.GetBytes(request);
                    int split = Math.Min(19, data.Length);
                    stream.Write(data, 0, split);
                    stream.Write(data, split, data.Length - split);
                    var raw = new StreamReader(stream, Utf8).ReadToEnd();
                    Verify(raw.StartsWith("HTTP/1.1 " + expect + " ", StringComparison.Ordinal)
                        && raw.Contains("Cache-Control: no-store") && !raw.Contains(Token),
                        method + " " + path + " -> " + expect);
                    if (expect == 403) Verify(!raw.Contains("Access-Control-Allow-Origin:"), "unexpected CORS");
                    if (expect == 204)
                    {
                        Verify(raw.Contains("Access-Control-Allow-Origin: " + Source + "\r\n")
                            && raw.Contains("Access-Control-Allow-Headers: Authorization, Content-Type\r\n")
                            && raw.EndsWith("\r\n\r\n", StringComparison.Ordinal), "preflight");
                        return null;
                    }
                    string json = raw.Substring(raw.IndexOf("\r\n\r\n", StringComparison.Ordinal) + 4);
                    var obj = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
                    Verify((bool)obj["ok"] == (expect == 200), "result flag");
                    return obj;
                }
            }
        }

        public static int Main()
        {
            var phone = new FakePhone();
            var engine = new Engine(phone, Recipient, false);
            using (var http = new LocalHttp(engine, Id, Token))
            {
                http.Start();
                port = http.FixturePort;
                Verify(port > 0 && port != 17854, "test port isolated from real helper");
                try
                {
                    Verify(LocalHttp.NewToken() != Token && Token.Length == 64, "per-session token");
                    Request(204, "check", "", "OPTIONS", token: "", extra: "Access-Control-Request-Method: POST\r\n");
                    Request(403, "check", host: "localhost:" + port);
                    Request(403, "check", host: "127.0.0.1:17854");
                    Request(403, "check", origin: "https://example.invalid");
                    Request(403, "check", origin: "");
                    Request(401, "check", token: "");
                    Request(401, "check", token: new string('x', 64));
                    Request(405, "check", method: "GET");
                    Request(405, "unavailable");
                    Request(400, "check", media: "text/plain");
                    Request(400, "check", extra: "Content-Length: 2\r\n");
                    Request(400, "check", extra: "Transfer-Encoding: chunked\r\n");
                    Request(400, "check", "[]");
                    Request(400, "check", new string('a', 4097));
                    Verify(phone.checks == 0, "rejected messages do not reach phone");
                    var target = Request(200, "check");
                    Verify((string)target["recipient"] == Recipient && !(bool)target["live"], "UTF-8 target");
                    var serializer = new JavaScriptSerializer();
                    string id = Guid.NewGuid().ToString("D");
                    long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                    var booking = new Dictionary<string, object> { { "id", id }, { "recipient", Recipient },
                        { "immediate", true }, { "when", now }, { "ring", 45 }, { "limit", 300 }, { "retry", false } };
                    Request(409, "arm", serializer.Serialize(booking));
                    booking["rehearsal"] = false;
                    Request(409, "arm", serializer.Serialize(booking));
                    booking["rehearsal"] = true;
                    Request(200, "arm", serializer.Serialize(booking));
                    string job = serializer.Serialize(new { id = id, attempt = 1 });
                    Request(200, "ready", job);
                    Request(409, "dial", job);
                    Verify((string)Request(200, "cancel", job)["state"] == "ended", "cancelled");
                    Verify(phone.calls == 0, "no dial");
                }
                finally { engine.Shutdown(); }
            }
            Console.WriteLine("Local HTTP checks passed: " + count);
            return 0;
        }
    }
}
