; 02 月面双打 · 左侧球拍由玩家接管
; 00 球横坐标  01 纵坐标  02,03 速度  04,05 球拍
; 06,07 得分  08 时钟  09 反弹余辉  0A,0B 追踪误差
; 0C 回合数，0D 球速，0E 比赛结果，0F 击球位置
LDI 96
STA $04
STA $05
LDI 2
STA $02
serve:
LDI 0
STA $0C
LDI 2
STA $0D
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
SHR
SUBI 8
STA $0A
TXA
ADDI 117
TAX
LDA SIN
SHR
SHR
SHR
SUBI 13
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
CMPI 36
JNC bot
SUBI 4
STA $04
JMP bot
down:
LDA $04
CMPI 159
JC bot
ADDI 4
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
CMPI 22
JNC reflect
CMPI 174
JNC horizontal
reflect:
LDI 0
SUB $03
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
STA $0F
LDI 0
SUB $0D
STA $02
JMP angle
hitLeft:
LDA $01
SUB $04
ADDI 14
CMPI 29
JC pointRight
STA $0F
LDA $0D
STA $02
angle:
LDA $0F
CMPI 8
JNC slice
CMPI 21
JC smash
JMP rally
slice:
LDI 253
JMP spin
smash:
LDI 3
spin:
STA $03
rally:
LDA $0C
ADDI 1
STA $0C
CMPI 2
JZ faster
CMPI 5
JNZ spark
faster:
LDA $0D
ADDI 1
STA $0D
spark:
LDI 10
STA $09
JMP render
pointLeft:
LDA $06
ADDI 1
STA $06
CMPI 3
JNC nextLeft
LDI 1
STA $0E
JMP render
nextLeft:
LDI 254
STA $02
JMP serve
pointRight:
LDA $07
ADDI 1
STA $07
CMPI 3
JNC nextRight
LDI 2
STA $0E
JMP render
nextRight:
LDI 2
STA $02
JMP serve
render:
; 提交 GPU 显示列表。两条渲染路径共用同一次 SHOW。
LDI 1
STA DRAW
SHOW
JMP frame

