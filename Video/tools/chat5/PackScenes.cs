// Build the eight QIGONG/BG20.PAK panels from the existing desktop atlas.
// csc /r:System.Drawing.dll PackScenes.cs
// PackScenes.exe views.png INDEX.BIN BG20.PAK
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

class PackScenes {
    const int W=320, H=536, Stride=512+W*H;
    static int R(int v){return (v>>16)&255;}
    static int G(int v){return (v>>8)&255;}
    static int B(int v){return v&255;}
    static int RGB(int r,int g,int b){return r*65536+g*256+b;}
    static int Bin(int v){return (R(v)>>3)*1024+(G(v)>>3)*32+(B(v)>>3);}
    static int Dist(int a,int b){
        int r=R(a)-R(b),g=G(a)-G(b),d=B(a)-B(b);
        return r*r*3+g*g*4+d*d*2;
    }
    static int Best(int color,int[] pal,int first){
        int error=int.MaxValue,pick=first;
        for(int i=first;i<256;i++){
            int d=Dist(color,pal[i]);
            if(d<error){pick=i;error=d;}
        }
        return pick;
    }
    static void Store(byte[] p,int offset,int n){Buffer.BlockCopy(BitConverter.GetBytes(n),0,p,offset,4);}
    static uint CRC(byte[] b){
        uint sum=0xffffffff;
        foreach(byte c in b){
            sum^=c;
            for(int i=0;i<8;i++) sum=(sum>>1)^((sum&1)>0?0xedb88320U:0);
        }
        return ~sum;
    }
    static void Encode(Bitmap atlas,int j,byte[] data,int[] pal){
        int at=j*Stride;
        int[] pixels=new int[W*H];
        using(var tile=new Bitmap(W,H,PixelFormat.Format32bppArgb)){
            using(var g=Graphics.FromImage(tile)){
                g.InterpolationMode=InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode=PixelOffsetMode.Half;
                g.DrawImage(atlas,new Rectangle(0,0,W,H),new Rectangle(j%4*362+2,j/4*543+2,358,538),GraphicsUnit.Pixel);
            }
            var b=tile.LockBits(new Rectangle(0,0,W,H),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
            Marshal.Copy(b.Scan0,pixels,0,pixels.Length);
            tile.UnlockBits(b);
        }
        const int N=32768;
        int[] hist=new int[N],colors=new int[N],r=new int[N],g0=new int[N],b0=new int[N];
        foreach(int v in pixels){int n=Bin(v);hist[n]++;r[n]+=R(v);g0[n]+=G(v);b0[n]+=B(v);}
        for(int n=0;n<N;n++)if(hist[n]>0)colors[n]=RGB(r[n]/hist[n],g0[n]/hist[n],b0[n]/hist[n]);
        // Only indices 16..47 can change. Keep all UI and sprite colors fixed.
        for(int k=47;k>=16;k--){
            double largest=-1;
            for(int n=0;n<N;n++)if(hist[n]>0){
                int v=colors[n];
                double score=Dist(v,pal[Best(v,pal,k+1)])*Math.Sqrt(hist[n]);
                if(score>largest){largest=score;pal[k]=v;}
            }
        }
        byte[] lookup=new byte[N];
        for(int step=0;step<7;step++){
            int[] count=new int[48],rs=new int[48],gs=new int[48],bs=new int[48];
            for(int n=0;n<N;n++)if(hist[n]>0){
                int k=Best(colors[n],pal,16);
                lookup[n]=(byte)k;
                if(k>=48)continue;
                count[k]+=hist[n];rs[k]+=r[n];gs[k]+=g0[n];bs[k]+=b0[n];
            }
            if(step<6)for(int k=16;k<48;k++)if(count[k]>0)
                pal[k]=RGB(rs[k]/count[k],gs[k]/count[k],bs[k]/count[k]);
        }
        for(int k=16;k<48;k++)Store(data,at+4*(k-16),pal[k]);
        for(int i=0;i<pixels.Length;i++)data[at+512+i]=lookup[Bin(pixels[i])];
    }
    static void Main(string[] args){
        byte[] index=File.ReadAllBytes(args[1]),data=new byte[8*Stride];
        if(index.Length!=8704||BitConverter.ToUInt32(index,16)!=0xbce49540)throw new InvalidDataException("QGP1 index");
        int[] palette=new int[256];
        Buffer.BlockCopy(index,64,palette,0,1024);
        using(var atlas=new Bitmap(args[0])){
            if(atlas.Width!=1448||atlas.Height!=1086)throw new InvalidDataException(atlas.Size.ToString());
            for(int i=0;i<8;i++)Encode(atlas,i,data,palette);
        }
        File.WriteAllBytes(args[2],data);
        Console.WriteLine("BG20.PAK {0} bytes CRC32 {1:X8}", data.Length,CRC(data));
    }
}
