// This harness creates no forms, opens no sockets and uses memory-only storage.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Asa;
using Dict = System.Collections.Generic.Dictionary<string,object>;

internal static class DiagnosticTest
{
    static int checks;
    static void Must(bool passed, string description)
    {
        if (!passed) throw new Exception("Failed: " + description);
        checks++;
    }
    static void Reject(Action action)
    {
        try { action(); }
        catch (InvalidOperationException) { checks++; return; }
        throw new Exception("Expected rejection");
    }
    sealed class Memory : IDiagnosticFiles
    {
        internal readonly Dictionary<string, int> sizes = new Dictionary<string, int>();
        internal readonly List<string> rows = new List<string>();
        internal bool broken;
        public IEnumerable<string> Names() { return sizes.Keys.ToArray(); }
        public void Remove(string key) { sizes.Remove(key); }
        public bool Append(string key, byte[] bytes, int maxBytes)
        {
            if (broken) throw new UnauthorizedAccessException(Secret);
            int size;
            sizes.TryGetValue(key, out size);
            if (size + bytes.Length > maxBytes) return false;
            sizes[key] = size + bytes.Length;
            rows.Add(Encoding.UTF8.GetString(bytes));
            return true;
        }
    }

    const string Secret = "PrivateName sip:private@example.invalid 0123456789 https://example.invalid/private\nmessage";
    static readonly DateTime Today = new DateTime(2026,12,27,0,0,0,DateTimeKind.Utc);
    sealed class Sim : IPhone
    {
        internal readonly Memory files = new Memory();
        internal readonly Engine engine;
        internal readonly Diagnostics log;
        internal readonly Dict data;
        internal string state = "ringing", hangError, statusError;
        internal bool failDial, failCheck;
        internal int dials, ends;
        long time;
        readonly long start = new DateTimeOffset(Today).ToUnixTimeMilliseconds();

        internal Sim(bool dry = false, bool retry = false, bool logging = true,
            bool full = false, bool broken = false)
        {
            if (full) files.sizes["asa-v1-20261227.jsonl"]=DailyLog.MaxBytes;
            files.broken=broken;
            if (logging) log = new Diagnostics(files, Today);
            engine = new Engine(this,"PrivateName",!dry,()=>start+time,()=>time,log);
            data = new Dict { {"id",Guid.NewGuid().ToString()}, {"recipient","PrivateName"},
                {"rehearsal",dry}, {"ring",15}, {"limit",60}, {"retry",retry}, {"attempt",1},
                {"immediate",false}, {"when",start+60000}, {"body",Secret}, {"token",new string('f',64)} };
        }
        public void Check(string name) { if (failCheck) throw new InvalidOperationException(Secret); }
        public string Dial(string name, DateTime expires, Func<bool> cancelled)
        {
            dials++; if (failDial) throw new InvalidOperationException(Secret); return Secret;
        }
        public void Hangup(string name, string handle) { ends++; if (hangError != null) throw new InvalidOperationException(hangError); }
        public string Status(string name, string handle) { if (statusError != null) throw new InvalidOperationException(statusError); return state; }
        internal void Send(string op) { engine.Handle(op,data); }
        internal void Wait(int ms) { time += ms; }
        internal void Fire() { Send("arm"); Wait(60000); Send("ready"); Send("dial"); }
        internal void Answer() { state="connected"; Wait(3000); Send("status"); }
        internal void Talk() { for(int i=0;i<6;i++){Wait(10000);Send("status");} }
        internal Dict[] Read(string events)
        {
            log.Dispose();
            Must(log.Issue == LogIssue.None, "storage health");
            string all = String.Concat(files.rows);
            Must(!all.Contains((string)data["id"]) && !all.Contains("PrivateName") && !all.Contains("sip:")
                && !all.Contains("0123456789") && !all.Contains("example.invalid") && !all.Contains("message")
                && !all.Contains(new string('f',64)), "no identifying content");
            var serializer = new JavaScriptSerializer();
            var parsed = files.rows.Select(s=>serializer.Deserialize<Dict>(s)).ToArray();
            Must(parsed.All(d=>d.Count==11 && Regex.IsMatch((string)d["job"], @"\A[0-9a-f]{12}\z") &&
                ((string)d["utc"]).EndsWith("Z", StringComparison.Ordinal) &&
                Enum.IsDefined(typeof(CallEvent), (string)d["event"])), "typed minimal schema");
            string observed = String.Join(" ", parsed.Select(d=>(string)d["event"]));
            Must(observed==events,"expected "+events+", saw "+observed);
            return parsed;
        }
    }
    static void Scenarios()
    {
        const string Fire = "ARMED READY DIAL_REQUESTED RINGING ";
        const string Close = " HANGUP_REQUESTED HANGUP_CONFIRMED";
        var s = new Sim(logging:false); s.Fire(); s.engine.Shutdown();
        Must(s.log==null && s.files.rows.Count==0 && s.ends==1, "opt-out default");
        s = new Sim(true); s.Send("arm");s.data["limit"]=90;s.Send("edit");s.Wait(60000);s.Send("ready");
        Reject(()=>s.Send("dial"));s.Send("cancel");
        var a = s.Read("ARMED EDITED READY REJECTED CANCELLED");
        Must(s.dials==0 && (string)a[0]["mode"]=="dry" && (int)a[1]["limitSec"]==90, "rehearsal limits");
        s = new Sim(true);s.Send("arm");s.Send("cancel");s.Send("arm");s.Wait(180000);s.engine.Tick();
        a=s.Read("ARMED CANCELLED ARMED EXPIRED");
        Must(!Equals(a[0]["job"],a[2]["job"]), "independent tags even with a reused client id");
        s = new Sim();s.Fire();s.Answer();s.Wait(4000);s.state="ended";s.Send("status");
        a=s.Read(Fire+"ANSWERED END_OBSERVED");
        Must(s.engine.Summary=="Linphoneで終話を確認","no attribution of who hung up");
        Must(a.All(d=>Equals(d["job"], a[0]["job"]) && (string)d["mode"]=="live"), "stable anonymous job");
        Must((int)a.Last()["elapsedMs"]==67000 && (int)a.Last()["talkMs"]==4000
            && (int)a.Last()["sinceDialMs"]==7000 && a.First()["talkMs"]==null, "separate durations");
        s = new Sim();s.Fire();s.Answer();s.Talk();s.Read(Fire+"ANSWERED TIME_LIMIT"+Close);
        s = new Sim();s.Fire();s.Answer();s.hangError="終話ボタンを特定できません。Linphoneで通話を終了してください。";
        Reject(s.Talk);
        a=s.Read(Fire+"ANSWERED TIME_LIMIT HANGUP_REQUESTED HANGUP_CONTROL_MISSING HANGUP_UNCONFIRMED");
        Must((int)a.Last()["talkMs"]==60000 && s.ends==1, "root cause survives hangup error");
        s = new Sim();s.Fire();s.Wait(16000);s.engine.Tick();s.Read(Fire+"MONITOR_LOST"+Close);
        s = new Sim();s.Fire();s.Send("cancel");s.Read(Fire+"CANCELLED"+Close);
        s = new Sim();s.Fire();s.Wait(15000);s.engine.Tick();s.Read(Fire+"NO_ANSWER"+Close);
        s = new Sim();s.Fire();s.state="connected";s.Wait(15000);s.engine.Tick();s.Read(Fire+"ANSWER_AT_LIMIT"+Close);
        s = new Sim();s.Fire();s.state="ended";s.engine.Tick();s.Read(Fire+"EARLY_END");
        s = new Sim();s.Fire();s.statusError=Secret;s.hangError=Secret;
        Reject(s.engine.Tick);s.Read(Fire+"STATE_ERROR HANGUP_REQUESTED HANGUP_UNCONFIRMED");
        s = new Sim();s.Fire();s.statusError="終話ボタンを確認できません。Linphoneを手動で確認してください。";
        s.engine.Tick();s.Read(Fire+"STATUS_END_CONTROL_MISSING STATE_ERROR"+Close);
        s = new Sim();s.failDial=true;Reject(s.Fire);s.Read("ARMED READY DIAL_REQUESTED DIAL_UNCONFIRMED");
        s = new Sim();s.failCheck=true;Reject(()=>s.Send("arm"));s.Read("CHECK_FAILED");
        s = new Sim(retry:true);s.Fire();s.Wait(15000);s.engine.Tick();s.Wait(60000);s.data["attempt"]=2;
        s.Send("ready");s.Send("dial");s.engine.Shutdown();
        a=s.Read(Fire+"NO_ANSWER"+Close+" RETRY_QUEUED READY DIAL_REQUESTED RINGING HELPER_STOP CANCELLED"+Close);
        Must((int)a.Last()["attempt"]==2 && (bool)a[0]["retry"] && (int)a.Last()["sinceDialMs"]==0, "retry timing");
        s = new Sim(broken:true);s.Fire();s.engine.Shutdown();s.log.Dispose();
        Must(s.log.Issue==LogIssue.Storage && s.dials==1 && s.ends==1, "storage errors do not suppress shutdown");
    }
    static void Retention()
    {
        var m = new Memory();
        foreach(string d in new[]{"20261223","20261224","20261225","20261226"})
            m.sizes["asa-v1-"+d+".jsonl"]=7;
        m.sizes["asa-v1-20260231.jsonl"]=7;
        m.sizes["keep.txt"]=7;
        var log=new DailyLog(m);
        log.Write(Today,null);
        Must(m.sizes.Count==4 && m.sizes.ContainsKey("asa-v1-20261225.jsonl")
            && m.sizes.ContainsKey("asa-v1-20261226.jsonl") && m.sizes.ContainsKey("keep.txt")
            && m.sizes.ContainsKey("asa-v1-20260231.jsonl"), "only exact managed names removed");
        Must(!DailyLog.IsOurs(@"..\asa-v1-20261227.jsonl"),"no subpaths");
        Must(log.Write(Today,new byte[DailyLog.MaxBytes]) && !log.Write(Today,new byte[1]), "hard daily cap");
        Must(log.Write(Today.AddDays(1),new byte[10]) && !m.sizes.ContainsKey("asa-v1-20261225.jsonl"),"next UTC day");
        var s=new Sim(full:true);
        s.Fire();s.engine.Shutdown();s.log.Dispose();
        Must(s.log.Issue==LogIssue.Capacity && s.ends==1,"cap reported without changing phone state");
    }
    static void Languages()
    {
        var t=new WindowsText();
        Must(!t.English && t.LogState(LogIssue.None,false,false).Contains("オフ"), "default language and setting");
        t.English=true;
        Must(t.Text("接続中 ・ 予行専用").Contains("Rehearsal") && t.LogNotice.Contains("256 KiB"),"English mode");
        Must(t.ConfirmLive("test").Contains("60 seconds") && t.ConfirmLive("test").Contains("real call"),"English consent");
        Must(t.Text("電話終了未確認。Linphoneを手動確認してください。再発信しません。終話ボタンを特定できません。Linphoneで通話を終了してください。")
            .Contains("End the call manually"),"English hangup warning");
        string rows=t.Rows(4);
        t.English=false;
        Must(t.Text(rows)==t.Rows(4) && t.Text("Connect for rehearsal")=="予行専用で接続を開始","Japanese restored");
    }
    public static int Main()
    {
        try { Scenarios();Retention();Languages(); }
        catch (Exception ex) { Console.Error.WriteLine(ex.Message); return 1; }
        Console.WriteLine("Diagnostics + localization OK: " + checks + " assertions (in memory only)");
        return 0;
    }
}
