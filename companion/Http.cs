using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace Asa
{
    // One fixed, loopback-only endpoint. No URL reservations, file service or settings.
    public sealed class LocalHttp : IDisposable
    {
        const int MaxHeader = 8192, MaxBody = 4096;
#if HTTP_FIXTURE
        const int Port = 0;
        internal int FixturePort { get { return ((IPEndPoint)listener.LocalEndpoint).Port; } }
        string Host { get { return "127.0.0.1:" + FixturePort; } }
#else
        const int Port = 17854;
        const string Host = "127.0.0.1:17854";
#endif
        static readonly Encoding Utf8 = new UTF8Encoding(false, true);
        static readonly HashSet<string> Paths = new HashSet<string>(StringComparer.Ordinal)
            { "/check", "/arm", "/edit", "/ready", "/dial", "/status", "/cancel" };
        readonly Engine engine;
        readonly string origin, bearer;
        readonly TcpListener listener = new TcpListener(IPAddress.Loopback, Port);
        readonly HashSet<TcpClient> clients = new HashSet<TcpClient>();
        volatile bool closed;

        public LocalHttp(Engine engine, string extensionId, string token)
        {
            if (engine == null) throw new ArgumentNullException("engine");
            if (extensionId == null || !Regex.IsMatch(extensionId, @"\A[a-p]{32}\z"))
                throw new ArgumentException("専用の拡張機能 ID を確認してください。");
            if (token == null || !Regex.IsMatch(token, @"\A[0-9a-f]{64}\z"))
                throw new ArgumentException("接続キーの形式が不正です。");
            this.engine = engine;
            origin = "chrome-extension://" + extensionId;
            bearer = "Bearer " + token;
        }

        public static string NewToken()
        {
            byte[] bytes = new byte[32];
            using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        }

        public void Start()
        {
            if (closed) throw new ObjectDisposedException("LocalHttp");
            listener.ExclusiveAddressUse = true;
            listener.Start(12);
            new Thread(Accept) { IsBackground = true, Name = "Asa.Local" }.Start();
        }

        void Accept()
        {
            while (!closed)
            {
                TcpClient client;
                try { client = listener.AcceptTcpClient(); }
                catch (ObjectDisposedException) { return; }
                catch (InvalidOperationException) { return; }
                catch (SocketException) { if (!closed) Thread.Sleep(100); continue; }
                lock (clients)
                {
                    if (closed || clients.Count >= 12) { client.Close(); continue; }
                    clients.Add(client);
                }
                ThreadPool.QueueUserWorkItem(Serve, client);
            }
        }

        void Serve(object state)
        {
            var client = (TcpClient)state;
            try
            {
                client.SendTimeout = 2000;
                client.NoDelay = true;
                using (NetworkStream stream = client.GetStream()) ProcessRequest(stream);
            }
            catch (IOException) { }
            catch (SocketException) { }
            catch (ObjectDisposedException) { }
            catch (InvalidOperationException) { }
            catch (ArgumentException) { }
            finally
            {
                lock (clients) clients.Remove(client);
                client.Close();
            }
        }

        static int Read(NetworkStream stream, byte[] buffer, int offset, int count, Stopwatch watch)
        {
            long left = 4000 - watch.ElapsedMilliseconds;
            if (left < 1) throw new IOException();
            stream.ReadTimeout = (int)left;
            int n = stream.Read(buffer, offset, count);
            if (n <= 0) throw new EndOfStreamException();
            return n;
        }

        bool Authorized(string supplied)
        {
            if (supplied.Length != bearer.Length) return false;
            int diff = 0;
            for (int i = 0; i < bearer.Length; ++i) diff |= bearer[i] ^ supplied[i];
            return diff == 0;
        }

        static string Header(Dictionary<string, string> headers, string name)
        {
            string value;
            return headers.TryGetValue(name, out value) ? value : "";
        }

        void ProcessRequest(NetworkStream stream)
        {
            // Exactly one HTTP/1.1 request per socket. Bound header/body size and total read time.
            var watch = Stopwatch.StartNew();
            var buf = new byte[MaxHeader + MaxBody];
            int size = 0, end = -1;
            while (end < 0 && size < MaxHeader)
            {
                int start = Math.Max(0, size - 3);
                size += Read(stream, buf, size, MaxHeader - size, watch);
                for (int i = start; i <= size - 4; ++i)
                    if (buf[i] == 13 && buf[i+1] == 10 && buf[i+2] == 13 && buf[i+3] == 10)
                    { end = i + 4; break; }
            }
            if (end < 0) { Bad(stream); return; }
            string[] lines = Encoding.ASCII.GetString(buf, 0, end - 4)
                .Split(new[] { "\r\n" }, StringSplitOptions.None);
            string[] req = lines[0].Split(' ');
            if (req.Length != 3 || req[2] != "HTTP/1.1" || lines.Length > 48) { Bad(stream); return; }
            var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 1; i < lines.Length; ++i)
            {
                string line = lines[i];
                int sep = line.IndexOf(':');
                if (sep < 1 || !Regex.IsMatch(line, @"\A[A-Za-z0-9-]+:[\x20-\x7e\t]*\z"))
                { Bad(stream); return; }
                string key = line.Substring(0, sep);
                if (headers.ContainsKey(key)) { Bad(stream); return; }
                headers.Add(key, line.Substring(sep + 1).Trim(' ', '\t'));
            }
            if (Header(headers, "Host") != Host || Header(headers, "Origin") != origin)
            {
                Reply(stream, "403 Forbidden", new { ok = false, error = "接続元が一致しません。" }, false);
                return;
            }
            if (headers.ContainsKey("Transfer-Encoding") || headers.ContainsKey("Content-Encoding")
                || headers.ContainsKey("Expect")) { Bad(stream); return; }
            if (!Paths.Contains(req[1]) || (req[0] != "POST" && req[0] != "OPTIONS"))
            {
                Reply(stream, "405 Method Not Allowed", new { ok = false, error = "許可されない操作です。" }, true);
                return;
            }
            if (req[0] == "OPTIONS")
            {
                string preflight = Header(headers, "Access-Control-Request-Method");
                if (size != end || (headers.ContainsKey("Content-Length") && Header(headers, "Content-Length") != "0")
                    || (preflight != "" && preflight != "POST")) { Bad(stream); return; }
                Reply(stream, "204 No Content", null, true);
                return;
            }
            if (!Authorized(Header(headers, "Authorization")))
            {
                Reply(stream, "401 Unauthorized", new { ok = false, error = "解除キーを貼り直してください。" }, true);
                return;
            }
            int length;
            if (!Regex.IsMatch(Header(headers, "Content-Type"),
                @"\Aapplication/json(?:;\s*charset=utf-8)?\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)
                || !Int32.TryParse(Header(headers, "Content-Length"), NumberStyles.None, CultureInfo.InvariantCulture, out length)
                || length < 2 || length > MaxBody || size > end + length) { Bad(stream); return; }
            while (size < end + length) size += Read(stream, buf, size, end + length - size, watch);
            Dictionary<string, object> body;
            try
            {
                var parser = new JavaScriptSerializer { MaxJsonLength = MaxBody, RecursionLimit = 8 };
                body = parser.DeserializeObject(Utf8.GetString(buf, end, length)) as Dictionary<string, object>;
            }
            catch (Exception) { Bad(stream); return; }
            if (body == null || closed) { Bad(stream); return; }
            object result;
            try { result = engine.Handle(req[1].Substring(1), body); }
            catch (Exception ex)
            {
                Reply(stream, "409 Conflict", new { ok = false, error = ex.Message }, true);
                return;
            }
            Reply(stream, "200 OK", result, true);
        }

        void Bad(NetworkStream stream)
        {
            Reply(stream, "400 Bad Request", new { ok = false, error = "接続要求の形式を確認してください。" }, false);
        }

        void Reply(NetworkStream stream, string status, object data, bool cors)
        {
            byte[] body = data == null ? new byte[0] :
                Utf8.GetBytes(new JavaScriptSerializer().Serialize(data));
            string headers = "HTTP/1.1 " + status + "\r\nConnection: close\r\nCache-Control: no-store\r\n"
                + "X-Content-Type-Options: nosniff\r\n"
                + (cors ? "Access-Control-Allow-Origin: " + origin + "\r\nVary: Origin\r\n" : "")
                + (data == null
                   ? "Access-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\n"
                   : "Content-Type: application/json; charset=utf-8\r\nContent-Length: " + body.Length.ToString(CultureInfo.InvariantCulture) + "\r\n");
            byte[] head = Encoding.ASCII.GetBytes(headers + "\r\n");
            stream.Write(head, 0, head.Length);
            if (body.Length > 0) stream.Write(body, 0, body.Length);
        }

        public void Dispose()
        {
            if (closed) return;
            closed = true;
            listener.Stop();
            lock (clients) foreach (TcpClient client in clients) client.Close();
        }
    }
}
