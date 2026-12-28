; 05 极光守卫。00 目标 X，01 目标 Y，02 炮台 X，03 时钟
; 04 锁定蓄力，05 击毁数，06 光束，07 波次，08 横移，09 下降速度
LDI 128
STA $02
LDI 3
STA $0D
LDI 188
STA $00
LDI 1
STA $08
STA $09
LDI 42
STA $01
frame:
LDA EVENT
ANDI 8
JZ play
LDI 3
STA BANK
play:
LDA $03
ADDI 1
STA $03
LDA $06
JZ descend
SUBI 1
STA $06
JZ spawn
JMP render
descend:
LDA $03
ANDI 1
JZ fall
LDA $00
ADD $08
STA $00
CMPI 24
JNC bounce
CMPI 232
JNC fall
bounce:
LDI 0
SUB $08
STA $08
fall:
LDA $01
ADD $09
STA $01
CMPI 153
JC breach
LDA AUTO
JZ user
LDA $02
SUB $00
ADDI 2
CMPI 5
JNC aim
LDA $02
CMP $00
JC left
JMP right
user:
LDA KEY
ANDI 1
JNZ left
LDA KEY
ANDI 2
JZ aim
right:
LDA $02
CMPI 236
JC aim
ADDI 4
STA $02
JMP aim
left:
LDA $02
CMPI 24
JNC aim
SUBI 4
STA $02
aim:
LDA $02
SUB $00
ADDI 13
CMPI 27
JC lost
LDA $04
ADDI 1
STA $04
CMPI 8
JNC render
LDI 9
STA $06
LDA $05
ADDI 1
STA $05
CMPI 12
JNC render
LDI 1
STA $0E
JMP render
lost:
LDI 0
STA $04
JMP render
breach:
LDA $0D
SUBI 1
STA $0D
JNZ spawn
LDI 2
STA $0E
JMP render
spawn:
LDI 0
STA $04
LDI 32
STA $01
LDA $07
ADDI 1
STA $07
CMPI 6
JNC slow
LDI 2
STA $09
slow:
LDA $07
ANDI 1
JNZ fromleft
LDI 255
JMP drift
fromleft:
LDI 1
drift:
STA $08
LDA $03
ADDI 75
ADD $07
TAX
LDA SIN
SHR
STA $00
SHR
ADD $00
ADDI 32
STA $00
render:
; 提交 GPU 显示列表。两条渲染路径共用同一次 SHOW。
LDI 5
STA DRAW
SHOW
JMP frame
