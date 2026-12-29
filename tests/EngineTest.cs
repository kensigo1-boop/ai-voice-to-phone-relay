using System;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using Asa;
using Dict=System.Collections.Generic.Dictionary<string,object>;

// No window/process or network access. Drives the Windows deadlines with two simulated clocks.
static class EngineTest {
  static int checks;
  static void Is(bool ok,string what){if(!ok)throw new Exception("FAILED "+what); checks++;}
  static void Deny(Action a,string what){try{a();}catch(InvalidOperationException){checks++;return;}throw new Exception("Accepted "+what);}
  sealed class Scenario : IPhone {
    public long t=1800000000000L,elapsed,dialDelay;
    public string state="ringing";
    public int dials,ends;
    public bool loseWindow,hangError,statusError;
    public readonly Engine engine;
    public readonly Dict data;
    public Scenario(bool live=true,bool dry=false,bool retry=false){
      engine=new Engine(this,"demo",live,()=>t,()=>elapsed);
      data=new Dict{{"id",Guid.NewGuid().ToString()},{"recipient","demo"},{"when",t+60000L},
        {"attempt",1},{"ring",30},{"limit",60},{"retry",retry},{"rehearsal",dry},{"immediate",false}};
    }
    public void Check(string name){Is(name=="demo","target");}
    public string Dial(string name,DateTime expires,Func<bool> cancelled){
      Is(!cancelled()&&expires.Kind==DateTimeKind.Utc&&expires> DateTimeOffset.FromUnixTimeMilliseconds(t).UtcDateTime,"deadline");
      Advance(dialDelay); // Final recipient check and Linphone window acquisition.
      dials++;if(loseWindow)throw new Exception("unknown");return "my-call";
    }
    public string Status(string name,string handle){Is(handle=="my-call","own status");if(statusError)throw new Exception("lost UI");return state;}
    public void Hangup(string name,string handle){Is(handle=="my-call","own hangup");ends++;if(hangError)throw new Exception("unknown");}
    public void Advance(long ms){t+=ms;elapsed+=ms;}
    public Dict Run(string op){
      var s=new JavaScriptSerializer();
      return s.Deserialize<Dict>(s.Serialize(engine.Handle(op,data)));
    }
    public void Fire(){Run("arm");Advance(60000);Run("ready");Run("dial");}
    public void Heartbeat(int n){for(int i=0;i<n;i++){Advance(5000);Run("status");}}
  }
  static void Main(){
    var s=new Scenario(false);Deny(()=>s.Run("arm"),"live on dry helper");
    foreach(var key in new[]{"immediate","rehearsal","retry","recipient","when","ring","limit"}){
      s=new Scenario();s.data.Remove(key);Deny(()=>s.Run("arm"),"missing "+key);
    }
    s=new Scenario();s.data["recipient"]="different";Deny(()=>s.Run("arm"),"wrong destination");
    s=new Scenario();s.data["rehearsal"]="true";Deny(()=>s.Run("arm"),"nonboolean");
    s=new Scenario();s.data["ring"]=14;Deny(()=>s.Run("arm"),"short");
    s.data["ring"]=91;Deny(()=>s.Run("arm"),"long");
    s.data["ring"]=15;s.data["limit"]=1801;Deny(()=>s.Run("arm"),"limit");
    s.data["limit"]=1800;s.data["when"]=s.t+30L*86400000+1;Deny(()=>s.Run("arm"),"far");
    s=new Scenario(true,true);s.Run("arm");s.Advance(60000);s.Run("ready");Deny(()=>s.Run("dial"),"dry fire");
    s.Run("cancel");Is(s.dials==0&&s.ends==0,"dry clean");
    Is(!s.engine.Spent && s.Run("check")["recipient"].Equals("demo"),"rehearsal can check again");
    s=new Scenario();s.Run("arm");Deny(()=>s.Run("ready"),"early");s.Advance(180000);Deny(()=>s.Run("ready"),"late");
    s=new Scenario();s.Run("arm");s.data["when"]=s.t+90000;s.data["ring"]=45;s.Run("edit");
    s.Advance(60000);Deny(()=>s.Run("ready"),"old timer");
    s.Advance(30000);Deny(()=>s.Run("dial"),"not ready");s.Run("ready");s.Advance(30000);Deny(()=>s.Run("dial"),"stale ready");
    s=new Scenario();s.Run("arm");s.Run("cancel");s.Advance(60000);Deny(()=>s.Run("ready"),"cancelled");
    s=new Scenario();s.Fire();Deny(()=>s.Run("dial"),"double");
    var id=s.data["id"];s.data["id"]=Guid.NewGuid().ToString();Deny(()=>s.Run("cancel"),"foreign");
    s.data["id"]=id;s.Run("cancel");s.Run("cancel");Is(s.dials==1&&s.ends==1,"idempotent");Deny(()=>s.Run("arm"),"spent");
    Is(s.engine.Spent,"retire spent key after hangup");Deny(()=>s.Run("check"),"spent key must not re-pair");
    s=new Scenario();s.Fire();s.Heartbeat(5);s.Advance(4999);s.engine.Tick();Is(s.ends==0,"before deadline");
    s.Advance(1);s.engine.Tick();Is(s.ends==1&&(string)s.Run("status")["reason"]=="no-answer","no answer");
    // A slow Dial must leave the whole configured answer window for each attempt.
    s=new Scenario(true,false,true);s.data["ring"]=15;s.dialDelay=10000;s.Fire();
    for(int attempt=1;attempt<=2;attempt++){
      s.Heartbeat(2);s.Advance(4999);s.engine.Tick();
      Is(s.dials==attempt&&s.ends==attempt-1,"still ringing 14999 ms after window confirmation");
      s.Advance(1);s.engine.Tick();var timeout=s.Run("status");
      Is((string)timeout["reason"]=="no-answer"&&s.ends==attempt,"end at 15000 ms after window confirmation");
      if(attempt==1){
        Is((string)timeout["state"]=="retry"&&Convert.ToInt64(timeout["when"])==s.t+60000,"retry from actual timeout");
        s.Advance(60000);s.data["attempt"]=2;s.Run("ready");s.Run("dial");
      }else Is((string)timeout["state"]=="ended","retry remains bounded");
    }
    // The monitor lease still includes Dial time, even with retries enabled.
    s=new Scenario(true,false,true);s.data["ring"]=15;s.dialDelay=10000;s.Fire();
    s.Advance(5999);s.engine.Tick();Is(s.ends==0,"monitor still valid at 15999 ms since dial request");
    s.Advance(1);s.engine.Tick();var lost=s.Run("status");
    Is(s.ends==1&&(string)lost["state"]=="ended"&&(string)lost["reason"]=="lost","monitor lost at 16000 ms without retry");
    s=new Scenario();s.Fire();s.Advance(15999);s.engine.Tick();Is(s.ends==0,"watch lease");s.Advance(1);s.engine.Tick();
    Is(s.ends==1&&(string)s.Run("status")["reason"]=="lost","lost browser");
    s=new Scenario();s.Fire();s.Heartbeat(5);s.state="connected";s.Advance(4999);s.engine.Tick();s.Run("status");
    s.Heartbeat(11);Is(s.ends==0,"answer near deadline");s.Advance(5000);s.engine.Tick();
    Is(s.ends==1&&(string)s.Run("status")["reason"]=="limit","talk time");
    s=new Scenario();s.Fire();s.state="connected";s.Run("status");s.state="ended";
    Is((string)s.Run("status")["reason"]=="remote"&&s.ends==0,"normal hangup");
    s=new Scenario(true,false,true);s.Fire();s.Heartbeat(6);var r=s.Run("status");
    Is((string)r["state"]=="retry"&&Convert.ToInt64(r["when"])==s.t+60000&&s.ends==1,"confirmed retry");
    Is(!s.engine.Spent,"retry pending is not a terminal state");
    s.Advance(60000);Deny(()=>s.Run("ready"),"stale attempt");s.data["attempt"]=2;s.Run("ready");s.Run("dial");
    s.Heartbeat(6);Is((string)s.Run("status")["state"]=="ended"&&s.dials==2&&s.ends==2,"bounded retry");
    s=new Scenario(true,false,true);s.Fire();s.Heartbeat(6);s.Run("cancel");s.Advance(60000);s.data["attempt"]=2;Deny(()=>s.Run("ready"),"stop retry");
    s=new Scenario(true,false,true);s.Fire();s.state="ended";Is((string)s.Run("status")["reason"]=="early"&&s.dials==1,"decline");
    s=new Scenario(true,false,true);s.Fire();s.Heartbeat(5);s.state="connected";s.Advance(5000);Is((string)s.Run("status")["reason"]=="boundary","ambiguous answer");
    s=new Scenario(true,false,true);s.Fire();s.statusError=true;Is((string)s.Run("status")["reason"]=="fault"&&s.ends==1,"status failure");
    s=new Scenario(true,false,true);s.Fire();s.hangError=true;s.Heartbeat(5);s.Advance(5000);Deny(()=>s.engine.Tick(),"hangup not verified");
    Is((string)s.Run("status")["state"]=="unconfirmed"&&s.ends==1,"lock unknown");Deny(()=>s.Run("arm"),"block new job");Deny(()=>s.engine.Shutdown(),"report unresolved");
    s=new Scenario();s.loseWindow=true;Deny(()=>s.Fire(),"lost window");Deny(()=>s.Run("cancel"),"unknown");Is(s.dials==1&&s.ends==0,"no blind hangup");
    s=new Scenario();s.Fire();s.engine.Shutdown();Is(s.ends==1,"stop helper");
    s=new Scenario();s.data["immediate"]=true;s.data["when"]=s.t;s.Run("arm");s.Run("ready");s.Run("dial");s.engine.Shutdown();Is(s.dials==1&&s.ends==1,"immediate");
    Console.WriteLine("Engine OK: "+checks+" assertions (including adapter invariants)");
  }
}
