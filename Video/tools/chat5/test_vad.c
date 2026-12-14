#include <stdio.h>
#include "chat_vad.h"
int main(int argc,char **argv){
  for (int i=1;i<argc;i++){
    FILE *f=fopen(argv[i],"rb"); if(!f)return 2;
    int16_t block[320];int n=0,start=-1,last=-1,stop=-1;
    ChatVad_Reset();
    while(fread(block,2,320,f)==320){
      if(ChatVad_Step(block,start>=0)){if(start<0)start=n;last=n;}
      if(last>=0 && n-last>=100){stop=n;break;}
      n++;
    }
    printf("%s frames=%d triggered=%d last=%d stop=%d\n",argv[i],n,start,last,stop);
    fclose(f);
  }
}
