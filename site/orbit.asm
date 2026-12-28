; 02 月面双打 · 左侧球拍由玩家接管
; 00 球横坐标  01 纵坐标  02,03 速度  04,05 球拍
; 06,07 得分  08 时钟  09 反弹余辉  0A,0B 追踪误差
LDI 96
STA $04
STA $05
LDI 2
STA $02
serve:
LDI 128
STA $00
LDI 96
STA $01
LDI 2
STA $03
frame:
; B 返回启动器，切换程序页时由硬件复位寄存器并清零工作 RAM
LDA EVENT
ANDI 8
JZ play
LDI 3
STA BANK
play:
LDA $08
ADDI 1
STA $08
TAX
LDA SIN
SHR
SHR
SHR
SUBI 16
STA $0A
TXA
ADDI 117
TAX
LDA SIN
SHR
SHR
SHR
SUBI 16
STA $0B
LDA $09
JZ ai
SUBI 1
STA $09
ai:
LDA AUTO
JZ user
LDA $01
ADD $0A
CMP $04
JZ bot
JC down
JMP up
user:
LDA KEY
ANDI 1
JNZ up
LDA KEY
ANDI 2
JNZ down
JMP bot
up:
LDA $04
CMPI 34
JNC bot
SUBI 3
STA $04
JMP bot
down:
LDA $04
CMPI 159
JC bot
ADDI 3
STA $04
bot:
LDA $01
ADD $0B
CMP $05
JZ ball
JC dn2
LDA $05
CMPI 34
JNC ball
SUBI 2
STA $05
JMP ball
dn2:
LDA $05
CMPI 159
JC ball
ADDI 2
STA $05
ball:
LDA $01
ADD $03
STA $01
CMPI 18
JNC top
CMPI 176
JNC horizontal
LDI 254
STA $03
JMP horizontal
top:
LDI 2
STA $03
horizontal:
LDA $00
ADD $02
STA $00
CMPI 10
JNC hitLeft
CMPI 248
JNC render
LDA $01
SUB $05
ADDI 14
CMPI 29
JC pointLeft
LDI 254
STA $02
JMP spark
hitLeft:
LDA $01
SUB $04
ADDI 14
CMPI 29
JC pointRight
LDI 2
STA $02
spark:
LDI 10
STA $09
JMP render
pointLeft:
LDA $06
ADDI 1
STA $06
LDI 254
STA $02
JMP serve
pointRight:
LDA $07
ADDI 1
STA $07
LDI 2
STA $02
JMP serve
render:
SHOW
JMP frame

