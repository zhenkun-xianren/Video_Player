// Build with the .NET Framework 4.x C# compiler. Only the existing atlas pixels and timings are used.
using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Globalization;

public static class PackMotion {
    const int W=320, H=480, Screen=800, X=240, Pal=64, Clips=1088, Frames=1664, First=48;
    const int Limit=24*1024*1024;
    const int Bins=1<<18;
    static readonly int[] Bg=new int[Screen*H], Colors=new int[256], Count=new int[Bins];
    static readonly long[] Sr=new long[Bins], Sg=new long[Bins], Sb=new long[Bins];
    static readonly byte[] Map=new byte[Bins], BgIndex=new byte[Screen*H];
    static readonly uint[] Tc=MakeCrcTable();
    static long Error, PixelCount;
    static int MaxError;
    public class Atlas { public string file; public int columns; public int[] delays; }
    public class Gesture { public string label; public Atlas clip; }
    public class Direct { public string from,to; public Atlas clip; }
    public class Meta {
        public int[] crop;
        public string neutral;
        public Dictionary<string,Atlas> actions,entries;
        public Dictionary<string,Gesture> speech;
        public Direct[] shortcuts;
    }
    public class Item {
        public string key,path;
        public Atlas spec;
        public int id,kind,from,to,flags;
    }
    static void Require(bool v,string why){ if(!v)throw new InvalidDataException(why); }
    static uint[] MakeCrcTable(){
        uint[] table=new uint[256];
        for(uint k=0;k<256;k++){
            uint a=k;
            for(int j=0;j<8;j++)a=(a>>1)^((a&1)!=0?0xEDB88320U:0U);
            table[k]=a;
        }
        return table;
    }
    internal static uint Crc(byte[] b){
        uint a=0xffffffffU;
        for(int i=0;i<b.Length;i++)a=Tc[(a^b[i])&255]^(a>>8);
        return ~a;
    }
    static void U16(byte[] b,int p,int v){
        Require(v>=0 && v<=65535,"u16 overflow");
        b[p]=(byte)v;b[p+1]=(byte)(v>>8);
    }
    static void U32(byte[] b,int p,uint v){
        b[p]=(byte)v;b[p+1]=(byte)(v>>8);b[p+2]=(byte)(v>>16);b[p+3]=(byte)(v>>24);
    }
    static int Mix(int fg,int bg,int a){return (fg*a+bg*(255-a)+127)/255;}
    static int R(int c){return (c>>16)&255;}
    static int G(int c){return (c>>8)&255;}
    static int B(int c){return c&255;}
    static int Color3(int r,int g,int b){return (r<<16)|(g<<8)|b;}
    static int Bin(int c){return (R(c)>>2)*4096+(G(c)>>2)*64+(B(c)>>2);}
    static int D(int p,int q){
        int r=R(p)-R(q),g=G(p)-G(q),b=B(p)-B(q);
        return 3*r*r+4*g*g+2*b*b;
    }
    static int Over(int c,int bg){
        int a=(int)((uint)c>>24);
        if(a==0)return bg;
        if(a==255)return c&0xffffff;
        return Color3(Mix(R(c),R(bg),a),Mix(G(c),G(bg),a),Mix(B(c),B(bg),a));
    }
    static void Background(){
        // Indices 0..15 are reserved for board UI. Reproduce the stage colors in app.css.
        int[] ui={0x16121e,0xffffff,0x2c1038,0xc9ecce,0xffd7ee,0x653e59,0xb578b5,0xe8ddec,
                  0xffb671,0xf87986,0x35164b,0x633785,0x292132,0x543249,0xd19fdf,0x000000};
        Array.Copy(ui,Colors,ui.Length);
        for(int i=0;i<32;i++)Colors[16+i]=Over((int)Math.Round(i*255/31.0)<<24|0x35164b,0x633785);
        for(int y=0;y<H;y++)for(int x=0;x<Screen;x++){
            double u=(x+.5-Screen*.51)/(Screen*.51),v=(y+.5-H*.34)/(H*.66);
            double ratio=Math.Min(1,Math.Sqrt((u*u+v*v)/2.0)/.74);
            int idx=16+(int)Math.Round(31*ratio);
            BgIndex[y*Screen+x]=(byte)idx;Bg[y*Screen+x]=Colors[idx];
        }
    }
    internal static List<Item> ReadClips(string art){
        string raw=File.ReadAllText(Path.Combine(art,"clips.js"),Encoding.UTF8).Trim();
        Require(raw.StartsWith("window.motionClips =") && raw.EndsWith(";"),"Unexpected motion index");
        Meta m=new JavaScriptSerializer().Deserialize<Meta>(raw.Substring(raw.IndexOf('{')).TrimEnd(';'));
        Require(m.crop.SequenceEqual(new[]{X,0,W,H}) && m.neutral=="speak","Wrong atlas format");
        var list=new List<Item>();
        string[] keys={"idle","greet","listen","think","speak","nod","shy","laugh","speakPoint","speakBoth","speakChest"};
        for(int i=1;i<keys.Length;i++){
            string k=keys[i];Atlas a=i<=7?m.actions[k]:m.speech[k].clip;
            bool speech=i==4 || i>=8;
            list.Add(new Item{key=k,spec=a,flags=(speech?3:(i==2 || i==3?1:0)),to=i});
        }
        foreach(int i in new[]{1,2,3,5,6,7})
            list.Add(new Item{key="in_"+keys[i],spec=m.entries[keys[i]],kind=1,from=0,to=i});
        foreach(Direct route in m.shortcuts){
            int f=Array.IndexOf(keys,route.from),t=Array.IndexOf(keys,route.to);
            Require(f>0 && t>0,"Unknown direct transition");
            list.Add(new Item{key=route.from+"_"+route.to,spec=route.clip,kind=2,from=f,to=t});
        }
        Require(list.Count==18 && list.Sum(i=>i.spec.delays.Length)==411,"Missing clips or frames");
        int id=0;
        foreach(Item c in list){
            c.id=++id;
            c.path=Path.Combine(art,Path.GetFileName(c.spec.file));
            Require(c.key.Length<=15 && c.spec.columns==6 && c.spec.delays.All(v=>v>=1 && v<=5000)
                && File.Exists(c.path),"Bad atlas "+c.key);
        }
        Require(list.Select(t=>t.path).Distinct().Count()==18,"Duplicate atlas");
        return list;
    }
    // GDI+ supplies straight-alpha BGRA in little endian order.
    internal static int[] AtlasPixels(Item item){
        using(var b=new Bitmap(item.path)){
            int n=item.spec.delays.Length,cols=item.spec.columns;
            Require(b.Width==cols*W && b.Height==((n+cols-1)/cols)*H,"Atlas geometry "+item.key);
            var rect=new Rectangle(0,0,b.Width,b.Height);
            var data=b.LockBits(rect,ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
            try{
                int[] pixels=new int[b.Width*b.Height];
                for(int y=0;y<b.Height;y++)
                    Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),pixels,y*b.Width,b.Width);
                return pixels;
            } finally {b.UnlockBits(data);}
        }
    }
    static void Histogram(List<Item> list){
        foreach(Item c in list){
            int[] a=AtlasPixels(c);int stride=c.spec.columns*W;
            for(int k=0;k<c.spec.delays.Length;k++){
                int baseAt=k/c.spec.columns*H*stride+(k%c.spec.columns)*W;
                for(int y=0;y<H;y++)for(int x=0;x<W;x++){
                    int v=a[baseAt+y*stride+x];
                    if((v>>24)==0)continue;
                    int color=Over(v,Bg[y*Screen+x+X]);int b=Bin(color);
                    Count[b]++;Sr[b]+=R(color);Sg[b]+=G(color);Sb[b]+=B(color);
                }
            }
        }
    }
    static int Center(double r,double g,double b,double w){
        return Color3((int)Math.Round(r/w),(int)Math.Round(g/w),(int)Math.Round(b/w));
    }
    static void Palette(){
        // Weighted farthest-point initialization, then Lloyd iterations on occupied 6-bit bins.
        int[] bins=Enumerable.Range(0,Bins).Where(k=>Count[k]>0).ToArray();
        int[] center=new int[Bins],minimum=new int[Bins];
        double[] w=new double[Bins];
        foreach(int i in bins){
            w[i]=Math.Pow(Count[i],0.76);
            center[i]=Center(Sr[i],Sg[i],Sb[i],Count[i]);minimum[i]=Int32.MaxValue;
        }
        int best=bins.OrderByDescending(k=>Count[k]).First();
        for(int c=First;c<256;c++){
            Colors[c]=center[best];double score=-1;
            foreach(int i in bins){
                minimum[i]=Math.Min(minimum[i],D(Colors[c],center[i]));
                double s=minimum[i]*Math.Sqrt(w[i]);
                if(s>score){score=s;best=i;}
            }
        }
        for(int loop=0;loop<=10;loop++){
            double[] r=new double[256],g=new double[256],b=new double[256],weight=new double[256];
            foreach(int i in bins){
                int dist=Int32.MaxValue,winner=First;
                for(int c=First;c<256;c++){
                    int dd=D(center[i],Colors[c]);
                    if(dd<dist){dist=dd;winner=c;}
                }
                Map[i]=(byte)winner;
                double a=w[i]/Count[i];weight[winner]+=w[i];
                r[winner]+=Sr[i]*a;g[winner]+=Sg[i]*a;b[winner]+=Sb[i]*a;
            }
            if(loop!=10)for(int k=First;k<256;k++)if(weight[k]>0)Colors[k]=Center(r[k],g[k],b[k],weight[k]);
        }
        Console.WriteLine("Occupied bins: "+bins.Length);
    }
    static byte[] PackFrame(int[] pixels,Atlas a,int k){
        int stride=a.columns*W,begin=(k/a.columns)*stride*H+(k%a.columns)*W;
        byte[] frame=new byte[H*4+W*H];int at=H*4;
        for(int y=0;y<H;y++){
            int row=begin+y*stride,left=0,right=W;
            while(left<W && (pixels[row+left]>>24)==0)left++;
            if(left==W)continue;
            while(right>left && (pixels[row+right-1]>>24)==0)right--;
            U16(frame,y*4,left);U16(frame,y*4+2,right-left);
            for(int x=left;x<right;x++){
                int v=pixels[row+x],pos=y*Screen+X+x;
                if((v>>24)==0){frame[at++]=BgIndex[pos];continue;}
                int color=Over(v,Bg[pos]);byte idx=Map[Bin(color)];
                Require(idx>=First,"Palette lookup failed");
                frame[at++]=idx;
                int d=Colors[idx],r=R(color)-R(d),g=G(color)-G(d),b=B(color)-B(d);
                Error+=r*r+g*g+b*b;PixelCount++;
                MaxError=Math.Max(MaxError,Math.Max(Math.Abs(r),Math.Max(Math.Abs(g),Math.Abs(b))));
            }
        }
        Require(at>H*4,"Empty frame");
        Array.Resize(ref frame,at);return frame;
    }
    static void Main(string[] args){
        if(args.Length!=2)throw new ArgumentException("Use PackMotion <desktop asset directory> <local staging directory>");
        Directory.CreateDirectory(args[1]);
        var items=ReadClips(args[0]);
        Background();Histogram(items);Palette();
        var index=new byte[(Frames+411*16+511)&~511];
        Encoding.ASCII.GetBytes("QGP1").CopyTo(index,0);
        U16(index,4,1);U16(index,6,64);U32(index,8,(uint)index.Length);
        U16(index,24,Screen);U16(index,26,H);U16(index,28,X);U16(index,30,0);
        U16(index,32,W);U16(index,34,H);U16(index,36,items.Count);U16(index,38,411);
        U32(index,40,Pal);U32(index,44,Clips);U32(index,48,Frames);U32(index,52,Screen*H);
        U16(index,56,4);U16(index,58,256);U32(index,60,1);
        for(int k=0;k<256;k++)U32(index,Pal+4*k,(uint)Colors[k]);
        byte[] payload;
        using(var data=new MemoryStream(Limit)){
            data.Write(BgIndex,0,BgIndex.Length);
            int seq=0;
            foreach(Item c in items){
                int entry=Clips+(c.id-1)*32;
                Encoding.ASCII.GetBytes(c.key).CopyTo(index,entry);
                U16(index,entry+16,seq);U16(index,entry+18,c.spec.delays.Length);
                U32(index,entry+20,(uint)c.spec.delays.Sum());
                index[entry+24]=(byte)c.id;index[entry+25]=(byte)c.kind;
                index[entry+26]=(byte)c.from;index[entry+27]=(byte)c.to;
                U32(index,entry+28,(uint)c.flags);
                int[] pix=AtlasPixels(c);
                for(int k=0;k<c.spec.delays.Length;k++){
                    byte[] encoded=PackFrame(pix,c.spec,k);
                    while((data.Position&31)!=0)data.WriteByte(0);
                    int offset=Frames+(seq++)*16;
                    U32(index,offset,(uint)data.Position);U32(index,offset+4,(uint)encoded.Length);
                    U32(index,offset+8,Crc(encoded));U16(index,offset+12,c.spec.delays[k]);
                    index[offset+14]=(byte)c.id;index[offset+15]=(byte)k;
                    data.Write(encoded,0,encoded.Length);
                }
                Console.WriteLine("{0,2} {1,-14} {2,3} frames {3,4} ms",c.id,c.key,c.spec.delays.Length,c.spec.delays.Sum());
            }
            Require(seq==411,"Bad frame count");
            while((data.Position&511)!=0)data.WriteByte(0);
            payload=data.ToArray();
        }
        Require(index.Length+payload.Length<=Limit,"Package exceeds 24 MiB");
        U32(index,12,(uint)payload.Length);
        uint bodyCrc=Crc(payload);U32(index,20,bodyCrc);
        uint indexCrc=Crc(index);U32(index,16,indexCrc);
        File.WriteAllBytes(Path.Combine(args[1],"MOTION.PAK"),payload);
        File.WriteAllBytes(Path.Combine(args[1],"INDEX.BIN"),index);
        Console.WriteLine("PAK {0} CRC {1:X8}; INDEX {2} CRC {3:X8}; available in 24 MiB {4}",
            payload.Length,bodyCrc,index.Length,indexCrc,Limit-payload.Length-index.Length);
        Console.WriteLine("Visible pixels {0}; channel RMS {1:F3}; peak channel error {2}",
            PixelCount,Math.Sqrt(Error/(3.0*PixelCount)),MaxError);
    }
}
