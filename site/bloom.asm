; 03 光轨花园 · CPU 生成一圈 64 个光点
; 20..5F 横坐标  60..9F 纵坐标  01 绕数  02 时间
LDI 12
STA $01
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
JNZ start
JMP plus
user:
LDA KEY
JZ release
LDA $04
JNZ start
LDI 1
STA $04
LDA KEY
ANDI 1
JNZ minus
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
JMP start
release:
LDI 0
STA $04
start:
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
SHOW
JMP frame

