; 03 光轨花园 · CPU 生成一圈 64 个光点
; 20..5F 横坐标  60..9F 纵坐标  01 绕数  02 时间
LDI 12
STA $01
; 0A 目标频比，0B 锁定帧数，0C 已完成，0D 倒计时
LDI 6
STA $0A
LDI 210
STA $0D
frame:
; B 返回启动器，切换程序页时由硬件复位寄存器并清零工作 RAM
LDA EVENT
ANDI 8
JZ play
LDI 3
STA BANK
play:
LDA $02
ADDI 1
STA $02
LDA AUTO
JZ user
LDA $02
ANDI 15
JNZ start
LDA $01
SHR
SHR
CMP $0A
JZ start
JC minus
JMP plus
user:
LDA EVENT
ANDI 1
JNZ minus
LDA EVENT
ANDI 2
JZ start
plus:
LDA $01
ADDI 4
CMPI 36
JNC save
LDI 4
JMP save
minus:
LDA $01
SUBI 4
JNZ save
LDI 32
save:
STA $01
start:
LDA $01
SHR
SHR
CMP $0A
JNZ mismatch
LDA $0B
ADDI 1
STA $0B
CMPI 24
JNC tick
LDA $0C
ADDI 1
STA $0C
CMPI 5
JNC target
LDI 1
STA $0E
JMP curve
target:
LDA $0A
ADDI 2
ANDI 7
ADDI 1
STA $0A
LDI 210
STA $0D
LDI 0
STA $0B
JMP curve
mismatch:
LDI 0
STA $0B
tick:
LDA $0D
SUBI 1
STA $0D
JNZ curve
LDI 2
STA $0E
curve:
LDI 0
STA $05
STA $06
LDA $02
STA $07
loop:
LDA $06
TAX
LDA SIN
STA $08
LDA $05
TAX
LDA $08
STX $20
LDA $07
TAX
LDA SIN
STA $08
LDA $05
TAX
LDA $08
STX $60
LDA $07
ADD $01
STA $07
LDA $06
ADDI 4
STA $06
LDA $05
ADDI 1
STA $05
CMPI 64
JNC loop
; 提交 GPU 显示列表。两条渲染路径共用同一次 SHOW。
LDI 2
STA DRAW
SHOW
JMP frame

