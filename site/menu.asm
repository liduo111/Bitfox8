; 赤狐 8 开机固件。00 光标，01 界面，02 偏好镜像，03 动画相位
; BANK 写程序编号。PREF 位 0 自动，位 1 扫描线，位 2 慢速
LDI 7
STA $04
LDA LAST
CMPI 4
JNC resume
SUBI 1
resume:
STA $00
LDI 0
STA $01
LDA PREF
STA $02
JMP redraw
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
JZ redraw
LDA $00
ADDI 1
CMP $04
JNC wrap
LDI 0
JMP wrap
prev:
LDA $00
JNZ dec
LDA $04
dec:
SUBI 1
wrap:
STA $00
JMP redraw
accept:
LDA $01
JNZ settings
LDA $00
CMPI 6
JZ open
CMPI 3
JNC boot
ADDI 1
boot:
STA BANK
open:
LDI 4
STA $04
LDI 1
STA $01
LDI 0
STA $00
JMP redraw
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
JMP redraw
back:
LDA $01
JZ redraw
close:
LDI 0
STA $01
LDI 7
STA $04
LDI 6
STA $00
redraw:
LDA $03
ADDI 1
STA $03
SHOW
JMP frame
