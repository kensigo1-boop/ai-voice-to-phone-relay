using System;
using System.Diagnostics;
using System.Collections.Generic;

namespace Asa {
  // One locally approved destination and at most one live job per session.
  public sealed class Engine {
    readonly object sync = new object();
    readonly IPhone phone;
    readonly string name;
    readonly bool live;
    readonly Func<long> utc, mono;
    readonly Diagnostics diagnostics;
    volatile bool stopped;
    volatile string summary = "接続待ち";
    public string Summary { get { return summary; } }
    const long Late=120000, Month=30L*86400000;
    static readonly DateTime Epoch = new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
    sealed class Job {
      public string id,handle,state="armed",reason="",issue="";
      public long when,deadline,heartbeat,readyAt;
      public int ring,limit,attempt=1;
      public bool dry,retry,connected;
      public Guid trace;
      public long armedAt, dialAt=-1, answeredAt=-1;
      public volatile bool cancel;
    }
    volatile Job job;
    bool used;
    // Only a live dial spends the session. A dry run or a cancelled booking
    // before dialing may still use its key. Don't interrupt an approved retry.
    internal bool Spent { get { lock(sync) { return used && job != null && job.state=="ended"; } } }
    public Engine(IPhone phone,string recipient,bool live) :this(phone,recipient,live,null) {}
    internal Engine(IPhone phone,string recipient,bool live,Diagnostics log)
      :this(phone,recipient,live,()=>DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
        ()=>(long)(Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency),log) {}
    internal Engine(IPhone phone,string recipient,bool live,Func<long> wall,Func<long> elapsed,Diagnostics log=null) {
      Require(phone!=null && !String.IsNullOrWhiteSpace(recipient) && recipient.Length<=80,"発信先を確認してください");
      this.phone=phone; this.name=recipient; this.live=live; utc=wall; mono=elapsed; diagnostics=log;
    }
    void Log(Job j,CallEvent code) {
      if(diagnostics==null || j==null) return;
      // The diagnostic object sees only a fresh, independent tag, validated numbers and fixed codes.
      try {
        long m=mono();
        if(j.trace==Guid.Empty) { j.trace=Guid.NewGuid(); j.armedAt=m; }
        if(code==CallEvent.DIAL_REQUESTED) j.dialAt=m;
        if(code==CallEvent.ANSWERED) j.answeredAt=m;
        diagnostics.Record(utc(),j.trace,code,j.dry,j.attempt,j.ring,j.limit,j.retry,
          m-j.armedAt,j.dialAt<0?-1:m-j.dialAt,j.answeredAt<0?-1:m-j.answeredAt);
      } catch(Exception) { /* a diagnostic failure must not interrupt a call or cleanup */ }
    }
    void Check(Job j) {
      try { phone.Check(name); }
      catch(Exception) {
        if(diagnostics!=null) Log(j ?? new Job { dry=!live },CallEvent.CHECK_FAILED);
        throw;
      }
    }
    static void Require(bool ok,string message) { if(!ok) throw new InvalidOperationException(message); }
    static object Field(Dictionary<string,object> d,string key) {
      object x; Require(d.TryGetValue(key,out x),"設定に不足があります。拡張機能の版を確認してください"); return x;
    }
    static bool Flag(Dictionary<string,object> d,string k) {
      var x=Field(d,k); Require(x is bool,"動作の指定が不正です"); return (bool)x;
    }
    static long Number(Dictionary<string,object> d,string k,long min,long max) {
      var x=Field(d,k); Require(x is long || x is int,"数値が不正です");
      long v=Convert.ToInt64(x); Require(v>=min && v<=max,"日時または時間の範囲外です"); return v;
    }
    void Schedule(Job j,Dictionary<string,object> d,bool now) {
      long t=utc();
      long when=Number(d,"when",now?t-30000:t+5000,now?t+1000:t+Month);
      int ring=(int)Number(d,"ring",15,90), limit=(int)Number(d,"limit",60,1800);
      bool retry=Flag(d,"retry");
      j.when=when; j.ring=ring; j.limit=limit; j.retry=retry;
    }
    static void Valid(Job j) { Require(!j.cancel,"操作は取り消されました"); }
    void Due(Job j) {
      Valid(j);
      long t=utc();
      Require(!stopped && t>=j.when && t<j.when+Late,"予約時刻外のため発信しません");
    }
    object Target() { return new {ok=true,recipient=name,live=live}; }
    object Snapshot(Job j) {
      return new {ok=true,state=j.state,reason=j.reason,error=j.issue,attempt=j.attempt,when=j.when};
    }
    void End(Job j,string reason,string msg) {
      if(j.state!="closing") {
        switch(reason) {
          case "remote": Log(j,CallEvent.END_OBSERVED); break;
          case "early": Log(j,CallEvent.EARLY_END); break;
          case "expired": Log(j,CallEvent.EXPIRED); break;
          case "cancelled": Log(j,CallEvent.CANCELLED); break;
        }
      }
      j.state="ended"; j.reason=reason; summary=msg;
    }
    void Uncertain(Job j,Exception e) {
      if(diagnostics!=null && j.state=="closing") {
        switch(e.Message) {
          case "終話ボタンを特定できません。Linphoneで通話を終了してください。": Log(j,CallEvent.HANGUP_CONTROL_MISSING); break;
          case "通話画面が残っています。Linphoneで終話を確認してください。": Log(j,CallEvent.CALL_STILL_VISIBLE); break;
          case "終話操作済みです。Linphoneで確認してください。": Log(j,CallEvent.HANGUP_ALREADY_REQUESTED); break;
        }
      }
      Log(j,j.state=="closing"?CallEvent.HANGUP_UNCONFIRMED:CallEvent.DIAL_UNCONFIRMED);
      j.state="unconfirmed";
      j.issue="電話終了未確認。Linphoneを手動確認してください。再発信しません。"+e.Message;
      summary=j.issue;
      throw new InvalidOperationException(j.issue);
    }
    void Close(Job j,string reason,string msg) {
      switch(reason) {
        case "cancelled": Log(j,CallEvent.CANCELLED); break;
        case "no-answer": Log(j,CallEvent.NO_ANSWER); break;
        case "lost": Log(j,CallEvent.MONITOR_LOST); break;
        case "fault": Log(j,CallEvent.STATE_ERROR); break;
        case "limit": Log(j,CallEvent.TIME_LIMIT); break;
        case "boundary": Log(j,CallEvent.ANSWER_AT_LIMIT); break;
      }
      j.state="closing";
      Log(j,CallEvent.HANGUP_REQUESTED);
      try { phone.Hangup(name,j.handle); } catch(Exception e) { Uncertain(j,e); }
      Log(j,CallEvent.HANGUP_CONFIRMED);
      End(j,reason,msg);
      if(reason=="no-answer" && j.retry && !j.connected && j.attempt==1 && !j.cancel && !stopped) {
        j.handle=null; j.state="retry"; j.attempt=2; j.when=utc()+60000;
        j.dialAt=j.answeredAt=-1;
        Log(j,CallEvent.RETRY_QUEUED);
        summary="応答なし・終話を確認。60秒後に最後の1回を予定";
      }
    }
    void Refresh(Job j) {
      if(j.state=="armed" || j.state=="retry" || j.state=="ready") {
        if(utc()>=j.when+Late || (j.state=="ready" && mono()-j.readyAt>=30000))
          End(j,"expired","準備期限切れ。発信なし");
        return;
      }
      if(j.state!="ringing" && j.state!="connected") return;
      if(j.cancel || stopped) { Close(j,"cancelled","停止・終話を確認"); return; }
      if(mono()-j.heartbeat>=16000) { Close(j,"lost","拡張機能の監視が途絶えたため終話"); return; }
      string s;
      try { s=phone.Status(name,j.handle); }
      catch(Exception e) {
        j.issue=e.Message;
        if(j.issue=="終話ボタンを確認できません。Linphoneを手動で確認してください。") Log(j,CallEvent.STATUS_END_CONTROL_MISSING);
        Close(j,"fault","状態取得エラーで終話。"+e.Message); return;
      }
      if(s=="ended") {
        End(j,j.connected?"remote":"early",j.connected?"Linphoneで終話を確認":"応答確認前に通話終了。再試行なし"); return;
      }
      if((s!="ringing" && s!="connected") || (j.connected && s!="connected")) {
        Close(j,"fault","通話状態が不明なため終話"); return;
      }
      if(mono()>=j.deadline) {
        if(j.connected) Close(j,"limit","通話上限に達し終話");
        else if(s=="ringing") Close(j,"no-answer","応答なし・終話を確認");
        else Close(j,"boundary","呼出上限時に応答を検出。終話して再試行なし");
        return;
      }
      if(s=="connected" && !j.connected) {
        j.connected=true; j.state=s; j.deadline=mono()+j.limit*1000L; summary="応答を検出・通話中";
        Log(j,CallEvent.ANSWERED);
      }
    }
    public object Handle(string path,Dictionary<string,object> data) {
      Require(data!=null,"要求が不正です");
      // A cancellation can invalidate an in-progress Check before it queues for the lock.
      Job pending=job;
      if(path=="cancel" && pending!=null && Field(data,"id") as string==pending.id) pending.cancel=true;
      lock(sync) {
        Require(!stopped,"停止中です");
        Job j=job;
        if(path=="check") {
          Require(!used,"発信許可は使用済みです。補助ツールで停止後、新しく接続してください");
          Check(null); return Target();
        }
        string id=Field(data,"id") as string;
        if(path=="arm") {
          Guid guid;
          Require(Guid.TryParseExact(id,"D",out guid) && guid!=Guid.Empty,"予約IDが不正です");
          Require(!used,"発信許可は使用済みです。補助ツールで停止後、新しく接続してください");
          Require(j==null || j.state=="ended","前の予約が残っています");
          Require(Field(data,"recipient") as string==name,"発信先が一致しません");
          Job next=new Job { id=id,dry=Flag(data,"rehearsal") };
          Require(next.dry || live,"補助ツールは予行専用です");
          Schedule(next,data,Flag(data,"immediate"));
          Check(next); Require(!stopped,"停止中です");
          job=next; summary=next.dry?"予行待機中・発信なし":"予約待機中";
          Log(next,CallEvent.ARMED);
          return Target();
        }
        Require(j!=null && j.id==id,"予約IDが一致しません");
        if(path=="cancel") {
          Require(j.state!="unconfirmed",j.issue);
          if(j.state=="ringing" || j.state=="connected") Close(j,"cancelled","停止・終話を確認");
          else if(j.state!="ended") End(j,"cancelled","予約を解除しました");
          return Snapshot(j);
        }
        Valid(j);
        if(path=="edit") {
          Require(j.state=="armed" && utc()<j.when,"開始済みの予約は変更できません");
          Schedule(j,data,false); summary="予約を変更しました"; Log(j,CallEvent.EDITED); return Snapshot(j);
        }
        if(path=="status") {
          Refresh(j);
          if(j.state=="ringing" || j.state=="connected") j.heartbeat=mono();
          return Snapshot(j);
        }
        Require(path=="ready" || path=="dial","未対応の操作です");
        Require(Number(data,"attempt",1,2)==j.attempt,"試行番号が一致しません");
        if(path=="ready") {
          Require(j.state=="armed" || j.state=="retry","予約が有効ではありません");
          Due(j); Check(j); Due(j);
          j.state="ready"; j.readyAt=mono(); summary="発信前の確認完了"; Log(j,CallEvent.READY); return Target();
        }
        if(!live || j.dry || j.state!="ready") Log(j,CallEvent.REJECTED);
        Require(live && !j.dry && j.state=="ready","予行または準備未完了のため発信できません");
        Due(j); Check(j); Due(j);
        long left=Math.Min(j.when+Late-utc(),30000-(mono()-j.readyAt));
        Require(left>0,"発信準備の期限切れです");
        // The monitoring lease starts before Dial, including its final checks.
        used=true; j.state="attempted"; j.heartbeat=mono();
        summary="発信操作中";
        Log(j,CallEvent.DIAL_REQUESTED);
        try {
          j.handle=phone.Dial(name,Epoch.AddMilliseconds(utc()+left),()=>stopped || j.cancel);
          Require(!String.IsNullOrEmpty(j.handle),"通話画面を確認できません");
        } catch(Exception e) { Uncertain(j,e); }
        // Count ringing only after Linphone has returned our call window.
        j.deadline=mono()+j.ring*1000L;
        j.state="ringing"; summary="呼び出し中"; Log(j,CallEvent.RINGING);
        if(j.cancel || stopped) Close(j,"cancelled","停止・終話を確認");
        return Snapshot(j);
      }
    }
    public void Tick() { lock(sync) { if(!stopped && job!=null) Refresh(job); } }
    public void Shutdown() {
      stopped=true;
      lock(sync) {
        Job j=job;
        if(j==null) return;
        if(j.state!="ended") Log(j,CallEvent.HELPER_STOP);
        Require(j.state!="unconfirmed",j.issue);
        if(j.state=="ringing" || j.state=="connected") Close(j,"cancelled","終了・終話を確認");
        else if(j.state!="ended") End(j,"cancelled","予約解除");
      }
    }
  }
}
