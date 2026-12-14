
                PRESERVE8
                THUMB

                AREA |.text|, CODE, READONLY
                IMPORT BspAppFlash_ReadFault
                EXPORT BootFlashProbeWord
                EXPORT BootFlashProbeInstruction
                EXPORT BootFlashProbeFailed
                EXPORT BusFault_Handler
                EXPORT BootJump

BootFlashProbeWord PROC
BootFlashProbeInstruction
                LDR     r2, [r0]
                STR     r2, [r1]
                MOVS    r0, #1
                BX      lr
BootFlashProbeFailed
                MOVS    r0, #0
                BX      lr
                ENDP

BusFault_Handler PROC
                TST     lr, #4
                ITE     EQ
                MRSEQ   r0, MSP
                MRSNE   r0, PSP
                B       BspAppFlash_ReadFault
                ENDP

BootJump        PROC
                MSR     MSP, r0
                CPSIE   i
                BX      r1
                ENDP
                END
