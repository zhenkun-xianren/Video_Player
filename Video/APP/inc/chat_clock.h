#ifndef CHAT_CLOCK_H
#define CHAT_CLOCK_H
#include <stdint.h>
#include <stdbool.h>

/* Only program 5 advertises this extension. The ESP passes the existing
 * BEGIN, END and CHAT_TEXT messages through without interpreting it. */
enum { CLOCK_CAP=0x800U, CLOCK_CODE=0x40U, CLOCK_MAGIC=0x314b4c43U };
enum { ALARM_BIT=1U, TIMER_BIT=2U, CLOCK_PAUSED=65536U, CLOCK_LATER=131072U };
enum { SET_ALARM=1, SET_TIMER, CANCEL_ALARM, CANCEL_TIMER, CANCEL_BOTH,
       PAUSE_TIMER, RESUME_TIMER };
typedef struct {
    uint32_t active,alarmAt,timerAt,held,minute,later;
} ChatClock;

/* All intervals are < 2^31 ms. Keep a separate active bit so a deadline
 * can land exactly on the 32-bit HAL tick wrap. */
static uint32_t Clock_Left(uint32_t deadline,uint32_t now)
{
    return (int32_t)(deadline-now)>0 ? deadline-now : 0;
}

static void Clock_Report(const ChatClock *c,uint32_t now,uint32_t out[3])
{
    out[0]=c->active & ALARM_BIT ? Clock_Left(c->alarmAt,now) : 0;
    out[1]=c->active & TIMER_BIT ? (c->held ? c->held : Clock_Left(c->timerAt,now)) : 0;
    out[2]=c->minute | (c->held ? CLOCK_PAUSED : 0U) | (c->later ? CLOCK_LATER : 0U);
}

static bool Clock_Apply(ChatClock *c,uint32_t now,uint32_t op,uint32_t delay,uint32_t minute)
{
    if ((op!=SET_ALARM && minute) || (op>SET_TIMER && delay)) return false;
    switch (op){
    case SET_ALARM:
        if (!delay || delay>259200000U || minute>=1440U) return false;
        c->alarmAt=now+delay;
        c->minute=minute;
        c->later=0;
        c->active|=ALARM_BIT;
        break;
    case SET_TIMER:
        if (!delay || delay>86400000U) return false;
        c->timerAt=now+delay;
        c->held=0;
        c->active|=TIMER_BIT;
        break;
    case CANCEL_ALARM: case CANCEL_TIMER: case CANCEL_BOTH:
        if (op!=CANCEL_TIMER){ c->active&=~ALARM_BIT; c->later=c->minute=0; }
        if (op!=CANCEL_ALARM){ c->active&=~TIMER_BIT; c->held=0; }
        break;
    case PAUSE_TIMER:
        if ((c->active & TIMER_BIT) && !c->held) c->held=Clock_Left(c->timerAt,now);
        break;
    case RESUME_TIMER:
        if (c->held){ c->timerAt=now+c->held; c->held=0; }
        break;
    default: return false;
    }
    return true;
}

static unsigned Clock_Due(ChatClock *c,uint32_t now)
{
    unsigned mask=0;
    if ((c->active & ALARM_BIT) && !Clock_Left(c->alarmAt,now)) mask|=ALARM_BIT;
    if ((c->active & TIMER_BIT) && !c->held && !Clock_Left(c->timerAt,now)) mask|=TIMER_BIT;
    c->active&=~mask;
    return mask;
}

static void Clock_Snooze(ChatClock *c,uint32_t now,unsigned mask)
{
    if (mask & ALARM_BIT){ c->alarmAt=now+300000U; c->later=1; }
    if (mask & TIMER_BIT){ c->timerAt=now+300000U; c->held=0; }
    c->active|=mask;
}
#endif
