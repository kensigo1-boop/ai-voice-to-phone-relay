using System;
using System.IO;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
class GenerateIcons {
 static Color C(string s){return ColorTranslator.FromHtml(s);}
 static GraphicsPath Round(float x,float y,float w,float h,float rad){var p=new GraphicsPath();float d=rad*2;p.AddArc(x,y,d,d,180,90);p.AddArc(x+w-d,y,d,d,270,90);p.AddArc(x+w-d,y+h-d,d,d,0,90);p.AddArc(x,y+h-d,d,d,90,90);p.CloseFigure();return p;}
 static void Draw(Graphics g){
  g.SmoothingMode=SmoothingMode.AntiAlias;
  using(var bg=new SolidBrush(C("#125956")))using(var cream=new SolidBrush(C("#fff3df")))using(var gold=new SolidBrush(C("#ffbf69")))
  using(var round=Round(4,4,120,120,28)){g.FillPath(bg,round);
   using(var bell=new GraphicsPath()){bell.StartFigure();bell.AddBezier(64,25,47,25,36,37,36,56);bell.AddLine(36,56,36,68);bell.AddBezier(36,68,36,76,31,83,24,89);bell.AddLine(24,89,104,89);bell.AddBezier(104,89,97,83,92,76,92,68);bell.AddLine(92,68,92,56);bell.AddBezier(92,56,92,37,81,25,64,25);bell.CloseFigure();g.FillPath(cream,bell);}
   g.FillPie(gold,55,87,18,18,0,180);
   using(var pen=new Pen(C("#125956"),9)){pen.StartCap=pen.EndCap=LineCap.Round;g.DrawBezier(pen,47,47,45,59,61,75,73,73);pen.Width=13;g.DrawLine(pen,47,47,51,43);g.DrawLine(pen,73,73,77,69);}
   using(var pen=new Pen(C("#ffbf69"),6)){pen.StartCap=pen.EndCap=LineCap.Round;g.DrawBezier(pen,22,43,24,36,29,31,34,28);g.DrawBezier(pen,106,43,104,36,99,31,94,28);}
  }
 }
 static byte[] Png(int size){using(var b=new Bitmap(size,size,PixelFormat.Format32bppArgb))using(var g=Graphics.FromImage(b))using(var m=new MemoryStream()){g.Clear(Color.Transparent);g.ScaleTransform(size/128f,size/128f);Draw(g);b.Save(m,ImageFormat.Png);return m.ToArray();}}
 static void Main(){var sizes=new[]{16,32,48,64,128,256};var data=new List<byte[]>();foreach(var n in sizes){var png=Png(n);data.Add(png);if(n==16||n==32||n==48||n==128)File.WriteAllBytes("extension/phone"+n+".png",png);}
 File.WriteAllBytes("branding/icon-preview.png",Png(384));
 using(var output=new BinaryWriter(File.Create("branding/relay.ico"))){output.Write((ushort)0);output.Write((ushort)1);output.Write((ushort)sizes.Length);int start=6+16*sizes.Length;for(int i=0;i<sizes.Length;i++){int n=sizes[i];output.Write((byte)(n==256?0:n));output.Write((byte)(n==256?0:n));output.Write((byte)0);output.Write((byte)0);output.Write((ushort)1);output.Write((ushort)32);output.Write(data[i].Length);output.Write(start);start+=data[i].Length;}foreach(var png in data)output.Write(png);}
 }
}
