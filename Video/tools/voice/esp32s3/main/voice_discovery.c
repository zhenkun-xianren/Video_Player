/* LAN discovery for the paired PC. No audio in these datagrams.
 * The wire layout is VQ01/VA01, a random nonce, four IPv4 octets, HMAC-SHA256. */
#include "voice_discovery.h"
#include "voice_pair.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esp_log.h"
#include "lwip/inet.h"
#include "lwip/sockets.h"
#include "psa/crypto.h"
#include "sdkconfig.h"
#include <string.h>

enum { BODY=24, TAG=32, PACKET=56 };
static uint32_t remembered;
static const uint8_t pairing_key[32]=VOICE_PAIR_BYTES;

static bool Mac(const uint8_t *body, uint8_t out[TAG])
{
    if (psa_crypto_init()!=PSA_SUCCESS) return false;
    psa_key_attributes_t attr=PSA_KEY_ATTRIBUTES_INIT;
    mbedtls_svc_key_id_t key=MBEDTLS_SVC_KEY_ID_INIT;
    psa_algorithm_t alg=PSA_ALG_HMAC(PSA_ALG_SHA_256);
    psa_set_key_type(&attr,PSA_KEY_TYPE_HMAC);
    psa_set_key_usage_flags(&attr,PSA_KEY_USAGE_SIGN_MESSAGE);
    psa_set_key_algorithm(&attr,alg);
    psa_status_t status=psa_import_key(&attr,pairing_key,sizeof(pairing_key),&key);
    psa_reset_key_attributes(&attr);
    if (status!=PSA_SUCCESS) return false;
    size_t count=0;
    status=psa_mac_compute(key,alg,body,BODY,out,TAG,&count);
    psa_destroy_key(key);
    return status==PSA_SUCCESS && count==TAG;
}

static bool Matches(const uint8_t *packet,const uint8_t *nonce,uint32_t peer)
{
    if (memcmp(packet,"VA01",4) || memcmp(packet+4,nonce,16) || memcmp(packet+20,&peer,4)) return false;
    uint8_t expected[TAG];
    if (!Mac(packet,expected)) return false;
    unsigned diff=0;
    for (unsigned i=0;i<TAG;i++) diff|=expected[i]^packet[BODY+i];
    return diff==0;
}

static uint32_t Ask(int fd,const uint8_t request[PACKET],uint32_t dest,uint32_t ip,uint32_t mask,int ms)
{
    struct sockaddr_in address={.sin_family=AF_INET,.sin_port=htons(CONFIG_VOICE_HOST_PORT)};
    address.sin_addr.s_addr=dest;
    if (sendto(fd,request,PACKET,0,(struct sockaddr *)&address,sizeof(address))!=PACKET) return 0;
    int64_t until=esp_timer_get_time()+1000*ms;
    for (;;)
    {
        int64_t left=until-esp_timer_get_time();
        if (left<=0) break;
        struct timeval wait={.tv_sec=0,.tv_usec=(long)left};
        fd_set readable;
        FD_ZERO(&readable);
        FD_SET(fd,&readable);
        if (select(fd+1,&readable,NULL,NULL,&wait)<=0) break;
        uint8_t packet[PACKET+1];
        socklen_t len=sizeof(address);
        int n=recvfrom(fd,packet,sizeof(packet),0,(struct sockaddr *)&address,&len);
        uint32_t peer=address.sin_addr.s_addr;
        if (n==PACKET && address.sin_port==htons(CONFIG_VOICE_HOST_PORT) && peer!=ip &&
            (peer&mask)==(ip&mask) && Matches(packet,request+4,peer))
            return peer;
    }
    return 0;
}

/* Only on connect, never a periodic job. Validate even cached addresses after a lease change. */
bool VoiceDiscovery_Find(uint32_t *host,bool preview)
{
    esp_netif_ip_info_t info;
    esp_netif_t *net=esp_netif_get_handle_from_ifkey("WIFI_STA_DEF");
    if (!net || esp_netif_get_ip_info(net,&info)!=ESP_OK || !info.ip.addr || !info.netmask.addr) return false;
    uint8_t request[PACKET]={ 'V','Q','0','1' };
    esp_fill_random(request+4,16);
    memcpy(request+20,&info.ip.addr,4);
    if (!Mac(request,request+BODY)) return false;

    int fd=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);
    if (fd<0) return false;
    int on=1;
    setsockopt(fd,SOL_SOCKET,SO_BROADCAST,&on,sizeof(on));
    uint32_t ip=info.ip.addr, mask=info.netmask.addr;
    uint32_t found=0;
    /* A last-octet hint helps on phone hotspots that filter broadcasts.
     * The hint is never trusted for a TCP connection without the signed response. */
    uint32_t hint=(ip&mask)|htonl(VOICE_PAIR_HINT);
    if (remembered && (remembered&mask)==(ip&mask)) hint=remembered;
    if (hint!=ip && hint!=info.gw.addr && (hint&mask)==(ip&mask) && (hint&~mask) && (hint&~mask)!=~mask)
        found=Ask(fd,request,hint,ip,mask,preview?60:120);
    if (!found) found=Ask(fd,request,ip|~mask,ip,mask,preview?90:240);
    if (!found && !preview) found=Ask(fd,request,INADDR_BROADCAST,ip,mask,300);
    if (!found && !preview && hint!=ip && hint!=info.gw.addr && (hint&mask)==(ip&mask))
        found=Ask(fd,request,hint,ip,mask,350);
    close(fd);
    if (found!=remembered && found)
    {
        esp_ip4_addr_t remote={.addr=found};
        ESP_LOGI("voice","paired PC " IPSTR " via " IPSTR,IP2STR(&remote),IP2STR(&info.ip));
    }
    remembered=found;
    *host=found;
    return found!=0;
}
