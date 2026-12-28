; 赤狐 8 开机固件。00 光标，01 界面，02 偏好镜像，03 动画相位
; BANK 写程序编号。PREF 位 0 自动，位 1 扫描线，位 2 慢速
LDA LAST
STA $00
LDI 0
STA $01
LDA PREF
STA $02
JMP draw
frame:
LDA EVENT
ANDI 8
JNZ back
LDA EVENT
ANDI 4
JNZ accept
LDA EVENT
ANDI 1
JNZ prev
LDA EVENT
ANDI 2
JZ draw
LDA $00
ADDI 1
JMP wrap
prev:
LDA $00
SUBI 1
wrap:
ANDI 3
STA $00
JMP draw
accept:
LDA $01
JNZ settings
LDA $00
CMPI 3
JZ open
STA BANK
open:
LDI 1
STA $01
LDI 0
STA $00
JMP draw
settings:
LDA $00
CMPI 3
JZ close
CMPI 2
JZ rate
CMPI 1
JZ scan
LDA PREF
XORI 1
JMP save
scan:
LDA PREF
XORI 2
JMP save
rate:
LDA PREF
XORI 4
save:
STA PREF
STA $02
JMP draw
back:
LDA $01
JZ draw
close:
LDI 0
STA $01
LDI 3
STA $00
draw:
LDA $03
ADDI 1
STA $03
SHOW
JMP frame
