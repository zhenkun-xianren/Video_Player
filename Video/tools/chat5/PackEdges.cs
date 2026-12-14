// Build with PackMotion.cs using /main:PackEdges. The QGP1 and BG20 files
// are read-only inputs. A compact overlay restores coverage that the original
// purple-matted L8 character cells could not represent.
using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;

public static class PackEdges {
    const int Width=320,Height=480,Rows=1920,Colors=48,Frames=411;
    const int Tables=9*Colors*256,Commands=Tables+2048;
    const int Clear=80,Solid=208,Retain=232;
    static int A(int v){return (int)((uint)v>>24);}
    static int R(int v){return v>>16&255;}
    static int G(int v){return v>>8&255;}
    static int B(int v){return v&255;}
    static int Argb(int a,int r,int g,int b){return a<<24|r<<16|g<<8|b;}
    static int Mix(int p,int q,int a){return (p*a+q*(255-a)+127)/255;}
    static int Dist(int x,int y) {
        int r=R(x)-R(y),g=G(x)-G(y),b=B(x)-B(y),a=A(x)-A(y);
        return r*r*3+g*g*4+b*b*2+a*a*3;
    }
    static int Over(int p,int q){
        int a=A(p);
        return Argb(0,Mix(R(p),R(q),a),Mix(G(p),G(q),a),Mix(B(p),B(q),a));
    }
    static int ScoreColor(int v){return A(v)<<24|Over(v,0x808080);}
    static int Best(int[] palette,int first,int color){
        int k=first,score=int.MaxValue;
        for(int j=first;j<palette.Length;j++){
            int d=Dist(palette[j],color);
            if(d<score){score=d;k=j;}
        }
        return k;
    }
    static void Check(bool ok,string why){if(!ok)throw new InvalidDataException(why);}
    // Trim only the faint outer matte. Keep a graded antialiased transition
    // on the actual silhouette; high-coverage pixels use the original artwork.
    static int Key(int v){
        int a=(A(v)-Clear)*255/(Solid-Clear);
        return Argb((a&240)+8,(R(v)&240)+8,(G(v)&240)+8,(B(v)&240)+8);
    }
    static int[] Cluster(Dictionary<int,int> histogram,Dictionary<int,byte> lookup){
        int[] bins=histogram.Keys.OrderBy(v=>v).ToArray(),scored=bins.Select(ScoreColor).ToArray();
        int[] centers=new int[Colors],best=Enumerable.Repeat(int.MaxValue,bins.Length).ToArray();
        int next=Array.IndexOf(bins,bins.OrderByDescending(v=>histogram[v]).First());
        for(int k=1;k<Colors;k++){
            centers[k]=bins[next];
            int c=ScoreColor(centers[k]);double top=-1;
            for(int n=0;n<bins.Length;n++){
                best[n]=Math.Min(best[n],Dist(scored[n],c));
                double score=best[n]*Math.Sqrt(histogram[bins[n]]);
                if(score>top){top=score;next=n;}
            }
        }
        for(int round=0;round<=9;round++){
            int[] ps=centers.Select(ScoreColor).ToArray();
            long[] total=new long[Colors],alpha=new long[Colors],red=new long[Colors],
                   green=new long[Colors],blue=new long[Colors];
            for(int n=0;n<bins.Length;n++){
                int k=Best(ps,1,scored[n]),v=bins[n];
                lookup[v]=(byte)k;
                long w=histogram[v],wa=w*A(v);
                total[k]+=w;alpha[k]+=wa;red[k]+=wa*R(v);green[k]+=wa*G(v);blue[k]+=wa*B(v);
            }
            if(round<9)for(int k=1;k<Colors;k++)if(alpha[k]>0)
                centers[k]=Argb((int)(alpha[k]/total[k]),(int)(red[k]/alpha[k]),(int)(green[k]/alpha[k]),(int)(blue[k]/alpha[k]));
        }
        return centers;
    }
    // Run commands: skip 1..128 bytes, restore 1..64 background cells, or
    // replace 1..64 cells. Neither source row bounds nor frame times change.
    static void Encode(BinaryWriter writer,int[] v) {
        for(int i=0;i<v.Length;){
            int op=Math.Sign(v[i]),n=1;
            while(i+n<v.Length&&n<(op<0?128:64)&&Math.Sign(v[i+n])==op)n++;
            writer.Write((byte)((op<0?0:op==0?128:192)+n-1));
            if(op>0)for(int x=0;x<n;x++)writer.Write((byte)v[i+x]);
            i+=n;
        }
    }
    public static void Main(string[] args){
        if(args.Length!=5)throw new ArgumentException("motion-dir INDEX.BIN MOTION.PAK BG20.PAK EDGE21.PAK");
        byte[] index=File.ReadAllBytes(args[1]),motion=File.ReadAllBytes(args[2]),scenes=File.ReadAllBytes(args[3]);
        Check(index.Length==8704&&BitConverter.ToUInt32(index,16)==0xbce49540&&
              PackMotion.Crc(motion)==0x5b2729c8&&PackMotion.Crc(scenes)==0x604ee134,"unexpected source");
        int[] palette=new int[256];
        Buffer.BlockCopy(index,64,palette,0,1024);
        var clips=PackMotion.ReadClips(args[0]);
        var histogram=new Dictionary<int,int>();
        foreach(var item in clips)foreach(int v in PackMotion.AtlasPixels(item)){
            if(A(v)<=Clear||A(v)>=Solid)continue;
            int key=Key(v),count;
            histogram.TryGetValue(key,out count);histogram[key]=count+1;
        }
        var tags=new Dictionary<int,byte>();
        int[] centers=Cluster(histogram,tags);
        var stream=new MemoryStream();
        var wr=new BinaryWriter(stream);
        for(int j=0;j<9;j++){
            if(j!=0)Buffer.BlockCopy(scenes,(j-1)*172032,palette,64,128);
            for(int k=0;k<Colors;k++)for(int bg=0;bg<256;bg++){
                int color=Over(centers[k],palette[bg]);
                int outIndex=k==0?bg:Best(palette,16,color);
                wr.Write((byte)outIndex);
            }
        }
        Check(stream.Position==Tables,"tables");
        stream.Position=Commands;
        int frame=0,trimmed=0,soft=0,solid=0,unchanged=0,largest=0;
        var offsets=new int[Frames+1];
        foreach(var item in clips){
            int[] pix=PackMotion.AtlasPixels(item);
            int cols=item.spec.columns;
            for(int f=0;f<item.spec.delays.Length;f++,frame++){
                int off=BitConverter.ToInt32(index,1664+frame*16);
                int n=BitConverter.ToInt32(index,1664+frame*16+4)-Rows;
                int[] cells=new int[n];int at=0;
                for(int y=0;y<Height;y++){
                    int row=((f/cols*Height+y)*cols+f%cols)*Width;
                    int x=BitConverter.ToUInt16(motion,off+y*4),width=BitConverter.ToUInt16(motion,off+y*4+2);
                    for(int i=0;i<width;i++){
                        int v=pix[row+x+i],a=A(v);
                        Check((motion[off+Rows+at]>=48)==(a>0),"cell mismatch");
                        if(a<=Clear){cells[at]=0;if(a>0)trimmed++;}
                        else if(a<Solid){cells[at]=tags[Key(v)];soft++;}
                        else if(a<Retain){cells[at]=Best(palette,48,v&0xffffff);solid++;}
                        else {cells[at]=-1;unchanged++;}
                        at++;
                    }
                }
                Check(at==n,"length");
                offsets[frame]=(int)stream.Position;
                Encode(wr,cells);
                largest=Math.Max(largest,(int)stream.Position-offsets[frame]);
            }
        }
        Check(frame==Frames&&largest<=62464,"frame count or size");
        offsets[frame]=(int)stream.Position;
        stream.SetLength((stream.Position+511)&~511L);
        stream.Position=Tables;
        foreach(int n in offsets)wr.Write(n);
        byte[] result=stream.ToArray();
        Check(result.Length<=0x470000,"SDRAM staging limit");
        File.WriteAllBytes(args[4],result);
        Console.WriteLine("EDGE21: {0} bytes CRC32 {1:X8}, longest patch {2}",result.Length,PackMotion.Crc(result),largest);
        Console.WriteLine("Trimmed {0}, blended {1}, unmatted {2}, preserved {3}",trimmed,soft,solid,unchanged);
    }
}
