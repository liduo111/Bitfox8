; 01 暮色飞驰 · 收集路上的蓝色晶体
; 00 路面  01 弯道  02 车位  03 晶体深度  04 晶体车道
; 05 得分  06 拾取闪光  07 速度  08 横向速度
; 0A 红晶，0B 连击，0C 路段，0D 护甲，0E 结算
LDI 128
STA $02
LDI 96
STA $03
LDI 208
STA $04
LDI 4
STA $07
LDI 3
STA $0D
frame:
; B 返回启动器，切换程序页时由硬件复位寄存器并清零工作 RAM
LDA EVENT
ANDI 8
JZ play
LDI 3
STA BANK
play:
LDA $00
ADD $07
STA $00
LDA $01
ADDI 1
STA $01
TAX
LDA SIN
STA $09
LDA $06
JZ move
SUBI 1
STA $06
move:
LDI 0
STA $08
LDA AUTO
JZ user
LDA $0A
JZ chase
LDA $04
CMPI 128
JNC right
JMP left
chase:
LDA $02
CMP $04
JZ fly
JC left
JMP right
user:
LDA KEY
ANDI 1
JNZ left
LDA KEY
ANDI 2
JNZ right
JMP fly
left:
LDA $02
CMPI 24
JNC fly
SUBI 4
STA $02
LDI 255
STA $08
JMP fly
right:
LDA $02
CMPI 236
JC fly
ADDI 4
STA $02
LDI 1
STA $08
fly:
LDA $03
ADD $07
STA $03
CMPI 212
JNC render
LDA $02
SUB $04
ADDI 26
CMPI 53
JC outside
LDA $0A
JNZ miss
LDA $0B
ADDI 1
STA $0B
CMPI 3
JNC score
LDI 0
STA $0B
LDA $05
ADDI 1
STA $05
score:
LDI 11
STA $06
LDA $05
ADDI 1
STA $05
CMPI 12
JNC spawn
LDI 12
STA $05
LDI 1
STA $0E
JMP render
outside:
LDA $0A
JNZ spawn
miss:
LDI 0
STA $0B
LDA $0D
SUBI 1
STA $0D
JNZ spawn
LDI 2
STA $0E
JMP render
spawn:
LDA $05
SHR
SHR
ADDI 4
STA $07
LDA $0C
ADDI 1
STA $0C
ANDI 3
CMPI 2
JZ red
LDI 0
red:
STA $0A
LDI 0
STA $03
LDA $01
ADDI 83
TAX
LDA SIN
CMPI 85
JNC lane1
CMPI 170
JNC lane2
LDI 200
JMP setlane
lane1:
LDI 56
JMP setlane
lane2:
LDI 128
setlane:
STA $04
render:
; 提交 GPU 显示列表。两条渲染路径共用同一次 SHOW。
LDI 0
STA DRAW
SHOW
JMP frame

