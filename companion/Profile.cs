using System;
using System.IO;
using System.Diagnostics;
using System.Windows.Forms;
namespace Asa {
  internal static class Profile {
    public static int Open() {
      try {
        string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string data=Path.Combine(local,"AsaCallLab","Chrome-030");
        string guide=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Guide.html");
        if(!File.Exists(guide)) throw new IOException("Guide.html が見つかりません。ZIPをすべて展開してください。");
        foreach(string root in new[]{Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
          Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), local}){
          string path=Path.Combine(root,@"Google\Chrome\Application\chrome.exe");
          if(!File.Exists(path))continue;
          Directory.CreateDirectory(data);
          if((File.GetAttributes(data)&FileAttributes.ReparsePoint)!=0) throw new IOException("専用保存先がリンクのため中止しました。");
          Process.Start(new ProcessStartInfo(path,"--user-data-dir=\""+data+"\" --no-default-browser-check --new-window \""+
            new Uri(guide).AbsoluteUri+"\" chrome://extensions/"){UseShellExecute=false});
          return 0;
        }
        throw new FileNotFoundException("Google Chrome を標準のインストール先で確認できません。");
      } catch(Exception e){ MessageBox.Show(e.Message,"専用 Chrome を開けません"); return 1; }
    }
  }
}
