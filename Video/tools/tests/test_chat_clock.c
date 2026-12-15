/* gcc -std=c11 -Werror -Wall -Wextra tools/tests/test_chat_clock.c -o clock-test */
#include "../../APP/inc/chat_clock.h"
#include <assert.h>
#include <stdio.h>
int main(void)
{
    ChatClock c={0};
    uint32_t now=UINT32_MAX-999U, report[3];
    assert(Clock_Apply(&c,now,SET_ALARM,1000,0));
    assert(Clock_Apply(&c,now,SET_TIMER,1000,0));
    assert(!Clock_Due(&c,now+999));
    assert(Clock_Due(&c,now+1000)==3U);
    assert(!Clock_Due(&c,now+1001));
    Clock_Snooze(&c,0,3);
    assert(Clock_Apply(&c,500,PAUSE_TIMER,0,0));
    Clock_Report(&c,1500,report);
    assert(report[0]==298500 && report[1]==299500 && report[2]==(CLOCK_PAUSED|CLOCK_LATER));
    assert(Clock_Due(&c,300000)==ALARM_BIT);
    assert(Clock_Apply(&c,310000,RESUME_TIMER,0,0));
    assert(!Clock_Due(&c,609499));
    assert(Clock_Due(&c,609500)==TIMER_BIT);
    assert(Clock_Apply(&c,0,SET_ALARM,120000,1439));
    assert(Clock_Apply(&c,0,SET_TIMER,5000,0));
    assert(!Clock_Apply(&c,0,SET_ALARM,100,1440));
    assert(!Clock_Apply(&c,0,SET_TIMER,86400001,0));
    assert(!Clock_Apply(&c,0,SET_TIMER,0,0));
    assert(!Clock_Apply(&c,0,CANCEL_BOTH,1,0));
    assert(!Clock_Apply(&c,0,999,0,0));
    assert(Clock_Apply(&c,1000,SET_TIMER,5000,0));
    assert(!Clock_Due(&c,5000));
    assert(Clock_Apply(&c,5100,CANCEL_TIMER,0,0));
    assert(!Clock_Due(&c,6000));
    assert(Clock_Due(&c,120000)==ALARM_BIT);
    assert(Clock_Apply(&c,0,SET_ALARM,259200000,5));
    assert(Clock_Apply(&c,0,SET_TIMER,86400000,0));
    assert(Clock_Apply(&c,0,CANCEL_ALARM,0,0));
    assert(c.active==TIMER_BIT);
    assert(Clock_Apply(&c,0,CANCEL_BOTH,0,0));
    assert(!Clock_Due(&c,259200000));
    puts("PASS: 32-bit wrap, simultaneous firing, snooze, pause/resume, limits, replacement and cancellation");
    return 0;
}
